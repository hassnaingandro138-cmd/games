import * as THREE from 'three';
import {
  COMPILED_ROADS,
  SampledRoadPoint,
  getDriveHeight,
} from '../data/worldData';
import { AIDifficulty, RaceEvent } from '../types/game';
import { buildCompactCarMesh } from './VehicleBuilder';

interface TrafficCar {
  mesh: THREE.Group;
  roadSamples: SampledRoadPoint[];
  closed: boolean;
  sampleIndex: number;
  t: number;
  speedMs: number;
  laneOffset: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface AIRacer {
  name: string;
  vehicleName: string;
  mesh: THREE.Group;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speedMs: number;
  targetSpeedMs: number;
  checkpointIdx: number;
  lap: number;
  laneOffset: number;
  finished: boolean;
  finishTimeSec: number;
}

const TRAFFIC_COLORS = [
  '#e2e8f0',
  '#334155',
  '#1d4ed8',
  '#dc2626',
  '#0f766e',
  '#ca8a04',
  '#475569',
];

const AI_NAMES = [
  { name: 'Elena Vance', vehicle: 'Kestrel Apex R', color: '#2563EB' },
  { name: 'Mateo Silva', vehicle: 'Carbon V8 GT', color: '#1E293B' },
  { name: 'Kenji Sato', vehicle: 'Solaris V10', color: '#FACC15' },
  { name: 'Marcus Cole', vehicle: 'Outlaw Boss 429', color: '#0EA5E9' },
  { name: 'Sofia Lind', vehicle: 'Nebula 760S', color: '#10B981' },
  { name: 'Liam Mercer', vehicle: 'Valkyrie GT', color: '#F97316' },
  { name: 'Aria Chen', vehicle: 'Zephyr RS', color: '#EC4899' },
];

export class TrafficAndAIManager {
  private group = new THREE.Group();
  private trafficCars: TrafficCar[] = [];
  public aiRacers: AIRacer[] = [];
  private contactShadowMap: THREE.Texture;

  constructor(scene: THREE.Scene, contactShadowMap: THREE.Texture) {
    this.contactShadowMap = contactShadowMap;
    scene.add(this.group);
    this.spawnTraffic();
  }

  private spawnTraffic(): void {
    const byId = (id: string) => COMPILED_ROADS.find((r) => r.id === id);
    const highway = byId('horizon-highway');
    const cityEW = byId('city-ave-ew');
    const cityNS = byId('city-ave-ns');
    const cityRing = byId('city-ring-loop');
    const cityFly = byId('city-flyover');
    const cityWest = byId('city-west-industrial');

    const configs = [
      highway ? { road: highway, count: 7, cityMix: false } : null,
      cityEW ? { road: cityEW, count: 2, cityMix: true } : null,
      cityNS ? { road: cityNS, count: 2, cityMix: true } : null,
      cityRing ? { road: cityRing, count: 4, cityMix: true } : null,
      cityFly ? { road: cityFly, count: 2, cityMix: true } : null,
      cityWest ? { road: cityWest, count: 1, cityMix: true } : null,
    ].filter((c): c is NonNullable<typeof c> => c !== null);

    const cityPalette: Array<'taxi' | 'bus' | 'truck' | 'luxury_supercar' | 'suv' | 'sedan'> = [
      'taxi',
      'sedan',
      'luxury_supercar',
      'bus',
      'suv',
      'truck',
      'taxi',
      'luxury_supercar',
    ];

    let colorIdx = 0;
    for (const cfg of configs) {
      for (let i = 0; i < cfg.count; i++) {
        const style = cfg.cityMix
          ? cityPalette[(i + colorIdx) % cityPalette.length]
          : i % 5 === 0
            ? 'truck'
            : i % 3 === 0
              ? 'suv'
              : 'sedan';
        const mesh = buildCompactCarMesh(
          TRAFFIC_COLORS[colorIdx % TRAFFIC_COLORS.length],
          style,
          this.contactShadowMap,
          colorIdx,
        );
        colorIdx++;
        this.group.add(mesh);

        const idx = Math.floor((i / cfg.count) * (cfg.road.samples.length - 2));
        const s = cfg.road.samples[idx];
        const laneOffset = i % 2 === 0 ? 3.6 : -3.6;
        const baseSpeed =
          style === 'bus' || style === 'truck'
            ? 10.5
            : style === 'luxury_supercar'
              ? 18.5
              : 13.5 + (i % 4) * 2.0;
        this.trafficCars.push({
          mesh,
          roadSamples: cfg.road.samples,
          closed: cfg.road.closed,
          sampleIndex: idx,
          t: 0,
          speedMs: baseSpeed,
          laneOffset,
          x: s.x,
          y: s.y,
          z: s.z,
          yaw: Math.atan2(-s.tx, -s.tz),
        });
      }
    }
  }

  public spawnRaceOpponents(event: RaceEvent, difficulty: AIDifficulty): void {
    this.clearRaceOpponents();
    if (event.opponents <= 0) return;

    const diffMult =
      difficulty === 'Easy'
        ? 0.72
        : difficulty === 'Medium'
          ? 0.86
          : difficulty === 'Hard'
            ? 0.96
            : 1.05;

    const fwdX = -Math.sin(event.startYaw);
    const fwdZ = -Math.cos(event.startYaw);
    const rightX = Math.cos(event.startYaw);
    const rightZ = -Math.sin(event.startYaw);

    const count = Math.min(event.opponents, AI_NAMES.length);
    for (let i = 0; i < count; i++) {
      const info = AI_NAMES[i];
      const mesh = buildCompactCarMesh(info.color, 'racer', this.contactShadowMap, i);
      this.group.add(mesh);

      // First 3 rivals start staggered ahead (Blue left, Dark right, Yellow center-ahead);
      // remaining rivals start behind so player opens in mid-pack (e.g. 4/8)
      let fwdOffset: number;
      let sideOffset: number;
      if (i === 0) {
        fwdOffset = 14;
        sideOffset = -4.2;
      } else if (i === 1) {
        fwdOffset = 20;
        sideOffset = 4.0;
      } else if (i === 2) {
        fwdOffset = 32;
        sideOffset = -1.2;
      } else {
        const backIdx = i - 3;
        fwdOffset = -9 - Math.floor(backIdx / 2) * 8;
        sideOffset = backIdx % 2 === 0 ? -3.8 : 3.8;
      }

      const sx = event.startPos.x + fwdX * fwdOffset + rightX * sideOffset;
      const sz = event.startPos.z + fwdZ * fwdOffset + rightZ * sideOffset;
      const sy = getDriveHeight(sx, sz) + 0.08;

      mesh.position.set(sx, sy, sz);
      mesh.rotation.y = event.startYaw;

      this.aiRacers.push({
        name: info.name,
        vehicleName: info.vehicle,
        mesh,
        x: sx,
        y: sy,
        z: sz,
        yaw: event.startYaw,
        speedMs: 0,
        targetSpeedMs: (53 + (i % 3) * 4) * diffMult,
        checkpointIdx: 0,
        lap: 1,
        laneOffset: (i - 2) * 1.4,
        finished: false,
        finishTimeSec: 0,
      });
    }
  }

  public clearRaceOpponents(): void {
    for (const r of this.aiRacers) {
      this.group.remove(r.mesh);
    }
    this.aiRacers = [];
  }

  public updateTraffic(
    dt: number,
    playerX: number,
    playerZ: number,
    playerVel: THREE.Vector3,
    hideForRace: boolean,
  ): Array<{ x: number; z: number }> {
    const dots: Array<{ x: number; z: number }> = [];

    for (let i = 0; i < this.trafficCars.length; i++) {
      const car = this.trafficCars[i];
      car.mesh.visible = !hideForRace;
      if (hideForRace) continue;

      const samples = car.roadSamples;
      const len = samples.length;
      const dir = car.laneOffset > 0 ? 1 : -1;

      const cur = samples[car.sampleIndex];
      const nextIdx = car.closed
        ? (car.sampleIndex + dir + len) % len
        : Math.max(0, Math.min(len - 1, car.sampleIndex + dir));
      const nxt = samples[nextIdx];

      const segDist = Math.max(0.5, Math.hypot(nxt.x - cur.x, nxt.z - cur.z));

      // Yield if close to player or another traffic vehicle at the same elevation
      const dPlayer = Math.hypot(car.x - playerX, car.z - playerZ);
      let activeSpeed = dPlayer < 14 ? car.speedMs * 0.25 : car.speedMs;
      for (let j = 0; j < this.trafficCars.length; j++) {
        if (i === j) continue;
        const other = this.trafficCars[j];
        if (Math.abs(other.y - car.y) > 3.5) continue;
        const dOther = Math.hypot(other.x - car.x, other.z - car.z);
        if (dOther < 10.5 && j < i) {
          activeSpeed = 0;
          break;
        }
      }

      car.t += (activeSpeed * dt) / segDist;
      if (car.t >= 1) {
        car.t -= 1;
        car.sampleIndex = nextIdx;
        if (!car.closed && (car.sampleIndex === 0 || car.sampleIndex === len - 1)) {
          car.laneOffset *= -1;
        }
      }

      const cx = THREE.MathUtils.lerp(cur.x, nxt.x, car.t);
      const cy = THREE.MathUtils.lerp(cur.y, nxt.y, car.t);
      const cz = THREE.MathUtils.lerp(cur.z, nxt.z, car.t);
      const tx = nxt.x - cur.x;
      const tz = nxt.z - cur.z;
      const tLen = Math.hypot(tx, tz) || 1;
      const rx = -tz / tLen;
      const rz = tx / tLen;

      car.x = cx + rx * Math.abs(car.laneOffset) * dir;
      car.z = cz + rz * Math.abs(car.laneOffset) * dir;
      car.y = cy;
      car.yaw = Math.atan2(-tx * dir, -tz * dir);

      // Distance-cull distant traffic meshes so out-of-range vehicles use 0 GPU draw calls
      const visible = dPlayer < 260;
      car.mesh.visible = visible;
      if (visible) {
        car.mesh.position.set(car.x, car.y + 0.08, car.z);
        car.mesh.rotation.y = car.yaw;
      }

      // Simple car-to-player collision impulse (when at matching elevation)
      if (dPlayer < 3.6 && Math.abs(car.y - getDriveHeight(playerX, playerZ, car.y)) < 4.5) {
        const nx = (playerX - car.x) / Math.max(0.1, dPlayer);
        const nz = (playerZ - car.z) / Math.max(0.1, dPlayer);
        playerVel.x += nx * 12;
        playerVel.z += nz * 12;
      }

      dots.push({ x: car.x, z: car.z });
    }

    return dots;
  }

  public updateRaceAI(
    dt: number,
    event: RaceEvent,
    elapsedSec: number,
    countdownActive: boolean,
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
  ): void {
    if (countdownActive) return;

    const cps = event.checkpoints;
    for (let i = 0; i < this.aiRacers.length; i++) {
      const r = this.aiRacers[i];
      if (r.finished) continue;

      const targetCp = cps[r.checkpointIdx];
      const nextCp = cps[(r.checkpointIdx + 1) % cps.length];

      // Aim slightly offset from checkpoint center to overtake cleanly
      const toCpX = targetCp.x - r.x;
      const toCpZ = targetCp.z - r.z;
      const distToCp = Math.hypot(toCpX, toCpZ);

      const segLen = Math.max(1, Math.hypot(nextCp.x - targetCp.x, nextCp.z - targetCp.z));
      const perpX = -(nextCp.z - targetCp.z) / segLen;
      const perpZ = (nextCp.x - targetCp.x) / segLen;

      const aimX = targetCp.x + perpX * r.laneOffset;
      const aimZ = targetCp.z + perpZ * r.laneOffset;

      const desiredYaw = Math.atan2(-(aimX - r.x), -(aimZ - r.z));
      let yawDiff = desiredYaw - r.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;

      r.yaw += THREE.MathUtils.clamp(yawDiff, -2.8 * dt, 2.8 * dt);

      // Slow into sharp corners, accelerate on straights
      const turnPenalty = 1 - Math.min(0.45, Math.abs(yawDiff) * 0.5);
      const desiredSpeed = r.targetSpeedMs * turnPenalty;
      r.speedMs = THREE.MathUtils.lerp(r.speedMs, desiredSpeed, 1 - Math.exp(-1.8 * dt));

      r.x += -Math.sin(r.yaw) * r.speedMs * dt;
      r.z += -Math.cos(r.yaw) * r.speedMs * dt;
      r.y = getDriveHeight(r.x, r.z, r.y) + 0.08;

      r.mesh.position.set(r.x, r.y, r.z);
      r.mesh.rotation.y = r.yaw;

      // Player-AI collision response
      const dPlayer = Math.hypot(playerPos.x - r.x, playerPos.z - r.z);
      if (dPlayer < 3.4) {
        const nx = (playerPos.x - r.x) / Math.max(0.1, dPlayer);
        const nz = (playerPos.z - r.z) / Math.max(0.1, dPlayer);
        playerVel.x += nx * 10;
        playerVel.z += nz * 10;
        r.x -= nx * 1.1;
        r.z -= nz * 1.1;
      }

      if (distToCp < 24) {
        r.checkpointIdx++;
        if (r.checkpointIdx >= cps.length) {
          r.checkpointIdx = 0;
          r.lap++;
          if (r.lap > event.laps) {
            r.finished = true;
            r.finishTimeSec = elapsedSec;
          }
        }
      }
    }
  }
}
