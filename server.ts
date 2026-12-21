import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

// Pure JS/TS interfaces compatible with both tsx and Node strip-types
const AI_NAMES = [
  'M. Bellini',
  'K. Lindqvist',
  'T. Sato',
  'L. Moreau',
  'D. Richter',
  'E. Silva',
  'S. Kowalski',
];
const ALL_LIVERIES = ['scuderia', 'gulf', 'papaya', 'british', 'silver', 'cobalt'];

function randomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function randomId(): string {
  return 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Driver';
  const cleaned = raw.trim().replace(/[^\w\s.\-]/g, '').slice(0, 18);
  return cleaned || 'Driver';
}

function clampNum(v: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return n < min ? min : n > max ? max : n;
}

interface ServerPlayer {
  id: string;
  name: string;
  liveryId: string;
  isAI: boolean;
  ready: boolean;
  gridIndex: number;
  aiSkill?: number;
  ws: WebSocket | null;
  lastState: Record<string, unknown> | null;
}

interface ServerRoom {
  code: string;
  trackId: 'riviera' | 'alpine';
  totalLaps: number;
  status: 'lobby' | 'countdown' | 'racing' | 'finished';
  hostId: string;
  fillAI: boolean;
  countdownEndAt: number | null;
  raceStartAt: number | null;
  players: Map<string, ServerPlayer>;
  aiSlots: ServerPlayer[];
  snapshotTimer: ReturnType<typeof setInterval> | null;
  countdownTimer: ReturnType<typeof setTimeout> | null;
}

const rooms = new Map<string, ServerRoom>();
const socketToPlayer = new Map<WebSocket, { playerId: string; roomCode: string | null }>();

function send(ws: WebSocket | null, payload: unknown): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore closed socket errors
  }
}

function serializeRoom(room: ServerRoom) {
  const humanPlayers = Array.from(room.players.values());
  const all = [...humanPlayers, ...(room.status === 'lobby' ? [] : room.aiSlots)];
  const players = all.map((p, idx) => ({
    id: p.id,
    name: p.name,
    liveryId: p.liveryId,
    isAI: p.isAI,
    isLocal: false,
    aiSkill: p.aiSkill,
    gridIndex: typeof p.gridIndex === 'number' ? p.gridIndex : idx,
    connected: p.isAI ? true : p.ws !== null && p.ws.readyState === WebSocket.OPEN,
    ready: p.isAI ? true : p.ready,
    isHost: p.id === room.hostId,
  }));
  return {
    code: room.code,
    trackId: room.trackId,
    totalLaps: room.totalLaps,
    status: room.status,
    hostId: room.hostId,
    fillAI: room.fillAI,
    countdownEndAt: room.countdownEndAt,
    raceStartAt: room.raceStartAt,
    players,
  };
}

function broadcastRoom(room: ServerRoom, message: unknown): void {
  for (const p of room.players.values()) {
    send(p.ws, message);
  }
}

function stopRoomLoops(room: ServerRoom): void {
  if (room.snapshotTimer) {
    clearInterval(room.snapshotTimer);
    room.snapshotTimer = null;
  }
  if (room.countdownTimer) {
    clearTimeout(room.countdownTimer);
    room.countdownTimer = null;
  }
}

function reassignGridIndices(room: ServerRoom): void {
  let idx = 0;
  for (const p of room.players.values()) {
    p.gridIndex = idx++;
  }
  for (const ai of room.aiSlots) {
    ai.gridIndex = idx++;
  }
}

function leaveCurrentRoom(ws: WebSocket): void {
  const meta = socketToPlayer.get(ws);
  if (!meta || !meta.roomCode) return;
  const room = rooms.get(meta.roomCode);
  meta.roomCode = null;
  if (!room) return;

  room.players.delete(meta.playerId);
  if (room.players.size === 0) {
    stopRoomLoops(room);
    rooms.delete(room.code);
    return;
  }

  if (room.hostId === meta.playerId) {
    const nextHost = room.players.values().next().value as ServerPlayer | undefined;
    if (nextHost) {
      room.hostId = nextHost.id;
    }
  }
  reassignGridIndices(room);
  broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
}

function startRaceBroadcast(room: ServerRoom): void {
  stopRoomLoops(room);

  // Build AI filler slots up to 6 total cars if enabled
  room.aiSlots = [];
  if (room.fillAI) {
    const usedLiveries = new Set(Array.from(room.players.values()).map((p) => p.liveryId));
    const desiredTotal = Math.max(room.players.size, 6);
    const needed = Math.max(0, desiredTotal - room.players.size);
    for (let i = 0; i < needed; i++) {
      const avail = ALL_LIVERIES.filter((l) => !usedLiveries.has(l));
      const livery = avail.length > 0 ? avail[0] : ALL_LIVERIES[i % ALL_LIVERIES.length];
      usedLiveries.add(livery);
      room.aiSlots.push({
        id: `ai_${room.code}_${i}`,
        name: AI_NAMES[i % AI_NAMES.length],
        liveryId: livery,
        isAI: true,
        ready: true,
        gridIndex: room.players.size + i,
        aiSkill: 0.78 + (i % 4) * 0.055,
        ws: null,
        lastState: null,
      });
    }
  }

  for (const p of room.players.values()) {
    p.lastState = null;
  }
  reassignGridIndices(room);

  const now = Date.now();
  const countdownMs = 3600;
  room.status = 'countdown';
  room.countdownEndAt = now + countdownMs;
  room.raceStartAt = now + countdownMs;

  broadcastRoom(room, {
    type: 'race:countdown',
    room: serializeRoom(room),
    countdownEndAt: room.countdownEndAt,
    raceStartAt: room.raceStartAt,
    serverTime: now,
  });

  room.countdownTimer = setTimeout(() => {
    room.status = 'racing';
    broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
  }, countdownMs);

  // 20 Hz state snapshot broadcast
  room.snapshotTimer = setInterval(() => {
    if (room.players.size === 0) {
      stopRoomLoops(room);
      return;
    }
    const states: Record<string, unknown>[] = [];
    for (const p of room.players.values()) {
      if (p.lastState) states.push(p.lastState);
    }
    if (states.length > 0) {
      broadcastRoom(room, {
        type: 'race:snapshot',
        states,
        serverTime: Date.now(),
      });
    }
  }, 50);
}

function createRoom(
  ws: WebSocket,
  playerId: string,
  payload: Record<string, unknown>
): ServerRoom {
  leaveCurrentRoom(ws);
  let code = randomCode();
  while (rooms.has(code)) code = randomCode();

  const trackId = payload.trackId === 'alpine' ? 'alpine' : 'riviera';
  const totalLaps = clampNum(payload.totalLaps, 1, 10, 3);
  const fillAI = payload.fillAI !== false;
  const liveryId =
    typeof payload.liveryId === 'string' && ALL_LIVERIES.includes(payload.liveryId)
      ? payload.liveryId
      : ALL_LIVERIES[0];

  const host: ServerPlayer = {
    id: playerId,
    name: sanitizeName(payload.name),
    liveryId,
    isAI: false,
    ready: true,
    gridIndex: 0,
    ws,
    lastState: null,
  };

  const room: ServerRoom = {
    code,
    trackId,
    totalLaps,
    status: 'lobby',
    hostId: playerId,
    fillAI,
    countdownEndAt: null,
    raceStartAt: null,
    players: new Map([[playerId, host]]),
    aiSlots: [],
    snapshotTimer: null,
    countdownTimer: null,
  };
  rooms.set(code, room);

  const meta = socketToPlayer.get(ws);
  if (meta) meta.roomCode = code;

  send(ws, { type: 'room:state', room: serializeRoom(room) });
  return room;
}

function joinRoom(
  ws: WebSocket,
  playerId: string,
  codeRaw: unknown,
  payload: Record<string, unknown>
): void {
  const code = typeof codeRaw === 'string' ? codeRaw.trim().toUpperCase() : '';
  const room = rooms.get(code);
  if (!room) {
    send(ws, { type: 'error', message: `Room "${code || '???'}" was not found.` });
    return;
  }
  if (room.players.size >= 8) {
    send(ws, { type: 'error', message: 'This room is full (8 players max).' });
    return;
  }
  if (room.status === 'racing' || room.status === 'countdown') {
    send(ws, { type: 'error', message: 'Race already in progress in this room.' });
    return;
  }

  leaveCurrentRoom(ws);

  const liveryId =
    typeof payload.liveryId === 'string' && ALL_LIVERIES.includes(payload.liveryId)
      ? payload.liveryId
      : ALL_LIVERIES[room.players.size % ALL_LIVERIES.length];

  const player: ServerPlayer = {
    id: playerId,
    name: sanitizeName(payload.name),
    liveryId,
    isAI: false,
    ready: true,
    gridIndex: room.players.size,
    ws,
    lastState: null,
  };

  room.players.set(playerId, player);
  const meta = socketToPlayer.get(ws);
  if (meta) meta.roomCode = code;

  reassignGridIndices(room);
  broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/rooms', (_req, res) => {
    const publicRooms = Array.from(rooms.values())
      .filter((r) => r.status === 'lobby' && r.players.size < 8)
      .map((r) => ({
        code: r.code,
        trackId: r.trackId,
        playerCount: r.players.size,
        maxPlayers: 8,
        totalLaps: r.totalLaps,
      }));
    res.json({ rooms: publicRooms });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws: WebSocket) => {
    const playerId = randomId();
    socketToPlayer.set(ws, { playerId, roomCode: null });
    send(ws, { type: 'welcome', playerId, serverTime: Date.now() });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      const meta = socketToPlayer.get(ws);
      if (!meta) return;

      switch (msg.type) {
        case 'ping': {
          send(ws, { type: 'pong', t: msg.t, serverTime: Date.now() });
          break;
        }
        case 'room:create': {
          createRoom(ws, meta.playerId, msg);
          break;
        }
        case 'room:join': {
          joinRoom(ws, meta.playerId, msg.code, msg);
          break;
        }
        case 'room:quick': {
          const openRoom = Array.from(rooms.values()).find(
            (r) => r.status === 'lobby' && r.players.size < 8
          );
          if (openRoom) {
            joinRoom(ws, meta.playerId, openRoom.code, msg);
          } else {
            createRoom(ws, meta.playerId, {
              ...msg,
              totalLaps: 3,
              fillAI: true,
            });
          }
          break;
        }
        case 'room:leave': {
          leaveCurrentRoom(ws);
          send(ws, { type: 'room:left' });
          break;
        }
        case 'room:update': {
          if (!meta.roomCode) break;
          const room = rooms.get(meta.roomCode);
          if (!room || room.hostId !== meta.playerId || room.status !== 'lobby') break;
          if (msg.trackId === 'riviera' || msg.trackId === 'alpine') {
            room.trackId = msg.trackId;
          }
          if (typeof msg.totalLaps === 'number') {
            room.totalLaps = clampNum(msg.totalLaps, 1, 10, room.totalLaps);
          }
          if (typeof msg.fillAI === 'boolean') {
            room.fillAI = msg.fillAI;
          }
          broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
          break;
        }
        case 'player:update': {
          if (!meta.roomCode) break;
          const room = rooms.get(meta.roomCode);
          if (!room) break;
          const player = room.players.get(meta.playerId);
          if (!player) break;
          if (typeof msg.name === 'string') player.name = sanitizeName(msg.name);
          if (typeof msg.liveryId === 'string' && ALL_LIVERIES.includes(msg.liveryId)) {
            player.liveryId = msg.liveryId;
          }
          if (typeof msg.ready === 'boolean') player.ready = msg.ready;
          broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
          break;
        }
        case 'race:start': {
          if (!meta.roomCode) break;
          const room = rooms.get(meta.roomCode);
          if (!room || room.hostId !== meta.playerId) break;
          startRaceBroadcast(room);
          break;
        }
        case 'race:reset': {
          if (!meta.roomCode) break;
          const room = rooms.get(meta.roomCode);
          if (!room || room.hostId !== meta.playerId) break;
          stopRoomLoops(room);
          room.status = 'lobby';
          room.countdownEndAt = null;
          room.raceStartAt = null;
          room.aiSlots = [];
          for (const p of room.players.values()) {
            p.lastState = null;
          }
          broadcastRoom(room, { type: 'room:state', room: serializeRoom(room) });
          break;
        }
        case 'car:state': {
          if (!meta.roomCode) break;
          const room = rooms.get(meta.roomCode);
          if (!room || (room.status !== 'racing' && room.status !== 'countdown')) break;
          const player = room.players.get(meta.playerId);
          if (!player) break;
          const st = msg.state as Record<string, unknown> | undefined;
          if (!st || typeof st !== 'object') break;

          // Server validation & bounds clamping to prevent corrupted packets
          player.lastState = {
            id: meta.playerId,
            x: clampNum(st.x, -1200, 1200, 0),
            y: clampNum(st.y, -50, 200, 0),
            z: clampNum(st.z, -1200, 1200, 0),
            vx: clampNum(st.vx, -120, 120, 0),
            vz: clampNum(st.vz, -120, 120, 0),
            yaw: clampNum(st.yaw, -1000, 1000, 0),
            yawRate: clampNum(st.yawRate, -6, 6, 0),
            steerAngle: clampNum(st.steerAngle, -0.8, 0.8, 0),
            speed: clampNum(st.speed, -40, 110, 0),
            rpm: clampNum(st.rpm, 0, 9500, 1100),
            gear: Math.round(clampNum(st.gear, -1, 6, 1)),
            brakeApplied: clampNum(st.brakeApplied, 0, 1, 0),
            throttleApplied: clampNum(st.throttleApplied, 0, 1, 0),
            slipRear: clampNum(st.slipRear, 0, 1, 0),
            suspPitch: clampNum(st.suspPitch, -0.2, 0.2, 0),
            suspRoll: clampNum(st.suspRoll, -0.2, 0.2, 0),
            lap: Math.round(clampNum(st.lap, 1, 20, 1)),
            trackS: clampNum(st.trackS, 0, 1, 0),
            totalProgress: clampNum(st.totalProgress, -2, 25, 0),
            bestLapTime:
              typeof st.bestLapTime === 'number' && Number.isFinite(st.bestLapTime) && st.bestLapTime > 5
                ? st.bestLapTime
                : null,
            finished: st.finished === true,
            finishTime:
              typeof st.finishTime === 'number' && Number.isFinite(st.finishTime) && st.finishTime > 5
                ? st.finishTime
                : null,
            t: Date.now(),
          };

          // Check if all human players finished
          const allDone = Array.from(room.players.values()).every(
            (p) => p.lastState && p.lastState.finished === true
          );
          if (allDone && room.status === 'racing') {
            room.status = 'finished';
            broadcastRoom(room, { type: 'race:finished', room: serializeRoom(room) });
          }
          break;
        }
        default:
          break;
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(ws);
      socketToPlayer.delete(ws);
    });
  });

  // Serve Vite dev middlewares or production static bundle
  const distPath = path.resolve(__dirname, 'dist');
  if (!isProd && fs.existsSync(path.resolve(__dirname, 'vite.config.ts'))) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (fs.existsSync(distPath)) {
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Apex GP server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
