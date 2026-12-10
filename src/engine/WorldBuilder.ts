import * as THREE from 'three';
import {
  COMPILED_ROADS,
  CompiledRoad,
  LANDMARKS,
  RACE_EVENTS,
  WATER_LEVEL,
  WORLD_RADIUS,
  getBiomeAt,
  getNearestRoadInfo,
  getTerrainHeight,
} from '../data/worldData';
import {
  InstanceTransform,
  LoadedAssetPack,
  createInstancedGroupFromGLB,
} from './AssetLoader';
import { ProceduralTexturePack } from './ProceduralTextures';
import { buildMegaCity } from './CityBuilder';

export interface ObstacleBox {
  x: number;
  z: number;
  radius: number;
  halfW?: number;
  halfD?: number;
  yaw?: number;
}

export interface BuiltWorld {
  group: THREE.Group;
  oceanMesh: THREE.Mesh;
  roadMaterial: THREE.MeshStandardMaterial;
  buildingMaterial: THREE.MeshStandardMaterial;
  waterfallPoints: THREE.Points;
  eventBeacons: THREE.Mesh[];
  balloons: Array<{ group: THREE.Group; baseX: number; baseY: number; baseZ: number; phase: number }>;
  racingLineGroup: THREE.Group;
  obstacles: ObstacleBox[];
  update: (
    elapsed: number,
    nightFactor: number,
    rainFactor: number,
    sunDirection?: THREE.Vector3,
    sunColor?: THREE.Color,
    skyHorizonColor?: THREE.Color,
    skyTopColor?: THREE.Color,
    playerPos?: THREE.Vector3,
  ) => void;
  updateRacingLine: (
    targetX: number,
    targetZ: number,
    playerX: number,
    playerZ: number,
    elapsed?: number,
  ) => void;
  dispose: () => void;
}

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 31.7) * 43758.5453123;
  return s - Math.floor(s);
}

function buildRoadRibbonGeometry(road: CompiledRoad): THREE.BufferGeometry {
  const samples = road.samples;
  const count = samples.length;
  const halfW = road.width * 0.5;

  const positions = new Float32Array(count * 2 * 3);
  const uvs = new Float32Array(count * 2 * 2);
  const indices: number[] = [];

  let accumDist = 0;

  for (let i = 0; i < count; i++) {
    const s = samples[i];
    if (i > 0) {
      const prev = samples[i - 1];
      accumDist += Math.hypot(s.x - prev.x, s.z - prev.z);
    }
    const len = Math.hypot(s.tx, s.tz) || 1;
    const nx = -s.tz / len;
    const nz = s.tx / len;

    const lx = s.x - nx * halfW;
    const lz = s.z - nz * halfW;
    const rx = s.x + nx * halfW;
    const rz = s.z + nz * halfW;

    const vIdx = i * 2;
    positions[vIdx * 3] = lx;
    positions[vIdx * 3 + 1] = s.y + 0.08;
    positions[vIdx * 3 + 2] = lz;

    positions[(vIdx + 1) * 3] = rx;
    positions[(vIdx + 1) * 3 + 1] = s.y + 0.08;
    positions[(vIdx + 1) * 3 + 2] = rz;

    const vCoord = accumDist / 14;
    uvs[vIdx * 2] = 0;
    uvs[vIdx * 2 + 1] = vCoord;
    uvs[(vIdx + 1) * 2] = 1;
    uvs[(vIdx + 1) * 2 + 1] = vCoord;

    if (i < count - 1) {
      const a = vIdx;
      const b = vIdx + 1;
      const c = vIdx + 2;
      const d = vIdx + 3;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function buildRoadCurbGeometry(road: CompiledRoad, side: -1 | 1): THREE.BufferGeometry {
  const samples = road.samples;
  const count = samples.length;
  const innerOffset = road.width * 0.5 + 0.02;
  const outerOffset = road.width * 0.5 + 1.9;

  const positions = new Float32Array(count * 2 * 3);
  const indices: number[] = [];

  for (let i = 0; i < count; i++) {
    const s = samples[i];
    const len = Math.hypot(s.tx, s.tz) || 1;
    const nx = -s.tz / len;
    const nz = s.tx / len;

    const vIdx = i * 2;
    positions[vIdx * 3] = s.x + nx * innerOffset * side;
    positions[vIdx * 3 + 1] = s.y + 0.2;
    positions[vIdx * 3 + 2] = s.z + nz * innerOffset * side;

    positions[(vIdx + 1) * 3] = s.x + nx * outerOffset * side;
    positions[(vIdx + 1) * 3 + 1] = s.y + 0.22;
    positions[(vIdx + 1) * 3 + 2] = s.z + nz * outerOffset * side;

    if (i < count - 1) {
      const a = vIdx;
      const b = vIdx + 1;
      const c = vIdx + 2;
      const d = vIdx + 3;
      if (side > 0) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildOpenWorld(
  textures: ProceduralTexturePack,
  assets: LoadedAssetPack | null,
  isSoftwareGl: boolean,
): BuiltWorld {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const obstacles: ObstacleBox[] = [];

  // ============================================================================
  // 1. MULTI-BIOME PHOTOREALISTIC TERRAIN WITH POLY HAVEN PBR SPLAT MAPS
  // ============================================================================
  const terrainSize = WORLD_RADIUS * 2.35;
  const segs = isSoftwareGl ? 140 : 210;
  const terrainGeo = track(new THREE.PlaneGeometry(terrainSize, terrainSize, segs, segs));
  terrainGeo.rotateX(-Math.PI / 2);

  const posAttr = terrainGeo.attributes.position as THREE.BufferAttribute;
  const vertCount = posAttr.count;

  for (let i = 0; i < vertCount; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i);
    posAttr.setY(i, getTerrainHeight(x, z));
  }
  terrainGeo.computeVertexNormals();

  const normAttr = terrainGeo.attributes.normal as THREE.BufferAttribute;
  const colors = new Float32Array(vertCount * 3);
  const cTmp = new THREE.Color();
  const rockCol = new THREE.Color();

  for (let i = 0; i < vertCount; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const ny = normAttr.getY(i);
    const slope = Math.max(0, 1 - ny);

    const biome = getBiomeAt(x, z);
    const roadInfo = getNearestRoadInfo(x, z);

    if (y <= WATER_LEVEL + 0.35) {
      cTmp.setHex(0x8e7c58);
    } else if (y <= WATER_LEVEL + 1.65) {
      cTmp.setHex(0xdfd0a7);
    } else if (roadInfo && roadInfo.dist < roadInfo.road.width * 0.92) {
      cTmp.setHex(biome === 'Desert Region' ? 0xa37c52 : 0x52574f);
    } else if (biome === 'Modern City') {
      cTmp.setHex(0x434a54);
    } else if (biome === 'Tropical Coast') {
      const grassMix = Math.min(1, Math.max(0, (y - 4.2) / 5.5));
      cTmp.setHex(0xdfd0a7).lerp(new THREE.Color(0x4b8744), grassMix);
    } else if (biome === 'Mountain Region') {
      if (y > 54) cTmp.setHex(0xdbe4ee);
      else if (y > 30) cTmp.setHex(0x636b75);
      else cTmp.setHex(0x3a6340);
    } else if (biome === 'Desert Region') {
      const duneTone = Math.sin(x * 0.03 + z * 0.025) * 0.04;
      if (y > 16) {
        cTmp.setRGB(0.76 + duneTone, 0.45 + duneTone * 0.5, 0.28);
      } else {
        cTmp.setRGB(0.84 + duneTone, 0.66 + duneTone * 0.6, 0.43);
      }
    } else {
      const shade = (Math.sin(x * 0.02) + Math.cos(z * 0.02)) * 0.045;
      cTmp.setRGB(0.32 + shade, 0.54 + shade, 0.26);
    }

    if (slope > 0.09 && y > WATER_LEVEL + 1.0) {
      const rockBlend = Math.min(1, (slope - 0.09) * 5.2);
      rockCol.setHex(biome === 'Desert Region' ? 0x9b5b3d : 0x626973);
      cTmp.lerp(rockCol, rockBlend);
    }

    colors[i * 3] = cTmp.r;
    colors[i * 3 + 1] = cTmp.g;
    colors[i * 3 + 2] = cTmp.b;
  }

  terrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const grassPbr = assets?.pbrTextures.grass;
  const sandPbr = assets?.pbrTextures.sand;
  const cliffPbr = assets?.pbrTextures.cliff;

  const terrainWetUniform = { value: 0.0 };
  const terrainMat = track(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: grassPbr?.map ?? textures.terrainDetailMap,
      normalMap: cliffPbr?.normalMap ?? grassPbr?.normalMap ?? textures.terrainNormalMap,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughness: 0.94,
      metalness: 0.01,
      envMapIntensity: 0.12,
    }),
  );

  // World-space multi-biome PBR splat shader blending grass, coastal sand, and stratified cliff rock!
  if (grassPbr && sandPbr && cliffPbr) {
    terrainMat.customProgramCacheKey = () => 'terrain-tribiome-v2';
    terrainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uGrassTex = { value: grassPbr.map };
      shader.uniforms.uSandTex = { value: sandPbr.map };
      shader.uniforms.uCliffTex = { value: cliffPbr.map };
      shader.uniforms.uTerrainWetness = terrainWetUniform;
      shader.vertexShader =
        `varying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNorm;\n` +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vTerrainWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
          vTerrainWorldNorm = normalize(mat3(modelMatrix) * objectNormal);`,
        );
      shader.fragmentShader =
        `uniform sampler2D uGrassTex;\nuniform sampler2D uSandTex;\nuniform sampler2D uCliffTex;\nuniform float uTerrainWetness;\nvarying vec3 vTerrainWorldPos;\nvarying vec3 vTerrainWorldNorm;\n` +
        shader.fragmentShader.replace(
          '#include <map_fragment>',
          `vec2 tUvA = vTerrainWorldPos.xz * 0.065;
          vec2 tUvB = vTerrainWorldPos.xz * 0.017;
          vec3 gSample = mix(texture2D(uGrassTex, tUvA).rgb, texture2D(uGrassTex, tUvB).rgb, 0.42);
          vec3 sSample = mix(texture2D(uSandTex, tUvA).rgb, texture2D(uSandTex, tUvB).rgb, 0.42);
          vec3 cSample = mix(texture2D(uCliffTex, tUvA * 0.85).rgb, texture2D(uCliffTex, tUvB * 0.85).rgb, 0.45);
          float slopeW = smoothstep(0.08, 0.28, 1.0 - clamp(vTerrainWorldNorm.y, 0.0, 1.0));
          float lowShoreW = 1.0 - smoothstep(1.2, 5.2, vTerrainWorldPos.y);
          float coastRegionW = smoothstep(615.0, 705.0, vTerrainWorldPos.x) * (1.0 - smoothstep(4.5, 11.5, vTerrainWorldPos.y));
          float desertRegionW = smoothstep(-100.0, -210.0, vTerrainWorldPos.x) * smoothstep(140.0, 260.0, vTerrainWorldPos.z);
          float beachW = clamp(max(lowShoreW, max(coastRegionW, desertRegionW)), 0.0, 1.0);
          vec3 pbrMix = mix(gSample, sSample, beachW);
          pbrMix = mix(pbrMix, cSample, slopeW);
          diffuseColor.rgb *= mix(vec3(1.0), pbrMix * 1.38, 0.82);
          diffuseColor.rgb *= mix(1.0, 0.74, uTerrainWetness);`,
        );
    };
  }

  const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);

  // ============================================================================
  // 2. SINGLE-PASS REALISTIC ANIMATED OCEAN SHADER + COASTAL SURF FOAM
  // ============================================================================
  const oceanGeo = track(new THREE.PlaneGeometry(5400, 5400, 1, 1));
  oceanGeo.rotateX(-Math.PI / 2);

  const oceanUniforms = {
    uTime: { value: 0 },
    uNormalMap: { value: textures.waterNormalsMap },
    uSunDir: { value: new THREE.Vector3(0.4, 0.5, 0.7).normalize() },
    uSunColor: { value: new THREE.Color(0xfff4d8) },
    uSkyHorizon: { value: new THREE.Color(0x4b9ee3) },
    uSkyTop: { value: new THREE.Color(0x0369a1) },
    uFogColor: { value: new THREE.Color(0x4b9ee3) },
    uFogDensity: { value: 0.00024 },
    uRainFactor: { value: 0.0 },
  };

  const oceanMat = track(
    new THREE.ShaderMaterial({
      uniforms: oceanUniforms,
      transparent: true,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform sampler2D uNormalMap;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uSkyHorizon;
        uniform vec3 uSkyTop;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uRainFactor;

        varying vec3 vWorldPos;

        void main() {
          vec2 uv1 = vWorldPos.xz * 0.015 + vec2(uTime * 0.018, uTime * 0.012);
          vec2 uv2 = vWorldPos.xz * 0.038 - vec2(uTime * 0.022, -uTime * 0.016);
          vec3 n1 = texture2D(uNormalMap, uv1).xyz * 2.0 - 1.0;
          vec3 n2 = texture2D(uNormalMap, uv2).xyz * 2.0 - 1.0;
          float chop = mix(0.28, 0.52, uRainFactor);
          vec3 waveN = normalize(vec3((n1.x + n2.x) * chop, 1.0, (n1.y + n2.y) * chop));

          vec3 viewVec = cameraPosition - vWorldPos;
          float viewDist = length(viewVec);
          vec3 viewDir = viewVec / max(viewDist, 0.001);

          float ndv = clamp(dot(viewDir, waveN), 0.0, 1.0);
          float fresnel = 0.03 + 0.97 * pow(1.0 - ndv, 4.2);

          vec3 reflDir = reflect(-viewDir, waveN);
          float reflElev = clamp(reflDir.y, 0.0, 1.0);
          vec3 skyRefl = mix(uSkyHorizon, uSkyTop, pow(reflElev, 0.55));

          vec3 halfVec = normalize(uSunDir + viewDir);
          float specBroad = pow(max(dot(waveN, halfVec), 0.0), 64.0) * 0.25;
          float specSharp = pow(max(dot(waveN, halfVec), 0.0), 480.0) * 2.2;
          vec3 sunSpec = uSunColor * (specBroad + specSharp);

          float radial = length(vWorldPos.xz);
          float shallowMask = smoothstep(1080.0, 740.0, radial);
          vec3 deepCol = vec3(0.012, 0.14, 0.26);
          vec3 shallowCol = vec3(0.035, 0.39, 0.48);
          vec3 waterBody = mix(deepCol, shallowCol, shallowMask);

          vec3 col = mix(waterBody, skyRefl * 0.78, clamp(fresnel * 0.68, 0.0, 0.72)) + sunSpec;

          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * viewDist * viewDist);
          col = mix(col, uFogColor * 0.85, clamp(fogFactor, 0.0, 0.92));

          float alpha = mix(0.84, 0.97, clamp(fresnel + (1.0 - shallowMask) * 0.5, 0.0, 1.0));
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    }),
  );
  const oceanMesh = new THREE.Mesh(oceanGeo, oceanMat);
  oceanMesh.position.y = WATER_LEVEL;
  group.add(oceanMesh);

  const surfMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xe0f2fe,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const surfFoam = new THREE.Mesh(track(new THREE.PlaneGeometry(5.5, 520)), surfMat);
  surfFoam.rotation.x = -Math.PI / 2;
  surfFoam.position.set(734, WATER_LEVEL + 0.08, 200);
  group.add(surfFoam);

  // ============================================================================
  // 3. REAL POLY HAVEN PBR ASPHALT ROADS + CRISP LANE MARKINGS & CROSSWALKS
  // ============================================================================
  const asphaltPbr = assets?.pbrTextures.asphalt;
  const concretePbr = assets?.pbrTextures.concrete;

  const roadMaterial = track(
    new THREE.MeshStandardMaterial({
      map: asphaltPbr?.map ?? textures.asphaltMap,
      normalMap: asphaltPbr?.normalMap ?? textures.asphaltNormalMap,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: asphaltPbr?.roughnessMap ?? textures.asphaltRoughnessMap,
      roughness: 0.62,
      metalness: 0.08,
      envMapIntensity: 1.05,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );

  const roadWetUniform = { value: 0.0 };
  const roadRainUniform = { value: 0.0 };
  const roadTimeUniform = { value: 0.0 };

  // Overlay crisp double amber center lines, white lane markings, and wet-puddle mirror sheen + raindrop ripples onto Poly Haven asphalt
  roadMaterial.customProgramCacheKey = () => 'road-markings-wet-v3';
  roadMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.uRoadWetness = roadWetUniform;
    shader.uniforms.uRoadRain = roadRainUniform;
    shader.uniforms.uRoadTime = roadTimeUniform;
    shader.vertexShader =
      `varying vec2 vRoadMarkUv;\nvarying vec3 vRoadWorldPos;\n` +
      shader.vertexShader
        .replace('#include <uv_vertex>', `#include <uv_vertex>\nvRoadMarkUv = uv;`)
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>\nvRoadWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
        );
    shader.fragmentShader =
      `uniform float uRoadWetness;\nuniform float uRoadRain;\nuniform float uRoadTime;\nvarying vec2 vRoadMarkUv;\nvarying vec3 vRoadWorldPos;\n` +
      shader.fragmentShader
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          float distCenter = abs(vRoadMarkUv.x - 0.5);
          float centerDouble = smoothstep(0.022, 0.017, distCenter) - smoothstep(0.008, 0.004, distCenter);
          float dashPhase = fract(vRoadMarkUv.y * 0.45);
          float laneDash = step(0.45, dashPhase) * (
            smoothstep(0.011, 0.006, abs(vRoadMarkUv.x - 0.25)) +
            smoothstep(0.011, 0.006, abs(vRoadMarkUv.x - 0.75))
          );
          float edgeLine = smoothstep(0.013, 0.008, abs(vRoadMarkUv.x - 0.045)) +
                           smoothstep(0.013, 0.008, abs(vRoadMarkUv.x - 0.955));
          // Authentic racing rubber wear grooves & wet puddle mask
          float tireWearL = smoothstep(0.09, 0.02, abs(vRoadMarkUv.x - 0.36));
          float tireWearR = smoothstep(0.09, 0.02, abs(vRoadMarkUv.x - 0.64));
          float puddleWave = sin(vRoadWorldPos.x * 0.14 + sin(vRoadWorldPos.z * 0.09) * 1.8) *
                             cos(vRoadWorldPos.z * 0.13 - sin(vRoadWorldPos.x * 0.07) * 1.6);
          float puddleMask = smoothstep(0.02, 0.42, puddleWave + (tireWearL + tireWearR) * 0.25);

          diffuseColor.rgb *= mix(1.0, 0.78, clamp((tireWearL + tireWearR) * 0.45, 0.0, 0.5));
          diffuseColor.rgb *= mix(1.0, 0.46, puddleMask * uRoadWetness);

          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.68, 0.14), clamp(centerDouble, 0.0, 0.92));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.92, 0.94, 0.96), clamp(laneDash * 0.68 + edgeLine * 0.82, 0.0, 0.92));`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
          float rPuddleWave = sin(vRoadWorldPos.x * 0.14 + sin(vRoadWorldPos.z * 0.09) * 1.8) *
                              cos(vRoadWorldPos.z * 0.13 - sin(vRoadWorldPos.x * 0.07) * 1.6);
          float rPuddle = smoothstep(0.02, 0.42, rPuddleWave);
          vec2 ripUv = vRoadWorldPos.xz * 1.15;
          vec2 ripCellA = fract(ripUv) - 0.5;
          vec2 ripCellB = fract(ripUv * 1.47 + vec2(0.37, 0.61)) - 0.5;
          float rRingA = sin(length(ripCellA) * 26.0 - uRoadTime * 11.5) * smoothstep(0.46, 0.05, length(ripCellA));
          float rRingB = sin(length(ripCellB) * 24.0 - uRoadTime * 9.8 + 2.1) * smoothstep(0.44, 0.05, length(ripCellB));
          float ripple = max(0.0, (rRingA + rRingB) * 0.5) * rPuddle * uRoadRain;
          float wetRough = mix(0.24, 0.035 + ripple * 0.16, rPuddle);
          roughnessFactor = mix(roughnessFactor, wetRough, uRoadWetness);`,
        );
  };

  const dirtMaterial = track(
    new THREE.MeshStandardMaterial({
      map: textures.dirtRoadMap,
      normalMap: textures.dirtRoadNormalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughness: 0.94,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const curbMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x949ba5,
      map: concretePbr?.map ?? null,
      normalMap: concretePbr?.normalMap ?? textures.terrainNormalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.85,
      metalness: 0.04,
    }),
  );

  for (const road of COMPILED_ROADS) {
    const rGeo = track(buildRoadRibbonGeometry(road));
    const rMesh = new THREE.Mesh(
      rGeo,
      road.surface === 'asphalt' ? roadMaterial : dirtMaterial,
    );
    rMesh.receiveShadow = true;
    group.add(rMesh);

    if (
      road.id === 'city-ave-ew' ||
      road.id === 'city-ave-ns' ||
      road.id === 'city-ring-loop' ||
      road.id === 'city-west-industrial'
    ) {
      const curbL = new THREE.Mesh(track(buildRoadCurbGeometry(road, -1)), curbMat);
      const curbR = new THREE.Mesh(track(buildRoadCurbGeometry(road, 1)), curbMat);
      curbL.receiveShadow = true;
      curbR.receiveShadow = true;
      group.add(curbL, curbR);
    }
  }

  const zebraMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.72,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const zebraGeo = track(new THREE.PlaneGeometry(0.65, 3.2));
  zebraGeo.rotateX(-Math.PI / 2);

  const stopBarMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const stopBarGeo = track(new THREE.PlaneGeometry(10.5, 0.65));
  stopBarGeo.rotateX(-Math.PI / 2);

  const turnArrowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.chevronArrowMap,
      transparent: true,
      opacity: 0.65,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const turnArrowGeo = track(new THREE.PlaneGeometry(1.6, 3.2));
  turnArrowGeo.rotateX(-Math.PI / 2);

  const intersections = [
    { x: 380, z: 20 },
    { x: 380, z: -155 },
    { x: 380, z: 165 },
    { x: 230, z: 20 },
    { x: 495, z: 20 },
    { x: 380, z: -220 },
  ];
  for (const ix of intersections) {
    const iy = getTerrainHeight(ix.x, ix.z) + 0.11;
    for (const dirZ of [-10.5, 10.5]) {
      for (let s = -5.5; s <= 5.5; s += 1.55) {
        const stripe = new THREE.Mesh(zebraGeo, zebraMat);
        stripe.position.set(ix.x + s, iy, ix.z + dirZ);
        group.add(stripe);
      }
      // Transverse stop line bar 4.5m before crosswalk
      const stopBar = new THREE.Mesh(stopBarGeo, stopBarMat);
      stopBar.position.set(ix.x, iy, ix.z + (dirZ > 0 ? dirZ + 4.2 : dirZ - 4.2));
      group.add(stopBar);

      // Lane direction turning arrows painted on approach lanes
      for (const lx of [-2.8, 2.8]) {
        const arrow = new THREE.Mesh(turnArrowGeo, turnArrowMat);
        arrow.position.set(ix.x + lx, iy, ix.z + (dirZ > 0 ? dirZ + 12 : dirZ - 12));
        arrow.rotation.y = dirZ > 0 ? Math.PI : 0;
        group.add(arrow);
      }
    }
  }

  // ============================================================================
  // 4. HIGHWAY GUARDRAILS, REAL GLB ROAD BARRIERS & REAL GLB STREET LAMPS
  // ============================================================================
  const loopSamples = COMPILED_ROADS[0].samples;
  const railSegments: Array<{ x: number; y: number; z: number; yaw: number; len: number }> = [];
  const barrierTransforms: InstanceTransform[] = [];

  for (let i = 0; i < loopSamples.length - 1; i += 2) {
    const a = loopSamples[i];
    const b = loopSamples[Math.min(i + 2, loopSamples.length - 1)];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const yaw = Math.atan2(dx, dz);
    const nx = -dz / len;
    const nz = dx / len;
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    const halfW = 9.8;
    railSegments.push({ x: mx - nx * halfW, y: my, z: mz - nz * halfW, yaw, len });
    railSegments.push({ x: mx + nx * halfW, y: my, z: mz + nz * halfW, yaw, len });

    // Place concrete GLB Jersey barriers along Coastal Racing Festival curves!
    if (mx > 640 && mz > 70 && mz < 320 && i % 4 === 0) {
      barrierTransforms.push({
        x: mx - nx * 10.5,
        y: my,
        z: mz - nz * 10.5,
        yaw: yaw + Math.PI * 0.5,
      });
    }
  }

  if (assets?.models.city.roadBarrier && barrierTransforms.length > 0) {
    createInstancedGroupFromGLB(assets.models.city.roadBarrier, barrierTransforms, group, {
      targetWidth: 3.4,
      castShadow: !isSoftwareGl,
      receiveShadow: true,
    });
  }

  const railGeo = track(new THREE.BoxGeometry(0.18, 0.46, 1));
  const postGeo = track(new THREE.BoxGeometry(0.14, 0.9, 0.14));
  const reflectorGeo = track(new THREE.BoxGeometry(0.16, 0.12, 0.08));
  const railMat = track(
    new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.34, metalness: 0.82 }),
  );
  const reflectorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.55,
      roughness: 0.25,
    }),
  );

  const railInst = new THREE.InstancedMesh(railGeo, railMat, railSegments.length);
  const postInst = new THREE.InstancedMesh(postGeo, railMat, railSegments.length);
  const reflInst = new THREE.InstancedMesh(
    reflectorGeo,
    reflectorMat,
    Math.ceil(railSegments.length / 2),
  );

  const dummy = new THREE.Object3D();
  let reflIdx = 0;
  railSegments.forEach((seg, idx) => {
    dummy.position.set(seg.x, seg.y + 0.62, seg.z);
    dummy.rotation.set(0, seg.yaw, 0);
    dummy.scale.set(1, 1, seg.len * 1.03);
    dummy.updateMatrix();
    railInst.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(seg.x, seg.y + 0.42, seg.z);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    postInst.setMatrixAt(idx, dummy.matrix);

    if (idx % 2 === 0 && reflIdx < reflInst.count) {
      dummy.position.set(seg.x, seg.y + 0.9, seg.z);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      reflInst.setMatrixAt(reflIdx++, dummy.matrix);
    }
  });
  railInst.instanceMatrix.needsUpdate = true;
  postInst.instanceMatrix.needsUpdate = true;
  reflInst.instanceMatrix.needsUpdate = true;
  railInst.computeBoundingSphere();
  postInst.computeBoundingSphere();
  reflInst.computeBoundingSphere();
  group.add(railInst, postInst, reflInst);

  // Real Poly Haven GLB Street Lamps along City Avenues & Coastal Highway
  const lampTransforms: InstanceTransform[] = [];
  for (const r of COMPILED_ROADS) {
    if (
      r.id !== 'city-ave-ew' &&
      r.id !== 'city-ave-ns' &&
      r.id !== 'city-ring-loop' &&
      r.id !== 'city-west-industrial'
    ) {
      continue;
    }
    const step = r.id === 'city-ring-loop' ? 14 : 9;
    for (let i = 4; i < r.samples.length - 4; i += step) {
      const s = r.samples[i];
      const len = Math.hypot(s.tx, s.tz) || 1;
      const nx = -s.tz / len;
      const nz = s.tx / len;
      const side = Math.floor(i / step) % 2 === 0 ? 1 : -1;
      const off = r.width * 0.5 + 1.1;
      lampTransforms.push({
        x: s.x + nx * off * side,
        y: s.y,
        z: s.z + nz * off * side,
        yaw: Math.atan2(-nx * side, -nz * side),
      });
    }
  }
  for (let i = 6; i < loopSamples.length - 6; i += 10) {
    const s = loopSamples[i];
    if (s.x < 150 && s.z > 0) continue;
    const len = Math.hypot(s.tx, s.tz) || 1;
    const nx = -s.tz / len;
    const nz = s.tx / len;
    const off = 10.6;
    lampTransforms.push({
      x: s.x + nx * off,
      y: s.y,
      z: s.z + nz * off,
      yaw: Math.atan2(-nx, -nz),
    });
  }

  const lampGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef3c7,
      emissive: 0xffd28a,
      emissiveIntensity: 0.6,
      roughness: 0.2,
    }),
  );

  const lampPoolMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.particleSoftMap,
      color: 0xffb85c,
      transparent: true,
      opacity: 0.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );

  if (assets?.models.city.streetLamp && lampTransforms.length > 0) {
    createInstancedGroupFromGLB(assets.models.city.streetLamp, lampTransforms, group, {
      targetHeight: 7.4,
      castShadow: !isSoftwareGl,
      receiveShadow: false,
    });

    // Warm emissive lantern glow bulb sitting cleanly inside each GLB street lamp crown
    const bulbGeo = track(new THREE.SphereGeometry(0.26, 8, 6));
    const bulbInst = new THREE.InstancedMesh(bulbGeo, lampGlowMat, lampTransforms.length);
    const poolGeo = track(new THREE.PlaneGeometry(13.5, 13.5));
    poolGeo.rotateX(-Math.PI / 2);
    const poolInst = new THREE.InstancedMesh(poolGeo, lampPoolMat, lampTransforms.length);
    lampTransforms.forEach((lp, idx) => {
      dummy.position.set(lp.x, lp.y + 6.95, lp.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      bulbInst.setMatrixAt(idx, dummy.matrix);

      // Soft warm ground illumination pool projected onto road & curb beneath each streetlamp
      const fwdX = Math.sin(lp.yaw ?? 0) * 2.4;
      const fwdZ = Math.cos(lp.yaw ?? 0) * 2.4;
      dummy.position.set(lp.x + fwdX, lp.y + 0.15, lp.z + fwdZ);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poolInst.setMatrixAt(idx, dummy.matrix);
    });
    bulbInst.instanceMatrix.needsUpdate = true;
    bulbInst.computeBoundingSphere();
    poolInst.instanceMatrix.needsUpdate = true;
    poolInst.computeBoundingSphere();
    group.add(bulbInst, poolInst);
  }

  // City Intersection Traffic Signals
  const signalRedMats: THREE.MeshStandardMaterial[] = [];
  const signalAmberMats: THREE.MeshStandardMaterial[] = [];
  const signalGreenMats: THREE.MeshStandardMaterial[] = [];
  const signalBodyMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5 }));
  const lampPoleMat = track(
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.78 }),
  );
  const sigLampGeo = track(new THREE.SphereGeometry(0.14, 10, 8));

  for (const ix of intersections.slice(0, 3)) {
    const iy = getTerrainHeight(ix.x, ix.z);
    for (const axis of [0, 1]) {
      const sigGroup = new THREE.Group();
      const offsetX = axis === 0 ? -9.5 : 9.5;
      const offsetZ = axis === 0 ? -9.5 : 9.5;
      sigGroup.position.set(ix.x + offsetX, iy, ix.z + offsetZ);
      sigGroup.rotation.y = axis === 0 ? 0 : Math.PI * 0.5;

      const mast = new THREE.Mesh(track(new THREE.CylinderGeometry(0.11, 0.14, 6.2, 8)), lampPoleMat);
      mast.position.y = 3.1;
      const bar = new THREE.Mesh(track(new THREE.BoxGeometry(5.6, 0.14, 0.14)), lampPoleMat);
      bar.position.set(2.8, 6.0, 0);
      const housing = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 1.15, 0.34)), signalBodyMat);
      housing.position.set(4.5, 5.6, 0);

      const rMat = track(
        new THREE.MeshStandardMaterial({ color: 0x3f1d1d, emissive: 0xef4444, emissiveIntensity: 0 }),
      );
      const aMat = track(
        new THREE.MeshStandardMaterial({ color: 0x422006, emissive: 0xf59e0b, emissiveIntensity: 0 }),
      );
      const gMat = track(
        new THREE.MeshStandardMaterial({ color: 0x052e16, emissive: 0x22c55e, emissiveIntensity: 0 }),
      );
      signalRedMats.push(rMat);
      signalAmberMats.push(aMat);
      signalGreenMats.push(gMat);

      const rL = new THREE.Mesh(sigLampGeo, rMat);
      rL.position.set(4.5, 5.95, 0.18);
      const aL = new THREE.Mesh(sigLampGeo, aMat);
      aL.position.set(4.5, 5.6, 0.18);
      const gL = new THREE.Mesh(sigLampGeo, gMat);
      gL.position.set(4.5, 5.25, 0.18);

      sigGroup.add(mast, bar, housing, rL, aL, gL);
      group.add(sigGroup);
    }
  }

  // Roadside highway signs along Grand Loop
  const signPostGeo = track(new THREE.CylinderGeometry(0.06, 0.06, 3.0, 6));
  const signFaceMat = track(new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }));
  const signBorderMat = track(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4 }));
  for (let i = 10; i < loopSamples.length - 10; i += 24) {
    const s = loopSamples[i];
    const len = Math.hypot(s.tx, s.tz) || 1;
    const nx = -s.tz / len;
    const nz = s.tx / len;
    const sx = s.x - nx * 10.6;
    const sz = s.z - nz * 10.6;
    const sy = s.y;
    const sg = new THREE.Group();
    sg.position.set(sx, sy, sz);
    sg.rotation.y = Math.atan2(s.tx, s.tz);
    const sp = new THREE.Mesh(signPostGeo, railMat);
    sp.position.y = 1.5;
    const ring = new THREE.Mesh(track(new THREE.CylinderGeometry(0.55, 0.55, 0.06, 16)), signBorderMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 2.9;
    const inner = new THREE.Mesh(track(new THREE.CylinderGeometry(0.42, 0.42, 0.075, 16)), signFaceMat);
    inner.rotation.x = Math.PI / 2;
    inner.position.y = 2.9;
    sg.add(sp, ring, inner);
    group.add(sg);
  }

  // ============================================================================
  // 5. HARBOR BRIDGE & OFFSHORE YACHTS
  // ============================================================================
  const bridgeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      map: concretePbr?.map ?? null,
      normalMap: concretePbr?.normalMap ?? textures.terrainNormalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      roughness: 0.55,
      metalness: 0.32,
    }),
  );
  const bridgeDeck = new THREE.Mesh(track(new THREE.BoxGeometry(110, 0.9, 17.5)), bridgeMat);
  bridgeDeck.position.set(580, 5.7, 20);
  bridgeDeck.receiveShadow = true;
  bridgeDeck.castShadow = true;
  group.add(bridgeDeck);

  for (const px of [548, 580, 612]) {
    for (const sz of [-8.2, 8.2]) {
      const pylon = new THREE.Mesh(track(new THREE.CylinderGeometry(0.8, 1.1, 18, 10)), bridgeMat);
      pylon.position.set(px, 4.5, 20 + sz);
      pylon.castShadow = true;
      group.add(pylon);
    }
  }

  const hullMat = track(
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.18, metalness: 0.2 }),
  );
  const yachtGlassMat = track(
    new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.08, metalness: 0.4 }),
  );
  for (const yPos of [
    { x: 825, z: 145, rot: 0.4 },
    { x: 865, z: 325, rot: -0.35 },
  ]) {
    const yacht = new THREE.Group();
    const hull = new THREE.Mesh(track(new THREE.BoxGeometry(4.2, 1.8, 16.5)), hullMat);
    hull.position.y = 0.7;
    const cabin = new THREE.Mesh(track(new THREE.BoxGeometry(3.3, 1.4, 8.5)), hullMat);
    cabin.position.set(0, 2.2, 0.5);
    const bridgeWin = new THREE.Mesh(track(new THREE.BoxGeometry(3.35, 0.75, 3.2)), yachtGlassMat);
    bridgeWin.position.set(0, 2.35, -2.5);
    yacht.add(hull, cabin, bridgeWin);
    yacht.position.set(yPos.x, WATER_LEVEL + 0.15, yPos.z);
    yacht.rotation.y = yPos.rot;
    group.add(yacht);
  }

  // ============================================================================
  // 6. COASTAL RACING FESTIVAL GRANDSTANDS, FLOODLIGHT TOWERS & ARCHWAY
  // ============================================================================
  const festivalStandMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 }));
  const festivalBannerMat = track(
    new THREE.MeshBasicMaterial({ map: textures.festivalBannerMap, side: THREE.DoubleSide }),
  );
  const festivalMagentaMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xec4899,
      emissive: 0xdb2777,
      emissiveIntensity: 0.55,
      roughness: 0.3,
    }),
  );
  const festivalCyanMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x0891b2,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    }),
  );
  const chevronSignYellowMat = track(new THREE.MeshBasicMaterial({ color: 0xfacc15 }));
  const chevronSignBlackMat = track(new THREE.MeshBasicMaterial({ color: 0x0f172a }));

  const crowdCount = 3 * 48;
  const crowdGeo = track(new THREE.BoxGeometry(0.55, 1.0, 0.45));
  const crowdMat = track(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 }));
  const crowdInst = new THREE.InstancedMesh(crowdGeo, crowdMat, crowdCount);
  const crowdColors = [0xf8fafc, 0xec4899, 0xfacc15, 0x38bdf8, 0xef4444, 0xa855f7];
  let crowdIdx = 0;
  const cColor = new THREE.Color();
  const floodlightTransforms: InstanceTransform[] = [];

  for (const fz of [118, 185, 252]) {
    const fx = 668;
    const fy = getTerrainHeight(fx, fz);
    const stand = new THREE.Group();
    stand.position.set(fx, fy, fz);
    stand.rotation.y = Math.PI / 2;

    const bleachers = new THREE.Mesh(track(new THREE.BoxGeometry(36, 6.2, 12)), festivalStandMat);
    bleachers.position.y = 3.1;
    bleachers.castShadow = true;
    stand.add(bleachers);

    const canopy = new THREE.Mesh(track(new THREE.BoxGeometry(38, 0.55, 14)), festivalMagentaMat);
    canopy.position.y = 10.6;
    stand.add(canopy);

    const banner = new THREE.Mesh(track(new THREE.PlaneGeometry(32, 6.4)), festivalBannerMat);
    banner.position.set(0, 6.2, 6.25);
    stand.add(banner);

    for (const sx of [-16, 0, 16]) {
      const pole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.15, 0.18, 17, 8)), railMat);
      pole.position.set(sx, 8.5, 6.7);
      const flag = new THREE.Mesh(
        track(new THREE.BoxGeometry(1.6, 6.2, 0.1)),
        sx === 0 ? festivalMagentaMat : festivalCyanMat,
      );
      flag.position.set(sx, 13.0, 6.7);
      stand.add(pole, flag);
    }

    // Queue real GLB Festival Floodlights atop stand perimeter corners
    floodlightTransforms.push(
      { x: fx + 5, y: fy + 10.8, z: fz - 16, yaw: Math.PI * 0.5 },
      { x: fx + 5, y: fy + 10.8, z: fz + 16, yaw: Math.PI * 0.5 },
    );

    const neonWash = new THREE.Mesh(
      track(new THREE.PlaneGeometry(14, 44)),
      track(
        new THREE.MeshBasicMaterial({
          map: textures.particleSoftMap,
          color: 0xec4899,
          transparent: true,
          opacity: 0.22,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    );
    neonWash.rotation.x = -Math.PI / 2;
    neonWash.position.set(fx + 27, getTerrainHeight(fx + 27, fz) + 0.1, fz);
    group.add(neonWash);

    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 16; c++) {
        const localX = -15 + c * 2.0;
        const localY = 6.6 + r * 0.9;
        const localZ = 3.5 - r * 2.2;
        const wx = fx + localZ;
        const wz = fz - localX;
        dummy.position.set(wx, fy + localY, wz);
        dummy.rotation.set(0, Math.PI / 2, 0);
        dummy.scale.set(1, 0.85 + ((c + r) % 3) * 0.15, 1);
        dummy.updateMatrix();
        crowdInst.setMatrixAt(crowdIdx, dummy.matrix);
        cColor.setHex(crowdColors[(c + r * 3) % crowdColors.length]);
        crowdInst.setColorAt(crowdIdx, cColor);
        crowdIdx++;
      }
    }

    group.add(stand);
    obstacles.push({ x: fx, z: fz, radius: 18.5, halfW: 6.5, halfD: 18.5 });
  }
  crowdInst.instanceMatrix.needsUpdate = true;
  if (crowdInst.instanceColor) crowdInst.instanceColor.needsUpdate = true;
  crowdInst.computeBoundingSphere();
  group.add(crowdInst);

  if (assets?.models.city.festivalFloodlight && floodlightTransforms.length > 0) {
    createInstancedGroupFromGLB(
      assets.models.city.festivalFloodlight,
      floodlightTransforms,
      group,
      { targetHeight: 2.2, castShadow: false, receiveShadow: false },
    );
  }

  for (const cz of [100, 148, 198, 244, 305, 345]) {
    const cx = 686;
    const cy = getTerrainHeight(cx, cz);
    const signBg = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 2.2, 2.6)), chevronSignYellowMat);
    signBg.position.set(cx, cy + 1.4, cz);
    const stripe = new THREE.Mesh(track(new THREE.BoxGeometry(0.21, 0.45, 2.1)), chevronSignBlackMat);
    stripe.position.set(cx, cy + 1.4, cz);
    stripe.rotation.x = 0.5;
    group.add(signBg, stripe);
  }

  {
    const ax = 690;
    const az = 278;
    const ay = getTerrainHeight(ax, az);
    const festArch = new THREE.Group();
    festArch.position.set(ax, ay, az);
    festArch.rotation.y = -0.06;
    const archMatGlow = track(
      new THREE.MeshStandardMaterial({
        color: 0x7c3aed,
        emissive: 0xd946ef,
        emissiveIntensity: 0.9,
      }),
    );
    const pL = new THREE.Mesh(track(new THREE.BoxGeometry(1.1, 9.2, 1.1)), archMatGlow);
    pL.position.set(-9.6, 4.6, 0);
    const pR = pL.clone();
    pR.position.x = 9.6;
    const topB = new THREE.Mesh(
      track(new THREE.BoxGeometry(20.4, 2.3, 0.9)),
      track(new THREE.MeshBasicMaterial({ map: textures.checkeredBannerMap, side: THREE.DoubleSide })),
    );
    topB.position.set(0, 8.6, 0);
    festArch.add(pL, pR, topB);
    group.add(festArch);
  }

  // ============================================================================
  // 7. FLOATING HOT AIR BALLOONS
  // ============================================================================
  const balloons: BuiltWorld['balloons'] = [];
  const balloonGeo = track(new THREE.SphereGeometry(9.5, 18, 14));
  balloonGeo.scale(1, 1.25, 1);
  const balloonMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.balloonStripesMap,
      roughness: 0.55,
    }),
  );
  const basketGeo = track(new THREE.BoxGeometry(2.6, 2.2, 2.6));
  const basketMat = track(new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 }));

  const balloonCoords = [
    { x: 520, y: 115, z: 340 },
    { x: 260, y: 145, z: 460 },
    { x: 430, y: 130, z: 540 },
    { x: -120, y: 135, z: -290 },
  ];
  balloonCoords.forEach((bc, idx) => {
    const bg = new THREE.Group();
    const env = new THREE.Mesh(balloonGeo, balloonMat);
    const basket = new THREE.Mesh(basketGeo, basketMat);
    basket.position.y = -14.5;
    bg.add(env, basket);
    bg.position.set(bc.x, bc.y, bc.z);
    group.add(bg);
    balloons.push({
      group: bg,
      baseX: bc.x,
      baseY: bc.y,
      baseZ: bc.z,
      phase: idx * 1.7,
    });
  });

  // ============================================================================
  // 8. MOUNTAIN TUNNEL & MEGA CITY DISTRICT (REAL GLB ARCHITECTURE)
  // ============================================================================
  const tunnelGroup = new THREE.Group();
  const archMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b4454,
      map: cliffPbr?.map ?? null,
      normalMap: cliffPbr?.normalMap ?? textures.rockNormalMap,
      roughness: 0.72,
      side: THREE.DoubleSide,
    }),
  );
  const tunnelShell = new THREE.Mesh(
    track(new THREE.CylinderGeometry(12.5, 12.5, 44, 18, 1, true, 0, Math.PI)),
    archMat,
  );
  tunnelShell.rotation.z = Math.PI / 2;
  tunnelShell.rotation.y = Math.PI / 2;
  const ty = getTerrainHeight(130, -234);
  tunnelGroup.position.set(130, ty, -234);
  tunnelGroup.rotation.y = 0.08;
  tunnelGroup.add(tunnelShell);
  for (const lz of [-15, -5, 5, 15]) {
    const tLamp = new THREE.Mesh(track(new THREE.BoxGeometry(2.2, 0.2, 0.45)), lampGlowMat);
    tLamp.position.set(0, 11.4, lz);
    tunnelGroup.add(tLamp);
  }
  group.add(tunnelGroup);

  const buildingMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      map: textures.buildingFacadeMap,
      normalMap: textures.buildingNormalMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      emissive: 0xffffff,
      emissiveMap: textures.buildingEmissiveMap,
      emissiveIntensity: 0.2,
      roughness: 0.24,
      metalness: 0.62,
    }),
  );

  // Build Mega City with Real GLB Skyscrapers, Apartment Facades, Street Furniture & Exotics
  const megaCity = buildMegaCity(textures, assets, isSoftwareGl, track);
  group.add(megaCity.group);
  for (const ob of megaCity.obstacles) {
    obstacles.push(ob);
  }

  // ============================================================================
  // 9. REAL POLY HAVEN GLB NATURE BIOMES (PALMS, PINES, JACARANDAS, SHRUBS,
  //    FERNS, MEADOW GRASS, DESERT TREES, COASTAL ROCKS & CANYON BOULDERS)
  // ============================================================================
  const pineTransforms: InstanceTransform[] = [];
  const broadleafTransforms: InstanceTransform[] = [];
  const palmStraightTransforms: InstanceTransform[] = [];
  const palmCurvedTransforms: InstanceTransform[] = [];
  const desertTreeTransforms: InstanceTransform[] = [];
  const shrubTransforms: InstanceTransform[] = [];
  const fernTransforms: InstanceTransform[] = [];
  const grassTransforms: InstanceTransform[] = [];
  const coastalRockTransforms: InstanceTransform[] = [];
  const boulderTransforms: InstanceTransform[] = [];

  const maxGrass = isSoftwareGl ? 240 : 480;

  for (let i = 0; i < 2000; i++) {
    const angle = (i * 2.39996) % (Math.PI * 2);
    const rad = 75 + ((i * 59.31) % (WORLD_RADIUS - 160));
    const px = Math.cos(angle) * rad;
    const pz = Math.sin(angle) * rad;

    const rInfo = getNearestRoadInfo(px, pz, false);
    const rFly = getNearestRoadInfo(px, pz, true);
    const distGround = rInfo ? rInfo.dist - rInfo.road.width * 0.5 : 999;
    const distFly = rFly ? rFly.dist - rFly.road.width * 0.5 : 999;
    const distToRoad = Math.min(distGround, distFly);
    if (distToRoad < 3.6) continue;
    if (px > 640 && px < 700 && pz > 95 && pz < 295) continue;

    const py = getTerrainHeight(px, pz);
    if (py < 1.2) continue;

    const biome = getBiomeAt(px, pz);
    const scaleVar = 0.85 + (i % 8) * 0.06;
    const yaw = i * 1.13;

    // Groundcover grass & ferns near roads and open meadows
    if (
      (biome === 'Countryside' || biome === 'Tropical Coast' || biome === 'Mountain Region') &&
      py > 1.6 &&
      py < 44 &&
      (distToRoad < 38 || i % 4 === 0)
    ) {
      if (grassTransforms.length < maxGrass && i % 2 === 0) {
        grassTransforms.push({
          x: px,
          y: py - 0.03,
          z: pz,
          yaw,
          scaleX: 0.95 + (i % 4) * 0.18,
          scaleY: 2.5 + (i % 3) * 0.45,
          scaleZ: 0.95 + (i % 4) * 0.18,
        });
      } else if (biome === 'Tropical Coast' && fernTransforms.length < 120 && distToRoad < 32) {
        fernTransforms.push({ x: px, y: py, z: pz, yaw, scale: 0.88 + (i % 4) * 0.16 });
      }
    }

    if (distToRoad < 6.4) continue;

    if (biome === 'Mountain Region') {
      if (py > 32 && boulderTransforms.length < 110) {
        boulderTransforms.push({
          x: px,
          y: py - 0.22,
          z: pz,
          yaw,
          scale: scaleVar * 1.25,
        });
      } else if (pineTransforms.length < 200) {
        pineTransforms.push({
          x: px,
          y: py,
          z: pz,
          yaw,
          scaleX: scaleVar,
          scaleY: scaleVar * 2.2,
          scaleZ: scaleVar,
        });
      }
    } else if (biome === 'Tropical Coast') {
      if (py < 18 && palmStraightTransforms.length + palmCurvedTransforms.length < 160) {
        if (i % 2 === 0) {
          palmStraightTransforms.push({ x: px, y: py, z: pz, yaw, scale: scaleVar * 1.05 });
        } else {
          palmCurvedTransforms.push({ x: px, y: py, z: pz, yaw, scale: scaleVar * 1.05 });
        }
      } else if (shrubTransforms.length < 130 && i % 3 === 0) {
        shrubTransforms.push({ x: px, y: py, z: pz, yaw, scale: scaleVar });
      } else if (py >= 14 && broadleafTransforms.length < 100) {
        broadleafTransforms.push({ x: px, y: py, z: pz, yaw, scale: scaleVar * 0.92 });
      }
    } else if (biome === 'Desert Region') {
      if (i % 3 === 0 && boulderTransforms.length < 140) {
        boulderTransforms.push({
          x: px,
          y: py - 0.28,
          z: pz,
          yaw,
          scale: scaleVar * 1.35,
        });
        obstacles.push({ x: px, z: pz, radius: scaleVar * 2.2 });
      } else if (desertTreeTransforms.length < 100) {
        desertTreeTransforms.push({ x: px, y: py, z: pz, yaw, scale: scaleVar });
      }
    } else if (biome === 'Countryside') {
      if (i % 4 === 0 && shrubTransforms.length < 140) {
        shrubTransforms.push({ x: px, y: py, z: pz, yaw, scale: scaleVar });
      } else if (i % 3 === 0 && pineTransforms.length < 200) {
        pineTransforms.push({
          x: px,
          y: py,
          z: pz,
          yaw,
          scaleX: scaleVar * 0.9,
          scaleY: scaleVar * 1.95,
          scaleZ: scaleVar * 0.9,
        });
      } else if (broadleafTransforms.length < 110) {
        broadleafTransforms.push({ x: px, y: py, z: pz, yaw, scale: scaleVar });
      }
    }
  }

  // Iconic beach palms & coastal sea-stacks lining the Eastern Coastal Highway ocean edge
  for (let kz = -120; kz <= 520; kz += 16) {
    const kx = 718 + (Math.abs(kz) % 4) * 2.6;
    const ky = getTerrainHeight(kx, kz);
    if (ky > 0.3) {
      if (Math.abs(kz) % 32 === 0) {
        palmCurvedTransforms.push({ x: kx, y: ky, z: kz, yaw: kz * 0.25, scale: 1.08 });
      } else {
        palmStraightTransforms.push({ x: kx, y: ky, z: kz, yaw: kz * 0.45, scale: 1.12 });
      }
    }
    // Ocean inland roadside palm line
    const kxInland = 694 - (Math.abs(kz) % 3) * 2.5;
    const kyInland = getTerrainHeight(kxInland, kz);
    if (kyInland > 1.2 && Math.abs(kz) % 24 === 0) {
      palmStraightTransforms.push({ x: kxInland, y: kyInland, z: kz, yaw: kz * 0.7, scale: 0.96 });
    }

    // Coastal tide-line rocks along the cove shoreline
    const rx = 735 + (Math.abs(kz) % 6);
    coastalRockTransforms.push({
      x: rx,
      y: getTerrainHeight(rx, kz) - 0.12,
      z: kz,
      yaw: kz * 0.78,
      scale: 1.0 + (Math.abs(kz) % 4) * 0.3,
    });

    // Dramatic offshore sea-stack granite monoliths
    if (Math.abs(kz) % 48 === 0) {
      const seaX = 758 + (Math.abs(kz) % 10);
      coastalRockTransforms.push({
        x: seaX,
        y: -0.4,
        z: kz + 6,
        yaw: kz * 1.2,
        scale: 2.2 + (Math.abs(kz) % 3) * 0.6,
      });
    }
  }

  // Mountain Serpent Pass Rocky Crags & Cliff Boulder Formations
  for (let mi = 0; mi < 48; mi++) {
    const mx = -460 + (mi * 5.8);
    const mz = -590 + ((mi * 11) % 240);
    const my = getTerrainHeight(mx, mz);
    if (my > 28) {
      boulderTransforms.push({
        x: mx,
        y: my - 0.35,
        z: mz,
        yaw: mi * 1.45,
        scale: 1.4 + (mi % 5) * 0.35,
      });
    }
  }

  // Vibrant Botanical Wildflower Beds (Bougainvillea, Marigold, Lavender, Hibiscus)
  const flowerCount = isSoftwareGl ? 160 : 280;
  const flowerGeo = track(new THREE.DodecahedronGeometry(0.34, 1));
  const flowerMat = track(
    new THREE.MeshStandardMaterial({
      roughness: 0.58,
      metalness: 0.05,
      emissiveIntensity: 0.18,
    }),
  );
  const flowerMesh = track(new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount));
  flowerMesh.receiveShadow = true;
  const flowerPalette = [
    new THREE.Color(0xf43f5e), // Bougainvillea Rose
    new THREE.Color(0xfb7185), // Coral Pink Hibiscus
    new THREE.Color(0xf59e0b), // Golden Marigold
    new THREE.Color(0xa855f7), // Jacaranda Violet
    new THREE.Color(0x38bdf8), // Coastal Plumbago
    new THREE.Color(0xffffff), // White Jasmine
  ];
  const flowerDummy = new THREE.Object3D();

  for (let fi = 0; fi < flowerCount; fi++) {
    // Cluster flowers along Central Park peninsula, Sunset Hills villas, and coastal verges
    let fx = 0;
    let fz = 0;
    if (fi < flowerCount * 0.4) {
      // Central Park peninsula (near x: 330, z: 102)
      const pRad = 4 + (fi % 16) * 1.1;
      const pAng = (fi * 0.65);
      fx = 330 + Math.cos(pAng) * pRad;
      fz = 102 + Math.sin(pAng) * pRad;
    } else if (fi < flowerCount * 0.7) {
      // Coastal Highway roadside flower verges
      const cz = -40 + (fi % 40) * 12;
      fx = 708 + (fi % 3) * 1.4;
      fz = cz;
    } else {
      // Sunset Hills hillside gardens
      const sz = 190 + (fi % 30) * 8;
      fx = 490 + (fi % 4) * 2.5;
      fz = sz;
    }

    const fy = getTerrainHeight(fx, fz);
    flowerDummy.position.set(fx, fy + 0.18, fz);
    flowerDummy.rotation.set(0.1 * Math.sin(fi), fi * 0.9, 0.1 * Math.cos(fi));
    const flScale = 0.8 + (fi % 5) * 0.15;
    flowerDummy.scale.set(flScale, flScale * 1.25, flScale);
    flowerDummy.updateMatrix();
    flowerMesh.setMatrixAt(fi, flowerDummy.matrix);
    flowerMesh.setColorAt(fi, flowerPalette[fi % flowerPalette.length]);
  }
  flowerMesh.instanceMatrix.needsUpdate = true;
  if (flowerMesh.instanceColor) flowerMesh.instanceColor.needsUpdate = true;
  group.add(flowerMesh);

  if (assets) {
    const nat = assets.models.nature;
    const castTreeShadow = !isSoftwareGl;

    createInstancedGroupFromGLB(nat.palmTree, palmStraightTransforms, group, {
      targetHeight: 11.0,
      castShadow: castTreeShadow,
      receiveShadow: false,
    });
    createInstancedGroupFromGLB(nat.palmCurved, palmCurvedTransforms, group, {
      targetHeight: 8.6,
      castShadow: castTreeShadow,
      receiveShadow: false,
    });
    createInstancedGroupFromGLB(nat.broadleafTree, broadleafTransforms, group, {
      targetHeight: 11.5,
      castShadow: castTreeShadow,
      receiveShadow: false,
    });
    createInstancedGroupFromGLB(nat.pineTree, pineTransforms, group, {
      targetWidth: 5.0,
      castShadow: castTreeShadow,
      receiveShadow: false,
    });
    createInstancedGroupFromGLB(nat.desertTree, desertTreeTransforms, group, {
      targetHeight: 5.4,
      castShadow: castTreeShadow,
      receiveShadow: false,
    });
    createInstancedGroupFromGLB(nat.shrub, shrubTransforms, group, {
      targetHeight: 2.1,
      castShadow: false,
      receiveShadow: true,
    });
    createInstancedGroupFromGLB(nat.fern, fernTransforms, group, {
      targetWidth: 2.2,
      castShadow: false,
      receiveShadow: true,
    });
    createInstancedGroupFromGLB(nat.grassClump, grassTransforms, group, {
      targetWidth: 2.2,
      castShadow: false,
      receiveShadow: true,
    });
    createInstancedGroupFromGLB(nat.rockCoastal, coastalRockTransforms, group, {
      targetMaxDim: 3.4,
      castShadow: castTreeShadow,
      receiveShadow: true,
    });
    createInstancedGroupFromGLB(nat.boulder, boulderTransforms, group, {
      targetMaxDim: 5.8,
      castShadow: castTreeShadow,
      receiveShadow: true,
    });
  }

  // ============================================================================
  // 10. COUNTRYSIDE FARMSTEADS, ALPINE WATERFALL, RACE ARCHWAYS & RACING LINE
  // ============================================================================
  const barnRedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x8f1d1d,
      normalMap: textures.barkNormalMap,
      roughness: 0.82,
    }),
  );
  const roofMat = track(new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.72 }));
  const fenceWoodMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7c5839,
      normalMap: textures.barkNormalMap,
      roughness: 0.9,
    }),
  );
  const fenceRailGeo = track(new THREE.BoxGeometry(12, 0.12, 0.08));
  const fencePostGeo = track(new THREE.BoxGeometry(0.16, 1.15, 0.16));

  for (const bp of [
    { x: -320, z: -98 },
    { x: -490, z: -130 },
    { x: -160, z: 60 },
  ]) {
    const by = getTerrainHeight(bp.x, bp.z);
    const barn = new THREE.Group();
    const plinth = new THREE.Mesh(track(new THREE.BoxGeometry(15.2, 2.4, 19.2)), bridgeMat);
    plinth.position.y = -1.1;
    const base = new THREE.Mesh(track(new THREE.BoxGeometry(14, 7, 18)), barnRedMat);
    base.position.y = 3.5;
    base.castShadow = true;
    const roof = new THREE.Mesh(track(new THREE.ConeGeometry(11.5, 5, 4)), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = 9.5;
    const silo = new THREE.Mesh(track(new THREE.CylinderGeometry(2.6, 2.6, 13, 12)), bridgeMat);
    silo.position.set(9.5, 6.5, -4);
    barn.add(plinth, base, roof, silo);

    for (const fz of [-16, 16]) {
      const topRail = new THREE.Mesh(fenceRailGeo, fenceWoodMat);
      topRail.position.set(-14, 0.9, fz);
      const lowRail = new THREE.Mesh(fenceRailGeo, fenceWoodMat);
      lowRail.position.set(-14, 0.48, fz);
      barn.add(topRail, lowRail);
      for (const fx of [-20, -16, -12, -8]) {
        const post = new THREE.Mesh(fencePostGeo, fenceWoodMat);
        post.position.set(fx, 0.55, fz);
        barn.add(post);
      }
    }

    barn.position.set(bp.x, by, bp.z);
    group.add(barn);
    obstacles.push({ x: bp.x, z: bp.z, radius: 11, halfW: 7.5, halfD: 9.5 });
  }

  const wfCount = 180;
  const wfPos = new Float32Array(wfCount * 3);
  for (let i = 0; i < wfCount; i++) {
    wfPos[i * 3] = -140 + (Math.random() - 0.5) * 14;
    wfPos[i * 3 + 1] = 2 + Math.random() * 26;
    wfPos[i * 3 + 2] = -515 + Math.random() * 8;
  }
  const wfGeo = track(new THREE.BufferGeometry());
  wfGeo.setAttribute('position', new THREE.BufferAttribute(wfPos, 3));
  const wfMat = track(
    new THREE.PointsMaterial({
      color: 0xe0f2fe,
      size: 2.3,
      map: textures.particleSoftMap,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    }),
  );
  const waterfallPoints = new THREE.Points(wfGeo, wfMat);
  group.add(waterfallPoints);

  const eventBeacons: THREE.Mesh[] = [];
  const bannerMat = track(
    new THREE.MeshBasicMaterial({ map: textures.checkeredBannerMap, side: THREE.DoubleSide }),
  );
  const pillarMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x7c3aed,
      emissive: 0xa855f7,
      emissiveIntensity: 0.75,
    }),
  );
  const beaconMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );

  for (const ev of RACE_EVENTS) {
    const gy = getTerrainHeight(ev.startPos.x, ev.startPos.z);
    const gate = new THREE.Group();
    gate.position.set(ev.startPos.x, gy, ev.startPos.z);
    gate.rotation.y = ev.startYaw;

    const pL = new THREE.Mesh(track(new THREE.BoxGeometry(0.9, 8.2, 0.9)), pillarMat);
    pL.position.set(-8.5, 4.1, 0);
    const pR = pL.clone();
    pR.position.x = 8.5;
    const topBar = new THREE.Mesh(track(new THREE.BoxGeometry(17.8, 2.1, 0.8)), bannerMat);
    topBar.position.set(0, 7.5, 0);

    const beam = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.9, 1.5, 42, 12, 1, true)),
      beaconMat,
    );
    beam.position.set(0, 21, 0);
    eventBeacons.push(beam);

    gate.add(pL, pR, topBar, beam);
    group.add(gate);
  }

  for (const lm of LANDMARKS) {
    const ly = getTerrainHeight(lm.pos.x, lm.pos.z);
    const ring = new THREE.Mesh(
      track(new THREE.TorusGeometry(3.2, 0.22, 8, 24)),
      track(
        new THREE.MeshBasicMaterial({
          color: 0x06b6d4,
          transparent: true,
          opacity: 0.65,
        }),
      ),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(lm.pos.x, ly + 0.5, lm.pos.z);
    group.add(ring);
  }

  const racingLineGroup = new THREE.Group();
  const chevGeo = track(new THREE.PlaneGeometry(3.8, 3.8));
  chevGeo.rotateX(-Math.PI / 2);
  const chevMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.chevronArrowMap,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  for (let i = 0; i < 10; i++) {
    const arrow = new THREE.Mesh(chevGeo, chevMat);
    arrow.visible = false;
    racingLineGroup.add(arrow);
  }
  group.add(racingLineGroup);

  return {
    group,
    oceanMesh,
    roadMaterial,
    buildingMaterial,
    waterfallPoints,
    eventBeacons,
    balloons,
    racingLineGroup,
    obstacles,
    update: (
      elapsed: number,
      nightFactor: number,
      rainFactor: number,
      sunDirection?: THREE.Vector3,
      sunColor?: THREE.Color,
      skyHorizonColor?: THREE.Color,
      skyTopColor?: THREE.Color,
      playerPos?: THREE.Vector3,
    ) => {
      oceanUniforms.uTime.value = elapsed;
      oceanUniforms.uRainFactor.value = rainFactor;
      if (sunDirection) oceanUniforms.uSunDir.value.copy(sunDirection);
      if (sunColor) oceanUniforms.uSunColor.value.copy(sunColor);
      if (skyHorizonColor) {
        oceanUniforms.uSkyHorizon.value.copy(skyHorizonColor);
        oceanUniforms.uFogColor.value.copy(skyHorizonColor);
      }
      if (skyTopColor) oceanUniforms.uSkyTop.value.copy(skyTopColor);

      oceanMesh.position.y = WATER_LEVEL + Math.sin(elapsed * 0.8) * 0.12;
      surfFoam.position.x = 734 + Math.sin(elapsed * 1.4) * 1.6;
      surfMat.opacity = 0.34 + Math.sin(elapsed * 1.4) * 0.12;

      const roadWet = THREE.MathUtils.clamp(rainFactor * 0.95 + nightFactor * 0.26, 0, 1);
      roadWetUniform.value = roadWet;
      roadRainUniform.value = rainFactor;
      roadTimeUniform.value = elapsed;
      terrainWetUniform.value = rainFactor * 0.65;
      roadMaterial.roughness = THREE.MathUtils.lerp(0.62, 0.16, roadWet);
      roadMaterial.metalness = THREE.MathUtils.lerp(0.08, 0.4, roadWet);
      roadMaterial.envMapIntensity = THREE.MathUtils.lerp(0.95, 1.85, roadWet);
      curbMat.roughness = THREE.MathUtils.lerp(0.85, 0.24, roadWet);
      curbMat.envMapIntensity = THREE.MathUtils.lerp(0.42, 1.32, roadWet);
      curbMat.color.setHex(0x949ba5).lerp(new THREE.Color(0x5b6472), roadWet * 0.72);
      buildingMaterial.emissiveIntensity = 0.1 + nightFactor * 1.25;
      lampGlowMat.emissiveIntensity = 0.2 + nightFactor * 2.1 + rainFactor * 0.65;
      lampPoolMat.opacity = Math.min(0.32, nightFactor * 0.21 + nightFactor * rainFactor * 0.12);
      megaCity.update(elapsed, nightFactor, rainFactor, playerPos);

      const cycle = elapsed % 12;
      for (let i = 0; i < signalRedMats.length; i++) {
        const isEW = i % 2 === 0;
        const phase = isEW ? cycle : (cycle + 6) % 12;
        const greenOn = phase < 4.5;
        const amberOn = phase >= 4.5 && phase < 6.0;
        const redOn = phase >= 6.0;
        signalGreenMats[i].emissiveIntensity = greenOn ? 2.4 : 0.04;
        signalAmberMats[i].emissiveIntensity = amberOn ? 2.4 : 0.04;
        signalRedMats[i].emissiveIntensity = redOn ? 2.4 : 0.04;
      }

      if (!playerPos || Math.hypot(playerPos.x - (-140), playerPos.z - (-515)) < 420) {
        const arr = waterfallPoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < wfCount; i++) {
          let y = arr.getY(i) - 0.35;
          if (y < 0.5) y = 27.5;
          arr.setY(i, y);
        }
        arr.needsUpdate = true;
      }

      for (let i = 0; i < eventBeacons.length; i++) {
        eventBeacons[i].rotation.y = elapsed * 0.8 + i;
      }

      for (let i = 0; i < balloons.length; i++) {
        const b = balloons[i];
        b.group.position.y = b.baseY + Math.sin(elapsed * 0.35 + b.phase) * 4.5;
        b.group.position.x = b.baseX + Math.cos(elapsed * 0.12 + b.phase) * 14;
      }
    },
    updateRacingLine: (
      targetX: number,
      targetZ: number,
      playerX: number,
      playerZ: number,
      elapsed = 0,
    ) => {
      const dx = targetX - playerX;
      const dz = targetZ - playerZ;
      const totalDist = Math.hypot(dx, dz);
      const count = racingLineGroup.children.length;

      if (totalDist < 12) {
        for (let i = 0; i < count; i++) racingLineGroup.children[i].visible = false;
        return;
      }

      const roadSamples = COMPILED_ROADS[0].samples;
      let bestIdx = -1;
      let bestDist = 42;
      for (let s = 0; s < roadSamples.length; s += 2) {
        const d = Math.hypot(roadSamples[s].x - playerX, roadSamples[s].z - playerZ);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = s;
        }
      }

      if (bestIdx !== -1) {
        const prevS = roadSamples[(bestIdx - 2 + roadSamples.length) % roadSamples.length];
        const nextS = roadSamples[(bestIdx + 2) % roadSamples.length];
        const dNext = Math.hypot(nextS.x - targetX, nextS.z - targetZ);
        const dPrev = Math.hypot(prevS.x - targetX, prevS.z - targetZ);
        const dir = dNext <= dPrev ? 1 : -1;

        for (let i = 0; i < count; i++) {
          const arrow = racingLineGroup.children[i];
          const sIdx =
            (bestIdx + dir * (2 + i * 2) + roadSamples.length) % roadSamples.length;
          const sp = roadSamples[sIdx];
          const dFromPlayer = Math.hypot(sp.x - playerX, sp.z - playerZ);
          if (dFromPlayer > totalDist + 8) {
            arrow.visible = false;
            continue;
          }
          arrow.visible = true;
          arrow.position.set(sp.x, sp.y + 0.18, sp.z);
          arrow.rotation.y = Math.atan2(-sp.tx * dir, -sp.tz * dir);
          const wave = 0.85 + Math.sin(elapsed * 7 - i * 0.7) * 0.2;
          arrow.scale.setScalar(wave);
        }
        return;
      }

      const yaw = Math.atan2(-dx, -dz);
      for (let i = 0; i < count; i++) {
        const arrow = racingLineGroup.children[i];
        const stepDist = 10 + i * 8.5;
        if (stepDist >= totalDist - 6) {
          arrow.visible = false;
          continue;
        }
        const frac = stepDist / totalDist;
        const ax = playerX + dx * frac;
        const az = playerZ + dz * frac;
        const ay = getTerrainHeight(ax, az) + 0.18;
        arrow.visible = true;
        arrow.position.set(ax, ay, az);
        arrow.rotation.y = yaw;
        const wave = 0.85 + Math.sin(elapsed * 7 - i * 0.7) * 0.2;
        arrow.scale.setScalar(wave);
      }
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
