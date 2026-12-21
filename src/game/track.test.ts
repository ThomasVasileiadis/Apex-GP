import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTrack, getGridSpawn, queryTrack, sampleTrackAtS } from './track';

test('riviera track forms a closed continuous loop with valid tangents and elevations', () => {
  const track = buildTrack('riviera');
  assert.ok(track.totalLength > 1200, 'track length should exceed 1200m');
  assert.equal(track.samples.length, track.sampleCount);

  const sStart = sampleTrackAtS(track, 0);
  const sWrap = sampleTrackAtS(track, 1);
  assert.ok(Math.hypot(sStart.pos.x - sWrap.pos.x, sStart.pos.z - sWrap.pos.z) < 0.01);

  const tangentLen = Math.hypot(sStart.tangent.x, sStart.tangent.y, sStart.tangent.z);
  assert.ok(Math.abs(tangentLen - 1) < 1e-3);
});

test('alpine track generates distinct elevation changes', () => {
  const track = buildTrack('alpine');
  const ys = track.samples.map((s) => s.pos.y);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  assert.ok(maxY - minY > 18, `expected significant elevation range, got ${maxY - minY}`);
});

test('queryTrack computes accurate lateral offset on left and right sides', () => {
  const track = buildTrack('riviera');
  const sMid = sampleTrackAtS(track, 0.25);

  const rightX = sMid.pos.x + sMid.right.x * 4.5;
  const rightZ = sMid.pos.z + sMid.right.z * 4.5;
  const qRight = queryTrack(track, rightX, rightZ, 0.25);
  assert.ok(Math.abs(qRight.lateralOffset - 4.5) < 0.25, `expected +4.5, got ${qRight.lateralOffset}`);

  const leftX = sMid.pos.x - sMid.right.x * 3.2;
  const leftZ = sMid.pos.z - sMid.right.z * 3.2;
  const qLeft = queryTrack(track, leftX, leftZ, 0.25);
  assert.ok(Math.abs(qLeft.lateralOffset + 3.2) < 0.25, `expected -3.2, got ${qLeft.lateralOffset}`);
});

test('grid spawns are staggered cleanly behind start/finish line without overlapping', () => {
  const track = buildTrack('riviera');
  const spawns = Array.from({ length: 6 }, (_, i) => getGridSpawn(track, i));
  for (let i = 0; i < spawns.length; i++) {
    assert.ok(spawns[i].s > 0.9, 'spawn should sit behind start line');
    for (let j = i + 1; j < spawns.length; j++) {
      const dist = Math.hypot(spawns[i].x - spawns[j].x, spawns[i].z - spawns[j].z);
      assert.ok(dist > 5.5, `grid slots ${i} and ${j} too close: ${dist}`);
    }
  }
});
