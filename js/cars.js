// Car database. SI units. Torque curve = [rpm, fraction of peakTorque].
// sound.pitch/rough drive the synthesised engine; sound.rec = pitch multiplier of the recorded engine (assets/audio), 0 = synth only.
// Lengths are measured along the car; "fw" is the fraction of weight on the front axle.
const BITURBO = [[800, 0.35], [1500, 0.78], [1900, 1], [5400, 1], [6000, 0.97], [6600, 0.9], [7000, 0.8], [7400, 0.55]];

export const CARS = [
  {
    id: 'm5', brand: 'BMW', name: 'M5 Competition', tag: 'F90',
    mass: 1985, wheelbase: 2.98, ovF: 0.92, ovR: 1.07, width: 1.90, track: 1.62, fw: 0.52, cgH: 0.54, wheelR: 0.355,
    cd: 0.33, area: 2.35, cl: 0.09,
    peakTorque: 750, torque: BITURBO, idle: 800, redline: 7000, cylinders: 8, launchRpm: 3200,
    gears: [5.00, 3.20, 2.14, 1.72, 1.31, 1.00, 0.82, 0.64], final: 3.15, reverse: 3.4,
    driveFront: 0.30, gripF: 1.07, gripR: 1.10, maxKph: 305, hp: 625, zeroTo100: 3.3,
    shape: { beltY: 0.98, hoodY: 0.99, noseY: 0.66, tailY: 0.97, wf: 1.17, rf: 0.50, rr: -0.80, bf: -1.42, roofY: 1.42, spoiler: 'lip' },
    colors: [0x1c4fa8, 0x15171a, 0xe9ecef, 0xa6171d, 0x5d636b, 0x1d5a3a],
    badge: 'bmw', grille: 'kidney', sound: { pitch: 1.0, rough: 1.0, rec: 1.0 }, model: 'assets/cars/m5.glb',
  },
  {
    id: 'm3', brand: 'BMW', name: 'M3 Competition', tag: 'G80',
    mass: 1730, wheelbase: 2.857, ovF: 0.88, ovR: 1.04, width: 1.90, track: 1.60, fw: 0.52, cgH: 0.52, wheelR: 0.340,
    cd: 0.34, area: 2.28, cl: 0.12,
    peakTorque: 650, torque: BITURBO, idle: 850, redline: 7200, cylinders: 6, launchRpm: 3000,
    gears: [5.00, 3.20, 2.14, 1.72, 1.31, 1.00, 0.82, 0.64], final: 3.15, reverse: 3.4,
    driveFront: 0, gripF: 1.08, gripR: 1.12, maxKph: 290, hp: 510, zeroTo100: 3.9,
    shape: { beltY: 0.95, hoodY: 0.96, noseY: 0.64, tailY: 0.95, wf: 1.10, rf: 0.45, rr: -0.75, bf: -1.35, roofY: 1.40, spoiler: 'lip' },
    colors: [0xf0b323, 0x0f3f8f, 0x151618, 0xd7dadd, 0x2f8f5b, 0xb5181e],
    badge: 'bmw', grille: 'kidney', sound: { pitch: 1.35, rough: 0.8, rec: 1.0 },
  },
  {
    id: 'e63', brand: 'Mercedes-AMG', name: 'E 63 S 4MATIC+', tag: 'W213',
    mass: 2085, wheelbase: 2.939, ovF: 0.92, ovR: 1.06, width: 1.91, track: 1.63, fw: 0.54, cgH: 0.55, wheelR: 0.345,
    cd: 0.31, area: 2.32, cl: 0.08,
    peakTorque: 850, torque: BITURBO, idle: 800, redline: 6500, cylinders: 8, launchRpm: 3200,
    gears: [5.35, 3.24, 2.25, 1.64, 1.21, 1.00, 0.86, 0.72, 0.60], final: 3.27, reverse: 4.0,
    driveFront: 0.35, gripF: 1.06, gripR: 1.09, maxKph: 300, hp: 612, zeroTo100: 3.4,
    shape: { beltY: 0.98, hoodY: 0.99, noseY: 0.66, tailY: 0.98, wf: 1.15, rf: 0.45, rr: -0.85, bf: -1.45, roofY: 1.44, spoiler: 'lip' },
    colors: [0x8a8f96, 0x101113, 0xe8eaec, 0x1a2c52, 0x7a1c22, 0x2c4a3a],
    badge: 'mb', grille: 'amg', sound: { pitch: 0.92, rough: 1.2, rec: 0.92 },
  },
  {
    id: 'gt', brand: 'Mercedes-AMG', name: 'GT R', tag: 'C190',
    mass: 1630, wheelbase: 2.630, ovF: 0.99, ovR: 0.95, width: 1.94, track: 1.65, fw: 0.47, cgH: 0.48, wheelR: 0.350,
    cd: 0.36, area: 2.00, cl: 0.16,
    peakTorque: 700, torque: BITURBO, idle: 850, redline: 7100, cylinders: 8, launchRpm: 3400,
    gears: [3.16, 2.17, 1.64, 1.28, 1.00, 0.84, 0.69], final: 3.67, reverse: 3.0,
    driveFront: 0, gripF: 1.10, gripR: 1.13, maxKph: 318, hp: 585, zeroTo100: 3.6,
    shape: { beltY: 0.90, hoodY: 0.88, noseY: 0.58, tailY: 0.93, wf: 0.70, rf: 0.08, rr: -0.72, bf: -1.28, roofY: 1.28, spoiler: 'wing' },
    colors: [0x78b82a, 0xd2d5d8, 0x14151a, 0xc23a14, 0x4b5057, 0x1a4d9c],
    badge: 'mb', grille: 'amg', sound: { pitch: 0.9, rough: 1.5, rec: 0.95 },
  },
];

export const carById = (id) => CARS.find((c) => c.id === id) || CARS[0];
export const carLength = (c) => c.wheelbase + c.ovF + c.ovR;
