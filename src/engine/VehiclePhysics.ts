import * as THREE from 'three';
import {
  WORLD_RADIUS,
  getDriveHeight,
  getSurfaceAt,
  getTerrainHeight,
} from '../data/worldData';
import {
  CarCustomization,
  DriveMode,
  SurfaceType,
  VehicleSpec,
} from '../types/game';
import { ObstacleBox } from './WorldBuilder';

function getSurfaceGroundY(x: number, z: number, currentY?: number): number {
  const h = getDriveHeight(x, z, currentY);
  const surf = getSurfaceAt(x, z, currentY);
  return surf === 'asphalt' || surf === 'dirt' ? h + 0.08 : h;
}

export interface ControlInputs {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (right) .. +1 (left)
  handbrake: boolean;
  nitro: boolean;
}

export class VehiclePhysics {
  public position = new THREE.Vector3(380, 3, -140);
  public velocity = new THREE.Vector3();
  public yaw = Math.PI; // Facing -Z forward when yaw = 0
  public angularVelocity = 0;
  public steerAngle = 0;

  // Suspension & body dynamics
  public pitchAngle = 0;
  public rollAngle = 0;
  public wheelSpin = 0;
  public suspensionOffsets = [0, 0, 0, 0];

  // Drivetrain & Telemetry
  public speedKmh = 0;
  public forwardSpeedMs = 0;
  public rpm = 950;
  public maxRpm = 8500;
  public gear = 1; // -1=R, 1..6
  public nitro = 100; // 0..100
  public nitroActive = false;
  public slipAmount = 0;
  public isDrifting = false;
  public isBurnout = false;
  public driftPointsBuffer = 0;
  public surface: SurfaceType = 'asphalt';
  public hitImpact = 0; // 0..1 when colliding

  public driveMode: DriveMode = 'sport';

  private spec: VehicleSpec;
  private custom: CarCustomization;
  private lastGear = 1;
  private prevThrottle = 0;
  private backfireCooldown = 0;
  public onGearShift?: () => void;
  public onBackfire?: () => void;
  public onCollision?: (intensity: number) => void;

  constructor(spec: VehicleSpec, custom: CarCustomization) {
    this.spec = spec;
    this.custom = custom;
    this.maxRpm = spec.engineProfile === 'v12_hyper' ? 9200 : spec.engineProfile === 'offroad_diesel' ? 6200 : 8200;
  }

  public setVehicle(spec: VehicleSpec, custom: CarCustomization): void {
    this.spec = spec;
    this.custom = custom;
    this.maxRpm = spec.engineProfile === 'v12_hyper' ? 9200 : spec.engineProfile === 'offroad_diesel' ? 6200 : 8200;
  }

  public setDriveMode(mode: DriveMode): void {
    this.driveMode = mode;
  }

  public resetAt(x: number, z: number, yaw: number): void {
    const y = Math.max(-0.2, getSurfaceGroundY(x, z, 999));
    this.position.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.yaw = yaw;
    this.angularVelocity = 0;
    this.steerAngle = 0;
    this.pitchAngle = 0;
    this.rollAngle = 0;
    this.speedKmh = 0;
    this.forwardSpeedMs = 0;
    this.gear = 1;
    this.rpm = 950;
    this.nitro = 100;
    this.isDrifting = false;
    this.isBurnout = false;
    this.driftPointsBuffer = 0;
    this.prevThrottle = 0;
    this.backfireCooldown = 0;
  }

  public step(
    dt: number,
    inputs: ControlInputs,
    weatherGripMult: number,
    obstacles: ObstacleBox[],
  ): void {
    const clampedDt = Math.min(dt, 0.045);
    this.hitImpact = 0;

    // Upgrade multipliers
    const up = this.custom.upgrades;
    const engineMult = 1 + up.engine * 0.08;
    const topSpeedMult = 1 + up.engine * 0.045;
    const gripMult = 1 + up.tires * 0.065;
    const suspMult = 1 + up.suspension * 0.06;
    const brakeMult = 1 + up.brakes * 0.08;
    const nitroCapMult = 1 + up.nitro * 0.12;

    // Local forward & right vectors (note: car model faces -Z in local space)
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    const vForward = this.velocity.x * fwdX + this.velocity.z * fwdZ;
    const vLateral = this.velocity.x * rightX + this.velocity.z * rightZ;
    this.forwardSpeedMs = vForward;
    const speedMs = Math.hypot(this.velocity.x, this.velocity.z);
    this.speedKmh = speedMs * 3.6;

    // Determine ground surface & surface traction
    this.surface = getSurfaceAt(this.position.x, this.position.z, this.position.y);
    let surfaceGrip = 1.0;
    let surfaceDrag = 0.0;
    if (this.surface === 'dirt') {
      surfaceGrip = THREE.MathUtils.lerp(0.68, 0.98, this.spec.offroadFactor);
      surfaceDrag = (1 - this.spec.offroadFactor) * 0.55;
    } else if (this.surface === 'sand') {
      surfaceGrip = THREE.MathUtils.lerp(0.54, 0.94, this.spec.offroadFactor);
      surfaceDrag = (1 - this.spec.offroadFactor) * 0.9;
    } else if (this.surface === 'grass') {
      surfaceGrip = THREE.MathUtils.lerp(0.62, 0.95, this.spec.offroadFactor);
      surfaceDrag = (1 - this.spec.offroadFactor) * 0.65;
    } else if (this.surface === 'water') {
      surfaceGrip = 0.45;
      surfaceDrag = 3.2;
    }

    const modeGrip =
      this.driveMode === 'comfort'
        ? 1.08
        : this.driveMode === 'track'
          ? 1.12
          : this.driveMode === 'drift'
            ? 0.72
            : 1.0;
    const modePower =
      this.driveMode === 'comfort' ? 0.9 : this.driveMode === 'track' ? 1.06 : 1.0;
    const modeDrift =
      this.driveMode === 'drift' ? 1.32 : this.driveMode === 'comfort' ? 0.78 : 1.0;

    const totalGrip =
      this.spec.gripFactor * gripMult * surfaceGrip * weatherGripMult * modeGrip;

    // Nitro handling
    this.nitroActive = inputs.nitro && this.nitro > 1.5 && inputs.throttle > 0.1;
    if (this.nitroActive) {
      this.nitro = Math.max(0, this.nitro - clampedDt * (22 / nitroCapMult));
    } else {
      const regen = this.isDrifting ? 14 : 4.5;
      this.nitro = Math.min(100, this.nitro + clampedDt * regen);
    }

    // Max speed limit in m/s
    const maxKmh =
      this.spec.maxSpeedKmh *
      topSpeedMult *
      (this.nitroActive ? 1.15 : 1.0) *
      (this.surface === 'asphalt' ? 1.0 : 0.72 + this.spec.offroadFactor * 0.28);
    const maxMs = maxKmh / 3.6;

    // Steering response with speed-sensitive curve
    const targetSteer = inputs.steer * (this.driveMode === 'drift' ? 0.58 : 0.54);
    const steerRate = 7.5 * suspMult * (this.driveMode === 'track' ? 1.12 : 1.0);
    this.steerAngle = THREE.MathUtils.lerp(
      this.steerAngle,
      targetSteer,
      1 - Math.exp(-steerRate * clampedDt),
    );

    // Standstill / rolling burnout detection (Throttle + Brake or Handbrake at low speed)
    this.isBurnout =
      inputs.throttle > 0.35 &&
      (inputs.handbrake || inputs.brake > 0.35) &&
      speedMs < 14;

    // Longitudinal forces
    let driveAccel = 0;
    const mass = this.spec.mass;

    if (this.isBurnout) {
      // Plant front brakes while rear tires spin wildly, allowing smoky donuts when steering
      driveAccel = -vForward * 5.5;
    } else {
      if (inputs.throttle > 0.01) {
        if (vForward < -2.0) {
          // Braking from reverse
          driveAccel = (this.spec.brakeForce * brakeMult / mass) * inputs.throttle;
        } else if (vForward < maxMs) {
          const speedRatio = Math.max(0, vForward / maxMs);
          const torqueCurve = 1.0 - 0.42 * speedRatio * speedRatio;
          const nitroBoost = this.nitroActive ? 1.58 : 1.0;
          driveAccel =
            ((this.spec.maxEngineForce * engineMult * modePower * nitroBoost * torqueCurve) /
              mass) *
            inputs.throttle;
        }
      }

      if (inputs.brake > 0.01) {
        if (vForward > 1.8) {
          // Primary braking
          driveAccel -= (this.spec.brakeForce * brakeMult / mass) * inputs.brake;
        } else {
          // Reverse gear
          if (vForward > -22) {
            driveAccel -=
              ((this.spec.maxEngineForce * 0.55) / mass) * inputs.brake;
          }
        }
      }

      if (inputs.handbrake) {
        driveAccel -= Math.sign(vForward) * 11.5;
      }
    }

    // Aerodynamic drag + rolling resistance
    const aeroDrag = 0.00145 * vForward * Math.abs(vForward);
    const rollResist = vForward * (0.22 + surfaceDrag);
    const netForwardAccel = driveAccel - aeroDrag - rollResist;

    const newForward = vForward + netForwardAccel * clampedDt;

    // Lateral tire grip & drift dynamics
    const handbrakeDrift = inputs.handbrake ? 0.34 : 1.0;
    const lateralFriction =
      (5.8 * totalGrip * handbrakeDrift) /
      (1 + Math.abs(this.steerAngle) * 0.35 * this.spec.driftFactor * modeDrift);
    const newLateral =
      vLateral * Math.exp(-lateralFriction * clampedDt);

    // Turning angular velocity (Ackermann-inspired + burnout donut pivot + drift oversteer)
    const speedSteerFactor = Math.min(1, speedMs / 7.5);
    const highSpeedStability = 1 / (1 + speedMs * 0.014);
    const reverseSign = vForward >= -0.5 ? 1 : -1;
    const driftBoost = inputs.handbrake ? 1.38 : this.driveMode === 'drift' ? 1.15 : 1.0;
    const targetAngVel = this.isBurnout
      ? this.steerAngle * 2.4 * inputs.throttle
      : this.steerAngle *
        3.55 *
        speedSteerFactor *
        highSpeedStability *
        reverseSign *
        driftBoost *
        (0.85 + suspMult * 0.15);

    this.angularVelocity = THREE.MathUtils.lerp(
      this.angularVelocity,
      targetAngVel,
      1 - Math.exp(-9.5 * clampedDt),
    );
    this.yaw += this.angularVelocity * clampedDt;

    // Reconstruct world XZ velocity
    const newFwdX = -Math.sin(this.yaw);
    const newFwdZ = -Math.cos(this.yaw);
    const newRightX = Math.cos(this.yaw);
    const newRightZ = -Math.sin(this.yaw);

    this.velocity.x = newFwdX * newForward + newRightX * newLateral;
    this.velocity.z = newFwdZ * newForward + newRightZ * newLateral;

    // Slip & Drift state
    this.slipAmount = this.isBurnout
      ? 0.96
      : speedMs > 5
        ? Math.min(1, Math.abs(newLateral) / Math.max(8, speedMs * 0.65))
        : 0;
    this.isDrifting =
      this.isBurnout ||
      (this.speedKmh > 38 &&
        (this.slipAmount > 0.24 ||
          (inputs.handbrake && Math.abs(this.steerAngle) > 0.12)));
    if (this.isDrifting) {
      this.driftPointsBuffer +=
        clampedDt *
        Math.max(45, this.speedKmh) *
        (1 + this.slipAmount * 2.2) *
        1.4;
    }

    // Move horizontally
    const nextX = this.position.x + this.velocity.x * clampedDt;
    const nextZ = this.position.z + this.velocity.z * clampedDt;

    // Terrain & Slope handling (respecting elevated flyover vs ground)
    const groundY = getDriveHeight(nextX, nextZ, this.position.y);

    // Prevent driving into deep ocean beyond shoreline
    if (groundY < -0.55) {
      this.velocity.multiplyScalar(-0.35);
      this.hitImpact = 0.4;
    } else {
      this.position.x = nextX;
      this.position.z = nextZ;
    }

    // World island boundary soft rebound
    const rFromCenter = Math.hypot(this.position.x, this.position.z);
    if (rFromCenter > WORLD_RADIUS - 30) {
      const nx = this.position.x / rFromCenter;
      const nz = this.position.z / rFromCenter;
      this.position.x = nx * (WORLD_RADIUS - 30);
      this.position.z = nz * (WORLD_RADIUS - 30);
      this.velocity.x -= nx * 18;
      this.velocity.z -= nz * 18;
      this.hitImpact = 0.5;
    }

    // Obstacle collisions (Buildings, Villas, Pillars, Boulders — OBB + Circle with Front/Mid/Rear probes)
    const probeRadius = this.spec.width * 0.5;
    const probeExt = Math.max(0.25, this.spec.length * 0.5 - probeRadius);
    const probeOffsets = [0, probeExt, -probeExt];
    const broadMax = probeExt + probeRadius;

    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      const maxReach = ob.radius + broadMax;
      if (
        Math.abs(this.position.x - ob.x) > maxReach ||
        Math.abs(this.position.z - ob.z) > maxReach
      ) {
        continue;
      }

      const yawOb = ob.yaw ?? 0;
      const cosOb = yawOb !== 0 ? Math.cos(yawOb) : 1;
      const sinOb = yawOb !== 0 ? Math.sin(yawOb) : 0;

      for (let p = 0; p < probeOffsets.length; p++) {
        const off = probeOffsets[p];
        const px = this.position.x + newFwdX * off;
        const pz = this.position.z + newFwdZ * off;
        const dx = px - ob.x;
        const dz = pz - ob.z;

        let nx = 0;
        let nz = 0;
        let pen = 0;

        if (ob.halfW !== undefined && ob.halfD !== undefined) {
          const lx = dx * cosOb - dz * sinOb;
          const lz = dx * sinOb + dz * cosOb;
          const cx = Math.max(-ob.halfW, Math.min(ob.halfW, lx));
          const cz = Math.max(-ob.halfD, Math.min(ob.halfD, lz));
          const rx = lx - cx;
          const rz = lz - cz;
          const dist = Math.hypot(rx, rz);

          if (dist < 0.0001) {
            const penX = ob.halfW - Math.abs(lx);
            const penZ = ob.halfD - Math.abs(lz);
            let lnx = 0;
            let lnz = 0;
            if (penX < penZ) {
              lnx = lx >= 0 ? 1 : -1;
              pen = penX + probeRadius;
            } else {
              lnz = lz >= 0 ? 1 : -1;
              pen = penZ + probeRadius;
            }
            nx = lnx * cosOb + lnz * sinOb;
            nz = -lnx * sinOb + lnz * cosOb;
          } else if (dist < probeRadius) {
            const lnx = rx / dist;
            const lnz = rz / dist;
            nx = lnx * cosOb + lnz * sinOb;
            nz = -lnx * sinOb + lnz * cosOb;
            pen = probeRadius - dist;
          }
        } else {
          const minD = ob.radius + probeRadius;
          const d = Math.hypot(dx, dz);
          if (d < minD && d > 0.0001) {
            nx = dx / d;
            nz = dz / d;
            pen = minD - d;
          }
        }

        if (pen > 0) {
          this.position.x += nx * pen;
          this.position.z += nz * pen;
          const vn = this.velocity.x * nx + this.velocity.z * nz;
          if (vn < 0) {
            const impact = Math.min(1, Math.abs(vn) / 28);
            this.velocity.x -= 1.38 * vn * nx;
            this.velocity.z -= 1.38 * vn * nz;
            this.velocity.multiplyScalar(0.8);
            this.hitImpact = Math.max(this.hitImpact, impact);
            if (impact > 0.15) this.onCollision?.(impact);
          }
        }
      }
    }

    // Vertical suspension & 4-wheel terrain/road/flyover contact
    const targetGroundY = Math.max(-0.5, getSurfaceGroundY(this.position.x, this.position.z, this.position.y));
    if (this.position.y > targetGroundY + 0.05) {
      this.velocity.y -= 24 * clampedDt; // Gravity when airborne over dunes/jumps
      this.position.y += this.velocity.y * clampedDt;
      if (this.position.y <= targetGroundY) {
        this.position.y = targetGroundY;
        this.velocity.y = 0;
      }
    } else {
      this.position.y = THREE.MathUtils.lerp(
        this.position.y,
        targetGroundY,
        1 - Math.exp(-22 * clampedDt),
      );
      this.velocity.y = 0;
    }

    // Terrain pitch & roll + acceleration weight transfer
    const halfL = this.spec.length * 0.4;
    const halfW = this.spec.width * 0.42;
    const hFront = getSurfaceGroundY(this.position.x + newFwdX * halfL, this.position.z + newFwdZ * halfL, this.position.y);
    const hRear = getSurfaceGroundY(this.position.x - newFwdX * halfL, this.position.z - newFwdZ * halfL, this.position.y);
    const hLeft = getSurfaceGroundY(this.position.x - newRightX * halfW, this.position.z - newRightZ * halfW, this.position.y);
    const hRight = getSurfaceGroundY(this.position.x + newRightX * halfW, this.position.z + newRightZ * halfW, this.position.y);

    const terrainPitch = Math.atan2(hFront - hRear, halfL * 2);
    const terrainRoll = Math.atan2(hLeft - hRight, halfW * 2);
    const accelPitch = THREE.MathUtils.clamp(-netForwardAccel * 0.0022, -0.05, 0.05);
    const cornerRoll = THREE.MathUtils.clamp(newLateral * 0.0035, -0.075, 0.075);

    this.pitchAngle = THREE.MathUtils.lerp(
      this.pitchAngle,
      terrainPitch + accelPitch,
      1 - Math.exp(-10 * clampedDt),
    );
    this.rollAngle = THREE.MathUtils.lerp(
      this.rollAngle,
      terrainRoll + cornerRoll,
      1 - Math.exp(-10 * clampedDt),
    );

    // Wheel spin rotation (high-speed burnout spin when holding brake/handbrake + throttle)
    if (this.isBurnout) {
      this.wheelSpin += clampedDt * (42 + inputs.throttle * 26);
    } else {
      this.wheelSpin += (newForward / this.spec.wheelRadius) * clampedDt;
    }

    // 6-Speed Automatic Gearbox & RPM simulation + Overrun Backfire Pop
    this.backfireCooldown = Math.max(0, this.backfireCooldown - clampedDt);
    if (
      this.backfireCooldown <= 0 &&
      this.prevThrottle > 0.65 &&
      inputs.throttle < 0.2 &&
      this.rpm > this.maxRpm * 0.56
    ) {
      this.backfireCooldown = 0.45;
      this.onBackfire?.();
    }
    this.prevThrottle = inputs.throttle;

    if (this.isBurnout) {
      this.gear = 1;
      const bounce = Math.sin(performance.now() * 0.045) * 260;
      this.rpm = THREE.MathUtils.lerp(
        this.rpm,
        this.maxRpm * 0.89 + bounce,
        1 - Math.exp(-16 * clampedDt),
      );
    } else if (vForward < -0.8 && inputs.brake > 0.05) {
      this.gear = -1;
      this.rpm = 1200 + Math.min(1, Math.abs(vForward) / 22) * (this.maxRpm * 0.72);
    } else {
      const speedNorm = Math.min(1, Math.max(0, this.speedKmh / maxKmh));
      const newGear = Math.min(6, Math.max(1, Math.floor(speedNorm * 5.95) + 1));
      if (newGear !== this.lastGear && newGear > this.lastGear) {
        this.onGearShift?.();
      }
      this.lastGear = newGear;
      this.gear = newGear;

      const gearFloor = (newGear - 1) / 6;
      const gearCeil = newGear / 6;
      const inGearRatio = Math.max(
        0,
        Math.min(1, (speedNorm - gearFloor * 0.85) / Math.max(0.08, gearCeil - gearFloor * 0.85)),
      );
      const targetRpm =
        950 + inGearRatio * (this.maxRpm - 1400) + inputs.throttle * 450;
      this.rpm = THREE.MathUtils.lerp(this.rpm, targetRpm, 1 - Math.exp(-14 * clampedDt));
    }
  }
}
