import { LIVERIES, type StandingsEntry } from '../game/types';
import { formatLapTime } from './Hud';

interface PauseModalProps {
  assistsEnabled: boolean;
  manualGearbox: boolean;
  isMultiplayer: boolean;
  onToggleAssists: () => void;
  onToggleGearbox: () => void;
  onResume: () => void;
  onRestart: () => void;
  onResetCar: () => void;
  onExitTitle: () => void;
}

export function PauseModal({
  assistsEnabled,
  manualGearbox,
  isMultiplayer,
  onToggleAssists,
  onToggleGearbox,
  onResume,
  onRestart,
  onResetCar,
  onExitTitle,
}: PauseModalProps) {
  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/65">
      <div className="hud-panel rounded-xl w-full max-w-sm p-6 flex flex-col gap-4">
        <h2 className="font-display text-3xl font-bold text-white text-center">Paused</h2>

        <div className="flex flex-col gap-2 py-2 border-y border-white/10">
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-300">Driving Assists (ABS / TCS)</span>
            <button
              type="button"
              onClick={onToggleAssists}
              className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                assistsEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              {assistsEnabled ? 'On' : 'Pro Sim'}
            </button>
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="text-slate-300">Gearbox (Q / E)</span>
            <button
              type="button"
              onClick={onToggleGearbox}
              className={`px-3 py-1 rounded text-xs font-semibold cursor-pointer ${
                manualGearbox ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-200'
              }`}
            >
              {manualGearbox ? 'Manual' : 'Auto'}
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onResume}
            className="h-11 rounded-lg bg-red-600 hover:bg-red-500 text-white font-display font-bold text-sm cursor-pointer"
          >
            Resume Race
          </button>
          <button
            type="button"
            onClick={onResetCar}
            className="h-10 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium cursor-pointer"
          >
            Recover Car to Track
          </button>
          {!isMultiplayer && (
            <button
              type="button"
              onClick={onRestart}
              className="h-10 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium cursor-pointer"
            >
              Restart Race
            </button>
          )}
          <button
            type="button"
            onClick={onExitTitle}
            className="h-10 rounded-lg bg-transparent hover:bg-slate-800/70 border border-white/15 text-slate-300 text-sm font-medium cursor-pointer"
          >
            Exit to Title
          </button>
        </div>
      </div>
    </div>
  );
}

interface ResultsModalProps {
  standings: StandingsEntry[];
  isMultiplayer: boolean;
  onPlayAgain: () => void;
  onReturnLobby: () => void;
  onExitTitle: () => void;
}

export function ResultsModal({
  standings,
  isMultiplayer,
  onPlayAgain,
  onReturnLobby,
  onExitTitle,
}: ResultsModalProps) {
  const local = standings.find((s) => s.isLocal);
  const pos = local?.position ?? 1;

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/70">
      <div className="hud-panel rounded-xl w-full max-w-xl p-6 flex flex-col gap-5">
        <div className="text-center border-b border-white/10 pb-4">
          <div className="text-xs font-semibold tracking-wider text-amber-400">
            RACE CLASSIFICATION
          </div>
          <h2 className="font-display text-4xl font-extrabold text-white mt-1">
            {pos === 1 ? 'Victory — P1' : `Finished P${pos}`}
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-400 border-b border-white/10">
                <th className="py-2 pr-3 font-semibold">Pos</th>
                <th className="py-2 pr-3 font-semibold">Driver</th>
                <th className="py-2 pr-3 font-semibold text-right">Best Lap</th>
                <th className="py-2 font-semibold text-right">Gap / Time</th>
              </tr>
            </thead>
            <tbody>
              {standings.map((entry) => {
                const liv = LIVERIES.find((l) => l.id === entry.liveryId) ?? LIVERIES[0];
                return (
                  <tr
                    key={entry.id}
                    className={`border-b border-white/5 ${
                      entry.isLocal ? 'bg-amber-500/15 font-semibold text-white' : 'text-slate-200'
                    }`}
                  >
                    <td className="py-2.5 pr-3 font-mono-nums">{entry.position}</td>
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: liv.primary }}
                        />
                        <span>
                          {entry.name}
                          {entry.isLocal ? ' (You)' : entry.isAI ? ' · AI' : ''}
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono-nums text-xs">
                      {formatLapTime(entry.bestLapTime)}
                    </td>
                    <td className="py-2.5 text-right font-mono-nums text-xs text-slate-300">
                      {entry.position === 1
                        ? formatLapTime(entry.finishTime)
                        : entry.gapSeconds !== null
                          ? `+${entry.gapSeconds.toFixed(2)}s`
                          : 'Running'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          <button
            type="button"
            onClick={onExitTitle}
            className="h-10 px-4 rounded-lg bg-transparent hover:bg-slate-800 border border-white/15 text-sm font-medium text-slate-300 cursor-pointer"
          >
            Title
          </button>
          {isMultiplayer ? (
            <button
              type="button"
              onClick={onReturnLobby}
              className="h-11 px-6 rounded-lg bg-red-600 hover:bg-red-500 text-white font-display font-bold text-sm cursor-pointer"
            >
              Return to Room
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onPlayAgain}
              className="h-11 px-6 rounded-lg bg-red-600 hover:bg-red-500 text-white font-display font-bold text-sm cursor-pointer"
            >
              Race Again
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
