import { useCallback, useEffect, useRef, useState } from 'react';
import { RacingEngine } from './game/engine';
import { MultiplayerClient } from './game/network';
import type { ServerMessage } from './game/protocol';
import {
  GT3_CONFIG,
  LIVERIES,
  TRACK_META,
  type CameraMode,
  type RaceParticipant,
  type RoomInfo,
  type ScreenState,
  type StandingsEntry,
  type TelemetrySnapshot,
  type TrackId,
} from './game/types';
import { TitleScreen } from './components/TitleScreen';
import { Hud } from './components/Hud';
import { LobbyModal } from './components/LobbyModal';
import { PauseModal, ResultsModal } from './components/StatusModals';

const INITIAL_TELEMETRY: TelemetrySnapshot = {
  speedKmh: 0,
  rpm: GT3_CONFIG.idleRpm,
  maxRpm: GT3_CONFIG.maxRpm,
  gear: 1,
  throttle: 0,
  brake: 0,
  absActive: false,
  tcsActive: false,
  surface: 'asphalt',
  position: 1,
  totalCars: 6,
  lap: 1,
  totalLaps: 3,
  currentLapTime: 0,
  bestLapTime: null,
  lastLapTime: null,
  lapDelta: null,
  wrongWay: false,
  slipRatio: 0,
  isDrifting: false,
  driftAngleDeg: 0,
  driftScore: 0,
  driftChainScore: 0,
  driftMultiplier: 1,
  driftComboTimer: 0,
  driftBoostActive: false,
  driftFailed: false,
};

const AI_NAMES = ['M. Bellini', 'K. Lindqvist', 'T. Sato', 'L. Moreau', 'D. Richter'];

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RacingEngine | null>(null);
  const netRef = useRef<MultiplayerClient | null>(null);

  const [screen, setScreen] = useState<ScreenState>('title');
  const [selectedTrack, setSelectedTrack] = useState<TrackId>('riviera');
  const [playerName, setPlayerName] = useState('Driver');
  const [selectedLivery, setSelectedLivery] = useState(LIVERIES[0].id);

  const [wsConnected, setWsConnected] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);

  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>(INITIAL_TELEMETRY);
  const [minimapCars, setMinimapCars] = useState<
    { id: string; x: number; z: number; color: string; isLocal: boolean }[]
  >([]);
  const [countdown, setCountdown] = useState<number | 'GO' | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [standings, setStandings] = useState<StandingsEntry[]>([]);
  const [isMultiplayerRace, setIsMultiplayerRace] = useState(false);

  const [cameraMode, setCameraMode] = useState<CameraMode>('chase');
  const [muted, setMuted] = useState(false);
  const [assistsEnabled, setAssistsEnabled] = useState(true);
  const [manualGearbox, setManualGearbox] = useState(false);

  const screenRef = useRef(screen);
  screenRef.current = screen;
  const playerIdRef = useRef(playerId);
  playerIdRef.current = playerId;

  // Mirror screen state to body dataset for accessibility & verification
  useEffect(() => {
    const mapped = screen === 'lobby' ? 'title' : screen;
    document.body.dataset.state = mapped;
  }, [screen]);

  const buildSoloParticipants = useCallback(
    (myLivery: string, myName: string): RaceParticipant[] => {
      const otherLiveries = LIVERIES.map((l) => l.id).filter((id) => id !== myLivery);
      const list: RaceParticipant[] = [];
      // Put player mid-pack at P4 for immediate racing action
      for (let i = 0; i < 5; i++) {
        const gridIndex = i < 3 ? i : i + 1;
        list.push({
          id: `ai_${i}`,
          name: AI_NAMES[i % AI_NAMES.length],
          liveryId: otherLiveries[i % otherLiveries.length],
          isAI: true,
          isLocal: false,
          aiSkill: 0.72 + i * 0.06,
          gridIndex,
        });
      }
      list.push({
        id: 'local_player',
        name: myName.trim() || 'Driver',
        liveryId: myLivery,
        isAI: false,
        isLocal: true,
        gridIndex: 3,
      });
      return list;
    },
    []
  );

  const startSoloRace = useCallback(
    (trackOverride?: TrackId, countdownMs = 2600) => {
      const targetTrack = trackOverride ?? selectedTrack;
      const participants = buildSoloParticipants(selectedLivery, playerName);
      setIsMultiplayerRace(false);
      setStandings([]);
      setCountdown(null);
      setBanner(null);
      setScreen('playing');
      (document.activeElement as HTMLElement | null)?.blur?.();
      engineRef.current?.startRace({
        trackId: targetTrack,
        participants,
        totalLaps: TRACK_META[targetTrack].defaultLaps,
        isMultiplayer: false,
        countdownMs,
      });
    },
    [buildSoloParticipants, playerName, selectedLivery, selectedTrack]
  );

  // Initialize Three.js RacingEngine once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new RacingEngine(container, 'riviera', {
      onTelemetry: (snap, dots) => {
        setTelemetry(snap);
        setMinimapCars(dots);
      },
      onCountdown: (val) => setCountdown(val),
      onBanner: (text) => setBanner(text),
      onFinish: (finalStandings) => {
        setStandings(finalStandings);
        setScreen('gameover');
      },
      onSendLocalState: (state) => {
        netRef.current?.send({ type: 'car:state', state });
      },
    });
    engineRef.current = engine;

    // Support ?autostart=1 to jump directly into active racing
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const trackParam = params.get('track') === 'alpine' ? 'alpine' : 'riviera';
      setSelectedTrack(trackParam);
      const participants = buildSoloParticipants(LIVERIES[0].id, 'Driver');
      setIsMultiplayerRace(false);
      setScreen('playing');
      engine.startRace({
        trackId: trackParam,
        participants,
        totalLaps: TRACK_META[trackParam].defaultLaps,
        isMultiplayer: false,
        countdownMs: 0,
      });
    }

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Initialize real WebSocket multiplayer client
  useEffect(() => {
    const client = new MultiplayerClient(
      (msg: ServerMessage) => {
        switch (msg.type) {
          case 'welcome':
            setPlayerId(msg.playerId);
            break;
          case 'room:state':
            setRoom(msg.room);
            setLobbyError(null);
            if (msg.room.trackId && screenRef.current === 'lobby') {
              setSelectedTrack(msg.room.trackId);
              engineRef.current?.loadTrack(msg.room.trackId);
            }
            if (msg.room.status === 'lobby' && screenRef.current === 'gameover') {
              setScreen('lobby');
              engineRef.current?.setupTitleDemo();
            }
            break;
          case 'room:left':
            setRoom(null);
            setLobbyError(null);
            break;
          case 'race:countdown': {
            setRoom(msg.room);
            setSelectedTrack(msg.room.trackId);
            setIsMultiplayerRace(true);
            setStandings([]);
            setBanner(null);
            setScreen('playing');
            const myId = playerIdRef.current;
            const participants: RaceParticipant[] = msg.room.players.map((p) => ({
              ...p,
              isLocal: !p.isAI && p.id === myId,
            }));
            const remaining = Math.max(0, msg.raceStartAt - msg.serverTime);
            engineRef.current?.startRace({
              trackId: msg.room.trackId,
              participants,
              totalLaps: msg.room.totalLaps,
              isMultiplayer: true,
              countdownMs: remaining,
            });
            break;
          }
          case 'race:snapshot':
            engineRef.current?.applyRemoteSnapshots(msg.states);
            break;
          case 'race:finished':
            setRoom(msg.room);
            if (engineRef.current) {
              setStandings(engineRef.current.getStandings());
            }
            setScreen('gameover');
            break;
          case 'error':
            setLobbyError(msg.message);
            break;
          default:
            break;
        }
      },
      (connected) => setWsConnected(connected)
    );
    netRef.current = client;
    client.connect();

    return () => {
      client.disconnect();
      netRef.current = null;
    };
  }, []);

  // Global keyboard shortcuts (Start, Pause, Camera, Mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.repeat) return;

      if (screenRef.current === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        startSoloRace();
        return;
      }

      if (e.code === 'Escape' || e.code === 'KeyP') {
        if (screenRef.current === 'playing') {
          engineRef.current?.setPaused(true);
          setScreen('paused');
        } else if (screenRef.current === 'paused') {
          engineRef.current?.setPaused(false);
          setScreen('playing');
        } else if (screenRef.current === 'lobby' && !room) {
          setScreen('title');
        }
        return;
      }

      if (e.code === 'KeyC' && screenRef.current === 'playing') {
        const next = engineRef.current?.cycleCamera();
        if (next) setCameraMode(next);
      }
      if (e.code === 'KeyM') {
        setMuted((prev) => {
          const next = !prev;
          engineRef.current?.setMuted(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [room, startSoloRace]);

  const handleSelectTrack = (track: TrackId) => {
    setSelectedTrack(track);
    engineRef.current?.loadTrack(track);
  };

  const handleExitToTitle = () => {
    if (room) {
      netRef.current?.send({ type: 'room:leave' });
      setRoom(null);
    }
    setIsMultiplayerRace(false);
    setCountdown(null);
    setBanner(null);
    setScreen('title');
    engineRef.current?.setupTitleDemo();
  };

  const handleReturnToLobby = () => {
    if (room && room.hostId === playerId) {
      netRef.current?.send({ type: 'race:reset' });
    }
    setScreen('lobby');
    engineRef.current?.setupTitleDemo();
  };

  return (
    <main className="relative w-full h-full overflow-hidden bg-slate-950">
      {/* Dedicated isolated WebGL canvas mount container */}
      <div
        ref={mountRef}
        data-testid="game-canvas"
        className="absolute inset-0 w-full h-full"
      />

      {screen === 'title' && (
        <TitleScreen
          selectedTrack={selectedTrack}
          onSelectTrack={handleSelectTrack}
          onStartSolo={() => startSoloRace()}
          onOpenMultiplayer={() => {
            setLobbyError(null);
            setScreen('lobby');
          }}
          wsConnected={wsConnected}
        />
      )}

      {screen === 'lobby' && (
        <LobbyModal
          wsConnected={wsConnected}
          playerId={playerId}
          playerName={playerName}
          selectedLivery={selectedLivery}
          selectedTrack={selectedTrack}
          room={room}
          error={lobbyError}
          onNameChange={(name) => {
            setPlayerName(name);
            if (room) netRef.current?.send({ type: 'player:update', name });
          }}
          onLiveryChange={(liv) => {
            setSelectedLivery(liv);
            if (room) netRef.current?.send({ type: 'player:update', liveryId: liv });
          }}
          onTrackChange={handleSelectTrack}
          onCreateRoom={(fillAI, totalLaps) => {
            setLobbyError(null);
            netRef.current?.send({
              type: 'room:create',
              name: playerName || 'Driver',
              liveryId: selectedLivery,
              trackId: selectedTrack,
              totalLaps,
              fillAI,
            });
          }}
          onJoinRoom={(code) => {
            setLobbyError(null);
            netRef.current?.send({
              type: 'room:join',
              code,
              name: playerName || 'Driver',
              liveryId: selectedLivery,
            });
          }}
          onQuickJoin={() => {
            setLobbyError(null);
            netRef.current?.send({
              type: 'room:quick',
              name: playerName || 'Driver',
              liveryId: selectedLivery,
              trackId: selectedTrack,
            });
          }}
          onLeaveRoom={() => {
            netRef.current?.send({ type: 'room:leave' });
            setRoom(null);
          }}
          onUpdateRoom={(opts) => {
            netRef.current?.send({ type: 'room:update', ...opts });
          }}
          onToggleReady={() => {
            const me = room?.players.find((p) => p.id === playerId);
            netRef.current?.send({ type: 'player:update', ready: !me?.ready });
          }}
          onStartRace={() => {
            netRef.current?.send({ type: 'race:start' });
          }}
          onClose={() => setScreen('title')}
        />
      )}

      {(screen === 'playing' || screen === 'paused') && (
        <Hud
          telemetry={telemetry}
          minimapCars={minimapCars}
          trackId={selectedTrack}
          cameraMode={cameraMode}
          muted={muted}
          assistsEnabled={assistsEnabled}
          countdown={countdown}
          banner={banner}
          roomCode={isMultiplayerRace ? room?.code ?? null : null}
          onToggleMute={() => {
            setMuted((prev) => {
              const next = !prev;
              engineRef.current?.setMuted(next);
              return next;
            });
          }}
          onCycleCamera={() => {
            const next = engineRef.current?.cycleCamera();
            if (next) setCameraMode(next);
          }}
          onOpenPause={() => {
            engineRef.current?.setPaused(true);
            setScreen('paused');
          }}
        />
      )}

      {screen === 'paused' && (
        <PauseModal
          assistsEnabled={assistsEnabled}
          manualGearbox={manualGearbox}
          isMultiplayer={isMultiplayerRace}
          onToggleAssists={() => {
            setAssistsEnabled((prev) => {
              const next = !prev;
              engineRef.current?.setAssists(next);
              return next;
            });
          }}
          onToggleGearbox={() => {
            setManualGearbox((prev) => {
              const next = !prev;
              engineRef.current?.setManualGearbox(next);
              return next;
            });
          }}
          onResume={() => {
            engineRef.current?.setPaused(false);
            setScreen('playing');
          }}
          onRestart={() => startSoloRace()}
          onResetCar={() => {
            engineRef.current?.resetLocalCar();
            engineRef.current?.setPaused(false);
            setScreen('playing');
          }}
          onExitTitle={handleExitToTitle}
        />
      )}

      {screen === 'gameover' && (
        <ResultsModal
          standings={standings}
          isMultiplayer={isMultiplayerRace}
          onPlayAgain={() => startSoloRace()}
          onReturnLobby={handleReturnToLobby}
          onExitTitle={handleExitToTitle}
        />
      )}
    </main>
  );
}
