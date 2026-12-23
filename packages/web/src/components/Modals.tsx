import React from 'react';
import { X, Smartphone, Gamepad2, Wifi, Volume2, VolumeX, Monitor } from 'lucide-react';
import { GraphicsQuality } from '../engine/raceRenderer';

interface HowToPlayModalProps {
  onClose: () => void;
}

export const HowToPlayModal: React.FC<HowToPlayModalProps> = ({ onClose }) => (
  <div className="modal-backdrop" onClick={onClose}>
    <div className="modal-panel glass-strong" onClick={(e) => e.stopPropagation()}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 className="display-font" style={{ fontSize: 28 }}>HOW TO PLAY</h2>
        <button className="btn btn-ghost btn-sm" onClick={onClose}><X size={18} /></button>
      </div>

      <div style={{ display: 'grid', gap: 14, color: '#cbd5e1', lineHeight: 1.55, fontSize: 14 }}>
        <div style={{ display: 'flex', gap: 12 }}>
          <Monitor size={22} color="#f43f5e" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong style={{ color: '#fff' }}>1. Shared Display (Laptop / TV)</strong>
            <p>Click <strong>Create Race</strong> to generate a 4-character room code and scannable QR code. Everyone watches this screen during the race.</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <Smartphone size={22} color="#f43f5e" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong style={{ color: '#fff' }}>2. Phone Controllers (2–6+ Friends)</strong>
            <p>Scan the QR code with any phone browser (no app needed). Choose your name, car, and color, then tap <strong>Ready</strong>. Hold your phone in <strong>landscape</strong> for steering + gas/brake pedals.</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <Gamepad2 size={22} color="#f43f5e" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong style={{ color: '#fff' }}>3. Keyboard Test Mode (Solo or Laptop)</strong>
            <p>Drive directly on your laptop using <strong>WASD</strong> or <strong>Arrow Keys</strong>, <strong>Space</strong> for handbrake, <strong>R</strong> to reset onto track, and <strong>C</strong> to switch shared camera angles.</p>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <Wifi size={22} color="#f43f5e" style={{ flexShrink: 0, marginTop: 2 }} />
          <div>
            <strong style={{ color: '#fff' }}>4. Motion Steering & Network Tips</strong>
            <p>Phones on the same Wi-Fi connect immediately. iOS &amp; modern mobile browsers require HTTPS for tilt/motion steering sensors—touch steering always works on any connection.</p>
          </div>
        </div>
      </div>

      <button className="btn btn-primary" onClick={onClose}>GOT IT</button>
    </div>
  </div>
);

interface SettingsModalProps {
  quality: GraphicsQuality;
  onQualityChange: (q: GraphicsQuality) => void;
  volume: number;
  onVolumeChange: (v: number) => void;
  muted: boolean;
  onToggleMute: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  quality,
  onQualityChange,
  volume,
  onVolumeChange,
  muted,
  onToggleMute,
  onClose,
}) => (
  <div className="modal-backdrop" onClick={onClose}>
    <div className="modal-panel glass-strong" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 className="display-font" style={{ fontSize: 28 }}>SETTINGS</h2>
        <button className="btn btn-ghost btn-sm" onClick={onClose}><X size={18} /></button>
      </div>

      <div className="setting-row">
        <span className="setting-label">Graphics Quality</span>
        <div className="chip-group">
          {(['low', 'medium', 'high'] as GraphicsQuality[]).map((q) => (
            <button
              key={q}
              className={`chip ${quality === q ? 'active' : ''}`}
              onClick={() => onQualityChange(q)}
              style={{ textTransform: 'uppercase' }}
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <div className="setting-row">
        <span className="setting-label">Master Audio</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button className="btn btn-secondary btn-sm" onClick={onToggleMute}>
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            {muted ? 'MUTED' : 'ON'}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
            style={{ flex: 1, padding: 0 }}
          />
          <span style={{ fontSize: 13, width: 38, textAlign: 'right' }}>{Math.round(volume * 100)}%</span>
        </div>
      </div>

      <button className="btn btn-primary" onClick={onClose}>DONE</button>
    </div>
  </div>
);
