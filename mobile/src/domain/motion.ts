export type Vector = { x: number; y: number; z: number };
export type TiltSample = {
  at: number;
  degrees: number;
  acceleration: number;
  rotationSpeed: number;
  crossTilt: number;
};
export type MotionInput = {
  at: number;
  acceleration: Vector;
  accelerationIncludingGravity: Vector;
  rotationSpeed: number;
};
const deg = (radians: number) => (radians * 180) / Math.PI;
/** Device axes stay in portrait coordinates. With the charging port (-Y)
 * toward the person's left and the screen toward the operator, gravity is +X.
 * A raised left end makes gravity +Y, so positive ATR means left higher.
 * The opposite landscape direction and a flat screen cannot produce readings. */
export function fusedTilt(input: MotionInput): TiltSample | null {
  const a = input.acceleration,
    total = input.accelerationIncludingGravity;
  const g = { x: total.x - a.x, y: total.y - a.y, z: total.z - a.z };
  const length = Math.hypot(g.x, g.y, g.z);
  if (
    ![input.at, input.rotationSpeed, a.x, a.y, a.z, g.x, g.y, g.z].every(
      Number.isFinite,
    ) ||
    length < 8 ||
    length > 11 ||
    g.x <= 0 ||
    Math.abs(g.z) / length > Math.sin(Math.PI / 4)
  )
    return null;
  return {
    at: input.at,
    degrees: deg(Math.atan2(g.y, g.x)),
    crossTilt: deg(Math.asin(Math.max(-1, Math.min(1, g.z / length)))),
    acceleration: Math.hypot(a.x, a.y, a.z),
    rotationSpeed: input.rotationSpeed,
  };
}
export function isOppositeLandscape(input: MotionInput): boolean {
  const a = input.acceleration,
    total = input.accelerationIncludingGravity;
  const g = { x: total.x - a.x, y: total.y - a.y, z: total.z - a.z };
  const length = Math.hypot(g.x, g.y, g.z);
  return (
    [a.x, a.y, a.z, g.x, g.y, g.z].every(Number.isFinite) &&
    length >= 8 &&
    length <= 11 &&
    g.x < -4 &&
    Math.abs(g.z) / length <= Math.sin(Math.PI / 4)
  );
}
export const STABLE_MS = 2000;
export const MIN_STABLE_SAMPLES = 25;
export const READING_RANGE_DEGREES = 5.0;
export const READING_ACCELERATION_CAP = 2.0;
export const READING_ROTATION_SPEED_CAP = 25;
export const CALIBRATION_RANGE_DEGREES = 1.5;
export const CALIBRATION_ACCELERATION_CAP = 0.6;
export const CALIBRATION_ROTATION_SPEED_CAP = 8;
export const ROTATION_SPEED_CAP = READING_ROTATION_SPEED_CAP;
export const CALIBRATION_CROSS_TILT_CAP = 30;
export const READING_CROSS_TILT_CAP = 30;
export const CALIBRATION_ANGLE_CAP = 5;
export const READING_ANGLE_CAP = 45;
export const REPOSITION_CROSS_TILT_THRESHOLD = 35;
export class SteadyCapture {
  private samples: TiltSample[] = [];
  private captured = false;
  reset() {
    this.samples = [];
    this.captured = false;
  }
  update(
    sample: TiltSample | null,
    calibration = false,
  ): {
    progress: number;
    result?: { degrees: number; rangeDegrees: number; stableForMs: number };
  } {
    if (this.captured) return { progress: 1 };
    if (
      !sample ||
      sample.acceleration > (calibration ? CALIBRATION_ACCELERATION_CAP : READING_ACCELERATION_CAP) ||
      sample.rotationSpeed > (calibration ? CALIBRATION_ROTATION_SPEED_CAP : READING_ROTATION_SPEED_CAP) ||
      Math.abs(sample.crossTilt) > (calibration ? CALIBRATION_CROSS_TILT_CAP : READING_CROSS_TILT_CAP) ||
      Math.abs(sample.degrees) > (calibration ? CALIBRATION_ANGLE_CAP : READING_ANGLE_CAP)
    ) {
      this.samples = [];
      return { progress: 0 };
    }
    const last = this.samples.at(-1);
    if (last && (sample.at - last.at > 160 || sample.at <= last.at))
      this.samples = [];
    this.samples.push(sample);
    const rangeCap = calibration ? CALIBRATION_RANGE_DEGREES : READING_RANGE_DEGREES;
    let min = Math.min(...this.samples.map((s) => s.degrees)),
      max = Math.max(...this.samples.map((s) => s.degrees));
    while (this.samples.length > 1 && max - min > rangeCap) {
      this.samples.shift();
      min = Math.min(...this.samples.map((s) => s.degrees));
      max = Math.max(...this.samples.map((s) => s.degrees));
    }
    const elapsed = sample.at - this.samples[0]!.at;
    if (elapsed < STABLE_MS || this.samples.length < MIN_STABLE_SAMPLES)
      return { progress: Math.min(1, elapsed / STABLE_MS) };
    this.captured = true;
    return {
      progress: 1,
      result: {
        degrees:
          this.samples.reduce((sum, s) => sum + s.degrees, 0) /
          this.samples.length,
        rangeDegrees: max - min,
        stableForMs: elapsed,
      },
    };
  }
}
export class RepositionGate {
  private consecutive = 0;
  private moved = false;
  constructor(private readonly previousDegrees: number) {}
  update(sample: TiltSample | null) {
    if (this.moved) return true;
    const moving =
      sample &&
      (Math.abs(sample.degrees - this.previousDegrees) > 12 ||
        Math.abs(sample.crossTilt) > REPOSITION_CROSS_TILT_THRESHOLD);
    this.consecutive = moving ? this.consecutive + 1 : 0;
    if (this.consecutive >= 4) this.moved = true;
    return this.moved;
  }
}
