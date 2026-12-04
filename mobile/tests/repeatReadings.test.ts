import { test } from "node:test";
import assert from "node:assert/strict";
import { combineReadings } from "../src/domain/repeatReadings";
import type { RotationReading } from "../src/domain/assessment";
const reading = (degrees: number): RotationReading => ({ region: "thoracic", degrees, capturedAt: "2026-12-04T12:00:00Z", calibrationDegrees: 0.2, stableForMs: 2000, rangeDegrees: 0.5 });
const combine = (...values: number[]) => combineReadings(values.map(reading));
test("three close signed readings keep all three, including zero", () => {
  assert.equal(combine(0, 1, -1)?.degrees, 0);
  assert.equal(combine(-8, -7, -6)?.degrees, -7);
  assert.equal(combine(4, 5, 6)?.degrees, 5);
});
test("an isolated high or low outlier is discarded in any capture order", () => {
  for (const values of [[5, 5.5, 16], [16, 5, 5.5], [5.5, 16, 5], [-16, -5, -5.5], [-5, -16, -5.5]]) {
    assert.equal(combine(...values)?.degrees, values[0]! < 0 ? -5.25 : 5.25);
  }
});
test("widely separated or ambiguous sets require retry without a result", () => {
  for (const values of [[0, 7, 14], [-5, 0, 5], [0, 2, 4], [0, 1.5, 3], [1, 2], [NaN, 2, 2], [Infinity, 2, 2]]) assert.equal(combine(...values), null);
  assert.equal(combineReadings([reading(1), { ...reading(1), region: "lumbar" }, reading(1)]), null);
});
test("combination preserves calibration and capture metadata, without mutating input", () => {
  const input = [reading(8), reading(2), reading(2.5)];
  const original = structuredClone(input);
  const result = combineReadings(input)!;
  assert.deepEqual(input, original);
  assert.equal(result.calibrationDegrees, 0.2);
  assert.equal(result.stableForMs, 2000);
  assert.equal(result.rangeDegrees, 0.5);
});
