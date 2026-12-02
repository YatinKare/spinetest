import { test } from "node:test";
import assert from "node:assert/strict";
import {
  analyzeStanding,
  constrainPan,
  imageToScreen,
  screenToImage,
} from "../src/domain/geometry";
import type { Point } from "../src/domain/assessment";

const size = { width: 1000, height: 1600 };
const points: Point[] = [
  { x: 500, y: 200 },
  { x: 530, y: 600 },
  { x: 500, y: 1000 },
  { x: 300, y: 500 },
  { x: 700, y: 540 },
];
test("known geometry preserves units, sign and bilateral distances", () => {
  const result = analyzeStanding(points, size);
  assert.equal(result.valid, true);
  if (!result.valid) return;
  assert.deepEqual(result.metrics, {
    lowerBackOffset: 0,
    midBackDeviation: 3.75,
    scapulaHeightGap: 5,
    leftScapulaDistance: 25,
    rightScapulaDistance: 25,
    scapulaDistanceDifference: 0,
  });
  const tilted = analyzeStanding(
    [
      { x: 500, y: 200 },
      { x: 450, y: 600 },
      { x: 400, y: 1000 },
      { x: 250, y: 500 },
      { x: 650, y: 540 },
    ],
    size,
  );
  assert.equal(tilted.valid, true);
  if (tilted.valid) {
    assert.ok(tilted.metrics.lowerBackOffset < 0);
    assert.equal(tilted.metrics.midBackDeviation, 0);
  }
});
test("mirrored labels, invalid ordering, missing, degenerate, nonfinite and out-of-image marks fail", () => {
  const invalid = [
    points.slice(0, 4),
    [points[0]!, points[1]!, points[2]!, points[4]!, points[3]!],
    [points[2]!, points[1]!, points[0]!, points[3]!, points[4]!],
    points.map(() => ({ x: 5, y: 5 })),
    [{ x: NaN, y: 200 }, ...points.slice(1)],
    [{ x: 1001, y: 200 }, ...points.slice(1)],
  ];
  invalid.forEach((p) => assert.equal(analyzeStanding(p, size).valid, false));
});
test("bilateral asymmetry is an absolute difference while height retains its sign", () => {
  const result = analyzeStanding(
    [...points.slice(0, 4), { x: 740, y: 420 }],
    size,
  );
  assert.ok(result.valid);
  assert.equal(result.metrics.scapulaDistanceDifference, 5);
  assert.equal(result.metrics.rightScapulaDistance, 30);
  assert.equal(result.metrics.scapulaHeightGap, -10);
});
test("uniform source resizing and extra image padding do not change measurements", () => {
  const original = analyzeStanding(points, size);
  const resized = analyzeStanding(
    points.map((p) => ({ x: p.x * 2, y: p.y * 2 })),
    { width: 2000, height: 3200 },
  );
  const padded = analyzeStanding(
    points.map((p) => ({ x: p.x + 100, y: p.y })),
    { width: 1800, height: 1600 },
  );
  assert.ok(original.valid && resized.valid && padded.valid);
  assert.deepEqual(original.metrics, resized.metrics);
  assert.deepEqual(original.metrics, padded.metrics);
});
test("panning cannot lose the image and letterboxing recenters at the minimum zoom", () => {
  const viewport = { width: 400, height: 400 };
  assert.deepEqual(constrainPan(size, viewport, 1, { x: 10000, y: -10000 }), {
    x: 0,
    y: -0,
  });
  const pan = constrainPan(size, viewport, 4, { x: 10000, y: -10000 });
  const transformed = { ...viewport, zoom: 4, panX: pan.x, panY: pan.y };
  const leftEdge = imageToScreen({ x: 0, y: 0 }, size, transformed);
  const bottomEdge = imageToScreen(
    { x: size.width, y: size.height },
    size,
    transformed,
  );
  assert.ok(Math.abs(leftEdge.x) < 1e-8);
  assert.ok(Math.abs(bottomEdge.y - viewport.height) < 1e-8);
});
test("portrait/landscape viewports, zoom and pan roundtrip to the same source geometry", () => {
  const original = analyzeStanding(points, size);
  for (const viewport of [
    { width: 390, height: 480, zoom: 1, panX: 0, panY: 0 },
    { width: 800, height: 320, zoom: 3.8, panX: -110, panY: 90 },
  ]) {
    const recovered = points.map((p) =>
      screenToImage(imageToScreen(p, size, viewport), size, viewport)!,
    );
    recovered.forEach((p, i) => {
      assert.ok(Math.abs(p.x - points[i]!.x) < 1e-8);
      assert.ok(Math.abs(p.y - points[i]!.y) < 1e-8);
    });
    const result = analyzeStanding(recovered, size);
    assert.ok(result.valid && original.valid);
    for (const key of Object.keys(
      original.metrics,
    ) as (keyof typeof original.metrics)[])
      assert.ok(Math.abs(result.metrics[key] - original.metrics[key]) < 1e-8);
  }
  assert.equal(
    screenToImage({ x: 0, y: 0 }, size, {
      width: 800,
      height: 320,
      zoom: 1,
      panX: 0,
      panY: 0,
    }),
    null,
  );
});
