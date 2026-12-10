import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CarCustomization, VehicleSpec } from '../types/game';
import { LoadedAssetPack, getLoadedAssetPack } from './AssetLoader';

export interface BuiltVehicle {
  root: THREE.Group;
  chassisGroup: THREE.Group;
  wheels: Array<{
    pivot: THREE.Group;
    spinGroup: THREE.Group;
    baseY: number;
    isFront: boolean;
  }>;
  steeringWheel: THREE.Group;
  doorLeftPivot: THREE.Group;
  doorRightPivot: THREE.Group;
  activeWingPivot: THREE.Group | null;
  headlightSpots: THREE.SpotLight[];
  headlightMeshes: THREE.MeshStandardMaterial[];
  headlightFlareMats: THREE.SpriteMaterial[];
  brakeMaterials: THREE.MeshStandardMaterial[];
  reverseMaterials: THREE.MeshStandardMaterial[];
  leftSignalMaterials: THREE.MeshStandardMaterial[];
  rightSignalMaterials: THREE.MeshStandardMaterial[];
  brakeGlowMat: THREE.MeshBasicMaterial | null;
  nitroFlames: THREE.Mesh[];
  hoodCameraAnchor: THREE.Object3D;
  cockpitCameraAnchor: THREE.Object3D;
  setWetness?: (wet01: number) => void;
  dispose: () => void;
}

function createCarPaintMaterial(
  custom: CarCustomization,
  flakeNormalMap?: THREE.Texture,
): THREE.MeshPhysicalMaterial {
  const col = new THREE.Color(custom.color);
  let roughness = 0.16;
  let metalness = 0.55;
  let clearcoat = 1.0;
  let clearcoatRoughness = 0.05;
  let iridescence = 0.0;

  if (custom.finish === 'matte') {
    roughness = 0.68;
    metalness = 0.25;
    clearcoat = 0.06;
    clearcoatRoughness = 0.55;
  } else if (custom.finish === 'gloss') {
    roughness = 0.1;
    metalness = 0.25;
    clearcoat = 1.0;
    clearcoatRoughness = 0.04;
  } else if (custom.finish === 'pearl') {
    roughness = 0.15;
    metalness = 0.65;
    clearcoat = 1.0;
    clearcoatRoughness = 0.04;
    iridescence = 0.72;
  } else {
    // metallic
    roughness = 0.18;
    metalness = 0.72;
    clearcoat = 1.0;
    clearcoatRoughness = 0.04;
  }

  const mat = new THREE.MeshPhysicalMaterial({
    color: col,
    roughness,
    metalness,
    clearcoat,
    clearcoatRoughness,
    clearcoatNormalMap:
      custom.finish === 'metallic' || custom.finish === 'pearl'
        ? flakeNormalMap || null
        : null,
    clearcoatNormalScale: new THREE.Vector2(0.08, 0.08),
    iridescence,
    iridescenceIOR: 1.45,
    specularIntensity: 1.0,
    normalMap:
      custom.finish === 'metallic' || custom.finish === 'pearl'
        ? flakeNormalMap || null
        : null,
    normalScale: new THREE.Vector2(0.1, 0.1),
    envMapIntensity: 1.45,
  });
  mat.userData.isCarPaint = true;
  mat.userData.baseRoughness = roughness;
  mat.userData.baseClearcoat = clearcoat;
  mat.userData.baseClearcoatRoughness = clearcoatRoughness;
  mat.userData.baseEnvIntensity = 1.45;
  return mat;
}

function createCockpitDashboardTexture(track: <T extends { dispose: () => void }>(item: T) => T): {
  clusterMap: THREE.CanvasTexture;
  infotainmentMap: THREE.CanvasTexture;
} {
  const c1 = document.createElement('canvas');
  c1.width = 256;
  c1.height = 128;
  const ctx1 = c1.getContext('2d')!;
  ctx1.fillStyle = '#060a12';
  ctx1.fillRect(0, 0, 256, 128);
  // Outer tach ring
  ctx1.strokeStyle = '#f59e0b';
  ctx1.lineWidth = 4;
  ctx1.beginPath();
  ctx1.arc(68, 64, 44, Math.PI * 0.75, Math.PI * 1.9);
  ctx1.stroke();
  ctx1.strokeStyle = '#ef4444';
  ctx1.beginPath();
  ctx1.arc(68, 64, 44, Math.PI * 1.9, Math.PI * 2.25);
  ctx1.stroke();
  // Digital speed & gear
  ctx1.fillStyle = '#ffffff';
  ctx1.font = 'bold 28px monospace';
  ctx1.textAlign = 'center';
  ctx1.fillText('198', 68, 68);
  ctx1.fillStyle = '#38bdf8';
  ctx1.font = '11px sans-serif';
  ctx1.fillText('KM/H', 68, 84);
  ctx1.fillStyle = '#fbbf24';
  ctx1.font = 'bold 20px monospace';
  ctx1.fillText('G5', 68, 42);
  // Center mini telemetry & right speed curve
  ctx1.fillStyle = '#0284c7';
  ctx1.font = 'bold 12px sans-serif';
  ctx1.fillText('SPORT+', 180, 40);
  ctx1.strokeStyle = '#06b6d4';
  ctx1.lineWidth = 3;
  ctx1.beginPath();
  ctx1.arc(180, 68, 38, Math.PI * 0.6, Math.PI * 1.8);
  ctx1.stroke();
  ctx1.fillStyle = '#a7f3d0';
  ctx1.font = '10px monospace';
  ctx1.fillText('OIL 94°C', 180, 72);
  ctx1.fillText('PSI 2.2', 180, 88);

  const clusterMap = track(new THREE.CanvasTexture(c1));
  clusterMap.colorSpace = THREE.SRGBColorSpace;

  // Infotainment screen
  const c2 = document.createElement('canvas');
  c2.width = 256;
  c2.height = 128;
  const ctx2 = c2.getContext('2d')!;
  ctx2.fillStyle = '#0a101d';
  ctx2.fillRect(0, 0, 256, 128);
  ctx2.fillStyle = '#1e293b';
  ctx2.fillRect(6, 6, 244, 26);
  ctx2.fillStyle = '#38bdf8';
  ctx2.font = 'bold 11px sans-serif';
  ctx2.fillText('EXTREME HORIZON NAVIGATION', 16, 23);
  ctx2.fillStyle = '#94a3b8';
  ctx2.font = '10px sans-serif';
  ctx2.fillText('18:42  24°C', 190, 23);
  // Mini GPS Map
  ctx2.strokeStyle = '#334155';
  ctx2.lineWidth = 14;
  ctx2.beginPath();
  ctx2.moveTo(20, 100);
  ctx2.bezierCurveTo(80, 110, 120, 45, 230, 60);
  ctx2.stroke();
  ctx2.strokeStyle = '#06b6d4';
  ctx2.lineWidth = 6;
  ctx2.stroke();
  // Player dot
  ctx2.fillStyle = '#f43f5e';
  ctx2.beginPath();
  ctx2.arc(120, 72, 6, 0, Math.PI * 2);
  ctx2.fill();

  const infotainmentMap = track(new THREE.CanvasTexture(c2));
  infotainmentMap.colorSpace = THREE.SRGBColorSpace;

  return { clusterMap, infotainmentMap };
}

function attachSharedAeroAndLights(
  root: THREE.Group,
  chassisGroup: THREE.Group,
  spec: VehicleSpec,
  custom: CarCustomization,
  isSoftwareGl: boolean,
  isPlayer: boolean,
  contactShadowMap: THREE.Texture,
  track: <T extends { dispose: () => void }>(item: T) => T,
  plateMap?: THREE.Texture,
  skipShadowPlane = false,
  anamorphicFlareMap?: THREE.Texture,
): {
  activeWingPivot: THREE.Group | null;
  headlightSpots: THREE.SpotLight[];
  headlightFlareMats: THREE.SpriteMaterial[];
  brakeGlowMat: THREE.MeshBasicMaterial | null;
  nitroFlames: THREE.Mesh[];
  hoodCameraAnchor: THREE.Object3D;
  cockpitCameraAnchor: THREE.Object3D;
  headlightMeshes: THREE.MeshStandardMaterial[];
  brakeMaterials: THREE.MeshStandardMaterial[];
  reverseMaterials: THREE.MeshStandardMaterial[];
  leftSignalMaterials: THREE.MeshStandardMaterial[];
  rightSignalMaterials: THREE.MeshStandardMaterial[];
} {
  const halfL = spec.length * 0.5;
  const halfW = spec.width * 0.5;
  const bodyLow = spec.rideHeight;
  const wheelR = spec.wheelRadius;

  // Clean alpha-transparent ground contact shadow (no white card borders)
  if (!skipShadowPlane) {
    const shadowGeo = track(new THREE.PlaneGeometry(spec.width * 1.18, spec.length * 1.08));
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = track(
      new THREE.MeshBasicMaterial({
        map: contactShadowMap,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      }),
    );
    const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
    shadowMesh.position.y = 0.015;
    root.add(shadowMesh);
  }

  // Optional Active Aero Carbon Wing
  let activeWingPivot: THREE.Group | null = null;
  if (custom.spoiler !== 'none') {
    const carbonMat = track(
      new THREE.MeshPhysicalMaterial({
        color: 0x171a21,
        roughness: 0.24,
        metalness: 0.35,
        clearcoat: 0.85,
      }),
    );
    const isSedanM5 = spec.id === 'bmw-m5' || spec.id === 'veloce-coupe';
    const isFerrariRig =
      spec.id === 'nebula-760s' ||
      spec.id === 'aetheris-v12' ||
      spec.id === 'solstice-gtr' ||
      spec.id === 'ignis-stradale' ||
      spec.id === 'monza-1969';
    const wingGroup = new THREE.Group();
    const deckTop = isSedanM5 ? 1.07 : isFerrariRig ? 0.89 : bodyLow + wheelR * 1.55;
    wingGroup.position.set(0, deckTop, halfL - (isSedanM5 ? 0.24 : isFerrariRig ? 0.28 : 0.18));

    if (custom.spoiler === 'lip') {
      const lip = new THREE.Mesh(
        track(new THREE.BoxGeometry(spec.width * 0.82, 0.06, 0.18)),
        carbonMat,
      );
      lip.position.y = 0.08;
      wingGroup.add(lip);
    } else {
      const span = custom.spoiler === 'gt-wing' ? spec.width * 0.94 : spec.width * 0.88;
      const pylonH = custom.spoiler === 'rally-wing' ? 0.34 : isFerrariRig ? 0.21 : 0.26;
      const pylonGeo = track(new THREE.BoxGeometry(0.05, pylonH, 0.16));
      for (const side of [-1, 1]) {
        const p = new THREE.Mesh(pylonGeo, carbonMat);
        p.position.set(side * span * 0.28, pylonH * 0.5, 0.02);
        wingGroup.add(p);
      }
      const blade = new THREE.Mesh(
        track(new THREE.BoxGeometry(span, 0.045, 0.28)),
        carbonMat,
      );
      blade.position.set(0, pylonH + 0.02, 0.06);
      blade.rotation.x = 0.1;
      wingGroup.add(blade);
      const endPlateGeo = track(new THREE.BoxGeometry(0.03, 0.18, 0.34));
      for (const side of [-1, 1]) {
        const ep = new THREE.Mesh(endPlateGeo, carbonMat);
        ep.position.set(side * span * 0.5, pylonH + 0.01, 0.06);
        wingGroup.add(ep);
      }
      if (spec.id === 'nebula-760s') {
        const bronzeMat = track(
          new THREE.MeshStandardMaterial({
            color: 0x9a8460,
            metalness: 0.85,
            roughness: 0.24,
          }),
        );
        const lipTrim = new THREE.Mesh(
          track(new THREE.BoxGeometry(span * 0.98, 0.016, 0.03)),
          bronzeMat,
        );
        lipTrim.position.set(0, pylonH + 0.035, 0.19);
        wingGroup.add(lipTrim);
      }
    }
    chassisGroup.add(wingGroup);
    activeWingPivot = wingGroup;
  }

  // Horizon License Plate on rear bumper/boot
  if (plateMap) {
    const isSedanM5 = spec.id === 'bmw-m5' || spec.id === 'veloce-coupe';
    const isVideoHero = spec.id === 'nebula-760s';
    const plateMat = track(
      new THREE.MeshStandardMaterial({
        map: plateMap,
        roughness: 0.32,
        metalness: 0.15,
      }),
    );
    const plate = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.11, 0.02)), plateMat);
    plate.position.set(
      0,
      isSedanM5 ? bodyLow + 0.66 : isVideoHero ? 0.5 : bodyLow + 0.34,
      halfL + (isSedanM5 ? -0.05 : isVideoHero ? -0.02 : 0.01),
    );
    chassisGroup.add(plate);
  }

  // Real Warm-Amber LED Headlight SpotLights + Anamorphic Flares + Taillight Floor Glow
  const headlightSpots: THREE.SpotLight[] = [];
  const headlightFlareMats: THREE.SpriteMaterial[] = [];
  for (const side of [-1, 1]) {
    if (isPlayer && !isSoftwareGl) {
      const spot = new THREE.SpotLight(0xffcf87, 0.0, 88, Math.PI / 4.8, 0.52, 1.25);
      spot.position.set(side * halfW * 0.65, bodyLow + 0.48, -halfL + 0.1);
      spot.target.position.set(side * halfW * 0.45, -0.35, -halfL - 32);
      chassisGroup.add(spot);
      chassisGroup.add(spot.target);
      headlightSpots.push(spot);
    }

    if (isPlayer && anamorphicFlareMap) {
      const fMat = track(
        new THREE.SpriteMaterial({
          map: anamorphicFlareMap,
          color: 0xffc670,
          transparent: true,
          opacity: 0.0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          depthTest: true,
        }),
      );
      const flare = new THREE.Sprite(fMat);
      flare.position.set(side * halfW * 0.68, bodyLow + 0.46, -halfL - 0.04);
      flare.scale.set(2.15, 0.42, 1);
      chassisGroup.add(flare);
      headlightFlareMats.push(fMat);
    }
  }

  // Taillight ground glow pool
  const brakeGlowMat = track(
    new THREE.MeshBasicMaterial({
      map: contactShadowMap,
      color: 0xef4444,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const tailGlowPool = new THREE.Mesh(
    track(new THREE.PlaneGeometry(spec.width * 1.15, 2.2)),
    brakeGlowMat,
  );
  tailGlowPool.rotation.x = -Math.PI / 2;
  tailGlowPool.position.set(0, 0.03, halfL + 0.85);
  root.add(tailGlowPool);

  // Subtle Reverse + Turn Signal LED bars on rear diffuser
  const revMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      emissive: 0xffffff,
      emissiveIntensity: 0.05,
    }),
  );
  const sigLMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xff8c00,
      emissiveIntensity: 0.05,
    }),
  );
  const sigRMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xff8c00,
      emissiveIntensity: 0.05,
    }),
  );

  // Twin Dual-Layer Blue-Core + Orange Afterburner Exhaust Flames
  const nitroFlames: THREE.Mesh[] = [];
  const outerFlameGeo = track(new THREE.ConeGeometry(0.115, 1.05, 10));
  outerFlameGeo.rotateX(Math.PI / 2);
  const outerFlameMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xff7b24,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const innerFlameGeo = track(new THREE.ConeGeometry(0.068, 0.68, 10));
  innerFlameGeo.rotateX(Math.PI / 2);
  const innerFlameMat = track(
    new THREE.MeshBasicMaterial({
      color: 0x60c5ff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  const exhaustOffsets = spec.id === 'nebula-760s' ? [-0.12, 0.12] : [-0.34, 0.34];
  const exhaustY = spec.id === 'nebula-760s' ? 0.26 : bodyLow + 0.24;
  for (const offset of exhaustOffsets) {
    const outerFlame = new THREE.Mesh(outerFlameGeo, outerFlameMat);
    outerFlame.position.set(offset, exhaustY, halfL + 0.44);
    outerFlame.visible = false;
    const innerCore = new THREE.Mesh(innerFlameGeo, innerFlameMat);
    innerCore.position.set(0, 0, -0.14);
    outerFlame.add(innerCore);
    chassisGroup.add(outerFlame);
    nitroFlames.push(outerFlame);
  }

  const hoodCameraAnchor = new THREE.Object3D();
  hoodCameraAnchor.position.set(0, bodyLow + 0.92, -halfL * 0.38);
  chassisGroup.add(hoodCameraAnchor);

  const cockpitCameraAnchor = new THREE.Object3D();
  cockpitCameraAnchor.position.set(-0.34, bodyLow + 0.88, 0.08);
  chassisGroup.add(cockpitCameraAnchor);

  return {
    activeWingPivot,
    headlightSpots,
    headlightFlareMats,
    brakeGlowMat,
    nitroFlames,
    hoodCameraAnchor,
    cockpitCameraAnchor,
    headlightMeshes: [],
    brakeMaterials: [],
    reverseMaterials: [revMat],
    leftSignalMaterials: [sigLMat],
    rightSignalMaterials: [sigRMat],
  };
}

/**
 * 1. FERRARI 458 ITALIA GT GLB RIG (Hero Supercar / Hypercar / Heritage)
 */
function buildFerrariGLBRig(
  source: THREE.Group,
  spec: VehicleSpec,
  custom: CarCustomization,
  contactShadowMap: THREE.Texture,
  isSoftwareGl: boolean,
  isPlayer: boolean,
  track: <T extends { dispose: () => void }>(item: T) => T,
  plateMap?: THREE.Texture,
  flakeNormalMap?: THREE.Texture,
  aoMap?: THREE.Texture,
  anamorphicFlareMap?: THREE.Texture,
): BuiltVehicle {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const model = source.clone(true);
  // Ferrari.glb raw length ~4.53m, faces -Z, wheels on ground
  model.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(model);
  const rawCenter = rawBox.getCenter(new THREE.Vector3());
  const rawLen = Math.max(1, rawBox.getSize(new THREE.Vector3()).z);
  const scaleFactor = spec.length / rawLen;
  model.scale.setScalar(scaleFactor);
  model.position.set(
    -rawCenter.x * scaleFactor,
    -rawBox.min.y * scaleFactor,
    -rawCenter.z * scaleFactor,
  );
  chassisGroup.add(model);

  const isVideoHero = spec.id === 'nebula-760s';
  const paintMat = track(createCarPaintMaterial(custom, flakeNormalMap));
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(custom.rimColor),
      metalness: 0.9,
      roughness: 0.18,
      envMapIntensity: isVideoHero ? 1.55 : 1.25,
    }),
  );
  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(custom.caliperColor),
      metalness: 0.55,
      roughness: 0.24,
      envMapIntensity: 1.35,
    }),
  );
  const rotorMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x3b414e,
      metalness: 0.85,
      roughness: 0.28,
    }),
  );
  const bronzeTrimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x9a8460,
      metalness: 0.82,
      roughness: 0.24,
      envMapIntensity: 1.35,
    }),
  );
  const darkCarbonAeroMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x151820,
      metalness: 0.38,
      roughness: 0.22,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.35,
    }),
  );
  const grilleMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x07090d,
      metalness: 0.35,
      roughness: 0.62,
    }),
  );
  const headMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffe4b5,
      emissive: 0xffb347,
      emissiveIntensity: isVideoHero ? 1.38 : 1.05,
      roughness: 0.1,
    }),
  );
  const tailMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0xff1a1a,
      emissiveIntensity: isVideoHero ? 1.45 : 1.0,
      roughness: 0.14,
    }),
  );
  const sigLMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xff8c00,
      emissiveIntensity: isVideoHero ? 0.55 : 0.08,
      roughness: 0.2,
    }),
  );
  const sigRMat = track(sigLMat.clone());

  // Apply customized materials onto Ferrari GLB meshes
  model.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const matName = (mat?.name || '').toLowerCase();
    const nodeName = (mesh.name || '').toLowerCase();

    if (matName.includes('body_color') || nodeName === 'body') {
      mesh.material = paintMat;
    } else if (nodeName.startsWith('rim_') || nodeName === 'wheel') {
      mesh.material = rimMat;
    } else if (nodeName === 'brake' || nodeName === 'brakes' || matName === 'brake') {
      mesh.material = isVideoHero ? rotorMat : caliperMat;
    } else if (isVideoHero && (nodeName === 'centre' || matName.includes('ferrari_yellow') || nodeName === 'yellow_trim')) {
      mesh.material = bronzeTrimMat;
    } else if (isVideoHero && (matName.includes('dodgerblu') || nodeName === 'blue')) {
      mesh.material = darkCarbonAeroMat;
    } else if (isVideoHero && nodeName === 'grills') {
      mesh.material = grilleMat;
    } else if (isVideoHero && matName.includes('carbon')) {
      mesh.material = darkCarbonAeroMat;
    } else if (matName.includes('projector_glass') || nodeName === 'lights') {
      mesh.material = headMat;
    } else if (matName.includes('taillight_glass') || nodeName === 'lights_red') {
      mesh.material = tailMat;
    } else if (matName.includes('turn_signal') || nodeName === 'leds') {
      mesh.material = mesh.position.x < 0 ? sigLMat : sigRMat;
    } else if (matName.includes('glass')) {
      mesh.material = track(
        new THREE.MeshPhysicalMaterial({
          color: 0x0b1220,
          metalness: 0.12,
          roughness: 0.05,
          transparent: true,
          opacity: 0.44,
          clearcoat: 1.0,
          envMapIntensity: 1.55,
        }),
      );
    }
  });

  // Extract articulated wheels from ferrari.glb (wheel_fl, wheel_fr, wheel_rl, wheel_rr)
  const wheels: BuiltVehicle['wheels'] = [];
  const caliperGeo = isVideoHero ? track(new THREE.BoxGeometry(0.08, 0.14, 0.11)) : null;
  for (const [wName, isFront] of [
    ['wheel_fl', true],
    ['wheel_fr', true],
    ['wheel_rl', false],
    ['wheel_rr', false],
  ] as const) {
    const wNode = model.getObjectByName(wName);
    if (wNode) {
      const spinGroup = new THREE.Group();
      const children = [...wNode.children];
      for (const c of children) {
        if (c.name.toLowerCase() === 'brake') continue; // Brake rotor/caliper stays fixed while tire/rim spins!
        wNode.remove(c);
        spinGroup.add(c);
      }
      wNode.add(spinGroup);
      if (isVideoHero && caliperGeo) {
        // Add stationary gold performance caliper tucked behind the 5-double-spoke Y-rim
        const isLeft = wName.endsWith('_l');
        const calMesh = new THREE.Mesh(caliperGeo, caliperMat);
        calMesh.position.set(isLeft ? -0.045 : 0.045, isFront ? -0.14 : 0.14, 0.04);
        wNode.add(calMesh);
      }
      wheels.push({
        pivot: wNode as THREE.Group,
        spinGroup,
        baseY: wNode.position.y,
        isFront,
      });
    }
  }

  // Video Hero GT-S Aero Kit: carbon splitter + bronze lip, side skirts, hood pinstripes, rear diffuser, exhaust tips & sharp LED taillight accents
  if (isVideoHero) {
    const halfL = spec.length * 0.5;
    // Front carbon splitter + bronze edge lip + side canards
    const splitter = new THREE.Mesh(track(new THREE.BoxGeometry(2.04, 0.036, 0.36)), darkCarbonAeroMat);
    splitter.position.set(0, 0.14, -halfL + 0.12);
    const frontLipTrim = new THREE.Mesh(track(new THREE.BoxGeometry(2.05, 0.016, 0.04)), bronzeTrimMat);
    frontLipTrim.position.set(0, 0.135, -halfL - 0.05);
    chassisGroup.add(splitter, frontLipTrim);

    for (const side of [-1, 1]) {
      const canard = new THREE.Mesh(track(new THREE.BoxGeometry(0.03, 0.11, 0.22)), darkCarbonAeroMat);
      canard.position.set(side * 1.01, 0.2, -halfL + 0.14);
      const skirt = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.038, 2.22)), darkCarbonAeroMat);
      skirt.position.set(side * 0.96, 0.145, 0.14);
      const skirtTrim = new THREE.Mesh(track(new THREE.BoxGeometry(0.022, 0.018, 2.22)), bronzeTrimMat);
      skirtTrim.position.set(side * 1.025, 0.14, 0.14);
      chassisGroup.add(canard, skirt, skirtTrim);
    }

    // Rear carbon diffuser + vertical strakes + bronze edge trim + twin central exhausts
    const diffuser = new THREE.Mesh(track(new THREE.BoxGeometry(1.78, 0.13, 0.3)), darkCarbonAeroMat);
    diffuser.position.set(0, 0.2, halfL - 0.06);
    chassisGroup.add(diffuser);
    for (const fx of [-0.6, -0.28, 0.28, 0.6]) {
      const fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.025, 0.15, 0.32)), darkCarbonAeroMat);
      fin.position.set(fx, 0.19, halfL - 0.04);
      chassisGroup.add(fin);
    }
    for (const side of [-1, 1]) {
      const bFin = new THREE.Mesh(track(new THREE.BoxGeometry(0.024, 0.13, 0.3)), bronzeTrimMat);
      bFin.position.set(side * 0.84, 0.19, halfL - 0.04);
      chassisGroup.add(bFin);
    }
    const tipGeo = track(new THREE.CylinderGeometry(0.056, 0.062, 0.14, 14));
    tipGeo.rotateX(Math.PI / 2);
    const tipMat = track(new THREE.MeshStandardMaterial({ color: 0x262a34, metalness: 0.92, roughness: 0.22 }));
    for (const ex of [-0.12, 0.12]) {
      const tip = new THREE.Mesh(tipGeo, tipMat);
      tip.position.set(ex, 0.26, halfL + 0.02);
      chassisGroup.add(tip);
    }

    // Sharp rear honeycomb blackout panel + angular crimson LED boomerang light bars
    const rearGrillePanel = new THREE.Mesh(track(new THREE.BoxGeometry(1.76, 0.2, 0.06)), grilleMat);
    rearGrillePanel.position.set(0, 0.8, halfL - 0.1);
    chassisGroup.add(rearGrillePanel);
    for (const side of [-1, 1]) {
      const ledBarTop = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.028, 0.03)), tailMat);
      ledBarTop.position.set(side * 0.7, 0.87, halfL - 0.05);
      ledBarTop.rotation.z = side * 0.16;
      const ledBarSide = new THREE.Mesh(track(new THREE.BoxGeometry(0.028, 0.13, 0.03)), tailMat);
      ledBarSide.position.set(side * 0.86, 0.81, halfL - 0.07);
      ledBarSide.rotation.z = side * -0.25;
      chassisGroup.add(ledBarTop, ledBarSide);
    }
  }

  const swNode = (model.getObjectByName('steering_wheel') as THREE.Group) || new THREE.Group();

  // Always use alpha-transparent contactShadowMap rather than opaque white-backed aoMap
  void aoMap;
  const shared = attachSharedAeroAndLights(
    root,
    chassisGroup,
    spec,
    custom,
    isSoftwareGl,
    isPlayer,
    contactShadowMap,
    track,
    plateMap,
    false,
    anamorphicFlareMap,
  );

  // Calibrate driver eye position cleanly over Ferrari cockpit seat
  shared.cockpitCameraAnchor.position.set(-0.35 * scaleFactor, 0.99 * scaleFactor, 0.14 * scaleFactor);
  shared.hoodCameraAnchor.position.set(0, 0.92 * scaleFactor, -0.78 * scaleFactor);

  // Digital Cockpit Instrument Cluster & Infotainment Display
  const { clusterMap, infotainmentMap } = createCockpitDashboardTexture(track);
  const clusterGeo = track(new THREE.PlaneGeometry(0.24 * scaleFactor, 0.12 * scaleFactor));
  const clusterMat = track(
    new THREE.MeshBasicMaterial({
      map: clusterMap,
      transparent: true,
      opacity: 0.95,
      depthWrite: true,
    }),
  );
  const clusterMesh = new THREE.Mesh(clusterGeo, clusterMat);
  clusterMesh.position.set(-0.35 * scaleFactor, 0.88 * scaleFactor, -0.05 * scaleFactor);
  clusterMesh.rotation.x = -0.18;
  chassisGroup.add(clusterMesh);

  // Center Infotainment Navigation Screen
  const infoGeo = track(new THREE.PlaneGeometry(0.22 * scaleFactor, 0.12 * scaleFactor));
  const infoMat = track(
    new THREE.MeshBasicMaterial({
      map: infotainmentMap,
      transparent: true,
      opacity: 0.92,
      depthWrite: true,
    }),
  );
  const infoMesh = new THREE.Mesh(infoGeo, infoMat);
  infoMesh.position.set(0.02 * scaleFactor, 0.84 * scaleFactor, -0.12 * scaleFactor);
  infoMesh.rotation.set(-0.22, -0.15, 0);
  chassisGroup.add(infoMesh);

  // Ambient LED Dashboard Strip
  const stripGeo = track(
    new THREE.CylinderGeometry(0.007 * scaleFactor, 0.007 * scaleFactor, 0.72 * scaleFactor, 8),
  );
  stripGeo.rotateZ(Math.PI / 2);
  const ambientLedMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x06b6d4,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.9,
      roughness: 0.3,
    }),
  );
  const ledStrip = new THREE.Mesh(stripGeo, ambientLedMat);
  ledStrip.position.set(-0.16 * scaleFactor, 0.82 * scaleFactor, -0.1 * scaleFactor);
  chassisGroup.add(ledStrip);

  return {
    root,
    chassisGroup,
    wheels,
    steeringWheel: swNode,
    doorLeftPivot: new THREE.Group(),
    doorRightPivot: new THREE.Group(),
    activeWingPivot: shared.activeWingPivot,
    headlightSpots: shared.headlightSpots,
    headlightFlareMats: shared.headlightFlareMats,
    headlightMeshes: [headMat, ambientLedMat],
    brakeMaterials: [tailMat],
    reverseMaterials: shared.reverseMaterials,
    leftSignalMaterials: [sigLMat, ...shared.leftSignalMaterials],
    rightSignalMaterials: [sigRMat, ...shared.rightSignalMaterials],
    brakeGlowMat: shared.brakeGlowMat,
    nitroFlames: shared.nitroFlames,
    hoodCameraAnchor: shared.hoodCameraAnchor,
    cockpitCameraAnchor: shared.cockpitCameraAnchor,
    dispose: () => {},
  };
}

/**
 * 2. KHRONOS CONCEPT COUPE GLB RIG (Opening GLB Doors + Steering + Spinning Wheels)
 */
function buildConceptCoupeGLBRig(
  source: THREE.Group,
  spec: VehicleSpec,
  custom: CarCustomization,
  contactShadowMap: THREE.Texture,
  isSoftwareGl: boolean,
  isPlayer: boolean,
  track: <T extends { dispose: () => void }>(item: T) => T,
  plateMap?: THREE.Texture,
  flakeNormalMap?: THREE.Texture,
  anamorphicFlareMap?: THREE.Texture,
): BuiltVehicle {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const model = source.clone(true);
  model.updateMatrixWorld(true);

  // Align Concept Coupe orientation cleanly using Headlights vs Taillights in world space so headlights face -Z
  const headObj = model.getObjectByName('BodyHeadlights');
  const tailObj = model.getObjectByName('BodyTaillights');
  if (headObj && tailObj) {
    const hPos = new THREE.Vector3();
    const tPos = new THREE.Vector3();
    headObj.getWorldPosition(hPos);
    tailObj.getWorldPosition(tPos);
    const angle = Math.atan2(hPos.x - tPos.x, hPos.z - tPos.z);
    model.rotation.y += Math.PI - angle;
    model.updateMatrixWorld(true);
  }

  const alignedBox = new THREE.Box3().setFromObject(model);
  const alignedSize = alignedBox.getSize(new THREE.Vector3());
  const alignedCenter = alignedBox.getCenter(new THREE.Vector3());
  const scaleFactor = spec.length / Math.max(1, alignedSize.z);
  model.scale.setScalar(scaleFactor);
  model.position.set(
    -alignedCenter.x * scaleFactor,
    -alignedBox.min.y * scaleFactor,
    -alignedCenter.z * scaleFactor,
  );
  chassisGroup.add(model);
  chassisGroup.updateMatrixWorld(true);

  const paintMat = track(createCarPaintMaterial(custom, flakeNormalMap));
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(custom.rimColor),
      metalness: 0.9,
      roughness: 0.2,
      envMapIntensity: 1.45,
    }),
  );
  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(custom.caliperColor),
      metalness: 0.52,
      roughness: 0.26,
      envMapIntensity: 1.25,
    }),
  );
  const carbonTrimMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x161920,
      metalness: 0.42,
      roughness: 0.22,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.35,
    }),
  );
  const darkSeatMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x191d24,
      roughness: 0.72,
      metalness: 0.08,
    }),
  );
  const smokedGlassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0b1220,
      metalness: 0.15,
      roughness: 0.05,
      transparent: true,
      opacity: 0.46,
      clearcoat: 1.0,
      envMapIntensity: 1.6,
    }),
  );
  const headMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffe4b5,
      emissive: 0xffb347,
      emissiveIntensity: 1.05,
      roughness: 0.1,
    }),
  );
  const tailMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0xff1e1e,
      emissiveIntensity: 1.15,
      roughness: 0.14,
    }),
  );
  const sigMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xff8c00,
      emissiveIntensity: 0.08,
      roughness: 0.2,
    }),
  );

  model.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const mName = (mat?.name || '').toLowerCase();
    const nName = (mesh.name || '').toLowerCase();

    if (mName === 'license' || nName.includes('license')) {
      mesh.visible = false;
    } else if (nName.includes('seat') && nName.includes('color')) {
      mesh.material = darkSeatMat;
    } else if (mName.includes('paint 1') || mName.includes('paint 2') || nName.includes('color1')) {
      mesh.material = paintMat;
    } else if (mName.includes('rim')) {
      mesh.material = rimMat;
    } else if (mName === 'brake') {
      mesh.material = caliperMat;
    } else if (mName.includes('panel sides') || mName.includes('hardware') || mName.includes('mirror')) {
      mesh.material = carbonTrimMat;
    } else if (mName === 'glass' || nName.includes('windshield') || nName.includes('window')) {
      mesh.material = smokedGlassMat;
    } else if (mName.includes('headlight') || nName.includes('headlight')) {
      mesh.material = headMat;
    } else if (mName.includes('brakelight') || nName.includes('taillight')) {
      mesh.material = tailMat;
    } else if (mName.includes('signallight') || nName.includes('turnsignal')) {
      mesh.material = sigMat;
    }
  });

  // Build world-aligned wheel pivots around the 4 Wheel nodes (straighten baked showcase front steering)
  const wheels: BuiltVehicle['wheels'] = [];
  for (const [wName, isFront] of [
    ['WheelFrontL', true],
    ['WheelFrontR', true],
    ['WheelRearL', false],
    ['WheelRearR', false],
  ] as const) {
    const wNode = model.getObjectByName(wName);
    if (wNode) {
      if (isFront) {
        const e = new THREE.Euler().setFromQuaternion(wNode.quaternion, 'ZYX');
        e.z = 0;
        e.y = 0;
        wNode.quaternion.setFromEuler(e);
        wNode.updateMatrixWorld(true);
      }
      const worldCenter = new THREE.Box3().setFromObject(wNode).getCenter(new THREE.Vector3());
      const pivot = new THREE.Group();
      pivot.position.copy(worldCenter);
      const spinGroup = new THREE.Group();
      pivot.add(spinGroup);
      chassisGroup.add(pivot);
      spinGroup.attach(wNode);
      wheels.push({
        pivot,
        spinGroup,
        baseY: pivot.position.y,
        isFront,
      });
    }
  }

  // Real Articulated GLB Doors for 3D Garage inspection
  const doorLeftPivot = new THREE.Group();
  const doorRightPivot = new THREE.Group();
  doorLeftPivot.position.set(-spec.width * 0.46, 0.55, -spec.length * 0.16);
  doorRightPivot.position.set(spec.width * 0.46, 0.55, -spec.length * 0.16);
  chassisGroup.add(doorLeftPivot, doorRightPivot);
  const leftDoorSet = new Set<THREE.Object3D>();
  const rightDoorSet = new Set<THREE.Object3D>();
  const hasDoorAncestorIn = (node: THREE.Object3D, set: Set<THREE.Object3D>): boolean => {
    let cur = node.parent;
    while (cur && cur !== model) {
      if (set.has(cur)) return true;
      cur = cur.parent;
    }
    return false;
  };
  model.traverse((obj) => {
    if (!obj) return;
    const name = obj.name || '';
    if (name.startsWith('BodyDoorL') || name.startsWith('InteriorDoorL')) {
      if (!hasDoorAncestorIn(obj, leftDoorSet)) leftDoorSet.add(obj);
    } else if (name.startsWith('BodyDoorR') || name.startsWith('InteriorDoorR')) {
      if (!hasDoorAncestorIn(obj, rightDoorSet)) rightDoorSet.add(obj);
    }
  });
  leftDoorSet.forEach((obj) => doorLeftPivot.attach(obj));
  rightDoorSet.forEach((obj) => doorRightPivot.attach(obj));

  const shared = attachSharedAeroAndLights(
    root,
    chassisGroup,
    spec,
    custom,
    isSoftwareGl,
    isPlayer,
    contactShadowMap,
    track,
    plateMap,
    false,
    anamorphicFlareMap,
  );

  return {
    root,
    chassisGroup,
    wheels,
    steeringWheel: new THREE.Group(),
    doorLeftPivot,
    doorRightPivot,
    activeWingPivot: shared.activeWingPivot,
    headlightSpots: shared.headlightSpots,
    headlightFlareMats: shared.headlightFlareMats,
    headlightMeshes: [headMat],
    brakeMaterials: [tailMat],
    reverseMaterials: shared.reverseMaterials,
    leftSignalMaterials: [sigMat],
    rightSignalMaterials: [sigMat],
    brakeGlowMat: shared.brakeGlowMat,
    nitroFlames: shared.nitroFlames,
    hoodCameraAnchor: shared.hoodCameraAnchor,
    cockpitCameraAnchor: shared.cockpitCameraAnchor,
    dispose: () => {},
  };
}

/**
 * 3. RALLY GT / OFF-ROAD 4X4 GLB RIG (pmndrs/racing-game Chassis + Wheels)
 */
function buildRallyGLBRig(
  chassisSrc: THREE.Group,
  wheelSrc: THREE.Group,
  spec: VehicleSpec,
  custom: CarCustomization,
  contactShadowMap: THREE.Texture,
  isSoftwareGl: boolean,
  isPlayer: boolean,
  track: <T extends { dispose: () => void }>(item: T) => T,
  plateMap?: THREE.Texture,
  flakeNormalMap?: THREE.Texture,
  anamorphicFlareMap?: THREE.Texture,
): BuiltVehicle {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const isOffroad = spec.silhouette === 'offroad';
  const model = chassisSrc.clone(true);
  model.rotation.y = Math.PI; // Faces -Z
  model.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(model);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const scaleX = spec.width / Math.max(1, rawSize.x);
  const scaleY = (spec.height * (isOffroad ? 0.86 : 0.92)) / Math.max(0.5, rawSize.y);
  const scaleZ = spec.length / Math.max(1, rawSize.z);
  model.scale.set(scaleX, scaleY, scaleZ);
  model.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(model);
  const liftY = spec.rideHeight + (isOffroad ? 0.14 : 0.04);
  model.position.y = liftY - scaledBox.min.y;
  chassisGroup.add(model);

  const paintMat = track(createCarPaintMaterial(custom, flakeNormalMap));
  const headMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffe4b5,
      emissive: 0xffb347,
      emissiveIntensity: 1.05,
      roughness: 0.1,
    }),
  );
  const tailMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0xff1e1e,
      emissiveIntensity: 1.0,
      roughness: 0.15,
    }),
  );
  const sigMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xff8c00,
      emissiveIntensity: 0.08,
    }),
  );

  model.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const mName = (mat?.name || '').toLowerCase();
    const nName = (mesh.name || '').toLowerCase();
    if (mName.includes('bodypaint')) {
      mesh.material = paintMat;
    } else if (mName.includes('headlight') || nName.includes('headlight')) {
      mesh.material = headMat;
    } else if (mName.includes('brakelight') || nName.includes('brakelight')) {
      mesh.material = tailMat;
    } else if (mName.includes('turnsignal') || nName.includes('turnsignal')) {
      mesh.material = sigMat;
    }
  });

  // Hide built-in decorative spare wheel if present & mount 4 real GLB rally wheels
  const spare = model.getObjectByName('Wheel');
  if (spare) spare.visible = false;

  const wheels: BuiltVehicle['wheels'] = [];
  const halfTrack = spec.width * 0.45;
  const frontZ = -spec.length * 0.31;
  const rearZ = spec.length * 0.31;
  const wPosList: Array<[number, number, boolean, number]> = [
    [-halfTrack, frontZ, true, 0],
    [halfTrack, frontZ, true, Math.PI],
    [-halfTrack, rearZ, false, 0],
    [halfTrack, rearZ, false, Math.PI],
  ];

  // Normalize wheel radius cleanly
  const wSample = wheelSrc.clone(true);
  const wBox = new THREE.Box3().setFromObject(wSample);
  const wRawR = Math.max(0.1, wBox.getSize(new THREE.Vector3()).y * 0.5);
  const wScale = spec.wheelRadius / wRawR;
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(custom.rimColor),
      metalness: 0.85,
      roughness: 0.22,
    }),
  );

  for (const [wx, wz, isFront, flipY] of wPosList) {
    const pivot = new THREE.Group();
    pivot.position.set(wx, spec.wheelRadius, wz);
    const spinGroup = new THREE.Group();
    const wClone = wheelSrc.clone(true);
    wClone.scale.set(wScale * (isOffroad ? 1.28 : 1.0), wScale, wScale);
    wClone.rotation.y = flipY;
    wClone.traverse((c) => {
      const m = c as THREE.Mesh;
      if (!m.isMesh) return;
      m.castShadow = true;
      const mn = ((m.material as THREE.Material)?.name || '').toLowerCase();
      if (mn.includes('material.009')) {
        m.material = rimMat;
      }
    });
    spinGroup.add(wClone);
    pivot.add(spinGroup);
    root.add(pivot);
    wheels.push({ pivot, spinGroup, baseY: spec.wheelRadius, isFront });
  }

  // Off-road desert roof lightbar pod
  if (isOffroad) {
    const barMat = track(new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.4, metalness: 0.7 }));
    const bar = new THREE.Mesh(track(new THREE.BoxGeometry(spec.width * 0.62, 0.08, 0.14)), barMat);
    bar.position.set(0, spec.height * 0.96, -0.15);
    const ledStrip = new THREE.Mesh(track(new THREE.BoxGeometry(spec.width * 0.56, 0.05, 0.04)), headMat);
    ledStrip.position.set(0, spec.height * 0.96, -0.22);
    chassisGroup.add(bar, ledStrip);
  }

  const shared = attachSharedAeroAndLights(
    root,
    chassisGroup,
    spec,
    custom,
    isSoftwareGl,
    isPlayer,
    contactShadowMap,
    track,
    plateMap,
    false,
    anamorphicFlareMap,
  );

  return {
    root,
    chassisGroup,
    wheels,
    steeringWheel: new THREE.Group(),
    doorLeftPivot: new THREE.Group(),
    doorRightPivot: new THREE.Group(),
    activeWingPivot: shared.activeWingPivot,
    headlightSpots: shared.headlightSpots,
    headlightFlareMats: shared.headlightFlareMats,
    headlightMeshes: [headMat],
    brakeMaterials: [tailMat],
    reverseMaterials: shared.reverseMaterials,
    leftSignalMaterials: [sigMat],
    rightSignalMaterials: [sigMat],
    brakeGlowMat: shared.brakeGlowMat,
    nitroFlames: shared.nitroFlames,
    hoodCameraAnchor: shared.hoodCameraAnchor,
    cockpitCameraAnchor: shared.cockpitCameraAnchor,
    dispose: () => {},
  };
}

/**
 * 4. BMW M5 COMPETITION GLB RIG (Real 5 Series Super-Sedan w/ Opening Doors, Interior, & M5 Wheels)
 */
function buildBmwM5GLBRig(
  source: THREE.Group,
  spec: VehicleSpec,
  custom: CarCustomization,
  contactShadowMap: THREE.Texture,
  isSoftwareGl: boolean,
  isPlayer: boolean,
  track: <T extends { dispose: () => void }>(item: T) => T,
  plateMap?: THREE.Texture,
  flakeNormalMap?: THREE.Texture,
  anamorphicFlareMap?: THREE.Texture,
): BuiltVehicle {
  const root = new THREE.Group();
  const chassisGroup = new THREE.Group();
  root.add(chassisGroup);

  const model = source.clone(true);
  // 2018_bmw_m5.glb faces +Z raw and has 0.01 FBX root scale -> rotate 180° so front faces -Z
  model.rotation.y = Math.PI;
  model.updateMatrixWorld(true);

  const rawBox = new THREE.Box3().setFromObject(model);
  const rawSize = rawBox.getSize(new THREE.Vector3());
  const scaleFactor = spec.length / Math.max(0.001, rawSize.z);
  model.scale.setScalar(scaleFactor);
  model.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(model);
  const scaledCenter = scaledBox.getCenter(new THREE.Vector3());
  model.position.set(
    -scaledCenter.x,
    -scaledBox.min.y,
    -scaledCenter.z,
  );
  chassisGroup.add(model);
  chassisGroup.updateMatrixWorld(true);

  const paintMat = track(createCarPaintMaterial(custom, flakeNormalMap));
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(custom.rimColor),
      metalness: 0.88,
      roughness: 0.16,
      envMapIntensity: 1.35,
    }),
  );
  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(custom.caliperColor),
      metalness: 0.45,
      roughness: 0.28,
    }),
  );
  const headMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xffe4b5,
      emissive: 0xffb347,
      emissiveIntensity: 1.05,
      roughness: 0.1,
    }),
  );
  const tailMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdc2626,
      emissive: 0xff1e1e,
      emissiveIntensity: 1.0,
      roughness: 0.15,
    }),
  );
  const sigLMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xff8c00,
      emissiveIntensity: 0.08,
      roughness: 0.2,
    }),
  );
  const sigRMat = track(sigLMat.clone());
  const glassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      metalness: 0.25,
      roughness: 0.06,
      transparent: true,
      opacity: 0.44,
      envMapIntensity: 1.5,
    }),
  );
  const carbonMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x161920,
      metalness: 0.38,
      roughness: 0.24,
    }),
  );
  const dashGlowMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe0f2fe,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.75,
      roughness: 0.25,
    }),
  );

  const tmpCenter = new THREE.Vector3();
  const hasAncestor = (obj: THREE.Object3D, pattern: RegExp): boolean => {
    let cur: THREE.Object3D | null = obj;
    while (cur && cur !== model) {
      if (pattern.test(cur.name || '')) return true;
      cur = cur.parent;
    }
    return false;
  };

  model.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const matName = (mat?.name || '').toLowerCase();

    if (matName.includes('bm_carpaint_max')) {
      mesh.material = paintMat;
    } else if (matName.includes('bm_carpaint_trim_carbon')) {
      mesh.material = carbonMat;
    } else if (matName.includes('bm_rim_main') || matName.includes('bm_rim_secondary')) {
      mesh.material = rimMat;
    } else if (matName.includes('bmat_details_hub')) {
      mesh.material = caliperMat;
    } else if (matName.includes('bm_glass_windowfront')) {
      mesh.material = glassMat;
    } else if (matName.includes('bm_lightglass_orange')) {
      new THREE.Box3().setFromObject(mesh).getCenter(tmpCenter);
      mesh.material = tmpCenter.x < 0 ? sigLMat : sigRMat;
    } else if (
      matName.includes('bm_lightglassnormal_outerred') ||
      matName.includes('bm_lightglass_red') ||
      (hasAncestor(mesh, /TailLight/i) && matName.includes('bm_lightbucket'))
    ) {
      mesh.material = tailMat;
    } else if (
      hasAncestor(mesh, /HeadLight/i) &&
      (matName.includes('bm_lightbucket') || matName === 'emis')
    ) {
      mesh.material = headMat;
    } else if (matName === 'emis') {
      mesh.material = dashGlowMat;
    }
  });

  // Articulated 4 spinning & steering wheels with fixed brake calipers
  const wheels: BuiltVehicle['wheels'] = [];
  for (const [wPrefix, isFront] of [
    ['3DWheel_Front_L', true],
    ['3DWheel_Front_R', true],
    ['3DWheel_Rear_L', false],
    ['3DWheel_Rear_R', false],
  ] as const) {
    let wNode: THREE.Object3D | undefined;
    model.traverse((o) => {
      if (!wNode && o.name.startsWith(wPrefix)) wNode = o;
    });
    if (wNode) {
      const wCenter = new THREE.Box3().setFromObject(wNode).getCenter(new THREE.Vector3());
      const pivot = new THREE.Group();
      pivot.position.copy(wCenter);
      const spinGroup = new THREE.Group();
      pivot.add(spinGroup);
      chassisGroup.add(pivot);

      const brakeNodes: THREE.Object3D[] = [];
      for (const c of wNode.children) {
        if (/SM_Brake_/i.test(c.name)) {
          brakeNodes.push(c);
        }
      }
      for (const bn of brakeNodes) {
        pivot.attach(bn);
      }
      spinGroup.attach(wNode);
      wheels.push({
        pivot,
        spinGroup,
        baseY: pivot.position.y,
        isFront,
      });
    }
  }

  // Real Articulated Front Doors + Side Mirrors for 3D Garage inspection
  const doorLeftPivot = new THREE.Group();
  const doorRightPivot = new THREE.Group();
  doorLeftPivot.position.set(-spec.width * 0.44, 0.65, -spec.length * 0.19);
  doorRightPivot.position.set(spec.width * 0.44, 0.65, -spec.length * 0.19);
  chassisGroup.add(doorLeftPivot, doorRightPivot);

  const leftDoorObjs: THREE.Object3D[] = [];
  const rightDoorObjs: THREE.Object3D[] = [];
  model.traverse((obj) => {
    const n = obj.name || '';
    if (/^b(DoorL|MirrorBaseL|MirrorL)/i.test(n) && obj.children.length > 0) {
      leftDoorObjs.push(obj);
    } else if (/^b(DoorR|MirrorBaseR|MirrorR)/i.test(n) && obj.children.length > 0) {
      rightDoorObjs.push(obj);
    }
  });
  for (const o of leftDoorObjs) doorLeftPivot.attach(o);
  for (const o of rightDoorObjs) doorRightPivot.attach(o);

  // Articulated BMW M5 Steering Wheel centered on its column
  const steeringWheel = new THREE.Group();
  let swNode: THREE.Object3D | undefined;
  model.traverse((o) => {
    if (!swNode && /^bSteeringWheel5_Mesh/i.test(o.name) && o.children.length > 0) {
      swNode = o;
    }
  });
  const swCenter = new THREE.Vector3(-0.39, 0.9, -0.32);
  if (swNode) {
    new THREE.Box3().setFromObject(swNode).getCenter(swCenter);
    steeringWheel.position.copy(swCenter);
    chassisGroup.add(steeringWheel);
    steeringWheel.attach(swNode);
  } else {
    chassisGroup.add(steeringWheel);
  }

  const shared = attachSharedAeroAndLights(
    root,
    chassisGroup,
    spec,
    custom,
    isSoftwareGl,
    isPlayer,
    contactShadowMap,
    track,
    plateMap,
    false,
    anamorphicFlareMap,
  );

  // Calibrate driver eye anchor cleanly behind BMW M5 steering wheel & hood anchor over power-dome
  shared.cockpitCameraAnchor.position.set(swCenter.x, swCenter.y + 0.34, swCenter.z + 0.42);
  shared.hoodCameraAnchor.position.set(0, 1.18, -0.92);

  return {
    root,
    chassisGroup,
    wheels,
    steeringWheel,
    doorLeftPivot,
    doorRightPivot,
    activeWingPivot: shared.activeWingPivot,
    headlightSpots: shared.headlightSpots,
    headlightFlareMats: shared.headlightFlareMats,
    headlightMeshes: [headMat, dashGlowMat],
    brakeMaterials: [tailMat],
    reverseMaterials: shared.reverseMaterials,
    leftSignalMaterials: [sigLMat, ...shared.leftSignalMaterials],
    rightSignalMaterials: [sigRMat, ...shared.rightSignalMaterials],
    brakeGlowMat: shared.brakeGlowMat,
    nitroFlames: shared.nitroFlames,
    hoodCameraAnchor: shared.hoodCameraAnchor,
    cockpitCameraAnchor: shared.cockpitCameraAnchor,
    dispose: () => {},
  };
}

export function buildVehicleMesh(
  spec: VehicleSpec,
  custom: CarCustomization,
  contactShadowMap: THREE.Texture,
  isSoftwareGl: boolean,
  isPlayer = true,
  plateMap?: THREE.Texture,
  flakeNormalMap?: THREE.Texture,
  assetsArg?: LoadedAssetPack | null,
  anamorphicFlareMap?: THREE.Texture,
): BuiltVehicle {
  const disposables: Array<{ dispose: () => void }> = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };
  const assets = assetsArg || getLoadedAssetPack();

  const vModels = assets?.models?.vehicles;
  let built: BuiltVehicle;
  if (assets && vModels) {
    // Route each VehicleSpec cleanly onto real high-detail GLB vehicles!
    if ((spec.id === 'bmw-m5' || spec.id === 'veloce-coupe') && vModels.bmwM5) {
      built = buildBmwM5GLBRig(
        vModels.bmwM5,
        spec,
        custom,
        contactShadowMap,
        isSoftwareGl,
        isPlayer,
        track,
        plateMap,
        flakeNormalMap,
        anamorphicFlareMap,
      );
    } else if (
      (spec.id === 'nebula-760s' ||
        spec.id === 'aetheris-v12' ||
        spec.id === 'solstice-gtr' ||
        spec.id === 'ignis-stradale' ||
        spec.id === 'monza-1969') &&
      vModels.ferrari
    ) {
      built = buildFerrariGLBRig(
        vModels.ferrari,
        spec,
        custom,
        contactShadowMap,
        isSoftwareGl,
        isPlayer,
        track,
        plateMap,
        flakeNormalMap,
        assets.pbrTextures.ferrariAo,
        anamorphicFlareMap,
      );
    } else if (
      (spec.silhouette === 'hypercar' ||
        spec.silhouette === 'supercar' ||
        spec.silhouette === 'muscle' ||
        spec.id === 'cobalt-specr') &&
      vModels.conceptCoupe
    ) {
      built = buildConceptCoupeGLBRig(
        vModels.conceptCoupe,
        spec,
        custom,
        contactShadowMap,
        isSoftwareGl,
        isPlayer,
        track,
        plateMap,
        flakeNormalMap,
        anamorphicFlareMap,
      );
    } else if (vModels.rallyChassis && vModels.rallyWheel) {
      built = buildRallyGLBRig(
        vModels.rallyChassis,
        vModels.rallyWheel,
        spec,
        custom,
        contactShadowMap,
        isSoftwareGl,
        isPlayer,
        track,
        plateMap,
        flakeNormalMap,
        anamorphicFlareMap,
      );
    } else if (vModels.conceptCoupe) {
      built = buildConceptCoupeGLBRig(
        vModels.conceptCoupe,
        spec,
        custom,
        contactShadowMap,
        isSoftwareGl,
        isPlayer,
        track,
        plateMap,
        flakeNormalMap,
        anamorphicFlareMap,
      );
    } else {
      const root = new THREE.Group();
      const chassisGroup = new THREE.Group();
      root.add(chassisGroup);
      const shared = attachSharedAeroAndLights(
        root,
        chassisGroup,
        spec,
        custom,
        isSoftwareGl,
        isPlayer,
        contactShadowMap,
        track,
        plateMap,
        false,
        anamorphicFlareMap,
      );
      built = {
        root,
        chassisGroup,
        wheels: [],
        steeringWheel: new THREE.Group(),
        doorLeftPivot: new THREE.Group(),
        doorRightPivot: new THREE.Group(),
        ...shared,
        dispose: () => {},
      };
    }
  } else {
    // Minimal safety container if called before preload completes
    const root = new THREE.Group();
    const chassisGroup = new THREE.Group();
    root.add(chassisGroup);
    const shared = attachSharedAeroAndLights(
      root,
      chassisGroup,
      spec,
      custom,
      isSoftwareGl,
      isPlayer,
      contactShadowMap,
      track,
      plateMap,
      false,
      anamorphicFlareMap,
    );
    built = {
      root,
      chassisGroup,
      wheels: [],
      steeringWheel: new THREE.Group(),
      doorLeftPivot: new THREE.Group(),
      doorRightPivot: new THREE.Group(),
      ...shared,
      dispose: () => {},
    };
  }

  const paintMats: THREE.MeshPhysicalMaterial[] = [];
  built.root.traverse((obj) => {
    const m = obj as THREE.Mesh;
    if (!m.isMesh) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const mat of mats) {
      if (mat && mat.userData?.isCarPaint && !paintMats.includes(mat as THREE.MeshPhysicalMaterial)) {
        paintMats.push(mat as THREE.MeshPhysicalMaterial);
      }
    }
  });

  built.setWetness = (wet01: number) => {
    const w = THREE.MathUtils.clamp(wet01, 0, 1);
    for (const pm of paintMats) {
      const baseRough = (pm.userData.baseRoughness as number) ?? 0.18;
      const baseCoat = (pm.userData.baseClearcoat as number) ?? 1.0;
      const baseCoatRough = (pm.userData.baseClearcoatRoughness as number) ?? 0.04;
      const baseEnv = (pm.userData.baseEnvIntensity as number) ?? 1.45;
      pm.roughness = THREE.MathUtils.lerp(baseRough, Math.min(baseRough, 0.14), w);
      pm.clearcoat = THREE.MathUtils.lerp(baseCoat, 1.0, w);
      pm.clearcoatRoughness = THREE.MathUtils.lerp(baseCoatRough, 0.018, w);
      pm.envMapIntensity = THREE.MathUtils.lerp(baseEnv, baseEnv * 1.18, w);
    }
  };

  built.dispose = () => {
    disposables.forEach((d) => d.dispose());
  };
  return built;
}

interface MergedCompactTemplate {
  paintGeo: THREE.BufferGeometry | null;
  trimGeo: THREE.BufferGeometry | null;
  glassGeo: THREE.BufferGeometry | null;
  headGeo: THREE.BufferGeometry | null;
  tailGeo: THREE.BufferGeometry | null;
  targetLen: number;
}

const compactCarTemplateCache = new Map<string, MergedCompactTemplate>();

function bakeGeometryForMerge(
  rawGeo: THREE.BufferGeometry,
  worldMat: THREE.Matrix4,
): THREE.BufferGeometry | null {
  if (!rawGeo.getAttribute('position')) return null;
  const nonIdx = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  const pos = nonIdx.getAttribute('position');
  if (!pos || pos.count === 0) {
    nonIdx.dispose();
    return null;
  }
  if (!nonIdx.getAttribute('normal')) {
    nonIdx.computeVertexNormals();
  }
  for (const attr of Object.keys(nonIdx.attributes)) {
    if (attr !== 'position' && attr !== 'normal') {
      nonIdx.deleteAttribute(attr);
    }
  }
  nonIdx.applyMatrix4(worldMat);
  return nonIdx;
}

function getMergedCompactTemplate(
  assets: LoadedAssetPack,
  style: 'racer' | 'sedan' | 'suv' | 'truck' | 'taxi' | 'bus' | 'luxury_supercar',
  variantIndex: number,
): MergedCompactTemplate {
  const modelKey =
    style === 'sedan' || (style === 'racer' && variantIndex % 3 === 1)
      ? 'bmw_m5'
      : style === 'luxury_supercar' || (style === 'racer' && variantIndex % 2 === 0)
        ? 'ferrari'
        : style === 'racer'
          ? 'concept'
          : `rally_${style}`;

  const cached = compactCarTemplateCache.get(modelKey);
  if (cached) return cached;

  let targetModel: THREE.Group;
  let targetLen = 4.65;
  let liftY = 0;

  if (modelKey === 'bmw_m5') {
    targetModel = assets.models.vehicles.bmwM5.clone(true);
    targetModel.rotation.y = Math.PI;
    targetLen = 4.92;
  } else if (modelKey === 'ferrari') {
    targetModel = assets.models.vehicles.ferrari.clone(true);
    targetLen = 4.65;
  } else if (modelKey === 'concept') {
    targetModel = assets.models.vehicles.conceptCoupe.clone(true);
    targetModel.updateMatrixWorld(true);
    const hObj = targetModel.getObjectByName('BodyHeadlights');
    const tObj = targetModel.getObjectByName('BodyTaillights');
    if (hObj && tObj) {
      const hp = new THREE.Vector3();
      const tp = new THREE.Vector3();
      hObj.getWorldPosition(hp);
      tObj.getWorldPosition(tp);
      const angle = Math.atan2(hp.x - tp.x, hp.z - tp.z);
      targetModel.rotation.y += Math.PI - angle;
      targetModel.updateMatrixWorld(true);
    }
    targetLen = 4.6;
  } else {
    targetModel = assets.models.vehicles.rallyChassis.clone(true);
    targetModel.rotation.y = Math.PI;
    const isTall = style === 'suv' || style === 'truck' || style === 'bus';
    targetLen = style === 'bus' ? 6.4 : style === 'truck' ? 5.4 : 4.5;
    liftY = isTall ? 0.16 : 0.05;
    const spare = targetModel.getObjectByName('Wheel');
    if (spare) spare.visible = false;
  }

  targetModel.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(targetModel);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const scale = targetLen / Math.max(0.001, size.z);
  targetModel.scale.setScalar(scale);
  if (style === 'suv' || style === 'truck' || style === 'bus') {
    targetModel.scale.y *= style === 'bus' ? 1.48 : 1.24;
  }
  targetModel.updateMatrixWorld(true);
  const sBox = new THREE.Box3().setFromObject(targetModel);
  targetModel.position.set(
    -center.x * scale,
    liftY - sBox.min.y,
    -center.z * scale,
  );
  targetModel.updateMatrixWorld(true);

  const root = new THREE.Group();
  root.add(targetModel);

  if (modelKey.startsWith('rally_')) {
    const wSrc = assets.models.vehicles.rallyWheel;
    const wBox = new THREE.Box3().setFromObject(wSrc);
    const wScale = 0.38 / Math.max(0.1, wBox.getSize(new THREE.Vector3()).y * 0.5);
    const halfX = 0.9;
    const fz = -targetLen * 0.31;
    const rz = targetLen * 0.31;
    for (const [wx, wz, ry] of [
      [-halfX, fz, 0],
      [halfX, fz, Math.PI],
      [-halfX, rz, 0],
      [halfX, rz, Math.PI],
    ]) {
      const w = wSrc.clone(true);
      w.scale.setScalar(wScale);
      w.rotation.y = ry;
      w.position.set(wx, 0.38, wz);
      root.add(w);
    }
  }
  root.updateMatrixWorld(true);

  const paintGeos: THREE.BufferGeometry[] = [];
  const trimGeos: THREE.BufferGeometry[] = [];
  const glassGeos: THREE.BufferGeometry[] = [];
  const headGeos: THREE.BufferGeometry[] = [];
  const tailGeos: THREE.BufferGeometry[] = [];

  root.traverse((child) => {
    const m = child as THREE.Mesh;
    if (!m.isMesh || !m.visible || !m.geometry) return;
    const matName = ((m.material as THREE.Material)?.name || '').toLowerCase();
    const nName = (m.name || '').toLowerCase();
    const baked = bakeGeometryForMerge(m.geometry, m.matrixWorld);
    if (!baked) return;

    if (
      matName.includes('body_color') ||
      matName.includes('paint 1') ||
      matName.includes('paint 2') ||
      matName.includes('bodypaint') ||
      matName.includes('bm_carpaint_max') ||
      nName === 'body'
    ) {
      paintGeos.push(baked);
    } else if (
      matName.includes('projector_glass') ||
      matName.includes('headlight') ||
      matName.includes('bm_lightglassnormal_clear') ||
      nName === 'lights'
    ) {
      headGeos.push(baked);
    } else if (
      matName.includes('taillight') ||
      matName.includes('brakelight') ||
      matName.includes('bm_lightglassnormal_outerred') ||
      matName.includes('bm_lightglass_red') ||
      nName === 'lights_red'
    ) {
      tailGeos.push(baked);
    } else if (
      matName.includes('glass') ||
      matName.includes('bm_glass_windowfront') ||
      nName.includes('windshield') ||
      nName.includes('window')
    ) {
      glassGeos.push(baked);
    } else {
      trimGeos.push(baked);
    }
  });

  const safeMerge = (arr: THREE.BufferGeometry[]) => {
    if (arr.length === 0) return null;
    const merged = mergeGeometries(arr, false);
    arr.forEach((g) => g.dispose());
    return merged;
  };

  const tpl: MergedCompactTemplate = {
    paintGeo: safeMerge(paintGeos),
    trimGeo: safeMerge(trimGeos),
    glassGeo: safeMerge(glassGeos),
    headGeo: safeMerge(headGeos),
    tailGeo: safeMerge(tailGeos),
    targetLen,
  };
  compactCarTemplateCache.set(modelKey, tpl);
  return tpl;
}

/**
 * Compact REAL GLB Mesh builder for AI Opponents, Boulevard Exotics, & Open-World Traffic
 * (Pre-merged into 5 fast draw calls per car instead of 109!)
 */
export function buildCompactCarMesh(
  hexColor: string,
  style: 'racer' | 'sedan' | 'suv' | 'truck' | 'taxi' | 'bus' | 'luxury_supercar' = 'racer',
  contactShadowMap?: THREE.Texture,
  variantIndex = 0,
): THREE.Group {
  const g = new THREE.Group();
  const assets = getLoadedAssetPack();
  if (!assets) return g;

  const tpl = getMergedCompactTemplate(assets, style, variantIndex);
  const carColor = style === 'taxi' ? '#FACC15' : hexColor;

  const paintMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(carColor),
    metalness: style === 'racer' || style === 'luxury_supercar' ? 0.65 : 0.35,
    roughness: style === 'racer' || style === 'luxury_supercar' ? 0.2 : 0.3,
    envMapIntensity: 1.2,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    metalness: 0.45,
    roughness: 0.48,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    metalness: 0.25,
    roughness: 0.08,
    transparent: true,
    opacity: 0.55,
  });
  const headMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xfffbeb,
    emissiveIntensity: 1.4,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    emissive: 0xff1e1e,
    emissiveIntensity: 1.6,
  });

  const isHeroNPC = style === 'racer' || style === 'luxury_supercar';

  if (tpl.paintGeo) {
    const m = new THREE.Mesh(tpl.paintGeo, paintMat);
    m.castShadow = isHeroNPC;
    g.add(m);
  }
  if (tpl.trimGeo) {
    const m = new THREE.Mesh(tpl.trimGeo, trimMat);
    m.castShadow = isHeroNPC;
    g.add(m);
  }
  if (tpl.glassGeo) {
    g.add(new THREE.Mesh(tpl.glassGeo, glassMat));
  }
  if (tpl.headGeo) {
    g.add(new THREE.Mesh(tpl.headGeo, headMat));
  }
  if (tpl.tailGeo) {
    g.add(new THREE.Mesh(tpl.tailGeo, tailMat));
  }

  // Alpha-transparent contact shadow under car (never opaque white-background AO texture)
  if (contactShadowMap) {
    const sh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, tpl.targetLen * 1.06),
      new THREE.MeshBasicMaterial({
        map: contactShadowMap,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    sh.rotation.x = -Math.PI / 2;
    sh.position.y = 0.02;
    g.add(sh);
  }

  // Optional active wing for AI racers
  if (style === 'racer') {
    const wing = new THREE.Mesh(
      new THREE.BoxGeometry(1.85, 0.04, 0.25),
      trimMat,
    );
    wing.position.set(0, 1.12, tpl.targetLen * 0.45);
    g.add(wing);
  }

  return g;
}
