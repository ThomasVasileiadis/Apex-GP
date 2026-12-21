import { Play, Users } from 'lucide-react';
import { TRACK_META, type TrackId } from '../game/types';

interface TitleScreenProps {
  selectedTrack: TrackId;
  onSelectTrack: (track: TrackId) => void;
  onStartSolo: () => void;
  onOpenMultiplayer: () => void;
  wsConnected: boolean;
}

export function TitleScreen({
  selectedTrack,
  onSelectTrack,
  onStartSolo,
  onOpenMultiplayer,
  wsConnected,
}: TitleScreenProps) {
  const trackMeta = TRACK_META[selectedTrack];

  return (
    <div className="fixed inset-0 z-20 flex flex-col justify-between p-6 sm:p-10 pointer-events-none">
      {/* Measured scrim on the left side for guaranteed legibility over live daylight 3D flyover */}
      <div
        className="fixed inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(90deg, rgba(6,11,22,0.82) 0%, rgba(6,11,22,0.46) 44%, rgba(6,11,22,0.0) 78%)',
        }}
      />

      <div className="relative z-10 flex items-center justify-between">
        <div className="text-xs font-medium text-slate-200/90 flex items-center gap-2">
          <span>{trackMeta.location}</span>
          <span aria-hidden="true">·</span>
          <span>{trackMeta.lengthLabel}</span>
          <span aria-hidden="true">·</span>
          <span>{trackMeta.corners} turns</span>
        </div>
        <div className="text-xs font-medium text-slate-200/90">
          {wsConnected ? 'Multiplayer server online' : 'Offline solo ready'}
        </div>
      </div>

      {/* Main Left-Aligned Title Lockup */}
      <div className="relative z-10 max-w-lg flex flex-col gap-6 pointer-events-auto">
        <div>
          <svg
            viewBox="0 0 380 86"
            className="w-[300px] sm:w-[360px] h-auto"
            role="img"
            aria-label="Apex GP"
          >
            <polygon points="0,70 28,16 54,16 26,70" fill="#dc2626" />
            <polygon points="34,70 50,40 68,40 52,70" fill="#f59e0b" />
            <text
              x="76"
              y="62"
              fill="#f8fafc"
              fontFamily="Oxanium, sans-serif"
              fontWeight="800"
              fontSize="62"
              letterSpacing="-1.5"
            >
              APEX GP
            </text>
          </svg>
          <p className="text-sm sm:text-base text-slate-200/90 mt-1 max-w-md leading-relaxed">
            Dynamic weight-transfer physics, Pacejka tire grip, and live multiplayer grids across coastal and alpine circuits.
          </p>
        </div>

        {/* Circuit Segmented Selector */}
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-950/75 border border-white/15 self-start">
          {(['riviera', 'alpine'] as TrackId[]).map((id) => {
            const active = selectedTrack === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onSelectTrack(id)}
                className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-white text-slate-950'
                    : 'text-slate-200 hover:text-white'
                }`}
              >
                {TRACK_META[id].name}
              </button>
            );
          })}
        </div>

        {/* Primary Actions */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onStartSolo}
            className="h-12 px-7 rounded-lg bg-red-600 hover:bg-red-500 active:bg-red-700 text-white font-display font-bold text-base tracking-wide flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Play className="w-4 h-4 fill-current" />
            <span>Solo Race</span>
          </button>

          <button
            type="button"
            onClick={onOpenMultiplayer}
            className="h-12 px-6 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-white/20 text-white font-display font-semibold text-base tracking-wide flex items-center gap-2.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Users className="w-4 h-4" />
            <span>Multiplayer</span>
          </button>
        </div>
      </div>

      {/* Flat borderless bottom control hint */}
      <div className="relative z-10 text-xs text-slate-200/85 hud-text-shadow">
        WASD / Arrows Drive · Space Handbrake · Q / E Shift · C Camera · R Reset · Esc Pause
      </div>
    </div>
  );
}
