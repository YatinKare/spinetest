import { test } from "node:test";
import assert from "node:assert/strict";
import { isComplete, migrateAssessment, regions } from "../src/domain/assessment";
const reading = (region: string, degrees: number) => ({ region, degrees, calibrationDegrees: 0.1, stableForMs: 2000, rangeDegrees: 0.3, capturedAt: "2026-12-04T12:00:00Z" });
const legacy = <T extends object>(rotation: T) => ({ schemaVersion: 1, id: "1-test", rotation, photo: { filename: "1-test.jpg", points: [] } });
test("migrates three regions to two signed zones, retaining the larger thoracic observation", () => {
  const input = legacy({ upperThoracic: reading("upperThoracic", -9), mainThoracic: reading("mainThoracic", 5), lumbar: reading("lumbar", 3) });
  const result = migrateAssessment(input);
  assert.equal(result.schemaVersion, 2);
  assert.deepEqual(regions, ["thoracic", "lumbar"]);
  assert.deepEqual(Object.keys(result.rotation), regions);
  assert.deepEqual(result.rotation.thoracic, { ...input.rotation.upperThoracic, region: "thoracic" });
  assert.equal(result.rotation.lumbar, input.rotation.lumbar);
  assert.equal(result.photo, input.photo);
  assert.equal(isComplete(result), true);
  assert.equal(input.schemaVersion, 1);
  assert.deepEqual(migrateAssessment(result), result);
});
test("partial and photo-only sessions remain partial without invented readings", () => {
  for (const key of ["upperThoracic", "mainThoracic"]) {
    const result = migrateAssessment(legacy({ [key]: reading(key, 0) }));
    assert.equal(result.rotation.thoracic?.degrees, 0);
    assert.equal(isComplete(result), false);
  }
  assert.deepEqual(migrateAssessment(legacy({})).rotation, {});
  assert.equal(migrateAssessment(legacy({ lumbar: reading("lumbar", -2) })).rotation.thoracic, undefined);
});
test("unknown versions, malformed and mismatched readings are rejected", () => {
  for (const value of [null, { ...legacy({}), schemaVersion: 3 }, legacy({ mainThoracic: reading("lumbar", 1) }), legacy({ lumbar: reading("lumbar", NaN) }), legacy({ bogus: reading("bogus", 1) })]) assert.throws(() => migrateAssessment(value));
});
