export type TrackId = 'riviera' | 'alpine';

export type GameMode = 'solo' | 'multiplayer';

export type ScreenState = 'title' | 'lobby' | 'playing' | 'paused' | 'gameover';

export type CameraMode = 'chase' | 'hood' | 'cockpit';

export type SurfaceType = 'asphalt' | 'curb' | 'gravel';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface LiveryDef {
  id: string;
  name: string;
  primary: string;
  secondary: string;
  accent: string;
  number: string;
}

export const LIVERIES: LiveryDef[] = [
  {
    id: 'scuderia',
    name: 'Scuderia Red',
    primary: '#dc2626',
    secondary: '#111827',
    accent: '#fef08a',
    number: '16',
  },
  {
    id: 'gulf',
    name: 'Riviera Sky',
    primary: '#0284c7',
    secondary: '#f97316',
    accent: '#f8fafc',
    number: '27',
  },
  {
    id: 'papaya',
    name: 'Apex Papaya',
    primary: '#ea580c',
    secondary: '#0f172a',
    accent: '#38bdf8',
    number: '04',
  },
  {
    id: 'british',
    name: 'Heritage Green',
    primary: '#065f46',
    secondary: '#f8fafc',
    accent: '#fbbf24',
    number: '14',
  },
  {
    id: 'silver',
    name: 'Silver Arrow',
    primary: '#cbd5e1',
    secondary: '#0f172a',
    accent: '#14b8a6',
    number: '44',
  },
  {
    id: 'cobalt',
    name: 'Alpine Cobalt',
    primary: '#1d4ed8',
    secondary: '#f8fafc',
    accent: '#f43f5e',
    number: '01',
  },
];

export const TRACK_META: Record<
  TrackId,
  {
    id: TrackId;
    name: string;
    location: string;
    lengthLabel: string;
    corners: number;
    description: string;
    defaultLaps: number;
  }
> = {
  riviera: {
    id: 'riviera',
    name: 'Riviera GP',
    location: 'Côte d’Azur',
    lengthLabel: '1.9 km',
    corners: 9,
    description: 'Sweeping coastal fast bends, harbor chicane, and downhill hairpin.',
    defaultLaps: 3,
  },
  alpine: {
    id: 'alpine',
    name: 'Alpine Pass',
    location: 'Dolomites',
    lengthLabel: '2.1 km',
    corners: 11,
    description: 'High-elevation switchbacks, cresting straights, and steep braking zones.',
    defaultLaps: 3,
  },
};

export interface CarInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: number; // 0..1
  shiftUp?: boolean;
  shiftDown?: boolean;
}

export interface CarPhysicsState {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number; // world m/s
  vy: number;
  vz: number;
  yaw: number; // radians, 0 = facing +Z (forward = (sin(yaw), 0, cos(yaw)))
  yawRate: number; // rad/s
  steerAngle: number; // rad (front wheel visual + physics)
  rpm: number; // 900..8600
  gear: number; // -1=R, 0=N, 1..6
  shiftCooldown: number;
  wheelSpin: number; // accumulated radians for mesh spin
  speed: number; // m/s signed forward magnitude
  absActive: boolean;
  tcsActive: boolean;
  surface: SurfaceType;
  slipFront: number; // 0..1 normalized slip for audio/smoke
  slipRear: number; // 0..1 normalized slip for audio/smoke
  loadFL: number; // vertical load N
  loadFR: number;
  loadRL: number;
  loadRR: number;
  suspPitch: number; // visual chassis pitch rad (+ nose down)
  suspRoll: number; // visual chassis roll rad (+ lean right)
  suspHeave: number; // visual vertical bounce m
  brakeTemp: number; // 0..1 glow factor
  throttleApplied: number; // 0..1
  brakeApplied: number; // 0..1
  lastImpactSpeed: number; // transient collision feedback
  exhaustPop: number; // transient flame pop timer
  // Track progress
  trackS: number; // 0..1 normalized arc parameter
  trackDist: number; // signed lateral offset from centerline (m)
  lap: number; // 1-indexed current lap
  sector: number; // 0, 1, 2
  maxSectorThisLap: number;
  totalProgress: number; // lap - 1 + trackS (monotonic when forward)
  lapStartTime: number;
  currentLapTime: number;
  bestLapTime: number | null;
  lastLapTime: number | null;
  finished: boolean;
  finishTime: number | null;
  wrongWay: boolean;
  // Drifting mechanics & scoring
  isDrifting: boolean;
  driftAngleDeg: number; // signed slip angle in degrees
  driftScore: number; // banked total drift points
  driftChainScore: number; // live unbanked drift/combo points
  driftMultiplier: number; // 1..5
  driftComboTimer: number; // seconds left to chain next slide
  driftDuration: number; // continuous seconds in current slide
  driftBoostTimer: number; // brief exit boost after clean drift
  driftFailedFlash: number; // flashes when wall hit drops chain
  // Reset helper
  offTrackTime: number;
}

export interface RaceParticipant {
  id: string;
  name: string;
  liveryId: string;
  isAI: boolean;
  isLocal: boolean;
  aiSkill?: number;
  gridIndex: number;
  connected?: boolean;
  ready?: boolean;
  isHost?: boolean;
}

export interface StandingsEntry {
  id: string;
  name: string;
  liveryId: string;
  position: number;
  lap: number;
  bestLapTime: number | null;
  finishTime: number | null;
  gapSeconds: number | null;
  finished: boolean;
  isAI: boolean;
  isLocal: boolean;
}

export interface TelemetrySnapshot {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  gear: number;
  throttle: number;
  brake: number;
  absActive: boolean;
  tcsActive: boolean;
  surface: SurfaceType;
  position: number;
  totalCars: number;
  lap: number;
  totalLaps: number;
  currentLapTime: number;
  bestLapTime: number | null;
  lastLapTime: number | null;
  lapDelta: number | null;
  wrongWay: boolean;
  slipRatio: number;
  isDrifting: boolean;
  driftAngleDeg: number;
  driftScore: number;
  driftChainScore: number;
  driftMultiplier: number;
  driftComboTimer: number;
  driftBoostActive: boolean;
  driftFailed: boolean;
}

export interface NetworkCarState {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  yawRate: number;
  steerAngle: number;
  speed: number;
  rpm: number;
  gear: number;
  brakeApplied: number;
  throttleApplied: number;
  slipRear: number;
  suspPitch: number;
  suspRoll: number;
  lap: number;
  trackS: number;
  totalProgress: number;
  bestLapTime: number | null;
  finished: boolean;
  finishTime: number | null;
  isDrifting?: boolean;
  t: number; // client timestamp
}

export interface RoomInfo {
  code: string;
  trackId: TrackId;
  totalLaps: number;
  status: 'lobby' | 'countdown' | 'racing' | 'finished';
  hostId: string;
  fillAI: boolean;
  countdownEndAt: number | null;
  raceStartAt: number | null;
  players: RaceParticipant[];
}

export interface VehicleConfig {
  mass: number; // kg
  wheelBase: number; // m
  trackWidth: number; // m
  cgHeight: number; // m
  weightDistFront: number; // 0..1
  wheelRadius: number; // m
  maxSteerAngle: number; // rad
  maxBrakeForce: number; // N
  handbrakeForce: number; // N
  dragAreaCdA: number; // m^2
  downforceClA: number; // m^2
  rollingResistance: number; // coefficient
  finalDrive: number;
  gearRatios: number[]; // index 0 = R, 1..6 = forward
  drivetrainEfficiency: number;
  maxRpm: number;
  idleRpm: number;
  redlineRpm: number;
  tirePeakMu: number;
  tireStiffnessB: number;
  tireShapeC: number;
  carRadius: number; // collision cylinder radius m
  carHalfLength: number; // m
  carHalfWidth: number; // m
}

export const GT3_CONFIG: VehicleConfig = {
  mass: 1280,
  wheelBase: 2.68,
  trackWidth: 1.72,
  cgHeight: 0.44,
  weightDistFront: 0.46,
  wheelRadius: 0.34,
  maxSteerAngle: 0.48, // ~27.5 deg
  maxBrakeForce: 19500,
  handbrakeForce: 9500,
  dragAreaCdA: 0.68,
  downforceClA: 1.45,
  rollingResistance: 0.015,
  finalDrive: 3.72,
  gearRatios: [-3.1, 3.18, 2.15, 1.62, 1.28, 1.05, 0.87],
  drivetrainEfficiency: 0.89,
  maxRpm: 8600,
  idleRpm: 1100,
  redlineRpm: 8250,
  tirePeakMu: 1.42,
  tireStiffnessB: 9.2,
  tireShapeC: 1.45,
  carRadius: 1.35,
  carHalfLength: 2.28,
  carHalfWidth: 0.99,
};
