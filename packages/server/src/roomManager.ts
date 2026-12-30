import crypto from 'node:crypto';
import {
  assignPositions,
  buildRaceResults,
  CAR_COLORS,
  CAR_LIST,
  CarId,
  ControlInput,
  createInitialVehicleRuntime,
  CreateRoomPayload,
  generateRoomCode,
  getDefaultAssistsForPreset,
  getTrack,
  JoinRoomPayload,
  normalizeRoomCode,
  PHYSICS_DT,
  PickupRuntimeState,
  PlayerInfo,
  RaceSettings,
  RaceSnapshot,
  resolveCarCollisions,
  RoomEvent,
  RoomState,
  sanitizeControlInput,
  sanitizePlayerName,
  simulateVehicle,
  UpdatePlayerPayload,
  UpdateSettingsPayload,
  VehicleSimRuntime,
} from '@apex-grid/shared';

export interface PlayerSession {
  info: PlayerInfo;
  socketId: string | null;
  reconnectToken: string;
  lastInput: ControlInput;
  lastInputAt: number;
  startPosition: number;
  lastInputRateWindow: number;
  inputCountInWindow: number;
}

export interface ManagedRoom {
  state: RoomState;
  sessions: Map<string, PlayerSession>;
  displaySocketIds: Set<string>;
  runtimes: Map<string, VehicleSimRuntime>;
  snapshotSeq: number;
  lastTickAt: number;
  accumulatorS: number;
  lastSnapshotBroadcastAt: number;
  finishGraceEndsAt: number | null;
  usedNumbers: Set<number>;
  pickupRespawns: Map<string, number>; // pickupId -> respawn remaining ms
}

const MAX_PLAYERS_DEFAULT = 7;
const COUNTDOWN_DURATION_MS = 3800; // 3-2-1-GO!
const INPUT_STALE_MS = 1200;
const ROOM_IDLE_EXPIRY_MS = 45 * 60 * 1000; // 45 min
const FINISH_GRACE_MS = 15000; // 15s after leader finishes
const MAX_INPUTS_PER_SEC = 90;

export class RoomManager {
  private rooms = new Map<string, ManagedRoom>();
  private socketToRoom = new Map<string, { roomCode: string; playerId: string | null; isDisplay: boolean }>();

  getRoom(code: string): ManagedRoom | undefined {
    return this.rooms.get(normalizeRoomCode(code));
  }

  getAllRooms(): ManagedRoom[] {
    return Array.from(this.rooms.values());
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  createRoom(socketId: string, payload: CreateRoomPayload = {}): { room: ManagedRoom; playerId: string | null; reconnectToken?: string } {
    const code = generateRoomCode(new Set(this.rooms.keys()), 4);
    const now = Date.now();
    const mode = payload.mode ?? 'quick_race';
    const preset = 'casual';

    const settings: RaceSettings = {
      mode,
      trackId: payload.trackId ?? 'solara-gp',
      laps: Math.max(1, Math.min(10, Math.round(payload.laps ?? 3))),
      handlingPreset: preset,
      assists: getDefaultAssistsForPreset(preset),
      maxPlayers: MAX_PLAYERS_DEFAULT,
    };

    const room: ManagedRoom = {
      state: {
        code,
        phase: 'lobby',
        hostId: null,
        settings,
        players: [],
        countdownEndsAt: null,
        raceStartTimeMs: null,
        raceElapsedMs: 0,
        results: [],
        events: [],
        createdAt: now,
        updatedAt: now,
      },
      sessions: new Map(),
      displaySocketIds: new Set(),
      runtimes: new Map(),
      snapshotSeq: 0,
      lastTickAt: now,
      accumulatorS: 0,
      lastSnapshotBroadcastAt: 0,
      finishGraceEndsAt: null,
      usedNumbers: new Set(),
      pickupRespawns: new Map(),
    };

    this.rooms.set(code, room);

    if (payload.asDisplay !== false) {
      room.displaySocketIds.add(socketId);
      this.socketToRoom.set(socketId, { roomCode: code, playerId: null, isDisplay: true });
      this.pushEvent(room, 'system', `Room ${code} created. Scan the QR code with your phone to join.`);
      return { room, playerId: null };
    }

    // Host joining immediately as a player (e.g., solo Time Trial)
    const joinRes = this.joinRoom(socketId, {
      roomCode: code,
      name: payload.playerName ?? 'Host',
    });
    return {
      room,
      playerId: joinRes.playerId ?? null,
      reconnectToken: joinRes.reconnectToken,
    };
  }

  attachDisplay(socketId: string, rawCode: string): ManagedRoom | null {
    const room = this.getRoom(rawCode);
    if (!room) return null;
    room.displaySocketIds.add(socketId);
    this.socketToRoom.set(socketId, { roomCode: room.state.code, playerId: null, isDisplay: true });
    room.state.updatedAt = Date.now();
    return room;
  }

  joinRoom(
    socketId: string,
    payload: JoinRoomPayload
  ): { ok: boolean; room?: ManagedRoom; playerId?: string; reconnectToken?: string; error?: string } {
    const code = normalizeRoomCode(payload.roomCode || '');
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room code not found. Check the code on the main screen.' };
    }

    // Display-only viewer joining
    if (payload.asDisplay) {
      this.attachDisplay(socketId, code);
      return { ok: true, room };
    }

    // Reconnection via token
    if (payload.reconnectToken) {
      for (const session of room.sessions.values()) {
        if (session.reconnectToken === payload.reconnectToken) {
          session.socketId = socketId;
          session.info.isConnected = true;
          this.socketToRoom.set(socketId, { roomCode: code, playerId: session.info.id, isDisplay: false });
          this.syncPlayersArray(room);
          this.pushEvent(room, 'reconnect', `${session.info.name} reconnected.`);
          room.state.updatedAt = Date.now();
          return {
            ok: true,
            room,
            playerId: session.info.id,
            reconnectToken: session.reconnectToken,
          };
        }
      }
    }

    if (room.sessions.size >= room.state.settings.maxPlayers) {
      return { ok: false, error: `Room is full (maximum ${room.state.settings.maxPlayers} players).` };
    }

    const now = Date.now();
    const playerId = crypto.randomUUID().slice(0, 12);
    const reconnectToken = crypto.randomBytes(16).toString('hex');
    const name = sanitizePlayerName(payload.name || `Driver ${room.sessions.size + 1}`);
    const carId = this.pickCarId(payload.carId);
    const colorId = this.pickAvailableColor(room, payload.colorId);
    const number = this.allocateCarNumber(room);

    const isHost = room.state.hostId === null;
    if (isHost) {
      room.state.hostId = playerId;
    }

    const info: PlayerInfo = {
      id: playerId,
      name,
      number,
      carId,
      colorId,
      isHost,
      isReady: room.state.phase !== 'lobby', // Late joiners auto-ready
      isConnected: true,
      isDisplay: false,
      pingMs: 0,
      joinedAt: now,
    };

    const session: PlayerSession = {
      info,
      socketId,
      reconnectToken,
      lastInput: sanitizeControlInput(null),
      lastInputAt: now,
      startPosition: room.sessions.size + 1,
      lastInputRateWindow: now,
      inputCountInWindow: 0,
    };

    room.sessions.set(playerId, session);
    this.socketToRoom.set(socketId, { roomCode: code, playerId, isDisplay: false });

    // If joining mid-race, spawn car at back of grid / safe slot
    if (room.state.phase === 'countdown' || room.state.phase === 'racing') {
      const track = getTrack(room.state.settings.trackId);
      const slot = (room.runtimes.size) % track.gridPositions.length;
      const runtime = createInitialVehicleRuntime(playerId, carId, slot, track);
      room.runtimes.set(playerId, runtime);
    }

    this.syncPlayersArray(room);
    this.pushEvent(room, 'join', `${name} joined the grid (#${number}).`);
    room.state.updatedAt = now;

    return { ok: true, room, playerId, reconnectToken };
  }

  updatePlayer(socketId: string, payload: UpdatePlayerPayload): ManagedRoom | null {
    const binding = this.socketToRoom.get(socketId);
    if (!binding || !binding.playerId) return null;
    const room = this.rooms.get(binding.roomCode);
    if (!room) return null;
    const session = room.sessions.get(binding.playerId);
    if (!session) return null;

    if (payload.name !== undefined) {
      session.info.name = sanitizePlayerName(payload.name);
    }
    if (payload.carId && CAR_LIST.some((c) => c.id === payload.carId)) {
      session.info.carId = payload.carId;
      const rt = room.runtimes.get(session.info.id);
      if (rt && room.state.phase === 'lobby') {
        rt.carId = payload.carId;
      }
    }
    if (payload.colorId && CAR_COLORS.some((c) => c.id === payload.colorId)) {
      // Allow picking color if unused by another player (or already owned)
      const taken = Array.from(room.sessions.values()).some(
        (s) => s.info.id !== session.info.id && s.info.colorId === payload.colorId
      );
      if (!taken) {
        session.info.colorId = payload.colorId;
      }
    }
    if (payload.isReady !== undefined) {
      const prev = session.info.isReady;
      session.info.isReady = Boolean(payload.isReady);
      if (prev !== session.info.isReady) {
        this.pushEvent(room, 'ready', `${session.info.name} is ${session.info.isReady ? 'ready' : 'not ready'}.`);
      }
    }

    this.syncPlayersArray(room);
    room.state.updatedAt = Date.now();
    return room;
  }

  updateSettings(roomCode: string, payload: UpdateSettingsPayload): ManagedRoom | null {
    const room = this.getRoom(roomCode);
    if (!room) return null;
    if (room.state.phase !== 'lobby') return room;

    if (payload.mode === 'quick_race' || payload.mode === 'time_trial') {
      room.state.settings.mode = payload.mode;
    }
    if (payload.trackId === 'solara-gp') {
      room.state.settings.trackId = payload.trackId;
    }
    if (typeof payload.laps === 'number' && Number.isFinite(payload.laps)) {
      room.state.settings.laps = Math.max(1, Math.min(10, Math.round(payload.laps)));
    }
    if (payload.handlingPreset) {
      room.state.settings.handlingPreset = payload.handlingPreset;
      room.state.settings.assists = getDefaultAssistsForPreset(payload.handlingPreset);
    }
    if (payload.assists) {
      room.state.settings.assists = {
        ...room.state.settings.assists,
        ...payload.assists,
      };
    }

    room.state.updatedAt = Date.now();
    return room;
  }

  startRace(roomCode: string): { ok: boolean; room?: ManagedRoom; error?: string } {
    const room = this.getRoom(roomCode);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.sessions.size < 1) {
      return { ok: false, error: 'At least 1 driver is required to start.' };
    }

    const track = getTrack(room.state.settings.trackId);
    const now = Date.now();
    room.runtimes.clear();

    room.pickupRespawns.clear();
    const orderedSessions = Array.from(room.sessions.values()).sort((a, b) => a.info.joinedAt - b.info.joinedAt);
    orderedSessions.forEach((session, idx) => {
      session.startPosition = idx + 1;
      session.lastInput = sanitizeControlInput(null);
      session.lastInputAt = now;
      const runtime = createInitialVehicleRuntime(session.info.id, session.info.carId, idx, track);
      room.runtimes.set(session.info.id, runtime);
    });

    room.state.phase = 'countdown';
    room.state.countdownEndsAt = now + COUNTDOWN_DURATION_MS;
    room.state.raceStartTimeMs = room.state.countdownEndsAt;
    room.state.raceElapsedMs = 0;
    room.state.results = [];
    room.finishGraceEndsAt = null;
    room.lastTickAt = now;
    room.accumulatorS = 0;
    room.state.updatedAt = now;

    this.pushEvent(room, 'system', 'Lights out countdown initiated!');
    return { ok: true, room };
  }

  returnToLobby(roomCode: string): ManagedRoom | null {
    const room = this.getRoom(roomCode);
    if (!room) return null;
    room.state.phase = 'lobby';
    room.state.countdownEndsAt = null;
    room.state.raceStartTimeMs = null;
    room.state.raceElapsedMs = 0;
    room.state.results = [];
    room.finishGraceEndsAt = null;
    room.runtimes.clear();
    for (const s of room.sessions.values()) {
      s.info.isReady = false;
      s.lastInput = sanitizeControlInput(null);
    }
    this.syncPlayersArray(room);
    this.pushEvent(room, 'system', 'Returned to lobby.');
    room.state.updatedAt = Date.now();
    return room;
  }

  handleInput(socketId: string, rawInput: Partial<ControlInput>): void {
    const binding = this.socketToRoom.get(socketId);
    if (!binding || !binding.playerId) return;
    const room = this.rooms.get(binding.roomCode);
    if (!room) return;
    const session = room.sessions.get(binding.playerId);
    if (!session) return;

    const now = Date.now();
    // Rate limit per player
    if (now - session.lastInputRateWindow > 1000) {
      session.lastInputRateWindow = now;
      session.inputCountInWindow = 0;
    }
    session.inputCountInWindow += 1;
    if (session.inputCountInWindow > MAX_INPUTS_PER_SEC) return;

    const sanitized = sanitizeControlInput(rawInput);
    // Drop stale out-of-order inputs (allow seq=0 resets)
    if (sanitized.seq !== 0 && sanitized.seq < session.lastInput.seq) return;

    session.lastInput = sanitized;
    session.lastInputAt = now;
  }

  updatePing(socketId: string, pingMs: number): void {
    const binding = this.socketToRoom.get(socketId);
    if (!binding || !binding.playerId) return;
    const room = this.rooms.get(binding.roomCode);
    if (!room) return;
    const session = room.sessions.get(binding.playerId);
    if (!session) return;
    session.info.pingMs = Math.max(0, Math.min(999, Math.round(pingMs)));
  }

  handleDisconnect(socketId: string): { room: ManagedRoom; removedDisplay: boolean } | null {
    const binding = this.socketToRoom.get(socketId);
    if (!binding) return null;
    this.socketToRoom.delete(socketId);

    const room = this.rooms.get(binding.roomCode);
    if (!room) return null;

    if (binding.isDisplay) {
      room.displaySocketIds.delete(socketId);
      room.state.updatedAt = Date.now();
      return { room, removedDisplay: true };
    }

    if (binding.playerId) {
      const session = room.sessions.get(binding.playerId);
      if (session && session.socketId === socketId) {
        session.socketId = null;
        session.info.isConnected = false;
        session.lastInput = sanitizeControlInput(null);
        // Transfer host if needed
        if (room.state.hostId === session.info.id) {
          const nextHost = Array.from(room.sessions.values()).find((s) => s.info.isConnected);
          if (nextHost) {
            room.state.hostId = nextHost.info.id;
            nextHost.info.isHost = true;
            session.info.isHost = false;
            this.pushEvent(room, 'host', `${nextHost.info.name} is now host.`);
          }
        }
        this.syncPlayersArray(room);
        this.pushEvent(room, 'disconnect', `${session.info.name} disconnected.`);
        room.state.updatedAt = Date.now();
      }
    }

    return { room, removedDisplay: false };
  }

  removePlayer(socketId: string): ManagedRoom | null {
    const binding = this.socketToRoom.get(socketId);
    if (!binding || !binding.playerId) return null;
    const room = this.rooms.get(binding.roomCode);
    if (!room) return null;
    const session = room.sessions.get(binding.playerId);
    if (!session) return null;

    this.socketToRoom.delete(socketId);
    room.sessions.delete(binding.playerId);
    room.runtimes.delete(binding.playerId);
    room.usedNumbers.delete(session.info.number);

    if (room.state.hostId === binding.playerId) {
      const next = Array.from(room.sessions.values())[0];
      room.state.hostId = next ? next.info.id : null;
      if (next) next.info.isHost = true;
    }

    this.syncPlayersArray(room);
    this.pushEvent(room, 'leave', `${session.info.name} left the room.`);
    room.state.updatedAt = Date.now();
    return room;
  }

  /**
   * Advances simulation for all active rooms. Returns snapshots that are ready to broadcast.
   */
  tick(now = Date.now()): Array<{ room: ManagedRoom; snapshot: RaceSnapshot; phaseChanged: boolean }> {
    const outputs: Array<{ room: ManagedRoom; snapshot: RaceSnapshot; phaseChanged: boolean }> = [];

    for (const [code, room] of this.rooms.entries()) {
      // Cleanup expired idle rooms
      const hasSockets =
        room.displaySocketIds.size > 0 ||
        Array.from(room.sessions.values()).some((s) => s.info.isConnected);
      if (!hasSockets && now - room.state.updatedAt > ROOM_IDLE_EXPIRY_MS) {
        this.rooms.delete(code);
        continue;
      }

      if (room.state.phase !== 'countdown' && room.state.phase !== 'racing') {
        room.lastTickAt = now;
        continue;
      }

      const rawDt = Math.min(0.1, Math.max(0, (now - room.lastTickAt) / 1000));
      room.lastTickAt = now;
      room.accumulatorS += rawDt;

      let phaseChanged = false;
      const track = getTrack(room.state.settings.trackId);

      // Transition countdown -> racing
      if (room.state.phase === 'countdown' && room.state.countdownEndsAt !== null && now >= room.state.countdownEndsAt) {
        room.state.phase = 'racing';
        room.state.raceStartTimeMs = now;
        room.state.raceElapsedMs = 0;
        phaseChanged = true;
        this.pushEvent(room, 'system', 'GO! Race started!');
      }

      const allowMovement = room.state.phase === 'racing';

      // Fixed-timestep simulation loop
      while (room.accumulatorS >= PHYSICS_DT) {
        room.accumulatorS -= PHYSICS_DT;
        if (room.state.phase === 'racing' && room.state.raceStartTimeMs !== null) {
          room.state.raceElapsedMs = Math.max(0, now - room.state.raceStartTimeMs);
        }

        const runtimesList = Array.from(room.runtimes.values());
        for (const rt of runtimesList) {
          const session = room.sessions.get(rt.state.playerId);
          let input = session ? session.lastInput : sanitizeControlInput(null);

          // Safely cut throttle & gently brake if player disconnected or input stale
          if (!session || !session.info.isConnected || now - session.lastInputAt > INPUT_STALE_MS) {
            input = {
              seq: 0,
              timestamp: now,
              steering: 0,
              throttle: 0,
              brake: rt.state.speedMs > 2 ? 0.35 : 0,
              handbrake: false,
            };
          }

          simulateVehicle(
            rt,
            input,
            track,
            room.state.settings.assists,
            room.state.settings.laps,
            room.state.raceElapsedMs,
            PHYSICS_DT,
            allowMovement
          );
        }

        if (allowMovement) {
          resolveCarCollisions(runtimesList);

          // Tick pickup respawn timers
          const dtMs = PHYSICS_DT * 1000;
          for (const [pid, rem] of room.pickupRespawns.entries()) {
            const nextRem = rem - dtMs;
            if (nextRem <= 0) {
              room.pickupRespawns.delete(pid);
            } else {
              room.pickupRespawns.set(pid, nextRem);
            }
          }

          // Check vehicle pickup collection (4-6s skill buffs!)
          for (const pickup of track.pickups) {
            if (room.pickupRespawns.has(pickup.id)) continue;
            for (const rt of runtimesList) {
              const s = rt.state;
              const dx = s.x - pickup.x;
              const dz = s.z - pickup.z;
              const hitR = pickup.radius + 1.8;
              if (dx * dx + dz * dz <= hitR * hitR) {
                if (pickup.skill === 'cooldown') {
                  s.boostCooldownMs = 0;
                  s.activeSkill = 'cooldown';
                  s.skillRemainingMs = pickup.durationMs;
                } else {
                  s.activeSkill = pickup.skill;
                  s.skillRemainingMs = pickup.durationMs;
                }
                room.pickupRespawns.set(pickup.id, 12000);
                break;
              }
            }
          }

          assignPositions(runtimesList.map((r) => r.state));
        }
      }

      // Check race completion
      if (room.state.phase === 'racing') {
        const vehicles = Array.from(room.runtimes.values()).map((r) => r.state);
        const activeCount = vehicles.length;
        const finishedCount = vehicles.filter((v) => v.finished).length;

        if (finishedCount > 0 && room.finishGraceEndsAt === null) {
          room.finishGraceEndsAt = now + FINISH_GRACE_MS;
        }

        if (
          activeCount > 0 &&
          (finishedCount >= activeCount || (room.finishGraceEndsAt !== null && now >= room.finishGraceEndsAt))
        ) {
          room.state.phase = 'finished';
          room.state.results = this.computeResults(room);
          room.state.updatedAt = now;
          phaseChanged = true;
          this.pushEvent(room, 'system', 'Checkered flag! Race finished.');
        }
      }

      // Emit snapshot at ~25 Hz (or immediately on phase change)
      if (phaseChanged || now - room.lastSnapshotBroadcastAt >= 40) {
        room.lastSnapshotBroadcastAt = now;
        room.snapshotSeq += 1;
        const countdownRemainingMs =
          room.state.phase === 'countdown' && room.state.countdownEndsAt !== null
            ? Math.max(0, room.state.countdownEndsAt - now)
            : 0;

        outputs.push({
          room,
          phaseChanged,
          snapshot: {
            seq: room.snapshotSeq,
            serverTime: now,
            phase: room.state.phase,
            raceElapsedMs: room.state.raceElapsedMs,
            countdownRemainingMs,
            vehicles: Array.from(room.runtimes.values()).map((r) => ({ ...r.state })),
            results: room.state.results,
            pickups: track.pickups.map((p): PickupRuntimeState => {
              const rem = room.pickupRespawns.get(p.id) ?? 0;
              return { id: p.id, available: rem <= 0, respawnRemainingMs: Math.max(0, Math.round(rem)) };
            }),
          },
        });
      }
    }

    return outputs;
  }

  private computeResults(room: ManagedRoom) {
    const meta = new Map<
      string,
      { name: string; number: number; carId: CarId; colorId: string; startPosition: number }
    >();
    for (const s of room.sessions.values()) {
      meta.set(s.info.id, {
        name: s.info.name,
        number: s.info.number,
        carId: s.info.carId,
        colorId: s.info.colorId,
        startPosition: s.startPosition,
      });
    }
    return buildRaceResults(
      Array.from(room.runtimes.values()).map((r) => r.state),
      meta
    );
  }

  private pickCarId(requested?: CarId): CarId {
    if (requested && CAR_LIST.some((c) => c.id === requested)) {
      return requested;
    }
    return CAR_LIST[0].id;
  }

  private pickAvailableColor(room: ManagedRoom, requested?: string): string {
    const used = new Set(Array.from(room.sessions.values()).map((s) => s.info.colorId));
    if (requested && CAR_COLORS.some((c) => c.id === requested) && !used.has(requested)) {
      return requested;
    }
    const free = CAR_COLORS.find((c) => !used.has(c.id));
    return free?.id ?? CAR_COLORS[room.sessions.size % CAR_COLORS.length].id;
  }

  private allocateCarNumber(room: ManagedRoom): number {
    const preferred = [7, 14, 22, 44, 55, 88, 99, 3, 11, 16, 27, 33];
    for (const num of preferred) {
      if (!room.usedNumbers.has(num)) {
        room.usedNumbers.add(num);
        return num;
      }
    }
    let fallback = 1;
    while (room.usedNumbers.has(fallback)) fallback++;
    room.usedNumbers.add(fallback);
    return fallback;
  }

  private syncPlayersArray(room: ManagedRoom): void {
    room.state.players = Array.from(room.sessions.values())
      .sort((a, b) => a.info.joinedAt - b.info.joinedAt)
      .map((s) => ({ ...s.info }));
  }

  private pushEvent(room: ManagedRoom, type: RoomEvent['type'], message: string): void {
    room.state.events.push({
      id: crypto.randomUUID().slice(0, 8),
      timestamp: Date.now(),
      type,
      message,
    });
    if (room.state.events.length > 24) {
      room.state.events.shift();
    }
  }
}
