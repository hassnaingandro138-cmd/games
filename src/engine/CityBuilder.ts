import * as THREE from 'three';
import {
  COMPILED_ROADS,
  getNearestRoadInfo,
  getTerrainHeight,
} from '../data/worldData';
import {
  InstanceTransform,
  LoadedAssetPack,
  createInstancedGroupFromGLB,
  normalizeModelClone,
} from './AssetLoader';
import { ProceduralTexturePack } from './ProceduralTextures';
import { buildCompactCarMesh } from './VehicleBuilder';

export interface CityObstacle {
  x: number;
  z: number;
  radius: number;
  halfW?: number;
  halfD?: number;
  yaw?: number;
}

export interface BuiltCity {
  group: THREE.Group;
  obstacles: CityObstacle[];
  update: (elapsed: number, nightFactor: number, rainFactor: number, playerPos?: THREE.Vector3) => void;
}

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 31.7) * 43758.5453123;
  return s - Math.floor(s);
}

interface ExtractedTowerArchetype {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  aspectXZ: number;
}

/**
 * Extract individual real 3D skyscraper & commercial building meshes from
 * Khronos VirtualCity GLB (excluding flat ground slab, skytrain cars, and track).
 */
function extractTowerArchetypes(
  cityBlock: THREE.Group,
  track: <T extends { dispose: () => void }>(item: T) => T,
): ExtractedTowerArchetype[] {
  if (!cityBlock) return [];
  cityBlock.updateMatrixWorld(true);
  const candidates: Array<{
    geometry: THREE.BufferGeometry;
    material: THREE.Material;
    w: number;
    h: number;
    d: number;
    center: THREE.Vector3;
    minY: number;
  }> = [];

  const seenMatGeo = new Set<string>();

  cityBlock.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const pos = mesh.geometry.attributes.position;
    if (!pos || pos.count < 24) return;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const mat = mats[0] as THREE.MeshStandardMaterial;
    if (!mat) return;

    // Bake world transform into a local normalized geometry copy
    const box = new THREE.Box3().setFromObject(mesh);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());

    // Keep true architectural buildings (vertical proportion, non-tiny, non-terrain-plane)
    const maxFoot = Math.max(size.x, size.z);
    if (size.y < 3.6 || maxFoot > 22 || maxFoot < 1.1) return;
    if (size.y < maxFoot * 0.72) return;

    const sig = `${Math.round(size.x * 10)}x${Math.round(size.y * 10)}x${Math.round(size.z * 10)}_${mat.name}`;
    if (seenMatGeo.has(sig)) return;
    seenMatGeo.add(sig);

    const clonedGeo = track(mesh.geometry.clone());
    clonedGeo.applyMatrix4(mesh.matrixWorld);
    clonedGeo.computeBoundingBox();
    const gBox = clonedGeo.boundingBox!;
    const gSize = gBox.getSize(new THREE.Vector3());
    const gCenter = gBox.getCenter(new THREE.Vector3());

    // Normalize geometry so bottom sits at y=0, XZ centered, scaled to ~[1, 1, 1] unit prism
    const invX = 1 / Math.max(0.01, gSize.x);
    const invY = 1 / Math.max(0.01, gSize.y);
    const invZ = 1 / Math.max(0.01, gSize.z);
    clonedGeo.translate(-gCenter.x, -gBox.min.y, -gCenter.z);
    clonedGeo.scale(invX, invY, invZ);
    clonedGeo.computeBoundingSphere();

    // Clone material with refined architectural PBR response + subtle night emissive bounce
    const clonedMat = track(mat.clone()) as THREE.MeshStandardMaterial;
    clonedMat.metalness = Math.max(0.25, clonedMat.metalness ?? 0.35);
    clonedMat.roughness = Math.min(0.42, clonedMat.roughness ?? 0.28);
    if (clonedMat.map) {
      clonedMat.emissiveMap = clonedMat.map;
      clonedMat.emissive = new THREE.Color(0xdbeafe);
      clonedMat.emissiveIntensity = 0.08;
    }

    candidates.push({
      geometry: clonedGeo,
      material: clonedMat,
      w: size.x,
      h: size.y,
      d: size.z,
      center,
      minY: gBox.min.y,
    });
  });

  if (candidates.length === 0) {
    const g1 = track(new THREE.BoxGeometry(1, 1, 1));
    g1.translate(0, 0.5, 0);
    const g2 = track(new THREE.CylinderGeometry(0.5, 0.5, 1, 14));
    g2.translate(0, 0.5, 0);
    candidates.push(
      { geometry: g1, material: track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.25, metalness: 0.72 })), w: 16, h: 62, d: 16, center: new THREE.Vector3(), minY: 0 },
      { geometry: g2, material: track(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.2, metalness: 0.8 })), w: 18, h: 76, d: 18, center: new THREE.Vector3(), minY: 0 },
      { geometry: g1, material: track(new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.15, metalness: 0.85 })), w: 22, h: 88, d: 14, center: new THREE.Vector3(), minY: 0 },
      { geometry: g2, material: track(new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.18, metalness: 0.9 })), w: 15, h: 104, d: 15, center: new THREE.Vector3(), minY: 0 },
    );
  }

  // Sort tallest architectural towers first and keep up to 8 distinct archetypes
  candidates.sort((a, b) => b.h - a.h);
  return candidates.slice(0, 8).map((c) => ({
    geometry: c.geometry,
    material: c.material,
    aspectXZ: THREE.MathUtils.clamp(c.w / Math.max(0.1, c.d), 0.72, 1.38),
  }));
}

/**
 * Helper to construct a 4-sided detailed building block wrapped in real GLB facades
 * (e.g. Poly Haven modular apartment facade or industrial factory facade).
 */
function buildWrappedFacadeBuilding(
  facadeSrc: THREE.Group,
  width: number,
  height: number,
  depth: number,
  roofMat: THREE.Material,
  podiumMat: THREE.Material,
  track: <T extends { dispose: () => void }>(item: T) => T,
): THREE.Group {
  const b = new THREE.Group();

  // Structural core behind recessed windows/doors so zero gaps appear at oblique angles
  const core = new THREE.Mesh(
    track(new THREE.BoxGeometry(width - 0.6, height - 0.2, depth - 0.6)),
    podiumMat,
  );
  core.position.y = (height - 0.2) * 0.5;
  core.castShadow = true;
  core.receiveShadow = true;
  b.add(core);

  // 4 modular GLB facade walls wrapping N/S/E/W sides
  const sides: Array<{ w: number; x: number; z: number; yaw: number }> = [
    { w: width, x: 0, z: -depth * 0.5, yaw: Math.PI },
    { w: width, x: 0, z: depth * 0.5, yaw: 0 },
    { w: depth, x: -width * 0.5, z: 0, yaw: -Math.PI * 0.5 },
    { w: depth, x: width * 0.5, z: 0, yaw: Math.PI * 0.5 },
  ];

  for (const side of sides) {
    const wall = normalizeModelClone(facadeSrc, {
      targetHeight: height,
      alignBottom: true,
      centerXZ: true,
    });
    const box = new THREE.Box3().setFromObject(wall);
    const curW = Math.max(0.1, box.getSize(new THREE.Vector3()).x);
    wall.scale.x *= side.w / curW;
    wall.position.set(side.x, 0, side.z);
    wall.rotation.y = side.yaw;
    b.add(wall);
  }

  // Parapet roof cap
  const roof = new THREE.Mesh(
    track(new THREE.BoxGeometry(width + 0.6, 0.75, depth + 0.6)),
    roofMat,
  );
  roof.position.y = height + 0.25;
  roof.castShadow = true;
  roof.receiveShadow = true;
  b.add(roof);

  return b;
}

export function buildMegaCity(
  textures: ProceduralTexturePack,
  assets: LoadedAssetPack | null,
  isSoftwareGl: boolean,
  track: <T extends { dispose: () => void }>(item: T) => T,
): BuiltCity {
  const group = new THREE.Group();
  const obstacles: CityObstacle[] = [];
  const dummy = new THREE.Object3D();

  // Real Poly Haven PBR Textures with procedural fallbacks
  const plazaPbr = assets?.pbrTextures.plaza;
  const concretePbr = assets?.pbrTextures.concrete;

  const glassTowerMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      map: textures.buildingFacadeMap,
      normalMap: textures.buildingNormalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      emissive: 0xffffff,
      emissiveMap: textures.buildingEmissiveMap,
      emissiveIntensity: 0.25,
      roughness: 0.18,
      metalness: 0.72,
    }),
  );

  const podiumMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x2a3342,
      map: concretePbr?.map ?? null,
      normalMap: concretePbr?.normalMap ?? textures.buildingNormalMap,
      roughnessMap: concretePbr?.roughnessMap ?? null,
      roughness: 0.58,
      metalness: 0.24,
    }),
  );

  const concreteMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      map: concretePbr?.map ?? null,
      normalMap: concretePbr?.normalMap ?? textures.terrainNormalMap,
      roughnessMap: concretePbr?.roughnessMap ?? null,
      normalScale: new THREE.Vector2(0.6, 0.6),
      roughness: 0.82,
      metalness: 0.08,
      envMapIntensity: 0.55,
    }),
  );

  const plazaMat = track(
    new THREE.MeshStandardMaterial({
      map: plazaPbr?.map ?? textures.plazaTileMap,
      normalMap: plazaPbr?.normalMap ?? null,
      roughnessMap: plazaPbr?.roughnessMap ?? null,
      roughness: 0.65,
      metalness: 0.08,
      envMapIntensity: 0.65,
    }),
  );

  const cityWetUniform = { value: 0.0 };
  for (const surfMat of [concreteMat, plazaMat]) {
    const baseKey = surfMat === plazaMat ? 'city-plaza-wet-v1' : 'city-conc-wet-v1';
    surfMat.customProgramCacheKey = () => baseKey;
    surfMat.onBeforeCompile = (shader) => {
      shader.uniforms.uCityWetness = cityWetUniform;
      shader.vertexShader =
        `varying vec3 vCityWorldPos;\n` +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>\nvCityWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
      shader.fragmentShader =
        `uniform float uCityWetness;\nvarying vec3 vCityWorldPos;\n` +
        shader.fragmentShader
          .replace(
            '#include <map_fragment>',
            `#include <map_fragment>
            float cPuddle = smoothstep(0.05, 0.45, sin(vCityWorldPos.x * 0.16) * cos(vCityWorldPos.z * 0.15));
            diffuseColor.rgb *= mix(1.0, 0.66 - 0.14 * cPuddle, uCityWetness);`,
          )
          .replace(
            '#include <roughnessmap_fragment>',
            `#include <roughnessmap_fragment>
            float rCityPuddle = smoothstep(0.05, 0.45, sin(vCityWorldPos.x * 0.16) * cos(vCityWorldPos.z * 0.15));
            roughnessFactor = mix(roughnessFactor, mix(0.28, 0.06, rCityPuddle), uCityWetness);`,
          );
    };
  }

  const parkingMat = track(
    new THREE.MeshStandardMaterial({
      map: concretePbr?.map ?? textures.parkingConcreteMap,
      normalMap: concretePbr?.normalMap ?? null,
      roughnessMap: concretePbr?.roughnessMap ?? null,
      roughness: 0.78,
      metalness: 0.08,
    }),
  );

  const bronzeTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      roughness: 0.3,
      metalness: 0.86,
    }),
  );

  const cyanLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    }),
  );

  const amberLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    }),
  );

  const purpleLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe879f9,
      emissive: 0xd946ef,
      emissiveIntensity: 1.1,
      roughness: 0.2,
    }),
  );

  const showroomGlassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.34,
      roughness: 0.08,
      metalness: 0.25,
    }),
  );

  const billboardMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.digitalBillboardMap,
      emissiveMap: textures.digitalBillboardMap,
      emissive: 0xffffff,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    }),
  );

  const shopSignMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.shopSignMap,
      emissiveMap: textures.shopSignMap,
      emissive: 0xfef3c7,
      emissiveIntensity: 0.7,
      roughness: 0.3,
    }),
  );

  const gasSignMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.gasStationSignMap,
      emissiveMap: textures.gasStationSignMap,
      emissive: 0xffffff,
      emissiveIntensity: 0.9,
      roughness: 0.28,
    }),
  );

  const woodDeckMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x854d0e,
      roughness: 0.65,
      metalness: 0.08,
    }),
  );

  const warmInteriorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xfde68a,
      emissiveIntensity: 0.85,
      roughness: 0.45,
    }),
  );

  const modernSofaMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.82,
    }),
  );

  const poolWaterMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x083344,
      emissiveIntensity: 0.28,
      normalMap: textures.waterNormalsMap,
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.06,
      metalness: 0.22,
    }),
  );

  const glassBalconyMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.28,
      roughness: 0.08,
      metalness: 0.2,
    }),
  );

  const redBeaconMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xff0000,
      emissiveIntensity: 1.8,
      roughness: 0.2,
    }),
  );

  const marbleFloorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.18,
      metalness: 0.45,
    }),
  );

  function buildLuxuryModernVilla(
    vx: number,
    vz: number,
    vyaw: number,
    carColor: string,
    carVariant: number,
  ): THREE.Group {
    const vy = getTerrainHeight(vx, vz);
    const villa = new THREE.Group();
    villa.position.set(vx, vy, vz);
    villa.rotation.y = vyaw;

    const plinth = new THREE.Mesh(track(new THREE.BoxGeometry(24, 3.4, 18)), plazaMat);
    plinth.position.y = -0.9;
    plinth.receiveShadow = true;
    villa.add(plinth);

    const gfWalls = new THREE.Mesh(track(new THREE.BoxGeometry(14, 3.6, 11)), concreteMat);
    gfWalls.position.set(-3.5, 2.2, 0);
    gfWalls.castShadow = true;
    gfWalls.receiveShadow = true;
    villa.add(gfWalls);

    const gfGlass = new THREE.Mesh(track(new THREE.BoxGeometry(13.6, 3.2, 0.2)), showroomGlassMat);
    gfGlass.position.set(-3.5, 2.0, 5.4);
    villa.add(gfGlass);

    const intFloor = new THREE.Mesh(track(new THREE.BoxGeometry(13.2, 0.1, 10.2)), marbleFloorMat);
    intFloor.position.set(-3.5, 0.85, 0);
    villa.add(intFloor);

    const sofaMain = new THREE.Mesh(track(new THREE.BoxGeometry(4.2, 0.75, 1.4)), modernSofaMat);
    sofaMain.position.set(-4.5, 1.25, 2.2);
    const sofaReturn = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 0.75, 2.8)), modernSofaMat);
    sofaReturn.position.set(-6.8, 1.25, 1.4);
    const coffeeTable = new THREE.Mesh(track(new THREE.BoxGeometry(2.2, 0.35, 1.2)), woodDeckMat);
    coffeeTable.position.set(-4.2, 1.05, 0.5);
    const wallArt = new THREE.Mesh(track(new THREE.BoxGeometry(3.6, 1.6, 0.08)), billboardMat);
    wallArt.position.set(-3.5, 2.6, -5.3);
    villa.add(sofaMain, sofaReturn, coffeeTable, wallArt);

    const ceilingGlow = new THREE.Mesh(track(new THREE.PlaneGeometry(12, 9)), warmInteriorMat);
    ceilingGlow.rotation.x = Math.PI / 2;
    ceilingGlow.position.set(-3.5, 3.85, 0);
    villa.add(ceilingGlow);

    const ufBlock = new THREE.Mesh(track(new THREE.BoxGeometry(13, 3.2, 9)), podiumMat);
    ufBlock.position.set(-3.0, 5.6, 1.2);
    ufBlock.castShadow = true;
    ufBlock.receiveShadow = true;
    villa.add(ufBlock);

    const cedarWall = new THREE.Mesh(track(new THREE.BoxGeometry(13.1, 3.0, 0.2)), woodDeckMat);
    cedarWall.position.set(-3.0, 5.6, 5.65);
    villa.add(cedarWall);

    const balconyGlass = new THREE.Mesh(track(new THREE.BoxGeometry(13.2, 0.95, 0.1)), glassBalconyMat);
    balconyGlass.position.set(-3.0, 4.45, 5.8);
    villa.add(balconyGlass);

    const ufGlass = new THREE.Mesh(track(new THREE.BoxGeometry(8.5, 2.8, 0.1)), showroomGlassMat);
    ufGlass.position.set(-1.0, 5.5, 5.7);
    villa.add(ufGlass);

    const poolSurround = new THREE.Mesh(track(new THREE.BoxGeometry(9.2, 0.2, 5.8)), woodDeckMat);
    poolSurround.position.set(6.8, 0.78, 2.5);
    poolSurround.receiveShadow = true;
    villa.add(poolSurround);

    const poolWater = new THREE.Mesh(track(new THREE.BoxGeometry(8.0, 0.15, 4.4)), poolWaterMat);
    poolWater.position.set(6.8, 0.72, 2.5);
    villa.add(poolWater);

    const lounger1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.8, 0.35, 2.1)), woodDeckMat);
    lounger1.position.set(9.5, 1.0, 6.2);
    const lounger2 = lounger1.clone();
    lounger2.position.x = 8.2;
    villa.add(lounger1, lounger2);

    const carportRoof = new THREE.Mesh(track(new THREE.BoxGeometry(6.8, 0.45, 6.2)), concreteMat);
    carportRoof.position.set(7.5, 3.4, -5.2);
    carportRoof.castShadow = true;
    const carportPil = new THREE.Mesh(track(new THREE.BoxGeometry(0.35, 3.4, 0.35)), podiumMat);
    carportPil.position.set(10.5, 1.7, -7.8);
    villa.add(carportRoof, carportPil);

    const parkedCar = buildCompactCarMesh(carColor, 'luxury_supercar', textures.contactShadowMap, carVariant);
    parkedCar.position.set(7.5, 0.8, -5.2);
    parkedCar.rotation.y = Math.PI * 0.5;
    villa.add(parkedCar);

    for (const bz of [-2.5, 1.5, 5.5]) {
      const bollard = new THREE.Mesh(track(new THREE.CylinderGeometry(0.08, 0.08, 0.75, 8)), podiumMat);
      bollard.position.set(3.4, 1.15, bz);
      const cap = new THREE.Mesh(track(new THREE.SphereGeometry(0.09, 8, 6)), amberLedMat);
      cap.position.set(3.4, 1.55, bz);
      villa.add(bollard, cap);
    }

    return villa;
  }

  function buildCommercialRetailBuilding(
    cx: number,
    cz: number,
    cyaw: number,
    shopType: 'cafe' | 'boutique' | 'gallery',
  ): THREE.Group {
    const cy = getTerrainHeight(cx, cz);
    const bld = new THREE.Group();
    bld.position.set(cx, cy, cz);
    bld.rotation.y = cyaw;

    const width = 24;
    const depth = 16;
    const height = 13.5;

    const plinth = new THREE.Mesh(track(new THREE.BoxGeometry(width + 2, 1.4, depth + 3)), plazaMat);
    plinth.position.y = -0.1;
    plinth.receiveShadow = true;
    bld.add(plinth);

    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(width, height, depth)), concreteMat);
    frame.position.y = height * 0.5 + 0.3;
    frame.castShadow = true;
    frame.receiveShadow = true;
    bld.add(frame);

    const storeGlass = new THREE.Mesh(track(new THREE.BoxGeometry(width - 1.2, 4.2, 0.2)), showroomGlassMat);
    storeGlass.position.set(0, 2.4, depth * 0.5 + 0.1);
    bld.add(storeGlass);

    const intFloor = new THREE.Mesh(track(new THREE.BoxGeometry(width - 2, 0.1, depth - 2)), marbleFloorMat);
    intFloor.position.set(0, 0.65, 0);
    bld.add(intFloor);

    const intGlow = new THREE.Mesh(track(new THREE.PlaneGeometry(width - 3, depth - 3)), warmInteriorMat);
    intGlow.rotation.x = Math.PI / 2;
    intGlow.position.set(0, 4.4, 0);
    bld.add(intGlow);

    if (shopType === 'cafe') {
      const counter = new THREE.Mesh(track(new THREE.BoxGeometry(8.5, 1.15, 1.6)), woodDeckMat);
      counter.position.set(0, 1.25, 2.5);
      const espressoMachine = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 0.8, 0.9)), bronzeTrimMat);
      espressoMachine.position.set(0, 2.1, 2.5);
      const backShelf = new THREE.Mesh(track(new THREE.BoxGeometry(9.2, 2.2, 0.5)), amberLedMat);
      backShelf.position.set(0, 2.4, -0.5);
      bld.add(counter, espressoMachine, backShelf);

      for (const ox of [-5.5, 5.5]) {
        const table = new THREE.Mesh(track(new THREE.CylinderGeometry(0.7, 0.7, 0.85, 12)), bronzeTrimMat);
        table.position.set(ox, 1.05, depth * 0.5 + 2.4);
        bld.add(table);
      }
    } else {
      for (const px of [-5.5, 0, 5.5]) {
        const pod = new THREE.Mesh(track(new THREE.CylinderGeometry(1.1, 1.2, 0.65, 14)), marbleFloorMat);
        pod.position.set(px, 0.95, 3.2);
        const art = new THREE.Mesh(track(new THREE.BoxGeometry(0.8, 1.6, 0.6)), cyanLedMat);
        art.position.set(px, 2.1, 3.2);
        bld.add(pod, art);
      }
    }

    const sign = new THREE.Mesh(track(new THREE.BoxGeometry(14, 1.8, 0.4)), shopSignMat);
    sign.position.set(0, 5.2, depth * 0.5 + 0.35);
    bld.add(sign);

    const ribbonWin1 = new THREE.Mesh(track(new THREE.BoxGeometry(width - 2, 2.2, 0.2)), glassTowerMat);
    ribbonWin1.position.set(0, 7.8, depth * 0.5 + 0.05);
    const ribbonWin2 = new THREE.Mesh(track(new THREE.BoxGeometry(width - 2, 2.2, 0.2)), glassTowerMat);
    ribbonWin2.position.set(0, 11.2, depth * 0.5 + 0.05);
    bld.add(ribbonWin1, ribbonWin2);

    const pergola = new THREE.Mesh(track(new THREE.BoxGeometry(10, 2.6, 8)), woodDeckMat);
    pergola.position.set(0, height + 1.6, 0);
    const parapet = new THREE.Mesh(track(new THREE.BoxGeometry(width + 0.4, 0.8, depth + 0.4)), podiumMat);
    parapet.position.y = height + 0.5;
    bld.add(pergola, parapet);

    return bld;
  }

  function buildSkyscraperLobbyInterior(
    parent: THREE.Group,
    width: number,
    depth: number,
    height: number,
  ): void {
    const floor = new THREE.Mesh(track(new THREE.BoxGeometry(width - 0.8, 0.2, depth - 0.8)), marbleFloorMat);
    floor.position.y = 0.1;
    floor.receiveShadow = true;
    parent.add(floor);

    const desk = new THREE.Mesh(track(new THREE.CylinderGeometry(2.4, 2.6, 1.15, 16, 1, false, 0, Math.PI)), podiumMat);
    desk.position.set(0, 0.65, 0);
    parent.add(desk);

    const logoWall = new THREE.Mesh(track(new THREE.BoxGeometry(6.2, 3.4, 0.3)), cyanLedMat);
    logoWall.position.set(0, 2.0, -depth * 0.25);
    parent.add(logoWall);

    const chandelier = new THREE.Mesh(track(new THREE.TorusGeometry(3.6, 0.18, 8, 24)), amberLedMat);
    chandelier.rotation.x = Math.PI / 2;
    chandelier.position.y = height - 0.8;
    parent.add(chandelier);

    const core = new THREE.Mesh(track(new THREE.BoxGeometry(5.2, height, 4.2)), bronzeTrimMat);
    core.position.set(0, height * 0.5, -depth * 0.35);
    parent.add(core);

    const glass = new THREE.Mesh(track(new THREE.BoxGeometry(width - 0.4, height - 0.4, depth - 0.4)), showroomGlassMat);
    glass.position.y = height * 0.5;
    parent.add(glass);
  }

  function buildHelipad(
    parent: THREE.Group,
    hx: number,
    hy: number,
    hz: number,
    radius: number,
  ): void {
    const pad = new THREE.Mesh(track(new THREE.CylinderGeometry(radius, radius, 0.25, 24)), parkingMat);
    pad.position.set(hx, hy + 0.12, hz);
    pad.receiveShadow = true;

    const ring = new THREE.Mesh(track(new THREE.RingGeometry(radius * 0.82, radius * 0.92, 32)), amberLedMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(hx, hy + 0.26, hz);

    const crossBar1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.45, 0.05, radius * 1.1)), plazaMat);
    crossBar1.position.set(hx - radius * 0.3, hy + 0.27, hz);
    const crossBar2 = crossBar1.clone();
    crossBar2.position.x = hx + radius * 0.3;
    const centerBar = new THREE.Mesh(track(new THREE.BoxGeometry(radius * 0.6, 0.05, 0.45)), plazaMat);
    centerBar.position.set(hx, hy + 0.27, hz);

    const greenMat = track(new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x16a34a, emissiveIntensity: 1.2 }));
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const light = new THREE.Mesh(track(new THREE.SphereGeometry(0.12, 6, 6)), greenMat);
      light.position.set(hx + Math.cos(ang) * (radius * 0.95), hy + 0.28, hz + Math.sin(ang) * (radius * 0.95));
      parent.add(light);
    }

    parent.add(pad, ring, crossBar1, crossBar2, centerBar);
  }

  // ============================================================================
  // 1. CENTRAL LANDMARK: HORIZON SPIRE (Stepped Architectural Supertall Tower)
  // ============================================================================
  {
    const sx = 438;
    const sz = -44;
    const sy = getTerrainHeight(sx, sz);
    const spireGroup = new THREE.Group();
    spireGroup.position.set(sx, sy, sz);

    const basePlinth = new THREE.Mesh(track(new THREE.CylinderGeometry(20, 22, 2.2, 16)), plazaMat);
    basePlinth.position.y = 1.1;
    basePlinth.receiveShadow = true;
    spireGroup.add(basePlinth);

    const podiumCollar = new THREE.Mesh(track(new THREE.CylinderGeometry(16, 18.5, 8, 12)), podiumMat);
    podiumCollar.position.y = 6.2;
    podiumCollar.castShadow = true;
    spireGroup.add(podiumCollar);

    const wingAngles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
    const tiers = [
      { r: 10.2, h: 48, y: 10 },
      { r: 8.2, h: 44, y: 56 },
      { r: 6.4, h: 40, y: 98 },
      { r: 4.8, h: 34, y: 136 },
      { r: 3.1, h: 28, y: 168 },
    ];

    for (let t = 0; t < tiers.length; t++) {
      const tr = tiers[t];
      const core = new THREE.Mesh(
        track(new THREE.CylinderGeometry(tr.r * 0.72, tr.r * 0.85, tr.h, 12)),
        glassTowerMat,
      );
      core.position.y = tr.y + tr.h * 0.5;
      core.castShadow = true;
      spireGroup.add(core);

      for (let w = 0; w < 3; w++) {
        const ang = wingAngles[w] + t * 0.14;
        const wingH = tr.h * (0.94 - w * 0.08);
        const wing = new THREE.Mesh(
          track(new THREE.BoxGeometry(tr.r * 0.58, wingH, tr.r * 1.15)),
          glassTowerMat,
        );
        wing.position.set(
          Math.sin(ang) * tr.r * 0.52,
          tr.y + wingH * 0.5,
          Math.cos(ang) * tr.r * 0.52,
        );
        wing.rotation.y = ang;
        wing.castShadow = true;
        spireGroup.add(wing);

        const ledFin = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.28, wingH * 0.96, 0.28)),
          t % 2 === 0 ? cyanLedMat : amberLedMat,
        );
        ledFin.position.set(
          Math.sin(ang) * tr.r * 1.08,
          tr.y + wingH * 0.5,
          Math.cos(ang) * tr.r * 1.08,
        );
        spireGroup.add(ledFin);
      }

      const collar = new THREE.Mesh(
        track(new THREE.TorusGeometry(tr.r * 0.95, 0.28, 8, 24)),
        cyanLedMat,
      );
      collar.rotation.x = Math.PI / 2;
      collar.position.y = tr.y + tr.h;
      spireGroup.add(collar);
    }

    const obsDeck = new THREE.Mesh(track(new THREE.CylinderGeometry(6.2, 5.2, 3.2, 18)), amberLedMat);
    obsDeck.position.y = 148;
    spireGroup.add(obsDeck);

    const pinnacle = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.18, 1.35, 44, 10)),
      track(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.14 })),
    );
    pinnacle.position.y = 216;
    spireGroup.add(pinnacle);

    const beacon = new THREE.Mesh(track(new THREE.SphereGeometry(0.75, 10, 8)), amberLedMat);
    beacon.position.y = 238.5;
    spireGroup.add(beacon);

    // Ground floor illuminated glass lobby with reception and chandelier!
    buildSkyscraperLobbyInterior(spireGroup, 20, 20, 7.8);
    // Observation deck helipad at y: 148
    buildHelipad(spireGroup, 0, 149.6, 0, 5.2);

    group.add(spireGroup);
    obstacles.push({ x: sx, z: sz, radius: 19.5 });
  }

  // ============================================================================
  // 2. DOWNTOWN WATERFRONT LAGOON, DANCING FOUNTAINS & GREEN PARK PENINSULA
  // ============================================================================
  let fountainPoints: THREE.Points | null = null;
  let fountainBaseMeta: Array<{ baseX: number; baseZ: number; phase: number; maxH: number }> = [];

  {
    const lx = 304;
    const lz = 94;
    const plazaY = 2.05;

    const rimConfigs = [
      { x: 304, z: 41, w: 120, d: 12 },
      { x: 304, z: 147, w: 120, d: 12 },
      { x: 249, z: 94, w: 12, d: 106 },
      { x: 359, z: 94, w: 12, d: 106 },
    ];
    for (const rc of rimConfigs) {
      const deck = new THREE.Mesh(track(new THREE.BoxGeometry(rc.w, 1.8, rc.d)), plazaMat);
      deck.position.set(rc.x, plazaY - 0.85, rc.z);
      deck.receiveShadow = true;
      group.add(deck);
    }

    const lagoonGeo = track(new THREE.PlaneGeometry(102, 98, 1, 1));
    lagoonGeo.rotateX(-Math.PI / 2);
    const lagoonMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x06b6d4,
        emissive: 0x083344,
        emissiveIntensity: 0.22,
        normalMap: textures.waterNormalsMap,
        normalScale: new THREE.Vector2(0.75, 0.75),
        roughness: 0.08,
        metalness: 0.24,
      }),
    );
    const lagoonMesh = new THREE.Mesh(lagoonGeo, lagoonMat);
    lagoonMesh.position.set(lx, 0.35, lz);
    lagoonMesh.receiveShadow = true;
    group.add(lagoonMesh);

    const poolBed = new THREE.Mesh(
      track(new THREE.PlaneGeometry(102, 98)),
      track(new THREE.MeshBasicMaterial({ color: 0x0e7490 })),
    );
    poolBed.rotation.x = -Math.PI / 2;
    poolBed.position.set(lx, -0.5, lz);
    group.add(poolBed);

    const fRingMat = track(
      new THREE.MeshBasicMaterial({
        color: 0x67e8f9,
        transparent: true,
        opacity: 0.72,
      }),
    );
    for (let k = 0; k < 5; k++) {
      const ring = new THREE.Mesh(track(new THREE.RingGeometry(1.6, 2.2, 20)), fRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(276, 0.38, 62 + k * 15);
      group.add(ring);
    }

    const lawnMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: assets?.pbrTextures.grass.map ?? textures.terrainDetailMap,
        normalMap: assets?.pbrTextures.grass.normalMap ?? null,
        roughness: 0.88,
      }),
    );
    const parkBase = new THREE.Mesh(track(new THREE.CylinderGeometry(24, 26, 2.1, 24)), plazaMat);
    parkBase.position.set(330, 1.05, 102);
    parkBase.receiveShadow = true;
    group.add(parkBase);

    const parkLawn = new THREE.Mesh(track(new THREE.CylinderGeometry(21.5, 22.5, 0.35, 24)), lawnMat);
    parkLawn.position.set(330, 2.18, 102);
    parkLawn.receiveShadow = true;
    group.add(parkLawn);

    const parkWalkway = new THREE.Mesh(track(new THREE.BoxGeometry(28, 0.22, 4.8)), plazaMat);
    parkWalkway.position.set(342, 2.25, 102);
    parkWalkway.receiveShadow = true;
    group.add(parkWalkway);

    const pedBridge = new THREE.Mesh(track(new THREE.BoxGeometry(30, 0.55, 4.4)), plazaMat);
    pedBridge.position.set(300, 2.25, 58);
    pedBridge.castShadow = true;
    group.add(pedBridge);

    const jetsCount = isSoftwareGl ? 150 : 280;
    const fPos = new Float32Array(jetsCount * 3);
    fountainBaseMeta = [];
    for (let i = 0; i < jetsCount; i++) {
      const nozzleIdx = i % 10;
      const bx = 276 + Math.sin(nozzleIdx * 0.6) * 2.2;
      const bz = 58 + nozzleIdx * 7.8;
      fountainBaseMeta.push({
        baseX: bx + (hash1(i * 3.1) - 0.5) * 1.1,
        baseZ: bz + (hash1(i * 5.7) - 0.5) * 1.1,
        phase: (i / jetsCount) * Math.PI * 2 + nozzleIdx * 0.45,
        maxH: 13 + (nozzleIdx % 3) * 4.5,
      });
      fPos[i * 3] = bx;
      fPos[i * 3 + 1] = 1.0;
      fPos[i * 3 + 2] = bz;
    }
    const fGeo = track(new THREE.BufferGeometry());
    fGeo.setAttribute('position', new THREE.BufferAttribute(fPos, 3));
    const fMat = track(
      new THREE.PointsMaterial({
        color: 0xe0f2fe,
        size: 1.9,
        map: textures.particleSoftMap,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    fountainPoints = new THREE.Points(fGeo, fMat);
    group.add(fountainPoints);

    obstacles.push({ x: 304, z: 94, radius: 78, halfW: 58, halfD: 54 });
  }

  // ============================================================================
  // 3. HORIZON GALLERIA MALL, CAR DEALERSHIP SHOWROOM & MULTI-STORY PARKING
  // ============================================================================
  {
    const mx = 300;
    const mz = -122;
    const my = getTerrainHeight(mx, mz);
    const mall = new THREE.Group();
    mall.position.set(mx, my, mz);

    if (assets?.models.city.apartmentFacade) {
      const wrappedHall = buildWrappedFacadeBuilding(
        assets.models.city.apartmentFacade,
        46,
        14.5,
        26,
        concreteMat,
        podiumMat,
        track,
      );
      mall.add(wrappedHall);
    } else {
      const hall = new THREE.Mesh(track(new THREE.BoxGeometry(46, 14, 26)), concreteMat);
      hall.position.y = 7;
      mall.add(hall);
    }

    const upperAtrium = new THREE.Mesh(track(new THREE.BoxGeometry(34, 7, 18)), glassTowerMat);
    upperAtrium.position.y = 18;
    upperAtrium.castShadow = true;
    mall.add(upperAtrium);

    const glassDome = new THREE.Mesh(
      track(new THREE.SphereGeometry(10, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5)),
      showroomGlassMat,
    );
    glassDome.scale.set(1.4, 0.65, 1.0);
    glassDome.position.y = 21.5;
    mall.add(glassDome);

    const canopy = new THREE.Mesh(track(new THREE.BoxGeometry(22, 0.8, 5)), podiumMat);
    canopy.position.set(0, 5.2, -15);
    mall.add(canopy);

    const mallBillboard = new THREE.Mesh(track(new THREE.BoxGeometry(26, 6.4, 0.5)), billboardMat);
    mallBillboard.position.set(0, 12.2, -13.6);
    mall.add(mallBillboard);

    group.add(mall);
    obstacles.push({ x: mx, z: mz, radius: 27, halfW: 23.5, halfD: 13.5 });
  }

  // Luxury Car Dealership Showroom with real Ferraris inside!
  {
    const dx = 350;
    const dz = -124;
    const dy = getTerrainHeight(dx, dz);
    const dealer = new THREE.Group();
    dealer.position.set(dx, dy, dz);

    const floor = new THREE.Mesh(track(new THREE.BoxGeometry(28, 0.4, 24)), plazaMat);
    floor.position.y = 0.2;
    dealer.add(floor);

    const roof = new THREE.Mesh(track(new THREE.BoxGeometry(30, 1.2, 26)), podiumMat);
    roof.position.y = 7.6;
    roof.castShadow = true;
    dealer.add(roof);

    const roofTrim = new THREE.Mesh(track(new THREE.BoxGeometry(30.4, 0.35, 26.4)), cyanLedMat);
    roofTrim.position.y = 7.1;
    dealer.add(roofTrim);

    const glassWall = new THREE.Mesh(track(new THREE.BoxGeometry(27.5, 6.8, 23.5)), showroomGlassMat);
    glassWall.position.y = 3.7;
    dealer.add(glassWall);

    const dealerSign = new THREE.Mesh(track(new THREE.BoxGeometry(16, 2.4, 0.4)), billboardMat);
    dealerSign.position.set(0, 9.4, -12.8);
    dealer.add(dealerSign);

    for (const [cx, col, idx] of [
      [-6.5, '#DC2626', 0],
      [6.5, '#FACC15', 1],
    ] as const) {
      const plinth = new THREE.Mesh(track(new THREE.CylinderGeometry(3.2, 3.5, 0.35, 20)), cyanLedMat);
      plinth.position.set(cx, 0.55, 0);
      dealer.add(plinth);
      const displayCar = buildCompactCarMesh(col, 'luxury_supercar', textures.contactShadowMap, idx);
      displayCar.position.set(cx, 0.72, 0);
      displayCar.rotation.y = cx < 0 ? 0.45 : -0.45;
      dealer.add(displayCar);
    }

    group.add(dealer);
    obstacles.push({ x: dx, z: dz, radius: 19.5, halfW: 15, halfD: 13 });
  }

  // Multi-Story Parking Building with Poly Haven concrete PBR & real GLB parked cars
  {
    const px = 274;
    const pz = -36;
    const py = getTerrainHeight(px, pz);
    const park = new THREE.Group();
    park.position.set(px, py, pz);

    for (let lvl = 0; lvl < 4; lvl++) {
      const slabY = lvl * 3.8 + 0.35;
      const deck = new THREE.Mesh(track(new THREE.BoxGeometry(34, 0.55, 26)), parkingMat);
      deck.position.y = slabY;
      deck.castShadow = true;
      deck.receiveShadow = true;
      park.add(deck);

      const wallF = new THREE.Mesh(track(new THREE.BoxGeometry(34, 1.0, 0.35)), concreteMat);
      wallF.position.set(0, slabY + 0.75, 12.8);
      const wallB = wallF.clone();
      wallB.position.z = -12.8;
      park.add(wallF, wallB);

      if (lvl === 1 || lvl === 2) {
        const parked = buildCompactCarMesh(
          lvl === 1 ? '#e2e8f0' : '#2563eb',
          'sedan',
          textures.contactShadowMap,
          lvl,
        );
        parked.position.set(-7, slabY + 0.28, -5);
        parked.rotation.y = Math.PI * 0.5;
        park.add(parked);
      }
    }

    for (const cx of [-15.5, 0, 15.5]) {
      for (const cz of [-11.8, 11.8]) {
        const col = new THREE.Mesh(track(new THREE.BoxGeometry(0.9, 15.5, 0.9)), concreteMat);
        col.position.set(cx, 7.75, cz);
        park.add(col);
      }
    }
    const stairTower = new THREE.Mesh(track(new THREE.BoxGeometry(5.2, 17, 5.2)), glassTowerMat);
    stairTower.position.set(17.5, 8.5, 9.5);
    park.add(stairTower);

    group.add(park);
    obstacles.push({ x: px, z: pz, radius: 22.5, halfW: 17.5, halfD: 13.5 });
  }

  // Apex Fuel Petrol Station
  {
    const gx = 418;
    const gz = 128;
    const gy = getTerrainHeight(gx, gz);
    const station = new THREE.Group();
    station.position.set(gx, gy, gz);

    const forecourt = new THREE.Mesh(track(new THREE.BoxGeometry(28, 0.22, 22)), plazaMat);
    forecourt.position.y = 0.11;
    forecourt.receiveShadow = true;
    station.add(forecourt);

    const canopy = new THREE.Mesh(track(new THREE.BoxGeometry(20, 1.3, 12)), podiumMat);
    canopy.position.set(-2, 5.6, -2);
    canopy.castShadow = true;
    station.add(canopy);

    const canopyFascia = new THREE.Mesh(track(new THREE.BoxGeometry(20.2, 1.25, 0.3)), gasSignMat);
    canopyFascia.position.set(-2, 5.6, -8.1);
    const canopyFasciaBack = canopyFascia.clone();
    canopyFasciaBack.position.z = 4.1;
    station.add(canopyFascia, canopyFasciaBack);

    for (const cx of [-8, 4]) {
      for (const cz of [-5, 1]) {
        const pil = new THREE.Mesh(track(new THREE.CylinderGeometry(0.28, 0.32, 5.5, 10)), concreteMat);
        pil.position.set(cx, 2.75, cz);
        station.add(pil);
      }
      const pump = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 2.1, 0.7)), cyanLedMat);
      pump.position.set(cx + 2.5, 1.15, -2);
      station.add(pump);
    }

    const store = new THREE.Mesh(track(new THREE.BoxGeometry(12, 4.4, 7)), glassTowerMat);
    store.position.set(5, 2.2, 7.2);
    station.add(store);

    const totem = new THREE.Mesh(track(new THREE.BoxGeometry(2.2, 8.2, 0.8)), gasSignMat);
    totem.position.set(-12, 4.1, -8);
    station.add(totem);

    group.add(station);
    obstacles.push({ x: gx, z: gz, radius: 18, halfW: 14.5, halfD: 11.5 });
  }

  // ============================================================================
  // 4. LUXURY HOTELS & APARTMENT BOULEVARD (REAL MODULAR APARTMENT GLB FACADES!)
  // ============================================================================
  const boutiqueSpecs = [
    { x: 422, z: 47, w: 28, h: 17, d: 18, yaw: 0 },
    { x: 460, z: 47, w: 26, h: 22, d: 18, yaw: 0 },
    { x: 410, z: -7, w: 24, h: 15, d: 16, yaw: Math.PI },
    { x: 468, z: -7, w: 22, h: 18, d: 16, yaw: Math.PI },
    { x: 454, z: 92, w: 32, h: 26, d: 24, yaw: -Math.PI * 0.5 },
    { x: 262, z: -6, w: 22, h: 15, d: 14, yaw: Math.PI },
  ];

  const cafeTransforms: InstanceTransform[] = [];

  for (const bs of boutiqueSpecs) {
    const by = getTerrainHeight(bs.x, bs.z);
    const bGrp = new THREE.Group();
    bGrp.position.set(bs.x, by, bs.z);
    bGrp.rotation.y = bs.yaw;

    if (assets?.models.city.apartmentFacade) {
      const wrapped = buildWrappedFacadeBuilding(
        assets.models.city.apartmentFacade,
        bs.w,
        bs.h,
        bs.d,
        concreteMat,
        podiumMat,
        track,
      );
      bGrp.add(wrapped);
    } else {
      const block = new THREE.Mesh(track(new THREE.BoxGeometry(bs.w, bs.h, bs.d)), podiumMat);
      block.position.y = bs.h * 0.5;
      bGrp.add(block);
    }

    const cornice = new THREE.Mesh(
      track(new THREE.BoxGeometry(bs.w * 1.02, 0.5, bs.d * 1.02)),
      bronzeTrimMat,
    );
    cornice.position.y = 4.65;
    bGrp.add(cornice);

    const sign = new THREE.Mesh(
      track(new THREE.BoxGeometry(bs.w * 0.65, 1.45, 0.25)),
      shopSignMat,
    );
    sign.position.set(0, 4.1, -bs.d * 0.5 - 0.35);
    bGrp.add(sign);

    // Queue real GLB cafe table + chair sets along the sidewalk front!
    const cosY = Math.cos(bs.yaw);
    const sinY = Math.sin(bs.yaw);
    for (const ux of [-bs.w * 0.26, 0, bs.w * 0.26]) {
      const lz = -bs.d * 0.5 - 2.4;
      const wx = bs.x + ux * cosY + lz * sinY;
      const wz = bs.z - ux * sinY + lz * cosY;
      cafeTransforms.push({ x: wx, y: getTerrainHeight(wx, wz), z: wz, yaw: bs.yaw });
    }

    group.add(bGrp);
    obstacles.push({
      x: bs.x,
      z: bs.z,
      radius: Math.hypot(bs.w, bs.d) * 0.5 + 1.2,
      halfW: bs.w * 0.5 + 0.5,
      halfD: bs.d * 0.5 + 0.5,
      yaw: bs.yaw,
    });
  }

  if (assets?.models.city.cafeSet && cafeTransforms.length > 0) {
    createInstancedGroupFromGLB(assets.models.city.cafeSet, cafeTransforms, group, {
      targetHeight: 1.05,
      castShadow: !isSoftwareGl,
      receiveShadow: true,
    });
  }

  // Hero Parked Exotic Supercars (Real Ferrari 458 GT & Concept Coupe GLBs!)
  const parkedExotics: Array<{ x: number; z: number; yaw: number; color: string; idx: number }> = [
    { x: 414, z: 32.5, yaw: Math.PI * 0.44, color: '#DC2626', idx: 0 },
    { x: 421, z: 32.5, yaw: Math.PI * 0.44, color: '#FACC15', idx: 1 },
    { x: 428, z: 32.5, yaw: Math.PI * 0.44, color: '#CBD5E1', idx: 2 },
    { x: 454, z: 32.5, yaw: -Math.PI * 0.5, color: '#F97316', idx: 3 },
  ];
  for (const pe of parkedExotics) {
    const py = getTerrainHeight(pe.x, pe.z);
    const car = buildCompactCarMesh(pe.color, 'luxury_supercar', textures.contactShadowMap, pe.idx);
    car.position.set(pe.x, py + 0.08, pe.z);
    car.rotation.y = pe.yaw;
    group.add(car);
    obstacles.push({ x: pe.x, z: pe.z, radius: 2.4 });
  }

  // ============================================================================
  // 4b. COASTAL SUNSET HILLS & SCENIC LUXURY MODERN VILLAS (DETAILED HOUSES)
  // ============================================================================
  const villaConfigs = [
    { x: 668, z: 2, yaw: -0.5, color: '#DC2626', carIdx: 0 },
    { x: 660, z: 75, yaw: -0.35, color: '#FACC15', carIdx: 1 },
    { x: 660, z: 155, yaw: 0.25, color: '#0EA5E9', carIdx: 2 },
    { x: 220, z: 210, yaw: -Math.PI * 0.45, color: '#10B981', carIdx: 3 },
    { x: 192, z: 105, yaw: Math.PI * 0.5, color: '#F97316', carIdx: 0 },
  ];
  for (const vc of villaConfigs) {
    const v = buildLuxuryModernVilla(vc.x, vc.z, vc.yaw, vc.color, vc.carIdx);
    group.add(v);
    obstacles.push({
      x: vc.x,
      z: vc.z,
      radius: 16,
      halfW: 12.2,
      halfD: 9.2,
      yaw: vc.yaw,
    });
  }

  // ============================================================================
  // 4c. COMMERCIAL HIGH-STREET RETAIL PAVILIONS WITH VISIBLE INTERIORS
  // ============================================================================
  const retailConfigs = [
    { x: 406, z: -55, yaw: 0, type: 'cafe' as const },
    { x: 438, z: -55, yaw: 0, type: 'boutique' as const },
    { x: 346, z: -6, yaw: Math.PI, type: 'gallery' as const },
  ];
  for (const rc of retailConfigs) {
    const r = buildCommercialRetailBuilding(rc.x, rc.z, rc.yaw, rc.type);
    group.add(r);
    obstacles.push({
      x: rc.x,
      z: rc.z,
      radius: 15.5,
      halfW: 12.5,
      halfD: 8.5,
      yaw: rc.yaw,
    });
  }

  // ============================================================================
  // 5. INDUSTRIAL LOGISTICS DISTRICT (REAL MODULAR FACTORY GLB FACADES!) & HARBOR CRANE
  // ============================================================================
  const containerColors = [0xb91c1c, 0x1d4ed8, 0x0f766e, 0xd97706];
  const warehouseZPositions = [-190, -135, -42];
  for (let w = 0; w < warehouseZPositions.length; w++) {
    const wx = 188;
    const wz = warehouseZPositions[w];
    const wy = getTerrainHeight(wx, wz);
    const wh = new THREE.Group();
    wh.position.set(wx, wy, wz);

    if (assets?.models.city.factoryFacade) {
      const wrapped = buildWrappedFacadeBuilding(
        assets.models.city.factoryFacade,
        28,
        10.5,
        22,
        podiumMat,
        concreteMat,
        track,
      );
      wh.add(wrapped);
    } else {
      const body = new THREE.Mesh(track(new THREE.BoxGeometry(28, 9.5, 22)), concreteMat);
      body.position.y = 4.75;
      wh.add(body);
    }

    for (let c = 0; c < 3; c++) {
      const cMat = track(
        new THREE.MeshStandardMaterial({
          color: containerColors[(w + c) % containerColors.length],
          roughness: 0.62,
          metalness: 0.25,
        }),
      );
      const cont = new THREE.Mesh(track(new THREE.BoxGeometry(6.2, 2.6, 2.5)), cMat);
      cont.position.set(-16, 1.3 + (c === 2 ? 2.6 : 0), -4 + (c % 2) * 3.4);
      cont.castShadow = true;
      wh.add(cont);
    }

    group.add(wh);
    obstacles.push({ x: wx, z: wz, radius: 19.5, halfW: 16, halfD: 11.5 });
  }

  // Harbor Crane Landmark near East Quay (519, -132)
  {
    const cx = 519;
    const cz = -132;
    const cy = getTerrainHeight(cx, cz);
    const crane = new THREE.Group();
    crane.position.set(cx, cy, cz);
    const craneMat = track(
      new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.45, metalness: 0.55 }),
    );
    const leg1 = new THREE.Mesh(track(new THREE.BoxGeometry(1.4, 34, 1.4)), craneMat);
    leg1.position.set(-5, 17, 0);
    const leg2 = leg1.clone();
    leg2.position.x = 5;
    const boom = new THREE.Mesh(track(new THREE.BoxGeometry(36, 1.8, 2.4)), craneMat);
    boom.position.set(8, 31, 0);
    const beacon = new THREE.Mesh(track(new THREE.SphereGeometry(0.55, 8, 8)), amberLedMat);
    beacon.position.set(25, 32.5, 0);
    crane.add(leg1, leg2, boom, beacon);
    group.add(crane);
    obstacles.push({ x: cx, z: cz, radius: 6.5, halfW: 5.8, halfD: 1.6 });
  }

  // ============================================================================
  // 6. TWIN SKYBRIDGE TOWERS & REAL GLB ARCHITECTURAL SKYSCRAPER SKYLINE
  // ============================================================================
  {
    const tx = 468;
    const tz = -124;
    const ty = getTerrainHeight(tx, tz);
    const twins = new THREE.Group();
    twins.position.set(tx, ty, tz);

    for (const sideX of [-11, 11]) {
      const pod = new THREE.Mesh(track(new THREE.BoxGeometry(15, 6, 15)), podiumMat);
      pod.position.set(sideX, 3, 0);
      const shaft = new THREE.Mesh(track(new THREE.BoxGeometry(12.5, 68, 12.5)), glassTowerMat);
      shaft.position.set(sideX, 39, 0);
      shaft.castShadow = true;
      const crown = new THREE.Mesh(track(new THREE.BoxGeometry(9.5, 12, 9.5)), glassTowerMat);
      crown.position.set(sideX, 79, 0);
      const rib = new THREE.Mesh(track(new THREE.BoxGeometry(0.35, 76, 0.35)), cyanLedMat);
      rib.position.set(sideX + (sideX < 0 ? -6.3 : 6.3), 40, -6.3);
      twins.add(pod, shaft, crown, rib);
      obstacles.push({ x: tx + sideX, z: tz, radius: 11, halfW: 7.8, halfD: 7.8 });
    }
    const skybridge = new THREE.Mesh(track(new THREE.BoxGeometry(16, 4.4, 7.2)), glassTowerMat);
    skybridge.position.set(0, 52, 0);
    const bridgeLed = new THREE.Mesh(track(new THREE.BoxGeometry(16.2, 0.35, 7.4)), amberLedMat);
    bridgeLed.position.set(0, 49.8, 0);
    twins.add(skybridge, bridgeLed);

    // Ground floor visible interior lobby in West tower
    buildSkyscraperLobbyInterior(twins, 14, 14, 5.8);
    // Helipad atop West Tower crown
    buildHelipad(twins, -11, 85, 0, 4.4);
    // Blinking red aviation beacon on East Tower crown
    const eastBeacon = new THREE.Mesh(track(new THREE.SphereGeometry(0.65, 8, 8)), redBeaconMat);
    eastBeacon.position.set(11, 86, 0);
    twins.add(eastBeacon);

    group.add(twins);
  }

  // Curated perimeter skyscraper districts populated with real VirtualCity GLB skyscrapers
  // AND modular apartment high-rises!
  interface TowerSpec {
    x: number;
    y: number;
    z: number;
    w: number;
    h: number;
    d: number;
    yaw: number;
    archetype: number;
  }
  const towers: TowerSpec[] = [];
  const curatedDistrictRects = [
    { xMin: 525, xMax: 635, zMin: -210, zMax: -135, count: 14 },
    { xMin: 525, xMax: 635, zMin: 60, zMax: 215, count: 14 },
    { xMin: 170, xMax: 350, zMin: 185, zMax: 255, count: 16 },
    { xMin: 405, xMax: 485, zMin: 185, zMax: 255, count: 10 },
    { xMin: 165, xMax: 210, zMin: 45, zMax: 150, count: 9 },
    { xMin: 250, xMax: 360, zMin: -205, zMax: -175, count: 8 },
    { xMin: 402, xMax: 478, zMin: -205, zMax: -175, count: 8 },
    { xMin: 402, xMax: 430, zMin: -135, zMax: -108, count: 4 },
  ];

  let seedIdx = 1;
  for (const rect of curatedDistrictRects) {
    for (let k = 0; k < rect.count * 3 && towers.length < 105; k++) {
      seedIdx++;
      const bx = rect.xMin + hash1(seedIdx * 11.3) * (rect.xMax - rect.xMin);
      const bz = rect.zMin + hash1(seedIdx * 23.7) * (rect.zMax - rect.zMin);

      const rGround = getNearestRoadInfo(bx, bz, false);
      const rFly = getNearestRoadInfo(bx, bz, true);
      if (rGround && rGround.dist < rGround.road.width * 0.95 + 11) continue;
      if (rFly && rFly.dist < rFly.road.width * 0.9 + 11) continue;
      if (bx > 515 && bx < 645 && bz > -265 && bz < 265) continue;

      let tooClose = false;
      for (const existing of obstacles) {
        if (Math.hypot(bx - existing.x, bz - existing.z) < existing.radius + 13) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const by = getTerrainHeight(bx, bz);
      if (by < 1.2) continue;

      const bw = 13 + (seedIdx % 4) * 3.0;
      const bd = 13 + ((seedIdx * 3) % 4) * 3.0;
      const bh = 32 + ((seedIdx * 7) % 10) * 7.8;
      const tYaw = (seedIdx % 4) * (Math.PI * 0.5);
      towers.push({
        x: bx,
        y: by,
        z: bz,
        w: bw,
        h: bh,
        d: bd,
        yaw: tYaw,
        archetype: seedIdx,
      });
      obstacles.push({
        x: bx,
        z: bz,
        radius: Math.hypot(bw, bd) * 0.56,
        halfW: bw * 0.55,
        halfD: bd * 0.55,
        yaw: tYaw,
      });
    }
  }

  const towerArchs = assets?.models.city.cityBlock
    ? extractTowerArchetypes(assets.models.city.cityBlock, track)
    : [];

  const instancedTowerMats: THREE.MeshStandardMaterial[] = [];

  if (towerArchs.length > 0 && towers.length > 0) {
    // Group towers into buckets per real GLB architectural archetype
    const buckets: TowerSpec[][] = Array.from({ length: towerArchs.length }, () => []);
    for (const t of towers) {
      buckets[t.archetype % towerArchs.length].push(t);
    }

    const podBox = track(new THREE.BoxGeometry(1, 1, 1));
    const podInst = new THREE.InstancedMesh(podBox, podiumMat, towers.length);
    podInst.receiveShadow = true;
    let podIdx = 0;

    for (let a = 0; a < towerArchs.length; a++) {
      const list = buckets[a];
      if (list.length === 0) continue;
      const arch = towerArchs[a];
      if (arch.material instanceof THREE.MeshStandardMaterial) {
        instancedTowerMats.push(arch.material);
      }

      const inst = new THREE.InstancedMesh(arch.geometry, arch.material, list.length);
      inst.castShadow = !isSoftwareGl;
      inst.receiveShadow = true;

      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        // Street-level podium plinth
        const podH = 4.6;
        dummy.position.set(b.x, b.y + podH * 0.5 - 0.3, b.z);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.set(b.w * 1.08, podH, b.d * 1.08);
        dummy.updateMatrix();
        podInst.setMatrixAt(podIdx++, dummy.matrix);

        // Real GLB skyscraper shaft above podium
        dummy.position.set(b.x, b.y + podH - 0.3, b.z);
        dummy.rotation.set(0, b.yaw, 0);
        dummy.scale.set(b.w, b.h, b.d);
        dummy.updateMatrix();
        inst.setMatrixAt(i, dummy.matrix);
      }

      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      group.add(inst);
    }

    podInst.count = podIdx;
    podInst.instanceMatrix.needsUpdate = true;
    podInst.computeBoundingSphere();
    group.add(podInst);
  }

  // ============================================================================
  // 7. SKYLINE EXPRESS ELEVATED FLYOVER VIADUCT + ROUNDABOUT MONUMENT
  // ============================================================================
  const flyRoad = COMPILED_ROADS.find((r) => r.id === 'city-flyover');
  if (flyRoad) {
    const samples = flyRoad.samples;
    for (let i = 4; i < samples.length - 4; i += 4) {
      const a = samples[i];
      const b = samples[Math.min(i + 4, samples.length - 1)];
      const groundH = getTerrainHeight(a.x, a.z);
      if (a.y - groundH < 1.2) continue;

      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz) + 0.4;
      const yaw = Math.atan2(dx, dz);

      const deckSeg = new THREE.Mesh(
        track(new THREE.BoxGeometry(flyRoad.width + 1.2, 1.1, segLen)),
        concreteMat,
      );
      deckSeg.position.set((a.x + b.x) * 0.5, (a.y + b.y) * 0.5 - 0.52, (a.z + b.z) * 0.5);
      deckSeg.rotation.y = yaw;
      deckSeg.castShadow = true;
      deckSeg.receiveShadow = true;
      group.add(deckSeg);

      for (const side of [-1, 1]) {
        const nx = -dz / Math.max(0.1, segLen);
        const nz = dx / Math.max(0.1, segLen);
        const wall = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.42, 0.9, segLen)),
          concreteMat,
        );
        wall.position.set(
          (a.x + b.x) * 0.5 + nx * (flyRoad.width * 0.5 + 0.35) * side,
          (a.y + b.y) * 0.5 + 0.42,
          (a.z + b.z) * 0.5 + nz * (flyRoad.width * 0.5 + 0.35) * side,
        );
        wall.rotation.y = yaw;
        group.add(wall);
      }

      if (
        i % 12 === 0 &&
        Math.abs(a.x - 230) > 15 &&
        Math.abs(a.x - 380) > 15 &&
        Math.abs(a.x - 495) > 15 &&
        Math.abs(a.x - 155) > 14
      ) {
        const pierH = Math.max(2, a.y - groundH);
        const pier = new THREE.Mesh(
          track(new THREE.CylinderGeometry(1.1, 1.35, pierH, 10)),
          concreteMat,
        );
        pier.position.set(a.x, groundH + pierH * 0.5 - 0.3, a.z);
        pier.castShadow = true;
        group.add(pier);
        obstacles.push({ x: a.x, z: a.z, radius: 1.5 });
      }
    }
  }

  // Metro North Grand Roundabout Central Monument Island at (230, -155)
  {
    const rx = 230;
    const rz = -155;
    const ry = getTerrainHeight(rx, rz);
    const island = new THREE.Group();
    island.position.set(rx, ry, rz);

    const plinth = new THREE.Mesh(track(new THREE.CylinderGeometry(8.2, 8.8, 0.9, 24)), plazaMat);
    plinth.position.y = 0.45;
    plinth.receiveShadow = true;
    const ledRing = new THREE.Mesh(track(new THREE.TorusGeometry(8.4, 0.22, 8, 32)), cyanLedMat);
    ledRing.rotation.x = Math.PI / 2;
    ledRing.position.y = 0.88;
    const sculptureBase = new THREE.Mesh(track(new THREE.CylinderGeometry(2.4, 3.2, 2.2, 12)), podiumMat);
    sculptureBase.position.y = 2.0;
    const torusSculpture = new THREE.Mesh(track(new THREE.TorusGeometry(3.0, 0.45, 10, 28)), bronzeTrimMat);
    torusSculpture.position.y = 6.0;
    torusSculpture.rotation.y = 0.5;
    island.add(plinth, ledRing, sculptureBase, torusSculpture);
    group.add(island);
    obstacles.push({ x: rx, z: rz, radius: 8.6 });
  }

  // ============================================================================
  // 8. REAL GLB CITY GREENERY & STREET FURNITURE (PALMS, TREES, BENCHES, PLANTERS)
  // ============================================================================
  const cityPalmTransforms: InstanceTransform[] = [];
  for (let px = 248; px <= 492; px += 22) {
    if (Math.abs(px - 380) < 16) continue;
    for (const pz of [9.5, 30.5]) {
      cityPalmTransforms.push({
        x: px,
        y: getTerrainHeight(px, pz),
        z: pz,
        yaw: px * 0.4,
        scale: 0.95 + hash1(px) * 0.2,
      });
    }
  }
  for (let pz = -140; pz <= 152; pz += 26) {
    if (Math.abs(pz - 20) < 16 || Math.abs(pz - -90) < 14) continue;
    for (const px of [370, 390]) {
      cityPalmTransforms.push({
        x: px,
        y: getTerrainHeight(px, pz),
        z: pz,
        yaw: pz * 0.35,
        scale: 0.95 + hash1(pz) * 0.18,
      });
    }
  }
  for (let pz = 52; pz <= 140; pz += 22) {
    cityPalmTransforms.push({
      x: 249,
      y: getTerrainHeight(249, pz),
      z: pz,
      yaw: pz * 0.2,
      scale: 0.92,
    });
    cityPalmTransforms.push({
      x: 358,
      y: getTerrainHeight(358, pz),
      z: pz,
      yaw: pz * 0.7,
      scale: 0.92,
    });
  }

  if (assets?.models.nature.palmTree && cityPalmTransforms.length > 0) {
    createInstancedGroupFromGLB(assets.models.nature.palmTree, cityPalmTransforms, group, {
      targetHeight: 11.2,
      castShadow: !isSoftwareGl,
      receiveShadow: false,
    });
  }

  // Central Park Peninsula Broadleaf Jacaranda GLB Trees
  const parkTreeTransforms: InstanceTransform[] = [
    { x: 320, y: 2.25, z: 92, yaw: 0.4, scale: 0.9 },
    { x: 334, y: 2.25, z: 114, yaw: 1.5, scale: 0.98 },
    { x: 342, y: 2.25, z: 90, yaw: 2.6, scale: 0.85 },
    { x: 318, y: 2.25, z: 112, yaw: 3.8, scale: 0.88 },
  ];
  if (assets?.models.nature.broadleafTree) {
    createInstancedGroupFromGLB(assets.models.nature.broadleafTree, parkTreeTransforms, group, {
      targetHeight: 11.5,
      castShadow: !isSoftwareGl,
      receiveShadow: false,
    });
  }

  // Real GLB Street Benches along Lagoon promenade & sidewalks
  const benchTransforms: InstanceTransform[] = [
    { x: 249, y: 2.05, z: 68, yaw: Math.PI * 0.5 },
    { x: 249, y: 2.05, z: 94, yaw: Math.PI * 0.5 },
    { x: 249, y: 2.05, z: 120, yaw: Math.PI * 0.5 },
    { x: 359, y: 2.05, z: 74, yaw: -Math.PI * 0.5 },
    { x: 359, y: 2.05, z: 114, yaw: -Math.PI * 0.5 },
    { x: 290, y: 2.05, z: 42, yaw: 0 },
    { x: 320, y: 2.05, z: 42, yaw: 0 },
  ];
  if (assets?.models.city.streetBench) {
    createInstancedGroupFromGLB(assets.models.city.streetBench, benchTransforms, group, {
      targetWidth: 2.4,
      castShadow: !isSoftwareGl,
      receiveShadow: true,
    });
  }

  // Real GLB Planter Boxes along Waterfront Promenade & Central Park
  const planterTransforms: InstanceTransform[] = [];
  for (let i = 0; i < 10; i++) {
    const fx = 264 + (i % 5) * 44;
    const fz = i < 5 ? 39 : 148;
    planterTransforms.push({ x: fx, y: 2.05, z: fz, yaw: 0 });
  }
  if (assets?.models.city.planterBox) {
    createInstancedGroupFromGLB(assets.models.city.planterBox, planterTransforms, group, {
      targetWidth: 2.6,
      castShadow: !isSoftwareGl,
      receiveShadow: true,
    });
  }

  // Bus Stops
  const busStopSpots = [
    { x: 280, z: 8.5, yaw: 0 },
    { x: 472, z: 8.5, yaw: 0 },
    { x: 369, z: -38, yaw: Math.PI * 0.5 },
    { x: 391, z: 95, yaw: -Math.PI * 0.5 },
    { x: 340, z: 183, yaw: 0 },
  ];
  for (const bs of busStopSpots) {
    const by = getTerrainHeight(bs.x, bs.z);
    const stop = new THREE.Group();
    stop.position.set(bs.x, by, bs.z);
    stop.rotation.y = bs.yaw;

    const roof = new THREE.Mesh(track(new THREE.BoxGeometry(5.2, 0.18, 2.1)), podiumMat);
    roof.position.y = 2.6;
    const backGlass = new THREE.Mesh(track(new THREE.BoxGeometry(5.0, 2.5, 0.1)), showroomGlassMat);
    backGlass.position.set(0, 1.3, 0.85);
    const adPanel = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 2.2, 1.5)), billboardMat);
    adPanel.position.set(2.4, 1.3, 0);
    stop.add(roof, backGlass, adPanel);
    group.add(stop);
  }

  // Digital Billboards
  const billboardSpots = [
    { x: 394, z: -12, yaw: -Math.PI * 0.25 },
    { x: 214, z: 34, yaw: Math.PI * 0.25 },
    { x: 512, z: -32, yaw: -Math.PI * 0.5 },
    { x: 365, z: 180, yaw: Math.PI * 0.2 },
  ];
  for (const bb of billboardSpots) {
    const by = getTerrainHeight(bb.x, bb.z);
    const grp = new THREE.Group();
    grp.position.set(bb.x, by, bb.z);
    grp.rotation.y = bb.yaw;
    const post = new THREE.Mesh(track(new THREE.CylinderGeometry(0.45, 0.55, 11, 8)), podiumMat);
    post.position.y = 5.5;
    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(11.6, 5.8, 0.65)), podiumMat);
    frame.position.y = 11.2;
    const screen = new THREE.Mesh(track(new THREE.PlaneGeometry(10.8, 5.1)), billboardMat);
    screen.position.set(0, 11.2, 0.36);
    const screenBack = screen.clone();
    screenBack.position.z = -0.36;
    screenBack.rotation.y = Math.PI;
    grp.add(post, frame, screen, screenBack);
    group.add(grp);
    obstacles.push({ x: bb.x, z: bb.z, radius: 1.4 });
  }

  // Wet-Asphalt City Light Reflections (Warm Amber + Cyan + Subtle Indigo Neon Washes)
  const amberWashMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.particleSoftMap,
      color: 0xf97316,
      transparent: true,
      opacity: 0.14,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const cyanWashMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.particleSoftMap,
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const purpleWashMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.particleSoftMap,
      color: 0xd946ef,
      transparent: true,
      opacity: 0.12,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );

  const washGeo = track(new THREE.PlaneGeometry(14, 24));
  washGeo.rotateX(-Math.PI / 2);
  const washMats = [purpleWashMat, cyanWashMat, amberWashMat];

  let washIdx = 0;
  for (let wx = 200; wx <= 510; wx += 32) {
    const wy = getTerrainHeight(wx, 20) + 0.13;
    const wMesh = new THREE.Mesh(washGeo, washMats[washIdx % 3]);
    wMesh.position.set(wx, wy, 20);
    wMesh.rotation.y = Math.PI * 0.5;
    group.add(wMesh);
    washIdx++;
  }
  for (let wz = -150; wz <= 165; wz += 32) {
    const wy = getTerrainHeight(380, wz) + 0.13;
    const wMesh = new THREE.Mesh(washGeo, washMats[washIdx % 3]);
    wMesh.position.set(380, wy, wz);
    group.add(wMesh);
    washIdx++;
  }

  return {
    group,
    obstacles,
    update: (elapsed: number, nightFactor: number, rainFactor: number, playerPos?: THREE.Vector3) => {
      if (fountainPoints && (!playerPos || Math.hypot(playerPos.x - 276, playerPos.z - 80) < 400)) {
        const attr = fountainPoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < fountainBaseMeta.length; i++) {
          const meta = fountainBaseMeta[i];
          const cycle = (elapsed * 0.55 + meta.phase) % 1;
          const arcY = 0.5 + Math.sin(cycle * Math.PI) * meta.maxH;
          const sway = Math.sin(elapsed * 2.2 + meta.phase) * 0.65;
          attr.setXYZ(i, meta.baseX + sway, arcY, meta.baseZ);
        }
        attr.needsUpdate = true;
      }

      const cityWet = THREE.MathUtils.clamp(rainFactor * 0.92 + nightFactor * 0.18, 0, 1);
      cityWetUniform.value = cityWet;
      plazaMat.envMapIntensity = THREE.MathUtils.lerp(0.65, 1.45, cityWet);
      concreteMat.envMapIntensity = THREE.MathUtils.lerp(0.52, 1.15, cityWet);

      glassTowerMat.emissiveIntensity = 0.1 + nightFactor * 1.35;
      for (const m of instancedTowerMats) {
        m.emissiveIntensity = 0.05 + nightFactor * 0.65;
      }
      cyanLedMat.emissiveIntensity = 0.45 + nightFactor * 1.65 + rainFactor * 0.35;
      amberLedMat.emissiveIntensity = 0.45 + nightFactor * 1.7 + rainFactor * 0.35;
      purpleLedMat.emissiveIntensity = 0.48 + nightFactor * 1.75 + rainFactor * 0.35;
      billboardMat.emissiveIntensity =
        0.65 + nightFactor * 0.72 + Math.sin(elapsed * 3.0) * 0.08;
      shopSignMat.emissiveIntensity = 0.42 + nightFactor * 0.95;
      gasSignMat.emissiveIntensity = 0.58 + nightFactor * 0.88;

      const blink = Math.floor(elapsed * 1.6) % 2 === 0;
      redBeaconMat.emissiveIntensity = blink ? 2.6 : 0.15;
      warmInteriorMat.emissiveIntensity = 0.48 + nightFactor * 1.25;
      poolWaterMat.emissiveIntensity = 0.22 + nightFactor * 0.62;

      const wetBoost = Math.max(0.06, rainFactor * 0.65 + nightFactor * 0.28);
      amberWashMat.opacity = Math.min(0.42, wetBoost * 0.38);
      cyanWashMat.opacity = Math.min(0.36, wetBoost * 0.32);
      purpleWashMat.opacity = Math.min(0.38, wetBoost * 0.34);
    },
  };
}
