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
    g.z >= 0
  )
    return null;
  return {
    at: input.at,
    degrees: deg(Math.atan2(-g.y, -g.z)),
    crossTilt: deg(Math.asin(Math.max(-1, Math.min(1, g.x / length)))),
    acceleration: Math.hypot(a.x, a.y, a.z),
    rotationSpeed: input.rotationSpeed,
  };
}
export const STABLE_MS = 2000;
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
      sample.acceleration > 0.2 ||
      sample.rotationSpeed > 2 ||
      Math.abs(sample.crossTilt) > (calibration ? 5 : 12) ||
      Math.abs(sample.degrees) > (calibration ? 5 : 45)
    ) {
      this.samples = [];
      return { progress: 0 };
    }
    const last = this.samples.at(-1);
    if (last && (sample.at - last.at > 160 || sample.at <= last.at))
      this.samples = [];
    this.samples.push(sample);
    const values = this.samples.map((s) => s.degrees);
    let min = Math.min(...values),
      max = Math.max(...values);
    if (max - min > 0.8) {
      this.samples = [sample];
      min = max = sample.degrees;
    }
    const elapsed = sample.at - this.samples[0]!.at;
    if (elapsed < STABLE_MS || this.samples.length < 25)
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
        Math.abs(sample.crossTilt) > 25);
    this.consecutive = moving ? this.consecutive + 1 : 0;
    if (this.consecutive >= 4) this.moved = true;
    return this.moved;
  }
}
