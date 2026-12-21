import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  GT3_CONFIG,
  LIVERIES,
  type CameraMode,
  type CarInput,
  type CarPhysicsState,
  type NetworkCarState,
  type RaceParticipant,
  type StandingsEntry,
  type TelemetrySnapshot,
  type TrackId,
} from './types';
import { getTrackData, sampleTrackAtS, wrapS, type TrackData } from './track';
import { createCarState, resetCarToTrack, resolveCarCollisions, stepCarPhysics } from './physics';
import { computeAIInput } from './ai';
import { createProceduralTextures, type ProceduralTextures } from './scene/textures';
import { createCarRig, type CarRig } from './scene/carBuilder';
import { buildTrackScene, type BuiltTrackScene } from './scene/trackBuilder';
import { ParticlePool } from './scene/particles';
import { SkidmarkPool } from './scene/skidmarks';
import { RacingAudio } from './audio';

export interface EngineCallbacks {
  onTelemetry: (snap: TelemetrySnapshot, minimapCars: { id: string; x: number; z: number; color: string; isLocal: boolean }[]) => void;
  onCountdown: (value: number | 'GO' | null) => void;
  onBanner: (text: string | null) => void;
  onFinish: (standings: StandingsEntry[]) => void;
  onSendLocalState: (state: NetworkCarState) => void;
}

const _camDesiredPos = new THREE.Vector3();
const _camDesiredTarget = new THREE.Vector3();
const _camLookCurrent = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2') || probe.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class RacingEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private textures: ProceduralTextures;
  private particles: ParticlePool;
  private skidmarks: SkidmarkPool;
  private prevRearWheelPos = new Map<string, { lx: number; ly: number; lz: number; rx: number; ry: number; rz: number }>();
  private audio = new RacingAudio();
  private isSoftwareGl: boolean;
  private callbacks: EngineCallbacks;

  private track: TrackData;
  private builtTrack: BuiltTrackScene | null = null;
  private carRigs = new Map<string, CarRig>();
  private cars: CarPhysicsState[] = [];
  private participants: RaceParticipant[] = [];
  private remoteTargets = new Map<string, NetworkCarState>();

  private mode: 'title' | 'race' = 'title';
  private paused = false;
  private isMultiplayer = false;
  private assistsEnabled = true;
  private manualGearbox = false;
  private cameraMode: CameraMode = 'chase';
  private totalLaps = 3;
  private raceStartAtMs = 0;
  private raceTime = 0;
  private lastCountdownStep: number | 'GO' | null = null;
  private localFinishedNotified = false;
  private trauma = 0;
  private simAccum = 0;
  private titleTime = 0;
  private lastTelemetryTime = 0;
  private lastNetSendTime = 0;
  private bannerClearAt = 0;
  private lastFrameTs = 0;
  private frameId = 0;
  private disposed = false;

  private keys = new Set<string>();
  private pendingShiftUp = false;
  private pendingShiftDown = false;
  private touchInput: Partial<CarInput> = {};

  constructor(container: HTMLElement, initialTrackId: TrackId, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(64, w / h, 0.25, 1600);

    // Zero-dependency PBR studio environment reflection map
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Daylight warm/cool lighting rig
    this.hemiLight = new THREE.HemisphereLight(0xaad6ff, 0x766c54, 0.92);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.15);
    this.sunLight.position.set(160, 210, 120);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 20;
    this.sunLight.shadow.camera.far = 420;
    const sd = 85;
    this.sunLight.shadow.camera.left = -sd;
    this.sunLight.shadow.camera.right = sd;
    this.sunLight.shadow.camera.top = sd;
    this.sunLight.shadow.camera.bottom = -sd;
    this.sunLight.shadow.bias = -0.0006;
    this.sunLight.shadow.normalBias = 0.03;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool rim fill light for crisp car clearcoat separation
    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.65);
    rimLight.position.set(-140, 80, -160);
    this.scene.add(rimLight);

    this.textures = createProceduralTextures(this.renderer);
    this.particles = new ParticlePool();
    this.scene.add(this.particles.mesh);
    this.skidmarks = new SkidmarkPool();
    this.scene.add(this.skidmarks.mesh);

    this.track = getTrackData(initialTrackId);
    this.loadTrack(initialTrackId);
    this.setupTitleDemo();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.lastFrameTs = performance.now();
    this.scheduleNextFrame(true);
  }

  private applySkyTheme(trackId: TrackId): void {
    const skyColor = trackId === 'riviera' ? 0x9ecbf0 : 0xaec9e0;
    this.scene.background = new THREE.Color(skyColor);
    this.scene.fog = new THREE.FogExp2(skyColor, trackId === 'riviera' ? 0.00145 : 0.00175);
  }

  public loadTrack(trackId: TrackId): void {
    if (this.builtTrack) {
      this.scene.remove(this.builtTrack.group);
      this.builtTrack.dispose();
      this.builtTrack = null;
    }
    this.track = getTrackData(trackId);
    this.applySkyTheme(trackId);
    this.builtTrack = buildTrackScene(this.track, this.textures, this.isSoftwareGl);
    this.scene.add(this.builtTrack.group);
  }

  private clearCars(): void {
    for (const rig of this.carRigs.values()) {
      this.scene.remove(rig.root);
      rig.dispose();
    }
    this.carRigs.clear();
    this.cars = [];
    this.participants = [];
    this.remoteTargets.clear();
    this.prevRearWheelPos.clear();
    this.skidmarks.clear();
  }

  public setupTitleDemo(): void {
    this.mode = 'title';
    this.paused = false;
    this.isMultiplayer = false;
    this.clearCars();
    this.callbacks.onCountdown(null);
    this.callbacks.onBanner(null);

    const demoLiveries = ['scuderia', 'gulf', 'papaya', 'british', 'silver'];
    for (let i = 0; i < demoLiveries.length; i++) {
      const id = `demo_${i}`;
      const p: RaceParticipant = {
        id,
        name: `Driver ${i + 1}`,
        liveryId: demoLiveries[i],
        isAI: true,
        isLocal: false,
        aiSkill: 0.85 + i * 0.03,
        gridIndex: i,
      };
      this.participants.push(p);
      const car = createCarState(id, this.track, i);
      // Give demo cars rolling start spread around track corner
      const sStart = wrapS(0.02 + i * 0.015);
      const smp = sampleTrackAtS(this.track, sStart);
      car.x = smp.pos.x;
      car.y = smp.pos.y;
      car.z = smp.pos.z;
      car.yaw = Math.atan2(smp.tangent.x, smp.tangent.z);
      car.vx = smp.tangent.x * 28;
      car.vz = smp.tangent.z * 28;
      car.speed = 28;
      car.gear = 3;
      car.trackS = sStart;
      this.cars.push(car);

      const rig = createCarRig(p.liveryId, this.textures, this.isSoftwareGl);
      this.carRigs.set(id, rig);
      this.scene.add(rig.root);
    }

    this.raceStartAtMs = 0;
    this.raceTime = 0;
    this.titleTime = 0;
    this.syncCarsToMeshes();

    // Immediately snap camera to elevated 3/4 hero framing on the lead demo GT3 pack
    const lead = this.cars[0];
    if (lead) {
      const sinY = Math.sin(lead.yaw);
      const cosY = Math.cos(lead.yaw);
      const rx = -cosY;
      const rz = sinY;
      this.camera.position.set(
        lead.x - sinY * 11.5 + rx * 6.5,
        lead.y + 4.4,
        lead.z - cosY * 11.5 + rz * 6.5
      );
      _camLookCurrent.set(lead.x + sinY * 5, lead.y + 1.0, lead.z + cosY * 5);
      this.camera.lookAt(_camLookCurrent);
      this.sunLight.position.set(lead.x + 95, lead.y + 125, lead.z + 75);
      this.sunLight.target.position.set(lead.x, lead.y, lead.z);
    }

    this.audio.update({
      active: false,
      rpm: 1100,
      maxRpm: GT3_CONFIG.maxRpm,
      throttle: 0,
      speed: 0,
      slip: 0,
      surface: 'asphalt',
    });
  }

  public startRace(options: {
    trackId: TrackId;
    participants: RaceParticipant[];
    totalLaps: number;
    isMultiplayer: boolean;
    countdownMs?: number;
  }): void {
    this.audio.unlock();
    this.keys.clear();
    this.pendingShiftUp = false;
    this.pendingShiftDown = false;
    this.paused = false;
    this.mode = 'race';
    this.isMultiplayer = options.isMultiplayer;
    this.totalLaps = options.totalLaps;
    this.localFinishedNotified = false;
    this.trauma = 0;
    this.simAccum = 0;
    this.raceTime = 0;
    this.lastCountdownStep = null;

    if (this.track.id !== options.trackId) {
      this.loadTrack(options.trackId);
    }

    this.clearCars();
    this.participants = options.participants;

    for (const p of this.participants) {
      const car = createCarState(p.id, this.track, p.gridIndex);
      this.cars.push(car);
      const showLabel = options.isMultiplayer && !p.isLocal;
      const rig = createCarRig(
        p.liveryId,
        this.textures,
        this.isSoftwareGl,
        showLabel ? p.name : undefined
      );
      this.carRigs.set(p.id, rig);
      this.scene.add(rig.root);
    }

    const countdownMs = options.countdownMs ?? 3000;
    this.raceStartAtMs = Date.now() + countdownMs;

    // Snap camera immediately behind local car so start frame is crisp
    const localCar = this.getLocalCar();
    if (localCar) {
      const sinY = Math.sin(localCar.yaw);
      const cosY = Math.cos(localCar.yaw);
      this.camera.position.set(localCar.x - sinY * 8.2, localCar.y + 3.4, localCar.z - cosY * 8.2);
      _camLookCurrent.set(localCar.x + sinY * 6, localCar.y + 1.1, localCar.z + cosY * 6);
      this.camera.lookAt(_camLookCurrent);
    }
    this.syncCarsToMeshes();
    this.callbacks.onBanner(null);
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) {
      this.keys.clear();
      this.audio.update({
        active: false,
        rpm: 1100,
        maxRpm: GT3_CONFIG.maxRpm,
        throttle: 0,
        speed: 0,
        slip: 0,
        surface: 'asphalt',
      });
    }
  }

  public setAssists(enabled: boolean): void {
    this.assistsEnabled = enabled;
  }

  public setManualGearbox(enabled: boolean): void {
    this.manualGearbox = enabled;
  }

  public cycleCamera(): CameraMode {
    const order: CameraMode[] = ['chase', 'hood', 'cockpit'];
    this.cameraMode = order[(order.indexOf(this.cameraMode) + 1) % order.length];
    return this.cameraMode;
  }

  public setMuted(muted: boolean): void {
    this.audio.unlock();
    this.audio.setMuted(muted);
  }

  public resetLocalCar(): void {
    const local = this.getLocalCar();
    if (local && this.mode === 'race') {
      resetCarToTrack(local, this.track);
    }
  }

  public setTouchInput(partial: Partial<CarInput>): void {
    this.touchInput = { ...this.touchInput, ...partial };
  }

  public applyRemoteSnapshots(states: NetworkCarState[]): void {
    const localId = this.participants.find((p) => p.isLocal)?.id;
    for (const st of states) {
      if (st.id === localId) continue;
      this.remoteTargets.set(st.id, st);
    }
  }

  public getStandings(): StandingsEntry[] {
    const sorted = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.finishTime ?? 9999) - (b.finishTime ?? 9999);
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });

    const leaderProgress = sorted[0]?.totalProgress ?? 0;
    const leaderFinish = sorted[0]?.finishTime ?? null;

    return sorted.map((c, idx) => {
      const p = this.participants.find((item) => item.id === c.id);
      let gapSeconds: number | null = null;
      if (idx > 0) {
        if (c.finished && leaderFinish !== null && c.finishTime !== null) {
          gapSeconds = Math.max(0, c.finishTime - leaderFinish);
        } else {
          const distGap = Math.max(0, (leaderProgress - c.totalProgress) * this.track.totalLength);
          gapSeconds = distGap / 48;
        }
      }
      return {
        id: c.id,
        name: p?.name ?? 'Driver',
        liveryId: p?.liveryId ?? 'scuderia',
        position: idx + 1,
        lap: c.lap,
        bestLapTime: c.bestLapTime,
        finishTime: c.finishTime,
        gapSeconds,
        finished: c.finished,
        isAI: p?.isAI ?? false,
        isLocal: p?.isLocal ?? false,
      };
    });
  }

  private getLocalCar(): CarPhysicsState | undefined {
    const localP = this.participants.find((p) => p.isLocal);
    if (!localP) return undefined;
    return this.cars.find((c) => c.id === localP.id);
  }

  private readLocalInput(): CarInput {
    const up = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const down = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const left = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const right = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const hb = this.keys.has('Space');

    const throttle = Math.max(up ? 1 : 0, this.touchInput.throttle ?? 0);
    const brake = Math.max(down ? 1 : 0, this.touchInput.brake ?? 0);
    let steer = 0;
    if (left) steer -= 1;
    if (right) steer += 1;
    if (steer === 0 && this.touchInput.steer) steer = this.touchInput.steer;
    const handbrake = Math.max(hb ? 1 : 0, this.touchInput.handbrake ?? 0);

    const shiftUp = this.pendingShiftUp;
    const shiftDown = this.pendingShiftDown;
    this.pendingShiftUp = false;
    this.pendingShiftDown = false;

    return { throttle, brake, steer, handbrake, shiftUp, shiftDown };
  }

  private updateStartGantry(remainingMs: number): void {
    if (!this.builtTrack) return;
    const lights = this.builtTrack.startLights;
    if (this.mode !== 'race' || remainingMs <= -800) {
      for (const m of lights) m.emissiveIntensity = 0.05;
      return;
    }
    if (remainingMs <= 0) {
      // Lights out = GO!
      for (const m of lights) m.emissiveIntensity = 0.05;
      return;
    }
    const litCount = Math.min(5, Math.max(1, Math.ceil((3200 - remainingMs) / 600)));
    for (let i = 0; i < 5; i++) {
      lights[i].emissiveIntensity = i < litCount ? 4.2 : 0.08;
    }
  }

  private stepSimulation(dt: number): void {
    const now = Date.now();
    const isCountdown = this.mode === 'race' && now < this.raceStartAtMs;
    const remainingMs = this.mode === 'race' ? this.raceStartAtMs - now : 0;

    if (this.mode === 'race') {
      this.updateStartGantry(remainingMs);
      if (isCountdown) {
        const secs = Math.min(3, Math.max(1, Math.ceil(remainingMs / 1000)));
        if (this.lastCountdownStep !== secs) {
          this.lastCountdownStep = secs;
          this.callbacks.onCountdown(secs);
          this.audio.playCountdownBeep(false);
        }
      } else {
        if (this.lastCountdownStep !== 'GO') {
          this.lastCountdownStep = 'GO';
          this.callbacks.onCountdown('GO');
          this.audio.playCountdownBeep(true);
          window.setTimeout(() => {
            if (!this.disposed && this.lastCountdownStep === 'GO') {
              this.callbacks.onCountdown(null);
            }
          }, 900);
        }
        this.raceTime += dt;
      }
    } else {
      this.titleTime += dt;
    }

    const raceActive = this.mode === 'title' || (this.mode === 'race' && !isCountdown);
    const localCar = this.getLocalCar();
    const localInput = this.mode === 'race' && localCar ? this.readLocalInput() : { throttle: 0, brake: 0, steer: 0, handbrake: 0 };

    // Fixed physics sub-steps (120Hz) for ultra-stable Pacejka tire forces
    const fixedDt = 1 / 120;
    this.simAccum = Math.min(0.08, this.simAccum + dt);

    let localCompletedLap = false;
    let localCrossedFinish = false;

    while (this.simAccum >= fixedDt) {
      this.simAccum -= fixedDt;

      for (let i = 0; i < this.cars.length; i++) {
        const car = this.cars[i];
        const p = this.participants[i];
        if (!p) continue;

        if (p.isLocal) {
          const inp = localCar?.finished
            ? computeAIInput(car, this.cars, this.track, 0.85, 0)
            : localInput;
          const res = stepCarPhysics(car, inp, this.track, fixedDt, {
            assistsEnabled: this.assistsEnabled,
            manualGearbox: this.manualGearbox,
            totalLaps: this.totalLaps,
            raceTime: this.raceTime,
            raceActive,
          });
          if (res.completedLap) localCompletedLap = true;
          if (res.crossedFinish) localCrossedFinish = true;
        } else if (p.isAI) {
          const lane = ((i % 3) - 1) * 0.65;
          const inp = computeAIInput(car, this.cars, this.track, p.aiSkill ?? 0.9, lane);
          stepCarPhysics(car, inp, this.track, fixedDt, {
            assistsEnabled: true,
            totalLaps: this.totalLaps,
            raceTime: this.raceTime,
            raceActive,
          });
        } else {
          // Smooth entity interpolation + dead reckoning for remote human drivers
          const target = this.remoteTargets.get(p.id);
          if (target) {
            const blend = Math.min(1, 14 * fixedDt);
            car.x += (target.x - car.x) * blend;
            car.y += (target.y - car.y) * blend;
            car.z += (target.z - car.z) * blend;
            car.vx = target.vx;
            car.vz = target.vz;
            let dyaw = target.yaw - car.yaw;
            while (dyaw > Math.PI) dyaw -= Math.PI * 2;
            while (dyaw < -Math.PI) dyaw += Math.PI * 2;
            car.yaw += dyaw * blend;
            car.steerAngle += (target.steerAngle - car.steerAngle) * blend;
            car.speed = target.speed;
            car.rpm = target.rpm;
            car.gear = target.gear;
            car.brakeApplied = target.brakeApplied;
            car.throttleApplied = target.throttleApplied;
            car.slipRear = target.slipRear;
            car.suspPitch = target.suspPitch;
            car.suspRoll = target.suspRoll;
            car.wheelSpin += (target.speed / GT3_CONFIG.wheelRadius) * fixedDt;
            car.lap = target.lap;
            car.trackS = target.trackS;
            car.totalProgress = target.totalProgress;
            car.bestLapTime = target.bestLapTime;
            car.finished = target.finished;
            car.finishTime = target.finishTime;
          }
        }
      }

      resolveCarCollisions(this.cars);
    }

    // Impact trauma + audio
    if (localCar && localCar.lastImpactSpeed > 3.5) {
      this.trauma = Math.min(1, this.trauma + localCar.lastImpactSpeed * 0.045);
      this.audio.playImpact(localCar.lastImpactSpeed * 0.35);
      this.particles.emit(
        localCar.x,
        localCar.y + 0.55,
        localCar.z,
        (Math.random() - 0.5) * 6,
        3 + Math.random() * 3,
        (Math.random() - 0.5) * 6,
        0xfbbf24,
        0.25,
        0.55,
        0.28
      );
      localCar.lastImpactSpeed = 0;
    }

    if (localCompletedLap && localCar) {
      if (localCrossedFinish && !this.localFinishedNotified) {
        this.localFinishedNotified = true;
        this.audio.playLapChime(true);
        this.callbacks.onBanner('FINISH');
        this.callbacks.onFinish(this.getStandings());
      } else if (!localCrossedFinish) {
        this.audio.playLapChime(false);
        this.callbacks.onBanner(localCar.lap === this.totalLaps ? 'FINAL LAP' : `LAP ${localCar.lap}`);
        this.bannerClearAt = now + 2200;
      }
    }

    if (this.bannerClearAt > 0 && now >= this.bannerClearAt) {
      this.bannerClearAt = 0;
      this.callbacks.onBanner(null);
    }

    // Emit tire smoke / gravel dust particles & lay persistent dual rubber skidmarks while drifting or slipping
    for (const car of this.cars) {
      const absSpeed = Math.abs(car.speed);
      const sinY = Math.sin(car.yaw);
      const cosY = Math.cos(car.yaw);
      const rx = -cosY;
      const rz = sinY;
      const rearDist = -1.34;
      const trackHalf = 0.96;

      const lxNow = car.x + sinY * rearDist - rx * trackHalf;
      const lzNow = car.z + cosY * rearDist - rz * trackHalf;
      const rxNow = car.x + sinY * rearDist + rx * trackHalf;
      const rzNow = car.z + cosY * rearDist + rz * trackHalf;

      const prev = this.prevRearWheelPos.get(car.id);
      const shouldMark =
        absSpeed > 7 &&
        car.surface !== 'gravel' &&
        (car.isDrifting || car.slipRear > 0.36 || car.absActive);
      if (prev && shouldMark) {
        const w = car.isDrifting ? 0.38 : 0.28;
        this.skidmarks.stamp(prev.lx, prev.ly, prev.lz, lxNow, car.y, lzNow, w);
        this.skidmarks.stamp(prev.rx, prev.ry, prev.rz, rxNow, car.y, rzNow, w);
      }
      this.prevRearWheelPos.set(car.id, {
        lx: lxNow,
        ly: car.y,
        lz: lzNow,
        rx: rxNow,
        ry: car.y,
        rz: rzNow,
      });

      const emitChance = car.isDrifting
        ? (this.isSoftwareGl ? 0.55 : 0.95)
        : (this.isSoftwareGl ? 0.25 : 0.58);
      if (absSpeed > 6 && (car.isDrifting || car.slipRear > 0.32 || car.surface === 'gravel')) {
        if (Math.random() < emitChance) {
          const emitSides = car.isDrifting ? [-0.96, 0.96] : [Math.random() > 0.5 ? 0.92 : -0.92];
          for (const side of emitSides) {
            const wx = car.x + sinY * rearDist + rx * side;
            const wz = car.z + cosY * rearDist + rz * side;
            const colorHex = car.surface === 'gravel' ? 0xc2b280 : car.isDrifting ? 0xf1f5f9 : 0xe2e8f0;
            this.particles.emit(
              wx,
              car.y + 0.19,
              wz,
              (Math.random() - 0.5) * 1.9,
              0.95 + Math.random() * 1.2,
              (Math.random() - 0.5) * 1.9,
              colorHex,
              car.isDrifting ? 0.58 : 0.45,
              car.surface === 'gravel' ? 1.85 : car.isDrifting ? 2.8 : 2.2,
              car.isDrifting ? 0.65 : 0.5
            );
          }
        }
      }
    }
    this.particles.update(dt);

    // Update engine audio
    if (localCar && this.mode === 'race' && !this.paused) {
      this.audio.update({
        active: true,
        rpm: localCar.rpm,
        maxRpm: GT3_CONFIG.maxRpm,
        throttle: localCar.throttleApplied,
        speed: Math.abs(localCar.speed),
        slip: Math.max(localCar.slipFront, localCar.slipRear),
        surface: localCar.surface,
      });
    }

    this.syncCarsToMeshes();
    this.updateCamera(dt, localCar);

    // Send local state over WebSocket at ~20 Hz
    if (this.isMultiplayer && localCar && now - this.lastNetSendTime >= 50) {
      this.lastNetSendTime = now;
      this.callbacks.onSendLocalState({
        id: localCar.id,
        x: localCar.x,
        y: localCar.y,
        z: localCar.z,
        vx: localCar.vx,
        vz: localCar.vz,
        yaw: localCar.yaw,
        yawRate: localCar.yawRate,
        steerAngle: localCar.steerAngle,
        speed: localCar.speed,
        rpm: localCar.rpm,
        gear: localCar.gear,
        brakeApplied: localCar.brakeApplied,
        throttleApplied: localCar.throttleApplied,
        slipRear: localCar.slipRear,
        suspPitch: localCar.suspPitch,
        suspRoll: localCar.suspRoll,
        lap: localCar.lap,
        trackS: localCar.trackS,
        totalProgress: localCar.totalProgress,
        bestLapTime: localCar.bestLapTime,
        finished: localCar.finished,
        finishTime: localCar.finishTime,
        isDrifting: localCar.isDrifting,
        t: now,
      });
    }

    // Throttled HUD telemetry callback (~12 Hz)
    if (this.mode === 'race' && localCar && now - this.lastTelemetryTime >= 80) {
      this.lastTelemetryTime = now;
      const standings = this.getStandings();
      const myEntry = standings.find((s) => s.id === localCar.id);
      const lapDelta =
        localCar.bestLapTime !== null && localCar.lastLapTime !== null
          ? localCar.lastLapTime - localCar.bestLapTime
          : null;

      this.callbacks.onTelemetry(
        {
          speedKmh: Math.round(Math.abs(localCar.speed) * 3.6),
          rpm: Math.round(localCar.rpm),
          maxRpm: GT3_CONFIG.maxRpm,
          gear: localCar.gear,
          throttle: localCar.throttleApplied,
          brake: localCar.brakeApplied,
          absActive: localCar.absActive,
          tcsActive: localCar.tcsActive,
          surface: localCar.surface,
          position: myEntry?.position ?? 1,
          totalCars: this.cars.length,
          lap: localCar.lap,
          totalLaps: this.totalLaps,
          currentLapTime: localCar.currentLapTime,
          bestLapTime: localCar.bestLapTime,
          lastLapTime: localCar.lastLapTime,
          lapDelta,
          wrongWay: localCar.wrongWay,
          slipRatio: Math.max(localCar.slipFront, localCar.slipRear),
          isDrifting: localCar.isDrifting,
          driftAngleDeg: Math.round(Math.abs(localCar.driftAngleDeg)),
          driftScore: localCar.driftScore,
          driftChainScore: Math.round(localCar.driftChainScore * localCar.driftMultiplier),
          driftMultiplier: localCar.driftMultiplier,
          driftComboTimer: localCar.driftComboTimer,
          driftBoostActive: localCar.driftBoostTimer > 0,
          driftFailed: localCar.driftFailedFlash > 0,
        },
        this.cars.map((c) => {
          const p = this.participants.find((item) => item.id === c.id);
          const liv = LIVERIES.find((l) => l.id === p?.liveryId) ?? LIVERIES[0];
          return {
            id: c.id,
            x: c.x,
            z: c.z,
            color: liv.primary,
            isLocal: Boolean(p?.isLocal),
          };
        })
      );
    }
  }

  private syncCarsToMeshes(): void {
    for (const car of this.cars) {
      const rig = this.carRigs.get(car.id);
      if (!rig) continue;
      rig.root.position.set(car.x, car.y, car.z);
      rig.root.rotation.set(0, car.yaw, 0);

      // Suspension pitch/roll/heave
      rig.bodyGroup.position.y = car.suspHeave;
      rig.bodyGroup.rotation.x = car.suspPitch;
      rig.bodyGroup.rotation.z = -car.suspRoll;

      // Rotating wheels & steering front pivots (negative Y rot turns right in Three.js)
      for (let i = 0; i < rig.wheels.length; i++) {
        rig.wheels[i].rotation.x = car.wheelSpin;
      }
      for (let i = 0; i < rig.frontPivots.length; i++) {
        rig.frontPivots[i].rotation.y = -car.steerAngle;
      }

      // Dynamic brake lights, FIA rain light blink & glowing carbon-ceramic discs
      rig.brakeLights.emissiveIntensity = car.brakeApplied > 0.12 ? 4.4 : 0.85;
      const rainPulse = Math.sin(performance.now() * 0.018) > 0 ? 3.2 : 0.6;
      rig.rainLight.emissiveIntensity =
        car.brakeApplied > 0.12 ? 4.2 : car.isDrifting ? rainPulse : 0.65;
      const discGlow = car.brakeTemp * 3.0;
      for (let i = 0; i < rig.brakeDiscMats.length; i++) {
        rig.brakeDiscMats[i].emissiveIntensity = discGlow;
      }

      // Exhaust upshift / drift-exit flame pops
      const showFlame = car.exhaustPop > 0.01 || car.driftBoostTimer > 0.25;
      rig.flameL.visible = showFlame;
      rig.flameR.visible = showFlame;
      if (showFlame) {
        const fs = 0.72 + Math.random() * 0.72;
        rig.flameL.scale.set(1, 1, fs);
        rig.flameR.scale.set(1, 1, fs);
      }
    }
  }

  private updateCamera(dt: number, localCar?: CarPhysicsState): void {
    if (this.mode === 'title') {
      // Sweeping golden-hour flyover following the lead demo car along Riviera/Alpine
      const lead = this.cars[0];
      if (lead) {
        const angle = this.titleTime * 0.28 + 0.55;
        const dist = 16;
        const sinY = Math.sin(lead.yaw);
        const cosY = Math.cos(lead.yaw);
        const tx = lead.x + Math.sin(angle) * dist - sinY * 4;
        const tz = lead.z + Math.cos(angle) * dist - cosY * 4;
        const ty = lead.y + 5.2 + Math.sin(this.titleTime * 0.45) * 1.1;
        this.camera.position.lerp(_camDesiredPos.set(tx, ty, tz), Math.min(1, 3.2 * dt));
        _camLookCurrent.lerp(_camDesiredTarget.set(lead.x + sinY * 3, lead.y + 1.1, lead.z + cosY * 3), Math.min(1, 4.5 * dt));
        this.camera.lookAt(_camLookCurrent);
        this.sunLight.position.set(lead.x + 95, lead.y + 125, lead.z + 75);
        this.sunLight.target.position.set(lead.x, lead.y, lead.z);
      }
      return;
    }

    if (!localCar) return;
    const sinY = Math.sin(localCar.yaw);
    const cosY = Math.cos(localCar.yaw);
    const speedNorm = Math.min(1, Math.abs(localCar.speed) / 72);

    // Dynamic speed-scaled FOV widening
    const targetFov = this.cameraMode === 'chase' ? 62 + speedNorm * 14 : 68 + speedNorm * 10;
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 6, dt);
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 'chase') {
      const dist = 7.4 + speedNorm * 1.45;
      const height = 2.95 + speedNorm * 0.25;
      const driftOffset = Math.max(-0.55, Math.min(0.55, -localCar.yawRate * 0.45));
      const rx = -cosY;
      const rz = sinY;
      _camDesiredPos.set(
        localCar.x - sinY * dist + rx * driftOffset,
        localCar.y + height,
        localCar.z - cosY * dist + rz * driftOffset
      );
      _camDesiredTarget.set(localCar.x + sinY * 9.5, localCar.y + 1.05, localCar.z + cosY * 9.5);
      const damp = 1 - Math.exp(-11 * dt);
      this.camera.position.lerp(_camDesiredPos, damp);
      _camLookCurrent.lerp(_camDesiredTarget, 1 - Math.exp(-15 * dt));
    } else if (this.cameraMode === 'hood') {
      _camDesiredPos.set(localCar.x + sinY * 0.72, localCar.y + 1.14, localCar.z + cosY * 0.72);
      _camDesiredTarget.set(localCar.x + sinY * 22, localCar.y + 0.95, localCar.z + cosY * 22);
      this.camera.position.copy(_camDesiredPos);
      _camLookCurrent.copy(_camDesiredTarget);
    } else {
      // Cockpit / driver-eye cam
      _camDesiredPos.set(localCar.x - sinY * 0.15, localCar.y + 1.24, localCar.z - cosY * 0.15);
      _camDesiredTarget.set(localCar.x + sinY * 20, localCar.y + 1.02, localCar.z + cosY * 20);
      this.camera.position.copy(_camDesiredPos);
      _camLookCurrent.copy(_camDesiredTarget);
    }

    // Decaying trauma shake on heavy impacts or harsh curbs
    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    const curbShake = localCar.surface === 'curb' && Math.abs(localCar.speed) > 8 ? 0.035 : 0;
    const shake = this.trauma * this.trauma * 0.42 + curbShake;
    if (shake > 0.001) {
      this.camera.position.x += (Math.random() - 0.5) * shake;
      this.camera.position.y += (Math.random() - 0.5) * shake * 0.7;
    }

    this.camera.lookAt(_camLookCurrent);

    // Keep tight directional shadow frustum centered on player car
    this.sunLight.position.set(localCar.x + 85, localCar.y + 110, localCar.z + 65);
    this.sunLight.target.position.set(localCar.x, localCar.y, localCar.z);
  }

  private scheduleNextFrame(initial = false): void {
    if (this.disposed) return;
    if (this.isSoftwareGl && !initial) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(this.tick, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastFrameTs) / 1000;
    this.lastFrameTs = now;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

    if (!this.paused) {
      this.stepSimulation(dt);
    }

    this.renderer.render(this.scene, this.camera);
    this.scheduleNextFrame(false);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    this.keys.add(e.code);
    if (e.code === 'KeyE' && !e.repeat) this.pendingShiftUp = true;
    if (e.code === 'KeyQ' && !e.repeat) this.pendingShiftDown = true;
    if (e.code === 'KeyR' && !e.repeat && this.mode === 'race' && !this.paused) {
      this.resetLocalCar();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private handleWindowBlur = (): void => {
    this.keys.clear();
  };

  private handleResize = (): void => {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private bindEvents(): void {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleWindowBlur);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleWindowBlur);

    this.clearCars();
    if (this.builtTrack) {
      this.builtTrack.dispose();
      this.builtTrack = null;
    }
    this.particles.dispose();
    this.skidmarks.dispose();
    this.textures.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
