export type GameMode = 'quick_race' | 'time_trial';
export type RoomPhase = 'lobby' | 'countdown' | 'racing' | 'finished';
export type HandlingPreset = 'casual' | 'sport' | 'simulation';
export type TransmissionMode = 'auto' | 'manual';
export type SurfaceType = 'asphalt' | 'curb' | 'grass' | 'gravel';
export type CarId = 'apex-coupe' | 'gt-thunder' | 'stratos-rs';
export type TrackId = 'solara-gp';
export type SkillType = 'turbo' | 'grip' | 'shield' | 'cooldown';

export interface TrackObstacle {
  id: string;
  kind: 'barrier' | 'bollard' | 'chicane_block';
  x: number;
  y: number;
  z: number;
  heading: number;
  radius: number;
  halfWidth: number;
  halfLength: number;
}

export interface TrackPickup {
  id: string;
  skill: SkillType;
  x: number;
  y: number;
  z: number;
  radius: number;
  durationMs: number;
  label: string;
}

export interface PickupRuntimeState {
  id: string;
  available: boolean;
  respawnRemainingMs: number;
}

export interface CarColorOption {
  id: string;
  name: string;
  hex: string;
  accentHex: string;
  metallic: number;
  roughness: number;
}

export interface CarSpec {
  id: CarId;
  name: string;
  category: string;
  tagline: string;
  drivetrain: 'RWD' | 'AWD';
  massKg: number;
  enginePowerHp: number;
  peakTorqueNm: number;
  topSpeedKmh: number;
  maxSteerAngleRad: number;
  steerResponse: number;
  tireGrip: number;
  brakeForce: number;
  dragCoeff: number;
  rollingResistance: number;
  gearRatios: number[];
  finalDrive: number;
  redlineRpm: number;
  idleRpm: number;
  wheelbaseM: number;
  trackWidthM: number;
  lengthM: number;
  widthM: number;
  heightM: number;
  ratings: {
    speed: number;
    acceleration: number;
    handling: number;
    braking: number;
  };
}

export interface DrivingAssists {
  steeringAssist: boolean;
  tractionControl: boolean;
  abs: boolean;
  stabilityAssist: boolean;
  transmission: TransmissionMode;
}

export interface RaceSettings {
  mode: GameMode;
  trackId: TrackId;
  laps: number;
  handlingPreset: HandlingPreset;
  assists: DrivingAssists;
  maxPlayers: number;
}

export interface PlayerInfo {
  id: string;
  name: string;
  number: number;
  carId: CarId;
  colorId: string;
  isHost: boolean;
  isReady: boolean;
  isConnected: boolean;
  isDisplay: boolean;
  pingMs: number;
  joinedAt: number;
}

export interface ControlInput {
  seq: number;
  timestamp: number;
  steering: number; // -1 (left) to +1 (right)
  throttle: number; // 0 to 1
  brake: number; // 0 to 1
  handbrake: boolean;
  boost?: boolean; // 5s nitro boost button
  shiftUp?: boolean;
  shiftDown?: boolean;
  reset?: boolean;
}

export interface VehicleState {
  playerId: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  heading: number; // radians, 0 = +Z, clockwise/right-handed around Y
  pitch: number;
  roll: number;
  angularVelocity: number;
  speedMs: number;
  speedKmh: number;
  steerAngle: number; // front wheel angle rad
  wheelRotation: number; // cumulative rad
  rpm: number;
  gear: number; // -1 reverse, 0 neutral, 1..N forward
  throttle: number;
  brake: number;
  handbrake: boolean;
  isDrifting: boolean;
  slipRatio: number; // 0..1 tire squeal/smoke intensity
  surface: SurfaceType;
  wrongWay: boolean;
  collisionIntensity: number; // transient 0..1
  lap: number; // 1-indexed current lap
  checkpointIndex: number;
  trackProgress: number; // 0..1 normalized along spline
  totalProgress: number; // lap + trackProgress for sorting
  lapStartTimeMs: number;
  lastLapTimeMs: number | null;
  bestLapTimeMs: number | null;
  finishTimeMs: number | null;
  finished: boolean;
  position: number;
  isGrounded: boolean;
  // Nitro Boost (5s active, 10s cooldown)
  boostActive: boolean;
  boostRemainingMs: number;
  boostCooldownMs: number;
  // Track Skill Pickup Buff (4-6s active)
  activeSkill: SkillType | null;
  skillRemainingMs: number;
}

export interface RaceResultEntry {
  playerId: string;
  name: string;
  number: number;
  carId: CarId;
  colorId: string;
  position: number;
  startPosition: number;
  totalTimeMs: number | null;
  bestLapMs: number | null;
  gapMs: number | null;
  lapsCompleted: number;
  finished: boolean;
  dnf: boolean;
}

export interface RoomEvent {
  id: string;
  timestamp: number;
  type: 'join' | 'leave' | 'disconnect' | 'reconnect' | 'ready' | 'host' | 'system';
  message: string;
}

export interface RoomState {
  code: string;
  phase: RoomPhase;
  hostId: string | null;
  settings: RaceSettings;
  players: PlayerInfo[];
  countdownEndsAt: number | null;
  raceStartTimeMs: number | null;
  raceElapsedMs: number;
  results: RaceResultEntry[];
  events: RoomEvent[];
  createdAt: number;
  updatedAt: number;
}

export interface RaceSnapshot {
  seq: number;
  serverTime: number;
  phase: RoomPhase;
  raceElapsedMs: number;
  countdownRemainingMs: number;
  vehicles: VehicleState[];
  results: RaceResultEntry[];
  pickups?: PickupRuntimeState[];
}

export interface NetworkInfo {
  lanUrls: string[];
  publicUrl: string | null;
  recommendedBaseUrl: string;
  port: number;
  secureContextHint: boolean;
}

// Socket.IO typed payloads
export interface CreateRoomPayload {
  mode?: GameMode;
  trackId?: TrackId;
  laps?: number;
  asDisplay?: boolean;
  playerName?: string;
}

export interface CreateRoomResponse {
  ok: boolean;
  roomCode?: string;
  playerId?: string;
  reconnectToken?: string;
  room?: RoomState;
  error?: string;
}

export interface JoinRoomPayload {
  roomCode: string;
  name: string;
  carId?: CarId;
  colorId?: string;
  reconnectToken?: string;
  asDisplay?: boolean;
}

export interface JoinRoomResponse {
  ok: boolean;
  roomCode?: string;
  playerId?: string;
  reconnectToken?: string;
  room?: RoomState;
  error?: string;
}

export interface UpdatePlayerPayload {
  name?: string;
  carId?: CarId;
  colorId?: string;
  isReady?: boolean;
}

export interface UpdateSettingsPayload {
  mode?: GameMode;
  trackId?: TrackId;
  laps?: number;
  handlingPreset?: HandlingPreset;
  assists?: Partial<DrivingAssists>;
}

export interface StartRaceResponse {
  ok: boolean;
  error?: string;
}

export interface SimpleResponse {
  ok: boolean;
  error?: string;
}
