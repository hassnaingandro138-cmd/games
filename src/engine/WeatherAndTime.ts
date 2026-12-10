import * as THREE from 'three';
import { getDriveHeight } from '../data/worldData';
import { TimeOfDay, WeatherType } from '../types/game';
import { LoadedAssetPack } from './AssetLoader';

interface LightingPalette {
  zenithColor: THREE.Color;
  midSkyColor: THREE.Color;
  horizonFogColor: THREE.Color;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fogDensity: number;
  sunElevation: number; // radians above horizon
  sunAzimuth: number;
  cloudCoverage: number;
  cloudDensity: number;
  nightFactor: number;
}

const TIME_PALETTES: Record<TimeOfDay, LightingPalette> = {
  morning: {
    zenithColor: new THREE.Color(0x165196),
    midSkyColor: new THREE.Color(0x4c8dd1),
    horizonFogColor: new THREE.Color(0x9ec6ea),
    sunColor: new THREE.Color(0xffe7c2),
    sunIntensity: 2.05,
    hemiSky: new THREE.Color(0x74b9ff),
    hemiGround: new THREE.Color(0x3a4d30),
    hemiIntensity: 0.62,
    fogDensity: 0.00028,
    sunElevation: 0.34,
    sunAzimuth: 1.05,
    cloudCoverage: 0.36,
    cloudDensity: 0.38,
    nightFactor: 0.0,
  },
  afternoon: {
    zenithColor: new THREE.Color(0x114992),
    midSkyColor: new THREE.Color(0x3a82cf),
    horizonFogColor: new THREE.Color(0x7bb7eb),
    sunColor: new THREE.Color(0xfff6e5),
    sunIntensity: 2.25,
    hemiSky: new THREE.Color(0x6bb8ff),
    hemiGround: new THREE.Color(0x3d4d32),
    hemiIntensity: 0.66,
    fogDensity: 0.00022,
    sunElevation: 0.82,
    sunAzimuth: 1.55,
    cloudCoverage: 0.34,
    cloudDensity: 0.38,
    nightFactor: 0.0,
  },
  sunset: {
    zenithColor: new THREE.Color(0x162244),
    midSkyColor: new THREE.Color(0x5d3d56),
    horizonFogColor: new THREE.Color(0xc96f46),
    sunColor: new THREE.Color(0xff9b52),
    sunIntensity: 1.85,
    hemiSky: new THREE.Color(0xe8986b),
    hemiGround: new THREE.Color(0x231d30),
    hemiIntensity: 0.54,
    fogDensity: 0.00032,
    sunElevation: 0.11,
    sunAzimuth: 2.35,
    cloudCoverage: 0.42,
    cloudDensity: 0.44,
    nightFactor: 0.32,
  },
  night: {
    zenithColor: new THREE.Color(0x040814),
    midSkyColor: new THREE.Color(0x0b152a),
    horizonFogColor: new THREE.Color(0x14223a),
    sunColor: new THREE.Color(0xa6c4ee),
    sunIntensity: 1.08,
    hemiSky: new THREE.Color(0x243b63),
    hemiGround: new THREE.Color(0x0b1019),
    hemiIntensity: 0.56,
    fogDensity: 0.00042,
    sunElevation: 0.54,
    sunAzimuth: 4.1,
    cloudCoverage: 0.42,
    cloudDensity: 0.48,
    nightFactor: 1.0,
  },
};

export class WeatherAndTimeController {
  public sunLight: THREE.DirectionalLight;
  public fillLight: THREE.DirectionalLight;
  public hemiLight: THREE.HemisphereLight;
  public fog: THREE.FogExp2;
  public sunDirection = new THREE.Vector3(0.4, 0.5, 0.7).normalize();

  private skyDome: THREE.Mesh;
  private skyDomeMat: THREE.ShaderMaterial;
  private rainLines: THREE.LineSegments;
  private rainMat: THREE.ShaderMaterial;
  private rainCount: number;
  private rainDropState: Float32Array; // [x, y, z, length, speed] per drop
  private splashPoints: THREE.Points;
  private splashMat: THREE.ShaderMaterial;
  private splashCount: number;
  private splashState: Float32Array; // [wx, wy, wz, phase, speed] per splash
  private starPoints: THREE.Points;

  private cycleTime = 0.55;
  public currentNightFactor = 0.0;
  public currentRainFactor = 0.0;
  public currentGripFactor = 1.0;

  private lightningIntensity = 0;
  private lightningCooldown = 6;
  private skyElapsed = 0;
  private inGarage = false;

  private currentZenith = new THREE.Color(0x114992);
  private currentMidSky = new THREE.Color(0x3a82cf);
  private currentFogColor = new THREE.Color(0x7bb7eb);
  private targetFogColor = new THREE.Color(0x7bb7eb);
  private targetZenith = new THREE.Color(0x114992);
  private targetMidSky = new THREE.Color(0x3a82cf);
  private envSunVec = new THREE.Vector3();

  // Offscreen mini-scene & reusable PMREM generator for crisp normalized night/rain IBL reflections
  private envScene: THREE.Scene;
  private envDomeMat: THREE.ShaderMaterial;
  private bakedEnvRT: THREE.WebGLRenderTarget | null = null;
  private sceneRef: THREE.Scene;
  private assets: LoadedAssetPack | null;

  constructor(scene: THREE.Scene, isSoftwareGl: boolean, assets?: LoadedAssetPack | null) {
    this.sceneRef = scene;
    this.assets = assets ?? null;

    // 1. Key Light (Sun / Moon) with tight texel-snapped shadows
    this.sunLight = new THREE.DirectionalLight(0xfff6e5, 2.2);
    this.sunLight.castShadow = !isSoftwareGl;
    this.sunLight.shadow.mapSize.width = isSoftwareGl ? 512 : 2048;
    this.sunLight.shadow.mapSize.height = isSoftwareGl ? 512 : 2048;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 280;
    const d = 82;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.bias = -0.00035;
    this.sunLight.shadow.normalBias = 0.022;
    this.sunLight.shadow.radius = 2.0;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);

    // 1b. Cool Atmospheric Sky Rim / Bounce Fill Light
    this.fillLight = new THREE.DirectionalLight(0x6eb5ff, 0.34);
    this.fillLight.castShadow = false;
    scene.add(this.fillLight);
    scene.add(this.fillLight.target);

    // 2. Sky-to-Ground Hemisphere Fill Light
    this.hemiLight = new THREE.HemisphereLight(0x5eb4ff, 0x3d4d32, 0.64);
    scene.add(this.hemiLight);

    // 3. Atmospheric Distance Fog (matched seamlessly to sky horizon)
    this.fog = new THREE.FogExp2(0x7bb7eb, 0.00024);
    scene.fog = this.fog;
    scene.background = this.fog.color;

    // 4. Photorealistic Multi-Layer Atmospheric Sky & Volumetric-Look Cloud Dome
    // Replaces blown-out raw HDRI sky backgrounds so night sky stays rich navy/charcoal & clouds stay crisp
    this.skyDomeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uZenith: { value: new THREE.Color(0x040814) },
        uMidSky: { value: new THREE.Color(0x0b152a) },
        uHorizon: { value: new THREE.Color(0x14223a) },
        uFogColor: { value: new THREE.Color(0x14223a) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.5, 0.7).normalize() },
        uSunColor: { value: new THREE.Color(0xa6c4ee) },
        uNightFactor: { value: 0.0 },
        uRainFactor: { value: 0.0 },
        uCloudCoverage: { value: 0.42 },
        uCloudDensity: { value: 0.45 },
        uLightning: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uZenith;
        uniform vec3 uMidSky;
        uniform vec3 uHorizon;
        uniform vec3 uFogColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uNightFactor;
        uniform float uRainFactor;
        uniform float uCloudCoverage;
        uniform float uCloudDensity;
        uniform float uLightning;

        varying vec3 vDir;

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float valueNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
        }

        float fbm4(vec2 p) {
          float v = 0.0;
          float amp = 0.5;
          mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            v += amp * valueNoise(p);
            p = rot * p * 2.04 + vec2(13.7, 9.2);
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);

          // Rich multi-stop atmospheric gradient (deep navy zenith -> charcoal blue -> horizon haze)
          vec3 sky = mix(uHorizon, uMidSky, pow(h, 0.42));
          sky = mix(sky, uZenith, smoothstep(0.18, 0.86, h));

          // Celestial body: Subtle Moon + Halo at night OR warm Sun + Corona by day
          vec3 lightDir = normalize(uSunDir);
          float mu = max(dot(d, lightDir), 0.0);

          // Subtle horizon atmospheric scatter glow
          float horizonBand = exp(-abs(d.y) * 9.0) * (1.0 - uRainFactor * 0.65);
          sky += mix(uSunColor * 0.14, vec3(0.11, 0.17, 0.28), uNightFactor) * horizonBand;

          if (uNightFactor > 0.5) {
            float moonMask = smoothstep(0.99915, 0.99962, mu) * (1.0 - uRainFactor * 0.88);
            float moonHalo = (pow(mu, 42.0) * 0.20 + pow(mu, 6.0) * 0.045) * (1.0 - uRainFactor * 0.72);
            sky += vec3(0.76, 0.86, 1.0) * (moonMask * 1.15 + moonHalo) * smoothstep(-0.02, 0.16, d.y);
          } else {
            float sunHalo = pow(mu, 18.0) * 0.24 + pow(mu, 220.0) * 0.9;
            float sunDisc = smoothstep(0.9992, 0.9997, mu) * 1.35;
            sky += uSunColor * (sunHalo + sunDisc) * (1.0 - uRainFactor * 0.85) * smoothstep(-0.02, 0.12, d.y);
          }

          // Layered animated clouds with natural depth & self-shadowed undersides
          if (d.y > -0.02) {
            vec2 cloudProj = d.xz / (max(d.y, 0.03) + 0.14);
            vec2 driftA = vec2(uTime * 0.011, uTime * 0.005);
            vec2 driftB = vec2(uTime * 0.018, -uTime * 0.007);

            float nMain = fbm4(cloudProj * 0.55 + driftA);
            float nDetail = fbm4(cloudProj * 1.35 + driftB);
            float cloudShape = nMain * 0.72 + nDetail * 0.28;

            float thresh = mix(0.66, 0.30, clamp(uCloudCoverage, 0.0, 1.0));
            float cloudAlpha = smoothstep(thresh, thresh + 0.24, cloudShape) * clamp(uCloudDensity, 0.0, 1.0);
            // Smooth horizon fade for clouds so they blend naturally into fog
            cloudAlpha *= smoothstep(0.0, 0.24, max(d.y, 0.0));

            // Directional lighting across cloud tops vs darker undersides
            float nLit = fbm4((cloudProj + lightDir.xz * 0.14) * 0.55 + driftA);
            float edgeLight = clamp((nMain - nLit) * 3.2 + 0.45, 0.0, 1.0);

            vec3 dayDarkCloud = mix(vec3(0.32, 0.38, 0.47), vec3(0.16, 0.20, 0.26), uRainFactor);
            vec3 dayLitCloud = mix(vec3(0.86, 0.90, 0.96), vec3(0.45, 0.52, 0.60), uRainFactor);
            vec3 nightDarkCloud = vec3(0.025, 0.042, 0.082);
            vec3 nightLitCloud = mix(vec3(0.11, 0.17, 0.29), vec3(0.06, 0.10, 0.17), uRainFactor);

            vec3 cDark = mix(dayDarkCloud, nightDarkCloud, uNightFactor);
            vec3 cLit = mix(dayLitCloud, nightLitCloud, uNightFactor);
            cLit += uSunColor * pow(mu, 10.0) * mix(0.28, 0.16, uNightFactor) * (1.0 - uRainFactor * 0.6);

            vec3 cloudCol = mix(cDark, cLit, edgeLight);
            cloudCol += vec3(0.42, 0.56, 0.95) * uLightning * 0.45 * (0.35 + 0.65 * edgeLight);
            sky = mix(sky, cloudCol, cloudAlpha * 0.92);
          }

          // Smooth horizon fog integration (no visible sky-to-ground line)
          float horizonFog = 1.0 - smoothstep(-0.04, 0.14, d.y);
          sky = mix(sky, uFogColor, horizonFog);

          gl_FragColor = vec4(sky, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(2800, 32, 20), this.skyDomeMat);
    this.skyDome.frustumCulled = false;
    scene.add(this.skyDome);

    // 5. Crisp High-Dynamic-Range Starfield (subtle natural night sky stars)
    const starCount = 720;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.44;
      const r = 2450;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    this.starPoints = new THREE.Points(
      starGeo,
      new THREE.PointsMaterial({
        color: 0xdbeafe,
        size: 4.0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        fog: false,
      }),
    );
    scene.add(this.starPoints);

    // 6. Natural Multi-Speed, Wind-Swept Translucent Rain Streaks
    this.rainCount = isSoftwareGl ? 650 : 1550;
    const rainPos = new Float32Array(this.rainCount * 6); // 2 vertices per streak
    const rainTip = new Float32Array(this.rainCount * 2); // 0 = top tail, 1 = bottom head
    const rainAlphaVar = new Float32Array(this.rainCount * 2); // varied thickness/visibility per drop
    this.rainDropState = new Float32Array(this.rainCount * 5);

    for (let i = 0; i < this.rainCount; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 3.2 + Math.pow(Math.random(), 0.72) * 44;
      const rx = Math.cos(angle) * radius;
      const rz = Math.sin(angle) * radius;
      const ry = Math.random() * 38;
      const dropLen = 0.85 + Math.random() * 1.45;
      const speed = 32 + Math.random() * 24;
      const alphaVar = 0.35 + Math.random() * 0.65;

      const sIdx = i * 5;
      this.rainDropState[sIdx] = rx;
      this.rainDropState[sIdx + 1] = ry;
      this.rainDropState[sIdx + 2] = rz;
      this.rainDropState[sIdx + 3] = dropLen;
      this.rainDropState[sIdx + 4] = speed;

      const vIdx = i * 6;
      rainPos[vIdx] = rx + dropLen * 0.085;
      rainPos[vIdx + 1] = ry + dropLen;
      rainPos[vIdx + 2] = rz + dropLen * 0.04;
      rainPos[vIdx + 3] = rx;
      rainPos[vIdx + 4] = ry;
      rainPos[vIdx + 5] = rz;

      rainTip[i * 2] = 0.0;
      rainTip[i * 2 + 1] = 1.0;
      rainAlphaVar[i * 2] = alphaVar;
      rainAlphaVar[i * 2 + 1] = alphaVar;
    }

    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    rainGeo.setAttribute('aTip', new THREE.BufferAttribute(rainTip, 1));
    rainGeo.setAttribute('aDropAlpha', new THREE.BufferAttribute(rainAlphaVar, 1));

    this.rainMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uOpacity: { value: 0.0 },
        uColor: { value: new THREE.Color(0x8ea8c7) },
      },
      vertexShader: /* glsl */ `
        attribute float aTip;
        attribute float aDropAlpha;
        varying float vTip;
        varying float vDropAlpha;
        varying float vDistFade;
        void main() {
          vTip = aTip;
          vDropAlpha = aDropAlpha;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          float dist = -mvPos.z;
          float nearFade = smoothstep(2.4, 7.0, dist);
          float farFade = 1.0 - smoothstep(25.0, 46.0, dist);
          vDistFade = nearFade * farFade;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform vec3 uColor;
        varying float vTip;
        varying float vDropAlpha;
        varying float vDistFade;
        void main() {
          float streakProfile = smoothstep(0.0, 0.72, vTip) * (1.0 - smoothstep(0.88, 1.0, vTip) * 0.52);
          float alpha = uOpacity * vDropAlpha * streakProfile * vDistFade;
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });

    this.rainLines = new THREE.LineSegments(rainGeo, this.rainMat);
    this.rainLines.frustumCulled = false;
    scene.add(this.rainLines);

    // 6b. Ground-Impact Rain Splash Ripples (1 lightweight Points draw call around player)
    this.splashCount = isSoftwareGl ? 120 : 240;
    const splashPos = new Float32Array(this.splashCount * 3);
    const splashPhase = new Float32Array(this.splashCount);
    const splashSize = new Float32Array(this.splashCount);
    this.splashState = new Float32Array(this.splashCount * 5);

    for (let i = 0; i < this.splashCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = 2.5 + Math.random() * 26;
      const sx = 300 + Math.cos(ang) * rad;
      const sz = 20 + Math.sin(ang) * rad;
      const sy = getDriveHeight(sx, sz, 2) + 0.09;
      const ph = Math.random();
      const spd = 2.5 + Math.random() * 1.4;

      this.splashState[i * 5] = sx;
      this.splashState[i * 5 + 1] = sy;
      this.splashState[i * 5 + 2] = sz;
      this.splashState[i * 5 + 3] = ph;
      this.splashState[i * 5 + 4] = spd;

      splashPos[i * 3] = sx;
      splashPos[i * 3 + 1] = sy;
      splashPos[i * 3 + 2] = sz;
      splashPhase[i] = ph;
      splashSize[i] = 10 + Math.random() * 12;
    }

    const splashGeo = new THREE.BufferGeometry();
    splashGeo.setAttribute('position', new THREE.BufferAttribute(splashPos, 3));
    splashGeo.setAttribute('aPhase', new THREE.BufferAttribute(splashPhase, 1));
    splashGeo.setAttribute('aSize', new THREE.BufferAttribute(splashSize, 1));

    this.splashMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        uOpacity: { value: 0.0 },
        uColor: { value: new THREE.Color(0xa6c0de) },
      },
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aSize;
        varying float vPhase;
        varying float vDistFade;
        void main() {
          vPhase = aPhase;
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          float dist = max(1.0, -mvPos.z);
          vDistFade = (1.0 - smoothstep(18.0, 32.0, dist)) * smoothstep(1.5, 4.0, dist);
          gl_PointSize = clamp(aSize * (0.45 + aPhase * 0.85) * (16.0 / dist), 1.5, 22.0);
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        uniform vec3 uColor;
        varying float vPhase;
        varying float vDistFade;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          // Squash vertically to suggest perspective ground ripple ring + tiny center drop
          p.y *= 1.65;
          float r = length(p);
          float ringR = mix(0.18, 0.88, vPhase);
          float ring = smoothstep(0.14, 0.0, abs(r - ringR));
          float drop = smoothstep(0.16, 0.0, length(p - vec2(0.0, -0.35 * (1.0 - vPhase)))) * (1.0 - vPhase);
          float fade = (1.0 - vPhase) * (0.4 + 0.6 * smoothstep(0.0, 0.15, vPhase));
          float alpha = uOpacity * fade * vDistFade * clamp(ring * 0.72 + drop * 0.9, 0.0, 1.0);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(uColor, alpha);
        }
      `,
    });

    this.splashPoints = new THREE.Points(splashGeo, this.splashMat);
    this.splashPoints.frustumCulled = false;
    scene.add(this.splashPoints);

    // 7. Offscreen Normalized IBL Reflection Dome for Outdoor PMREM (crisp night/rain city reflections, zero yellow HDRI hotspots)
    this.envScene = new THREE.Scene();
    this.envDomeMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color(0x060c1a) },
        uHorizon: { value: new THREE.Color(0x162642) },
        uGround: { value: new THREE.Color(0x0a0f18) },
        uSunColor: { value: new THREE.Color(0x9ec0ed) },
        uSunDir: { value: new THREE.Vector3(0.4, 0.5, 0.7).normalize() },
        uIntensity: { value: 0.55 },
        uCityGlow: { value: 0.5 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uGround;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uIntensity;
        uniform float uCityGlow;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 col;
          if (d.y >= 0.0) {
            col = mix(uHorizon, uZenith, pow(clamp(d.y, 0.0, 1.0), 0.52));
            float sunGlint = pow(max(dot(d, normalize(uSunDir)), 0.0), 32.0) * 1.15;
            col += uSunColor * sunGlint;
            // Subtle city horizon reflection bands (cool LED & warm amber streetlamps) for glossy cars & wet asphalt
            float az = atan(d.z, d.x);
            float cityBand = exp(-d.y * 8.5) * uCityGlow;
            float warmMask = 0.5 + 0.5 * sin(az * 5.0 + 0.8);
            float coolMask = 0.5 + 0.5 * cos(az * 7.0 - 1.2);
            col += mix(vec3(0.18, 0.42, 0.68) * coolMask, vec3(0.75, 0.44, 0.18) * warmMask, 0.55) * cityBand * 0.65;
          } else {
            col = mix(uHorizon * 0.42, uGround, pow(clamp(-d.y, 0.0, 1.0), 0.5));
          }
          gl_FragColor = vec4(col * uIntensity, 1.0);
        }
      `,
    });
    const envDome = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), this.envDomeMat);
    this.envScene.add(envDome);
  }

  public setGarageMode(inGarage: boolean): void {
    this.inGarage = inGarage;
    this.skyDome.visible = !inGarage;
    this.starPoints.visible = !inGarage;
    if (inGarage) {
      this.rainLines.visible = false;
      this.splashPoints.visible = false;
    }
  }

  private resolveActiveBucket(timeOfDay: TimeOfDay, dynamicCycle: boolean): TimeOfDay {
    if (!dynamicCycle) return timeOfDay;
    const order: TimeOfDay[] = ['morning', 'afternoon', 'sunset', 'night'];
    const scaled = this.cycleTime * 4;
    const idx = Math.floor(scaled) % 4;
    return order[idx];
  }

  public getEnvironmentTexture(
    timeOfDay: TimeOfDay,
    dynamicCycle: boolean,
    inGarage = false,
    renderer?: THREE.WebGLRenderer,
  ): THREE.Texture | null {
    if (inGarage) {
      return this.assets?.hdris.garage.env ?? null;
    }
    const bucket = this.resolveActiveBucket(timeOfDay, dynamicCycle);
    // At night or heavy rain, use calibrated dark-navy/city-bounce PMREM instead of yellow-tinted HDRI blobs
    if (renderer && (this.currentNightFactor > 0.45 || bucket === 'night' || this.currentRainFactor > 0.45)) {
      const pmrem = new THREE.PMREMGenerator(renderer);
      const next = this.bakeOutdoorEnvironment(pmrem);
      pmrem.dispose();
      return next;
    }
    if (this.assets) {
      return this.assets.hdris[bucket].env;
    }
    return null;
  }

  public bakeOutdoorEnvironment(pmrem: THREE.PMREMGenerator): THREE.Texture {
    const u = this.envDomeMat.uniforms;
    const isNight = this.currentNightFactor;
    (u['uZenith'].value as THREE.Color).copy(this.currentZenith);
    (u['uHorizon'].value as THREE.Color).copy(this.fog.color).multiplyScalar(isNight > 0.5 ? 1.1 : 0.85);
    (u['uGround'].value as THREE.Color).copy(this.hemiLight.groundColor).multiplyScalar(0.75);
    (u['uSunColor'].value as THREE.Color).copy(this.sunLight.color);
    (u['uSunDir'].value as THREE.Vector3).copy(this.sunDirection);
    u['uIntensity'].value = THREE.MathUtils.lerp(0.74, 0.58, isNight);
    u['uCityGlow'].value = THREE.MathUtils.clamp(isNight * 0.85 + this.currentRainFactor * 0.45, 0.08, 1.0);

    const prevRT = this.bakedEnvRT;
    this.bakedEnvRT = pmrem.fromScene(this.envScene, 0.025);
    if (prevRT) prevRT.dispose();
    return this.bakedEnvRT.texture;
  }

  public setShadowQuality(preset: 'LOW' | 'MEDIUM' | 'HIGH' | 'ULTRA', isSoftwareGl: boolean): void {
    if (isSoftwareGl || preset !== 'ULTRA') {
      this.sunLight.castShadow = false;
      return;
    }
    this.sunLight.castShadow = true;
    const size = 2048;
    if (this.sunLight.shadow.mapSize.width !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  public update(
    dt: number,
    playerPos: THREE.Vector3,
    timeOfDay: TimeOfDay,
    weather: WeatherType,
    dynamicCycle: boolean,
  ): void {
    this.skyElapsed += dt;

    let targetPalette = TIME_PALETTES[timeOfDay];
    if (dynamicCycle) {
      this.cycleTime = (this.cycleTime + dt / 240) % 1;
      const order: TimeOfDay[] = ['morning', 'afternoon', 'sunset', 'night'];
      const scaled = this.cycleTime * 4;
      const idx = Math.floor(scaled) % 4;
      const nextIdx = (idx + 1) % 4;
      const alpha = scaled - Math.floor(scaled);
      const a = TIME_PALETTES[order[idx]];
      const b = TIME_PALETTES[order[nextIdx]];
      targetPalette = {
        zenithColor: a.zenithColor.clone().lerp(b.zenithColor, alpha),
        midSkyColor: a.midSkyColor.clone().lerp(b.midSkyColor, alpha),
        horizonFogColor: a.horizonFogColor.clone().lerp(b.horizonFogColor, alpha),
        sunColor: a.sunColor.clone().lerp(b.sunColor, alpha),
        sunIntensity: THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, alpha),
        hemiSky: a.hemiSky.clone().lerp(b.hemiSky, alpha),
        hemiGround: a.hemiGround.clone().lerp(b.hemiGround, alpha),
        hemiIntensity: THREE.MathUtils.lerp(a.hemiIntensity, b.hemiIntensity, alpha),
        fogDensity: THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, alpha),
        sunElevation: THREE.MathUtils.lerp(a.sunElevation, b.sunElevation, alpha),
        sunAzimuth: THREE.MathUtils.lerp(a.sunAzimuth, b.sunAzimuth, alpha),
        cloudCoverage: THREE.MathUtils.lerp(a.cloudCoverage, b.cloudCoverage, alpha),
        cloudDensity: THREE.MathUtils.lerp(a.cloudDensity, b.cloudDensity, alpha),
        nightFactor: THREE.MathUtils.lerp(a.nightFactor, b.nightFactor, alpha),
      };
    }

    // Weather adjustments
    let rainTarget = 0;
    let fogMult = 1.0;
    let sunDim = 1.0;
    let gripTarget = 1.0;
    let cloudBoost = 0.0;
    let cloudDensityBoost = 0.0;

    switch (weather) {
      case 'clear':
        break;
      case 'cloudy':
        fogMult = 1.25;
        sunDim = 0.78;
        cloudBoost = 0.24;
        cloudDensityBoost = 0.16;
        break;
      case 'rain':
        rainTarget = 0.55;
        fogMult = 1.48;
        sunDim = 0.62;
        gripTarget = 0.84;
        cloudBoost = 0.34;
        cloudDensityBoost = 0.24;
        break;
      case 'heavy_rain':
        rainTarget = 0.95;
        fogMult = 1.88;
        sunDim = 0.48;
        gripTarget = 0.72;
        cloudBoost = 0.45;
        cloudDensityBoost = 0.34;
        break;
      case 'fog':
        fogMult = 2.65;
        sunDim = 0.64;
        gripTarget = 0.92;
        cloudBoost = 0.2;
        break;
      case 'storm':
        rainTarget = 1.0;
        fogMult = 2.15;
        sunDim = 0.38;
        gripTarget = 0.68;
        cloudBoost = 0.52;
        cloudDensityBoost = 0.4;
        break;
    }

    const lerpRate = 1 - Math.exp(-2.4 * dt);
    this.currentNightFactor = THREE.MathUtils.lerp(
      this.currentNightFactor,
      targetPalette.nightFactor,
      lerpRate,
    );
    this.currentRainFactor = THREE.MathUtils.lerp(
      this.currentRainFactor,
      rainTarget,
      lerpRate,
    );
    this.currentGripFactor = THREE.MathUtils.lerp(
      this.currentGripFactor,
      gripTarget,
      lerpRate,
    );

    // Storm lightning flash
    if (weather === 'storm') {
      this.lightningCooldown -= dt;
      if (this.lightningCooldown <= 0) {
        this.lightningCooldown = 6 + Math.random() * 10;
        this.lightningIntensity = 2.2;
      }
    }
    this.lightningIntensity = Math.max(0, this.lightningIntensity - dt * 6.5);

    const stormSlate = new THREE.Color(0x283447).lerp(
      new THREE.Color(0x0b1220),
      this.currentNightFactor,
    );
    this.targetFogColor.copy(targetPalette.horizonFogColor);
    this.targetZenith.copy(targetPalette.zenithColor);
    this.targetMidSky.copy(targetPalette.midSkyColor);

    if (weather === 'cloudy' || weather === 'rain' || weather === 'heavy_rain' || weather === 'storm') {
      const wetMix = weather === 'cloudy' ? 0.38 : 0.62;
      this.targetFogColor.lerp(stormSlate, wetMix);
      this.targetZenith.lerp(stormSlate.clone().multiplyScalar(0.45), wetMix);
      this.targetMidSky.lerp(stormSlate.clone().multiplyScalar(0.78), wetMix);
    } else if (weather === 'fog') {
      const mistCol = new THREE.Color(0x8899ae).lerp(
        new THREE.Color(0x162133),
        this.currentNightFactor,
      );
      this.targetFogColor.lerp(mistCol, 0.58);
      this.targetMidSky.lerp(mistCol, 0.55);
    }

    this.currentFogColor.lerp(this.targetFogColor, lerpRate);
    this.currentZenith.lerp(this.targetZenith, lerpRate);
    this.currentMidSky.lerp(this.targetMidSky, lerpRate);

    this.fog.color.copy(this.currentFogColor);
    this.fog.density = THREE.MathUtils.lerp(
      this.fog.density,
      targetPalette.fogDensity * fogMult,
      lerpRate,
    );

    // Sun / Moon position tracking
    const elev = targetPalette.sunElevation;
    const azim = targetPalette.sunAzimuth;
    const sunDirX = Math.cos(elev) * Math.cos(azim);
    const sunDirY = Math.max(0.08, Math.sin(elev));
    const sunDirZ = Math.cos(elev) * Math.sin(azim);
    this.sunDirection.set(sunDirX, sunDirY, sunDirZ).normalize();

    // Texel-snapped directional shadow origin around player
    const snapStep = 0.5;
    const snapX = Math.round(playerPos.x / snapStep) * snapStep;
    const snapY = Math.round(playerPos.y / snapStep) * snapStep;
    const snapZ = Math.round(playerPos.z / snapStep) * snapStep;
    this.sunLight.target.position.set(snapX, snapY, snapZ);
    this.sunLight.position.set(
      snapX + this.sunDirection.x * 135,
      snapY + this.sunDirection.y * 135,
      snapZ + this.sunDirection.z * 135,
    );
    this.sunLight.color.lerp(targetPalette.sunColor, lerpRate);
    this.sunLight.intensity = targetPalette.sunIntensity * sunDim + this.lightningIntensity * 0.9;

    // Opposite atmospheric fill light for soft bounce
    this.fillLight.target.position.set(snapX, snapY, snapZ);
    this.fillLight.position.set(
      snapX - this.sunDirection.x * 90,
      snapY + 45,
      snapZ - this.sunDirection.z * 90,
    );
    this.fillLight.color.copy(this.hemiLight.color);
    this.fillLight.intensity = (0.32 - this.currentNightFactor * 0.14) * (0.65 + 0.35 * sunDim);

    this.hemiLight.color.lerp(targetPalette.hemiSky, lerpRate);
    this.hemiLight.groundColor.lerp(targetPalette.hemiGround, lerpRate);
    this.hemiLight.intensity = targetPalette.hemiIntensity * (0.72 + 0.28 * sunDim);

    // Update Photorealistic Atmospheric Sky Dome (only when outside studio garage)
    if (!this.inGarage) {
      if (this.sceneRef.background !== this.fog.color) {
        this.sceneRef.background = this.fog.color;
      }
      this.skyDome.visible = true;
      this.skyDome.position.set(playerPos.x, 0, playerPos.z);

      const sU = this.skyDomeMat.uniforms;
      sU['uTime'].value = this.skyElapsed;
      (sU['uZenith'].value as THREE.Color).copy(this.currentZenith);
      (sU['uMidSky'].value as THREE.Color).copy(this.currentMidSky);
      (sU['uHorizon'].value as THREE.Color).copy(this.currentFogColor);
      (sU['uFogColor'].value as THREE.Color).copy(this.fog.color);
      (sU['uSunDir'].value as THREE.Vector3).copy(this.sunDirection);
      (sU['uSunColor'].value as THREE.Color).copy(this.sunLight.color);
      sU['uNightFactor'].value = this.currentNightFactor;
      sU['uRainFactor'].value = this.currentRainFactor;
      sU['uCloudCoverage'].value = THREE.MathUtils.lerp(
        sU['uCloudCoverage'].value,
        Math.min(0.9, targetPalette.cloudCoverage + cloudBoost),
        lerpRate,
      );
      sU['uCloudDensity'].value = THREE.MathUtils.lerp(
        sU['uCloudDensity'].value,
        Math.min(0.95, targetPalette.cloudDensity + cloudDensityBoost),
        lerpRate,
      );
      sU['uLightning'].value = this.lightningIntensity;
    }

    // Night stars opacity (naturally dimmed behind dense clouds or rain)
    const starMat = this.starPoints.material as THREE.PointsMaterial;
    const cloudVeil = Math.max(0.25, 1 - this.skyDomeMat.uniforms['uCloudCoverage'].value * 0.72);
    starMat.opacity =
      !this.inGarage
        ? Math.max(0, (this.currentNightFactor - 0.38) * 1.45) * (1 - this.currentRainFactor) * cloudVeil
        : 0;
    this.starPoints.position.set(playerPos.x, 0, playerPos.z);

    // Multi-speed Wind-Driven Falling Rain Streaks
    const rainVisible = !this.inGarage && this.currentRainFactor > 0.03;
    this.rainLines.visible = rainVisible;
    this.rainMat.uniforms['uOpacity'].value = this.currentRainFactor * 0.36;
    (this.rainMat.uniforms['uColor'].value as THREE.Color).setRGB(
      THREE.MathUtils.lerp(0.75, 0.56, this.currentNightFactor),
      THREE.MathUtils.lerp(0.81, 0.67, this.currentNightFactor),
      THREE.MathUtils.lerp(0.88, 0.83, this.currentNightFactor),
    );
    if (rainVisible) {
      this.rainLines.position.set(playerPos.x, playerPos.y, playerPos.z);
      const attr = this.rainLines.geometry.attributes.position as THREE.BufferAttribute;
      const arr = attr.array as Float32Array;
      const gust = Math.sin(this.skyElapsed * 0.48) * 0.035;
      const windX = 0.07 + this.currentRainFactor * 0.075 + gust;
      const windZ = 0.03 + Math.cos(this.skyElapsed * 0.33) * 0.025;
      const intensitySpeed = 0.82 + this.currentRainFactor * 0.38;

      for (let i = 0; i < this.rainCount; i++) {
        const sIdx = i * 5;
        let ry = this.rainDropState[sIdx + 1] - dt * this.rainDropState[sIdx + 4] * intensitySpeed;
        let rx = this.rainDropState[sIdx] - dt * this.rainDropState[sIdx + 4] * windX * 0.45;
        let rz = this.rainDropState[sIdx + 2] - dt * this.rainDropState[sIdx + 4] * windZ * 0.45;
        if (ry < -1.8) {
          ry = 34 + Math.random() * 6;
          const angle = Math.random() * Math.PI * 2;
          const radius = 3.2 + Math.pow(Math.random(), 0.72) * 44;
          rx = Math.cos(angle) * radius;
          rz = Math.sin(angle) * radius;
        }
        this.rainDropState[sIdx] = rx;
        this.rainDropState[sIdx + 1] = ry;
        this.rainDropState[sIdx + 2] = rz;

        const len = this.rainDropState[sIdx + 3] * (0.78 + this.currentRainFactor * 0.52);
        const vIdx = i * 6;
        arr[vIdx] = rx + len * windX;
        arr[vIdx + 1] = ry + len;
        arr[vIdx + 2] = rz + len * windZ;
        arr[vIdx + 3] = rx;
        arr[vIdx + 4] = ry;
        arr[vIdx + 5] = rz;
      }
      attr.needsUpdate = true;
    }

    // Subtle Ground-Impact Rain Splashes
    const splashVisible = !this.inGarage && this.currentRainFactor > 0.12;
    this.splashPoints.visible = splashVisible;
    this.splashMat.uniforms['uOpacity'].value = Math.max(0, (this.currentRainFactor - 0.1) * 0.62);
    (this.splashMat.uniforms['uColor'].value as THREE.Color).setRGB(
      THREE.MathUtils.lerp(0.76, 0.58, this.currentNightFactor),
      THREE.MathUtils.lerp(0.84, 0.70, this.currentNightFactor),
      THREE.MathUtils.lerp(0.92, 0.86, this.currentNightFactor),
    );
    if (splashVisible) {
      const sPosAttr = this.splashPoints.geometry.attributes.position as THREE.BufferAttribute;
      const sPhaseAttr = this.splashPoints.geometry.attributes.aPhase as THREE.BufferAttribute;
      const sPosArr = sPosAttr.array as Float32Array;
      const sPhaseArr = sPhaseAttr.array as Float32Array;

      for (let i = 0; i < this.splashCount; i++) {
        const idx = i * 5;
        let ph = this.splashState[idx + 3] + dt * this.splashState[idx + 4];
        if (ph >= 1.0) {
          ph -= 1.0;
          const ang = Math.random() * Math.PI * 2;
          const rad = 2.4 + Math.random() * 26;
          const wx = playerPos.x + Math.cos(ang) * rad;
          const wz = playerPos.z + Math.sin(ang) * rad;
          const wy = getDriveHeight(wx, wz, playerPos.y) + 0.09;
          this.splashState[idx] = wx;
          this.splashState[idx + 1] = wy;
          this.splashState[idx + 2] = wz;
          sPosArr[i * 3] = wx;
          sPosArr[i * 3 + 1] = wy;
          sPosArr[i * 3 + 2] = wz;
        }
        this.splashState[idx + 3] = ph;
        sPhaseArr[i] = ph;
      }
      sPosAttr.needsUpdate = true;
      sPhaseAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.bakedEnvRT?.dispose();
    this.bakedEnvRT = null;
    this.skyDome.geometry.dispose();
    this.skyDomeMat.dispose();
    this.rainLines.geometry.dispose();
    this.rainMat.dispose();
    this.splashPoints.geometry.dispose();
    this.splashMat.dispose();
    this.starPoints.geometry.dispose();
    (this.starPoints.material as THREE.Material).dispose();
  }
}
