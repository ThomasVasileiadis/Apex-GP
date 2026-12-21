import { useMemo } from 'react';
import { getTrackData } from '../game/track';
import type { TrackId } from '../game/types';

interface MinimapCar {
  id: string;
  x: number;
  z: number;
  color: string;
  isLocal: boolean;
}

interface MinimapProps {
  trackId: TrackId;
  cars: MinimapCar[];
}

export function Minimap({ trackId, cars }: MinimapProps) {
  const { pathD, project, startPt } = useMemo(() => {
    const track = getTrackData(trackId);
    const pad = 28;
    const minX = track.bounds.minX - pad;
    const maxX = track.bounds.maxX + pad;
    const minZ = track.bounds.minZ - pad;
    const maxZ = track.bounds.maxZ + pad;
    const w = maxX - minX;
    const h = maxZ - minZ;
    const size = 148;
    const scale = (size - 20) / Math.max(w, h);
    const offX = (size - w * scale) * 0.5;
    const offZ = (size - h * scale) * 0.5;

    // Right-handed XZ: mirror X so screen-left matches forward-left when facing +Z
    const proj = (x: number, z: number) => ({
      px: size - (offX + (x - minX) * scale),
      py: size - (offZ + (z - minZ) * scale),
    });

    const pts: string[] = [];
    for (let i = 0; i < track.sampleCount; i += 4) {
      const p = track.samples[i].pos;
      const { px, py } = proj(p.x, p.z);
      pts.push(`${i === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`);
    }
    pts.push('Z');
    const s0 = proj(track.samples[0].pos.x, track.samples[0].pos.z);

    return { pathD: pts.join(' '), project: proj, startPt: s0 };
  }, [trackId]);

  return (
    <div className="hud-panel-subtle rounded-lg p-2 pointer-events-none" aria-label="Track minimap">
      <svg width="148" height="148" viewBox="0 0 148 148" className="block">
        <path
          d={pathD}
          fill="none"
          stroke="rgba(15,23,42,0.85)"
          strokeWidth="10"
          strokeLinejoin="round"
        />
        <path
          d={pathD}
          fill="none"
          stroke="rgba(226,232,240,0.68)"
          strokeWidth="4.5"
          strokeLinejoin="round"
        />
        <circle cx={startPt.px} cy={startPt.py} r="3.5" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.5" />
        {cars.map((car) => {
          const { px, py } = project(car.x, car.z);
          return (
            <circle
              key={car.id}
              cx={px}
              cy={py}
              r={car.isLocal ? 5.2 : 3.8}
              fill={car.isLocal ? '#f59e0b' : car.color}
              stroke="#020617"
              strokeWidth={car.isLocal ? 2 : 1.3}
            />
          );
        })}
      </svg>
    </div>
  );
}
