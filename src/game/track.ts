import type { TrackId, Vec3 } from './types';

export interface TrackSample {
  s: number; // 0..1 normalized arc length
  dist: number; // cumulative arc length (m)
  pos: Vec3;
  tangent: Vec3; // normalized forward
  right: Vec3; // normalized right (tangent x up)
  up: Vec3; // tilted normal for banking
  curvature: number; // signed rad/m (+ = turning right)
  bank: number; // radians
  halfWidth: number; // half road width (m)
  runoffWidth: number; // extra gravel/grass width to barrier (m)
  curbLeft: boolean;
  curbRight: boolean;
  targetSpeed: number; // ideal racing speed (m/s) for AI
}

export interface TrackData {
  id: TrackId;
  totalLength: number;
  halfWidth: number;
  runoffWidth: number;
  samples: TrackSample[];
  sampleCount: number;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  waterLevel: number | null;
}

export interface TrackQueryResult {
  sampleIndex: number;
  s: number;
  distAlong: number;
  center: Vec3;
  tangent: Vec3;
  right: Vec3;
  up: Vec3;
  lateralOffset: number; // signed m (+ = right of centerline)
  elevation: number;
  halfWidth: number;
  runoffWidth: number;
  bank: number;
  curvature: number;
  curbLeft: boolean;
  curbRight: boolean;
}

// Control points for Riviera GP (counter-clockwise fast coastal circuit)
// Facing roughly +Z at the start/finish straight.
const RIVIERA_POINTS: { x: number; y: number; z: number; bank?: number }[] = [
  { x: 0, y: 1.5, z: 0, bank: 0 },
  { x: 0, y: 1.6, z: 120, bank: 0 },
  { x: 0, y: 2.2, z: 245, bank: 0 },
  { x: 32, y: 4.5, z: 328, bank: -0.04 }, // sweeping T1 right
  { x: 118, y: 8.0, z: 365, bank: -0.03 },
  { x: 205, y: 12.0, z: 332, bank: 0.02 }, // hill climb chicane entry
  { x: 248, y: 13.5, z: 255, bank: 0.03 },
  { x: 222, y: 11.0, z: 165, bank: 0 }, // fast S bend
  { x: 280, y: 7.5, z: 95, bank: -0.04 },
  { x: 350, y: 4.0, z: 32, bank: -0.05 }, // coastal hairpin entry
  { x: 345, y: 2.5, z: -55, bank: -0.06 },
  { x: 270, y: 2.0, z: -102, bank: -0.03 },
  { x: 185, y: 1.8, z: -78, bank: 0.02 },
  { x: 115, y: 1.5, z: -135, bank: -0.04 }, // harbor loop
  { x: 42, y: 1.5, z: -175, bank: -0.05 },
  { x: -16, y: 1.5, z: -135, bank: -0.03 },
  { x: -6, y: 1.5, z: -70, bank: 0 },
];

// Control points for Alpine Pass (technical elevation circuit)
const ALPINE_POINTS: { x: number; y: number; z: number; bank?: number }[] = [
  { x: 0, y: 10.0, z: 0, bank: 0 },
  { x: 0, y: 10.5, z: 130, bank: 0 },
  { x: 14, y: 14.0, z: 235, bank: -0.03 },
  { x: 92, y: 22.0, z: 295, bank: -0.06 }, // uphill hairpin
  { x: 165, y: 28.0, z: 255, bank: -0.05 },
  { x: 145, y: 31.0, z: 175, bank: 0.03 },
  { x: 225, y: 33.5, z: 130, bank: -0.04 }, // summit sweep
  { x: 315, y: 31.0, z: 158, bank: -0.03 },
  { x: 365, y: 24.0, z: 85, bank: -0.06 }, // steep downhill switchback
  { x: 315, y: 17.5, z: -10, bank: 0.02 },
  { x: 248, y: 15.0, z: -75, bank: -0.04 },
  { x: 280, y: 12.0, z: -158, bank: -0.06 },
  { x: 205, y: 9.5, z: -205, bank: -0.05 },
  { x: 112, y: 9.0, z: -158, bank: 0.03 },
  { x: 48, y: 9.5, z: -190, bank: -0.04 },
  { x: -12, y: 10.0, z: -145, bank: -0.04 },
  { x: -5, y: 10.0, z: -75, bank: 0 },
];

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function normalize3(x: number, y: number, z: number): Vec3 {
  const len = Math.hypot(x, y, z) || 1;
  return { x: x / len, y: y / len, z: z / len };
}

export function wrapS(s: number): number {
  let r = s % 1;
  if (r < 0) r += 1;
  return r;
}

export function buildTrack(id: TrackId): TrackData {
  const control = id === 'riviera' ? RIVIERA_POINTS : ALPINE_POINTS;
  const halfWidth = id === 'riviera' ? 9.5 : 8.6;
  const runoffWidth = id === 'riviera' ? 6.5 : 5.5;
  const nCtrl = control.length;
  const sampleCount = 480;

  // Oversample for near-uniform arc-length parameterization
  const denseCount = sampleCount * 4;
  const densePts: { x: number; y: number; z: number; bank: number; dist: number }[] = [];
  let accum = 0;

  for (let i = 0; i < denseCount; i++) {
    const u = (i / denseCount) * nCtrl;
    const seg = Math.floor(u) % nCtrl;
    const t = u - Math.floor(u);
    const p0 = control[(seg - 1 + nCtrl) % nCtrl];
    const p1 = control[seg];
    const p2 = control[(seg + 1) % nCtrl];
    const p3 = control[(seg + 2) % nCtrl];

    const x = catmullRom(p0.x, p1.x, p2.x, p3.x, t);
    const y = catmullRom(p0.y, p1.y, p2.y, p3.y, t);
    const z = catmullRom(p0.z, p1.z, p2.z, p3.z, t);
    const bank = catmullRom(p0.bank ?? 0, p1.bank ?? 0, p2.bank ?? 0, p3.bank ?? 0, t);

    if (i > 0) {
      const prev = densePts[i - 1];
      accum += Math.hypot(x - prev.x, y - prev.y, z - prev.z);
    }
    densePts.push({ x, y, z, bank, dist: accum });
  }
  const lastDense = densePts[denseCount - 1];
  const firstDense = densePts[0];
  const totalLength =
    accum + Math.hypot(firstDense.x - lastDense.x, firstDense.y - lastDense.y, firstDense.z - lastDense.z);

  // Resample uniformly by arc length
  const samples: TrackSample[] = [];
  let denseIdx = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < sampleCount; i++) {
    const targetDist = (i / sampleCount) * totalLength;
    while (denseIdx < denseCount - 1 && densePts[denseIdx + 1].dist < targetDist) {
      denseIdx++;
    }
    const a = densePts[denseIdx];
    const b = densePts[(denseIdx + 1) % denseCount];
    const segLen =
      denseIdx === denseCount - 1 ? totalLength - a.dist : b.dist - a.dist;
    const alpha = segLen > 1e-6 ? (targetDist - a.dist) / segLen : 0;

    const x = a.x + (b.x - a.x) * alpha;
    const y = a.y + (b.y - a.y) * alpha;
    const z = a.z + (b.z - a.z) * alpha;
    const bank = a.bank + (b.bank - a.bank) * alpha;

    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;

    samples.push({
      s: i / sampleCount,
      dist: targetDist,
      pos: { x, y, z },
      tangent: { x: 0, y: 0, z: 1 },
      right: { x: 1, y: 0, z: 0 },
      up: { x: 0, y: 1, z: 0 },
      curvature: 0,
      bank,
      halfWidth,
      runoffWidth,
      curbLeft: false,
      curbRight: false,
      targetSpeed: 72,
    });
  }

  // Compute tangents, right vectors, banking-tilted up, curvature, curbs
  const segStep = totalLength / sampleCount;
  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[(i - 1 + sampleCount) % sampleCount];
    const next = samples[(i + 1) % sampleCount];
    const tangent = normalize3(
      next.pos.x - prev.pos.x,
      next.pos.y - prev.pos.y,
      next.pos.z - prev.pos.z
    );
    // Flat right vector in XZ plane: (tangent.z, 0, -tangent.x) gives RIGHT when forward is +Z
    // Wait: check cross product! forward=(0,0,1), up=(0,1,0).
    // forward x up = (0*0 - 1*1, 1*0 - 0*0, 0*1 - 0*0) = (-1, 0, 0) which is LEFT in right-handed Three.js!
    // So RIGHT = (-tangent.z, 0, tangent.x) -> for forward=(0,0,1), RIGHT = (-1,0,0) in X?
    // In Three.js right-handed coords: looking along +Z (away from camera at -Z), +X is to the LEFT, -X is to the RIGHT!
    // Let's verify: eye=(0, 2, -6), target=(0, 0, 0), up=(0, 1, 0).
    // viewDir = (0, 0, 1). right = normalize(viewDir x up) = (-1, 0, 0).
    const baseRight = normalize3(-tangent.z, 0, tangent.x);
    const cosB = Math.cos(samples[i].bank);
    const sinB = Math.sin(samples[i].bank);
    const right = normalize3(baseRight.x * cosB, sinB, baseRight.z * cosB);
    // up = right x tangent
    const up = normalize3(
      right.y * tangent.z - right.z * tangent.y,
      right.z * tangent.x - right.x * tangent.z,
      right.x * tangent.y - right.y * tangent.x
    );

    samples[i].tangent = tangent;
    samples[i].right = right;
    samples[i].up = up;
  }

  for (let i = 0; i < sampleCount; i++) {
    const prev = samples[(i - 2 + sampleCount) % sampleCount];
    const next = samples[(i + 2) % sampleCount];
    const dtx = next.tangent.x - prev.tangent.x;
    const dtz = next.tangent.z - prev.tangent.z;
    const ds = segStep * 4;
    // Dot with right vector gives signed curvature (+ = turning right)
    const dotRight = dtx * samples[i].right.x + dtz * samples[i].right.z;
    const curv = dotRight / ds;
    samples[i].curvature = curv;

    const absCurv = Math.abs(curv);
    if (absCurv > 0.0085) {
      if (curv > 0) {
        samples[i].curbRight = true;
      } else {
        samples[i].curbLeft = true;
      }
    }
    if (absCurv > 0.017) {
      samples[i].curbLeft = true;
      samples[i].curbRight = true;
    }
  }

  // Forward-backward speed profile pass for AI racing speed
  const maxLatAccel = 19.5; // m/s^2 with aero downforce
  const maxSpeed = 82; // ~295 km/h
  for (let i = 0; i < sampleCount; i++) {
    const absCurv = Math.abs(samples[i].curvature);
    const cornerSpeed = absCurv > 0.001 ? Math.sqrt(maxLatAccel / absCurv) : maxSpeed;
    samples[i].targetSpeed = Math.min(maxSpeed, Math.max(16, cornerSpeed));
  }

  // Backward pass (braking zones)
  const maxBrakeDecel = 15.5;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = sampleCount - 1; i >= 0; i--) {
      const next = samples[(i + 1) % sampleCount];
      const vMaxBrake = Math.sqrt(next.targetSpeed * next.targetSpeed + 2 * maxBrakeDecel * segStep);
      if (vMaxBrake < samples[i].targetSpeed) {
        samples[i].targetSpeed = vMaxBrake;
      }
    }
  }

  return {
    id,
    totalLength,
    halfWidth,
    runoffWidth,
    samples,
    sampleCount,
    bounds: { minX, maxX, minZ, maxZ },
    waterLevel: id === 'riviera' ? -3.5 : null,
  };
}

export function sampleTrackAtS(track: TrackData, s: number): TrackSample {
  const ws = wrapS(s);
  const f = ws * track.sampleCount;
  const i0 = Math.floor(f) % track.sampleCount;
  const i1 = (i0 + 1) % track.sampleCount;
  const t = f - Math.floor(f);
  const a = track.samples[i0];
  const b = track.samples[i1];

  const tangent = normalize3(
    a.tangent.x + (b.tangent.x - a.tangent.x) * t,
    a.tangent.y + (b.tangent.y - a.tangent.y) * t,
    a.tangent.z + (b.tangent.z - a.tangent.z) * t
  );
  const right = normalize3(
    a.right.x + (b.right.x - a.right.x) * t,
    a.right.y + (b.right.y - a.right.y) * t,
    a.right.z + (b.right.z - a.right.z) * t
  );
  const up = normalize3(
    a.up.x + (b.up.x - a.up.x) * t,
    a.up.y + (b.up.y - a.up.y) * t,
    a.up.z + (b.up.z - a.up.z) * t
  );

  return {
    s: ws,
    dist: ws * track.totalLength,
    pos: {
      x: a.pos.x + (b.pos.x - a.pos.x) * t,
      y: a.pos.y + (b.pos.y - a.pos.y) * t,
      z: a.pos.z + (b.pos.z - a.pos.z) * t,
    },
    tangent,
    right,
    up,
    curvature: a.curvature + (b.curvature - a.curvature) * t,
    bank: a.bank + (b.bank - a.bank) * t,
    halfWidth: a.halfWidth,
    runoffWidth: a.runoffWidth,
    curbLeft: a.curbLeft || b.curbLeft,
    curbRight: a.curbRight || b.curbRight,
    targetSpeed: a.targetSpeed + (b.targetSpeed - a.targetSpeed) * t,
  };
}

export function queryTrack(
  track: TrackData,
  x: number,
  z: number,
  hintS?: number
): TrackQueryResult {
  const n = track.sampleCount;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintS !== undefined && Number.isFinite(hintS)) {
    const centerIdx = Math.floor(wrapS(hintS) * n) % n;
    const window = 32;
    for (let offset = -window; offset <= window; offset++) {
      const idx = (centerIdx + offset + n) % n;
      const p = track.samples[idx].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
    // Fallback to global search if far from hint
    if (bestDistSq > 55 * 55) {
      bestDistSq = Infinity;
      for (let i = 0; i < n; i++) {
        const p = track.samples[i].pos;
        const dx = x - p.x;
        const dz = z - p.z;
        const dSq = dx * dx + dz * dz;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      const p = track.samples[i].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = i;
      }
    }
  }

  const s0 = track.samples[bestIdx];
  const dx = x - s0.pos.x;
  const dz = z - s0.pos.z;
  const along = dx * s0.tangent.x + dz * s0.tangent.z;
  const segLen = track.totalLength / n;
  const sInterp = wrapS(s0.s + (along / segLen) / n);
  const refined = sampleTrackAtS(track, sInterp);

  const rx = x - refined.pos.x;
  const rz = z - refined.pos.z;
  const lateralOffset = rx * refined.right.x + rz * refined.right.z;
  const elevation = refined.pos.y + Math.sin(refined.bank) * Math.max(-refined.halfWidth, Math.min(refined.halfWidth, lateralOffset));

  return {
    sampleIndex: bestIdx,
    s: sInterp,
    distAlong: sInterp * track.totalLength,
    center: refined.pos,
    tangent: refined.tangent,
    right: refined.right,
    up: refined.up,
    lateralOffset,
    elevation,
    halfWidth: refined.halfWidth,
    runoffWidth: refined.runoffWidth,
    bank: refined.bank,
    curvature: refined.curvature,
    curbLeft: refined.curbLeft,
    curbRight: refined.curbRight,
  };
}

export function getGridSpawn(
  track: TrackData,
  gridIndex: number
): { x: number; y: number; z: number; yaw: number; s: number; lateralOffset: number } {
  // Staggered F1/GT3 2-column grid behind start/finish line (s = 0)
  const row = Math.floor(gridIndex / 2);
  const col = gridIndex % 2; // 0 = left (-), 1 = right (+)
  const distBehind = 8 + row * 9.5;
  const s = wrapS(1 - distBehind / track.totalLength);
  const lateralOffset = (col === 0 ? -1 : 1) * 3.1;
  const sample = sampleTrackAtS(track, s);
  const x = sample.pos.x + sample.right.x * lateralOffset;
  const z = sample.pos.z + sample.right.z * lateralOffset;
  const y = sample.pos.y + Math.sin(sample.bank) * lateralOffset;
  const yaw = Math.atan2(sample.tangent.x, sample.tangent.z);
  return { x, y, z, yaw, s, lateralOffset };
}

export function getSectorFromS(s: number): number {
  const ws = wrapS(s);
  if (ws < 1 / 3) return 0;
  if (ws < 2 / 3) return 1;
  return 2;
}

const TRACK_CACHE: Partial<Record<TrackId, TrackData>> = {};

export function getTrackData(id: TrackId): TrackData {
  if (!TRACK_CACHE[id]) {
    TRACK_CACHE[id] = buildTrack(id);
  }
  return TRACK_CACHE[id]!;
}
