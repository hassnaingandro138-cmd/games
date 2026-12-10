import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { getVehicleById } from '../data/vehicles';
import {
  COMPILED_ROADS,
  LANDMARKS,
  RACE_EVENTS,
  getBiomeAt,
  getDriveHeight,
  getTerrainHeight,
} from '../data/worldData';
import {
  ActiveEventState,
  BiomeType,
  CameraMode,
  CarCustomization,
  DriveMode,
  GameSettings,
  HeadlightMode,
  PlayMode,
  RaceEvent,
  RaceResultSummary,
  SignalMode,
  TelemetryState,
  Vec2,
} from '../types/game';
import { AudioEngine } from './AudioEngine';
import { LoadedAssetPack, preloadAllAssets } from './AssetLoader';
import { createProceduralTextures, ProceduralTexturePack } from './ProceduralTextures';
import { TrafficAndAIManager } from './TrafficAndAI';
import { BuiltVehicle, buildVehicleMesh } from './VehicleBuilder';
import { ControlInputs, VehiclePhysics } from './VehiclePhysics';
import { WeatherAndTimeController } from './WeatherAndTime';
import { BuiltWorld, buildOpenWorld } from './WorldBuilder';

// Pre-allocated math helpers (Zero GC in render loop)
const _camDesiredPos = new THREE.Vector3();
const _camLookTarget = new THREE.Vector3();
const _menuLookSmooth = new THREE.Vector3();
const _worldPos = new THREE.Vector3();
const _menuDummyVel = new THREE.Vector3();

export type EngineMode = 'intro' | 'menu' | 'playing' | 'garage' | 'paused';

export interface EngineCallbacks {
  onTelemetry: (t: TelemetryState) => void;
  onBiomeDiscovered: (biome: BiomeType) => void;
  onLandmarkDiscovered: (landmarkId: string, name: string) => void;
  onEventFinished: (summary: RaceResultSummary) => void;
  onSpeedRecord: (speedKmh: number) => void;
  onDriftRecord: (points: number) => void;
  onPauseRequested: () => void;
  onCameraChanged: (mode: CameraMode) => void;
  onContextLost?: (lost: boolean) => void;
}

const PARTICLE_COUNT = 360;

const CinematicSpeedShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSpeedFactor: { value: 0.0 },
    uVignette: { value: 0.12 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeedFactor;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec2 dir = vUv - vec2(0.5);
      float dist = length(dir);
      vec3 col = texture2D(tDiffuse, vUv).rgb;

      if (uSpeedFactor > 0.02 && dist > 0.28) {
        float strength = uSpeedFactor * smoothstep(0.28, 0.78, dist) * 0.011;
        vec3 accum = col * 0.42;
        accum += texture2D(tDiffuse, vUv - dir * strength * 0.5).rgb * 0.22;
        accum += texture2D(tDiffuse, vUv - dir * strength * 1.0).rgb * 0.2;
        accum += texture2D(tDiffuse, vUv - dir * strength * 1.5).rgb * 0.16;
        col = accum;
      }

      // Subtle optical lens vignette for Forza-style framing
      float vig = smoothstep(0.98, 0.36, dist);
      col *= mix(1.0 - uVignette, 1.0, vig);

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export class GameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer | null = null;
  private speedPass: ShaderPass | null = null;
  private useComposer = false;
  private studioEnvTex: THREE.Texture | null = null;
  private outdoorEnvTex: THREE.Texture | null = null;
  private envRebakeAccum = 0;
  private isSoftwareGl: boolean;
  private textures: ProceduralTexturePack;
  private assets: LoadedAssetPack | null = null;
  private world: BuiltWorld | null = null;
  private weatherCtrl: WeatherAndTimeController | null = null;
  private trafficAI: TrafficAndAIManager | null = null;
  public audio: AudioEngine;
  public ready = false;

  private playerMesh: BuiltVehicle | null = null;
  private physics: VehiclePhysics;
  private settings: GameSettings;
  private callbacks: EngineCallbacks;

  private mode: EngineMode = 'intro';
  private cameraMode: CameraMode = 'chase';
  private playMode: PlayMode = 'freeroam';

  // Garage studio & OrbitControls
  private garageGroup: THREE.Group;
  private garageControls: OrbitControls;
  private garageCarPos = new THREE.Vector3(0, 1000, 0); // Isolated studio above world fog or clean pavilion

  // Active checkpoint & GPS waypoint markers
  private checkpointRing: THREE.Mesh;
  private gpsBeam: THREE.Mesh;
  private windshieldRainMesh: THREE.Mesh | null = null;
  private windshieldRainMat: THREE.ShaderMaterial | null = null;
  private activeWaypoint: Vec2 | null = null;
  private waypointLabel: string | null = null;

  // Pooled particle system (smoke, dust, sparks)
  private particlePoints: THREE.Points;
  private pPositions = new Float32Array(PARTICLE_COUNT * 3);
  private pColors = new Float32Array(PARTICLE_COUNT * 3);
  private pVelocities = new Float32Array(PARTICLE_COUNT * 3);
  private pLife = new Float32Array(PARTICLE_COUNT);
  private pCursor = 0;

  // Input state
  private keys = new Set<string>();
  private touchInputs: ControlInputs = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    nitro: false,
  };

  // Race / Event tracking
  private activeEventState: ActiveEventState | null = null;
  private seenBiomes = new Set<BiomeType>();
  private seenLandmarks = new Set<string>();

  // Loop & timing
  private frameId = 0;
  private lastTime = performance.now();
  private elapsed = 0;
  private introProgress = 0.08;
  private menuElapsed = 0;
  private menuCamNeedsSnap = true;
  private menuParallaxX = 0;
  private menuParallaxY = 0;
  private menuTargetParallaxX = 0;
  private menuTargetParallaxY = 0;
  private cameraShake = 0;
  private hudEmitAccum = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private lowFpsStreak = 0;
  private inputMode: 'keyboard' | 'touch' =
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || navigator.maxTouchPoints > 0)
      ? 'touch'
      : 'keyboard';
  private disposed = false;
  private pausedRender = false;

  // Current vehicle data & interactive car features
  private currentVehicleId = 'nebula-760s';
  private currentCustom: CarCustomization;
  private driveMode: DriveMode = 'sport';
  private headlightMode: HeadlightMode = 'auto';
  private headlightsActive = false;
  private signalMode: SignalMode = 'off';
  private hornActive = false;
  private lookBackActive = false;
  private garageDoorsOpen = false;
  private garageWingUp = false;
  private garageLightsOn = true;
  private garageRevActive = false;
  private garageRevRpm = 950;
  private doorAnim = 0;
  private wingAnim = 0;
  private exhaustPopFlash = 0;
  private lastSignalBlink = false;

  constructor(
    container: HTMLElement,
    initialVehicleId: string,
    initialCustom: CarCustomization,
    initialSettings: GameSettings,
    discoveredBiomes: BiomeType[],
    discoveredLandmarks: string[],
    callbacks: EngineCallbacks,
  ) {
    this.container = container;
    this.currentVehicleId = initialVehicleId;
    this.currentCustom = initialCustom;
    this.settings = initialSettings;
    this.callbacks = callbacks;
    discoveredBiomes.forEach((b) => this.seenBiomes.add(b));
    discoveredLandmarks.forEach((l) => this.seenLandmarks.add(l));

    // Software WebGL detection via renderer string
    this.isSoftwareGl = (() => {
      try {
        const gl = document.createElement('canvas').getContext('webgl2');
        if (!gl) return true;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param));
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: initialSettings.graphics !== 'LOW' && !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.applyGraphicsPreset(initialSettings.graphics);

    container.appendChild(this.renderer.domElement);

    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();
    this.scene.environmentIntensity = 0.85;
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.3, 2200);
    this.scene.add(this.camera);

    // Lightweight windshield rain streaks & droplets for cockpit / hood cameras
    this.windshieldRainMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: false,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uRain: { value: 0 },
        uSpeed: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uRain;
        uniform float uSpeed;
        varying vec2 vUv;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float rainLayer(vec2 uv, float scale, float speedMul, float seedOffset) {
          vec2 st = uv * vec2(scale, scale * 0.42);
          float colId = floor(st.x);
          float jitter = hash21(vec2(colId + seedOffset, 17.3));
          float fall = uTime * (0.45 + jitter * 0.4) * speedMul;
          st.y += fall + jitter * 12.0;

          vec2 cell = floor(st);
          vec2 f = fract(st) - 0.5;
          float n = hash21(cell + seedOffset);
          float dropMask = step(0.54, n);

          float xOff = (hash21(cell + 9.1) - 0.5) * 0.42;
          float yOff = sin(st.y * 0.65 + n * 6.28) * 0.08;
          vec2 dVec = vec2(f.x - xOff, (f.y - yOff) * 1.6);
          float bead = smoothstep(0.14, 0.03, length(dVec));

          float trailX = smoothstep(0.055, 0.01, abs(f.x - xOff));
          float trailY = smoothstep(0.0, 0.42, f.y - yOff) * (1.0 - smoothstep(0.42, 0.5, f.y - yOff));
          float streak = trailX * trailY * (0.25 + 0.55 * uSpeed);

          return (bead * 0.9 + streak * 0.55) * dropMask;
        }

        void main() {
          float edgeMask = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x) *
                           smoothstep(0.0, 0.18, vUv.y) * smoothstep(1.0, 0.82, vUv.y);
          float r1 = rainLayer(vUv, 22.0, 0.75 + uSpeed * 1.4, 1.0);
          float r2 = rainLayer(vUv + vec2(0.19, 0.37), 34.0, 0.95 + uSpeed * 1.7, 19.0);
          float mask = clamp((r1 + r2 * 0.75) * edgeMask * uRain, 0.0, 0.68);
          if (mask < 0.01) discard;
          vec3 tint = mix(vec3(0.68, 0.78, 0.92), vec3(0.92, 0.96, 1.0), mask);
          gl_FragColor = vec4(tint, mask * 0.48);
        }
      `,
    });
    this.windshieldRainMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1.75, 1.02),
      this.windshieldRainMat,
    );
    this.windshieldRainMesh.position.set(0, 0, -0.58);
    this.windshieldRainMesh.renderOrder = 20;
    this.windshieldRainMesh.frustumCulled = false;
    this.windshieldRainMesh.visible = false;
    this.camera.add(this.windshieldRainMesh);

    this.textures = createProceduralTextures(
      this.renderer.capabilities.getMaxAnisotropy(),
    );

    // Crisp HDR Post-Processing Composer (high-speed outer vignette/streaks + ACES OutputPass, zero milky bloom blur)
    if (!this.isSoftwareGl) {
      const rt = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType,
        samples: 0,
      });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.speedPass = new ShaderPass(CinematicSpeedShader);
      this.composer.addPass(this.speedPass);
      this.composer.addPass(new OutputPass());
      this.applyGraphicsPreset(initialSettings.graphics);
    }

    this.audio = new AudioEngine();
    this.audio.applySettings(initialSettings);

    const spec = getVehicleById(initialVehicleId);
    this.physics = new VehiclePhysics(spec, initialCustom);
    this.physics.setDriveMode(this.driveMode);
    this.physics.onGearShift = () => {
      this.audio.triggerGearShift();
      if (this.physics.rpm > this.physics.maxRpm * 0.72) {
        this.audio.triggerExhaustPop();
        this.exhaustPopFlash = 0.16;
      }
    };
    this.physics.onBackfire = () => {
      this.audio.triggerExhaustPop();
      this.exhaustPopFlash = 0.18;
    };
    this.physics.onCollision = (intensity) => {
      this.cameraShake = Math.max(this.cameraShake, intensity * 0.65);
      this.audio.triggerCollision(intensity);
      this.spawnSparks(this.physics.position);
    };

    // Build Garage Showroom Pavilion high at Y=1000 (isolated clean studio lighting)
    this.garageGroup = new THREE.Group();
    this.garageGroup.position.copy(this.garageCarPos);
    this.buildGarageStudio();
    this.scene.add(this.garageGroup);

    this.garageControls = new OrbitControls(this.camera, this.renderer.domElement);
    this.garageControls.enableDamping = !this.isSoftwareGl;
    this.garageControls.dampingFactor = 0.08;
    this.garageControls.minDistance = 4.2;
    this.garageControls.maxDistance = 11.5;
    this.garageControls.maxPolarAngle = Math.PI * 0.48;
    this.garageControls.minPolarAngle = 0.12;
    this.garageControls.enabled = false;

    // Active race checkpoint ring
    this.checkpointRing = new THREE.Mesh(
      new THREE.TorusGeometry(6.5, 0.45, 10, 32),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.checkpointRing.visible = false;
    this.scene.add(this.checkpointRing);

    // GPS waypoint beacon beam
    this.gpsBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.4, 2.2, 120, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x06b6d4,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    this.gpsBeam.visible = false;
    this.scene.add(this.gpsBeam);

    // Pooled particle system
    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPositions, 3));
    pGeo.setAttribute('color', new THREE.BufferAttribute(this.pColors, 3));
    this.particlePoints = new THREE.Points(
      pGeo,
      new THREE.PointsMaterial({
        size: 3.1,
        map: this.textures.particleSoftMap,
        vertexColors: true,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      }),
    );
    this.particlePoints.frustumCulled = false;
    this.scene.add(this.particlePoints);

    // Bind input & resize listeners
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
  }

  public async initializeScene(
    onProgress?: (progress01: number, stage: string) => void,
  ): Promise<void> {
    const assets = await preloadAllAssets(this.renderer, onProgress);
    if (this.disposed) return;

    this.assets = assets;
    this.world = buildOpenWorld(this.textures, this.assets, this.isSoftwareGl);
    this.scene.add(this.world.group);

    this.weatherCtrl = new WeatherAndTimeController(
      this.scene,
      this.isSoftwareGl,
      this.assets,
    );
    this.weatherCtrl.update(
      1.0,
      new THREE.Vector3(300, 2, 20),
      this.settings.timeOfDay,
      this.settings.weather,
      false,
    );

    this.studioEnvTex =
      this.weatherCtrl.getEnvironmentTexture(this.settings.timeOfDay, false, true, this.renderer) ||
      new THREE.PMREMGenerator(this.renderer).fromScene(new RoomEnvironment(), 0.04).texture;
    this.outdoorEnvTex =
      this.weatherCtrl.getEnvironmentTexture(this.settings.timeOfDay, false, false, this.renderer) ||
      this.studioEnvTex;
    this.scene.environment = this.outdoorEnvTex;

    this.trafficAI = new TrafficAndAIManager(this.scene, this.textures.contactShadowMap);
    this.rebuildPlayerVehicle(this.currentVehicleId, this.currentCustom);
    this.physics.resetAt(300, 20, -Math.PI * 0.5);
    this.applyGraphicsPreset(this.settings.graphics);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.ready = true;
    this.setMode('intro');
    this.lastTime = performance.now();
    if (!this.pausedRender) {
      this.scheduleNextFrame();
    }
  }

  public setRenderingPaused(paused: boolean): void {
    this.pausedRender = paused;
    if (paused) {
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
    } else if (this.ready && !this.disposed && !document.hidden) {
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
      this.lastTime = performance.now();
      this.scheduleNextFrame();
    }
  }

  private buildGarageStudio(): void {
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(16, 16, 0.4, 48),
      new THREE.MeshPhysicalMaterial({
        color: 0x10141d,
        roughness: 0.14,
        metalness: 0.72,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
      }),
    );
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    this.garageGroup.add(floor);

    const outerDeck = new THREE.Mesh(
      new THREE.RingGeometry(4.2, 15.8, 64),
      new THREE.MeshStandardMaterial({
        color: 0x161b26,
        roughness: 0.35,
        metalness: 0.45,
      }),
    );
    outerDeck.rotation.x = -Math.PI / 2;
    outerDeck.position.y = 0.01;
    this.garageGroup.add(outerDeck);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(3.6, 3.85, 64),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.025;
    this.garageGroup.add(ring);

    const cyanRing = new THREE.Mesh(
      new THREE.RingGeometry(4.1, 4.22, 64),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide }),
    );
    cyanRing.rotation.x = -Math.PI / 2;
    cyanRing.position.y = 0.025;
    this.garageGroup.add(cyanRing);

    // Showroom perimeter architectural pillars & illuminated LED ceiling ribs
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x1e2533, roughness: 0.4, metalness: 0.65 });
    const ledRibMat = new THREE.MeshBasicMaterial({ color: 0xe0f2fe });
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const pil = new THREE.Mesh(new THREE.BoxGeometry(0.65, 8.2, 0.9), pillarMat);
      pil.position.set(Math.cos(ang) * 14.2, 4.1, Math.sin(ang) * 14.2);
      pil.rotation.y = -ang;
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 7.6, 0.14), ledRibMat);
      strip.position.set(Math.cos(ang) * 13.7, 4.1, Math.sin(ang) * 13.7);
      strip.rotation.y = -ang;
      this.garageGroup.add(pil, strip);
    }

    // Overhead illuminated ceiling halo + light bays
    const ceilingRing = new THREE.Mesh(new THREE.TorusGeometry(6.8, 0.14, 8, 48), ledRibMat);
    ceilingRing.rotation.x = Math.PI / 2;
    ceilingRing.position.y = 5.4;
    this.garageGroup.add(ceilingRing);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(28, 24, 16),
      new THREE.MeshStandardMaterial({
        color: 0x0b0e14,
        side: THREE.BackSide,
        roughness: 0.8,
      }),
    );
    this.garageGroup.add(dome);

    const studioKey = new THREE.DirectionalLight(0xfffbeb, 2.2);
    studioKey.position.set(6, 10, 6);
    this.garageGroup.add(studioKey);

    const studioRim = new THREE.DirectionalLight(0x38bdf8, 1.4);
    studioRim.position.set(-7, 5, -7);
    this.garageGroup.add(studioRim);

    if (!this.isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      const softbox = new THREE.RectAreaLight(0xffffff, 5.5, 9, 3.2);
      softbox.position.set(0, 5.4, 0);
      softbox.lookAt(0, 0, 0);
      this.garageGroup.add(softbox);
    }
  }

  public rebuildPlayerVehicle(vehicleId: string, custom: CarCustomization): void {
    this.currentVehicleId = vehicleId;
    this.currentCustom = custom;
    const spec = getVehicleById(vehicleId);
    this.physics.setVehicle(spec, custom);
    this.audio.setEngineProfile(spec.engineProfile);

    if (this.playerMesh) {
      this.scene.remove(this.playerMesh.root);
      this.playerMesh.dispose();
    }

    this.playerMesh = buildVehicleMesh(
      spec,
      custom,
      this.textures.contactShadowMap,
      this.isSoftwareGl,
      true,
      this.textures.horizonPlateMap,
      this.textures.carFlakeNormalMap,
      this.assets,
      this.textures.anamorphicFlareMap,
    );
    this.scene.add(this.playerMesh.root);
    this.syncPlayerMeshTransform();
  }

  private rebakeOutdoorEnvironment(): void {
    if (!this.weatherCtrl) return;
    const activeTime = this.mode === 'intro' ? 'sunset' : this.settings.timeOfDay;
    const activeDyn = this.mode === 'intro' ? false : this.settings.dynamicCycle;
    const nextEnv = this.weatherCtrl.getEnvironmentTexture(
      activeTime,
      activeDyn,
      false,
      this.renderer,
    );
    if (nextEnv) {
      this.outdoorEnvTex = nextEnv;
      if (this.mode !== 'garage') {
        this.scene.environment = this.outdoorEnvTex;
      }
    }
  }

  public setMode(mode: EngineMode): void {
    const prevMode = this.mode;
    this.mode = mode;
    this.garageControls.enabled = mode === 'garage';
    this.scene.environment = mode === 'garage' ? this.studioEnvTex : this.outdoorEnvTex;
    this.scene.environmentIntensity = mode === 'garage' ? 1.05 : 0.78;
    if (this.windshieldRainMesh && mode !== 'playing') {
      this.windshieldRainMesh.visible = false;
    }

    if (mode !== 'playing') {
      this.hornActive = false;
      this.lookBackActive = false;
      this.audio.setHorn(false);
    }
    if (mode !== 'garage') {
      this.garageRevActive = false;
      this.garageRevRpm = 950;
    }

    if (this.weatherCtrl) {
      this.weatherCtrl.setGarageMode(mode === 'garage');
      if (mode === 'garage') {
        this.weatherCtrl.fog.density = 0;
        this.scene.background = new THREE.Color(0x0b0e14);
        this.scene.backgroundIntensity = 1.0;
        this.scene.backgroundBlurriness = 0.0;
      } else if (prevMode === 'intro' || prevMode === 'garage') {
        this.weatherCtrl.update(
          2.0,
          this.physics.position,
          this.settings.timeOfDay,
          this.settings.weather,
          this.settings.dynamicCycle,
        );
        this.rebakeOutdoorEnvironment();
      }
    }

    if (mode === 'garage' && this.playerMesh) {
      this.playerMesh.root.position.set(
        this.garageCarPos.x,
        this.garageCarPos.y,
        this.garageCarPos.z,
      );
      this.playerMesh.root.rotation.set(0, 0.55, 0);
      this.garageControls.target.set(
        this.garageCarPos.x,
        this.garageCarPos.y + 0.65,
        this.garageCarPos.z,
      );
      this.camera.position.set(
        this.garageCarPos.x + 4.8,
        this.garageCarPos.y + 2.1,
        this.garageCarPos.z + 5.2,
      );
      this.garageControls.update();
      this.syncPlayerMeshTransform(0.016);
    } else if (mode === 'menu') {
      this.garageDoorsOpen = false;
      this.physics.resetAt(300, 20, -Math.PI * 0.5);
      this.physics.steerAngle = 0.12;
      if (prevMode !== 'menu') {
        this.menuElapsed = 0;
        this.menuCamNeedsSnap = true;
      }
      this.syncPlayerMeshTransform(0.016);
    } else if (mode === 'playing') {
      this.garageDoorsOpen = false;
      this.physics.steerAngle = 0;
      this.syncPlayerMeshTransform(0.016);
    }
  }

  public updateSettings(newSettings: GameSettings): void {
    const skyChanged =
      newSettings.timeOfDay !== this.settings.timeOfDay ||
      newSettings.weather !== this.settings.weather;
    this.settings = newSettings;
    this.audio.applySettings(newSettings);
    this.applyGraphicsPreset(newSettings.graphics);
    if (skyChanged && this.weatherCtrl) {
      this.weatherCtrl.update(
        0.5,
        this.physics.position,
        newSettings.timeOfDay,
        newSettings.weather,
        newSettings.dynamicCycle,
      );
      this.rebakeOutdoorEnvironment();
    }
  }

  private applyGraphicsPreset(preset: GameSettings['graphics']): void {
    if (this.isSoftwareGl) {
      this.renderer.setPixelRatio(1);
      this.useComposer = false;
      this.weatherCtrl?.setShadowQuality('LOW', true);
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const ratio =
      preset === 'LOW'
        ? 1.0
        : preset === 'MEDIUM'
          ? Math.min(dpr, 1.0)
          : preset === 'HIGH'
            ? Math.min(dpr, 1.15)
            : Math.min(dpr, 1.35);
    this.renderer.setPixelRatio(ratio);
    this.useComposer =
      this.composer !== null && (preset === 'HIGH' || preset === 'ULTRA');
    if (this.composer) {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.composer.setPixelRatio(ratio);
      this.composer.setSize(w, h);
    }
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && preset === 'ULTRA';
    this.weatherCtrl?.setShadowQuality(preset, false);
  }

  public startFreeRoam(spawnX?: number, spawnZ?: number, yaw?: number): void {
    if (!this.ready) return;
    this.activeEventState = null;
    this.playMode = 'freeroam';
    this.trafficAI?.clearRaceOpponents();
    this.checkpointRing.visible = false;
    if (spawnX !== undefined && spawnZ !== undefined) {
      this.physics.resetAt(spawnX, spawnZ, yaw ?? -Math.PI * 0.5);
    } else if (this.mode === 'intro' || this.mode === 'menu') {
      // Spawn on Downtown Apex Central Blvd facing East down the wet neon skyscraper avenue
      this.physics.resetAt(300, 20, -Math.PI * 0.5);
    }
    this.setMode('playing');
  }

  public fastTravelTo(x: number, z: number, label?: string): void {
    if (!this.ready) return;
    this.activeEventState = null;
    this.playMode = 'freeroam';
    this.trafficAI?.clearRaceOpponents();
    this.checkpointRing.visible = false;
    this.physics.resetAt(x, z, Math.PI);
    if (label) {
      this.activeWaypoint = null;
      this.waypointLabel = null;
      this.gpsBeam.visible = false;
    }
    this.setMode('playing');
  }

  public setWaypoint(pos: Vec2 | null, label: string | null): void {
    this.activeWaypoint = pos;
    this.waypointLabel = label;
    if (pos) {
      const y = getTerrainHeight(pos.x, pos.z);
      this.gpsBeam.position.set(pos.x, y + 60, pos.z);
      this.gpsBeam.visible = true;
    } else {
      this.gpsBeam.visible = false;
    }
  }

  public startEvent(event: RaceEvent, careerLevelNumber?: number): void {
    if (!this.ready) return;
    this.activeWaypoint = null;
    this.waypointLabel = null;
    this.gpsBeam.visible = false;

    const modeMap: Record<RaceEvent['type'], PlayMode> = {
      'Street Race': 'race',
      'Highway Race': 'race',
      'Circuit Race': 'race',
      'Off-Road Race': 'race',
      'Time Trial': 'time_trial',
      'Drift Zone': 'drift_zone',
      'Speed Trap': 'speed_trap',
      Exploration: 'freeroam',
    };
    this.playMode = modeMap[event.type];

    this.physics.resetAt(event.startPos.x, event.startPos.z, event.startYaw);
    this.trafficAI?.spawnRaceOpponents(event, this.settings.aiDifficulty);

    this.activeEventState = {
      event,
      careerLevelNumber,
      mode: this.playMode,
      checkpointIndex: 0,
      lap: 1,
      elapsedSec: 0,
      position: event.opponents > 0 ? event.opponents + 1 : 1,
      totalRacers: event.opponents + 1,
      driftScore: 0,
      peakSpeedKmh: 0,
      countdownSec: event.opponents > 0 ? 2.0 : 0,
      finished: false,
    };
    this.checkpointRing.visible = true;
    this.setMode('playing');
  }

  public cycleCamera(): void {
    const order: CameraMode[] = [
      'chase',
      'close_chase',
      'hood',
      'cockpit',
      'cinematic',
    ];
    const next = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    this.cameraMode = next;
    this.callbacks.onCameraChanged(next);
  }

  public setCameraMode(mode: CameraMode): void {
    this.cameraMode = mode;
    this.callbacks.onCameraChanged(mode);
  }

  public cycleDriveMode(): DriveMode {
    const order: DriveMode[] = ['comfort', 'sport', 'track', 'drift'];
    const next = order[(order.indexOf(this.driveMode) + 1) % order.length];
    this.setDriveMode(next);
    return next;
  }

  public setDriveMode(mode: DriveMode): void {
    this.driveMode = mode;
    this.physics.setDriveMode(mode);
  }

  public cycleHeadlights(): HeadlightMode {
    const order: HeadlightMode[] = ['auto', 'on', 'off'];
    const next = order[(order.indexOf(this.headlightMode) + 1) % order.length];
    this.headlightMode = next;
    return next;
  }

  public toggleSignal(side: 'left' | 'right' | 'hazard'): SignalMode {
    this.signalMode = this.signalMode === side ? 'off' : side;
    return this.signalMode;
  }

  public setHorn(active: boolean): void {
    this.hornActive = active;
    this.audio.unlock();
    this.audio.setHorn(active);
  }

  public setLookBack(active: boolean): void {
    this.lookBackActive = active;
  }

  public recoverCarToRoad(): void {
    const px = this.physics.position.x;
    const pz = this.physics.position.z;
    let bestDist = Infinity;
    let bestX = px;
    let bestZ = pz;
    let bestTx = 0;
    let bestTz = -1;

    for (let r = 0; r < COMPILED_ROADS.length; r++) {
      if (COMPILED_ROADS[r].id === 'city-flyover') continue;
      const samples = COMPILED_ROADS[r].samples;
      for (let i = 0; i < samples.length; i++) {
        const s = samples[i];
        const d = Math.hypot(px - s.x, pz - s.z);
        if (d < bestDist) {
          bestDist = d;
          bestX = s.x;
          bestZ = s.z;
          bestTx = s.tx;
          bestTz = s.tz;
        }
      }
    }

    const roadYaw = Math.atan2(-bestTx, -bestTz);
    this.physics.resetAt(bestX, bestZ, roadYaw);
    this.syncPlayerMeshTransform(0.016);
  }

  public setGarageDoors(open: boolean): void {
    this.garageDoorsOpen = open;
  }

  public setGarageWingUp(up: boolean): void {
    this.garageWingUp = up;
  }

  public setGarageLights(on: boolean): void {
    this.garageLightsOn = on;
  }

  public setGarageRev(active: boolean): void {
    this.audio.unlock();
    if (!active && this.garageRevRpm > 5200) {
      this.audio.triggerExhaustPop();
      this.exhaustPopFlash = 0.16;
    }
    this.garageRevActive = active;
  }

  public setTouchInput(partial: Partial<ControlInputs>): void {
    Object.assign(this.touchInputs, partial);
  }

  private getCombinedInputs(): ControlInputs {
    if (this.activeEventState && this.activeEventState.countdownSec > 0) {
      return { throttle: 0, brake: 0, steer: 0, handbrake: true, nitro: false };
    }

    let throttle = this.touchInputs.throttle;
    let brake = this.touchInputs.brake;
    let steer = this.touchInputs.steer;
    let handbrake = this.touchInputs.handbrake;
    let nitro = this.touchInputs.nitro;

    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) throttle = 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) brake = 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer -= 1;
    if (this.keys.has('Space')) handbrake = true;
    if (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')) nitro = true;

    // Gamepad API support
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[0];
    if (pad) {
      if (pad.buttons[7]?.value > 0.1) throttle = Math.max(throttle, pad.buttons[7].value);
      if (pad.buttons[6]?.value > 0.1) brake = Math.max(brake, pad.buttons[6].value);
      if (Math.abs(pad.axes[0]) > 0.15) steer -= pad.axes[0];
      if (pad.buttons[0]?.pressed) handbrake = true;
      if (pad.buttons[1]?.pressed || pad.buttons[2]?.pressed) nitro = true;
    }

    steer = THREE.MathUtils.clamp(steer * this.settings.steeringSensitivity, -1, 1);
    return { throttle, brake, steer, handbrake, nitro };
  }

  private spawnParticle(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    r: number,
    g: number,
    b: number,
    life: number,
  ): void {
    const i = this.pCursor;
    this.pCursor = (this.pCursor + 1) % PARTICLE_COUNT;
    this.pPositions[i * 3] = x;
    this.pPositions[i * 3 + 1] = y;
    this.pPositions[i * 3 + 2] = z;
    this.pVelocities[i * 3] = vx;
    this.pVelocities[i * 3 + 1] = vy;
    this.pVelocities[i * 3 + 2] = vz;
    this.pColors[i * 3] = r;
    this.pColors[i * 3 + 1] = g;
    this.pColors[i * 3 + 2] = b;
    this.pLife[i] = life;
  }

  private spawnSparks(pos: THREE.Vector3): void {
    for (let k = 0; k < 14; k++) {
      this.spawnParticle(
        pos.x + (Math.random() - 0.5) * 1.4,
        pos.y + 0.6,
        pos.z + (Math.random() - 0.5) * 1.4,
        (Math.random() - 0.5) * 14,
        3 + Math.random() * 6,
        (Math.random() - 0.5) * 14,
        1.0,
        0.72,
        0.2,
        0.45,
      );
    }
  }

  private updateParticles(dt: number): void {
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      if (this.pLife[i] > 0) {
        this.pLife[i] -= dt;
        this.pPositions[i * 3] += this.pVelocities[i * 3] * dt;
        this.pPositions[i * 3 + 1] += this.pVelocities[i * 3 + 1] * dt;
        this.pPositions[i * 3 + 2] += this.pVelocities[i * 3 + 2] * dt;
        this.pVelocities[i * 3] *= Math.exp(-1.5 * dt);
        this.pVelocities[i * 3 + 2] *= Math.exp(-1.5 * dt);
        this.pVelocities[i * 3 + 1] = Math.max(0.15, this.pVelocities[i * 3 + 1] - dt * 0.28);
      } else {
        this.pPositions[i * 3 + 1] = -9999;
      }
    }
    this.particlePoints.geometry.attributes.position.needsUpdate = true;
    this.particlePoints.geometry.attributes.color.needsUpdate = true;
  }

  private syncPlayerMeshTransform(dt = 0.016): void {
    if (!this.playerMesh) return;

    const inGarage = this.mode === 'garage';
    if (!inGarage) {
      this.playerMesh.root.position.copy(this.physics.position);
      this.playerMesh.root.rotation.set(0, this.physics.yaw, 0);
      this.playerMesh.chassisGroup.rotation.x = this.physics.pitchAngle;
      this.playerMesh.chassisGroup.rotation.z = this.physics.rollAngle;

      for (const w of this.playerMesh.wheels) {
        if (w.isFront) {
          w.pivot.rotation.y = this.physics.steerAngle;
        }
        const sideSign = w.pivot.position.x < 0 ? -1 : 1;
        const rollComp = this.physics.rollAngle * sideSign * 0.45;
        const pitchComp = this.physics.pitchAngle * (w.isFront ? 0.5 : -0.5);
        w.pivot.position.y = THREE.MathUtils.clamp(
          w.baseY + rollComp + pitchComp,
          w.baseY - 0.06,
          w.baseY + 0.06,
        );
        w.spinGroup.rotation.x = -this.physics.wheelSpin;
      }

      this.playerMesh.steeringWheel.rotation.z = this.physics.steerAngle * 2.2;
    } else {
      this.playerMesh.chassisGroup.rotation.set(0, 0, 0);
    }

    // Smooth butterfly doors open/close animation
    const targetDoors = inGarage && this.garageDoorsOpen ? 1 : 0;
    this.doorAnim = THREE.MathUtils.lerp(
      this.doorAnim,
      targetDoors,
      1 - Math.exp(-8 * dt),
    );
    this.playerMesh.doorLeftPivot.rotation.z = -this.doorAnim * 0.68;
    this.playerMesh.doorLeftPivot.rotation.y = this.doorAnim * 0.28;
    this.playerMesh.doorRightPivot.rotation.z = this.doorAnim * 0.68;
    this.playerMesh.doorRightPivot.rotation.y = -this.doorAnim * 0.28;

    const braking =
      !inGarage &&
      (this.keys.has('KeyS') ||
        this.keys.has('ArrowDown') ||
        this.touchInputs.brake > 0.1 ||
        this.keys.has('Space'));

    // Active Aero Rear Wing deployment (speeds > 140 km/h, braking airbrake, or Garage inspect)
    const targetWing =
      (inGarage && this.garageWingUp) ||
      (!inGarage && (this.physics.speedKmh > 140 || braking))
        ? 1
        : 0;
    this.wingAnim = THREE.MathUtils.lerp(
      this.wingAnim,
      targetWing,
      1 - Math.exp(-9 * dt),
    );
    if (this.playerMesh.activeWingPivot) {
      this.playerMesh.activeWingPivot.position.y = this.wingAnim * 0.09;
      this.playerMesh.activeWingPivot.rotation.x =
        braking && !inGarage ? -0.22 : this.wingAnim * 0.08;
    }

    // Brake & Reverse Lamps
    for (const bm of this.playerMesh.brakeMaterials) {
      bm.emissiveIntensity = braking ? 2.8 : inGarage && this.garageLightsOn ? 1.4 : 0.95;
    }
    if (this.playerMesh.brakeGlowMat) {
      this.playerMesh.brakeGlowMat.opacity = braking ? 0.62 : 0.3;
    }
    for (const rm of this.playerMesh.reverseMaterials) {
      rm.emissiveIntensity = !inGarage && this.physics.gear === -1 ? 3.2 : 0.05;
    }

    // Turn Signals & Hazard Blinkers + Relay Tick Sound
    const blinkOn = this.signalMode !== 'off' && Math.floor(this.elapsed * 2.4) % 2 === 0;
    if (!inGarage && this.mode === 'playing' && this.signalMode !== 'off' && blinkOn !== this.lastSignalBlink) {
      this.lastSignalBlink = blinkOn;
      this.audio.triggerSignalTick(blinkOn);
    } else if (this.signalMode === 'off') {
      this.lastSignalBlink = false;
    }
    const leftLit = blinkOn && (this.signalMode === 'left' || this.signalMode === 'hazard');
    const rightLit = blinkOn && (this.signalMode === 'right' || this.signalMode === 'hazard');
    for (const lm of this.playerMesh.leftSignalMaterials) {
      lm.emissiveIntensity = leftLit ? 3.4 : 0.06;
    }
    for (const rm of this.playerMesh.rightSignalMaterials) {
      rm.emissiveIntensity = rightLit ? 3.4 : 0.06;
    }

    // Headlights (Manual On / Auto Night & Rain / Off / Garage Inspection / Menu Showcase)
    const inMenuShowcase = this.mode === 'menu';
    const night = this.weatherCtrl?.currentNightFactor ?? 0;
    const autoOn = night > 0.35 || (this.weatherCtrl?.currentRainFactor ?? 0) > 0.5;
    this.headlightsActive = inGarage
      ? this.garageLightsOn
      : inMenuShowcase
        ? true
        : this.headlightMode === 'on'
          ? true
          : this.headlightMode === 'off'
            ? false
            : autoOn;

    const hlStrength = this.headlightsActive ? (inGarage ? 2.4 : inMenuShowcase ? 4.2 : 3.8) : 0.0;
    for (const spot of this.playerMesh.headlightSpots) {
      spot.intensity = hlStrength;
    }
    for (const hm of this.playerMesh.headlightMeshes) {
      hm.emissiveIntensity = this.headlightsActive ? 4.4 : 0.45;
    }
    for (const fm of this.playerMesh.headlightFlareMats) {
      fm.opacity = this.headlightsActive ? (inGarage ? 0.65 : 0.92) : 0.0;
    }

    // Nitro / Turbo Backfire & Redline Burnout Exhaust Flames
    if (this.exhaustPopFlash > 0) {
      this.exhaustPopFlash = Math.max(0, this.exhaustPopFlash - dt);
    }
    const redlineFlame =
      !inGarage &&
      this.physics.rpm > this.physics.maxRpm * 0.87 &&
      Math.random() < 0.45;
    const showFlame =
      (!inGarage &&
        (this.physics.nitroActive || this.exhaustPopFlash > 0 || redlineFlame)) ||
      (inGarage && (this.garageRevRpm > 6600 || this.exhaustPopFlash > 0));
    for (const flame of this.playerMesh.nitroFlames) {
      flame.visible = showFlame;
      if (showFlame) {
        flame.scale.set(1, 1, 0.8 + Math.random() * 0.7);
      }
    }
  }

  private updateCinematicIntro(dt: number): void {
    const road = COMPILED_ROADS[3]; // Serpent Pass Mountain Road!
    const samples = road.samples;
    this.introProgress = (this.introProgress + dt * 0.036) % 0.85;
    const fIdx = this.introProgress * (samples.length - 2);
    const i0 = Math.floor(fIdx);
    const alpha = fIdx - i0;
    const a = samples[i0];
    const b = samples[i0 + 1];

    const x = THREE.MathUtils.lerp(a.x, b.x, alpha);
    const z = THREE.MathUtils.lerp(a.z, b.z, alpha);
    const y = getTerrainHeight(x, z);
    const yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));

    this.physics.position.set(x, y, z);
    this.physics.yaw = yaw;
    this.physics.wheelSpin += dt * 42;
    this.physics.speedKmh = 165;
    this.physics.rpm = 6800;
    this.physics.pitchAngle = 0;
    this.physics.rollAngle = Math.sin(this.elapsed * 0.9) * 0.025;
    this.syncPlayerMeshTransform();

    // Tire smoke / sunset mountain dust behind car
    if (Math.random() < 0.65) {
      this.spawnParticle(
        x + (Math.random() - 0.5) * 1.4,
        y + 0.25,
        z + (Math.random() - 0.5) * 1.4,
        (Math.random() - 0.5) * 1.2,
        0.8 + Math.random() * 0.8,
        (Math.random() - 0.5) * 1.2,
        0.92,
        0.78,
        0.65,
        0.9,
      );
    }

    // Sweeping aerial cinematic shots
    const shotCycle = (this.elapsed * 0.14) % 3;
    if (shotCycle < 1) {
      // Sweeping side-rear aerial drone
      const angle = yaw + Math.PI + 0.45 + Math.sin(this.elapsed * 0.35) * 0.3;
      _camDesiredPos.set(
        x - Math.sin(angle) * 10.5,
        y + 4.2 + Math.sin(this.elapsed * 0.5) * 1.2,
        z - Math.cos(angle) * 10.5,
      );
    } else if (shotCycle < 2) {
      // Low dramatic front-quarter hero shot
      const angle = yaw - 0.38;
      _camDesiredPos.set(
        x - Math.sin(angle) * 7.2,
        y + 1.8,
        z - Math.cos(angle) * 7.2,
      );
    } else {
      // High helicopter mountain vista shot
      _camDesiredPos.set(x + 18, y + 14, z + 18);
    }

    this.camera.position.lerp(_camDesiredPos, 1 - Math.exp(-3.5 * dt));
    _camLookTarget.set(x, y + 1.0, z);
    this.camera.lookAt(_camLookTarget);
  }

  private clampCameraClearOfObstacles(
    focusX: number,
    focusY: number,
    focusZ: number,
    camPos: THREE.Vector3,
  ): void {
    const terrainFloor = Math.max(
      getTerrainHeight(camPos.x, camPos.z),
      getDriveHeight(camPos.x, camPos.z, focusY),
    ) + 0.9;
    if (camPos.y < terrainFloor) camPos.y = terrainFloor;

    const obstacles = this.world?.obstacles;
    if (!obstacles || obstacles.length === 0) return;

    const rayDx = camPos.x - focusX;
    const rayDz = camPos.z - focusZ;
    const rayLenSq = rayDx * rayDx + rayDz * rayDz;
    if (rayLenSq < 0.01) return;

    const margin = 1.05;
    let bestT = 1.0;

    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      // Quick bounding box filter along segment
      const maxExt = ob.radius + margin + 8;
      if (
        Math.abs(focusX - ob.x) > maxExt &&
        Math.abs(camPos.x - ob.x) > maxExt
      ) {
        continue;
      }
      if (
        Math.abs(focusZ - ob.z) > maxExt &&
        Math.abs(camPos.z - ob.z) > maxExt
      ) {
        continue;
      }

      if (ob.halfW !== undefined && ob.halfD !== undefined) {
        const yawOb = ob.yaw ?? 0;
        const cosOb = yawOb !== 0 ? Math.cos(yawOb) : 1;
        const sinOb = yawOb !== 0 ? Math.sin(yawOb) : 0;
        const ax = (focusX - ob.x) * cosOb - (focusZ - ob.z) * sinOb;
        const az = (focusX - ob.x) * sinOb + (focusZ - ob.z) * cosOb;
        const rdx = rayDx * cosOb - rayDz * sinOb;
        const rdz = rayDx * sinOb + rayDz * cosOb;
        const hw = ob.halfW + margin;
        const hd = ob.halfD + margin;

        let tMin = 0.0;
        let tMax = bestT;

        if (Math.abs(rdx) < 1e-6) {
          if (ax < -hw || ax > hw) continue;
        } else {
          let t1 = (-hw - ax) / rdx;
          let t2 = (hw - ax) / rdx;
          if (t1 > t2) {
            const tmp = t1;
            t1 = t2;
            t2 = tmp;
          }
          tMin = Math.max(tMin, t1);
          tMax = Math.min(tMax, t2);
          if (tMin > tMax) continue;
        }

        if (Math.abs(rdz) < 1e-6) {
          if (az < -hd || az > hd) continue;
        } else {
          let t1 = (-hd - az) / rdz;
          let t2 = (hd - az) / rdz;
          if (t1 > t2) {
            const tmp = t1;
            t1 = t2;
            t2 = tmp;
          }
          tMin = Math.max(tMin, t1);
          tMax = Math.min(tMax, t2);
          if (tMin > tMax) continue;
        }

        if (tMin < bestT && tMax > 0.05) {
          bestT = Math.min(bestT, Math.max(0.2, tMin));
        }
      } else {
        const r = ob.radius + margin;
        const fx = focusX - ob.x;
        const fz = focusZ - ob.z;
        const b = 2 * (fx * rayDx + fz * rayDz);
        const c = fx * fx + fz * fz - r * r;
        const disc = b * b - 4 * rayLenSq * c;
        if (disc >= 0) {
          const tHit = (-b - Math.sqrt(disc)) / (2 * rayLenSq);
          if (tHit >= 0 && tHit < bestT) {
            bestT = Math.min(bestT, Math.max(0.2, tHit));
          }
        }
      }
    }

    if (bestT < 0.999) {
      const pull = Math.max(0.22, bestT * 0.94);
      camPos.x = focusX + rayDx * pull;
      camPos.z = focusZ + rayDz * pull;
      camPos.y += (1 - pull) * 0.65;
    }
  }

  private updateMenuCamera(dt: number): void {
    this.menuElapsed += dt;
    this.menuParallaxX = THREE.MathUtils.lerp(
      this.menuParallaxX,
      this.menuTargetParallaxX,
      1 - Math.exp(-3.5 * dt),
    );
    this.menuParallaxY = THREE.MathUtils.lerp(
      this.menuParallaxY,
      this.menuTargetParallaxY,
      1 - Math.exp(-3.5 * dt),
    );

    const px = this.physics.position.x;
    const py = this.physics.position.y;
    const pz = this.physics.position.z;

    // Gentle showroom wheel pose
    this.physics.steerAngle = Math.sin(this.menuElapsed * 0.28) * 0.14;

    // Cinematic telephoto lens compression in menu
    const targetFov = 50;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(
        this.camera.fov,
        targetFov,
        1 - Math.exp(-4.5 * dt),
      );
      this.camera.updateProjectionMatrix();
    }

    // 4-shot AAA automotive menu choreography down Downtown Apex Central Blvd
    // Car faces East (+X) at (300, 20), framed slightly right so left glass menu never hides it
    const cycleDuration = 36;
    const tTotal = this.menuElapsed % cycleDuration;
    const shotIdx = Math.floor(tTotal / 9);
    const localT = (tTotal % 9) / 9;
    const smoothT = localT * localT * (3 - 2 * localT);

    if (shotIdx === 0) {
      // Shot 0: Low Front-Right 3/4 Hero Glide (skyscrapers & moving headlights behind)
      const camX = THREE.MathUtils.lerp(px + 5.6, px + 4.9, smoothT);
      const camY = THREE.MathUtils.lerp(py + 1.08, py + 1.42, smoothT);
      const camZ = THREE.MathUtils.lerp(pz + 3.1, pz - 1.9, smoothT);
      _camDesiredPos.set(camX + this.menuParallaxX * 0.35, camY + this.menuParallaxY * 0.18, camZ);
      _camLookTarget.set(px - 0.65, py + 0.68, pz - 0.55);
    } else if (shotIdx === 1) {
      // Shot 1: Rolling Alloy Wheel & Carbon Side Flank Reflection Dolly
      const camX = THREE.MathUtils.lerp(px + 2.4, px - 3.9, smoothT);
      const camY = THREE.MathUtils.lerp(py + 0.96, py + 1.45, smoothT);
      const camZ = THREE.MathUtils.lerp(pz + 4.6, pz + 5.4, smoothT);
      _camDesiredPos.set(camX + this.menuParallaxX * 0.3, camY + this.menuParallaxY * 0.16, camZ);
      _camLookTarget.set(px + 0.4, py + 0.62, pz - 0.8);
    } else if (shotIdx === 2) {
      // Shot 2: Elevated Boulevard Traffic & Neon Skyline Sweep
      const camX = THREE.MathUtils.lerp(px - 9.5, px + 14.0, smoothT);
      const camY = THREE.MathUtils.lerp(py + 4.2, py + 6.4, smoothT);
      const camZ = THREE.MathUtils.lerp(pz + 5.8, pz - 4.8, smoothT);
      _camDesiredPos.set(camX + this.menuParallaxX * 0.45, camY + this.menuParallaxY * 0.25, camZ);
      _camLookTarget.set(px + 6.0, py + 1.35, pz);
    } else {
      // Shot 3: Low Rear Diffuser & Crimson Taillight Showcase
      const camX = THREE.MathUtils.lerp(px - 5.2, px - 4.4, smoothT);
      const camY = THREE.MathUtils.lerp(py + 1.18, py + 1.52, smoothT);
      const camZ = THREE.MathUtils.lerp(pz - 2.3, pz + 2.7, smoothT);
      _camDesiredPos.set(camX + this.menuParallaxX * 0.35, camY + this.menuParallaxY * 0.18, camZ);
      _camLookTarget.set(px + 1.2, py + 0.72, pz - 0.35);
    }

    this.clampCameraClearOfObstacles(px, py + 0.7, pz, _camDesiredPos);

    if (this.menuCamNeedsSnap) {
      this.camera.position.copy(_camDesiredPos);
      _menuLookSmooth.copy(_camLookTarget);
      this.menuCamNeedsSnap = false;
    } else {
      this.camera.position.lerp(_camDesiredPos, 1 - Math.exp(-2.8 * dt));
      _menuLookSmooth.lerp(_camLookTarget, 1 - Math.exp(-3.6 * dt));
    }
    this.camera.lookAt(_menuLookSmooth);
  }

  private updateDrivingCamera(dt: number): void {
    const p = this.physics.position;
    const yaw = this.physics.yaw;
    const fwdX = -Math.sin(yaw);
    const fwdZ = -Math.cos(yaw);
    const speedRatio = Math.min(1, this.physics.speedKmh / 340);

    // Dynamic FOV widening with speed + nitro
    const targetFov =
      (this.cameraMode === 'hood' || this.cameraMode === 'cockpit' ? 68 : 60) +
      speedRatio * 15 +
      (this.physics.nitroActive ? 6 : 0);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, 1 - Math.exp(-6 * dt));
      this.camera.updateProjectionMatrix();
    }

    if (this.lookBackActive) {
      _camDesiredPos.set(
        p.x + fwdX * 5.5,
        p.y + 1.55,
        p.z + fwdZ * 5.5,
      );
      this.clampCameraClearOfObstacles(p.x, p.y + 0.9, p.z, _camDesiredPos);
      this.camera.position.lerp(_camDesiredPos, 1 - Math.exp(-14 * dt));
      this.clampCameraClearOfObstacles(p.x, p.y + 0.9, p.z, this.camera.position);
      _camLookTarget.set(
        p.x - fwdX * 16,
        p.y + 0.95,
        p.z - fwdZ * 16,
      );
      this.camera.lookAt(_camLookTarget);
      return;
    }

    if (this.cameraMode === 'hood' && this.playerMesh) {
      this.playerMesh.hoodCameraAnchor.getWorldPosition(_worldPos);
      this.camera.position.copy(_worldPos);
      _camLookTarget.set(
        _worldPos.x + fwdX * 30,
        _worldPos.y - 0.5,
        _worldPos.z + fwdZ * 30,
      );
      this.camera.lookAt(_camLookTarget);
      return;
    }

    if (this.cameraMode === 'cockpit' && this.playerMesh) {
      this.playerMesh.cockpitCameraAnchor.getWorldPosition(_worldPos);
      this.camera.position.copy(_worldPos);
      _camLookTarget.set(
        _worldPos.x + fwdX * 26,
        _worldPos.y - 0.25,
        _worldPos.z + fwdZ * 26,
      );
      this.camera.lookAt(_camLookTarget);
      return;
    }

    let dist = 5.15;
    let height = 1.5;
    let lookAhead = 12.0;

    if (this.cameraMode === 'close_chase') {
      dist = 4.35;
      height = 1.32;
      lookAhead = 10.5;
    } else if (this.cameraMode === 'cinematic') {
      const orbitAngle = yaw + Math.sin(this.elapsed * 0.45) * 0.72;
      dist = 7.6;
      height = 1.65;
      _camDesiredPos.set(
        p.x + Math.sin(orbitAngle) * dist,
        p.y + height,
        p.z + Math.cos(orbitAngle) * dist,
      );
      this.clampCameraClearOfObstacles(p.x, p.y + 0.9, p.z, _camDesiredPos);
      this.camera.position.lerp(_camDesiredPos, 1 - Math.exp(-5 * dt));
      this.clampCameraClearOfObstacles(p.x, p.y + 0.9, p.z, this.camera.position);
      _camLookTarget.set(p.x, p.y + 0.85, p.z);
      this.camera.lookAt(_camLookTarget);
      return;
    }

    // Smooth Velocity-Damped Low Hero Chase Camera with Drift Angle Sway
    const driftLeadX = (this.physics.velocity.x - fwdX * this.physics.forwardSpeedMs) * 0.055;
    const driftLeadZ = (this.physics.velocity.z - fwdZ * this.physics.forwardSpeedMs) * 0.055;
    _camDesiredPos.set(
      p.x - fwdX * (dist + speedRatio * 1.1) - driftLeadX,
      p.y + height,
      p.z - fwdZ * (dist + speedRatio * 1.1) - driftLeadZ,
    );
    this.clampCameraClearOfObstacles(p.x, p.y + 0.9, p.z, _camDesiredPos);

    this.camera.position.lerp(_camDesiredPos, 1 - Math.exp(-8.5 * dt));
    this.clampCameraClearOfObstacles(p.x, p.y + 0.9, p.z, this.camera.position);

    // Impact shake
    if (this.cameraShake > 0.01) {
      this.camera.position.x += (Math.random() - 0.5) * this.cameraShake;
      this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.7;
      this.cameraShake = Math.max(0, this.cameraShake - dt * 2.8);
    }

    _camLookTarget.set(
      p.x + fwdX * lookAhead + this.physics.steerAngle * -1.4,
      p.y + 0.95,
      p.z + fwdZ * lookAhead + this.physics.steerAngle * -1.4,
    );
    this.camera.lookAt(_camLookTarget);
  }

  private updateActiveEvent(dt: number): void {
    const ae = this.activeEventState;
    if (!ae || ae.finished) return;

    if (ae.countdownSec > 0) {
      ae.countdownSec = Math.max(0, ae.countdownSec - dt);
      const cp = ae.event.checkpoints[0];
      const cy = getTerrainHeight(cp.x, cp.z);
      this.checkpointRing.position.set(cp.x, cy + 3.8, cp.z);
      return;
    }

    ae.elapsedSec += dt;
    ae.peakSpeedKmh = Math.max(ae.peakSpeedKmh, this.physics.speedKmh);

    if (ae.mode === 'drift_zone' && this.physics.isDrifting) {
      ae.driftScore += dt * this.physics.speedKmh * (1 + this.physics.slipAmount * 2.2) * 1.8;
    }

    const cps = ae.event.checkpoints;
    const cp = cps[ae.checkpointIndex];
    const cy = getTerrainHeight(cp.x, cp.z);
    this.checkpointRing.position.set(cp.x, cy + 3.8, cp.z);
    this.checkpointRing.rotation.y += dt * 1.8;

    const dist = Math.hypot(
      this.physics.position.x - cp.x,
      this.physics.position.z - cp.z,
    );

    if (dist < 22) {
      ae.checkpointIndex++;
      if (ae.checkpointIndex >= cps.length) {
        ae.checkpointIndex = 0;
        ae.lap++;
        if (ae.lap > ae.event.laps) {
          this.finishActiveEvent();
          return;
        }
      }
    }

    // Compute live position against AI racers
    if (ae.event.opponents > 0 && this.trafficAI) {
      const playerProgress =
        (ae.lap - 1) * cps.length +
        ae.checkpointIndex +
        Math.max(0, 1 - dist / 250);
      let aheadCount = 0;
      for (const r of this.trafficAI.aiRacers) {
        if (r.finished) {
          aheadCount++;
        } else {
          const rCp = cps[r.checkpointIdx];
          const rDist = Math.hypot(r.x - rCp.x, r.z - rCp.z);
          const rProg =
            (r.lap - 1) * cps.length +
            r.checkpointIdx +
            Math.max(0, 1 - rDist / 250);
          if (rProg > playerProgress) aheadCount++;
        }
      }
      ae.position = aheadCount + 1;
    }
  }

  private finishActiveEvent(): void {
    const ae = this.activeEventState;
    if (!ae) return;
    ae.finished = true;
    this.checkpointRing.visible = false;

    const ev = ae.event;
    let won = false;
    if (ae.mode === 'race') {
      won = ae.position === 1;
    } else if (ae.mode === 'time_trial') {
      won = ae.elapsedSec <= (ev.targetValue ?? 90);
    } else if (ae.mode === 'drift_zone') {
      won = Math.round(ae.driftScore) >= (ev.targetValue ?? 10000);
    } else if (ae.mode === 'speed_trap') {
      won = Math.round(ae.peakSpeedKmh) >= (ev.targetValue ?? 250);
    }

    const posMult =
      ae.mode === 'race'
        ? ae.position === 1
          ? 1.0
          : ae.position === 2
            ? 0.65
            : ae.position === 3
              ? 0.45
              : 0.25
        : won
          ? 1.0
          : 0.35;

    let starsEarned: number | undefined;
    if (ae.careerLevelNumber) {
      if (ae.mode === 'race') {
        starsEarned = ae.position === 1 ? 3 : ae.position <= 3 ? 2 : 1;
      } else if (ae.mode === 'time_trial') {
        const tgt = ev.targetValue ?? 80;
        starsEarned = ae.elapsedSec <= tgt ? 3 : ae.elapsedSec <= tgt + 10 ? 2 : 1;
      } else if (ae.mode === 'drift_zone') {
        const tgt = ev.targetValue ?? 10000;
        starsEarned = ae.driftScore >= tgt ? 3 : ae.driftScore >= tgt * 0.72 ? 2 : 1;
      } else if (ae.mode === 'speed_trap') {
        const tgt = ev.targetValue ?? 250;
        starsEarned = ae.peakSpeedKmh >= tgt ? 3 : ae.peakSpeedKmh >= tgt - 20 ? 2 : 1;
      } else {
        starsEarned = won ? 3 : 1;
      }
    }

    const creditsEarned = Math.round(ev.rewardCredits * posMult);
    const xpEarned = Math.round(ev.rewardXp * posMult);

    const standings: RaceResultSummary['standings'] = [
      {
        name: 'You',
        vehicleName: getVehicleById(this.currentVehicleId).name,
        isPlayer: true,
        finishTimeSec: ae.elapsedSec,
        position: ae.position,
      },
      ...(this.trafficAI?.aiRacers ?? []).map((r, idx) => ({
        name: r.name,
        vehicleName: r.vehicleName,
        isPlayer: false,
        finishTimeSec: r.finished ? r.finishTimeSec : ae.elapsedSec + 2.5 + idx * 1.8,
        position: idx + 1,
      })),
    ]
      .sort((a, b) => a.finishTimeSec - b.finishTimeSec)
      .map((s, idx) => ({ ...s, position: idx + 1 }));

    this.trafficAI?.clearRaceOpponents();
    this.callbacks.onEventFinished({
      event: ev,
      careerLevelNumber: ae.careerLevelNumber,
      starsEarned,
      position: ae.position,
      totalRacers: ae.totalRacers,
      timeSec: ae.elapsedSec,
      score: Math.round(ae.driftScore),
      peakSpeedKmh: Math.round(ae.peakSpeedKmh),
      won,
      creditsEarned,
      xpEarned,
      isNewRecord: won,
      standings,
    });
  }

  private tick = (): void => {
    if (this.disposed || document.hidden || this.pausedRender) return;
    if (!this.ready || !this.world || !this.weatherCtrl || !this.trafficAI) return;

    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    this.elapsed += dt;

    // FPS tracking & automatic performance scaling on hardware devices
    this.fpsAccum += rawDt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.6) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
      if (!this.isSoftwareGl && this.mode === 'playing') {
        if (this.currentFps < 36) {
          this.lowFpsStreak++;
          if (this.lowFpsStreak >= 2) {
            this.lowFpsStreak = 0;
            this.renderer.setPixelRatio(1);
            this.useComposer = false;
            this.renderer.shadowMap.enabled = false;
            this.weatherCtrl.setShadowQuality('LOW', false);
          }
        } else {
          this.lowFpsStreak = 0;
        }
      }
    }

    if (this.mode === 'garage') {
      this.renderer.toneMappingExposure = 0.96;
      this.scene.environmentIntensity = 1.05;
      this.playerMesh?.setWetness?.(0);
      if (this.windshieldRainMesh) this.windshieldRainMesh.visible = false;
      this.garageControls.update();
      if (this.playerMesh) {
        this.playerMesh.root.rotation.y += dt * 0.22;
      }
      if (this.garageRevActive) {
        const bounce = Math.sin(this.elapsed * 26) * 280;
        this.garageRevRpm = THREE.MathUtils.lerp(
          this.garageRevRpm,
          this.physics.maxRpm * 0.94 + bounce,
          1 - Math.exp(-9 * dt),
        );
      } else {
        this.garageRevRpm = THREE.MathUtils.lerp(
          this.garageRevRpm,
          950,
          1 - Math.exp(-5 * dt),
        );
      }
      this.syncPlayerMeshTransform(dt);
      this.audio.update(dt, {
        rpm: this.garageRevRpm,
        maxRpm: this.physics.maxRpm,
        throttle: this.garageRevActive ? 0.95 : 0.08,
        speedKmh: 0,
        slipAmount: 0,
        surface: 'asphalt',
        nitroActive: false,
        weather: this.settings.weather,
        active: this.garageRevActive || this.garageRevRpm > 1250,
        musicMode: 'menu',
      });
      this.renderer.render(this.scene, this.camera);
      this.scheduleNextFrame();
      return;
    }

    // Weather & Time update
    this.weatherCtrl.update(
      dt,
      this.physics.position,
      this.mode === 'intro' ? 'sunset' : this.settings.timeOfDay,
      this.mode === 'intro' ? 'clear' : this.settings.weather,
      this.mode === 'intro' ? false : this.settings.dynamicCycle,
    );
    const nightAmt = this.weatherCtrl.currentNightFactor;
    const rainAmt = this.weatherCtrl.currentRainFactor;
    this.scene.environmentIntensity = THREE.MathUtils.lerp(0.84, 0.64, Math.max(nightAmt * 0.8, rainAmt * 0.6));
    this.renderer.toneMappingExposure = THREE.MathUtils.lerp(0.95, 0.9, Math.max(nightAmt, rainAmt * 0.8));
    this.playerMesh?.setWetness?.(rainAmt);

    if (this.windshieldRainMesh && this.windshieldRainMat) {
      const showWindshieldRain =
        this.mode === 'playing' &&
        (this.cameraMode === 'cockpit' || this.cameraMode === 'hood') &&
        rainAmt > 0.06;
      this.windshieldRainMesh.visible = showWindshieldRain;
      if (showWindshieldRain) {
        this.windshieldRainMat.uniforms['uTime'].value = this.elapsed;
        this.windshieldRainMat.uniforms['uRain'].value = rainAmt;
        this.windshieldRainMat.uniforms['uSpeed'].value = Math.min(1, this.physics.speedKmh / 180);
      }
    }

    this.world.update(
      this.elapsed,
      nightAmt,
      rainAmt,
      this.weatherCtrl.sunDirection,
      this.weatherCtrl.sunLight.color,
      this.weatherCtrl.fog.color,
      this.weatherCtrl.hemiLight.color,
      this.physics.position,
    );

    if (this.settings.dynamicCycle && this.mode !== 'intro') {
      this.envRebakeAccum += dt;
      if (this.envRebakeAccum >= 1.5) {
        this.envRebakeAccum = 0;
        this.rebakeOutdoorEnvironment();
      }
    }

    if (this.mode === 'intro') {
      this.updateCinematicIntro(dt);
      this.updateParticles(dt);
      this.audio.update(dt, {
        rpm: 6800,
        maxRpm: 9200,
        throttle: 0.78,
        speedKmh: 165,
        slipAmount: 0.1,
        surface: 'asphalt',
        nitroActive: false,
        weather: 'clear',
        active: true,
        musicMode: 'menu',
      });
    } else if (this.mode === 'menu') {
      _menuDummyVel.set(0, 0, 0);
      this.trafficAI.updateTraffic(
        dt,
        this.physics.position.x,
        this.physics.position.z,
        _menuDummyVel,
        false,
      );
      this.syncPlayerMeshTransform(dt);
      this.updateParticles(dt);
      this.updateMenuCamera(dt);
      this.audio.update(dt, {
        rpm: 950,
        maxRpm: 8500,
        throttle: 0,
        speedKmh: 0,
        slipAmount: 0,
        surface: 'asphalt',
        nitroActive: false,
        weather: this.settings.weather,
        active: false,
        musicMode: 'menu',
      });
    } else if (this.mode === 'playing') {
      const inputs = this.getCombinedInputs();
      this.physics.step(
        dt,
        inputs,
        this.weatherCtrl.currentGripFactor,
        this.world.obstacles,
      );
      this.syncPlayerMeshTransform(dt);

      // Volumetric rear-tire burnout/drift smoke & off-road dust spawning
      if (this.physics.isBurnout || this.physics.isDrifting) {
        if (this.physics.surface === 'asphalt') {
          const spec = getVehicleById(this.currentVehicleId);
          const fwdX = -Math.sin(this.physics.yaw);
          const fwdZ = -Math.cos(this.physics.yaw);
          const rightX = Math.cos(this.physics.yaw);
          const rightZ = -Math.sin(this.physics.yaw);
          const rearBack = spec.length * 0.34;
          const halfTrack = spec.width * 0.42;
          const puffCount = this.physics.isBurnout ? 2 : 1;
          for (let p = 0; p < puffCount; p++) {
            for (const side of [-1, 1]) {
              const wx =
                this.physics.position.x -
                fwdX * rearBack +
                rightX * halfTrack * side +
                (Math.random() - 0.5) * 0.32;
              const wz =
                this.physics.position.z -
                fwdZ * rearBack +
                rightZ * halfTrack * side +
                (Math.random() - 0.5) * 0.32;
              this.spawnParticle(
                wx,
                this.physics.position.y + 0.3,
                wz,
                -fwdX * (2.6 + Math.random() * 2.2) + (Math.random() - 0.5) * 1.9,
                1.2 + Math.random() * 1.1,
                -fwdZ * (2.6 + Math.random() * 2.2) + (Math.random() - 0.5) * 1.9,
                0.9,
                0.92,
                0.96,
                1.15 + Math.random() * 0.45,
              );
            }
          }
        }
      } else if (
        this.physics.speedKmh > 25 &&
        (this.physics.surface === 'dirt' || this.physics.surface === 'sand')
      ) {
        if (Math.random() < 0.75) {
          this.spawnParticle(
            this.physics.position.x + (Math.random() - 0.5) * 1.5,
            this.physics.position.y + 0.25,
            this.physics.position.z + (Math.random() - 0.5) * 1.5,
            (Math.random() - 0.5) * 2.2,
            1.4,
            (Math.random() - 0.5) * 2.2,
            0.78,
            0.63,
            0.44,
            0.75,
          );
        }
      }
      this.updateParticles(dt);

      const trafficDots = this.trafficAI.updateTraffic(
        dt,
        this.physics.position.x,
        this.physics.position.z,
        this.physics.velocity,
        this.activeEventState !== null && this.activeEventState.event.opponents > 0,
      );

      if (this.activeEventState) {
        this.trafficAI.updateRaceAI(
          dt,
          this.activeEventState.event,
          this.activeEventState.elapsedSec,
          this.activeEventState.countdownSec > 0,
          this.physics.position,
          this.physics.velocity,
        );
        this.updateActiveEvent(dt);
      }

      // Project dynamic cyan racing line chevrons toward active checkpoint or GPS target
      const lineTarget = this.activeEventState
        ? this.activeEventState.event.checkpoints[this.activeEventState.checkpointIndex]
        : this.activeWaypoint;
      if (lineTarget) {
        this.world.updateRacingLine(
          lineTarget.x,
          lineTarget.z,
          this.physics.position.x,
          this.physics.position.z,
          this.elapsed,
        );
      } else {
        this.world.updateRacingLine(
          this.physics.position.x,
          this.physics.position.z,
          this.physics.position.x,
          this.physics.position.z,
          this.elapsed,
        );
      }

      this.updateDrivingCamera(dt);

      this.audio.update(dt, {
        rpm: this.physics.rpm,
        maxRpm: this.physics.maxRpm,
        throttle: inputs.throttle,
        speedKmh: this.physics.speedKmh,
        slipAmount: this.physics.slipAmount,
        surface: this.physics.surface,
        nitroActive: this.physics.nitroActive,
        weather: this.settings.weather,
        active: true,
        musicMode: this.activeEventState ? 'race' : 'menu',
      });

      // Emit React HUD telemetry at ~12Hz so React never throttles Three.js
      this.hudEmitAccum += dt;
      if (this.hudEmitAccum >= 0.085) {
        this.hudEmitAccum = 0;
        this.emitTelemetry(trafficDots);
      }
    } else if (this.mode === 'paused') {
      this.audio.update(dt, {
        rpm: 900,
        maxRpm: 8000,
        throttle: 0,
        speedKmh: 0,
        slipAmount: 0,
        surface: 'asphalt',
        nitroActive: false,
        weather: this.settings.weather,
        active: false,
        musicMode: 'none',
      });
    }

    if (this.useComposer && this.composer) {
      if (this.speedPass) {
        const speedNorm =
          this.mode === 'playing'
            ? THREE.MathUtils.clamp((this.physics.speedKmh - 170) / 190, 0, 1) +
              (this.physics.nitroActive ? 0.25 : 0)
            : 0;
        this.speedPass.uniforms['uSpeedFactor'].value = Math.min(1.0, speedNorm);
      }
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.scheduleNextFrame();
  };

  private emitTelemetry(trafficDots: Array<{ x: number; z: number }>): void {
    const px = this.physics.position.x;
    const pz = this.physics.position.z;
    const biome = getBiomeAt(px, pz);

    if (!this.seenBiomes.has(biome)) {
      this.seenBiomes.add(biome);
      this.callbacks.onBiomeDiscovered(biome);
    }

    for (const lm of LANDMARKS) {
      if (!this.seenLandmarks.has(lm.id)) {
        if (Math.hypot(px - lm.pos.x, pz - lm.pos.z) < 34) {
          this.seenLandmarks.add(lm.id);
          this.callbacks.onLandmarkDiscovered(lm.id, lm.name);
        }
      }
    }

    if (this.physics.speedKmh >= 300) {
      this.callbacks.onSpeedRecord(Math.round(this.physics.speedKmh));
    }
    if (this.physics.driftPointsBuffer >= 10000) {
      this.callbacks.onDriftRecord(Math.round(this.physics.driftPointsBuffer));
    }

    // Check GPS waypoint arrival
    if (this.activeWaypoint) {
      if (Math.hypot(px - this.activeWaypoint.x, pz - this.activeWaypoint.z) < 28) {
        this.setWaypoint(null, null);
      }
    }

    // Find nearby open-world event trigger
    let nearbyEvent: RaceEvent | null = null;
    if (!this.activeEventState) {
      for (const ev of RACE_EVENTS) {
        if (Math.hypot(px - ev.startPos.x, pz - ev.startPos.z) < 24) {
          nearbyEvent = ev;
          break;
        }
      }
    }

    const racerDots = (this.trafficAI?.aiRacers ?? []).map((r) => ({
      x: r.x,
      z: r.z,
      isPlayer: false,
    }));

    // Project active checkpoint or GPS target into 2D screen coordinates
    let checkpointScreenPos: TelemetryState['checkpointScreenPos'] = null;
    let checkpointDistanceM: number | null = null;
    const projTarget = this.activeEventState
      ? this.activeEventState.event.checkpoints[this.activeEventState.checkpointIndex]
      : this.activeWaypoint;
    if (projTarget) {
      checkpointDistanceM = Math.round(
        Math.hypot(projTarget.x - px, projTarget.z - pz),
      );
      const ty = getTerrainHeight(projTarget.x, projTarget.z) + 10.5;
      _worldPos.set(projTarget.x, ty, projTarget.z).project(this.camera);
      const inFront = _worldPos.z < 1 && _worldPos.z > -1;
      const sx = (_worldPos.x * 0.5 + 0.5) * 100;
      const sy = (-_worldPos.y * 0.5 + 0.5) * 100;
      checkpointScreenPos = {
        x: Math.max(12, Math.min(88, sx)),
        y: Math.max(12, Math.min(48, sy)),
        visible: inFront && sx >= 5 && sx <= 95 && sy >= 5 && sy <= 72,
      };
    }

    this.callbacks.onTelemetry({
      speedKmh: Math.round(this.physics.speedKmh),
      rpm: Math.round(this.physics.rpm),
      maxRpm: this.physics.maxRpm,
      gear: this.physics.gear,
      nitro: Math.round(this.physics.nitro),
      isDrifting: this.physics.isDrifting,
      driftPointsActive: Math.round(this.physics.driftPointsBuffer),
      biome,
      surface: this.physics.surface,
      cameraMode: this.cameraMode,
      driveMode: this.driveMode,
      headlightMode: this.headlightMode,
      headlightsActive: this.headlightsActive,
      signalMode: this.signalMode,
      playerX: px,
      playerZ: pz,
      playerYaw: this.physics.yaw,
      nearbyEvent,
      activeEvent: this.activeEventState ? { ...this.activeEventState } : null,
      activeWaypoint: this.activeWaypoint,
      waypointLabel: this.waypointLabel,
      trafficDots,
      racerDots,
      checkpointScreenPos,
      checkpointDistanceM,
      inputMode: this.inputMode,
      steerInput: this.getCombinedInputs().steer,
      fps: this.currentFps,
    });
  }

  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.audio.unlock();
    if (
      e.code === 'KeyW' ||
      e.code === 'KeyS' ||
      e.code === 'KeyA' ||
      e.code === 'KeyD' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'Space' ||
      e.code === 'ShiftLeft' ||
      e.code === 'ShiftRight'
    ) {
      this.inputMode = 'keyboard';
    }
    this.keys.add(e.code);
    if (this.mode === 'playing') {
      if (e.code === 'KeyC') {
        this.cycleCamera();
      } else if (e.code === 'KeyH') {
        this.cycleHeadlights();
      } else if (e.code === 'KeyQ') {
        this.toggleSignal('left');
      } else if (e.code === 'KeyE') {
        this.toggleSignal('right');
      } else if (e.code === 'KeyZ') {
        this.toggleSignal('hazard');
      } else if (e.code === 'KeyL' && !e.repeat) {
        this.setHorn(true);
      } else if (e.code === 'KeyR' && !e.repeat) {
        this.recoverCarToRoad();
      } else if (e.code === 'KeyB') {
        this.setLookBack(true);
      } else if (e.code === 'KeyM' && !e.repeat) {
        this.cycleDriveMode();
      } else if (e.code === 'Escape') {
        this.callbacks.onPauseRequested();
      }
    }
  };

  private handlePointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    if (e.pointerType === 'touch') {
      this.inputMode = 'touch';
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.mode !== 'menu' || e.pointerType === 'touch') return;
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    this.menuTargetParallaxX = (e.clientX / w - 0.5) * 2.0;
    this.menuTargetParallaxY = -(e.clientY / h - 0.5) * 2.0;
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'KeyL') {
      this.setHorn(false);
    } else if (e.code === 'KeyB') {
      this.setLookBack(false);
    }
  };

  private handleBlur = (): void => {
    this.keys.clear();
    this.setHorn(false);
    this.setLookBack(false);
    this.touchInputs = {
      throttle: 0,
      brake: 0,
      steer: 0,
      handbrake: false,
      nitro: false,
    };
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.callbacks.onContextLost?.(true);
  };

  private handleContextRestored = (): void => {
    this.callbacks.onContextLost?.(false);
    this.lastTime = performance.now();
    this.scheduleNextFrame();
  };

  private handleVisibilityChange = (): void => {
    if (this.disposed) return;
    if (document.hidden) {
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
      this.handleBlur();
    } else if (this.ready && !this.pausedRender) {
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
      this.lastTime = performance.now();
      this.scheduleNextFrame();
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);

    this.garageControls.dispose();
    this.playerMesh?.dispose();
    this.world?.dispose();
    this.weatherCtrl?.dispose();
    if (this.windshieldRainMesh) {
      this.windshieldRainMesh.geometry.dispose();
      this.windshieldRainMat?.dispose();
    }
    this.textures.dispose();
    if (!this.assets) {
      this.studioEnvTex?.dispose();
      this.outdoorEnvTex?.dispose();
    }
    this.composer?.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
