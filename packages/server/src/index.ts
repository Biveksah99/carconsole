import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import {
  ControlInput,
  CreateRoomPayload,
  CreateRoomResponse,
  JoinRoomPayload,
  JoinRoomResponse,
  NetworkInfo,
  SimpleResponse,
  StartRaceResponse,
  UpdatePlayerPayload,
  UpdateSettingsPayload,
} from '@apex-grid/shared';
import { RoomManager } from './roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT ?? 3001);
const HOST = process.env.HOST ?? '0.0.0.0';
const PUBLIC_URL = process.env.PUBLIC_URL ? process.env.PUBLIC_URL.replace(/\/+$/, '') : null;
const WEB_PORT = Number(process.env.WEB_PORT ?? 5173);

function getLanIpv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const addresses: string[] = [];
  for (const name of Object.keys(interfaces)) {
    for (const net of interfaces[name] ?? []) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push(net.address);
      }
    }
  }
  return addresses;
}

const app = express();
app.use(cors());
app.use(express.json());

const httpServer = http.createServer(app);
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST'],
  },
  pingInterval: 5000,
  pingTimeout: 12000,
});

const rooms = new RoomManager();

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.getRoomCount(), uptime: Math.round(process.uptime()) });
});

app.get('/api/network-info', (req, res) => {
  const hasBuiltWeb = fs.existsSync(path.resolve(__dirname, '../../web/dist/index.html'));
  const lanIps = getLanIpv4Addresses();
  const portToAdvertise = hasBuiltWeb ? PORT : WEB_PORT;
  const protocol = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
  const lanUrls = lanIps.map((ip) => `${protocol}://${ip}:${portToAdvertise}`);

  const recommendedBaseUrl = PUBLIC_URL ?? lanUrls[0] ?? `${protocol}://localhost:${portToAdvertise}`;
  const info: NetworkInfo = {
    lanUrls,
    publicUrl: PUBLIC_URL,
    recommendedBaseUrl,
    port: PORT,
    secureContextHint: !recommendedBaseUrl.startsWith('https://'),
  };
  res.json(info);
});

app.get('/api/rooms/:code', (req, res) => {
  const room = rooms.getRoom(req.params.code);
  if (!room) {
    res.status(404).json({ ok: false, error: 'Room not found' });
    return;
  }
  res.json({ ok: true, room: room.state });
});

// Serve production web build if present
const webDistPath = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDistPath)) {
  app.use(express.static(webDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
      next();
      return;
    }
    res.sendFile(path.join(webDistPath, 'index.html'));
  });
}

io.on('connection', (socket) => {
  socket.on('room:create', (payload: CreateRoomPayload, cb?: (res: CreateRoomResponse) => void) => {
    const result = rooms.createRoom(socket.id, payload ?? {});
    const code = result.room.state.code;
    socket.join(code);
    io.to(code).emit('room:state', result.room.state);
    cb?.({
      ok: true,
      roomCode: code,
      playerId: result.playerId ?? undefined,
      reconnectToken: result.reconnectToken,
      room: result.room.state,
    });
  });

  socket.on('room:join', (payload: JoinRoomPayload, cb?: (res: JoinRoomResponse) => void) => {
    const result = rooms.joinRoom(socket.id, payload);
    if (!result.ok || !result.room) {
      cb?.({ ok: false, error: result.error ?? 'Unable to join room.' });
      return;
    }
    const code = result.room.state.code;
    socket.join(code);
    io.to(code).emit('room:state', result.room.state);
    cb?.({
      ok: true,
      roomCode: code,
      playerId: result.playerId,
      reconnectToken: result.reconnectToken,
      room: result.room.state,
    });
  });

  socket.on('room:attach-display', (rawCode: string, cb?: (res: JoinRoomResponse) => void) => {
    const room = rooms.attachDisplay(socket.id, rawCode);
    if (!room) {
      cb?.({ ok: false, error: 'Room not found or expired.' });
      return;
    }
    socket.join(room.state.code);
    cb?.({ ok: true, roomCode: room.state.code, room: room.state });
  });

  socket.on('player:update', (payload: UpdatePlayerPayload, cb?: (res: SimpleResponse) => void) => {
    const room = rooms.updatePlayer(socket.id, payload ?? {});
    if (room) {
      io.to(room.state.code).emit('room:state', room.state);
      cb?.({ ok: true });
    } else {
      cb?.({ ok: false, error: 'Player session not found.' });
    }
  });

  socket.on('room:update-settings', (payload: { roomCode: string; settings: UpdateSettingsPayload }, cb?: (res: SimpleResponse) => void) => {
    const room = rooms.updateSettings(payload.roomCode, payload.settings ?? {});
    if (room) {
      io.to(room.state.code).emit('room:state', room.state);
      cb?.({ ok: true });
    } else {
      cb?.({ ok: false, error: 'Room not found.' });
    }
  });

  socket.on('race:start', (roomCode: string, cb?: (res: StartRaceResponse) => void) => {
    const result = rooms.startRace(roomCode);
    if (!result.ok || !result.room) {
      cb?.({ ok: false, error: result.error ?? 'Could not start race.' });
      return;
    }
    io.to(result.room.state.code).emit('room:state', result.room.state);
    cb?.({ ok: true });
  });

  socket.on('race:return-lobby', (roomCode: string, cb?: (res: SimpleResponse) => void) => {
    const room = rooms.returnToLobby(roomCode);
    if (room) {
      io.to(room.state.code).emit('room:state', room.state);
      cb?.({ ok: true });
    } else {
      cb?.({ ok: false, error: 'Room not found.' });
    }
  });

  socket.on('player:input', (input: Partial<ControlInput>) => {
    rooms.handleInput(socket.id, input);
  });

  socket.on('player:leave', () => {
    const room = rooms.removePlayer(socket.id);
    if (room) {
      io.to(room.state.code).emit('room:state', room.state);
    }
  });

  socket.on('ping:check', (clientTs: number, cb?: (serverTs: number) => void) => {
    if (typeof clientTs === 'number') {
      cb?.(Date.now());
    }
  });

  socket.on('ping:report', (pingMs: number) => {
    rooms.updatePing(socket.id, pingMs);
  });

  socket.on('disconnect', () => {
    const result = rooms.handleDisconnect(socket.id);
    if (result && !result.removedDisplay) {
      io.to(result.room.state.code).emit('room:state', result.room.state);
    }
  });
});

// Fixed simulation loop (60 Hz tick driver, snapshots broadcast at ~25 Hz)
const SIM_INTERVAL_MS = 16;
setInterval(() => {
  const updates = rooms.tick(Date.now());
  for (const { room, snapshot, phaseChanged } of updates) {
    io.to(room.state.code).emit('race:snapshot', snapshot);
    if (phaseChanged) {
      io.to(room.state.code).emit('room:state', room.state);
    }
  }
}, SIM_INTERVAL_MS);

httpServer.listen(PORT, HOST, () => {
  const lanIps = getLanIpv4Addresses();
  console.log(`\n🏎️  APEX GRID Multiplayer Server running on http://${HOST}:${PORT}`);
  if (lanIps.length > 0) {
    console.log(`📱 LAN access: ${lanIps.map((ip) => `http://${ip}:${PORT}`).join(', ')}`);
  }
  if (PUBLIC_URL) {
    console.log(`🌐 Public URL: ${PUBLIC_URL}`);
  }
  console.log('');
});
