import {
  GT3_CONFIG,
  type CarInput,
  type CarPhysicsState,
  type SurfaceType,
  type VehicleConfig,
} from './types';
import { getGridSpawn, getSectorFromS, queryTrack, sampleTrackAtS, type TrackData } from './track';

const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;

// Realistic GT3 flat-6 / V8 naturally aspirated torque curve (Nm vs RPM)
export function getEngineTorque(rpm: number): number {
  if (rpm < 900) return 180;
  if (rpm <= 2500) {
    return 330 + ((rpm - 900) / 1600) * 110;
  }
  if (rpm <= 5500) {
    return 440 + ((rpm - 2500) / 3000) * 125;
  }
  if (rpm <= 7200) {
    return 565 - ((rpm - 5500) / 1700) * 20;
  }
  if (rpm <= 8450) {
    return 545 - ((rpm - 7200) / 1250) * 95;
  }
  // Soft rev limiter rolloff
  return Math.max(0, 450 * (1 - (rpm - 8450) / 220));
}

// Pacejka-inspired Magic Formula normalized lateral force curve: sin(C * atan(B * slip))
export function pacejkaForce(slip: number, B: number, C: number, peakMu: number): number {
  return peakMu * Math.sin(C * Math.atan(B * slip));
}

export function createCarState(
  id: string,
  track: TrackData,
  gridIndex: number
): CarPhysicsState {
  const spawn = getGridSpawn(track, gridIndex);
  const restLoad = (GT3_CONFIG.mass * GRAVITY) / 4;
  return {
    id,
    x: spawn.x,
    y: spawn.y,
    z: spawn.z,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: spawn.yaw,
    yawRate: 0,
    steerAngle: 0,
    rpm: GT3_CONFIG.idleRpm,
    gear: 1,
    shiftCooldown: 0,
    wheelSpin: 0,
    speed: 0,
    absActive: false,
    tcsActive: false,
    surface: 'asphalt',
    slipFront: 0,
    slipRear: 0,
    loadFL: restLoad,
    loadFR: restLoad,
    loadRL: restLoad,
    loadRR: restLoad,
    suspPitch: 0,
    suspRoll: 0,
    suspHeave: 0,
    brakeTemp: 0,
    throttleApplied: 0,
    brakeApplied: 0,
    lastImpactSpeed: 0,
    exhaustPop: 0,
    trackS: spawn.s,
    trackDist: spawn.lateralOffset,
    lap: 1,
    sector: 2,
    maxSectorThisLap: -1,
    totalProgress: spawn.s - 1, // slightly negative before crossing start line
    lapStartTime: 0,
    currentLapTime: 0,
    bestLapTime: null,
    lastLapTime: null,
    finished: false,
    finishTime: null,
    wrongWay: false,
    isDrifting: false,
    driftAngleDeg: 0,
    driftScore: 0,
    driftChainScore: 0,
    driftMultiplier: 1,
    driftComboTimer: 0,
    driftDuration: 0,
    driftBoostTimer: 0,
    driftFailedFlash: 0,
    offTrackTime: 0,
  };
}

export interface PhysicsOptions {
  assistsEnabled: boolean;
  manualGearbox?: boolean;
  totalLaps: number;
  raceTime: number;
  raceActive: boolean;
  config?: VehicleConfig;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function stepCarPhysics(
  car: CarPhysicsState,
  input: CarInput,
  track: TrackData,
  dt: number,
  options: PhysicsOptions
): { crossedFinish: boolean; completedLap: boolean; surface: SurfaceType } {
  const cfg = options.config ?? GT3_CONFIG;
  const clampedDt = Math.min(Math.max(dt, 0.0001), 0.05);

  car.lastImpactSpeed = Math.max(0, car.lastImpactSpeed - clampedDt * 8);
  car.exhaustPop = Math.max(0, car.exhaustPop - clampedDt);
  car.shiftCooldown = Math.max(0, car.shiftCooldown - clampedDt);
  car.driftBoostTimer = Math.max(0, car.driftBoostTimer - clampedDt);
  car.driftFailedFlash = Math.max(0, car.driftFailedFlash - clampedDt);

  const rawThrottle = options.raceActive ? clamp(input.throttle, 0, 1) : 0;
  const rawBrake = options.raceActive ? clamp(input.brake, 0, 1) : 1;
  const rawSteer = options.raceActive ? clamp(input.steer, -1, 1) : 0;
  const handbrake = options.raceActive ? clamp(input.handbrake, 0, 1) : 0;

  // Forward / right unit vectors in world XZ plane (Three.js right-handed: right = (-cos, 0, sin))
  const sinY = Math.sin(car.yaw);
  const cosY = Math.cos(car.yaw);
  const fx = sinY;
  const fz = cosY;
  const rx = -cosY;
  const rz = sinY;

  // Current body-frame velocities
  let vLong = car.vx * fx + car.vz * fz;
  let vLat = car.vx * rx + car.vz * rz;
  const absSpeed = Math.hypot(vLong, vLat);

  // Speed-sensitive steering lock so keyboard inputs stay razor-sharp at low speed and calm at high speed
  const speedSteerFactor = options.assistsEnabled
    ? clamp(1.0 / (1.0 + absSpeed * 0.048), 0.2, 1.0)
    : clamp(1.0 / (1.0 + absSpeed * 0.036), 0.26, 1.0);
  const targetSteerAngle = rawSteer * cfg.maxSteerAngle * speedSteerFactor;

  // Asymmetric steering rate: smooth progressive turn-in, crisp fast self-centering & counter-steer
  const preSlip = absSpeed > 4 ? Math.atan2(vLat, Math.max(4, Math.abs(vLong))) : 0;
  const isCounterSteering =
    Math.abs(preSlip) > 0.12 &&
    rawSteer !== 0 &&
    Math.sign(rawSteer) === Math.sign(preSlip);
  const isReturningOrReversing =
    isCounterSteering ||
    Math.abs(targetSteerAngle) < Math.abs(car.steerAngle) ||
    Math.sign(targetSteerAngle) !== Math.sign(car.steerAngle);
  const steerRate = isReturningOrReversing
    ? (options.assistsEnabled ? 15.5 : 13.0)
    : (options.assistsEnabled ? 6.4 : 7.8);
  car.steerAngle += (targetSteerAngle - car.steerAngle) * Math.min(1, steerRate * clampedDt);
  if (Math.abs(rawSteer) < 0.01 && Math.abs(car.steerAngle) < 0.002) {
    car.steerAngle = 0;
  }

  // Track query & forgiving surface grip
  const trackQ = queryTrack(track, car.x, car.z, car.trackS);
  const absLat = Math.abs(trackQ.lateralOffset);
  let surface: SurfaceType = 'asphalt';
  if (absLat > trackQ.halfWidth + 1.55) {
    surface = 'gravel';
  } else if (
    absLat > trackQ.halfWidth - 0.35 &&
    ((trackQ.lateralOffset < 0 && trackQ.curbLeft) ||
      (trackQ.lateralOffset > 0 && trackQ.curbRight))
  ) {
    surface = 'curb';
  }
  car.surface = surface;

  let surfaceMu = 1.0;
  let surfaceRollRes = cfg.rollingResistance;
  if (surface === 'curb') {
    surfaceMu = 0.94;
    surfaceRollRes = cfg.rollingResistance * 1.25;
  } else if (surface === 'gravel') {
    surfaceMu = 0.7;
    surfaceRollRes = cfg.rollingResistance * 4.5;
  }

  // Automatic or manual gearbox handling (hysteresis prevents accidental reverse while braking)
  let throttle = rawThrottle;
  let brake = rawBrake;
  if (options.raceActive) {
    if (options.manualGearbox) {
      if (input.shiftUp && car.shiftCooldown <= 0 && car.gear < 6) {
        car.gear = car.gear === 0 ? 1 : car.gear + 1;
        car.shiftCooldown = 0.12;
        car.exhaustPop = 0.16;
      } else if (input.shiftDown && car.shiftCooldown <= 0 && car.gear > -1) {
        car.gear = car.gear === 1 ? -1 : car.gear - 1;
        car.shiftCooldown = 0.12;
        car.exhaustPop = 0.14;
      }
    } else {
      if (rawBrake > 0.35 && vLong < 0.35 && rawThrottle < 0.05) {
        if (car.gear >= 0) {
          car.gear = -1;
          car.shiftCooldown = 0.18;
        }
      } else if (rawThrottle > 0.1 && vLong > -0.8 && car.gear === -1) {
        car.gear = 1;
        car.shiftCooldown = 0.16;
      }

      if (car.gear === -1) {
        throttle = rawBrake;
        brake = rawThrottle;
      } else if (car.gear === 0) {
        car.gear = 1;
      }

      if (car.gear >= 1 && car.shiftCooldown <= 0) {
        if (car.rpm > cfg.redlineRpm * 0.96 && car.gear < 6 && throttle > 0.15) {
          car.gear++;
          car.shiftCooldown = 0.12;
          car.exhaustPop = 0.15;
        } else if (car.rpm < 4200 && car.gear > 1) {
          const lowerRatio = cfg.gearRatios[car.gear - 1] * cfg.finalDrive;
          const predictedRpm = (Math.abs(vLong) / cfg.wheelRadius) * (60 / (2 * Math.PI)) * Math.abs(lowerRatio);
          if (predictedRpm < cfg.redlineRpm * 0.86) {
            car.gear--;
            car.shiftCooldown = 0.12;
            car.exhaustPop = 0.12;
          }
        }
      }
    }
  }

  // Engine RPM coupled to driven wheels
  const gearRatio = cfg.gearRatios[car.gear === -1 ? 0 : Math.max(1, car.gear)] * cfg.finalDrive;
  const wheelAngularSpeed = vLong / cfg.wheelRadius;
  const coupledRpm = Math.abs(wheelAngularSpeed) * (60 / (2 * Math.PI)) * Math.abs(gearRatio);
  const targetRpm = options.raceActive
    ? clamp(Math.max(coupledRpm, cfg.idleRpm + throttle * 1650), cfg.idleRpm, cfg.maxRpm)
    : cfg.idleRpm + rawThrottle * 2400;
  car.rpm += (targetRpm - car.rpm) * Math.min(1, 14 * clampedDt);

  // Aero downforce & drag
  const downforce = 0.5 * AIR_DENSITY * cfg.downforceClA * vLong * vLong;
  const dragForce = 0.5 * AIR_DENSITY * cfg.dragAreaCdA * absSpeed * absSpeed;

  // Gentle slope gravity component along track tangent
  const slopeAlongCar = trackQ.tangent.y * (fx * trackQ.tangent.x + fz * trackQ.tangent.z);
  const gravityLongForce = -cfg.mass * GRAVITY * slopeAlongCar;

  // Dynamic 4-wheel weight transfer derived smoothly from chassis pitch/roll
  const estAccelLong = clamp(-car.suspPitch * (18 / 0.055), -16, 16);
  const estAccelLat = clamp(car.suspRoll * (20 / 0.075), -20, 20);

  const staticFront = cfg.mass * GRAVITY * cfg.weightDistFront + downforce * 0.44;
  const staticRear = cfg.mass * GRAVITY * (1 - cfg.weightDistFront) + downforce * 0.56;
  const deltaLong = (cfg.mass * estAccelLong * cfg.cgHeight) / cfg.wheelBase;
  const deltaLat = (cfg.mass * estAccelLat * cfg.cgHeight) / cfg.trackWidth;

  const frontAxleLoad = Math.max(1800, staticFront - deltaLong);
  const rearAxleLoad = Math.max(2000, staticRear + deltaLong);
  car.loadFL = Math.max(600, frontAxleLoad * 0.5 - deltaLat * 0.45);
  car.loadFR = Math.max(600, frontAxleLoad * 0.5 + deltaLat * 0.45);
  car.loadRL = Math.max(600, rearAxleLoad * 0.5 - deltaLat * 0.55);
  car.loadRR = Math.max(600, rearAxleLoad * 0.5 + deltaLat * 0.55);

  // Realistic staggered GT3 tire widths: wider rear tires prevent snap-oversteer!
  const frontPeakMu = cfg.tirePeakMu * surfaceMu * 0.96;
  const rearPeakMu = cfg.tirePeakMu * surfaceMu * 1.18;

  // Engine drive force at rear wheels (RWD GT3) with subtle drift exit turbo boost
  let driveTorque = 0;
  if (options.raceActive && car.gear !== 0 && car.shiftCooldown < 0.06) {
    const engineTorque = getEngineTorque(car.rpm);
    const boostMul = car.driftBoostTimer > 0 ? 1.2 : 1.0;
    const driftHoldMul = car.isDrifting && handbrake < 0.1 ? 1.12 : 1.0;
    driveTorque = engineTorque * throttle * gearRatio * cfg.drivetrainEfficiency * boostMul * driftHoldMul;
  } else if (options.raceActive && throttle < 0.05 && absSpeed > 2) {
    driveTorque = -Math.sign(vLong) * 320 * (car.rpm / cfg.maxRpm);
  }

  let rearLongForce = driveTorque / cfg.wheelRadius;
  let frontLongForce = 0;

  // Braking forces (62% front bias)
  car.absActive = false;
  car.tcsActive = false;
  if (brake > 0.01 && absSpeed > 0.08) {
    const dir = Math.sign(vLong || (car.gear === -1 ? -1 : 1));
    const maxFBrake = cfg.maxBrakeForce * 0.62 * brake;
    const maxRBrake = cfg.maxBrakeForce * 0.38 * brake;
    const fGripLimit = frontAxleLoad * frontPeakMu;
    const rGripLimit = rearAxleLoad * rearPeakMu;
    let fB = maxFBrake;
    let rB = maxRBrake;
    if (options.assistsEnabled) {
      if (fB > fGripLimit * 0.95) {
        fB = fGripLimit * 0.95;
        car.absActive = true;
      }
      if (rB > rGripLimit * 0.92) {
        rB = rGripLimit * 0.92;
        car.absActive = true;
      }
    }
    frontLongForce -= dir * fB;
    rearLongForce -= dir * rB;
  }

  // Handbrake unlocks rear end cleanly for controlled drifts without stalling to a halt
  const driftTrigger = handbrake > 0.1 && vLong > 7 && absSpeed > 7;
  if (handbrake > 0.01 && absSpeed > 0.3) {
    const hbDrag = driftTrigger && Math.abs(rawSteer) > 0.15 ? 0.32 : 1.0;
    rearLongForce -= Math.sign(vLong) * cfg.handbrakeForce * handbrake * hbDrag;
  }

  // Traction control limits rear wheelspin smoothly (relaxed slightly while drifting on power)
  const rearPeakLong = rearAxleLoad * rearPeakMu;
  if (options.assistsEnabled && !car.isDrifting && handbrake < 0.1 && rearLongForce > rearPeakLong * 0.9) {
    rearLongForce = rearPeakLong * 0.9;
    car.tcsActive = true;
  }

  // Compute tire slip angles (right-handed: +yawRate = LEFT turn, +steerAngle = RIGHT turn)
  // Place CG effectively balanced for neutral understeer-safe chassis dynamics
  const lf = cfg.wheelBase * 0.48;
  const lr = cfg.wheelBase * 0.52;
  const effectiveVLong = Math.max(Math.abs(vLong), 3.2);
  let alphaFront = 0;
  let alphaRear = 0;

  if (absSpeed > 0.6) {
    if (vLong >= -0.25) {
      alphaFront = Math.atan2(vLat - car.yawRate * lf, effectiveVLong) - car.steerAngle;
      alphaRear = Math.atan2(vLat + car.yawRate * lr, effectiveVLong);
    } else {
      // Reverse driving geometry
      alphaFront = Math.atan2(vLat - car.yawRate * lf, effectiveVLong) + car.steerAngle;
      alphaRear = Math.atan2(vLat + car.yawRate * lr, effectiveVLong);
    }
  }

  // Pacejka lateral force per axle (stiffer rear cornering stiffness for rock-solid straight-line tracking,
  // tapering cleanly during handbrake initiation and sustained powerslides)
  const frontLatForceRaw =
    -frontAxleLoad *
    pacejkaForce(alphaFront, cfg.tireStiffnessB * 0.95, cfg.tireShapeC, frontPeakMu);
  const preSlipAbs = Math.abs(preSlip);
  const activeDriftSlide =
    vLong > 7 && surface !== 'gravel' && (preSlipAbs > 0.16 || (driftTrigger && Math.abs(rawSteer) > 0.15));
  const rearGripScale =
    handbrake > 0.1
      ? 0.30
      : activeDriftSlide && throttle > 0.25
        ? 0.64
        : 1.0;
  const rearLatForceRaw =
    -rearAxleLoad *
    pacejkaForce(alphaRear, cfg.tireStiffnessB * 1.24, cfg.tireShapeC, rearPeakMu * rearGripScale);

  // Smooth combined friction ellipse with generous lateral retention so throttle-cornering never snap-spins
  const fCap = Math.max(500, frontAxleLoad * frontPeakMu);
  const rCap = Math.max(500, rearAxleLoad * rearPeakMu);
  const fUsedLong = clamp(Math.abs(frontLongForce) / fCap, 0, 0.95);
  const rUsedLong = clamp(Math.abs(rearLongForce) / rCap, 0, 0.95);

  const minLatRetention = options.assistsEnabled ? 0.62 : 0.44;
  const frontLatForce = frontLatForceRaw * Math.max(minLatRetention, Math.sqrt(Math.max(0.08, 1 - fUsedLong * fUsedLong)));
  const rearLatForce = rearLatForceRaw * Math.max(minLatRetention, Math.sqrt(Math.max(0.08, 1 - rUsedLong * rUsedLong)));

  frontLongForce = clamp(frontLongForce, -fCap, fCap);
  rearLongForce = clamp(rearLongForce, -rCap, rCap);

  // Total body-frame forces & yaw moment
  const dragLong = absSpeed > 0.05 ? -(vLong / absSpeed) * dragForce : 0;
  const rollResLong = absSpeed > 0.05 ? -Math.sign(vLong) * surfaceRollRes * cfg.mass * GRAVITY : 0;

  const cosS = Math.cos(car.steerAngle);
  const sinS = Math.sin(car.steerAngle);
  const totalLongForce =
    frontLongForce * cosS - frontLatForce * sinS + rearLongForce + dragLong + rollResLong + gravityLongForce;
  const frontLatBody = frontLatForce * cosS + frontLongForce * sinS;
  const totalLatForce = frontLatBody + rearLatForce;

  // Yaw stability, ESC counter-steer damping & smooth drift-kick / angle-hold assist
  const sideSlip = absSpeed > 3 ? Math.atan2(vLat, Math.max(3, Math.abs(vLong))) : 0;
  const excessSlip = Math.abs(sideSlip) > 0.04 ? sideSlip - Math.sign(sideSlip) * 0.04 : 0;
  // Handbrake + steer initiates a crisp tail-out rotation (negative yaw for right steer)
  const driftKickTorque =
    driftTrigger && Math.abs(rawSteer) > 0.12 && Math.abs(sideSlip) < 0.72
      ? -rawSteer * Math.min(1, vLong / 16) * 8600
      : 0;
  // During a drift, relax normal ESC inside the sweet spot (11°..48°), then smoothly cap past 50° so the car never spins backwards
  const inDriftAngle = Math.abs(sideSlip) > 0.16 && Math.abs(sideSlip) < 0.85;
  const overAngleCap = Math.abs(sideSlip) > 0.85 ? (sideSlip - Math.sign(sideSlip) * 0.85) : 0;
  const escTorque =
    options.assistsEnabled && vLong > 3
      ? handbrake > 0.1
        ? -overAngleCap * absSpeed * 950
        : inDriftAngle && throttle > 0.2
          ? -overAngleCap * absSpeed * 950
          : -excessSlip * absSpeed * 320 - overAngleCap * absSpeed * 950
      : -overAngleCap * absSpeed * 420;
  const yawDamping =
    handbrake > 0.1 || (activeDriftSlide && throttle > 0.25)
      ? 1650 + absSpeed * 20
      : options.assistsEnabled
        ? 3400 + absSpeed * 35
        : 1500 + absSpeed * 18;
  const yawMoment = -lf * frontLatBody + lr * rearLatForce + escTorque + driftKickTorque;
  const inertiaY = cfg.mass * 1.9;

  const aLong = totalLongForce / cfg.mass;
  const aLat = totalLatForce / cfg.mass;
  const yawAccel = (yawMoment - car.yawRate * yawDamping) / inertiaY;

  // Body-frame integration including rotating-frame Coriolis acceleration
  const nextVLong = vLong + (aLong - vLat * car.yawRate) * clampedDt;
  const nextVLat = vLat + (aLat + vLong * car.yawRate) * clampedDt;
  vLong = nextVLong;
  vLat = nextVLat;
  car.yawRate += yawAccel * clampedDt;

  // Clean low-speed settling & anti-creep
  if (!options.raceActive && absSpeed < 0.8) {
    vLong = 0;
    vLat = 0;
    car.yawRate = 0;
  } else if (brake > 0.1 && Math.hypot(vLong, vLat) < 0.65 && throttle < 0.05) {
    vLong *= 0.6;
    vLat *= 0.6;
    car.yawRate *= 0.5;
  } else if (Math.abs(rawThrottle) < 0.02 && Math.abs(rawBrake) < 0.02 && Math.hypot(vLong, vLat) < 0.25) {
    vLong *= 0.85;
    vLat *= 0.85;
    car.yawRate *= 0.8;
  }

  // Smooth lateral scrubbing when driving straight with zero steer so the car tracks dead straight
  if (Math.abs(rawSteer) < 0.01 && handbrake < 0.1 && absSpeed > 1.5 && Math.abs(sideSlip) < 0.18) {
    vLat *= Math.exp(-(options.assistsEnabled ? 5.5 : 2.2) * clampedDt);
  }

  if (Math.abs(vLong) < 1.2) {
    vLat *= Math.exp(-8 * clampedDt);
    car.yawRate *= Math.exp(-6 * clampedDt);
  }

  // Limit extreme spinout yaw rate
  car.yawRate = clamp(car.yawRate, -2.5, 2.5);

  // Convert back to world frame & integrate pose
  car.yaw += car.yawRate * clampedDt;
  const nSin = Math.sin(car.yaw);
  const nCos = Math.cos(car.yaw);
  const nFx = nSin;
  const nFz = nCos;
  const nRx = -nCos;
  const nRz = nSin;

  car.vx = vLong * nFx + vLat * nRx;
  car.vz = vLong * nFz + vLat * nRz;
  car.x += car.vx * clampedDt;
  car.z += car.vz * clampedDt;
  car.speed = vLong;
  car.wheelSpin += (vLong / cfg.wheelRadius) * clampedDt;
  car.throttleApplied = rawThrottle;
  car.brakeApplied = rawBrake;

  // Slip indicators for tire smoke, skidmarks & audio
  car.slipFront = clamp(Math.abs(alphaFront) * 2.2 + (car.absActive ? 0.4 : 0), 0, 1);
  car.slipRear = clamp(
    Math.abs(alphaRear) * 2.4 + (handbrake > 0.1 && absSpeed > 4 ? 0.68 : 0),
    0,
    1
  );

  // Drift state detection, combo scoring & clean exit boost
  const postSlipRad = absSpeed > 4 ? Math.atan2(vLat, Math.max(4, Math.abs(vLong))) : 0;
  const absDriftDeg = (Math.abs(postSlipRad) * 180) / Math.PI;
  car.driftAngleDeg = clamp((postSlipRad * 180) / Math.PI, -85, 85);

  const wasDrifting = car.isDrifting;
  const nowDrifting =
    options.raceActive &&
    vLong > 8 &&
    surface !== 'gravel' &&
    absDriftDeg >= (wasDrifting ? 7.5 : 9.5);
  car.isDrifting = nowDrifting;

  if (nowDrifting) {
    car.driftDuration += clampedDt;
    car.driftComboTimer = 2.4;
    const angleFactor = clamp(absDriftDeg / 26, 0.35, 2.4);
    const speedFactor = clamp(vLong / 22, 0.5, 2.1);
    const mult =
      car.driftDuration >= 4.5
        ? 5
        : car.driftDuration >= 3.0
          ? 4
          : car.driftDuration >= 1.8
            ? 3
            : car.driftDuration >= 0.75
              ? 2
              : 1;
    car.driftMultiplier = Math.max(car.driftMultiplier, mult);
    car.driftChainScore += angleFactor * speedFactor * 185 * clampedDt;
    car.slipRear = Math.max(car.slipRear, clamp(absDriftDeg / 35, 0.44, 1));
  } else {
    if (wasDrifting && car.driftDuration >= 0.7 && vLong > 10) {
      // Reward clean drift exit with subtle acceleration boost
      car.driftBoostTimer = Math.max(car.driftBoostTimer, 0.65);
      car.exhaustPop = Math.max(car.exhaustPop, 0.24);
    }
    car.driftDuration = 0;
    if (car.driftComboTimer > 0) {
      car.driftComboTimer = Math.max(0, car.driftComboTimer - clampedDt);
      if (car.driftComboTimer === 0 && car.driftChainScore > 0) {
        car.driftScore += Math.round(car.driftChainScore * car.driftMultiplier);
        car.driftChainScore = 0;
        car.driftMultiplier = 1;
      }
    }
  }

  // Suspension visual pitch, roll & curb heave
  const targetPitch = clamp((-aLong / 18) * 0.055, -0.065, 0.065);
  const targetRoll = clamp((aLat / 20) * 0.075, -0.085, 0.085);
  car.suspPitch += (targetPitch - car.suspPitch) * Math.min(1, 9.5 * clampedDt);
  car.suspRoll += (targetRoll - car.suspRoll) * Math.min(1, 10.5 * clampedDt);
  const curbBump =
    surface === 'curb' && absSpeed > 5
      ? Math.sin(car.x * 3.1 + car.z * 3.1) * 0.02
      : surface === 'gravel' && absSpeed > 4
        ? Math.sin(car.x * 4.7 - car.z * 3.9) * 0.018
        : 0;
  car.suspHeave += (curbBump - car.suspHeave) * Math.min(1, 18 * clampedDt);

  // Brake disc heat glow
  const heatUp = rawBrake > 0.25 && absSpeed > 8 ? rawBrake * Math.min(1, absSpeed / 40) * 1.4 : -0.35;
  car.brakeTemp = clamp(car.brakeTemp + heatUp * clampedDt, 0, 1);

  // Barrier collision clamping using track spline signed distance
  const postQ = queryTrack(track, car.x, car.z, car.trackS);
  let clampedLat = postQ.lateralOffset;
  const barrierLimit = postQ.halfWidth + postQ.runoffWidth - cfg.carHalfWidth - 0.35;
  if (Math.abs(postQ.lateralOffset) > barrierLimit) {
    const side = Math.sign(postQ.lateralOffset);
    const excess = Math.abs(postQ.lateralOffset) - barrierLimit;
    car.x -= postQ.right.x * side * excess;
    car.z -= postQ.right.z * side * excess;
    clampedLat = side * barrierLimit;

    const vn = car.vx * postQ.right.x * side + car.vz * postQ.right.z * side;
    if (vn > 0) {
      const restitution = 0.18;
      car.vx -= (1 + restitution) * vn * postQ.right.x * side;
      car.vz -= (1 + restitution) * vn * postQ.right.z * side;
      car.vx *= 0.92;
      car.vz *= 0.92;
      car.yawRate *= 0.45;
      if (vn > 2.2) {
        car.lastImpactSpeed = Math.max(car.lastImpactSpeed, vn);
      }
      // Hard wall slam drops unbanked drift chain
      if (vn > 3.2 && car.driftChainScore > 25) {
        car.driftChainScore = 0;
        car.driftMultiplier = 1;
        car.driftComboTimer = 0;
        car.driftDuration = 0;
        car.driftFailedFlash = 0.95;
      }
    }
  }

  // Ground car flush on elevated/banked track surface
  car.y = postQ.elevation;
  car.vy = 0;

  // Off-track timer for auto-recovery hint
  if (surface === 'gravel' && absSpeed < 2.5 && options.raceActive) {
    car.offTrackTime += clampedDt;
  } else {
    car.offTrackTime = 0;
  }

  // Wrong-way detection
  const headingDotTrack = nFx * postQ.tangent.x + nFz * postQ.tangent.z;
  car.wrongWay = options.raceActive && absSpeed > 3.5 && headingDotTrack < -0.45;

  // Track progress & sector / lap timing
  const prevS = car.trackS;
  const newS = postQ.s;
  car.trackS = newS;
  car.trackDist = clampedLat;

  const newSector = getSectorFromS(newS);
  let completedLap = false;
  let crossedFinish = false;

  if (options.raceActive && !car.finished) {
    car.currentLapTime = Math.max(0, options.raceTime - car.lapStartTime);

    // Advance sector checkpoint monotonically
    if (newSector === 0 && car.maxSectorThisLap < 0) {
      car.maxSectorThisLap = 0;
    } else if (newSector === car.maxSectorThisLap + 1) {
      car.maxSectorThisLap = newSector;
    }

    // Crossing start/finish line forward (s wraps from >0.85 to <0.15)
    if (prevS > 0.82 && newS < 0.18 && headingDotTrack > 0.1) {
      if (car.maxSectorThisLap >= 2) {
        // Valid completed lap!
        const lapTime = options.raceTime - car.lapStartTime;
        if (lapTime > 8) {
          car.lastLapTime = lapTime;
          if (car.bestLapTime === null || lapTime < car.bestLapTime) {
            car.bestLapTime = lapTime;
          }
          completedLap = true;
          car.lapStartTime = options.raceTime;
          car.currentLapTime = 0;
          car.maxSectorThisLap = 0;
          if (car.lap >= options.totalLaps) {
            car.finished = true;
            car.finishTime = options.raceTime;
            crossedFinish = true;
          } else {
            car.lap += 1;
          }
        }
      } else if (car.totalProgress < 0) {
        // Initial launch crossing start line on Lap 1
        car.maxSectorThisLap = 0;
        car.lapStartTime = options.raceTime;
      }
    }

    // Monotonic progress metric for race standings
    if (car.finished) {
      car.totalProgress = options.totalLaps + 1;
    } else if (car.lap === 1 && car.maxSectorThisLap < 0 && newS > 0.7) {
      car.totalProgress = newS - 1;
    } else {
      car.totalProgress = car.lap - 1 + newS;
    }
  } else if (!options.raceActive) {
    car.totalProgress = newS > 0.7 ? newS - 1 : newS;
  }

  return { crossedFinish, completedLap, surface };
}

export function resolveCarCollisions(cars: CarPhysicsState[], radius = GT3_CONFIG.carRadius): void {
  const minDist = radius * 2.02;
  const minDistSq = minDist * minDist;

  for (let i = 0; i < cars.length; i++) {
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i];
      const b = cars[j];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const dSq = dx * dx + dz * dz;
      if (dSq > 1e-6 && dSq < minDistSq) {
        const dist = Math.sqrt(dSq);
        const nx = dx / dist;
        const nz = dz / dist;
        const overlap = minDist - dist;

        // Positional separation
        a.x -= nx * overlap * 0.5;
        a.z -= nz * overlap * 0.5;
        b.x += nx * overlap * 0.5;
        b.z += nz * overlap * 0.5;

        // Elastic velocity impulse along contact normal
        const rvx = b.vx - a.vx;
        const rvz = b.vz - a.vz;
        const velAlongNormal = rvx * nx + rvz * nz;
        if (velAlongNormal < 0) {
          const restitution = 0.35;
          const jImp = (-(1 + restitution) * velAlongNormal) * 0.5;
          a.vx -= jImp * nx;
          a.vz -= jImp * nz;
          b.vx += jImp * nx;
          b.vz += jImp * nz;

          const impact = Math.abs(velAlongNormal);
          if (impact > 1.8) {
            a.lastImpactSpeed = Math.max(a.lastImpactSpeed, impact);
            b.lastImpactSpeed = Math.max(b.lastImpactSpeed, impact);
          }
        }
      }
    }
  }
}

export function resetCarToTrack(car: CarPhysicsState, track: TrackData): void {
  const sample = sampleTrackAtS(track, car.trackS);
  car.x = sample.pos.x;
  car.y = sample.pos.y;
  car.z = sample.pos.z;
  car.vx = 0;
  car.vy = 0;
  car.vz = 0;
  car.yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
  car.yawRate = 0;
  car.steerAngle = 0;
  car.speed = 0;
  car.gear = 1;
  car.rpm = GT3_CONFIG.idleRpm;
  car.slipFront = 0;
  car.slipRear = 0;
  car.offTrackTime = 0;
  car.wrongWay = false;
  car.isDrifting = false;
  car.driftAngleDeg = 0;
  car.driftChainScore = 0;
  car.driftMultiplier = 1;
  car.driftComboTimer = 0;
  car.driftDuration = 0;
  car.driftBoostTimer = 0;
  car.driftFailedFlash = 0;
}
