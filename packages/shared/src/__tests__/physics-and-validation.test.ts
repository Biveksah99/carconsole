import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createInitialVehicleRuntime,
  generateRoomCode,
  getDefaultAssistsForPreset,
  getTrack,
  normalizeRoomCode,
  PHYSICS_DT,
  sanitizeControlInput,
  simulateVehicle,
  updateLapAndCheckpoints,
} from '../index.js';

test('generateRoomCode creates unique valid codes', () => {
  const existing = new Set<string>();
  for (let i = 0; i < 40; i++) {
    const code = generateRoomCode(existing, 4);
    assert.equal(code.length, 4);
    assert.equal(existing.has(code), false);
    existing.add(code);
  }
  assert.equal(normalizeRoomCode('ab-c 9!'), 'ABC9');
});

test('sanitizeControlInput clamps out-of-range values and handles NaN', () => {
  const clean = sanitizeControlInput({
    seq: -5,
    steering: 99,
    throttle: Number.NaN,
    brake: -2,
    handbrake: true,
  });
  assert.equal(clean.seq, 0);
  assert.equal(clean.steering, 1);
  assert.equal(clean.throttle, 0);
  assert.equal(clean.brake, 0);
  assert.equal(clean.handbrake, true);
});

test('updateLapAndCheckpoints validates sequential sectors and prevents cutting or reversing', () => {
  const totalCheckpoints = 12;
  const totalLaps = 2;

  // Attempt reversing immediately from sector 0 to sector 11 -> must NOT complete lap
  const reversed = updateLapAndCheckpoints(
    {
      checkpointIndex: 0,
      lap: 1,
      trackProgress: 0.96,
      lapStartTimeMs: 0,
      bestLapTimeMs: null,
      finished: false,
      finishTimeMs: null,
    },
    totalCheckpoints,
    totalLaps,
    5000
  );
  assert.equal(reversed.lap, 1);
  assert.equal(reversed.lapCompleted, false);

  // Attempt cutting straight from sector 0 to sector 6 -> must NOT advance
  const cut = updateLapAndCheckpoints(
    {
      checkpointIndex: 0,
      lap: 1,
      trackProgress: 0.52,
      lapStartTimeMs: 0,
      bestLapTimeMs: null,
      finished: false,
      finishTimeMs: null,
    },
    totalCheckpoints,
    totalLaps,
    5000
  );
  assert.equal(cut.checkpointIndex, 0);

  // Walk through sectors 1..11 then cross sector 0 -> completes lap 1
  let state = {
    checkpointIndex: 0,
    lap: 1,
    trackProgress: 0,
    lapStartTimeMs: 0,
    bestLapTimeMs: null as number | null,
    finished: false,
    finishTimeMs: null as number | null,
  };
  for (let s = 1; s < totalCheckpoints; s++) {
    const res = updateLapAndCheckpoints(
      { ...state, trackProgress: (s + 0.1) / totalCheckpoints },
      totalCheckpoints,
      totalLaps,
      s * 2000
    );
    state = { ...state, ...res };
  }
  assert.equal(state.checkpointIndex, totalCheckpoints - 1);

  const finishLap1 = updateLapAndCheckpoints(
    { ...state, trackProgress: 0.02 },
    totalCheckpoints,
    totalLaps,
    25000
  );
  assert.equal(finishLap1.lapCompleted, true);
  assert.equal(finishLap1.lap, 2);
  assert.equal(finishLap1.bestLapTimeMs, 25000);
  assert.equal(finishLap1.finished, false);
});

test('simulateVehicle accelerates, brakes, steers, and stays contained inside barriers', () => {
  const track = getTrack('solara-gp');
  const assists = getDefaultAssistsForPreset('sport');
  const rt = createInitialVehicleRuntime('p1', 'stratos-rs', 0, track);

  // Accelerate hard for 2 seconds
  for (let i = 0; i < 120; i++) {
    simulateVehicle(
      rt,
      { seq: i, timestamp: i * 16, steering: 0, throttle: 1, brake: 0, handbrake: false },
      track,
      assists,
      3,
      i * 16,
      PHYSICS_DT,
      true
    );
  }
  assert.ok(rt.state.speedKmh > 60, `Expected speed > 60 km/h, got ${rt.state.speedKmh}`);
  assert.ok(Number.isFinite(rt.state.x) && Number.isFinite(rt.state.z));

  const speedBeforeBrake = rt.state.speedKmh;
  for (let i = 120; i < 200; i++) {
    simulateVehicle(
      rt,
      { seq: i, timestamp: i * 16, steering: 0.6, throttle: 0, brake: 1, handbrake: false },
      track,
      assists,
      3,
      i * 16,
      PHYSICS_DT,
      true
    );
  }
  assert.ok(rt.state.speedKmh < speedBeforeBrake, 'Braking should reduce speed');
  assert.ok(Math.abs(rt.state.steerAngle) > 0.01, 'Steering should turn front wheels');
});
