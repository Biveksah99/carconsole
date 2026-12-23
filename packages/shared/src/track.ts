import { SurfaceType, TrackId } from './types.js';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackSample {
  index: number;
  t: number; // 0..1 normalized progress
  distance: number; // cumulative meters from start line
  point: Vec3;
  tangent: Vec3;
  right: Vec3;
  normal: Vec3;
  halfWidth: number;
  curbWidth: number;
  barrierOffset: number;
  banking: number; // radians
  curvature: number; // signed rad/m approximation
}

export interface TrackQueryResult {
  sampleIndex: number;
  sample: TrackSample;
  signedLateral: number; // + right, - left
  absLateral: number;
  distanceSq: number;
  surface: SurfaceType;
  heightAtPoint: number;
  trackProgress: number; // 0..1
}

export interface TrackDefinition {
  id: TrackId;
  name: string;
  country: string;
  lengthMeters: number;
  checkpointCount: number;
  halfWidth: number;
  curbWidth: number;
  barrierOffset: number;
  samples: TrackSample[];
  gridPositions: Array<{ x: number; y: number; z: number; heading: number }>;
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
}

interface ControlPoint {
  x: number;
  y: number;
  z: number;
  halfWidth?: number;
  banking?: number;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function normalize3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/**
 * Solara Grand Prix Circuit — a fast, flowing closed circuit (~2.4 km)
 * featuring a wide main straight, sweeping elevation climbs, a flowing chicane,
 * a tight hairpin braking zone, and a double-apex final corner.
 */
const SOLARA_CONTROL_POINTS: ControlPoint[] = [
  // Start / Finish straight heading +Z
  { x: 0, y: 0, z: -70, halfWidth: 10.5 },
  { x: 0, y: 0, z: 0, halfWidth: 10.5 },
  { x: 0, y: 0.4, z: 85, halfWidth: 10.5 },
  { x: 0, y: 1.5, z: 165, halfWidth: 10.0 },
  // Turn 1: fast sweeping right climb
  { x: 32, y: 4.0, z: 225, halfWidth: 9.8, banking: -0.04 },
  { x: 96, y: 7.2, z: 245, halfWidth: 9.6, banking: -0.05 },
  { x: 162, y: 9.4, z: 222, halfWidth: 9.5, banking: -0.03 },
  // Turn 2-3: flowing S-chicane over crest
  { x: 195, y: 10.2, z: 168, halfWidth: 9.2 },
  { x: 168, y: 9.0, z: 112, halfWidth: 9.2 },
  { x: 205, y: 7.2, z: 58, halfWidth: 9.4 },
  { x: 268, y: 4.8, z: 32, halfWidth: 9.6 },
  // Back straight heading -Z / slightly outward
  { x: 312, y: 2.8, z: -18, halfWidth: 10.0 },
  { x: 308, y: 1.4, z: -102, halfWidth: 10.0 },
  { x: 274, y: 0.8, z: -178, halfWidth: 9.8 },
  // Heavy braking hairpin at bottom of valley
  { x: 218, y: 0.4, z: -222, halfWidth: 10.2, banking: -0.04 },
  { x: 162, y: 0.8, z: -206, halfWidth: 10.2, banking: -0.04 },
  { x: 148, y: 2.4, z: -148, halfWidth: 9.5 },
  // Technical infield bend
  { x: 102, y: 3.8, z: -116, halfWidth: 9.4 },
  { x: 46, y: 2.6, z: -144, halfWidth: 9.6 },
  // Final fast corner onto main straight
  { x: 8, y: 0.9, z: -158, halfWidth: 10.0, banking: -0.03 },
  { x: -2, y: 0.2, z: -118, halfWidth: 10.5 },
];

function buildTrack(
  id: TrackId,
  name: string,
  country: string,
  controlPoints: ControlPoint[],
  sampleCount = 360,
  checkpointCount = 12
): TrackDefinition {
  const n = controlPoints.length;
  const rawPoints: Array<{ point: Vec3; halfWidth: number; banking: number }> = [];

  for (let i = 0; i < sampleCount; i++) {
    const u = (i / sampleCount) * n;
    const seg = Math.floor(u) % n;
    const localT = u - Math.floor(u);

    const p0 = controlPoints[(seg - 1 + n) % n];
    const p1 = controlPoints[seg];
    const p2 = controlPoints[(seg + 1) % n];
    const p3 = controlPoints[(seg + 2) % n];

    const x = catmullRom(p0.x, p1.x, p2.x, p3.x, localT);
    const y = catmullRom(p0.y, p1.y, p2.y, p3.y, localT);
    const z = catmullRom(p0.z, p1.z, p2.z, p3.z, localT);
    const hw0 = p1.halfWidth ?? 9.5;
    const hw1 = p2.halfWidth ?? 9.5;
    const bk0 = p1.banking ?? 0;
    const bk1 = p2.banking ?? 0;

    rawPoints.push({
      point: { x, y, z },
      halfWidth: hw0 + (hw1 - hw0) * localT,
      banking: bk0 + (bk1 - bk0) * localT,
    });
  }

  // Compute cumulative distance
  const distances: number[] = [0];
  let totalLength = 0;
  for (let i = 1; i <= sampleCount; i++) {
    const a = rawPoints[i - 1].point;
    const b = rawPoints[i % sampleCount].point;
    totalLength += Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (i < sampleCount) distances.push(totalLength);
  }

  const samples: TrackSample[] = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };

  for (let i = 0; i < sampleCount; i++) {
    const prev = rawPoints[(i - 1 + sampleCount) % sampleCount].point;
    const curr = rawPoints[i].point;
    const next = rawPoints[(i + 1) % sampleCount].point;

    const tangent = normalize3({
      x: next.x - prev.x,
      y: next.y - prev.y,
      z: next.z - prev.z,
    });
    const rightFlat = normalize3(cross(tangent, worldUp));
    const banking = rawPoints[i].banking;
    const cosB = Math.cos(banking);
    const sinB = Math.sin(banking);
    const right: Vec3 = {
      x: rightFlat.x * cosB,
      y: sinB,
      z: rightFlat.z * cosB,
    };
    const normal = normalize3(cross(right, tangent));

    // Curvature estimate for visual/AI aids
    const tPrev = normalize3({ x: curr.x - prev.x, y: 0, z: curr.z - prev.z });
    const tNext = normalize3({ x: next.x - curr.x, y: 0, z: next.z - curr.z });
    const crossY = tPrev.x * tNext.z - tPrev.z * tNext.x;
    const ds = Math.hypot(next.x - curr.x, next.z - curr.z) || 1;
    const curvature = crossY / ds;

    const halfWidth = rawPoints[i].halfWidth;
    const curbWidth = 1.35;
    const barrierOffset = halfWidth + 7.2;

    if (curr.x < minX) minX = curr.x;
    if (curr.x > maxX) maxX = curr.x;
    if (curr.z < minZ) minZ = curr.z;
    if (curr.z > maxZ) maxZ = curr.z;

    samples.push({
      index: i,
      t: distances[i] / totalLength,
      distance: distances[i],
      point: curr,
      tangent,
      right,
      normal,
      halfWidth,
      curbWidth,
      barrierOffset,
      banking,
      curvature,
    });
  }

  // Build 7 staggered starting grid slots just behind the start/finish line (t=0)
  // Using index 0 as the start line (around z = -70, heading +Z). Wait: let's place start line at sample near z=0!
  // Actually let's shift samples so index 0 is right at the main straight near z=0, x=0.
  let startLineIdx = 0;
  let bestDist = Infinity;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i];
    if (s.tangent.z > 0.9 && Math.abs(s.point.x) < 5) {
      const d = Math.abs(s.point.z - 0);
      if (d < bestDist) {
        bestDist = d;
        startLineIdx = i;
      }
    }
  }

  const rotated: TrackSample[] = [];
  let rotatedDist = 0;
  for (let i = 0; i < samples.length; i++) {
    const src = samples[(startLineIdx + i) % samples.length];
    if (i > 0) {
      const prev = rotated[i - 1].point;
      rotatedDist += Math.hypot(src.point.x - prev.x, src.point.y - prev.y, src.point.z - prev.z);
    }
    rotated.push({
      ...src,
      index: i,
      distance: rotatedDist,
      t: rotatedDist / totalLength,
    });
  }

  // Build 7-car staggered 2-by-2 grid slots behind start line
  const gridPositions: TrackDefinition['gridPositions'] = [];
  for (let slot = 0; slot < 7; slot++) {
    const row = Math.floor(slot / 2);
    const col = slot % 2 === 0 ? -1 : 1;
    const distBehind = 8 + row * 9.5;
    const offsetSample = getSampleAtDistance(rotated, totalLength - distBehind, totalLength);
    const lateral = col * 3.1;
    gridPositions.push({
      x: offsetSample.point.x + offsetSample.right.x * lateral,
      y: offsetSample.point.y + offsetSample.right.y * lateral,
      z: offsetSample.point.z + offsetSample.right.z * lateral,
      heading: Math.atan2(offsetSample.tangent.x, offsetSample.tangent.z),
    });
  }

  return {
    id,
    name,
    country,
    lengthMeters: Math.round(totalLength),
    checkpointCount,
    halfWidth: 9.8,
    curbWidth: 1.35,
    barrierOffset: 17.0,
    samples: rotated,
    gridPositions,
    bounds: { minX: minX - 40, maxX: maxX + 40, minZ: minZ - 40, maxZ: maxZ + 40 },
  };
}

function getSampleAtDistance(samples: TrackSample[], dist: number, totalLength: number): TrackSample {
  const wrapped = ((dist % totalLength) + totalLength) % totalLength;
  for (let i = 0; i < samples.length; i++) {
    if (samples[i].distance >= wrapped) return samples[i];
  }
  return samples[0];
}

const SOLARA_GP = buildTrack('solara-gp', 'Solara Grand Prix', 'Riviera Coast', SOLARA_CONTROL_POINTS, 360, 12);

export const TRACKS: Record<TrackId, TrackDefinition> = {
  'solara-gp': SOLARA_GP,
};

export const TRACK_LIST: TrackDefinition[] = [SOLARA_GP];

export function getTrack(id: TrackId): TrackDefinition {
  return TRACKS[id] ?? SOLARA_GP;
}

/**
 * Finds the closest sample on the track spline to (x, z), returning lateral offset,
 * surface type, elevation height, and normalized track progress.
 */
export function queryTrack(track: TrackDefinition, x: number, z: number, hintIndex?: number): TrackQueryResult {
  const samples = track.samples;
  const n = samples.length;

  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < n) {
    const window = 18;
    for (let offset = -window; offset <= window; offset++) {
      const idx = (hintIndex + offset + n) % n;
      const p = samples[idx].point;
      const dx = x - p.x;
      const dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = idx;
      }
    }
    // If car somehow jumped far away, do full scan
    if (bestDistSq > 45 * 45) {
      bestDistSq = Infinity;
      for (let i = 0; i < n; i++) {
        const p = samples[i].point;
        const dx = x - p.x;
        const dz = z - p.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestIdx = i;
        }
      }
    }
  } else {
    for (let i = 0; i < n; i++) {
      const p = samples[i].point;
      const dx = x - p.x;
      const dz = z - p.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestIdx = i;
      }
    }
  }

  const sample = samples[bestIdx];
  const dx = x - sample.point.x;
  const dz = z - sample.point.z;
  const signedLateral = dx * sample.right.x + dz * sample.right.z;
  const absLateral = Math.abs(signedLateral);

  let surface: SurfaceType = 'asphalt';
  if (absLateral <= sample.halfWidth) {
    surface = 'asphalt';
  } else if (absLateral <= sample.halfWidth + sample.curbWidth) {
    surface = 'curb';
  } else if (absLateral <= sample.halfWidth + sample.curbWidth + 2.6) {
    surface = 'gravel';
  } else {
    surface = 'grass';
  }

  const heightAtPoint = sample.point.y + Math.sin(sample.banking) * signedLateral;

  return {
    sampleIndex: bestIdx,
    sample,
    signedLateral,
    absLateral,
    distanceSq: bestDistSq,
    surface,
    heightAtPoint,
    trackProgress: sample.t,
  };
}

export function getResetTransform(track: TrackDefinition, sampleIndex: number): { x: number; y: number; z: number; heading: number } {
  const s = track.samples[((sampleIndex % track.samples.length) + track.samples.length) % track.samples.length];
  return {
    x: s.point.x,
    y: s.point.y,
    z: s.point.z,
    heading: Math.atan2(s.tangent.x, s.tangent.z),
  };
}
