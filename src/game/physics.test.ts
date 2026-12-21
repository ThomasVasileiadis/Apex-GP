import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrack, sampleTrackAtS } from './track';
import {
  createCarState,
  getEngineTorque,
  pacejkaForce,
  resolveCarCollisions,
  stepCarPhysics,
} from './physics';

test('engine torque curve peaks in mid-to-high RPM band and cuts near limiter', () => {
  const low = getEngineTorque(1500);
  const peak = getEngineTorque(5600);
  const over = getEngineTorque(8700);
  assert.ok(peak > low, 'midrange torque should exceed idle torque');
  assert.ok(over < 100, 'rev limiter should cut torque past max RPM');
});

test('Pacejka lateral force curve is odd-symmetric and saturates realistically', () => {
  const fPos = pacejkaForce(0.12, 9.2, 1.45, 1.4);
  const fNeg = pacejkaForce(-0.12, 9.2, 1.45, 1.4);
  assert.ok(Math.abs(fPos + fNeg) < 1e-6);
  assert.ok(fPos > 0.8 && fPos <= 1.41);
});

test('car accelerates smoothly under full throttle and shifts up through gears', () => {
  const track = buildTrack('riviera');
  const car = createCarState('p1', track, 0);
  for (let i = 0; i < 720; i++) {
    stepCarPhysics(
      car,
      { throttle: 1, brake: 0, steer: 0, handbrake: 0 },
      track,
      1 / 120,
      { assistsEnabled: true, totalLaps: 3, raceTime: i / 120, raceActive: true }
    );
  }
  assert.ok(car.speed > 42, `expected strong GT3 acceleration > 42 m/s (151 km/h in 6s), got ${car.speed}`);
  assert.ok(car.gear >= 3, `expected automatic upshift to >= 3rd gear, got ${car.gear}`);
});

test('steering right turns car toward right vector (negative yaw in right-handed coords)', () => {
  const track = buildTrack('riviera');
  const car = createCarState('p1', track, 0);
  // Start on straight facing +Z
  const s0 = sampleTrackAtS(track, 0.02);
  car.x = s0.pos.x;
  car.z = s0.pos.z;
  car.y = s0.pos.y;
  car.yaw = Math.atan2(s0.tangent.x, s0.tangent.z);
  car.vx = s0.tangent.x * 20;
  car.vz = s0.tangent.z * 20;
  car.speed = 20;
  const startYaw = car.yaw;

  for (let i = 0; i < 60; i++) {
    stepCarPhysics(
      car,
      { throttle: 0.4, brake: 0, steer: 0.8, handbrake: 0 },
      track,
      1 / 120,
      { assistsEnabled: true, totalLaps: 3, raceTime: i / 120, raceActive: true }
    );
  }
  assert.ok(car.yaw < startYaw - 0.1, `expected right turn yaw decrease, start=${startYaw}, end=${car.yaw}`);
});

test('braking slows vehicle to a stop and activates ABS indicator under hard braking', () => {
  const track = buildTrack('riviera');
  const car = createCarState('p1', track, 0);
  const s0 = sampleTrackAtS(track, 0.02);
  car.x = s0.pos.x;
  car.z = s0.pos.z;
  car.yaw = Math.atan2(s0.tangent.x, s0.tangent.z);
  car.vx = s0.tangent.x * 38;
  car.vz = s0.tangent.z * 38;
  car.speed = 38;
  car.gear = 4;

  let sawAbs = false;
  let minSpeed = car.speed;
  for (let i = 0; i < 420; i++) {
    stepCarPhysics(
      car,
      { throttle: 0, brake: 1, steer: 0, handbrake: 0 },
      track,
      1 / 120,
      { assistsEnabled: true, totalLaps: 3, raceTime: i / 120, raceActive: true }
    );
    if (car.absActive) sawAbs = true;
    if (Math.abs(car.speed) < minSpeed) minSpeed = Math.abs(car.speed);
  }
  assert.ok(sawAbs, 'expected ABS to modulate under threshold braking');
  assert.ok(minSpeed < 1.5, `expected car to brake down to near stop, minSpeed=${minSpeed}`);
});

test('car stays clamped inside track barriers when driven sideways into wall', () => {
  const track = buildTrack('riviera');
  const car = createCarState('p1', track, 0);
  const s0 = sampleTrackAtS(track, 0.02);
  car.x = s0.pos.x + s0.right.x * 25; // way outside barrier
  car.z = s0.pos.z + s0.right.z * 25;
  car.vx = s0.right.x * 15;
  car.vz = s0.right.z * 15;

  stepCarPhysics(
    car,
    { throttle: 0, brake: 0, steer: 0, handbrake: 0 },
    track,
    1 / 120,
    { assistsEnabled: true, totalLaps: 3, raceTime: 1, raceActive: true }
  );
  assert.ok(
    Math.abs(car.trackDist) <= track.halfWidth + track.runoffWidth,
    `car escaped track barrier: lateral=${car.trackDist}`
  );
});

test('car-to-car collision separates overlapping cars and exchanges impulse', () => {
  const track = buildTrack('riviera');
  const a = createCarState('a', track, 0);
  const b = createCarState('b', track, 1);
  a.x = 0;
  a.z = 0;
  a.vx = 10;
  a.vz = 0;
  b.x = 1.6;
  b.z = 0;
  b.vx = -5;
  b.vz = 0;

  resolveCarCollisions([a, b]);
  assert.ok(b.x - a.x > 2.6, 'overlapping cars should separate cleanly');
  assert.ok(a.vx < 10 && b.vx > -5, 'elastic impulse should transfer velocity');
});

test('full-throttle cornering stays controlled without snap-spinning out', () => {
  const track = buildTrack('riviera');
  const car = createCarState('p1', track, 0);
  const s0 = sampleTrackAtS(track, 0.02);
  car.x = s0.pos.x;
  car.z = s0.pos.z;
  car.y = s0.pos.y;
  car.yaw = Math.atan2(s0.tangent.x, s0.tangent.z);
  car.vx = s0.tangent.x * 28;
  car.vz = s0.tangent.z * 28;
  car.speed = 28;
  car.gear = 3;

  let maxYawRate = 0;
  let maxAbsSlip = 0;
  for (let i = 0; i < 180; i++) {
    stepCarPhysics(
      car,
      { throttle: 1, brake: 0, steer: 0.8, handbrake: 0 },
      track,
      1 / 120,
      { assistsEnabled: true, totalLaps: 3, raceTime: i / 120, raceActive: true }
    );
    maxYawRate = Math.max(maxYawRate, Math.abs(car.yawRate));
    const vLong = car.vx * Math.sin(car.yaw) + car.vz * Math.cos(car.yaw);
    const vLat = car.vx * -Math.cos(car.yaw) + car.vz * Math.sin(car.yaw);
    const slip = Math.abs(Math.atan2(vLat, Math.max(3, Math.abs(vLong))));
    maxAbsSlip = Math.max(maxAbsSlip, slip);
  }
  assert.ok(maxYawRate < 1.8, `expected bounded yaw rate without spinout, got ${maxYawRate}`);
  assert.ok(maxAbsSlip < 0.45, `expected rear grip to prevent snap-spin, got slip=${maxAbsSlip} rad`);
});

test('releasing steering self-centers quickly and damps yaw rate cleanly', () => {
  const track = buildTrack('riviera');
  const car = createCarState('p1', track, 0);
  const s0 = sampleTrackAtS(track, 0.02);
  car.x = s0.pos.x;
  car.z = s0.pos.z;
  car.y = s0.pos.y;
  car.yaw = Math.atan2(s0.tangent.x, s0.tangent.z);
  car.vx = s0.tangent.x * 24;
  car.vz = s0.tangent.z * 24;
  car.speed = 24;
  car.gear = 3;

  for (let i = 0; i < 48; i++) {
    stepCarPhysics(
      car,
      { throttle: 0.6, brake: 0, steer: 1, handbrake: 0 },
      track,
      1 / 120,
      { assistsEnabled: true, totalLaps: 3, raceTime: i / 120, raceActive: true }
    );
  }
  assert.ok(Math.abs(car.steerAngle) > 0.08, 'car should have turned wheels before release');

  for (let i = 0; i < 48; i++) {
    stepCarPhysics(
      car,
      { throttle: 0.6, brake: 0, steer: 0, handbrake: 0 },
      track,
      1 / 120,
      { assistsEnabled: true, totalLaps: 3, raceTime: (48 + i) / 120, raceActive: true }
    );
  }
  assert.ok(Math.abs(car.steerAngle) < 0.005, `expected fast self-centering, got steerAngle=${car.steerAngle}`);
  assert.ok(Math.abs(car.yawRate) < 0.12, `expected yaw rate to settle cleanly, got ${car.yawRate}`);
});

test('reverse steering rotates nose opposite to forward turn (tail follows steering input)', () => {
  const track = buildTrack('riviera');
  const car = createCarState('p1', track, 0);
  const s0 = sampleTrackAtS(track, 0.02);
  car.x = s0.pos.x;
  car.z = s0.pos.z;
  car.y = s0.pos.y;
  car.yaw = Math.atan2(s0.tangent.x, s0.tangent.z);
  car.gear = -1;
  car.vx = -s0.tangent.x * 6;
  car.vz = -s0.tangent.z * 6;
  car.speed = -6;
  const startYaw = car.yaw;

  for (let i = 0; i < 60; i++) {
    stepCarPhysics(
      car,
      { throttle: 0, brake: 0.6, steer: 0.8, handbrake: 0 },
      track,
      1 / 120,
      { assistsEnabled: true, totalLaps: 3, raceTime: i / 120, raceActive: true }
    );
  }
  assert.ok(car.yaw > startYaw + 0.05, `expected reversing with right steer to swing tail right (yaw+), start=${startYaw}, end=${car.yaw}`);
});

test('braking from speed does not prematurely shift into reverse while moving forward', () => {
  const track = buildTrack('riviera');
  const car = createCarState('p1', track, 0);
  const s0 = sampleTrackAtS(track, 0.02);
  car.x = s0.pos.x;
  car.z = s0.pos.z;
  car.yaw = Math.atan2(s0.tangent.x, s0.tangent.z);
  car.vx = s0.tangent.x * 25;
  car.vz = s0.tangent.z * 25;
  car.speed = 25;
  car.gear = 3;

  for (let i = 0; i < 240; i++) {
    stepCarPhysics(
      car,
      { throttle: 0, brake: 1, steer: 0, handbrake: 0 },
      track,
      1 / 120,
      { assistsEnabled: true, totalLaps: 3, raceTime: i / 120, raceActive: true }
    );
    if (car.speed > 0.5) {
      assert.ok(car.gear >= 1, `should stay in forward gear while vLong=${car.speed}, got gear=${car.gear}`);
    }
  }
});

test('resolveCarCollisions is completely deterministic across identical contacts', () => {
  const track = buildTrack('riviera');
  const runOnce = () => {
    const a = createCarState('a', track, 0);
    const b = createCarState('b', track, 1);
    a.x = 0;
    a.z = 0;
    a.vx = 12;
    a.vz = 2;
    a.yawRate = 0.2;
    b.x = 1.4;
    b.z = 0.3;
    b.vx = -6;
    b.vz = -1;
    b.yawRate = -0.1;
    resolveCarCollisions([a, b]);
    return { a, b };
  };
  const r1 = runOnce();
  const r2 = runOnce();
  assert.deepEqual(r1, r2, 'identical collisions must yield identical states');
});

test('handbrake + steer initiates a controlled drift and builds chain score without spinning out', () => {
  const track = buildTrack('riviera');
  const car = createCarState('p1', track, 0);
  const s0 = sampleTrackAtS(track, 0.02);
  car.x = s0.pos.x;
  car.z = s0.pos.z;
  car.y = s0.pos.y;
  car.yaw = Math.atan2(s0.tangent.x, s0.tangent.z);
  car.vx = s0.tangent.x * 26;
  car.vz = s0.tangent.z * 26;
  car.speed = 26;
  car.gear = 3;

  let sawDrift = false;
  let maxAngle = 0;
  for (let i = 0; i < 150; i++) {
    // Initiate with handbrake + right steer, then hold on power
    const hb = i < 45 ? 1 : 0;
    const throttle = i < 45 ? 0.5 : 1;
    stepCarPhysics(
      car,
      { throttle, brake: 0, steer: 0.9, handbrake: hb },
      track,
      1 / 120,
      { assistsEnabled: true, totalLaps: 3, raceTime: i / 120, raceActive: true }
    );
    if (car.isDrifting) sawDrift = true;
    maxAngle = Math.max(maxAngle, Math.abs(car.driftAngleDeg));
  }
  assert.ok(sawDrift, 'expected handbrake + steer to enter drift state');
  assert.ok(car.driftChainScore > 20, `expected drift chain score to accumulate, got ${car.driftChainScore}`);
  assert.ok(maxAngle < 70, `expected drift angle protection to prevent spinout, got ${maxAngle} deg`);
});

test('straightening out after a clean drift grants exit boost and banks score after combo timer', () => {
  const track = buildTrack('riviera');
  const car = createCarState('p1', track, 0);
  const s0 = sampleTrackAtS(track, 0.02);
  car.x = s0.pos.x;
  car.z = s0.pos.z;
  car.y = s0.pos.y;
  car.yaw = Math.atan2(s0.tangent.x, s0.tangent.z);
  car.vx = s0.tangent.x * 28;
  car.vz = s0.tangent.z * 28;
  car.speed = 28;
  car.gear = 3;

  // Hold drift long enough (> 0.7s) to qualify for exit boost
  for (let i = 0; i < 150; i++) {
    stepCarPhysics(
      car,
      { throttle: 0.9, brake: 0, steer: 0.85, handbrake: i < 40 ? 1 : 0 },
      track,
      1 / 120,
      { assistsEnabled: true, totalLaps: 3, raceTime: i / 120, raceActive: true }
    );
  }
  const expectedMin = Math.round(car.driftChainScore);
  assert.ok(expectedMin > 0, 'should have unbanked drift points before exit');

  // Re-center yaw & position onto a clean straight while preserving the slide velocity
  const sExit = sampleTrackAtS(track, 0.02);
  const spd = Math.hypot(car.vx, car.vz);
  car.x = sExit.pos.x;
  car.z = sExit.pos.z;
  car.yaw = Math.atan2(sExit.tangent.x, sExit.tangent.z);
  car.vx = sExit.tangent.x * spd;
  car.vz = sExit.tangent.z * spd;
  car.speed = spd;
  car.trackS = 0.02;

  let sawExitBoost = false;
  for (let i = 0; i < 420; i++) {
    stepCarPhysics(
      car,
      { throttle: 0.8, brake: 0, steer: 0, handbrake: 0 },
      track,
      1 / 120,
      { assistsEnabled: true, totalLaps: 3, raceTime: (150 + i) / 120, raceActive: true }
    );
    if (car.driftBoostTimer > 0) sawExitBoost = true;
  }
  assert.ok(sawExitBoost, 'expected clean drift exit boost after straightening');
  assert.ok(car.driftScore >= expectedMin, `expected drift chain to bank into driftScore, got ${car.driftScore}`);
  assert.equal(car.driftChainScore, 0, 'unbanked chain should clear after banking');
});

test('hard wall slam drops unbanked drift chain score', () => {
  const track = buildTrack('riviera');
  const car = createCarState('p1', track, 0);
  const s0 = sampleTrackAtS(track, 0.02);
  car.x = s0.pos.x + s0.right.x * 24;
  car.z = s0.pos.z + s0.right.z * 24;
  car.vx = s0.right.x * 16;
  car.vz = s0.right.z * 16;
  car.driftChainScore = 400;
  car.driftMultiplier = 2;
  car.driftComboTimer = 2.0;

  stepCarPhysics(
    car,
    { throttle: 0, brake: 0, steer: 0, handbrake: 0 },
    track,
    1 / 120,
    { assistsEnabled: true, totalLaps: 3, raceTime: 1, raceActive: true }
  );
  assert.equal(car.driftChainScore, 0, 'hard wall slam should drop unbanked drift points');
  assert.equal(car.driftMultiplier, 1, 'multiplier should reset to 1');
  assert.ok(car.driftFailedFlash > 0, 'drift failed flash should trigger');
});


