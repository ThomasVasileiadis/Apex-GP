import { useState } from 'react';
import { ArrowLeft, Copy, Check, Flag, Users } from 'lucide-react';
import { LIVERIES, TRACK_META, type RoomInfo, type TrackId } from '../game/types';

interface LobbyModalProps {
  wsConnected: boolean;
  playerId: string | null;
  playerName: string;
  selectedLivery: string;
  selectedTrack: TrackId;
  room: RoomInfo | null;
  error: string | null;
  onNameChange: (name: string) => void;
  onLiveryChange: (liveryId: string) => void;
  onTrackChange: (trackId: TrackId) => void;
  onCreateRoom: (fillAI: boolean, totalLaps: number) => void;
  onJoinRoom: (code: string) => void;
  onQuickJoin: () => void;
  onLeaveRoom: () => void;
  onUpdateRoom: (opts: { trackId?: TrackId; totalLaps?: number; fillAI?: boolean }) => void;
  onToggleReady: () => void;
  onStartRace: () => void;
  onClose: () => void;
}

export function LobbyModal({
  wsConnected,
  playerId,
  playerName,
  selectedLivery,
  selectedTrack,
  room,
  error,
  onNameChange,
  onLiveryChange,
  onTrackChange,
  onCreateRoom,
  onJoinRoom,
  onQuickJoin,
  onLeaveRoom,
  onUpdateRoom,
  onToggleReady,
  onStartRace,
  onClose,
}: LobbyModalProps) {
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);

  const isHost = room ? room.hostId === playerId : false;
  const me = room?.players.find((p) => p.id === playerId);

  const handleCopy = () => {
    if (!room) return;
    void navigator.clipboard?.writeText(room.code).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/60">
      <div className="hud-panel rounded-xl w-full max-w-2xl p-6 text-slate-100 flex flex-col gap-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={room ? onLeaveRoom : onClose}
              aria-label={room ? 'Leave room' : 'Back to title'}
              className="w-9 h-9 rounded-lg bg-slate-800/90 hover:bg-slate-700 flex items-center justify-center text-slate-200 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div>
              <h2 className="font-display text-2xl font-bold leading-tight text-white">
                {room ? `Room ${room.code}` : 'Multiplayer Paddock'}
              </h2>
              <p className="text-xs text-slate-400">
                {wsConnected ? 'Connected to live racing server' : 'Connecting to server...'}
              </p>
            </div>
          </div>

          {room && (
            <button
              type="button"
              onClick={handleCopy}
              className="h-9 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold flex items-center gap-1.5 text-slate-100 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy Code'}</span>
            </button>
          )}
        </div>

        {error && (
          <div className="rounded-lg bg-red-950/80 border border-red-500/50 px-4 py-2.5 text-xs text-red-200">
            {error}
          </div>
        )}

        {/* Driver identity row */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-300">Driver Name</span>
            <input
              type="text"
              value={playerName}
              maxLength={18}
              onChange={(e) => onNameChange(e.target.value)}
              placeholder="Enter driver name"
              className="h-10 px-3 rounded-lg bg-slate-900 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
            />
          </label>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-slate-300">Car Livery</span>
            <div className="flex items-center gap-2 h-10">
              {LIVERIES.map((liv) => {
                const active = selectedLivery === liv.id;
                return (
                  <button
                    key={liv.id}
                    type="button"
                    onClick={() => onLiveryChange(liv.id)}
                    aria-label={liv.name}
                    title={liv.name}
                    className={`w-8 h-8 rounded-full border-2 transition-transform cursor-pointer ${
                      active ? 'border-white scale-110' : 'border-slate-700 hover:scale-105'
                    }`}
                    style={{ backgroundColor: liv.primary }}
                  />
                );
              })}
            </div>
          </div>
        </div>

        {!room ? (
          /* Pre-room Create / Join controls */
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
              <span className="text-xs font-semibold text-slate-300">Circuit</span>
              <div className="grid grid-cols-2 gap-3">
                {(['riviera', 'alpine'] as TrackId[]).map((id) => {
                  const meta = TRACK_META[id];
                  const active = selectedTrack === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onTrackChange(id)}
                      className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-slate-800 border-amber-400 text-white'
                          : 'bg-slate-900/70 border-white/10 text-slate-300 hover:border-white/25'
                      }`}
                    >
                      <div className="font-display font-bold text-sm">{meta.name}</div>
                      <div className="text-xs text-slate-400 mt-0.5">
                        {meta.location} · {meta.lengthLabel}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                disabled={!wsConnected}
                onClick={() => onCreateRoom(true, 3)}
                className="h-11 rounded-lg bg-red-600 hover:bg-red-500 disabled:bg-slate-700 disabled:text-slate-400 font-display font-bold text-sm text-white transition-colors cursor-pointer"
              >
                Create Room
              </button>

              <button
                type="button"
                disabled={!wsConnected}
                onClick={onQuickJoin}
                className="h-11 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:bg-slate-800 disabled:text-slate-500 border border-white/15 font-display font-semibold text-sm text-white flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Users className="w-4 h-4" />
                <span>Quick Join</span>
              </button>
            </div>

            <form
              className="flex items-center gap-2 border-t border-white/10 pt-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (joinCode.trim()) onJoinRoom(joinCode.trim());
              }}
            >
              <input
                type="text"
                value={joinCode}
                maxLength={6}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="Enter 6-letter room code"
                aria-label="Room code"
                className="flex-1 h-10 px-3 rounded-lg bg-slate-900 border border-white/15 font-mono-nums text-sm tracking-widest uppercase text-white focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={!wsConnected || joinCode.trim().length < 4}
                className="h-10 px-5 rounded-lg bg-white text-slate-950 hover:bg-slate-200 disabled:bg-slate-700 disabled:text-slate-400 font-semibold text-sm transition-colors cursor-pointer"
              >
                Join Room
              </button>
            </form>
          </div>
        ) : (
          /* Inside Active Room Lobby */
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/70 rounded-lg px-4 py-3 border border-white/10">
              <div className="flex items-center gap-3 text-xs">
                <span className="font-semibold text-slate-300">Track:</span>
                {isHost ? (
                  <select
                    value={room.trackId}
                    onChange={(e) => onUpdateRoom({ trackId: e.target.value as TrackId })}
                    aria-label="Select track"
                    className="bg-slate-800 text-white rounded px-2 py-1 border border-white/15"
                  >
                    <option value="riviera">Riviera GP</option>
                    <option value="alpine">Alpine Pass</option>
                  </select>
                ) : (
                  <span className="font-semibold text-white">{TRACK_META[room.trackId].name}</span>
                )}
              </div>

              <div className="flex items-center gap-3 text-xs">
                <span className="font-semibold text-slate-300">Laps:</span>
                {isHost ? (
                  <select
                    value={room.totalLaps}
                    onChange={(e) => onUpdateRoom({ totalLaps: Number(e.target.value) })}
                    aria-label="Select lap count"
                    className="bg-slate-800 text-white rounded px-2 py-1 border border-white/15 font-mono-nums"
                  >
                    <option value={1}>1</option>
                    <option value={2}>2</option>
                    <option value={3}>3</option>
                    <option value={5}>5</option>
                  </select>
                ) : (
                  <span className="font-mono-nums font-semibold text-white">{room.totalLaps}</span>
                )}
              </div>

              {isHost && (
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={room.fillAI}
                    onChange={(e) => onUpdateRoom({ fillAI: e.target.checked })}
                    className="accent-red-500"
                  />
                  <span>Fill empty grid with AI</span>
                </label>
              )}
            </div>

            {/* Connected Drivers List */}
            <div className="flex flex-col gap-2">
              <div className="text-xs font-semibold text-slate-300">
                Starting Grid ({room.players.length}/8 drivers)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {room.players.map((p, idx) => {
                  const liv = LIVERIES.find((l) => l.id === p.liveryId) ?? LIVERIES[0];
                  return (
                    <div
                      key={p.id}
                      className="flex items-center justify-between bg-slate-900/80 border border-white/10 rounded-lg px-3 py-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="font-mono-nums text-xs text-slate-400 w-4">
                          {idx + 1}
                        </span>
                        <span
                          className="w-3 h-3 rounded-full shrink-0"
                          style={{ backgroundColor: liv.primary }}
                        />
                        <span className="text-sm font-medium text-white truncate">
                          {p.name}
                          {p.id === playerId ? ' (You)' : ''}
                        </span>
                      </div>
                      <span className="text-[11px] font-medium text-slate-400 shrink-0 ml-2">
                        {p.isHost ? 'Host' : p.ready ? 'Ready' : 'Waiting'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={onLeaveRoom}
                className="h-10 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
              >
                Leave Room
              </button>

              {isHost ? (
                <button
                  type="button"
                  onClick={onStartRace}
                  className="h-11 px-6 rounded-lg bg-red-600 hover:bg-red-500 text-white font-display font-bold text-sm flex items-center gap-2 cursor-pointer"
                >
                  <Flag className="w-4 h-4" />
                  <span>Start Race</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onToggleReady}
                  className="h-11 px-6 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-bold text-sm cursor-pointer"
                >
                  {me?.ready ? 'Cancel Ready' : 'Ready Up'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
