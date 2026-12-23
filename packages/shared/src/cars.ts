import { CarColorOption, CarId, CarSpec, DrivingAssists, HandlingPreset } from './types.js';

export const CAR_COLORS: CarColorOption[] = [
  { id: 'corsa-red', name: 'Corsa Red', hex: '#d9262e', accentHex: '#ff6b6b', metallic: 0.72, roughness: 0.22 },
  { id: 'monaco-blue', name: 'Monaco Blue', hex: '#1e63d6', accentHex: '#60a5fa', metallic: 0.78, roughness: 0.2 },
  { id: 'solar-gold', name: 'Solar Gold', hex: '#e5a00d', accentHex: '#fde047', metallic: 0.82, roughness: 0.22 },
  { id: 'emerald-gt', name: 'British Emerald', hex: '#14805e', accentHex: '#34d399', metallic: 0.75, roughness: 0.24 },
  { id: 'alpine-white', name: 'Alpine Pearl', hex: '#e8edf2', accentHex: '#94a3b8', metallic: 0.45, roughness: 0.2 },
  { id: 'graphite-silver', name: 'Titanium Silver', hex: '#8b95a5', accentHex: '#cbd5e1', metallic: 0.88, roughness: 0.18 },
  { id: 'papaya-orange', name: 'Papaya Spark', hex: '#f06418', accentHex: '#fb923c', metallic: 0.76, roughness: 0.2 },
  { id: 'violet-carbon', name: 'Ultraviolet', hex: '#6d39c9', accentHex: '#a78bfa', metallic: 0.8, roughness: 0.22 },
];

export const CAR_SPECS: Record<CarId, CarSpec> = {
  'apex-coupe': {
    id: 'apex-coupe',
    name: 'Veloce GT-S',
    category: 'Lightweight Coupe',
    tagline: 'Razor-sharp cornering and agile weight transfer.',
    drivetrain: 'RWD',
    massKg: 1240,
    enginePowerHp: 465,
    peakTorqueNm: 510,
    topSpeedKmh: 268,
    maxSteerAngleRad: 0.56,
    steerResponse: 6.4,
    tireGrip: 1.18,
    brakeForce: 1.18,
    dragCoeff: 0.31,
    rollingResistance: 0.015,
    gearRatios: [3.4, 2.35, 1.72, 1.32, 1.04, 0.86],
    finalDrive: 3.7,
    redlineRpm: 8200,
    idleRpm: 1100,
    wheelbaseM: 2.55,
    trackWidthM: 1.62,
    lengthM: 4.35,
    widthM: 1.88,
    heightM: 1.24,
    ratings: { speed: 78, acceleration: 82, handling: 94, braking: 90 },
  },
  'gt-thunder': {
    id: 'gt-thunder',
    name: 'Barracuda V8',
    category: 'Muscle GT',
    tagline: 'Brutal straight-line torque with playful power slides.',
    drivetrain: 'RWD',
    massKg: 1580,
    enginePowerHp: 640,
    peakTorqueNm: 760,
    topSpeedKmh: 292,
    maxSteerAngleRad: 0.5,
    steerResponse: 5.1,
    tireGrip: 1.06,
    brakeForce: 1.05,
    dragCoeff: 0.34,
    rollingResistance: 0.016,
    gearRatios: [3.2, 2.15, 1.56, 1.2, 0.96, 0.78],
    finalDrive: 3.45,
    redlineRpm: 7200,
    idleRpm: 950,
    wheelbaseM: 2.74,
    trackWidthM: 1.7,
    lengthM: 4.72,
    widthM: 1.98,
    heightM: 1.32,
    ratings: { speed: 94, acceleration: 88, handling: 76, braking: 80 },
  },
  'stratos-rs': {
    id: 'stratos-rs',
    name: 'Stratos RS',
    category: 'Modern Supercar',
    tagline: 'All-wheel traction, balanced aero, relentless pace.',
    drivetrain: 'AWD',
    massKg: 1410,
    enginePowerHp: 585,
    peakTorqueNm: 640,
    topSpeedKmh: 286,
    maxSteerAngleRad: 0.53,
    steerResponse: 5.8,
    tireGrip: 1.22,
    brakeForce: 1.22,
    dragCoeff: 0.29,
    rollingResistance: 0.014,
    gearRatios: [3.55, 2.4, 1.75, 1.34, 1.05, 0.84],
    finalDrive: 3.6,
    redlineRpm: 8600,
    idleRpm: 1150,
    wheelbaseM: 2.66,
    trackWidthM: 1.74,
    lengthM: 4.56,
    widthM: 2.02,
    heightM: 1.17,
    ratings: { speed: 90, acceleration: 92, handling: 88, braking: 92 },
  },
};

export const CAR_LIST: CarSpec[] = [
  CAR_SPECS['stratos-rs'],
  CAR_SPECS['apex-coupe'],
  CAR_SPECS['gt-thunder'],
];

export function getCarSpec(id: CarId): CarSpec {
  return CAR_SPECS[id] ?? CAR_SPECS['stratos-rs'];
}

export function getCarColor(id: string): CarColorOption {
  return CAR_COLORS.find((c) => c.id === id) ?? CAR_COLORS[0];
}

export function getDefaultAssistsForPreset(preset: HandlingPreset): DrivingAssists {
  switch (preset) {
    case 'casual':
      return {
        steeringAssist: true,
        tractionControl: true,
        abs: true,
        stabilityAssist: true,
        transmission: 'auto',
      };
    case 'sport':
      return {
        steeringAssist: false,
        tractionControl: true,
        abs: true,
        stabilityAssist: true,
        transmission: 'auto',
      };
    case 'simulation':
      return {
        steeringAssist: false,
        tractionControl: false,
        abs: false,
        stabilityAssist: false,
        transmission: 'manual',
      };
  }
}
