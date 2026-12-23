import assert from 'node:assert/strict';
import test from 'node:test';
import { RoomManager } from '../roomManager.js';

test('RoomManager handles creation, 7-player cap, unique colors, invalid code, and reconnect', () => {
  const manager = new RoomManager();
  const created = manager.createRoom('display-1', { asDisplay: true });
  const code = created.room.state.code;
  assert.equal(code.length, 4);

  // Invalid code rejected
  const bad = manager.joinRoom('s-bad', { roomCode: 'ZZZZ', name: 'Ghost' });
  assert.equal(bad.ok, false);

  // Join 7 distinct players
  const tokens: string[] = [];
  const colors = new Set<string>();
  for (let i = 0; i < 7; i++) {
    const res = manager.joinRoom(`sock-${i}`, { roomCode: code, name: `Driver ${i + 1}` });
    assert.equal(res.ok, true);
    assert.ok(res.reconnectToken);
    tokens.push(res.reconnectToken!);
    const p = res.room!.state.players[i];
    assert.equal(colors.has(p.colorId), false, 'Assigned colors should be unique');
    colors.add(p.colorId);
  }

  // 8th player rejected (room full)
  const full = manager.joinRoom('sock-8', { roomCode: code, name: 'Late' });
  assert.equal(full.ok, false);

  // Disconnect host (sock-0) -> host transfers to sock-1
  const disc = manager.handleDisconnect('sock-0');
  assert.ok(disc);
  assert.equal(disc!.room.state.players[0].isConnected, false);
  assert.equal(disc!.room.state.players[1].isHost, true);

  // Reconnect original host using token
  const rejoined = manager.joinRoom('sock-0-new', {
    roomCode: code,
    name: 'Driver 1',
    reconnectToken: tokens[0],
  });
  assert.equal(rejoined.ok, true);
  assert.equal(rejoined.room!.state.players[0].isConnected, true);
});

test('RoomManager transitions countdown -> racing and simulates vehicle movement', () => {
  const manager = new RoomManager();
  const { room } = manager.createRoom('display-1', { asDisplay: true, laps: 2 });
  const code = room.state.code;

  manager.joinRoom('p1', { roomCode: code, name: 'Alice' });
  manager.joinRoom('p2', { roomCode: code, name: 'Bob' });
  manager.updatePlayer('p1', { isReady: true });
  manager.updatePlayer('p2', { isReady: true });

  const start = manager.startRace(code);
  assert.equal(start.ok, true);
  assert.equal(room.state.phase, 'countdown');

  // Force countdown expiry and tick
  const now = room.state.countdownEndsAt! + 100;
  room.lastTickAt = now - 50;
  const outputs = manager.tick(now);
  assert.equal(room.state.phase, 'racing');
  assert.ok(outputs.length > 0);
  assert.equal(outputs[0].snapshot.vehicles.length, 2);

  // Send throttle input for Alice and tick forward with matching timestamps
  manager.handleInput('p1', { seq: 1, timestamp: now, steering: 0, throttle: 1, brake: 0, handbrake: false });
  const aliceSession = Array.from(room.sessions.values())[0];
  for (let i = 1; i <= 30; i++) {
    aliceSession.lastInputAt = now + i * 25;
    manager.tick(now + i * 25);
  }
  const alice = room.runtimes.get(room.state.players[0].id)!;
  assert.ok(alice.state.speedKmh > 10, `Expected Alice to accelerate, got ${alice.state.speedKmh}`);

  // Return to lobby resets phase and ready state
  manager.returnToLobby(code);
  assert.equal(room.state.phase, 'lobby');
  assert.equal(room.state.players[0].isReady, false);
});
