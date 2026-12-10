import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import { TimeOfDay } from '../types/game';

export interface PBRTextureSet {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

export interface LoadedHDRIEntry {
  raw: THREE.Texture;
  env: THREE.Texture;
}

export interface LoadedAssetPack {
  models: {
    vehicles: {
      bmwM5: THREE.Group;
      ferrari: THREE.Group;
      conceptCoupe: THREE.Group;
      rallyChassis: THREE.Group;
      rallyWheel: THREE.Group;
    };
    nature: {
      palmTree: THREE.Group;
      palmCurved: THREE.Group;
      pineTree: THREE.Group;
      broadleafTree: THREE.Group;
      desertTree: THREE.Group;
      shrub: THREE.Group;
      fern: THREE.Group;
      grassClump: THREE.Group;
      rockCoastal: THREE.Group;
      boulder: THREE.Group;
    };
    city: {
      cityBlock: THREE.Group;
      apartmentFacade: THREE.Group;
      factoryFacade: THREE.Group;
      streetLamp: THREE.Group;
      roadBarrier: THREE.Group;
      streetBench: THREE.Group;
      cafeSet: THREE.Group;
      planterBox: THREE.Group;
      festivalFloodlight: THREE.Group;
    };
  };
  pbrTextures: {
    asphalt: PBRTextureSet;
    sand: PBRTextureSet;
    grass: PBRTextureSet;
    cliff: PBRTextureSet;
    plaza: PBRTextureSet;
    concrete: PBRTextureSet;
    ferrariAo: THREE.Texture;
  };
  hdris: Record<TimeOfDay | 'garage', LoadedHDRIEntry>;
  dispose: () => void;
}

export interface InstanceTransform {
  x: number;
  y: number;
  z: number;
  yaw?: number;
  pitch?: number;
  roll?: number;
  scale?: number;
  scaleX?: number;
  scaleY?: number;
  scaleZ?: number;
  color?: THREE.Color;
}

let cachedPromise: Promise<LoadedAssetPack> | null = null;
let cachedPack: LoadedAssetPack | null = null;

export function getLoadedAssetPack(): LoadedAssetPack | null {
  return cachedPack;
}

function configureTexture(
  tex: THREE.Texture,
  isColor: boolean,
  repeatX = 1,
  repeatY = 1,
  maxAnisotropy = 4,
): THREE.Texture {
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = Math.min(4, maxAnisotropy);
  tex.needsUpdate = true;
  return tex;
}

function subsampleFoliageGeometry(
  geo: THREE.BufferGeometry,
  targetTris: number,
  mats: THREE.Material[] = [],
): THREE.BufferGeometry {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr) return geo;
  const idxAttr = geo.getIndex();
  const totalCount = idxAttr ? idxAttr.count : posAttr.count;
  const totalTris = Math.floor(totalCount / 3);
  if (totalTris <= targetTris) return geo;

  const getIdx = (k: number) => (idxAttr ? idxAttr.getX(k) : k);
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;

  const srcGroups =
    geo.groups && geo.groups.length > 0
      ? geo.groups
      : [{ start: 0, count: totalCount, materialIndex: 0 }];

  // Prioritize leaf / foliage material groups so crowns stay lush when subsampling
  const groupWeights = srcGroups.map((g) => {
    const mName = ((mats[g.materialIndex ?? 0]?.name) || '').toLowerCase();
    const isLeafGrp = /leaf|leaves|twig|fern|grass|shrub|foliage/.test(mName);
    const tris = Math.max(1, Math.floor(g.count / 3));
    return tris * (isLeafGrp ? 1.85 : 0.75);
  });
  const totalWeight = groupWeights.reduce((a, b) => a + b, 0) || 1;

  const remap = new Map<number, number>();
  const newPos: number[] = [];
  const newNorm: number[] | null = normAttr ? [] : null;
  const newUv: number[] | null = uvAttr ? [] : null;
  const newIdx: number[] = [];
  const newGroups: Array<{ start: number; count: number; materialIndex: number }> = [];

  for (let gi = 0; gi < srcGroups.length; gi++) {
    const grp = srcGroups[gi];
    const startTri = Math.floor(grp.start / 3);
    const grpTris = Math.floor(grp.count / 3);
    if (grpTris <= 0) continue;

    const grpBudget = Math.max(
      Math.min(grpTris, 300),
      Math.round(targetTris * (groupWeights[gi] / totalWeight)),
    );

    const quads: number[][] = [];
    for (let offset = 0; offset < grpTris; offset++) {
      const t = startTri + offset;
      if (offset + 1 < grpTris) {
        const a0 = getIdx(t * 3);
        const a1 = getIdx(t * 3 + 1);
        const a2 = getIdx(t * 3 + 2);
        const b0 = getIdx((t + 1) * 3);
        const b1 = getIdx((t + 1) * 3 + 1);
        const b2 = getIdx((t + 1) * 3 + 2);
        let shared = 0;
        if (b0 === a0 || b0 === a1 || b0 === a2) shared++;
        if (b1 === a0 || b1 === a1 || b1 === a2) shared++;
        if (b2 === a0 || b2 === a1 || b2 === a2) shared++;
        if (shared >= 2) {
          quads.push([t, t + 1]);
          offset++;
          continue;
        }
      }
      quads.push([t]);
    }

    const ratio = Math.min(1, grpBudget / grpTris);
    const outGroupStart = newIdx.length;
    let accum = ratio >= 1 ? 1 : 0;
    for (let q = 0; q < quads.length; q++) {
      accum += ratio;
      if (accum >= 1 || ratio >= 0.999) {
        if (ratio < 0.999) accum -= 1;
        for (const t of quads[q]) {
          for (let k = 0; k < 3; k++) {
            const oldV = getIdx(t * 3 + k);
            let nv = remap.get(oldV);
            if (nv === undefined) {
              nv = newPos.length / 3;
              remap.set(oldV, nv);
              newPos.push(posAttr.getX(oldV), posAttr.getY(oldV), posAttr.getZ(oldV));
              if (newNorm && normAttr) {
                newNorm.push(normAttr.getX(oldV), normAttr.getY(oldV), normAttr.getZ(oldV));
              }
              if (newUv && uvAttr) {
                newUv.push(uvAttr.getX(oldV), uvAttr.getY(oldV));
              }
            }
            newIdx.push(nv);
          }
        }
      }
    }
    const outGroupCount = newIdx.length - outGroupStart;
    if (outGroupCount > 0) {
      newGroups.push({
        start: outGroupStart,
        count: outGroupCount,
        materialIndex: grp.materialIndex ?? 0,
      });
    }
  }

  if (newIdx.length < 3) return geo;

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(newPos, 3));
  if (newNorm) out.setAttribute('normal', new THREE.Float32BufferAttribute(newNorm, 3));
  if (newUv) out.setAttribute('uv', new THREE.Float32BufferAttribute(newUv, 2));
  out.setIndex(newIdx);
  if (geo.groups && geo.groups.length > 0) {
    for (const ng of newGroups) {
      out.addGroup(ng.start, ng.count, ng.materialIndex);
    }
  }
  out.computeBoundingBox();
  out.computeBoundingSphere();
  geo.dispose();
  return out;
}

function clusterSimplifyGeometry(
  geo: THREE.BufferGeometry,
  targetTris: number,
  uvBuckets = 4,
): THREE.BufferGeometry {
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!posAttr || geo.groups.length > 1) return geo;
  const idxAttr = geo.getIndex();
  const numTris = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
  if (numTris <= targetTris) return geo;

  const vCount = posAttr.count;
  const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < vCount; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const maxAxis = Math.max(1e-4, maxX - minX, maxY - minY, maxZ - minZ);
  const getIdx = (k: number) => (idxAttr ? idxAttr.getX(k) : k);

  let lo = 6;
  let hi = 72;
  let bestClusters: Array<{ sx: number; sy: number; sz: number; nx: number; ny: number; nz: number; su: number; sv: number; c: number }> = [];
  let bestIdx: number[] = [];

  for (let step = 0; step < 6; step++) {
    const grid = Math.round((lo + hi) * 0.5);
    const cellSize = maxAxis / grid;
    const buckets = new Map<string, number>();
    const vertToCluster = new Int32Array(vCount);
    const clusters: typeof bestClusters = [];

    for (let i = 0; i < vCount; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      const gx = Math.floor((x - minX) / cellSize);
      const gy = Math.floor((y - minY) / cellSize);
      const gz = Math.floor((z - minZ) / cellSize);
      const u = uvAttr ? uvAttr.getX(i) : 0;
      const v = uvAttr ? uvAttr.getY(i) : 0;
      const gu = uvAttr && uvBuckets > 0 ? Math.floor((u - Math.floor(u)) * uvBuckets) : 0;
      const gv = uvAttr && uvBuckets > 0 ? Math.floor((v - Math.floor(v)) * uvBuckets) : 0;
      const key = `${gx}_${gy}_${gz}_${gu}_${gv}`;
      let cid = buckets.get(key);
      if (cid === undefined) {
        cid = clusters.length;
        buckets.set(key, cid);
        clusters.push({ sx: 0, sy: 0, sz: 0, nx: 0, ny: 0, nz: 0, su: 0, sv: 0, c: 0 });
      }
      const cl = clusters[cid];
      cl.sx += x;
      cl.sy += y;
      cl.sz += z;
      if (normAttr) {
        cl.nx += normAttr.getX(i);
        cl.ny += normAttr.getY(i);
        cl.nz += normAttr.getZ(i);
      }
      if (uvAttr) {
        cl.su += u;
        cl.sv += v;
      }
      cl.c++;
      vertToCluster[i] = cid;
    }

    const seen = new Set<string>();
    const outIdx: number[] = [];
    for (let t = 0; t < numTris; t++) {
      const a = vertToCluster[getIdx(t * 3)];
      const b = vertToCluster[getIdx(t * 3 + 1)];
      const c = vertToCluster[getIdx(t * 3 + 2)];
      if (a === b || b === c || a === c) continue;
      const minV = a < b ? (a < c ? a : c) : (b < c ? b : c);
      const maxV = a > b ? (a > c ? a : c) : (b > c ? b : c);
      const midV = a + b + c - minV - maxV;
      const fk = `${minV}_${midV}_${maxV}`;
      if (seen.has(fk)) continue;
      seen.add(fk);
      outIdx.push(a, b, c);
    }

    bestClusters = clusters;
    bestIdx = outIdx;
    const outTris = outIdx.length / 3;
    if (outTris > targetTris * 1.18) hi = grid - 1;
    else if (outTris < targetTris * 0.72) lo = grid + 1;
    else break;
    if (lo > hi) break;
  }

  if (bestIdx.length < 3) return geo;

  const newPos = new Float32Array(bestClusters.length * 3);
  const newNorm = normAttr ? new Float32Array(bestClusters.length * 3) : null;
  const newUv = uvAttr ? new Float32Array(bestClusters.length * 2) : null;

  for (let i = 0; i < bestClusters.length; i++) {
    const cl = bestClusters[i];
    newPos[i * 3] = cl.sx / cl.c;
    newPos[i * 3 + 1] = cl.sy / cl.c;
    newPos[i * 3 + 2] = cl.sz / cl.c;
    if (newNorm) {
      const nl = Math.hypot(cl.nx, cl.ny, cl.nz) || 1;
      newNorm[i * 3] = cl.nx / nl;
      newNorm[i * 3 + 1] = cl.ny / nl;
      newNorm[i * 3 + 2] = cl.nz / nl;
    }
    if (newUv) {
      newUv[i * 2] = cl.su / cl.c;
      newUv[i * 2 + 1] = cl.sv / cl.c;
    }
  }

  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
  if (newNorm) out.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
  if (newUv) out.setAttribute('uv', new THREE.BufferAttribute(newUv, 2));
  out.setIndex(bestIdx);
  out.computeBoundingBox();
  out.computeBoundingSphere();
  geo.dispose();
  return out;
}

function polishLoadedModelMaterials(
  root: THREE.Object3D,
  maxAnisotropy: number,
  isFoliage = false,
  maxTrisPerMesh = 0,
): void {
  if (!root) return;
  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    let isLeafCard = false;

    for (let i = 0; i < mats.length; i++) {
      const mat = mats[i];
      if (!mat) continue;

      // Strip costly full-screen transmission render pass from imported GLBs (e.g. concept_coupe)
      const phys = mat as THREE.MeshPhysicalMaterial;
      if (phys.isMeshPhysicalMaterial && ((phys.transmission ?? 0) > 0 || (phys.iridescence ?? 0) > 0)) {
        const fastMat = new THREE.MeshStandardMaterial({
          name: phys.name,
          color: phys.color,
          map: phys.map,
          normalMap: phys.normalMap,
          roughnessMap: phys.roughnessMap,
          metalnessMap: phys.metalnessMap,
          emissive: phys.emissive,
          emissiveMap: phys.emissiveMap,
          emissiveIntensity: phys.emissiveIntensity,
          roughness: (phys.transmission ?? 0) > 0 ? 0.1 : phys.roughness,
          metalness: (phys.transmission ?? 0) > 0 ? 0.2 : phys.metalness,
          transparent: (phys.transmission ?? 0) > 0 ? true : phys.transparent,
          opacity: (phys.transmission ?? 0) > 0 ? 0.38 : phys.opacity,
          side: phys.side,
        });
        phys.dispose();
        if (Array.isArray(mesh.material)) {
          mesh.material[i] = fastMat;
        } else {
          mesh.material = fastMat;
        }
      }

      const std = (Array.isArray(mesh.material) ? mesh.material[i] : mesh.material) as THREE.MeshStandardMaterial;
      const matName = (std.name || '').toLowerCase();
      if (std.map) std.map.anisotropy = Math.min(4, maxAnisotropy);
      if (std.normalMap) std.normalMap.anisotropy = Math.min(4, maxAnisotropy);
      if (std.roughnessMap) std.roughnessMap.anisotropy = Math.min(4, maxAnisotropy);

      // Clean botanical alpha cutout for scanned leaves/foliage
      if (
        isFoliage &&
        (std.transparent ||
          std.alphaMap ||
          /leaf|leaves|twig|branch|fern|grass|shrub|foliage/.test(matName))
      ) {
        std.envMapIntensity = 0.48;
        if (std.transparent || std.alphaMap || /leaf|leaves|twig|fern|grass|shrub/.test(matName)) {
          isLeafCard = true;
          std.transparent = false;
          std.alphaTest = Math.max(std.alphaTest || 0, 0.36);
          std.side = THREE.DoubleSide;
          std.roughness = Math.min(0.88, Math.max(0.58, std.roughness));
          std.envMapIntensity = 0.38;
          std.needsUpdate = true;
        }
      }
    }

    if (maxTrisPerMesh > 0 && mesh.geometry) {
      if (isFoliage || isLeafCard) {
        mesh.geometry = subsampleFoliageGeometry(mesh.geometry, maxTrisPerMesh, mats);
      } else {
        mesh.geometry = clusterSimplifyGeometry(mesh.geometry, maxTrisPerMesh, 3);
      }
    }
  });
}

export async function preloadAllAssets(
  renderer: THREE.WebGLRenderer,
  onProgress?: (progress01: number, stage: string) => void,
): Promise<LoadedAssetPack> {
  if (cachedPack) {
    onProgress?.(1, 'Ready');
    return cachedPack;
  }
  if (cachedPromise) return cachedPromise;

  cachedPromise = (async () => {
    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy() || 4);

    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/gltf/');
    dracoLoader.preload();

    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);

    const texLoader = new THREE.TextureLoader();
    const rgbeLoader = new RGBELoader();

    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();

    const totalItems = 48;
    let completed = 0;
    const bump = (label: string) => {
      completed++;
      onProgress?.(Math.min(1, completed / totalItems), label);
    };

    const loadGLB = async (
      url: string,
      label: string,
      isFoliage = false,
      maxTrisPerMesh = 0,
    ): Promise<THREE.Group> => {
      try {
        const gltf = await gltfLoader.loadAsync(url);
        const root = gltf.scene || new THREE.Group();
        root.updateMatrixWorld(true);
        polishLoadedModelMaterials(root, maxAniso, isFoliage, maxTrisPerMesh);
        bump(label);
        return root;
      } catch (err) {
        console.error(`[AssetLoader] Failed GLB ${url}:`, err);
        bump(label);
        return new THREE.Group();
      }
    };

    const loadTex = async (
      url: string,
      isColor: boolean,
      repeatX = 1,
      repeatY = 1,
      label = 'Surface Materials',
    ): Promise<THREE.Texture> => {
      try {
        const tex = await texLoader.loadAsync(url);
        configureTexture(tex, isColor, repeatX, repeatY, maxAniso);
        bump(label);
        return tex;
      } catch (err) {
        console.error(`[AssetLoader] Failed Texture ${url}:`, err);
        bump(label);
        const fallback = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
        fallback.needsUpdate = true;
        return fallback;
      }
    };

    const loadPBRSet = async (name: string, rx: number, ry: number): Promise<PBRTextureSet> => {
      const label = `${name.charAt(0).toUpperCase() + name.slice(1)} PBR Surface`;
      const [map, normalMap, roughnessMap] = await Promise.all([
        loadTex(`/assets/3d/textures/${name}_diff.jpg`, true, rx, ry, label),
        loadTex(`/assets/3d/textures/${name}_nor_gl.jpg`, false, rx, ry, label),
        loadTex(`/assets/3d/textures/${name}_rough.jpg`, false, rx, ry, label),
      ]);
      return { map, normalMap, roughnessMap };
    };

    const loadHDRI = async (name: string): Promise<LoadedHDRIEntry> => {
      try {
        const tex = await rgbeLoader.loadAsync(`/assets/3d/hdris/${name}.hdr`);
        tex.mapping = THREE.EquirectangularReflectionMapping;
        const env = pmrem.fromEquirectangular(tex).texture;
        bump(`HDRI ${name}`);
        return { raw: tex, env };
      } catch (err) {
        console.error(`[AssetLoader] Failed HDRI ${name}:`, err);
        bump(`HDRI ${name}`);
        const empty = new THREE.DataTexture(new Uint8Array([120, 160, 210, 255]), 1, 1);
        empty.mapping = THREE.EquirectangularReflectionMapping;
        empty.needsUpdate = true;
        return { raw: empty, env: empty };
      }
    };

    const [
      bmwM5,
      ferrari,
      conceptCoupe,
      rallyChassis,
      rallyWheel,
      palmTree,
      palmCurved,
      pineTree,
      broadleafTree,
      desertTree,
      shrub,
      fern,
      grassClump,
      rockCoastal,
      boulder,
      cityBlock,
      apartmentFacade,
      factoryFacade,
      streetLamp,
      roadBarrier,
      streetBench,
      cafeSet,
      planterBox,
      festivalFloodlight,
      asphalt,
      sand,
      grass,
      cliff,
      plaza,
      concrete,
      ferrariAo,
      hdrMorning,
      hdrAfternoon,
      hdrSunset,
      hdrNight,
      hdrGarage,
    ] = await Promise.all([
      loadGLB('/assets/3d/vehicles/bmw_m5.glb', 'BMW M5 Competition', false, 0),
      loadGLB('/assets/3d/vehicles/ferrari.glb', 'Hero Supercar', false, 0),
      loadGLB('/assets/3d/vehicles/concept_coupe.glb', 'Concept Hypercar', false, 0),
      loadGLB('/assets/3d/vehicles/rally_gt.glb', 'Rally GT', false, 0),
      loadGLB('/assets/3d/vehicles/rally_wheel.glb', 'Rally Wheel', false, 0),
      loadGLB('/assets/3d/nature/palm_tree.glb', 'Coastal Palm', true, 14000),
      loadGLB('/assets/3d/nature/palm_curved.glb', 'Tropical Palm', true, 12000),
      loadGLB('/assets/3d/nature/pine_tree.glb', 'Alpine Pine', true, 9000),
      loadGLB('/assets/3d/nature/broadleaf_tree.glb', 'Broadleaf Tree', true, 18000),
      loadGLB('/assets/3d/nature/desert_tree.glb', 'Desert Tree', true, 12000),
      loadGLB('/assets/3d/nature/shrub.glb', 'Shrubbery', true, 7000),
      loadGLB('/assets/3d/nature/fern.glb', 'Tropical Fern', true, 0),
      loadGLB('/assets/3d/nature/grass_clump.glb', 'Meadow Grass', true, 0),
      loadGLB('/assets/3d/nature/rock_coastal.glb', 'Coastal Rock', false, 0),
      loadGLB('/assets/3d/nature/boulder.glb', 'Canyon Boulder', false, 4500),
      loadGLB('/assets/3d/city/city_block.glb', 'City Architecture', false, 0),
      loadGLB('/assets/3d/city/apartment_facade.glb', 'Urban Apartments', false, 0),
      loadGLB('/assets/3d/city/factory_facade.glb', 'Harbor Industrial', false, 0),
      loadGLB('/assets/3d/city/street_lamp.glb', 'Street Lamps', false, 0),
      loadGLB('/assets/3d/city/road_barrier.glb', 'Road Barriers', false, 3500),
      loadGLB('/assets/3d/city/street_bench.glb', 'Street Seating', false, 0),
      loadGLB('/assets/3d/city/cafe_set.glb', 'Boulevard Cafes', false, 0),
      loadGLB('/assets/3d/city/planter_box.glb', 'City Planters', false, 0),
      loadGLB('/assets/3d/city/festival_floodlight.glb', 'Festival Lighting', false, 0),
      loadPBRSet('asphalt', 2, 1),
      loadPBRSet('sand', 48, 48),
      loadPBRSet('grass', 64, 64),
      loadPBRSet('cliff', 48, 48),
      loadPBRSet('plaza', 12, 12),
      loadPBRSet('concrete', 4, 4),
      loadTex('/assets/3d/vehicles/ferrari_ao.png', true, 1, 1),
      loadHDRI('morning'),
      loadHDRI('afternoon'),
      loadHDRI('sunset'),
      loadHDRI('night'),
      loadHDRI('garage'),
    ]);

    pmrem.dispose();
    dracoLoader.dispose();

    const pack: LoadedAssetPack = {
      models: {
        vehicles: { bmwM5, ferrari, conceptCoupe, rallyChassis, rallyWheel },
        nature: {
          palmTree,
          palmCurved,
          pineTree,
          broadleafTree,
          desertTree,
          shrub,
          fern,
          grassClump,
          rockCoastal,
          boulder,
        },
        city: {
          cityBlock,
          apartmentFacade,
          factoryFacade,
          streetLamp,
          roadBarrier,
          streetBench,
          cafeSet,
          planterBox,
          festivalFloodlight,
        },
      },
      pbrTextures: {
        asphalt,
        sand,
        grass,
        cliff,
        plaza,
        concrete,
        ferrariAo,
      },
      hdris: {
        morning: hdrMorning,
        afternoon: hdrAfternoon,
        sunset: hdrSunset,
        night: hdrNight,
        garage: hdrGarage,
      },
      dispose: () => {
        const disposeObj = (obj?: THREE.Object3D | null) => {
          if (!obj) return;
          obj.traverse((child) => {
            const m = child as THREE.Mesh;
            if (!m.isMesh) return;
            m.geometry?.dispose();
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            for (const mat of mats) mat?.dispose();
          });
        };
        Object.values(pack.models.vehicles).forEach(disposeObj);
        Object.values(pack.models.nature).forEach(disposeObj);
        Object.values(pack.models.city).forEach(disposeObj);
        for (const s of [asphalt, sand, grass, cliff, plaza, concrete]) {
          s.map.dispose();
          s.normalMap.dispose();
          s.roughnessMap.dispose();
        }
        ferrariAo.dispose();
        Object.values(pack.hdris).forEach((h) => {
          h.raw.dispose();
          h.env.dispose();
        });
      },
    };

    cachedPack = pack;
    onProgress?.(1, 'All 3D Assets Loaded');
    return pack;
  })();

  return cachedPromise;
}

/**
 * Normalize a cloned GLB group so bottom sits at y=0, XZ centered at 0,
 * and scaled cleanly to a target height or target max dimension.
 */
export function normalizeModelClone(
  source: THREE.Group,
  opts: {
    targetHeight?: number;
    targetWidth?: number;
    targetDepth?: number;
    targetMaxDim?: number;
    rotateY?: number;
    alignBottom?: boolean;
    centerXZ?: boolean;
  } = {},
): THREE.Group {
  const clone = source.clone(true);
  if (opts.rotateY) {
    clone.rotation.y += opts.rotateY;
  }
  clone.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(clone);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  let scaleFactor = 1;
  if (opts.targetHeight && size.y > 0.0001) {
    scaleFactor = opts.targetHeight / size.y;
  } else if (opts.targetWidth && size.x > 0.0001) {
    scaleFactor = opts.targetWidth / size.x;
  } else if (opts.targetDepth && size.z > 0.0001) {
    scaleFactor = opts.targetDepth / size.z;
  } else if (opts.targetMaxDim) {
    const m = Math.max(size.x, size.y, size.z);
    if (m > 0.0001) scaleFactor = opts.targetMaxDim / m;
  }

  const wrapper = new THREE.Group();
  clone.scale.multiplyScalar(scaleFactor);
  clone.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(clone);
  const scaledCenter = scaledBox.getCenter(new THREE.Vector3());

  if (opts.centerXZ !== false) {
    clone.position.x -= scaledCenter.x;
    clone.position.z -= scaledCenter.z;
  }
  if (opts.alignBottom !== false) {
    clone.position.y -= scaledBox.min.y;
  } else {
    clone.position.y -= center.y * scaleFactor;
  }
  wrapper.add(clone);
  wrapper.updateMatrixWorld(true);
  return wrapper;
}

/**
 * Extract every Mesh + Material from a loaded GLB, normalize its bounds so
 * bottom=0 and XZ centered, and build batched InstancedMeshes across all transforms.
 * Preserves multi-material primitives cleanly with minimal draw calls.
 */
export function createInstancedGroupFromGLB(
  source: THREE.Group,
  transforms: InstanceTransform[],
  parent: THREE.Group,
  opts: {
    targetHeight?: number;
    targetWidth?: number;
    targetMaxDim?: number;
    rotateY?: number;
    castShadow?: boolean;
    receiveShadow?: boolean;
    yOffset?: number;
  } = {},
): THREE.InstancedMesh[] {
  if (transforms.length === 0) return [];

  const normalized = normalizeModelClone(source, {
    targetHeight: opts.targetHeight,
    targetWidth: opts.targetWidth,
    targetMaxDim: opts.targetMaxDim,
    rotateY: opts.rotateY,
    alignBottom: true,
    centerXZ: true,
  });
  normalized.updateMatrixWorld(true);

  const parts: Array<{
    geometry: THREE.BufferGeometry;
    material: THREE.Material;
    localMatrix: THREE.Matrix4;
  }> = [];

  normalized.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    if (mats.length === 1) {
      parts.push({
        geometry: mesh.geometry,
        material: mats[0],
        localMatrix: mesh.matrixWorld.clone(),
      });
    } else if (mesh.geometry.groups && mesh.geometry.groups.length > 0) {
      // Split multi-material groups into separate geometries or keep first valid material per group
      for (let g = 0; g < mesh.geometry.groups.length; g++) {
        const grp = mesh.geometry.groups[g];
        const mat = mats[grp.materialIndex ?? 0] || mats[0];
        const subGeo = mesh.geometry.clone();
        subGeo.clearGroups();
        subGeo.setDrawRange(grp.start, grp.count);
        parts.push({
          geometry: subGeo,
          material: mat,
          localMatrix: mesh.matrixWorld.clone(),
        });
      }
    } else {
      parts.push({
        geometry: mesh.geometry,
        material: mats[0],
        localMatrix: mesh.matrixWorld.clone(),
      });
    }
  });

  if (parts.length === 0) return [];

  // Split instances into 340m spatial grid chunks so Three.js frustum-culls out-of-view sections
  const CHUNK_SIZE = 340;
  const chunkBuckets = new Map<string, InstanceTransform[]>();
  if (transforms.length > 24) {
    for (let i = 0; i < transforms.length; i++) {
      const t = transforms[i];
      const cx = Math.floor(t.x / CHUNK_SIZE);
      const cz = Math.floor(t.z / CHUNK_SIZE);
      const key = `${cx}_${cz}`;
      let arr = chunkBuckets.get(key);
      if (!arr) {
        arr = [];
        chunkBuckets.set(key, arr);
      }
      arr.push(t);
    }
  } else {
    chunkBuckets.set('all', transforms);
  }

  const dummy = new THREE.Object3D();
  const finalMatrix = new THREE.Matrix4();
  const created: THREE.InstancedMesh[] = [];

  for (const chunkTransforms of chunkBuckets.values()) {
    for (const part of parts) {
      const inst = new THREE.InstancedMesh(part.geometry, part.material, chunkTransforms.length);
      inst.castShadow = opts.castShadow ?? true;
      inst.receiveShadow = opts.receiveShadow ?? false;

      for (let i = 0; i < chunkTransforms.length; i++) {
        const t = chunkTransforms[i];
        dummy.position.set(t.x, t.y + (opts.yOffset ?? 0), t.z);
        dummy.rotation.set(t.pitch ?? 0, t.yaw ?? 0, t.roll ?? 0);
        const sx = t.scaleX ?? t.scale ?? 1;
        const sy = t.scaleY ?? t.scale ?? 1;
        const sz = t.scaleZ ?? t.scale ?? 1;
        dummy.scale.set(sx, sy, sz);
        dummy.updateMatrix();

        finalMatrix.multiplyMatrices(dummy.matrix, part.localMatrix);
        inst.setMatrixAt(i, finalMatrix);
        if (t.color) {
          inst.setColorAt(i, t.color);
        }
      }

      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      parent.add(inst);
      created.push(inst);
    }
  }

  return created;
}
