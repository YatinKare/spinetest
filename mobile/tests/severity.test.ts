import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BUNNELL_RATIO,
  SEVERITY_SCALE_MAX_DEGREES,
  SEVERITY_TICK_POSITIONS,
  computeSeverityRange,
  estimateBunnellCobb,
  estimateMa2017Cobb,
  flipToMaSign,
  severityPositionFromRotation,
  severityInputFromRotation,
} from "../src/domain/severity";

const approx = (actual: number, expected: number, eps = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= eps,
    `Expected ${actual} to be within ${eps} of ${expected}`,
  );
};

test("flipToMaSign negates app convention (left-higher positive -> right-hump positive)", () => {
  assert.equal(flipToMaSign(-7), 7);
  assert.equal(flipToMaSign(4.5), -4.5);
  assert.ok(Object.is(flipToMaSign(0), 0));
  assert.ok(Object.is(flipToMaSign(-0), 0));
});

test("estimateBunnellCobb applies AAFP 2020 / Bunnell |ATR| * 20/7 rule", () => {
  approx(estimateBunnellCobb(0), 0);
  approx(estimateBunnellCobb(7), 20);
  approx(estimateBunnellCobb(-7), 20);
  approx(estimateBunnellCobb(3.5), 10);
  approx(estimateBunnellCobb(-5), 5 * BUNNELL_RATIO);
});

test("estimateMa2017Cobb flips signs first before applying TC and LC formulas", () => {
  // Right thoracic hump 7° (app: -7), left lumbar hump 4° (app: +4)
  // After sign flip: TI = +7, LI = -4
  // TC = 2.6 * 7 - 1.4 * (-4) = 18.2 + 5.6 = 23.8
  // LC = -1.5 * 7 + 2.0 * (-4) = -10.5 - 8.0 = -18.5
  const sCurve = estimateMa2017Cobb(-7, 4);
  assert.equal(sCurve.ti, 7);
  assert.equal(sCurve.li, -4);
  approx(sCurve.tc, 23.8);
  approx(sCurve.lc, -18.5);
  approx(sCurve.maxMagnitude, 23.8);

  // Mirror-image S-curve: left thoracic hump 7° (app: +7), right lumbar hump 4° (app: -4)
  const mirrored = estimateMa2017Cobb(7, -4);
  assert.equal(mirrored.ti, -7);
  assert.equal(mirrored.li, 4);
  approx(mirrored.tc, -23.8);
  approx(mirrored.lc, 18.5);
  approx(mirrored.maxMagnitude, sCurve.maxMagnitude);

  // Same-side tilt (app: -7, -7 -> TI = +7, LI = +7) produces smaller Ma curve than S-curve
  // TC = 2.6*7 - 1.4*7 = 8.4, LC = -1.5*7 + 2.0*7 = 3.5
  const sameSide = estimateMa2017Cobb(-7, -7);
  approx(sameSide.tc, 8.4);
  approx(sameSide.lc, 3.5);
  approx(sameSide.maxMagnitude, 8.4);
  assert.ok(sameSide.maxMagnitude < sCurve.maxMagnitude);
});

test("computeSeverityRange combines Bunnell and Ma 2017 when both zones are recorded", () => {
  // Right thoracic S-curve: Bunnell = 20.0°, Ma = 23.8°
  const sCurve = computeSeverityRange({ thoracic: -7, lumbar: 4 });
  assert.ok(sCurve);
  assert.equal(sCurve.mode, "two-zone");
  approx(sCurve.minDegrees, 20);
  approx(sCurve.maxDegrees, 23.8);
  approx(sCurve.start, 20 / SEVERITY_SCALE_MAX_DEGREES);
  approx(sCurve.end, 23.8 / SEVERITY_SCALE_MAX_DEGREES);
  approx(sCurve.center, (sCurve.start + sCurve.end) / 2);

  // Same-side tilt: Ma (8.4°) < Bunnell (20.0°), so min = 8.4° and max = 20.0°
  const sameSide = computeSeverityRange({ thoracic: -7, lumbar: -7 });
  assert.ok(sameSide);
  assert.equal(sameSide.mode, "two-zone");
  approx(sameSide.minDegrees, 8.4);
  approx(sameSide.maxDegrees, 20);
  assert.ok(sameSide.start < sameSide.end);
});

test("computeSeverityRange uses only the 20/7 rule when only one zone is recorded", () => {
  const thoracicOnly = computeSeverityRange({ thoracic: -7 });
  assert.ok(thoracicOnly);
  assert.equal(thoracicOnly.mode, "single-zone");
  approx(thoracicOnly.minDegrees, 20);
  approx(thoracicOnly.maxDegrees, 20);
  approx(thoracicOnly.start, 20 / SEVERITY_SCALE_MAX_DEGREES);
  assert.equal(thoracicOnly.start, thoracicOnly.end);
  assert.equal(thoracicOnly.center, thoracicOnly.start);

  const lumbarOnly = computeSeverityRange({ lumbar: 3.5 });
  assert.ok(lumbarOnly);
  assert.equal(lumbarOnly.mode, "single-zone");
  approx(lumbarOnly.minDegrees, 10);
  approx(lumbarOnly.maxDegrees, 10);
  approx(lumbarOnly.start, 10 / SEVERITY_SCALE_MAX_DEGREES);
  assert.equal(lumbarOnly.start, lumbarOnly.end);
});

test("computeSeverityRange handles zero, extreme clamping, and invalid/missing inputs", () => {
  const zero = computeSeverityRange({ thoracic: 0, lumbar: 0 });
  assert.ok(zero);
  assert.equal(zero.minDegrees, 0);
  assert.equal(zero.maxDegrees, 0);
  assert.equal(zero.start, 0);
  assert.equal(zero.end, 0);
  assert.equal(zero.center, 0);

  // Extreme values clamp normalized positions to [0, 1]
  const extreme = computeSeverityRange({ thoracic: -25, lumbar: 20 });
  assert.ok(extreme);
  assert.ok(extreme.maxDegrees > SEVERITY_SCALE_MAX_DEGREES);
  assert.equal(extreme.start, 1);
  assert.equal(extreme.end, 1);
  assert.equal(extreme.center, 1);

  // Empty or non-finite inputs
  assert.equal(computeSeverityRange({}), null);
  assert.equal(computeSeverityRange({ thoracic: undefined, lumbar: null }), null);
  assert.equal(computeSeverityRange({ thoracic: Number.NaN, lumbar: Number.POSITIVE_INFINITY }), null);

  // One valid + one non-finite falls back to single-zone
  const partialFinite = computeSeverityRange({ thoracic: Number.NaN, lumbar: -7 });
  assert.ok(partialFinite);
  assert.equal(partialFinite.mode, "single-zone");
  approx(partialFinite.minDegrees, 20);
});

test("severityInputFromRotation prefers thoracic and falls back to mainThoracic", () => {
  // 3-zone schema (mainThoracic + lumbar)
  const fromThreeZone = severityInputFromRotation({
    mainThoracic: { degrees: -6 },
    lumbar: { degrees: 3 },
  });
  assert.deepEqual(fromThreeZone, { thoracic: -6, lumbar: 3 });

  // 2-zone schema (thoracic + lumbar)
  const fromTwoZone = severityInputFromRotation({
    thoracic: { degrees: -8 },
    lumbar: { degrees: 2 },
  });
  assert.deepEqual(fromTwoZone, { thoracic: -8, lumbar: 2 });

  // When both keys exist, thoracic takes precedence
  const bothKeys = severityInputFromRotation({
    thoracic: { degrees: -8 },
    mainThoracic: { degrees: -6 },
    lumbar: { degrees: 2 },
  });
  assert.deepEqual(bothKeys, { thoracic: -8, lumbar: 2 });

  // Empty rotation map
  assert.deepEqual(severityInputFromRotation({}), {
    thoracic: undefined,
    lumbar: undefined,
  });
});

test("Results marker tracks the larger absolute ATR across the takeaway bands", () => {
  assert.equal(severityPositionFromRotation({ thoracic: { degrees: 5 } }), 0.5);
  assert.equal(severityPositionFromRotation({ thoracic: { degrees: -7 } }), 0.7);
  assert.equal(
    severityPositionFromRotation({ thoracic: { degrees: 4 }, lumbar: { degrees: -8 } }),
    0.8,
  );
  assert.equal(
    severityPositionFromRotation({ mainThoracic: { degrees: -6 }, lumbar: { degrees: 3 } }),
    0.6,
  );
  assert.equal(severityPositionFromRotation({ thoracic: { degrees: -15 } }), 1);
  assert.equal(severityPositionFromRotation({}), null);
});

test("tick positions mark the 5° and 7° takeaway thresholds in order", () => {
  assert.equal(SEVERITY_TICK_POSITIONS.length, 2);
  assert.deepEqual(SEVERITY_TICK_POSITIONS, [0.5, 0.7]);
  for (let i = 0; i < SEVERITY_TICK_POSITIONS.length; i++) {
    const pos: number = SEVERITY_TICK_POSITIONS[i]!;
    assert.ok(pos > 0 && pos < 1);
    if (i > 0) {
      assert.ok(pos > SEVERITY_TICK_POSITIONS[i - 1]!);
    }
  }
});
