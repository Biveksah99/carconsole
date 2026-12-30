import { SkillType, SurfaceType, TrackId, TrackObstacle, TrackPickup } from './types.js';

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
  obstacles: TrackObstacle[];
  pickups: TrackPickup[];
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
 * Solara Grand Prix Circuit — expanded ~4.2 km high-speed coastal circuit
 * featuring a long nitro main straight, sweeping cliffside climb, dangerous
 * blind-crest S-chicane, ultra-tight hairpin braking zone, downhill corkscrew,
 * and technical infield bends lined with risk/reward obstacles & skill pickups.
 */
const SOLARA_CONTROL_POINTS: ControlPoint[] = [
  // Long Start / Finish nitro straight heading +Z
  { x: 0, y: 0, z: -110, halfWidth: 11.2 },
  { x: 0, y: 0, z: 0, halfWidth: 11.2 },
  { x: 0, y: 0.4, z: 130, halfWidth: 11.0 },
  { x: 0, y: 1.8, z: 265, halfWidth: 10.6 },
  // Turn 1: fast banked climbing sweeper
  { x: 52, y: 5.5, z: 365, halfWidth: 10.2, banking: -0.05 },
  { x: 155, y: 11.2, z: 405, halfWidth: 9.8, banking: -0.06 },
  { x: 268, y: 15.8, z: 365, halfWidth: 9.5, banking: -0.04 },
  // Dangerous blind-crest S-chicane
  { x: 325, y: 18.0, z: 270, halfWidth: 9.0 },
  { x: 268, y: 16.4, z: 175, halfWidth: 9.0 },
  { x: 345, y: 12.8, z: 92, halfWidth: 9.4 },
  { x: 445, y: 8.6, z: 58, halfWidth: 9.8, banking: -0.04 },
  // High-speed coastal back straight
  { x: 520, y: 4.5, z: -25, halfWidth: 10.6 },
  { x: 530, y: 2.2, z: -165, halfWidth: 10.6 },
  { x: 485, y: 1.0, z: -295, halfWidth: 10.0 },
  // Tight hairpin braking zone at sea level
  { x: 392, y: 0.3, z: -368, halfWidth: 10.4, banking: -0.05 },
  { x: 295, y: 0.8, z: -340, halfWidth: 10.4, banking: -0.05 },
  { x: 270, y: 3.6, z: -242, halfWidth: 9.4 },
  // Technical downhill corkscrew complex
  { x: 205, y: 7.5, z: -195, halfWidth: 9.0 },
  { x: 138, y: 6.2, z: -262, halfWidth: 9.2 },
  { x: 70, y: 3.2, z: -288, halfWidth: 9.6 },
  // Fast final double-apex bend onto main straight
  { x: 12, y: 1.1, z: -248, halfWidth: 10.4, banking: -0.04 },
  { x: -4, y: 0.2, z: -178, halfWidth: 11.0 },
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

  // Place deterministic obstacles (roadwork chicanes & slalom bollards) for engaging risk/reward
  const obstacles: TrackObstacle[] = [];
  const obstacleSpecs: Array<{ t: number; lateralRatio: number; kind: TrackObstacle['kind']; radius: number; halfW: number; halfL: number }> = [
    // Main straight slalom bollards (far enough from start grid)
    { t: 0.08, lateralRatio: -0.52, kind: 'bollard', radius: 0.75, halfW: 0.6, halfL: 0.6 },
    { t: 0.09, lateralRatio: 0.52, kind: 'bollard', radius: 0.75, halfW: 0.6, halfL: 0.6 },
    // Chicane apex guard blocks
    { t: 0.24, lateralRatio: 0.34, kind: 'chicane_block', radius: 1.5, halfW: 1.8, halfL: 0.7 },
    { t: 0.31, lateralRatio: -0.34, kind: 'chicane_block', radius: 1.5, halfW: 1.8, halfL: 0.7 },
    // Back straight roadwork chicane barriers
    { t: 0.48, lateralRatio: -0.38, kind: 'barrier', radius: 1.7, halfW: 2.1, halfL: 0.75 },
    { t: 0.51, lateralRatio: 0.38, kind: 'barrier', radius: 1.7, halfW: 2.1, halfL: 0.75 },
    { t: 0.54, lateralRatio: 0.0, kind: 'bollard', radius: 0.8, halfW: 0.7, halfL: 0.7 },
    // Hairpin exit caution bollards
    { t: 0.68, lateralRatio: 0.48, kind: 'bollard', radius: 0.8, halfW: 0.7, halfL: 0.7 },
    // Corkscrew challenge block
    { t: 0.80, lateralRatio: -0.32, kind: 'chicane_block', radius: 1.5, halfW: 1.8, halfL: 0.7 },
    { t: 0.86, lateralRatio: 0.36, kind: 'barrier', radius: 1.65, halfW: 2.0, halfL: 0.75 },
  ];
  obstacleSpecs.forEach((spec, idx) => {
    const s = getSampleAtDistance(rotated, spec.t * totalLength, totalLength);
    const lat = spec.lateralRatio * s.halfWidth;
    obstacles.push({
      id: `obs-${idx}`,
      kind: spec.kind,
      x: s.point.x + s.right.x * lat,
      y: s.point.y + s.right.y * lat,
      z: s.point.z + s.right.z * lat,
      heading: Math.atan2(s.tangent.x, s.tangent.z),
      radius: spec.radius,
      halfWidth: spec.halfW,
      halfLength: spec.halfL,
    });
  });

  // Place glowing Skill / Power-Up Pickups (4-6s duration!) along risk/reward racing lines
  const pickups: TrackPickup[] = [];
  const skillMeta: Record<SkillType, { durationMs: number; label: string }> = {
    turbo: { durationMs: 5000, label: 'TURBO SURGE' },
    grip: { durationMs: 6000, label: 'SUPER GRIP' },
    shield: { durationMs: 5000, label: 'SHIELD' },
    cooldown: { durationMs: 4000, label: 'NITRO REFILL' },
  };
  const pickupSpecs: Array<{ t: number; lateralRatio: number; skill: SkillType }> = [
    { t: 0.055, lateralRatio: 0.0, skill: 'turbo' },
    { t: 0.145, lateralRatio: -0.35, skill: 'grip' },
    { t: 0.22, lateralRatio: -0.4, skill: 'shield' },
    { t: 0.34, lateralRatio: 0.3, skill: 'cooldown' },
    { t: 0.43, lateralRatio: 0.0, skill: 'turbo' },
    { t: 0.56, lateralRatio: -0.4, skill: 'shield' },
    { t: 0.64, lateralRatio: 0.25, skill: 'grip' },
    { t: 0.74, lateralRatio: -0.25, skill: 'cooldown' },
    { t: 0.83, lateralRatio: 0.4, skill: 'turbo' },
    { t: 0.92, lateralRatio: 0.0, skill: 'grip' },
  ];
  pickupSpecs.forEach((spec, idx) => {
    const s = getSampleAtDistance(rotated, spec.t * totalLength, totalLength);
    const lat = spec.lateralRatio * s.halfWidth;
    const meta = skillMeta[spec.skill];
    pickups.push({
      id: `pickup-${idx}`,
      skill: spec.skill,
      x: s.point.x + s.right.x * lat,
      y: s.point.y + s.right.y * lat + 1.05,
      z: s.point.z + s.right.z * lat,
      radius: 2.8,
      durationMs: meta.durationMs,
      label: meta.label,
    });
  });

  return {
    id,
    name,
    country,
    lengthMeters: Math.round(totalLength),
    checkpointCount,
    halfWidth: 10.2,
    curbWidth: 1.45,
    barrierOffset: 17.8,
    samples: rotated,
    gridPositions,
    obstacles,
    pickups,
    bounds: { minX: minX - 60, maxX: maxX + 60, minZ: minZ - 60, maxZ: maxZ + 60 },
  };
}

function getSampleAtDistance(samples: TrackSample[], dist: number, totalLength: number): TrackSample {
  const wrapped = ((dist % totalLength) + totalLength) % totalLength;
  for (let i = 0; i < samples.length; i++) {
    if (samples[i].distance >= wrapped) return samples[i];
  }
  return samples[0];
}

const SOLARA_GP = buildTrack('solara-gp', 'Solara Grand Prix', 'Riviera Coast', SOLARA_CONTROL_POINTS, 520, 14);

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
