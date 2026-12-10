import * as THREE from 'three';
import {
  Achievement,
  BiomeType,
  CareerLevel,
  RaceEvent,
  RoadSegment,
  SurfaceType,
  Vec2,
} from '../types/game';

export const WORLD_RADIUS = 1050;
export const WATER_LEVEL = 0.0;

// Smooth deterministic 2D noise helpers for terrain & biome sculpting
function hash2(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2(ix, iz);
  const b = hash2(ix + 1, iz);
  const c = hash2(ix, iz + 1);
  const d = hash2(ix + 1, iz + 1);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

export function fbm(x: number, z: number, octaves = 4): number {
  let value = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    value += amp * (valueNoise(x * freq, z * freq) * 2 - 1);
    freq *= 2.02;
    amp *= 0.5;
  }
  return value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function getBiomeAt(x: number, z: number): BiomeType {
  // Modern City: Expanded metropolis plateau
  if (x > 110 && x < 680 && z > -340 && z < 260) {
    return 'Modern City';
  }
  // Tropical Coast: Eastern & Southern shoreline
  if (x > 580 || z > 520 || (x > 360 && z > 240)) {
    return 'Tropical Coast';
  }
  // Mountain Region: North / North-West
  if (z < -240) {
    return 'Mountain Region';
  }
  // Desert Region: South-West
  if (x < -120 && z > 120) {
    return 'Desert Region';
  }
  return 'Countryside';
}

// Raw un-flattened biome terrain height
export function getRawTerrainHeight(x: number, z: number): number {
  const distFromCenter = Math.hypot(x, z);
  // Island coastal drop-off near edge
  const islandMask = 1 - smoothstep(WORLD_RADIUS - 160, WORLD_RADIUS + 40, distFromCenter);

  // Biome weights for smooth elevation transitions
  const cityW =
    (1 - smoothstep(195, 315, Math.abs(x - 375))) *
    (1 - smoothstep(225, 340, Math.abs(z + 30)));
  const mountainW = smoothstep(-160, -420, z) * (1 - smoothstep(320, 620, x));
  const desertW = smoothstep(-60, -240, x) * smoothstep(80, 260, z);
  const coastW = smoothstep(460, 680, x) + smoothstep(420, 660, z);

  // Base countryside rolling hills
  let h = 5.5 + fbm(x * 0.0028, z * 0.0028, 4) * 11.0;

  // Mountain Region: tall peaks & alpine ridges (North)
  const mNoise = Math.abs(fbm(x * 0.0032 + 4.1, z * 0.0032 - 2.3, 4));
  const mountainH = 14 + mNoise * 68 + smoothstep(-320, -720, z) * 28;
  h = h * (1 - mountainW) + mountainH * mountainW;

  // Scenic Coastal Headland Mountains visible ahead & west of Coastal Festival (keeping road corridor clear)
  const coastalRidgeW =
    (1 - smoothstep(140, 260, Math.abs(x - 450))) *
    (1 - smoothstep(130, 250, Math.abs(z - 330)));
  const southBayMountainW =
    (1 - smoothstep(180, 340, Math.abs(x - 460))) *
    smoothstep(635, 860, z);
  const scenicRidgeNoise = 0.55 + Math.abs(fbm(x * 0.0055 + 2.1, z * 0.0055 - 1.4, 3));
  h += coastalRidgeW * (48 * scenicRidgeNoise);
  h += southBayMountainW * (74 * scenicRidgeNoise);

  // Desert Region: undulating sand dunes & canyons
  const duneWave =
    Math.sin(x * 0.018 + z * 0.012) * 3.5 +
    fbm(x * 0.004 + 12.4, z * 0.004, 3) * 10;
  const desertH = 6.5 + duneWave;
  h = h * (1 - desertW) + desertH * desertW;

  // Modern City: flat urban plateau at y = 2.0
  h = h * (1 - cityW) + 2.0 * cityW;

  // Coast flattening toward beach
  const coastClamp = Math.min(1, coastW);
  h = h * (1 - coastClamp * 0.78) + 1.85 * (coastClamp * 0.78);

  // Eastern Tropical Cove: bring golden beach (x≈724..744) and turquoise ocean (x>746) right beside coastal highway
  if (x > 714 && z > -140 && z < 560) {
    const coveMask = smoothstep(-140, -10, z) * (1 - smoothstep(420, 560, z));
    const shoreDrop = smoothstep(716, 756, x);
    const coveDepth = 1.9 - shoreDrop * 4.8; // +1.9m road edge -> 0m waterline around x=734 -> -2.9m seabed
    h = h * (1 - coveMask * shoreDrop) + coveDepth * (coveMask * shoreDrop);
  }

  // Southern Bay water inlet outside the coastal curve
  if (z > 640 && x > 620) {
    const bayDrop = smoothstep(640, 720, z) * smoothstep(620, 700, x);
    h = h * (1 - bayDrop) + -3.2 * bayDrop;
  }

  // Mountain lake depression near (-140, -470) for waterfall pool
  const lakeDist = Math.hypot(x + 140, z + 470);
  if (lakeDist < 95) {
    const lakeFactor = 1 - smoothstep(45, 95, lakeDist);
    h = h * (1 - lakeFactor) + -1.8 * lakeFactor;
  }

  // Downtown Waterfront Lagoon basin in SW City Block (x: 254..356, z: 46..142) with raised Central Park Peninsula
  if (x > 250 && x < 360 && z > 42 && z < 146) {
    const basinW =
      (1 - smoothstep(32, 54, Math.abs(x - 305))) *
      (1 - smoothstep(30, 52, Math.abs(z - 94)));
    const penDist = Math.hypot((x - 332) * 0.9, (z - 102) * 0.85);
    const penRaise = 1 - smoothstep(14, 24, penDist);
    const lagoonFloor = -1.6;
    h = h * (1 - basinW * (1 - penRaise)) + lagoonFloor * (basinW * (1 - penRaise));
  }

  // Harbor channel cut on East side of City
  if (x > 520 && x < 640 && z > -260 && z < 260) {
    const chanW = 1 - smoothstep(28, 60, Math.abs(x - 580));
    h = h * (1 - chanW) + -2.2 * chanW;
  }

  // Apply island coast slope down into ocean
  const finalH = h * islandMask - (1 - islandMask) * 6.5;
  return finalH;
}

// Road network definitions
const RAW_ROADS: Array<{
  id: string;
  name: string;
  width: number;
  surface: 'asphalt' | 'dirt';
  closed: boolean;
  isBridge?: boolean;
  isTunnel?: boolean;
  points: Vec2[];
}> = [
  {
    id: 'horizon-highway',
    name: 'Horizon Grand Loop',
    width: 18,
    surface: 'asphalt',
    closed: true,
    points: [
      { x: 280, z: -220 }, // City North Gate
      { x: 480, z: -220 }, // City NE
      { x: 650, z: -120 }, // Coast North Bridge Approach
      { x: 710, z: 120 }, // Tropical Coast Boulevard
      { x: 660, z: 360 }, // Seaside Town
      { x: 520, z: 560 }, // Southern Bay
      { x: 240, z: 620 }, // South Coast Straight
      { x: -120, z: 580 }, // Desert East Highway
      { x: -460, z: 520 }, // Desert Canyon Straight
      { x: -640, z: 260 }, // Desert West Bend
      { x: -620, z: -60 }, // Countryside West
      { x: -480, z: -240 }, // Countryside North
      { x: -200, z: -260 }, // Mountain Foothills
      { x: 60, z: -240 }, // City Tunnel Approach
    ],
  },
  {
    id: 'city-ave-ew',
    name: 'Apex Central Boulevard',
    width: 16,
    surface: 'asphalt',
    closed: false,
    isBridge: true,
    points: [
      { x: 140, z: 20 },
      { x: 300, z: 20 },
      { x: 460, z: 20 },
      { x: 580, z: 20 }, // Bridge over Harbor Channel
      { x: 700, z: 40 },
    ],
  },
  {
    id: 'city-ave-ns',
    name: 'Skyline North-South Ave',
    width: 15,
    surface: 'asphalt',
    closed: false,
    points: [
      { x: 380, z: -220 },
      { x: 380, z: -80 },
      { x: 380, z: 20 },
      { x: 380, z: 180 },
      { x: 380, z: 380 },
      { x: 360, z: 605 },
    ],
  },
  {
    id: 'mountain-switchback',
    name: 'Serpent Pass Mountain Road',
    width: 13,
    surface: 'asphalt',
    closed: false,
    points: [
      { x: -200, z: -260 },
      { x: -320, z: -360 },
      { x: -480, z: -420 },
      { x: -560, z: -540 },
      { x: -400, z: -630 },
      { x: -240, z: -550 }, // Scenic Overlook
      { x: -80, z: -590 },
      { x: 60, z: -470 },
      { x: 220, z: -350 },
      { x: 280, z: -220 },
    ],
  },
  {
    id: 'countryside-dirt-trail',
    name: 'Meadow Rally Trail',
    width: 11,
    surface: 'dirt',
    closed: false,
    points: [
      { x: -610, z: -40 },
      { x: -420, z: -10 },
      { x: -240, z: -70 },
      { x: -80, z: 10 },
      { x: 40, z: 120 },
      { x: 160, z: 20 },
    ],
  },
  {
    id: 'desert-dune-run',
    name: 'Red Rock Baja Trail',
    width: 12,
    surface: 'dirt',
    closed: false,
    points: [
      { x: -630, z: 250 },
      { x: -460, z: 240 },
      { x: -310, z: 340 },
      { x: -180, z: 420 },
      { x: -120, z: 580 },
    ],
  },
  {
    id: 'city-ring-loop',
    name: 'Downtown Grand Boulevard Ring',
    width: 15,
    surface: 'asphalt',
    closed: true,
    points: [
      { x: 251, z: -155 },
      { x: 380, z: -155 },
      { x: 495, z: -155 },
      { x: 495, z: -65 },
      { x: 495, z: 20 },
      { x: 495, z: 165 },
      { x: 380, z: 165 },
      { x: 230, z: 165 },
      { x: 230, z: 20 },
      { x: 230, z: -134 },
      { x: 245, z: -140 },
    ],
  },
  {
    id: 'city-west-industrial',
    name: 'Metro West & Industrial Avenue',
    width: 14,
    surface: 'asphalt',
    closed: false,
    points: [
      { x: 155, z: -235 },
      { x: 155, z: -155 },
      { x: 155, z: -55 },
      { x: 155, z: 20 },
      { x: 155, z: 165 },
      { x: 230, z: 165 },
    ],
  },
  {
    id: 'city-roundabout',
    name: 'Metro North Grand Roundabout',
    width: 11,
    surface: 'asphalt',
    closed: true,
    points: [
      { x: 230, z: -176 },
      { x: 245, z: -170 },
      { x: 251, z: -155 },
      { x: 245, z: -140 },
      { x: 230, z: -134 },
      { x: 215, z: -140 },
      { x: 209, z: -155 },
      { x: 215, z: -170 },
    ],
  },
  {
    id: 'city-flyover',
    name: 'Skyline Express Flyover',
    width: 13,
    surface: 'asphalt',
    closed: false,
    isBridge: true,
    points: [
      { x: 105, z: -90 },
      { x: 165, z: -90 },
      { x: 230, z: -90 },
      { x: 380, z: -90 },
      { x: 495, z: -90 },
      { x: 585, z: -92 },
      { x: 642, z: -115 },
    ],
  },
];

export interface SampledRoadPoint {
  x: number;
  y: number;
  z: number;
  tx: number;
  tz: number;
}

export interface CompiledRoad extends RoadSegment {
  samples: SampledRoadPoint[];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

// Compile smooth Catmull-Rom road splines + compute target road elevation
function compileRoads(): CompiledRoad[] {
  const compiled: CompiledRoad[] = [];

  for (const r of RAW_ROADS) {
    const vecs = r.points.map((p) => new THREE.Vector3(p.x, 0, p.z));
    const curve = new THREE.CatmullRomCurve3(vecs, r.closed, 'catmullrom', 0.45);
    const sampleCount = r.closed ? (r.id === 'city-roundabout' ? 48 : 260) : 120;
    const rawSamples: Array<{ x: number; y: number; z: number; tx: number; tz: number }> = [];

    for (let i = 0; i <= sampleCount; i++) {
      const t = r.closed ? (i / sampleCount) % 1 : i / sampleCount;
      const pt = curve.getPointAt(t);
      const tan = curve.getTangentAt(t);
      let baseH = getRawTerrainHeight(pt.x, pt.z);
      // Keep bridges and coastal roads safely above water level
      if (r.id === 'city-ave-ew' && pt.x > 500 && pt.x < 650) {
        baseH = 6.2;
      } else if (r.id === 'city-flyover') {
        // Ramp smoothly from ground (2.2m) at x<125 up to elevated viaduct (10.5m) over x=195..535, back down by x>625
        const rampUp = smoothstep(115, 195, pt.x);
        const rampDown = 1 - smoothstep(535, 625, pt.x);
        const deckSpan = rampUp * rampDown;
        baseH = Math.max(2.2, baseH) * (1 - deckSpan) + 10.5 * deckSpan;
      } else if (baseH < 2.2) {
        baseH = 2.2;
      }
      rawSamples.push({
        x: pt.x,
        y: baseH,
        z: pt.z,
        tx: tan.x,
        tz: tan.z,
      });
    }

    // Smooth elevation along road samples (moving average) so climbs are ultra-smooth
    const smoothedY = rawSamples.map((_, idx) => {
      let sum = 0;
      let count = 0;
      const window = 5;
      for (let k = -window; k <= window; k++) {
        let j = idx + k;
        if (r.closed) {
          j = (j + rawSamples.length) % rawSamples.length;
        } else {
          j = Math.max(0, Math.min(rawSamples.length - 1, j));
        }
        sum += rawSamples[j].y;
        count++;
      }
      return sum / count;
    });

    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    const samples: SampledRoadPoint[] = rawSamples.map((s, idx) => {
      if (s.x < minX) minX = s.x;
      if (s.x > maxX) maxX = s.x;
      if (s.z < minZ) minZ = s.z;
      if (s.z > maxZ) maxZ = s.z;
      return {
        x: s.x,
        y: smoothedY[idx],
        z: s.z,
        tx: s.tx,
        tz: s.tz,
      };
    });

    compiled.push({
      ...r,
      samples,
      minX: minX - r.width * 2,
      maxX: maxX + r.width * 2,
      minZ: minZ - r.width * 2,
      maxZ: maxZ + r.width * 2,
    });
  }

  return compiled;
}

export const COMPILED_ROADS: CompiledRoad[] = compileRoads();

export interface RoadQueryResult {
  dist: number;
  road: CompiledRoad;
  roadY: number;
  tx: number;
  tz: number;
}

export function getNearestRoadInfo(
  x: number,
  z: number,
  includeFlyover = false,
): RoadQueryResult | null {
  let bestDist = Infinity;
  let bestRoad: CompiledRoad | null = null;
  let bestY = 0;
  let bestTx = 0;
  let bestTz = 1;

  for (let r = 0; r < COMPILED_ROADS.length; r++) {
    const road = COMPILED_ROADS[r];
    if (!includeFlyover && road.id === 'city-flyover') continue;
    if (x < road.minX || x > road.maxX || z < road.minZ || z > road.maxZ) {
      continue;
    }
    const samples = road.samples;
    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i];
      const b = samples[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const apx = x - a.x;
      const apz = z - a.z;
      const abLenSq = abx * abx + abz * abz;
      const t = abLenSq > 0.0001 ? Math.max(0, Math.min(1, (apx * abx + apz * abz) / abLenSq)) : 0;
      const cx = a.x + abx * t;
      const cz = a.z + abz * t;
      const dx = x - cx;
      const dz = z - cz;
      const d = Math.hypot(dx, dz);
      if (d < bestDist) {
        bestDist = d;
        bestRoad = road;
        bestY = a.y + (b.y - a.y) * t;
        bestTx = a.tx + (b.tx - a.tx) * t;
        bestTz = a.tz + (b.tz - a.tz) * t;
      }
    }
  }

  if (!bestRoad) return null;
  return { dist: bestDist, road: bestRoad, roadY: bestY, tx: bestTx, tz: bestTz };
}

function getRoadSampleHeight(road: CompiledRoad, x: number, z: number): { dist: number; y: number } {
  let bestDist = Infinity;
  let bestY = 0;
  const samples = road.samples;
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    const abx = b.x - a.x;
    const abz = b.z - a.z;
    const abLenSq = abx * abx + abz * abz;
    const t = abLenSq > 0.0001 ? Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / abLenSq)) : 0;
    const d = Math.hypot(x - (a.x + abx * t), z - (a.z + abz * t));
    if (d < bestDist) {
      bestDist = d;
      bestY = a.y + (b.y - a.y) * t;
    }
  }
  return { dist: bestDist, y: bestY };
}

// Final unified ground terrain height (carves ground roads smoothly into terrain; ignores elevated flyover deck)
export function getTerrainHeight(x: number, z: number): number {
  const raw = getRawTerrainHeight(x, z);
  const roadInfo = getNearestRoadInfo(x, z, false);
  if (!roadInfo) return raw;

  const halfW = roadInfo.road.width * 0.55;
  const blendW = roadInfo.road.width * 1.35;

  // Special case: Harbor bridge — keep channel water deep underneath!
  if (
    roadInfo.road.id === 'city-ave-ew' &&
    x > 535 &&
    x < 625 &&
    Math.abs(z - 20) < 25
  ) {
    if (roadInfo.dist < halfW + 1.5) {
      return roadInfo.roadY;
    }
    return raw;
  }

  if (roadInfo.dist <= halfW) {
    return roadInfo.roadY;
  }
  if (roadInfo.dist < blendW) {
    const t = smoothstep(halfW, blendW, roadInfo.dist);
    return roadInfo.roadY * (1 - t) + raw * t;
  }
  return raw;
}

// Vehicle-aware surface height supporting both driving under AND over the elevated Skyline Express Flyover
export function getDriveHeight(x: number, z: number, currentY?: number): number {
  const groundY = getTerrainHeight(x, z);
  const flyRoad = COMPILED_ROADS.find((r) => r.id === 'city-flyover');
  if (flyRoad && x >= flyRoad.minX && x <= flyRoad.maxX && z >= flyRoad.minZ && z <= flyRoad.maxZ) {
    const sample = getRoadSampleHeight(flyRoad, x, z);
    if (sample.dist <= flyRoad.width * 0.55) {
      if (currentY === undefined) {
        return sample.y;
      }
      // Lock onto ramp when low near entry/exit OR stay on top deck when already elevated
      if (currentY >= sample.y - 2.6 || sample.y - groundY < 1.35) {
        return Math.max(groundY, sample.y);
      }
    }
  }
  return groundY;
}

export function getSurfaceAt(x: number, z: number, currentY?: number): SurfaceType {
  const roadInfo = getNearestRoadInfo(x, z, true);
  if (roadInfo && roadInfo.dist <= roadInfo.road.width * 0.54) {
    if (roadInfo.road.id === 'city-flyover' && currentY !== undefined && currentY < roadInfo.roadY - 2.6) {
      const groundRoad = getNearestRoadInfo(x, z, false);
      if (groundRoad && groundRoad.dist <= groundRoad.road.width * 0.54) {
        return groundRoad.road.surface;
      }
    } else {
      return roadInfo.road.surface;
    }
  }
  const h = getRawTerrainHeight(x, z);
  if (h <= WATER_LEVEL + 0.15) {
    return 'water';
  }
  const biome = getBiomeAt(x, z);
  if (biome === 'Desert Region' || biome === 'Tropical Coast') {
    return 'sand';
  }
  return 'grass';
}

export interface Landmark {
  id: string;
  name: string;
  biome: BiomeType;
  pos: Vec2;
  description: string;
}

export const LANDMARKS: Landmark[] = [
  {
    id: 'skyline-plaza',
    name: 'Horizon Spire & Luxury Boulevard',
    biome: 'Modern City',
    pos: { x: 438, z: 20 },
    description: 'Palm-lined luxury boulevard beneath the soaring Horizon Spire supertall.',
  },
  {
    id: 'fountain-lagoon',
    name: 'Downtown Fountain Lagoon & Park',
    biome: 'Modern City',
    pos: { x: 332, z: 20 },
    description: 'Turquoise waterfront basin with dancing fountain jets and green park.',
  },
  {
    id: 'galleria-mall',
    name: 'Horizon Galleria & Dealership',
    biome: 'Modern City',
    pos: { x: 305, z: -155 },
    description: 'Luxury shopping mall, exotic supercar showroom, and multi-level garage.',
  },
  {
    id: 'harbor-bridge',
    name: 'Azure Harbor Bridge',
    biome: 'Tropical Coast',
    pos: { x: 580, z: 20 },
    description: 'Elevated coastal span crossing the turquoise harbor channel.',
  },
  {
    id: 'serpent-overlook',
    name: 'Serpent Pass Overlook',
    biome: 'Mountain Region',
    pos: { x: -240, z: -550 },
    description: 'High-altitude summit viewpoint overlooking the entire island.',
  },
  {
    id: 'cascade-falls',
    name: 'Alpine Cascade Falls',
    biome: 'Mountain Region',
    pos: { x: -140, z: -470 },
    description: 'Glacial mountain waterfall feeding into a crystal alpine basin.',
  },
  {
    id: 'red-rock-dunes',
    name: 'Red Rock Dune Pass',
    biome: 'Desert Region',
    pos: { x: -380, z: 360 },
    description: 'Golden sand dunes flanked by towering sandstone mesas.',
  },
  {
    id: 'meadow-farmstead',
    name: 'Emerald Meadow Farm',
    biome: 'Countryside',
    pos: { x: -320, z: -60 },
    description: 'Rolling countryside farmlands and historic timber barns.',
  },
];

// Open-World Race Events, Drift Zones, Speed Traps, Time Trials
export const RACE_EVENTS: RaceEvent[] = [
  {
    id: 'city-street-gp',
    title: 'Neon Metro Street Sprint',
    type: 'Street Race',
    biome: 'Modern City',
    description: 'High-speed urban street race weaving through skyscrapers and the Harbor Bridge.',
    startPos: { x: 380, z: -180 },
    startYaw: Math.PI,
    checkpoints: [
      { x: 380, z: -80 },
      { x: 380, z: 20 },
      { x: 580, z: 20 },
      { x: 700, z: 120 },
      { x: 660, z: 360 },
      { x: 380, z: 380 },
      { x: 380, z: 180 },
    ],
    laps: 2,
    opponents: 5,
    rewardCredits: 22000,
    rewardXp: 450,
    surface: 'asphalt',
  },
  {
    id: 'horizon-grand-circuit',
    title: 'Horizon Island Grand Loop',
    type: 'Circuit Race',
    biome: 'Tropical Coast',
    description: 'Full-island endurance race connecting all 5 biomes on the Grand Highway.',
    startPos: { x: 280, z: -220 },
    startYaw: Math.PI / 2,
    checkpoints: [
      { x: 650, z: -120 },
      { x: 710, z: 120 },
      { x: 520, z: 560 },
      { x: 240, z: 620 },
      { x: -120, z: 580 },
      { x: -460, z: 520 },
      { x: -640, z: 260 },
      { x: -620, z: -60 },
      { x: -480, z: -240 },
      { x: -200, z: -260 },
      { x: 60, z: -240 },
    ],
    laps: 1,
    opponents: 5,
    rewardCredits: 45000,
    rewardXp: 900,
    surface: 'asphalt',
  },
  {
    id: 'coastal-highway-run',
    title: 'Coastal Racing Festival Sprint',
    type: 'Highway Race',
    biome: 'Tropical Coast',
    description: 'Flat-out coastal festival sprint past grandstands, beaches, and palms into the southern bay.',
    startPos: { x: 702, z: 45 },
    startYaw: Math.PI,
    checkpoints: [
      { x: 690, z: 278 },
      { x: 658, z: 395 },
      { x: 520, z: 560 },
      { x: 240, z: 620 },
      { x: -120, z: 580 },
      { x: -460, z: 520 },
    ],
    laps: 2,
    opponents: 7,
    rewardCredits: 28000,
    rewardXp: 550,
    surface: 'asphalt',
  },
  {
    id: 'serpent-mountain-attack',
    title: 'Serpent Pass Time Attack',
    type: 'Time Trial',
    biome: 'Mountain Region',
    description: 'Beat the 75-second benchmark climbing hairpin switchbacks to the mountain summit.',
    startPos: { x: -200, z: -260 },
    startYaw: -0.75,
    checkpoints: [
      { x: -320, z: -360 },
      { x: -480, z: -420 },
      { x: -560, z: -540 },
      { x: -400, z: -630 },
      { x: -240, z: -550 },
      { x: -80, z: -590 },
      { x: 60, z: -470 },
      { x: 220, z: -350 },
    ],
    laps: 1,
    opponents: 0,
    targetValue: 75,
    rewardCredits: 24000,
    rewardXp: 500,
    surface: 'asphalt',
  },
  {
    id: 'dune-raider-baja',
    title: 'Red Rock Baja Scramble',
    type: 'Off-Road Race',
    biome: 'Desert Region',
    description: 'Dust-flying off-road duel across desert dunes, mesas, and canyon trails.',
    startPos: { x: -630, z: 250 },
    startYaw: Math.PI / 2,
    checkpoints: [
      { x: -460, z: 240 },
      { x: -310, z: 340 },
      { x: -180, z: 420 },
      { x: -120, z: 580 },
      { x: -460, z: 520 },
      { x: -640, z: 260 },
    ],
    laps: 2,
    opponents: 4,
    rewardCredits: 26000,
    rewardXp: 520,
    surface: 'dirt',
  },
  {
    id: 'meadow-rally-stage',
    title: 'Countryside Rally Cross',
    type: 'Off-Road Race',
    biome: 'Countryside',
    description: 'Technical gravel & dirt rally stage through farms, forests, and rolling pastures.',
    startPos: { x: -610, z: -40 },
    startYaw: Math.PI / 2,
    checkpoints: [
      { x: -420, z: -10 },
      { x: -240, z: -70 },
      { x: -80, z: 10 },
      { x: 40, z: 120 },
      { x: 160, z: 20 },
    ],
    laps: 2,
    opponents: 4,
    rewardCredits: 20000,
    rewardXp: 420,
    surface: 'dirt',
  },
  {
    id: 'serpent-drift-zone',
    title: 'Serpent Summit Drift Zone',
    type: 'Drift Zone',
    biome: 'Mountain Region',
    description: 'Link massive high-angle powerslides through the alpine switchbacks. Target: 12,000 pts.',
    startPos: { x: -460, z: -430 },
    startYaw: -0.6,
    checkpoints: [
      { x: -560, z: -540 },
      { x: -400, z: -630 },
      { x: -240, z: -550 },
    ],
    laps: 1,
    opponents: 0,
    targetValue: 12000,
    rewardCredits: 18000,
    rewardXp: 380,
    surface: 'asphalt',
  },
  {
    id: 'city-plaza-drift',
    title: 'Downtown Plaza Drift',
    type: 'Drift Zone',
    biome: 'Modern City',
    description: 'Shred tires through wide city boulevards and corners. Target: 10,000 pts.',
    startPos: { x: 240, z: 20 },
    startYaw: Math.PI / 2,
    checkpoints: [
      { x: 380, z: 20 },
      { x: 380, z: 180 },
      { x: 380, z: 340 },
    ],
    laps: 1,
    opponents: 0,
    targetValue: 10000,
    rewardCredits: 16000,
    rewardXp: 340,
    surface: 'asphalt',
  },
  {
    id: 'coastal-speed-trap',
    title: 'Southern Bay Speed Trap',
    type: 'Speed Trap',
    biome: 'Tropical Coast',
    description: 'Unleash nitro down the waterfront straightaway. Target: 270 km/h.',
    startPos: { x: 420, z: 590 },
    startYaw: -Math.PI / 2,
    checkpoints: [
      { x: 240, z: 620 },
      { x: 40, z: 600 },
    ],
    laps: 1,
    opponents: 0,
    targetValue: 270,
    rewardCredits: 15000,
    rewardXp: 300,
    surface: 'asphalt',
  },
  {
    id: 'desert-speed-trap',
    title: 'Desert Straight Speed Trap',
    type: 'Speed Trap',
    biome: 'Desert Region',
    description: 'Push your top speed past 310 km/h across the open desert highway.',
    startPos: { x: -160, z: 575 },
    startYaw: -Math.PI / 2,
    checkpoints: [
      { x: -320, z: 550 },
      { x: -480, z: 515 },
    ],
    laps: 1,
    opponents: 0,
    targetValue: 310,
    rewardCredits: 18000,
    rewardXp: 360,
    surface: 'asphalt',
  },
];

export const ACHIEVEMENTS: Achievement[] = [
  {
    id: 'first-drive',
    title: 'Horizon Debut',
    description: 'Take your first drive into the open world of Extreme Horizon.',
    rewardCredits: 5000,
    unlocked: false,
  },
  {
    id: 'speed-demon-300',
    title: 'Triple Ton',
    description: 'Reach 300 km/h in any vehicle.',
    rewardCredits: 15000,
    unlocked: false,
  },
  {
    id: 'world-explorer',
    title: 'Island Explorer',
    description: 'Drive through all 5 biomes: City, Coast, Mountains, Desert, Countryside.',
    rewardCredits: 25000,
    unlocked: false,
  },
  {
    id: 'first-win',
    title: 'Checkered Glory',
    description: 'Win your first race event.',
    rewardCredits: 15000,
    unlocked: false,
  },
  {
    id: 'drift-king',
    title: 'Sideways Artist',
    description: 'Score over 10,000 points in a Drift Zone.',
    rewardCredits: 18000,
    unlocked: false,
  },
  {
    id: 'tuner-pro',
    title: 'Master Mechanic',
    description: 'Install an upgrade or customize paint in the 3D Garage.',
    rewardCredits: 10000,
    unlocked: false,
  },
  {
    id: 'collector-5',
    title: 'Dream Garage',
    description: 'Own at least 5 vehicles in your collection.',
    rewardCredits: 30000,
    unlocked: false,
  },
];

export const CAREER_LEVELS: CareerLevel[] = [
  {
    levelNumber: 1,
    id: 'level-1',
    title: 'Horizon Welcome Sprint',
    subtitle: 'Prove your pace along the sunny Tropical Coast Festival highway.',
    event: {
      ...RACE_EVENTS[2],
      id: 'career-lvl-1',
      title: 'Level 1: Coastal Qualifier',
      laps: 1,
      opponents: 3,
      rewardCredits: 18000,
      rewardXp: 350,
    },
    star1Hint: 'Finish the race',
    star2Hint: 'Top 2 Finish',
    star3Hint: '1st Place Victory',
    unlockBonusCredits: 8000,
  },
  {
    levelNumber: 2,
    id: 'level-2',
    title: 'Bayfront Nitro Run',
    subtitle: 'Trigger N2O down the ocean straight to smash the speed trap.',
    event: {
      ...RACE_EVENTS[8],
      id: 'career-lvl-2',
      title: 'Level 2: Coastal Speed Trap',
      targetValue: 255,
      rewardCredits: 20000,
      rewardXp: 400,
    },
    star1Hint: 'Reach 220 km/h',
    star2Hint: 'Reach 240 km/h',
    star3Hint: 'Hit 255+ km/h',
    unlockBonusCredits: 10000,
  },
  {
    levelNumber: 3,
    id: 'level-3',
    title: 'Skyline Street Clash',
    subtitle: 'Weave through skyscrapers and cross Azure Harbor Bridge at full throttle.',
    event: {
      ...RACE_EVENTS[0],
      id: 'career-lvl-3',
      title: 'Level 3: Metro Street Sprint',
      laps: 2,
      opponents: 5,
      rewardCredits: 26000,
      rewardXp: 500,
    },
    star1Hint: 'Finish the race',
    star2Hint: 'Top 3 Podium',
    star3Hint: '1st Place Victory',
    unlockBonusCredits: 12000,
  },
  {
    levelNumber: 4,
    id: 'level-4',
    title: 'Downtown Drift Challenge',
    subtitle: 'Switch to Drift Mode or tap Handbrake through city intersections.',
    event: {
      ...RACE_EVENTS[7],
      id: 'career-lvl-4',
      title: 'Level 4: City Drift Mastery',
      targetValue: 8500,
      rewardCredits: 24000,
      rewardXp: 480,
    },
    star1Hint: 'Score 4,000 pts',
    star2Hint: 'Score 6,500 pts',
    star3Hint: 'Score 8,500+ pts',
    unlockBonusCredits: 12000,
  },
  {
    levelNumber: 5,
    id: 'level-5',
    title: 'Emerald Meadow Rally',
    subtitle: 'Master dirt & gravel traction through countryside farmlands.',
    event: {
      ...RACE_EVENTS[5],
      id: 'career-lvl-5',
      title: 'Level 5: Countryside Rally',
      laps: 2,
      opponents: 4,
      rewardCredits: 28000,
      rewardXp: 550,
    },
    star1Hint: 'Finish the stage',
    star2Hint: 'Top 2 Finish',
    star3Hint: '1st Place Victory',
    unlockBonusCredits: 14000,
  },
  {
    levelNumber: 6,
    id: 'level-6',
    title: 'Serpent Pass Summit Attack',
    subtitle: 'Climb steep mountain switchbacks against the clock.',
    event: {
      ...RACE_EVENTS[3],
      id: 'career-lvl-6',
      title: 'Level 6: Mountain Time Attack',
      targetValue: 78,
      rewardCredits: 32000,
      rewardXp: 620,
    },
    star1Hint: 'Under 95s',
    star2Hint: 'Under 85s',
    star3Hint: 'Under 78s Gold',
    unlockBonusCredits: 16000,
  },
  {
    levelNumber: 7,
    id: 'level-7',
    title: 'Alpine Switchback Drift',
    subtitle: 'Link high-speed mountain hairpins for massive drift combos.',
    event: {
      ...RACE_EVENTS[6],
      id: 'career-lvl-7',
      title: 'Level 7: Alpine Drift Trial',
      targetValue: 12000,
      rewardCredits: 34000,
      rewardXp: 650,
    },
    star1Hint: 'Score 6,000 pts',
    star2Hint: 'Score 9,500 pts',
    star3Hint: 'Score 12,000+ pts',
    unlockBonusCredits: 18000,
  },
  {
    levelNumber: 8,
    id: 'level-8',
    title: 'Red Rock Baja Scramble',
    subtitle: 'Conquer towering sandstone mesas and desert dunes off-road.',
    event: {
      ...RACE_EVENTS[4],
      id: 'career-lvl-8',
      title: 'Level 8: Baja Off-Road Duel',
      laps: 2,
      opponents: 5,
      rewardCredits: 38000,
      rewardXp: 720,
    },
    star1Hint: 'Finish the race',
    star2Hint: 'Top 2 Finish',
    star3Hint: '1st Place Victory',
    unlockBonusCredits: 20000,
  },
  {
    levelNumber: 9,
    id: 'level-9',
    title: 'Desert Hyper-Velocity',
    subtitle: 'Push your upgraded hypercar beyond 310 km/h across the desert straight.',
    event: {
      ...RACE_EVENTS[9],
      id: 'career-lvl-9',
      title: 'Level 9: Desert Speed Record',
      targetValue: 310,
      rewardCredits: 42000,
      rewardXp: 800,
    },
    star1Hint: 'Reach 265 km/h',
    star2Hint: 'Reach 290 km/h',
    star3Hint: 'Hit 310+ km/h',
    unlockBonusCredits: 25000,
  },
  {
    levelNumber: 10,
    id: 'level-10',
    title: 'HORIZON GRAND FINALE',
    subtitle: 'Ultimate full-island championship across all 5 biomes against elite racers!',
    event: {
      ...RACE_EVENTS[1],
      id: 'career-lvl-10',
      title: 'Level 10: Horizon Grand Finale',
      laps: 1,
      opponents: 7,
      rewardCredits: 100000,
      rewardXp: 1500,
    },
    star1Hint: 'Finish Championship',
    star2Hint: 'Top 3 Podium',
    star3Hint: 'Champion 1st Place',
    unlockBonusCredits: 50000,
  },
];

