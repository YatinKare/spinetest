import { test } from "node:test";
import assert from "node:assert/strict";
import {
  fusedTilt,
  isOppositeLandscape,
  RepositionGate,
  SteadyCapture,
  type TiltSample,
} from "../src/domain/motion";
function sample(at: number, degrees = 8): TiltSample {
  return { at, degrees, acceleration: 0, rotationSpeed: 0, crossTilt: 0 };
}
test("fused gravity removes linear acceleration and preserves left-higher sign", () => {
  for (const angle of [-18, 0, 12]) {
    const a = { x: 0.1, y: 0.2, z: -0.1 };
    const actual = fusedTilt({
      at: 1,
      acceleration: a,
      accelerationIncludingGravity: {
        x: a.x + 9.81 * Math.cos((angle * Math.PI) / 180),
        y: a.y + 9.81 * Math.sin((angle * Math.PI) / 180),
        z: a.z,
      },
      rotationSpeed: 0,
    });
    assert.ok(actual);
    assert.ok(Math.abs(actual.degrees - angle) < 1e-8);
  }
  assert.equal(
    fusedTilt({
      at: 1,
      acceleration: { x: 0, y: 0, z: 0 },
      accelerationIncludingGravity: { x: 0, y: 0, z: 9.81 },
      rotationSpeed: 0,
    }),
    null,
  );
});
test("captures once after two seconds of stable readings and repeats consistently after reset", () => {
  const capture = new SteadyCapture();
  for (let round = 0; round < 2; round++) {
    capture.reset();
    let results = 0;
    for (let i = 0; i < 60; i++) {
      const state = capture.update(sample(i * 50, 8 + Math.sin(i) * 0.1));
      if (state.result) {
        results++;
        assert.ok(Math.abs(state.result.degrees - 8) < 0.1);
        assert.ok(state.result.stableForMs >= 2000);
      }
    }
    assert.equal(results, 1);
  }
});
test("motion, axis error, sample gaps, jitter and nonlevel calibration interrupt capture", () => {
  for (const disturbance of [
    null,
    { ...sample(1000), acceleration: 2.5 },
    { ...sample(1000), rotationSpeed: 30 },
    { ...sample(1000), crossTilt: 32 },
    sample(1000, 14),
  ]) {
    const capture = new SteadyCapture();
    for (let t = 0; t < 1000; t += 50) capture.update(sample(t));
    assert.equal(capture.update(disturbance).progress, 0);
    assert.equal(capture.update(sample(1050)).result, undefined);
  }
  const capture = new SteadyCapture();
  capture.update(sample(0));
  assert.equal(capture.update(sample(500)).progress, 0);
  assert.equal(capture.update(sample(550, 8), true).progress, 0);
});
test("unchanged phone position cannot unlock another region; brief jitter cannot unlock it", () => {
  const gate = new RepositionGate(8);
  for (let i = 0; i < 100; i++)
    assert.equal(gate.update(sample(i * 50)), false);
  assert.equal(gate.update(sample(5000, 25)), false);
  assert.equal(gate.update(sample(5050)), false);
  for (let i = 0; i < 3; i++)
    assert.equal(gate.update(sample(5100 + i * 50, 25)), false);
  assert.equal(gate.update(sample(5300, 25)), true);
});

test("vibration without a changed orientation cannot arm another regional capture", () => {
  const gate = new RepositionGate(8);
  for (let i = 0; i < 30; i++) {
    assert.equal(
      gate.update({ ...sample(i * 50), acceleration: 1.5, rotationSpeed: 4 }),
      false,
    );
  }
  for (let i = 0; i < 4; i++) {
    assert.equal(gate.update({ ...sample(1500 + i * 50), crossTilt: 40 }), i === 3);
  }
});


test("handheld breathing sway and 30 deg back-forth tilt lock while calibration keeps tighter motion gates", () => {
  for (const calibration of [false, true]) {
    const capture = new SteadyCapture();
    let captured = false;
    for (let i = 0; i <= 45; i++) {
      const state = capture.update(
        {
          ...sample(i * 50, 1 + Math.sin(i) * 2.0),
          acceleration: 1.4,
          rotationSpeed: 15,
          crossTilt: 25,
        },
        calibration,
      );
      if (state.result) captured = true;
    }
    assert.equal(captured, !calibration);
  }
  const capture = new SteadyCapture();
  for (let i = 0; i <= 45; i++) {
    assert.equal(capture.update(sample(i * 50, 1 + Math.sin(i) * 1.0), true).result, undefined);
  }
});

test("two seconds still requires 25 samples and timestamps must advance", () => {
  const capture = new SteadyCapture();
  for (let i = 0; i < 15; i++) assert.equal(capture.update(sample(i * 150)).result, undefined);
  assert.equal(capture.update(sample(2100)).progress, 0);
});


test("upright landscape rejects flat screen-up, screen-down and opposite charging-port direction", () => {
  for (const gravity of [{ x: 0, y: 0, z: -9.81 }, { x: 0, y: 0, z: 9.81 }, { x: -9.81, y: 0, z: 0 }, { x: 3, y: 0, z: -9 }]) {
    assert.equal(fusedTilt({ at: 1, acceleration: { x: 0, y: 0, z: 0 }, accelerationIncludingGravity: gravity, rotationSpeed: 0 }), null);
  }
  assert.equal(isOppositeLandscape({ at: 1, acceleration: { x: 0, y: 0, z: 0 }, accelerationIncludingGravity: { x: -9.81, y: 0, z: 0 }, rotationSpeed: 0 }), true);
  assert.equal(isOppositeLandscape({ at: 1, acceleration: { x: 0, y: 0, z: 0 }, accelerationIncludingGravity: { x: 0, y: 0, z: -9.81 }, rotationSpeed: 0 }), false);
  assert.equal(isOppositeLandscape({ at: 1, acceleration: { x: 0, y: 0, z: 0 }, accelerationIncludingGravity: { x: 9.81, y: 0, z: 0 }, rotationSpeed: 0 }), false);
});
test("gradual settling trims early out-of-range samples instead of resetting to zero", () => {
  const capture = new SteadyCapture();
  capture.update(sample(0, 12));
  capture.update(sample(50, 9));
  let result;
  for (let i = 2; i <= 42; i++) {
    const state = capture.update(sample(i * 50, 6));
    if (i === 2) assert.ok(state.progress > 0);
    if (state.result) result = state.result;
  }
  assert.ok(result);
  assert.ok(Math.abs(result.degrees - 6) < 0.2);
});

test("upright landscape calibrates level with relaxed back-forth lean and rejects extreme lean", () => {
  const capture = new SteadyCapture();
  let result;
  for (let i = 0; i <= 40; i++) {
    result = capture.update(
      fusedTilt({
        at: i * 50,
        acceleration: { x: 0, y: 0, z: 0 },
        accelerationIncludingGravity: { x: 8.8, y: 0, z: 4.3 },
        rotationSpeed: 3,
      }),
      true,
    );
  }
  assert.equal(result?.result?.degrees, 0);
  capture.reset();
  assert.equal(
    capture.update(
      fusedTilt({
        at: 1,
        acceleration: { x: 0, y: 0, z: 0 },
        accelerationIncludingGravity: { x: 7.5, y: 0, z: 6.3 },
        rotationSpeed: 0,
      }),
      true,
    ).progress,
    0,
  );
});
