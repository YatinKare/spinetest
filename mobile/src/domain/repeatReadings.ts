import type { RotationReading } from "./assessment";

export const READINGS_PER_ZONE = 3;
// Internal consistency tolerance in degrees; this is not a clinical threshold.
export const REPEAT_TOLERANCE_DEGREES = 2;

/** Keep all three when close; otherwise retain only an isolated close pair.
 * Tied/ambiguous pairs and sets with no close pair require a fresh set. */
export function combineReadings(readings: readonly RotationReading[]): RotationReading | null {
  if (readings.length !== READINGS_PER_ZONE || readings.some((r) =>
    r.region !== readings[0]!.region || !Number.isFinite(r.degrees))) return null;
  const ordered = [...readings].sort((a, b) => a.degrees - b.degrees);
  const [a, b, c] = ordered as [RotationReading, RotationReading, RotationReading];
  let kept = ordered;
  if (c.degrees - a.degrees > REPEAT_TOLERANCE_DEGREES) {
    const ab = b.degrees - a.degrees, bc = c.degrees - b.degrees;
    if (ab <= REPEAT_TOLERANCE_DEGREES && bc > REPEAT_TOLERANCE_DEGREES) kept = [a, b];
    else if (bc <= REPEAT_TOLERANCE_DEGREES && ab > REPEAT_TOLERANCE_DEGREES) kept = [b, c];
    else return null;
  }
  return {
    ...readings[2]!,
    degrees: kept.reduce((sum, r) => sum + r.degrees, 0) / kept.length,
    stableForMs: Math.min(...kept.map((r) => r.stableForMs)),
    rangeDegrees: Math.max(...kept.map((r) => r.rangeDegrees)),
  };
}
