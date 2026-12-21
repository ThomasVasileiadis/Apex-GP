import { Camera, Pause, Volume2, VolumeX } from 'lucide-react';
import { Minimap } from './Minimap';
import type { CameraMode, TelemetrySnapshot, TrackId } from '../game/types';

export function formatLapTime(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '--:--.---';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const ms = Math.floor((seconds - Math.floor(seconds)) * 1000);
  return `${mins}:${String(secs).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

interface HudProps {
  telemetry: TelemetrySnapshot;
  minimapCars: { id: string; x: number; z: number; color: string; isLocal: boolean }[];
  trackId: TrackId;
  cameraMode: CameraMode;
  muted: boolean;
  assistsEnabled: boolean;
  countdown: number | 'GO' | null;
  banner: string | null;
  roomCode: string | null;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onOpenPause: () => void;
}

export function Hud({
  telemetry,
  minimapCars,
  trackId,
  cameraMode,
  muted,
  assistsEnabled,
  countdown,
  banner,
  roomCode,
  onToggleMute,
  onCycleCamera,
  onOpenPause,
}: HudProps) {
  const rpmPct = Math.min(1, telemetry.rpm / telemetry.maxRpm);
  const arcLen = 198;
  const dashOffset = arcLen * (1 - rpmPct);
  const gearLabel = telemetry.gear === -1 ? 'R' : telemetry.gear === 0 ? 'N' : String(telemetry.gear);
  const tachColor = rpmPct > 0.9 ? '#ef4444' : rpmPct > 0.78 ? '#f59e0b' : '#38bdf8';

  return (
    <div className="fixed inset-0 z-20 pointer-events-none flex flex-col justify-between p-4 sm:p-5">
      {/* Top Row */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-Left: Position, Lap & Timing */}
        <div className="hud-panel rounded-lg px-4 py-2.5 flex items-center gap-5">
          <div>
            <div className="text-[10px] font-semibold tracking-wider text-slate-400">POS</div>
            <div className="font-display text-3xl leading-none font-bold text-white hud-text-shadow">
              <span data-testid="hud-position">{telemetry.position}</span>
              <span className="text-base text-slate-400 font-semibold">/{telemetry.totalCars}</span>
            </div>
          </div>

          <div className="h-9 w-px bg-white/15" />

          <div>
            <div className="text-[10px] font-semibold tracking-wider text-slate-400">LAP</div>
            <div className="font-display text-3xl leading-none font-bold text-white hud-text-shadow">
              <span data-testid="hud-lap">{telemetry.lap}</span>
              <span className="text-base text-slate-400 font-semibold">/{telemetry.totalLaps}</span>
            </div>
          </div>

          <div className="h-9 w-px bg-white/15 hidden sm:block" />

          <div className="hidden sm:flex flex-col gap-0.5">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-400 font-medium">TIME</span>
              <span className="font-mono-nums font-semibold text-white" data-testid="hud-laptime">
                {formatLapTime(telemetry.currentLapTime)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="text-slate-400 font-medium">BEST</span>
              <span className="font-mono-nums font-semibold text-amber-300">
                {formatLapTime(telemetry.bestLapTime)}
              </span>
            </div>
          </div>

          {telemetry.driftScore > 0 && (
            <>
              <div className="h-9 w-px bg-white/15 hidden sm:block" />
              <div className="hidden sm:flex flex-col">
                <div className="text-[10px] font-semibold tracking-wider text-amber-400">DRIFT</div>
                <div
                  className="font-mono-nums text-base leading-tight font-bold text-white"
                  data-testid="hud-drift-total"
                >
                  {telemetry.driftScore.toLocaleString()}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Top-Right: Utility Buttons & optional Room Code */}
        <div className="flex items-center gap-2 pointer-events-auto">
          {roomCode && (
            <div className="hud-panel-subtle rounded-lg px-3 py-2 text-xs text-slate-200 font-mono-nums hidden sm:flex items-center gap-2 pointer-events-none">
              <span className="text-slate-400">ROOM</span>
              <span className="font-bold tracking-wider text-white">{roomCode}</span>
            </div>
          )}

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onCycleCamera();
            }}
            aria-label={`Switch camera (current: ${cameraMode})`}
            title={`Camera: ${cameraMode} [C]`}
            className="hud-panel-subtle hover:bg-slate-800/90 text-white rounded-lg h-10 px-3 flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer"
          >
            <Camera className="w-4 h-4 text-slate-300" />
            <span className="capitalize hidden sm:inline">{cameraMode}</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            title="Mute [M]"
            className="hud-panel-subtle hover:bg-slate-800/90 text-white rounded-lg w-10 h-10 flex items-center justify-center transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4 text-slate-200" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPause();
            }}
            aria-label="Pause race"
            title="Pause [Esc]"
            className="hud-panel-subtle hover:bg-slate-800/90 text-white rounded-lg w-10 h-10 flex items-center justify-center transition-colors cursor-pointer"
          >
            <Pause className="w-4 h-4 text-slate-200" />
          </button>
        </div>
      </div>

      {/* Center transient overlays (Countdown / Lap / Wrong Way) */}
      <div className="flex flex-col items-center justify-center gap-2">
        {countdown !== null && (
          <div className="hud-panel rounded-xl px-8 py-4 flex flex-col items-center gap-3">
            <div className="flex items-center gap-3">
              {[1, 2, 3].map((idx) => (
                <span
                  key={idx}
                  className="w-6 h-6 rounded-full border-2 border-slate-950"
                  style={{
                    backgroundColor:
                      countdown === 'GO'
                        ? '#22c55e'
                        : idx <= 4 - Number(countdown)
                          ? '#ef4444'
                          : '#334155',
                  }}
                />
              ))}
            </div>
            <div
              className="font-display text-5xl font-extrabold tracking-tight hud-text-shadow"
              style={{ color: countdown === 'GO' ? '#4ade80' : '#f8fafc' }}
              data-testid="hud-countdown"
            >
              {countdown}
            </div>
          </div>
        )}

        {countdown === null && banner && (
          <div className="hud-panel rounded-lg px-6 py-2">
            <span className="font-display text-2xl font-bold tracking-wide text-amber-300">
              {banner}
            </span>
          </div>
        )}

        {countdown === null && telemetry.wrongWay && (
          <div className="bg-red-700/90 border border-red-400/60 rounded-lg px-5 py-1.5">
            <span className="font-display text-lg font-bold tracking-wider text-white">
              WRONG WAY
            </span>
          </div>
        )}

        {countdown === null && (telemetry.isDrifting || telemetry.driftChainScore > 0 || telemetry.driftFailed) && (
          <div
            className="hud-panel rounded-lg px-5 py-2 flex flex-col items-center gap-1"
            data-testid="hud-drift-banner"
          >
            {telemetry.driftFailed ? (
              <span className="font-display text-lg font-extrabold tracking-wider text-rose-400">
                DRIFT LOST
              </span>
            ) : (
              <>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-[11px] font-bold tracking-widest text-amber-400">
                    {telemetry.isDrifting ? `DRIFT ${telemetry.driftAngleDeg}°` : 'COMBO'}
                  </span>
                  <span className="font-display text-2xl font-extrabold leading-none text-white tabular-nums">
                    +{telemetry.driftChainScore.toLocaleString()}
                  </span>
                  <span className="font-display text-base font-extrabold text-amber-300">
                    ×{telemetry.driftMultiplier}
                  </span>
                </div>
                <div className="w-36 h-1 bg-slate-700/80 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-400 transition-all duration-75"
                    style={{ width: `${Math.min(100, Math.round((telemetry.driftComboTimer / 2.4) * 100))}%` }}
                  />
                </div>
              </>
            )}
          </div>
        )}

        {countdown === null && telemetry.driftBoostActive && !telemetry.isDrifting && (
          <div className="hud-panel-subtle rounded-md px-3.5 py-1">
            <span className="font-display text-xs font-extrabold tracking-widest text-emerald-400">
              EXIT BOOST
            </span>
          </div>
        )}
      </div>

      {/* Bottom Row: Minimap (left) + Digital Tachometer Cluster (right) */}
      <div className="flex items-end justify-between gap-4">
        <div className="hidden sm:block">
          <Minimap trackId={trackId} cars={minimapCars} />
        </div>

        {/* Digital Motorsport Speed / Gear / RPM Cluster */}
        <div className="hud-panel rounded-xl px-4 py-3 ml-auto flex items-center gap-4">
          {/* Throttle / Brake pedal bars */}
          <div className="flex items-end gap-1.5 h-16">
            <div className="w-2.5 h-full bg-slate-800 rounded-sm overflow-hidden flex flex-col justify-end" title="Brake">
              <div
                className="w-full bg-red-500 transition-all duration-75"
                style={{ height: `${Math.round(telemetry.brake * 100)}%` }}
              />
            </div>
            <div className="w-2.5 h-full bg-slate-800 rounded-sm overflow-hidden flex flex-col justify-end" title="Throttle">
              <div
                className="w-full bg-emerald-400 transition-all duration-75"
                style={{ height: `${Math.round(telemetry.throttle * 100)}%` }}
              />
            </div>
          </div>

          {/* Tachometer Arc + Speed */}
          <div className="relative w-36 h-24 flex flex-col items-center justify-end pb-1">
            <svg viewBox="0 0 144 96" className="absolute inset-0 w-full h-full">
              <path
                d="M 16 80 A 56 56 0 0 1 128 80"
                fill="none"
                stroke="rgba(148,163,184,0.24)"
                strokeWidth="8.5"
                strokeLinecap="round"
              />
              <path
                d="M 16 80 A 56 56 0 0 1 128 80"
                fill="none"
                stroke={tachColor}
                strokeWidth="8.5"
                strokeLinecap="round"
                strokeDasharray={arcLen}
                strokeDashoffset={dashOffset}
              />
            </svg>

            <div
              className="font-display text-3xl sm:text-4xl font-extrabold leading-none text-white hud-text-shadow mb-1"
              data-testid="hud-speed"
            >
              {telemetry.speedKmh}
            </div>
            <div className="text-[10px] font-semibold tracking-wider text-slate-400">
              KM/H
            </div>
          </div>

          {/* Gear & Driver Aids */}
          <div className="flex flex-col items-center gap-1.5 min-w-[44px]">
            <div
              className="w-11 h-11 rounded-md bg-slate-900 border border-white/20 flex items-center justify-center font-display text-2xl font-extrabold text-amber-400"
              data-testid="hud-gear"
            >
              {gearLabel}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-mono-nums font-semibold">
              <span className={telemetry.absActive ? 'text-amber-400' : assistsEnabled ? 'text-slate-300' : 'text-slate-600'}>
                ABS
              </span>
              <span className={telemetry.tcsActive ? 'text-amber-400' : assistsEnabled ? 'text-slate-300' : 'text-slate-600'}>
                TCS
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
