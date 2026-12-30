import { getCarSpec } from './cars.js';
import { getResetTransform, queryTrack, TrackDefinition } from './track.js';
import {
  CarId,
  ControlInput,
  DrivingAssists,
  SurfaceType,
  VehicleState,
} from './types.js';
import { clamp, updateLapAndCheckpoints } from './validation.js';

export const PHYSICS_DT = 1 / 60;
export const BOOST_DURATION_MS = 5000;
export const BOOST_COOLDOWN_MS = 10000;
const AIR_DENSITY = 1.225;
const FRONTAL_AREA_M2 = 2.15;
const GRAVITY = 9.81;
const CAR_COLLISION_RADIUS = 1.75;

const SURFACE_GRIP: Record<SurfaceType, number> = {
  asphalt: 1.0,
  curb: 0.92,
  grass: 0.62,
  gravel: 0.56,
};

const SURFACE_ROLLING_DRAG: Record<SurfaceType, number> = {
  asphalt: 1.0,
  curb: 1.18,
  grass: 2.3,
  gravel: 3.1,
};

export interface VehicleSimRuntime {
  carId: CarId;
  state: VehicleState;
  lastSampleIndex: number;
  lastShiftTimeMs: number;
  prevShiftUp: boolean;
  prevShiftDown: boolean;
  prevReset: boolean;
  stuckTimerS: number;
  lastResetTimeMs: number;
}

export function createInitialVehicleRuntime(
  playerId: string,
  carId: CarId,
  gridSlot: number,
  track: TrackDefinition
): VehicleSimRuntime {
  const slot = track.gridPositions[gridSlot % track.gridPositions.length] ?? track.gridPositions[0];
  const query = queryTrack(track, slot.x, slot.z);

  const state: VehicleState = {
    playerId,
    x: slot.x,
    y: slot.y,
    z: slot.z,
    vx: 0,
    vy: 0,
    vz: 0,
    heading: slot.heading,
    pitch: 0,
    roll: 0,
    angularVelocity: 0,
    speedMs: 0,
    speedKmh: 0,
    steerAngle: 0,
    wheelRotation: 0,
    rpm: getCarSpec(carId).idleRpm,
    gear: 1,
    throttle: 0,
    brake: 0,
    handbrake: false,
    isDrifting: false,
    slipRatio: 0,
    surface: 'asphalt',
    wrongWay: false,
    collisionIntensity: 0,
    lap: 1,
    checkpointIndex: 0,
    trackProgress: 0,
    totalProgress: 0,
    lapStartTimeMs: 0,
    lastLapTimeMs: null,
    bestLapTimeMs: null,
    finishTimeMs: null,
    finished: false,
    position: gridSlot + 1,
    isGrounded: true,
    boostActive: false,
    boostRemainingMs: 0,
    boostCooldownMs: 0,
    activeSkill: null,
    skillRemainingMs: 0,
  };

  return {
    carId,
    state,
    lastSampleIndex: query.sampleIndex,
    lastShiftTimeMs: 0,
    prevShiftUp: false,
    prevShiftDown: false,
    prevReset: false,
    stuckTimerS: 0,
    lastResetTimeMs: -10000,
  };
}

/**
 * Advances a single vehicle by fixed timestep `dt`.
 * Designed for realistic yet accessible phone-controller handling with
 * weight transfer, tire slip, drifting, surface grip, assists, and barrier containment.
 */
export function simulateVehicle(
  runtime: VehicleSimRuntime,
  input: ControlInput,
  track: TrackDefinition,
  assists: DrivingAssists,
  totalLaps: number,
  raceElapsedMs: number,
  dt = PHYSICS_DT,
  allowMovement = true
): void {
  const s = runtime.state;
  const spec = getCarSpec(runtime.carId);

  // Decay transient collision intensity
  s.collisionIntensity = Math.max(0, s.collisionIntensity - dt * 4.5);

  if (!allowMovement) {
    s.throttle = input.throttle;
    s.brake = input.brake;
    const targetRpm = spec.idleRpm + input.throttle * (spec.redlineRpm * 0.45);
    s.rpm += (targetRpm - s.rpm) * Math.min(1, dt * 8);
    s.speedMs = 0;
    s.speedKmh = 0;
    s.slipRatio = 0;
    s.isDrifting = false;
    return;
  }

  // Handle manual reset-to-track action (with 1.5s cooldown)
  const wantReset = input.reset && !runtime.prevReset;
  runtime.prevReset = Boolean(input.reset);
  if (wantReset && raceElapsedMs - runtime.lastResetTimeMs > 1500) {
    const reset = getResetTransform(track, runtime.lastSampleIndex);
    s.x = reset.x;
    s.y = reset.y;
    s.z = reset.z;
    s.vx = 0;
    s.vy = 0;
    s.vz = 0;
    s.heading = reset.heading;
    s.angularVelocity = 0;
    s.pitch = 0;
    s.roll = 0;
    s.speedMs = 0;
    s.speedKmh = 0;
    s.slipRatio = 0;
    s.isDrifting = false;
    runtime.lastResetTimeMs = raceElapsedMs;
    return;
  }

  // Query current track surface & orientation
  const query = queryTrack(track, s.x, s.z, runtime.lastSampleIndex);
  runtime.lastSampleIndex = query.sampleIndex;
  s.surface = query.surface;

  const forwardX = Math.sin(s.heading);
  const forwardZ = Math.cos(s.heading);
  const rightX = Math.cos(s.heading);
  const rightZ = -Math.sin(s.heading);

  // Decompose velocity into car-local frame
  let forwardSpeed = s.vx * forwardX + s.vz * forwardZ;
  let lateralSpeed = s.vx * rightX + s.vz * rightZ;

  // Steering smoothing & speed-sensitive lock limit
  let targetSteerInput = clamp(input.steering, -1, 1);

  // Gentle steering assist keeps car loosely aligned when drifting wide
  if (assists.steeringAssist) {
    const trackHeading = Math.atan2(query.sample.tangent.x, query.sample.tangent.z);
    let angleDiff = trackHeading - s.heading;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
    if (Math.abs(forwardSpeed) > 6) {
      targetSteerInput = clamp(targetSteerInput + angleDiff * 0.22, -1, 1);
    }
  }

  const speedFactor = clamp(Math.abs(forwardSpeed) / 70, 0, 1);
  const maxSteerAtSpeed = spec.maxSteerAngleRad * (1 - speedFactor * 0.56);
  const desiredSteerAngle = targetSteerInput * maxSteerAtSpeed;
  s.steerAngle += (desiredSteerAngle - s.steerAngle) * Math.min(1, dt * spec.steerResponse);

  // Inputs
  let throttle = clamp(input.throttle, 0, 1);
  let brake = clamp(input.brake, 0, 1);
  const handbrake = Boolean(input.handbrake);

  // Finish autopilot coasting so finished cars slow gracefully
  if (s.finished) {
    throttle = 0;
    brake = forwardSpeed > 12 ? 0.5 : 0;
  }

  s.throttle = throttle;
  s.brake = brake;
  s.handbrake = handbrake;

  // Manual gear shifting
  const shiftUpPressed = Boolean(input.shiftUp) && !runtime.prevShiftUp;
  const shiftDownPressed = Boolean(input.shiftDown) && !runtime.prevShiftDown;
  runtime.prevShiftUp = Boolean(input.shiftUp);
  runtime.prevShiftDown = Boolean(input.shiftDown);

  if (assists.transmission === 'manual') {
    if (shiftUpPressed && s.gear < spec.gearRatios.length) {
      s.gear = s.gear === -1 ? 1 : Math.min(spec.gearRatios.length, s.gear + 1);
      runtime.lastShiftTimeMs = raceElapsedMs;
    } else if (shiftDownPressed && s.gear > -1) {
      s.gear = Math.max(-1, s.gear - 1);
      runtime.lastShiftTimeMs = raceElapsedMs;
    }
  } else {
    // Automatic transmission with reverse detection
    if (brake > 0.2 && forwardSpeed < 1.5 && throttle < 0.1) {
      s.gear = -1;
    } else if (throttle > 0.1 && s.gear <= 0 && forwardSpeed > -1.0) {
      s.gear = 1;
    } else if (s.gear >= 1) {
      const wheelSpeed = Math.max(0, forwardSpeed);
      const gearRatio = spec.gearRatios[s.gear - 1];
      const estRpm = (wheelSpeed / 0.33) * gearRatio * spec.finalDrive * (60 / (2 * Math.PI));
      if (estRpm > spec.redlineRpm * 0.91 && s.gear < spec.gearRatios.length && raceElapsedMs - runtime.lastShiftTimeMs > 280) {
        s.gear += 1;
        runtime.lastShiftTimeMs = raceElapsedMs;
      } else if (estRpm < spec.redlineRpm * 0.42 && s.gear > 1 && raceElapsedMs - runtime.lastShiftTimeMs > 260) {
        s.gear -= 1;
        runtime.lastShiftTimeMs = raceElapsedMs;
      }
    }
  }

  // Update Nitro Boost timers (5s active -> 10s cooldown)
  const dtMs = dt * 1000;
  if (s.boostActive) {
    s.boostRemainingMs = Math.max(0, s.boostRemainingMs - dtMs);
    if (s.boostRemainingMs <= 0) {
      s.boostActive = false;
      s.boostCooldownMs = BOOST_COOLDOWN_MS;
    }
  } else if (s.boostCooldownMs > 0) {
    s.boostCooldownMs = Math.max(0, s.boostCooldownMs - dtMs);
  }

  // Trigger Nitro Boost when requested and off cooldown
  if (input.boost && !s.boostActive && s.boostCooldownMs <= 0 && !s.finished) {
    s.boostActive = true;
    s.boostRemainingMs = BOOST_DURATION_MS;
  }

  // Update active Skill pickup buff timer (4-6s)
  if (s.activeSkill && s.skillRemainingMs > 0) {
    s.skillRemainingMs = Math.max(0, s.skillRemainingMs - dtMs);
    if (s.skillRemainingMs <= 0) {
      s.activeSkill = null;
    }
  }

  // Compute surface grip & drag (Super Grip skill overrides off-track penalties!)
  const hasGripSkill = s.activeSkill === 'grip';
  const hasTurboSkill = s.activeSkill === 'turbo';
  const hasShieldSkill = s.activeSkill === 'shield';
  const surfaceGrip = hasGripSkill ? Math.max(1.0, SURFACE_GRIP[s.surface]) * 1.35 : SURFACE_GRIP[s.surface];
  const surfaceDragMult = hasGripSkill ? 0.92 : SURFACE_ROLLING_DRAG[s.surface];

  // Engine force & torque curve
  const activeGearRatio = s.gear > 0 ? spec.gearRatios[s.gear - 1] : s.gear === -1 ? -3.1 : 0;
  const wheelRadius = 0.33;
  const targetRpmFromSpeed =
    s.gear !== 0
      ? Math.abs((forwardSpeed / wheelRadius) * Math.abs(activeGearRatio) * spec.finalDrive * (60 / (2 * Math.PI)))
      : 0;
  const clampedRpm = clamp(
    Math.max(spec.idleRpm + throttle * 650, targetRpmFromSpeed),
    spec.idleRpm,
    spec.redlineRpm
  );
  s.rpm += (clampedRpm - s.rpm) * Math.min(1, dt * 14);

  // Bell-shaped torque curve peaking near 62% of redline
  const rpmNorm = clamp(s.rpm / spec.redlineRpm, 0, 1);
  const torqueCurve = 0.62 + 0.5 * Math.sin(clamp(rpmNorm * 1.15, 0, 1) * Math.PI * 0.85);
  let engineForce = 0;

  if (s.gear > 0) {
    // Brief torque cut during shift for realism
    const shiftFactor = raceElapsedMs - runtime.lastShiftTimeMs < 90 ? 0.35 : 1.0;
    const boostAccelMult = s.boostActive ? 1.36 : hasTurboSkill ? 1.24 : 1.0;
    const rawWheelTorque = spec.peakTorqueNm * torqueCurve * Math.abs(activeGearRatio) * spec.finalDrive * 0.84 * boostAccelMult;
    engineForce = (rawWheelTorque / wheelRadius) * Math.max(throttle, s.boostActive ? 0.88 : 0) * shiftFactor;

    // Limit to realistic car top speed (expanded during Nitro Boost / Turbo skill)
    const speedMult = s.boostActive ? 1.3 : hasTurboSkill ? 1.18 : 1.0;
    const topSpeedMs = (spec.topSpeedKmh / 3.6) * speedMult;
    if (forwardSpeed > topSpeedMs * 0.94) {
      const fade = clamp((topSpeedMs * 1.04 - forwardSpeed) / (topSpeedMs * 0.1), 0, 1);
      engineForce *= fade;
    }
    // Traction control reduces wheelspin off-track or out of tight hairpins
    if (assists.tractionControl && Math.abs(lateralSpeed) > 6.5 && !hasGripSkill) {
      engineForce *= 0.82;
    }
  } else if (s.gear === -1) {
    const revInput = brake > 0.1 && throttle < 0.1 ? brake : throttle;
    engineForce = -spec.massKg * 5.8 * revInput;
    if (forwardSpeed < -14) engineForce = 0;
  }

  // Braking force (if moving forward and pressing brake)
  let brakeForce = 0;
  if (brake > 0 && forwardSpeed > 0.3 && s.gear !== -1) {
    const absMult = assists.abs ? 1.0 : 1.08;
    brakeForce = -spec.massKg * 13.5 * spec.brakeForce * brake * absMult * Math.max(0.75, surfaceGrip);
  }
  if (handbrake && Math.abs(forwardSpeed) > 0.4) {
    brakeForce += -Math.sign(forwardSpeed) * spec.massKg * 6.5;
  }

  // Aerodynamic drag & rolling resistance
  const speedMag = Math.hypot(forwardSpeed, lateralSpeed);
  const aeroDrag = -0.5 * AIR_DENSITY * spec.dragCoeff * FRONTAL_AREA_M2 * forwardSpeed * Math.abs(forwardSpeed);
  const rollingDrag = -forwardSpeed * spec.massKg * spec.rollingResistance * GRAVITY * surfaceDragMult * 0.14;

  // Slope gravity contribution from track tangent pitch
  const slopeForce = -spec.massKg * GRAVITY * query.sample.tangent.y * 0.42;

  const longitudinalAccel = (engineForce + brakeForce + aeroDrag + rollingDrag + slopeForce) / spec.massKg;
  forwardSpeed += longitudinalAccel * dt;

  // Stop creep at very low speed
  if (throttle < 0.02 && brake > 0.05 && Math.abs(forwardSpeed) < 0.45 && s.gear !== -1) {
    forwardSpeed = 0;
  }

  // Lateral grip & cornering physics
  const gripMultiplier = spec.tireGrip * surfaceGrip * (handbrake ? 0.48 : 1.0);
  const maxLateralAccel = gripMultiplier * GRAVITY * (assists.stabilityAssist ? 1.32 : 1.18);

  // Target yaw rate from bicycle steering geometry
  const effectiveSteer = s.steerAngle;
  const speedSign = forwardSpeed >= -0.2 ? 1 : -1;
  const absFwd = Math.abs(forwardSpeed);

  // Slight oversteer kick on handbrake or high throttle RWD cornering
  const driftBias = handbrake ? 1.48 : throttle > 0.8 && spec.drivetrain === 'RWD' && absFwd > 14 ? 1.14 : 1.0;
  const targetYawRate =
    absFwd > 0.5
      ? (Math.tan(effectiveSteer) / spec.wheelbaseM) * forwardSpeed * clamp(1 - absFwd / 120, 0.48, 1.0) * driftBias * 1.15
      : 0;

  // Smoothly blend angular velocity toward target yaw rate
  const yawResponse = assists.stabilityAssist ? 10.5 : 8.2;
  s.angularVelocity += (targetYawRate - s.angularVelocity) * Math.min(1, dt * yawResponse);

  // Update heading (note: positive steering turns RIGHT, which decreases atan2 heading in right-handed +Z forward coords)
  // Wait: forward = (sin(h), cos(h)). Right = (cos(h), -sin(h)).
  // Turning RIGHT means rotating forward toward right, which INCREASES sin(h) (i.e. +h for small h).
  // Wait: d/dh (sin h, cos h) = (cos h, -sin h) = RIGHT!
  // So positive yaw rate (turning RIGHT) means heading += angularVelocity * dt.
  s.heading += s.angularVelocity * dt;

  // Update local velocity vectors into new heading frame for authentic tire slip
  const lateralDecay = handbrake ? 2.4 : assists.stabilityAssist ? 8.8 : 6.4;
  const desiredLateralKill = -lateralSpeed * lateralDecay * gripMultiplier;
  const clampedLateralAccel = clamp(desiredLateralKill, -maxLateralAccel, maxLateralAccel);
  lateralSpeed += clampedLateralAccel * dt;

  // Re-compute world basis after heading change
  const nFwdX = Math.sin(s.heading);
  const nFwdZ = Math.cos(s.heading);
  const nRgtX = Math.cos(s.heading);
  const nRgtZ = -Math.sin(s.heading);

  // Slight speed scrub while drifting hard
  if (Math.abs(lateralSpeed) > 5.0 && absFwd > 8) {
    forwardSpeed *= Math.max(0.95, 1 - dt * Math.min(0.45, Math.abs(lateralSpeed) * 0.015));
  }

  s.vx = nFwdX * forwardSpeed + nRgtX * lateralSpeed;
  s.vz = nFwdZ * forwardSpeed + nRgtZ * lateralSpeed;

  // Integrate position
  s.x += s.vx * dt;
  s.z += s.vz * dt;

  // Re-query track after move for barrier collision & elevation follow
  const afterQuery = queryTrack(track, s.x, s.z, runtime.lastSampleIndex);
  runtime.lastSampleIndex = afterQuery.sampleIndex;
  s.surface = afterQuery.surface;

  const barrierLimit = afterQuery.sample.barrierOffset - 1.35;
  if (afterQuery.absLateral > barrierLimit) {
    const sign = afterQuery.signedLateral >= 0 ? 1 : -1;
    const penetration = afterQuery.absLateral - barrierLimit;
    const normalX = -afterQuery.sample.right.x * sign;
    const normalZ = -afterQuery.sample.right.z * sign;

    // Push car cleanly inside barrier (prevents tunneling)
    s.x += normalX * penetration;
    s.z += normalZ * penetration;

    const vn = s.vx * normalX + s.vz * normalZ;
    if (vn < 0) {
      const restitution = hasShieldSkill ? 0.55 : 0.34;
      s.vx -= (1 + restitution) * vn * normalX;
      s.vz -= (1 + restitution) * vn * normalZ;
      if (!hasShieldSkill) {
        s.vx *= 0.88;
        s.vz *= 0.88;
      }
      s.collisionIntensity = Math.max(s.collisionIntensity, clamp(-vn / 18, 0.15, 1.0));
    }
  }

  // Track obstacle collisions (roadwork barriers, chicane blocks, slalom bollards)
  for (const obs of track.obstacles) {
    const odx = s.x - obs.x;
    const odz = s.z - obs.z;
    const minDist = CAR_COLLISION_RADIUS + obs.radius;
    const d2 = odx * odx + odz * odz;
    if (d2 < minDist * minDist && d2 > 1e-6) {
      const d = Math.sqrt(d2);
      const nx = odx / d;
      const nz = odz / d;
      const pen = minDist - d;
      s.x += nx * pen;
      s.z += nz * pen;

      const vn = s.vx * nx + s.vz * nz;
      if (vn < 0) {
        const isSoft = obs.kind === 'bollard';
        const bounce = hasShieldSkill ? 0.45 : isSoft ? 0.25 : 0.38;
        s.vx -= (1 + bounce) * vn * nx;
        s.vz -= (1 + bounce) * vn * nz;
        if (!hasShieldSkill) {
          const scrub = isSoft ? 0.92 : 0.78;
          s.vx *= scrub;
          s.vz *= scrub;
        }
        s.collisionIntensity = Math.max(s.collisionIntensity, clamp(-vn / 14, 0.25, 1.0));
      }
    }
  }

  // Smooth elevation & visual body pitch/roll from weight transfer
  s.y += (afterQuery.heightAtPoint - s.y) * Math.min(1, dt * 18);
  const targetPitch = clamp(-longitudinalAccel * 0.0045 - afterQuery.sample.tangent.y * 0.65, -0.14, 0.14);
  const targetRoll = clamp(s.angularVelocity * (absFwd / 35) * 0.055 + afterQuery.sample.banking, -0.12, 0.12);
  s.pitch += (targetPitch - s.pitch) * Math.min(1, dt * 10);
  s.roll += (targetRoll - s.roll) * Math.min(1, dt * 10);

  // Speed & slip metrics for audio/VFX
  s.speedMs = Math.hypot(s.vx, s.vz);
  s.speedKmh = s.speedMs * 3.6;
  s.wheelRotation += (forwardSpeed / wheelRadius) * dt;

  const slipAngle = absFwd > 3 ? Math.abs(Math.atan2(lateralSpeed, Math.abs(forwardSpeed))) : 0;
  const brakeLock = !assists.abs && brake > 0.85 && absFwd > 12 ? 0.65 : 0;
  s.slipRatio = clamp(Math.max(slipAngle / 0.55, brakeLock, handbrake && absFwd > 8 ? 0.9 : 0), 0, 1);
  s.isDrifting = s.slipRatio > 0.38 && absFwd > 8;

  // Wrong-way detection
  const headingDotTrack = nFwdX * afterQuery.sample.tangent.x + nFwdZ * afterQuery.sample.tangent.z;
  s.wrongWay = headingDotTrack < -0.35 && speedMag > 3.5;

  // Update track progress & checkpoint-validated lap counting
  s.trackProgress = afterQuery.trackProgress;
  const cpResult = updateLapAndCheckpoints(
    {
      checkpointIndex: s.checkpointIndex,
      lap: s.lap,
      trackProgress: s.trackProgress,
      lapStartTimeMs: s.lapStartTimeMs,
      bestLapTimeMs: s.bestLapTimeMs,
      finished: s.finished,
      finishTimeMs: s.finishTimeMs,
    },
    track.checkpointCount,
    totalLaps,
    raceElapsedMs
  );

  s.checkpointIndex = cpResult.checkpointIndex;
  s.lap = cpResult.lap;
  if (cpResult.lapCompleted) {
    s.lastLapTimeMs = cpResult.lapTimeMs;
    s.bestLapTimeMs = cpResult.bestLapTimeMs;
    s.lapStartTimeMs = cpResult.lapStartTimeMs;
  }
  s.finished = cpResult.finished;
  s.finishTimeMs = cpResult.finishTimeMs;

  // Keep totalProgress monotonic (handle wrapping near start line before lap flips)
  const effectiveProgress = s.checkpointIndex === 0 && s.trackProgress > 0.85 ? s.trackProgress - 1 : s.trackProgress;
  s.totalProgress = s.lap + effectiveProgress + (s.finished ? 10 : 0);

  // Subtle anti-stuck auto-nudge (never interferes with normal driving)
  if (throttle > 0.5 && speedMag < 0.8 && s.surface !== 'asphalt') {
    runtime.stuckTimerS += dt;
    if (runtime.stuckTimerS > 4.0) {
      const reset = getResetTransform(track, runtime.lastSampleIndex);
      s.x = reset.x;
      s.y = reset.y;
      s.z = reset.z;
      s.heading = reset.heading;
      s.vx = 0;
      s.vz = 0;
      runtime.stuckTimerS = 0;
    }
  } else {
    runtime.stuckTimerS = 0;
  }
  void speedSign;
}

/**
 * Resolves pairwise vehicle-to-vehicle collisions with elastic impulse + separation.
 */
export function resolveCarCollisions(runtimes: VehicleSimRuntime[]): void {
  const minDist = CAR_COLLISION_RADIUS * 2;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < runtimes.length; i++) {
    for (let j = i + 1; j < runtimes.length; j++) {
      const a = runtimes[i].state;
      const b = runtimes[j].state;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDistSq || distSq < 1e-6) continue;

      const dist = Math.sqrt(distSq);
      const nx = dx / dist;
      const nz = dz / dist;
      const overlap = (minDist - dist) * 0.5;

      const mA = getCarSpec(runtimes[i].carId).massKg;
      const mB = getCarSpec(runtimes[j].carId).massKg;
      const invMassSum = 1 / mA + 1 / mB;

      // Separate cars proportional to inverse mass
      a.x -= nx * overlap * ((1 / mA) / invMassSum) * 2;
      a.z -= nz * overlap * ((1 / mA) / invMassSum) * 2;
      b.x += nx * overlap * ((1 / mB) / invMassSum) * 2;
      b.z += nz * overlap * ((1 / mB) / invMassSum) * 2;

      const rvx = b.vx - a.vx;
      const rvz = b.vz - a.vz;
      const velAlongNormal = rvx * nx + rvz * nz;
      if (velAlongNormal > 0) continue;

      const restitution = 0.42;
      const impulse = (-(1 + restitution) * velAlongNormal) / invMassSum;

      a.vx -= (impulse / mA) * nx;
      a.vz -= (impulse / mA) * nz;
      b.vx += (impulse / mB) * nx;
      b.vz += (impulse / mB) * nz;

      const intensity = clamp(-velAlongNormal / 16, 0.2, 1.0);
      a.collisionIntensity = Math.max(a.collisionIntensity, intensity);
      b.collisionIntensity = Math.max(b.collisionIntensity, intensity);
    }
  }
}
