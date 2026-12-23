import React from 'react';
import { Camera, RotateCcw, Volume2, VolumeX, LogOut } from 'lucide-react';
import { getCarColor, PlayerInfo, RaceSnapshot, RoomState, VehicleState } from '@apex-grid/shared';
import { CameraMode, ProjectedLabel } from '../engine/raceRenderer';
import { formatTimeMs } from '../utils/format';
import { Minimap } from './Minimap';

interface RaceHudProps {
  room: RoomState;
  snapshot: RaceSnapshot | null;
  labels: ProjectedLabel[];
  cameraMode: CameraMode;
  onCycleCamera: () => void;
  muted: boolean;
  onToggleMute: () => void;
  onReturnLobby: () => void;
  hasLocalKeyboardDriver: boolean;
}

const CAMERA_LABEL: Record<CameraMode, string> = {
  broadcast: 'Broadcast',
  pack_chase: 'Pack Chase',
  leader: 'Leader',
  overview: 'Overview',
};

export const RaceHud: React.FC<RaceHudProps> = ({
  room,
  snapshot,
  labels,
  cameraMode,
  onCycleCamera,
  muted,
  onToggleMute,
  onReturnLobby,
  hasLocalKeyboardDriver,
}) => {
  const vehicles = snapshot?.vehicles ?? [];
  const sorted = [...vehicles].sort((a, b) => a.position - b.position);
  const playerMap = new Map<string, PlayerInfo>(room.players.map((p) => [p.id, p]));
  const focusCar: VehicleState | undefined = sorted[0];

  const isCountdown = snapshot?.phase === 'countdown';
  const remainingSec = snapshot ? Math.ceil(snapshot.countdownRemainingMs / 1000) : 0;
  const anyWrongWay = sorted.some((v) => v.wrongWay);

  return (
    <div className="race-hud">
      {/* Floating Name Labels Above Cars */}
      {labels.map(
        (lbl) =>
          lbl.visible && (
            <div
              key={lbl.playerId}
              className="floating-label"
              style={{
                left: lbl.x,
                top: lbl.y,
                borderColor: lbl.colorHex,
                opacity: lbl.isConnected ? 1 : 0.45,
              }}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: '50%',
                  background: lbl.colorHex,
                  display: 'inline-block',
                }}
              />
              <span style={{ color: '#fbbf24' }}>P{lbl.position}</span>
              <span>{lbl.name}</span>
            </div>
          )
      )}

      {/* Top HUD Row */}
      <div className="hud-top">
        <div className="leaderboard glass">
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.12em', color: 'var(--text-secondary)', padding: '0 4px 2px' }}>
            <span>Standings</span>
            <span>Room {room.code}</span>
          </div>
          {sorted.map((v) => {
            const p = playerMap.get(v.playerId);
            const color = getCarColor(p?.colorId ?? 'corsa-red');
            return (
              <div key={v.playerId} className="lb-row">
                <span className="lb-pos">{v.position}</span>
                <span className="lb-swatch" style={{ background: color.hex }} />
                <span style={{ flex: 1, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {p?.name ?? 'Driver'}
                </span>
                <span style={{ fontSize: 11, color: v.finished ? '#4ade80' : 'var(--text-secondary)', fontFamily: 'var(--font-display)', fontWeight: 700 }}>
                  {v.finished ? 'FIN' : `L${Math.min(room.settings.laps, v.lap)}`}
                </span>
              </div>
            );
          })}
        </div>

        <div className="hud-center-stats glass">
          <div className="stat-block">
            <div className="stat-label">Lap</div>
            <div className="stat-val">
              {Math.min(room.settings.laps, focusCar?.lap ?? 1)} / {room.settings.laps}
            </div>
          </div>
          <div style={{ width: 1, height: 32, background: 'var(--border-subtle)' }} />
          <div className="stat-block">
            <div className="stat-label">Race Time</div>
            <div className="stat-val">{formatTimeMs(snapshot?.raceElapsedMs ?? 0)}</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, pointerEvents: 'auto' }}>
          <button className="btn btn-secondary btn-sm" onClick={onCycleCamera} title="Cycle camera (C)">
            <Camera size={15} /> {CAMERA_LABEL[cameraMode]}
          </button>
          <button className="btn btn-secondary btn-sm" onClick={onToggleMute} title="Toggle audio">
            {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>
          <button className="btn btn-ghost btn-sm" onClick={onReturnLobby} title="Return to lobby">
            <LogOut size={15} />
          </button>
        </div>
      </div>

      {/* Countdown Overlay */}
      {isCountdown && (
        <div className="countdown-banner">
          <div className={`countdown-text ${remainingSec <= 0 ? 'go' : ''}`}>
            {remainingSec > 0 ? remainingSec : 'GO!'}
          </div>
        </div>
      )}

      {/* Wrong-Way Warning */}
      {anyWrongWay && !isCountdown && (
        <div className="wrong-way-alert">
          <RotateCcw size={22} style={{ marginRight: 8, verticalAlign: -3 }} />
          WRONG WAY
        </div>
      )}

      {/* Bottom HUD Row */}
      <div className="hud-bottom">
        <Minimap trackId={room.settings.trackId} vehicles={vehicles} players={room.players} />

        {hasLocalKeyboardDriver && (
          <div className="glass" style={{ padding: '8px 14px', borderRadius: 10, fontSize: 12, color: '#cbd5e1' }}>
            <strong>WASD / Arrows</strong> Drive · <strong>Space</strong> Handbrake · <strong>R</strong> Reset · <strong>C</strong> Camera
          </div>
        )}

        {focusCar && (
          <div className="speed-cluster glass">
            <div>
              <div className="stat-label">{playerMap.get(focusCar.playerId)?.name ?? 'Leader'} · KM/H</div>
              <div className="speed-num">{Math.round(focusCar.speedKmh)}</div>
            </div>
            <div className="gear-badge">{focusCar.gear === -1 ? 'R' : focusCar.gear === 0 ? 'N' : focusCar.gear}</div>
          </div>
        )}
      </div>
    </div>
  );
};
