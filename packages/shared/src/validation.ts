import { CarId, ControlInput, RaceResultEntry, VehicleState } from './types.js';

const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(existingCodes: Set<string>, length = 4): string {
  for (let attempt = 0; attempt < 200; attempt++) {
    let code = '';
    for (let i = 0; i < length; i++) {
      code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
    }
    if (!existingCodes.has(code)) {
      return code;
    }
  }
  // Fallback to 5 chars if space crowded
  let code = '';
  for (let i = 0; i < length + 1; i++) {
    code += ROOM_CODE_ALPHABET[Math.floor(Math.random() * ROOM_CODE_ALPHABET.length)];
  }
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function isValidRoomCode(code: string): boolean {
  const normalized = normalizeRoomCode(code);
  return normalized.length >= 4 && normalized.length <= 6;
}

export function sanitizePlayerName(raw: string): string {
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 18);
  return cleaned || 'Driver';
}

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function sanitizeControlInput(raw: Partial<ControlInput> | null | undefined): ControlInput {
  return {
    seq: typeof raw?.seq === 'number' && Number.isFinite(raw.seq) ? Math.max(0, Math.floor(raw.seq)) : 0,
    timestamp: typeof raw?.timestamp === 'number' && Number.isFinite(raw.timestamp) ? raw.timestamp : Date.now(),
    steering: clamp(typeof raw?.steering === 'number' ? raw.steering : 0, -1, 1),
    throttle: clamp(typeof raw?.throttle === 'number' ? raw.throttle : 0, 0, 1),
    brake: clamp(typeof raw?.brake === 'number' ? raw.brake : 0, 0, 1),
    handbrake: Boolean(raw?.handbrake),
    boost: Boolean(raw?.boost),
    shiftUp: Boolean(raw?.shiftUp),
    shiftDown: Boolean(raw?.shiftDown),
    reset: Boolean(raw?.reset),
  };
}

export interface CheckpointUpdateResult {
  checkpointIndex: number;
  lap: number;
  lapCompleted: boolean;
  lapTimeMs: number | null;
  bestLapTimeMs: number | null;
  lapStartTimeMs: number;
  finished: boolean;
  finishTimeMs: number | null;
}

/**
 * Validates forward progression through ordered checkpoints around a closed circuit.
 * Prevents gaining laps by reversing across the start/finish line or cutting corners.
 */
export function updateLapAndCheckpoints(
  state: Pick<
    VehicleState,
    'checkpointIndex' | 'lap' | 'trackProgress' | 'lapStartTimeMs' | 'bestLapTimeMs' | 'finished' | 'finishTimeMs'
  >,
  totalCheckpoints: number,
  totalLaps: number,
  raceElapsedMs: number
): CheckpointUpdateResult {
  if (state.finished || totalCheckpoints < 2) {
    return {
      checkpointIndex: state.checkpointIndex,
      lap: state.lap,
      lapCompleted: false,
      lapTimeMs: null,
      bestLapTimeMs: state.bestLapTimeMs,
      lapStartTimeMs: state.lapStartTimeMs,
      finished: state.finished,
      finishTimeMs: state.finishTimeMs,
    };
  }

  // Determine which checkpoint sector the car currently occupies (0..totalCheckpoints-1)
  const sector = Math.min(totalCheckpoints - 1, Math.floor(state.trackProgress * totalCheckpoints));

  let checkpointIndex = state.checkpointIndex;
  let lap = state.lap;
  let lapCompleted = false;
  let lapTimeMs: number | null = null;
  let bestLapTimeMs = state.bestLapTimeMs;
  let lapStartTimeMs = state.lapStartTimeMs;
  let finished: boolean = state.finished;
  let finishTimeMs = state.finishTimeMs;

  // Allow advancing only to the next 1 or 2 sectors (so cutting half the track won't count)
  const nextExpected = (checkpointIndex + 1) % totalCheckpoints;
  const maxStep = Math.max(2, Math.floor(totalCheckpoints * 0.25));

  const forwardDist = (sector - checkpointIndex + totalCheckpoints) % totalCheckpoints;
  if (forwardDist >= 1 && forwardDist <= maxStep) {
    // Only register crossing finish line (wrapping from last sector to sector 0)
    // when the car had already reached at least the penultimate sector
    if (sector < checkpointIndex && checkpointIndex >= totalCheckpoints - 2 && nextExpected !== sector || sector < checkpointIndex && checkpointIndex >= totalCheckpoints - 2) {
      lapCompleted = true;
      lapTimeMs = Math.max(0, raceElapsedMs - lapStartTimeMs);
      if (bestLapTimeMs === null || lapTimeMs < bestLapTimeMs) {
        bestLapTimeMs = lapTimeMs;
      }
      lapStartTimeMs = raceElapsedMs;
      if (lap >= totalLaps) {
        finished = true;
        finishTimeMs = raceElapsedMs;
      } else {
        lap += 1;
      }
      checkpointIndex = sector;
    } else if (sector > checkpointIndex) {
      checkpointIndex = sector;
    }
  }

  return {
    checkpointIndex,
    lap,
    lapCompleted,
    lapTimeMs,
    bestLapTimeMs,
    lapStartTimeMs,
    finished,
    finishTimeMs,
  };
}

export function sortVehiclesByStanding(vehicles: VehicleState[]): VehicleState[] {
  return [...vehicles].sort((a, b) => {
    if (a.finished && b.finished) {
      return (a.finishTimeMs ?? Infinity) - (b.finishTimeMs ?? Infinity);
    }
    if (a.finished !== b.finished) return a.finished ? -1 : 1;
    return b.totalProgress - a.totalProgress;
  });
}

export function assignPositions(vehicles: VehicleState[]): void {
  const sorted = sortVehiclesByStanding(vehicles);
  sorted.forEach((v, idx) => {
    v.position = idx + 1;
  });
}

export function buildRaceResults(
  vehicles: VehicleState[],
  meta: Map<string, { name: string; number: number; carId: CarId; colorId: string; startPosition: number }>
): RaceResultEntry[] {
  const sorted = sortVehiclesByStanding(vehicles);
  const leaderTime = sorted[0]?.finishTimeMs ?? null;

  return sorted.map((v, idx) => {
    const info = meta.get(v.playerId);
    const totalTimeMs = v.finishTimeMs;
    const gapMs =
      v.finished && totalTimeMs !== null && leaderTime !== null ? Math.max(0, totalTimeMs - leaderTime) : null;
    return {
      playerId: v.playerId,
      name: info?.name ?? 'Driver',
      number: info?.number ?? idx + 1,
      carId: (info?.carId as RaceResultEntry['carId']) ?? 'stratos-rs',
      colorId: info?.colorId ?? 'corsa-red',
      position: idx + 1,
      startPosition: info?.startPosition ?? idx + 1,
      totalTimeMs,
      bestLapMs: v.bestLapTimeMs,
      gapMs,
      lapsCompleted: v.finished ? v.lap : Math.max(0, v.lap - 1),
      finished: v.finished,
      dnf: !v.finished,
    };
  });
}
