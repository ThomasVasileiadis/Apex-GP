import type { CarInput, CarPhysicsState } from './types';
import { sampleTrackAtS, wrapS, type TrackData } from './track';

function normalizeAngle(a: number): number {
  let r = a;
  while (r > Math.PI) r -= Math.PI * 2;
  while (r < -Math.PI) r += Math.PI * 2;
  return r;
}

export function computeAIInput(
  car: CarPhysicsState,
  allCars: CarPhysicsState[],
  track: TrackData,
  skill = 0.92,
  preferredLane = 0
): CarInput {
  const speed = Math.max(0, car.speed);
  const lookAheadMeters = Math.min(46, Math.max(18, 16 + speed * 0.55));
  const lookAheadS = wrapS(car.trackS + lookAheadMeters / track.totalLength);
  const targetSample = sampleTrackAtS(track, lookAheadS);

  // Use subtle apex cutting based on upcoming curvature + preferred lane
  let desiredLat = preferredLane * (targetSample.halfWidth * 0.32);
  if (Math.abs(targetSample.curvature) > 0.008) {
    desiredLat = Math.sign(targetSample.curvature) * targetSample.halfWidth * 0.42;
  }

  // Overtaking avoidance if a slower car is right ahead
  for (let i = 0; i < allCars.length; i++) {
    const other = allCars[i];
    if (other.id === car.id) continue;
    let ds = other.trackS - car.trackS;
    if (ds < -0.5) ds += 1;
    if (ds > 0.5) ds -= 1;
    const distAhead = ds * track.totalLength;
    if (distAhead > 3 && distAhead < 24) {
      const latDiff = other.trackDist - car.trackDist;
      if (Math.abs(latDiff) < 3.6) {
        desiredLat = other.trackDist > 0 ? -targetSample.halfWidth * 0.45 : targetSample.halfWidth * 0.45;
        break;
      }
    }
  }

  const tx = targetSample.pos.x + targetSample.right.x * desiredLat;
  const tz = targetSample.pos.z + targetSample.right.z * desiredLat;
  const desiredYaw = Math.atan2(tx - car.x, tz - car.z);
  const angleError = normalizeAngle(desiredYaw - car.yaw);

  // In right-handed coords: angleError < 0 means target is to the RIGHT (+steer), yawRate < 0 means turning RIGHT.
  const steer = Math.max(-1, Math.min(1, -angleError * 2.15 + car.yawRate * 0.14));

  // Speed target check at current & slightly ahead points
  const nearSample = sampleTrackAtS(track, wrapS(car.trackS + 14 / track.totalLength));
  const farSample = sampleTrackAtS(track, wrapS(car.trackS + 34 / track.totalLength));
  const targetSpeed =
    Math.min(targetSample.targetSpeed, nearSample.targetSpeed * 1.05, farSample.targetSpeed * 1.12) *
    (0.76 + skill * 0.23);

  let throttle = 0;
  let brake = 0;
  const speedDiff = targetSpeed - speed;

  if (speedDiff > 1.5) {
    throttle = Math.min(1, 0.45 + speedDiff * 0.08);
  } else if (speedDiff > -2.5) {
    throttle = Math.max(0.1, 0.5 + speedDiff * 0.1);
  } else {
    brake = Math.min(1, (-speedDiff - 2) * 0.14);
  }

  // Lift slightly when steering hard
  if (Math.abs(angleError) > 0.35 && speed > 18) {
    throttle *= 0.45;
    brake = Math.max(brake, 0.25);
  }

  return {
    throttle,
    brake,
    steer,
    handbrake: 0,
  };
}
