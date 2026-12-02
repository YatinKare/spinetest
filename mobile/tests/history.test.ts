import { test } from "node:test";
import assert from "node:assert/strict";
import type { Assessment, Region } from "../src/domain/assessment";
import { historyAxis, historySessions, regionalDegrees, regionalRuns, rotationDirection, signedDegrees } from "../src/domain/history";

function session(id: string, createdAt: string, values: Partial<Record<Region, number>> = {}): Assessment {
  return {
    schemaVersion: 1, id, createdAt,
    photo: {
      filename: `${id}.jpg`, width: 100, height: 200,
      points: [{ x: 50, y: 10 }, { x: 50, y: 60 }, { x: 50, y: 110 }, { x: 25, y: 50 }, { x: 75, y: 50 }],
      metrics: { lowerBackOffset: 0, midBackDeviation: 0, scapulaHeightGap: 0, leftScapulaDistance: 25, rightScapulaDistance: 25, scapulaDistanceDifference: 0 },
    },
    rotation: Object.fromEntries(Object.entries(values).map(([region, degrees]) => [region, { region, degrees, capturedAt: createdAt, calibrationDegrees: 0, stableForMs: 2000, rangeDegrees: 0.1 }])),
  };
}

test("sorts actual instants across time zones and preserves distinct equal-time sessions", () => {
  const a = session("a", "2026-01-01T12:00:00+02:00");
  const b = session("b", "2026-01-01T10:00:00Z");
  const c = session("c", "2026-01-01T09:59:00Z");
  const input = [a, b, c, session("bad", "not a date")];
  const result = historySessions(input);
  assert.deepEqual(result.map(({ assessment }) => assessment.id), ["c", "a", "b"]);
  assert.equal(result[1]!.timestamp, result[2]!.timestamp);
  assert.deepEqual(input.map((value) => value.id), ["a", "b", "c", "bad"]);
});

test("zero is a real reading, absent regions and non-finite readings are gaps", () => {
  const value = session("a", "2026-01-01", { upperThoracic: 0, mainThoracic: NaN, lumbar: Infinity });
  assert.equal(regionalDegrees(value, "upperThoracic"), 0);
  assert.equal(regionalDegrees(value, "mainThoracic"), null);
  assert.equal(regionalDegrees(value, "lumbar"), null);
  assert.equal(regionalDegrees(session("b", "2026-01-02"), "lumbar"), null);
  value.rotation.upperThoracic!.region = "lumbar";
  assert.equal(regionalDegrees(value, "upperThoracic"), null);
});

test("missing regional sessions break lines without discarding other regional readings", () => {
  const data = historySessions([
    session("a", "2026-01-01", { upperThoracic: -4, lumbar: 2 }),
    session("b", "2026-01-02", { upperThoracic: 0, lumbar: 3 }),
    session("c", "2026-01-03", { lumbar: 4 }),
    session("d", "2026-01-04", { upperThoracic: 5 }),
    session("e", "2026-01-05", { upperThoracic: NaN }),
  ]);
  assert.deepEqual(regionalRuns(data, "upperThoracic"), [[0, 1], [3]]);
  assert.deepEqual(regionalRuns(data, "lumbar"), [[0, 1, 2]]);
  assert.deepEqual(data.map((entry) => entry.values.upperThoracic), [-4, 0, null, 5, null]);
});

test("axis covers every region using signed degrees and never photo percentages", () => {
  const value = session("a", "2026-01-01", { upperThoracic: -7, mainThoracic: 23, lumbar: 0 });
  value.photo.metrics.lowerBackOffset = 1000000;
  const axis = historyAxis(historySessions([value]));
  assert.equal(axis.extent, 50);
  assert.deepEqual(axis.ticks, [-50, -25, 0, 25, 50]);
});

test("empty and one-session histories need no invented observations", () => {
  assert.deepEqual(historySessions([]), []);
  assert.deepEqual(regionalRuns([], "lumbar"), []);
  assert.equal(historyAxis([]).extent, 5);
  const data = historySessions([session("a", "2026-01-01", { lumbar: -0 })]);
  assert.deepEqual(regionalRuns(data, "lumbar"), [[0]]);
  assert.equal(data[0]!.values.mainThoracic, null);
  assert.equal(historyAxis(data).extent, 5);
});

test("extreme finite degrees retain a finite symmetric scale", () => {
  for (const degrees of [1000000, -1e100, Number.MAX_VALUE]) {
    const data = historySessions([session("a", "2026-01-01", { lumbar: degrees })]);
    const axis = historyAxis(data);
    assert.ok(Number.isFinite(axis.extent));
    assert.ok(axis.extent >= Math.abs(degrees));
    assert.ok(axis.ticks.every(Number.isFinite));
    assert.equal(axis.ticks[0], -axis.extent);
    assert.equal(axis.ticks[4], axis.extent);
  }
});

test("direction and labels preserve the stored sign convention", () => {
  assert.equal(rotationDirection(3.2), "Left higher");
  assert.equal(rotationDirection(-3.2), "Right higher");
  assert.equal(rotationDirection(0), "Level");
  assert.equal(rotationDirection(-0), "Level");
  assert.equal(signedDegrees(3.2), "+3.2°");
  assert.equal(signedDegrees(-3.2), "-3.2°");
  assert.equal(signedDegrees(0), "0.0°");
  for (const value of [-0.04, 0.04]) {
    assert.equal(signedDegrees(value), "0.0°");
    assert.equal(rotationDirection(value), "Level");
  }
});
