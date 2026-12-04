import { test } from "node:test";
import assert from "node:assert/strict";
import { reportHtml } from "../src/domain/report";
import { analyzeStanding } from "../src/domain/geometry";
import type { Assessment, Landmarks } from "../src/domain/assessment";
const points: Landmarks = [
  { x: 500, y: 200 },
  { x: 530, y: 600 },
  { x: 500, y: 1000 },
  { x: 300, y: 500 },
  { x: 700, y: 540 },
];
function assessment(): Assessment {
  const result = analyzeStanding(points, { width: 1000, height: 1600 });
  assert.ok(result.valid);
  return {
    schemaVersion: 2,
    id: "100000-test",
    createdAt: "2026-01-01T12:00:00Z",
    photo: {
      filename: "100000-test.jpg",
      width: 1000,
      height: 1600,
      points,
      metrics: result.metrics,
    },
    rotation: {},
  };
}
test("photo-only report uses real geometry and explicitly labels every missing region", () => {
  const html = reportHtml(assessment());
  assert.equal((html.match(/Not recorded/g) ?? []).length, 2);
  assert.ok(html.includes("3.8%"));
  assert.ok(html.includes("+5.0%"));
  assert.ok(html.includes("trunk rotation incomplete"));
  assert.ok(html.includes("No Cobb angle is estimated"));
});
test("report keeps recorded signed degrees separate from photo percentages", () => {
  const value = assessment();
  value.rotation.thoracic = {
    region: "thoracic",
    degrees: -7.4,
    capturedAt: value.createdAt,
    calibrationDegrees: 0.2,
    stableForMs: 2000,
    rangeDegrees: 0.3,
  };
  const html = reportHtml(value);
  assert.ok(html.includes("-7.4°"));
  assert.equal((html.match(/Not recorded/g) ?? []).length, 1);
  assert.ok(html.includes("25.0%"));
  assert.ok(!html.includes("two trunk-rotation zones recorded"));
});

test("two-zone completion and prominence labels are present in English and Korean reports", () => {
  const value = assessment();
  for (const region of ["thoracic", "lumbar"] as const) value.rotation[region] = { region, degrees: 2, capturedAt: value.createdAt, calibrationDegrees: 0, stableForMs: 2000, rangeDegrees: 0.2 };
  const en = reportHtml(value, "en"), ko = reportHtml(value, "ko");
  assert.ok(en.includes("two trunk-rotation zones recorded"));
  assert.ok(en.includes("Thoracic (T1–T12)"));
  assert.ok(en.includes("most prominent rib hump"));
  assert.ok(en.includes("most prominent lumbar muscle prominence"));
  assert.ok(ko.includes("흉추 (T1–T12)"));
  assert.ok(ko.includes("가장 돌출된 곳"));
  assert.equal((en.match(/Not recorded/g) ?? []).length, 0);
});
