import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowLeft,
  CheckCircle2,
  Copy,
  Flag,
  Play,
  QrCode,
  Wifi,
  WifiOff,
  Keyboard,
} from 'lucide-react';
import {
  getCarColor,
  getCarSpec,
  HandlingPreset,
  NetworkInfo,
  RoomState,
  UpdateSettingsPayload,
} from '@apex-grid/shared';

interface LobbyViewProps {
  room: RoomState;
  networkInfo: NetworkInfo | null;
  onStartRace: () => void;
  onUpdateSettings: (settings: UpdateSettingsPayload) => void;
  onAddLocalKeyboardDriver: () => void;
  hasLocalKeyboardDriver: boolean;
  onLeave: () => void;
}

export const LobbyView: React.FC<LobbyViewProps> = ({
  room,
  networkInfo,
  onStartRace,
  onUpdateSettings,
  onAddLocalKeyboardDriver,
  hasLocalKeyboardDriver,
  onLeave,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [customBaseUrl, setCustomBaseUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const baseUrl = (customBaseUrl.trim() || networkInfo?.recommendedBaseUrl || window.location.origin).replace(/\/+$/, '');
  const joinUrl = `${baseUrl}/join/${room.code}`;

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(joinUrl, {
      margin: 1,
      width: 220,
      color: { dark: '#0b0d11', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [joinUrl]);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(joinUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const readyCount = room.players.filter((p) => p.isReady).length;
  const canStart = room.players.length >= 1;

  return (
    <div className="lobby-backdrop">
      <div className="lobby-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <button className="btn btn-ghost btn-sm" onClick={onLeave}>
            <ArrowLeft size={16} /> Back
          </button>
          <div>
            <div className="display-font" style={{ fontSize: 24, fontWeight: 700 }}>
              RACE LOBBY — SOLARA GRAND PRIX
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {room.players.length} / {room.settings.maxPlayers} drivers connected · {readyCount} ready
            </div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          {!hasLocalKeyboardDriver && (
            <button className="btn btn-secondary btn-sm" onClick={onAddLocalKeyboardDriver}>
              <Keyboard size={16} /> Join with Keyboard
            </button>
          )}
          <button className="btn btn-primary btn-lg" disabled={!canStart} onClick={onStartRace}>
            <Play size={18} fill="currentColor" /> START RACE
          </button>
        </div>
      </div>

      <div className="lobby-grid">
        {/* Left: Room Code + QR */}
        <div className="lobby-card glass-strong">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-secondary)', fontSize: 12, fontWeight: 600, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
            <QrCode size={15} color="#f43f5e" /> Join from your phone
          </div>

          <div className="room-code-display">{room.code}</div>

          <div className="qr-frame">
            {qrDataUrl ? <img src={qrDataUrl} alt={`QR code to join room ${room.code}`} /> : <div style={{ width: 192, height: 192, display: 'grid', placeItems: 'center', color: '#111' }}>Generating…</div>}
          </div>

          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <input
              type="text"
              readOnly
              value={joinUrl}
              style={{ flex: 1, fontSize: 12, padding: '8px 10px' }}
              aria-label="Join URL"
            />
            <button className="btn btn-secondary btn-sm" onClick={handleCopy}>
              {copied ? <CheckCircle2 size={15} color="#4ade80" /> : <Copy size={15} />}
            </button>
          </div>

          {networkInfo && networkInfo.lanUrls.length > 0 && (
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.45 }}>
              <strong>Host URL override</strong> (if phones are on a different address):
              <input
                type="text"
                placeholder={networkInfo.recommendedBaseUrl}
                value={customBaseUrl}
                onChange={(e) => setCustomBaseUrl(e.target.value)}
                style={{ width: '100%', marginTop: 4, fontSize: 12, padding: '6px 9px' }}
              />
            </div>
          )}

          {networkInfo?.secureContextHint && (
            <div style={{ fontSize: 11, color: '#fde68a', background: 'rgba(245,158,11,0.12)', border: '1px solid rgba(245,158,11,0.3)', borderRadius: 8, padding: '8px 10px' }}>
              HTTP LAN mode: touch steering works everywhere. For phone tilt/motion steering on iOS/Chrome, deploy over HTTPS.
            </div>
          )}
        </div>

        {/* Center: Connected Drivers Grid */}
        <div className="lobby-card glass">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="display-font" style={{ fontSize: 22, fontWeight: 700 }}>
              STARTING GRID ({room.players.length}/{room.settings.maxPlayers})
            </div>
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>3–7 players recommended</span>
          </div>

          {room.players.length === 0 ? (
            <div style={{ flex: 1, display: 'grid', placeItems: 'center', textAlign: 'center', color: 'var(--text-secondary)', border: '1px dashed var(--border-subtle)', borderRadius: 14, padding: 32 }}>
              <div>
                <Flag size={36} color="#f43f5e" style={{ marginBottom: 10 }} />
                <div style={{ fontSize: 17, fontWeight: 600, color: '#fff', marginBottom: 6 }}>Waiting for drivers…</div>
                <div style={{ fontSize: 13 }}>Scan the QR code with a phone or click <strong>Join with Keyboard</strong> to test right now.</div>
              </div>
            </div>
          ) : (
            <div className="player-grid">
              {room.players.map((p, idx) => {
                const color = getCarColor(p.colorId);
                const car = getCarSpec(p.carId);
                return (
                  <div
                    key={p.id}
                    className={`player-slot ${p.isReady ? 'ready' : ''} ${!p.isConnected ? 'disconnected' : ''}`}
                  >
                    <div className="color-stripe" style={{ background: color.hex }} />
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span className="display-font" style={{ fontSize: 20, fontWeight: 700 }}>
                        P{idx + 1} · #{p.number}
                      </span>
                      {p.isConnected ? (
                        <Wifi size={14} color="#4ade80" />
                      ) : (
                        <WifiOff size={14} color="#ef4444" />
                      )}
                    </div>
                    <div style={{ fontSize: 16, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {p.name} {p.isHost && <span style={{ fontSize: 10, color: '#fbbf24', marginLeft: 4 }}>HOST</span>}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                      {car.name} · {color.name}
                    </div>
                    <div style={{ fontSize: 11, fontWeight: 700, color: p.isReady ? '#4ade80' : '#94a3b8', letterSpacing: '0.08em', textTransform: 'uppercase' }}>
                      {p.isReady ? 'READY' : 'PREPARING'}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Live Event Log */}
          <div style={{ marginTop: 'auto', borderTop: '1px solid var(--border-subtle)', paddingTop: 12 }}>
            <div className="setting-label" style={{ marginBottom: 6 }}>Room Feed</div>
            <div className="event-feed">
              {room.events.slice(-6).reverse().map((ev) => (
                <div key={ev.id}>
                  <span style={{ color: '#647082', marginRight: 6 }}>
                    {new Date(ev.timestamp).toLocaleTimeString([], { minute: '2-digit', second: '2-digit' })}
                  </span>
                  {ev.message}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Host Race Settings */}
        <div className="lobby-card glass">
          <div className="display-font" style={{ fontSize: 22, fontWeight: 700 }}>RACE SETTINGS</div>

          <div className="setting-row">
            <span className="setting-label">Mode</span>
            <div className="chip-group">
              <button
                className={`chip ${room.settings.mode === 'quick_race' ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ mode: 'quick_race' })}
              >
                Quick Race
              </button>
              <button
                className={`chip ${room.settings.mode === 'time_trial' ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ mode: 'time_trial' })}
              >
                Time Trial
              </button>
            </div>
          </div>

          <div className="setting-row">
            <span className="setting-label">Laps</span>
            <div className="chip-group">
              {[1, 2, 3, 5, 7].map((lap) => (
                <button
                  key={lap}
                  className={`chip ${room.settings.laps === lap ? 'active' : ''}`}
                  onClick={() => onUpdateSettings({ laps: lap })}
                >
                  {lap}
                </button>
              ))}
            </div>
          </div>

          <div className="setting-row">
            <span className="setting-label">Handling Preset</span>
            <div className="chip-group">
              {(['casual', 'sport', 'simulation'] as HandlingPreset[]).map((preset) => (
                <button
                  key={preset}
                  className={`chip ${room.settings.handlingPreset === preset ? 'active' : ''}`}
                  onClick={() => onUpdateSettings({ handlingPreset: preset })}
                  style={{ textTransform: 'capitalize' }}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="setting-row">
            <span className="setting-label">Transmission</span>
            <div className="chip-group">
              <button
                className={`chip ${room.settings.assists.transmission === 'auto' ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ assists: { transmission: 'auto' } })}
              >
                Automatic
              </button>
              <button
                className={`chip ${room.settings.assists.transmission === 'manual' ? 'active' : ''}`}
                onClick={() => onUpdateSettings({ assists: { transmission: 'manual' } })}
              >
                Manual
              </button>
            </div>
          </div>

          <div className="setting-row">
            <span className="setting-label">Driving Assists</span>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }}>
              {(
                [
                  ['steeringAssist', 'Steering Assist'],
                  ['tractionControl', 'Traction Control'],
                  ['abs', 'ABS Braking'],
                  ['stabilityAssist', 'Stability Assist'],
                ] as const
              ).map(([key, label]) => (
                <label key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }}>
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={room.settings.assists[key]}
                    onChange={(e) => onUpdateSettings({ assists: { [key]: e.target.checked } })}
                  />
                </label>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
