import React from 'react';
import { Trophy, RotateCw, ArrowLeft } from 'lucide-react';
import { getCarColor, getCarSpec, RaceResultEntry } from '@apex-grid/shared';
import { formatTimeMs } from '../utils/format';

interface ResultsModalProps {
  results: RaceResultEntry[];
  onRematch: () => void;
  onReturnLobby: () => void;
}

export const ResultsModal: React.FC<ResultsModalProps> = ({ results, onRematch, onReturnLobby }) => {
  const winner = results[0];

  return (
    <div className="modal-backdrop">
      <div className="modal-panel glass-strong" style={{ maxWidth: 740 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 14,
              background: 'linear-gradient(135deg, #f59e0b, #d97706)',
              display: 'grid',
              placeItems: 'center',
              boxShadow: '0 0 28px rgba(245,158,11,0.38)',
            }}
          >
            <Trophy size={28} color="#fff" />
          </div>
          <div>
            <div style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '0.14em', color: '#fbbf24', fontWeight: 700 }}>
              Checkered Flag
            </div>
            <h2 className="display-font" style={{ fontSize: 34, lineHeight: 1.05 }}>
              {winner ? `${winner.name} WINS!` : 'RACE RESULTS'}
            </h2>
          </div>
        </div>

        <table className="results-table">
          <thead>
            <tr>
              <th>Pos</th>
              <th>Driver</th>
              <th>Car</th>
              <th>Total Time</th>
              <th>Best Lap</th>
              <th>Gap</th>
            </tr>
          </thead>
          <tbody>
            {results.map((r) => {
              const color = getCarColor(r.colorId);
              const car = getCarSpec(r.carId);
              return (
                <tr key={r.playerId}>
                  <td className="display-font" style={{ fontSize: 22, fontWeight: 700, color: r.position === 1 ? '#fbbf24' : '#fff' }}>
                    {r.position}
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 10, height: 10, borderRadius: '50%', background: color.hex, display: 'inline-block' }} />
                      <strong>{r.name}</strong>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>#{r.number}</span>
                    </div>
                  </td>
                  <td style={{ color: 'var(--text-secondary)' }}>{car.name}</td>
                  <td style={{ fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 700 }}>
                    {r.finished ? formatTimeMs(r.totalTimeMs) : 'DNF'}
                  </td>
                  <td style={{ fontFamily: 'var(--font-display)', fontSize: 16 }}>
                    {formatTimeMs(r.bestLapMs)}
                  </td>
                  <td style={{ color: 'var(--text-secondary)' }}>
                    {r.position === 1 ? '—' : r.gapMs !== null ? `+${(r.gapMs / 1000).toFixed(2)}s` : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
          <button className="btn btn-secondary" onClick={onReturnLobby}>
            <ArrowLeft size={16} /> Return to Lobby
          </button>
          <button className="btn btn-primary btn-lg" onClick={onRematch}>
            <RotateCw size={16} /> Rematch
          </button>
        </div>
      </div>
    </div>
  );
};
