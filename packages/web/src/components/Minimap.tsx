import React, { useMemo } from 'react';
import { getCarColor, getTrack, PlayerInfo, TrackId, VehicleState } from '@apex-grid/shared';

interface MinimapProps {
  trackId: TrackId;
  vehicles: VehicleState[];
  players: PlayerInfo[];
}

export const Minimap: React.FC<MinimapProps> = ({ trackId, vehicles, players }) => {
  const { pathD, mapPoint } = useMemo(() => {
    const track = getTrack(trackId);
    const { minX, maxX, minZ, maxZ } = track.bounds;
    const width = 160;
    const height = 132;
    const pad = 12;
    const spanX = Math.max(1, maxX - minX);
    const spanZ = Math.max(1, maxZ - minZ);
    const scale = Math.min((width - pad * 2) / spanX, (height - pad * 2) / spanZ);
    const offsetX = (width - spanX * scale) * 0.5;
    const offsetZ = (height - spanZ * scale) * 0.5;

    const toSvg = (x: number, z: number) => ({
      sx: offsetX + (x - minX) * scale,
      sy: height - (offsetZ + (z - minZ) * scale),
    });

    const pts = track.samples.filter((_, idx) => idx % 3 === 0).map((s) => toSvg(s.point.x, s.point.z));
    const d =
      pts
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.sx.toFixed(1)} ${p.sy.toFixed(1)}`)
        .join(' ') + ' Z';

    return { pathD: d, mapPoint: toSvg };
  }, [trackId]);

  const playerById = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);

  return (
    <div className="glass" style={{ borderRadius: 12, padding: 8, width: 176, height: 148 }}>
      <svg width="160" height="132" viewBox="0 0 160 132" aria-label="Track minimap">
        <path d={pathD} fill="none" stroke="rgba(255,255,255,0.16)" strokeWidth="10" strokeLinejoin="round" />
        <path d={pathD} fill="none" stroke="rgba(255,255,255,0.72)" strokeWidth="3.5" strokeLinejoin="round" />
        {vehicles.map((v) => {
          const { sx, sy } = mapPoint(v.x, v.z);
          const p = playerById.get(v.playerId);
          const color = getCarColor(p?.colorId ?? 'corsa-red').hex;
          return (
            <g key={v.playerId}>
              <circle cx={sx} cy={sy} r={v.position === 1 ? 6.5 : 5} fill={color} stroke="#ffffff" strokeWidth="1.5" />
            </g>
          );
        })}
      </svg>
    </div>
  );
};
