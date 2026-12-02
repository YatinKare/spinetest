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
    schemaVersion: 1,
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
  assert.equal((html.match(/Not recorded/g) ?? []).length, 3);
  assert.ok(html.includes("3.8%"));
  assert.ok(html.includes("+5.0%"));
  assert.ok(html.includes("trunk rotation incomplete"));
  assert.ok(html.includes("No Cobb angle is estimated"));
});
test("report keeps recorded signed degrees separate from photo percentages", () => {
  const value = assessment();
  value.rotation.upperThoracic = {
    region: "upperThoracic",
    degrees: -7.4,
    capturedAt: value.createdAt,
    calibrationDegrees: 0.2,
    stableForMs: 2000,
    rangeDegrees: 0.3,
  };
  const html = reportHtml(value);
  assert.ok(html.includes("-7.4°"));
  assert.equal((html.match(/Not recorded/g) ?? []).length, 2);
  assert.ok(html.includes("25.0%"));
  assert.ok(!html.includes("three trunk-rotation readings recorded"));
});
