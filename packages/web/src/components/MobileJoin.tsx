import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Flag, Smartphone, Wifi } from 'lucide-react';
import {
  CAR_COLORS,
  CAR_LIST,
  CarId,
  JoinRoomResponse,
  normalizeRoomCode,
  RoomState,
} from '@apex-grid/shared';
import { getSocket } from '../services/socket';

interface MobileJoinProps {
  initialRoomCode?: string;
  onJoined: (room: RoomState, playerId: string, reconnectToken: string) => void;
  onBack: () => void;
}

export const MobileJoin: React.FC<MobileJoinProps> = ({ initialRoomCode = '', onJoined, onBack }) => {
  const [roomCode, setRoomCode] = useState(normalizeRoomCode(initialRoomCode));
  const [name, setName] = useState(() => localStorage.getItem('apex_player_name') || '');
  const [carId, setCarId] = useState<CarId>('stratos-rs');
  const [colorId, setColorId] = useState<string>('corsa-red');
  const [roomPreview, setRoomPreview] = useState<RoomState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  // Fetch room info when a 4+ char code is entered so we can show taken colors
  useEffect(() => {
    const code = normalizeRoomCode(roomCode);
    if (code.length < 4) {
      setRoomPreview(null);
      return;
    }
    const ctrl = new AbortController();
    fetch(`/api/rooms/${code}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.ok && data.room) {
          setRoomPreview(data.room);
          setError(null);
          const taken = new Set<string>(data.room.players.map((p: { colorId: string }) => p.colorId));
          if (taken.has(colorId)) {
            const free = CAR_COLORS.find((c) => !taken.has(c.id));
            if (free) setColorId(free.id);
          }
        }
      })
      .catch(() => {});
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomCode]);

  const takenColors = new Set<string>(roomPreview?.players.map((p) => p.colorId) ?? []);

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeRoomCode(roomCode);
    if (code.length < 4) {
      setError('Enter the 4-character room code shown on the main screen.');
      return;
    }
    const displayName = name.trim() || 'Driver';
    localStorage.setItem('apex_player_name', displayName);
    setJoining(true);
    setError(null);

    const savedTokenKey = `apex_token_${code}`;
    const reconnectToken = localStorage.getItem(savedTokenKey) || undefined;

    const socket = getSocket();
    socket.emit(
      'room:join',
      {
        roomCode: code,
        name: displayName,
        carId,
        colorId,
        reconnectToken,
      },
      (res: JoinRoomResponse) => {
        setJoining(false);
        if (!res?.ok || !res.room || !res.playerId || !res.reconnectToken) {
          setError(res?.error || 'Could not join room. Please check the code.');
          return;
        }
        localStorage.setItem(savedTokenKey, res.reconnectToken);
        onJoined(res.room, res.playerId, res.reconnectToken);
      }
    );
  };

  return (
    <div className="mobile-join-page">
      <form className="mobile-join-card glass-strong" onSubmit={handleJoin}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
            <ArrowLeft size={16} /> Home
          </button>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#94a3b8' }}>
            <Smartphone size={14} color="#f43f5e" /> Phone Controller
          </span>
        </div>

        <div>
          <h1 className="display-font" style={{ fontSize: 32, lineHeight: 1.05 }}>JOIN RACE</h1>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
            Your phone becomes a landscape steering wheel &amp; pedal controller.
          </p>
        </div>

        {error && (
          <div style={{ background: 'rgba(239,68,68,0.16)', border: '1px solid rgba(239,68,68,0.5)', borderRadius: 10, padding: '10px 12px', fontSize: 13, color: '#fecaca' }}>
            {error}
          </div>
        )}

        <div className="setting-row">
          <label className="setting-label" htmlFor="join-code">Room Code</label>
          <input
            id="join-code"
            type="text"
            value={roomCode}
            onChange={(e) => setRoomCode(normalizeRoomCode(e.target.value))}
            placeholder="ABCD"
            maxLength={6}
            autoCapitalize="characters"
            autoComplete="off"
            style={{
              fontFamily: 'var(--font-display)',
              fontSize: 30,
              fontWeight: 700,
              letterSpacing: '0.28em',
              textAlign: 'center',
              textTransform: 'uppercase',
            }}
          />
          {roomPreview && (
            <div style={{ fontSize: 12, color: '#4ade80', display: 'flex', alignItems: 'center', gap: 6 }}>
              <Wifi size={13} /> Room found · {roomPreview.players.length}/{roomPreview.settings.maxPlayers} drivers
            </div>
          )}
        </div>

        <div className="setting-row">
          <label className="setting-label" htmlFor="join-name">Display Name</label>
          <input
            id="join-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, 18))}
            placeholder="e.g. Alex"
            maxLength={18}
          />
        </div>

        <div className="setting-row">
          <span className="setting-label">Select Car</span>
          <div className="car-select-grid">
            {CAR_LIST.map((car) => (
              <button
                type="button"
                key={car.id}
                className={`car-option-card ${carId === car.id ? 'selected' : ''}`}
                onClick={() => setCarId(car.id)}
              >
                <div className="display-font" style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.1 }}>
                  {car.name}
                </div>
                <div style={{ fontSize: 10, color: 'var(--text-secondary)' }}>{car.category}</div>
                <div style={{ fontSize: 10, color: '#fbbf24', marginTop: 2 }}>
                  SPD {car.ratings.speed} · HND {car.ratings.handling}
                </div>
              </button>
            ))}
          </div>
        </div>

        <div className="setting-row">
          <span className="setting-label">Paint Color</span>
          <div className="color-swatch-row">
            {CAR_COLORS.map((c) => {
              const taken = takenColors.has(c.id);
              return (
                <button
                  type="button"
                  key={c.id}
                  disabled={taken}
                  onClick={() => setColorId(c.id)}
                  className={`color-swatch ${colorId === c.id ? 'selected' : ''} ${taken ? 'taken' : ''}`}
                  style={{ background: c.hex }}
                  title={taken ? `${c.name} (taken)` : c.name}
                  aria-label={c.name}
                />
              );
            })}
          </div>
        </div>

        <button type="submit" className="btn btn-primary btn-lg" disabled={joining} style={{ width: '100%', marginTop: 6 }}>
          {joining ? 'CONNECTING…' : (
            <>
              <Flag size={18} /> JOIN GRID
            </>
          )}
        </button>

        <div style={{ fontSize: 11, color: 'var(--text-muted)', textAlign: 'center', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
          <CheckCircle2 size={12} /> No app install required · Landscape recommended
        </div>
      </form>
    </div>
  );
};
