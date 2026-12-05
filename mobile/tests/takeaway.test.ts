import { test } from "node:test";
import assert from "node:assert/strict";
import { takeawayBandFromRotation } from "../src/domain/resultsTakeaway";

test("takeaway bands use the larger absolute reading at exact boundaries", () => {
  assert.equal(takeawayBandFromRotation({ thoracic: { degrees: -4.99 }, lumbar: { degrees: 3 } }), "green");
  assert.equal(takeawayBandFromRotation({ thoracic: { degrees: -5 }, lumbar: { degrees: 4 } }), "yellow");
  assert.equal(takeawayBandFromRotation({ thoracic: { degrees: 6.99 }, lumbar: { degrees: -6 } }), "yellow");
  assert.equal(takeawayBandFromRotation({ thoracic: { degrees: 2 }, lumbar: { degrees: -7 } }), "red");
});

test("takeaway bands support a legacy thoracic reading and one recorded zone", () => {
  assert.equal(takeawayBandFromRotation({ mainThoracic: { degrees: -7.1 } }), "red");
  assert.equal(takeawayBandFromRotation({ lumbar: { degrees: -5.5 } }), "yellow");
  assert.equal(takeawayBandFromRotation({ thoracic: { degrees: 2 }, mainThoracic: { degrees: 9 } }), "green");
});

test("takeaway bands exclude invalid readings instead of inventing a reassuring result", () => {
  assert.equal(takeawayBandFromRotation({ thoracic: { degrees: Number.NaN }, mainThoracic: { degrees: 5.2 } }), "yellow");
  assert.equal(takeawayBandFromRotation({ thoracic: { degrees: Number.POSITIVE_INFINITY }, lumbar: { degrees: -7 } }), "red");
  assert.throws(() => takeawayBandFromRotation({}), RangeError);
  assert.throws(() => takeawayBandFromRotation({ lumbar: { degrees: Number.NaN } }), RangeError);
});

test("takeaway bands keep report, video and settings destinations available", async () => {
  const { takeawayCopy } = await import("../src/domain/resultsTakeaway");
  assert.deepEqual(takeawayCopy.green.map((item) => item.action), [undefined, undefined, "videos"]);
  assert.deepEqual(takeawayCopy.yellow.map((item) => item.action), [undefined, "report", "videos"]);
  assert.deepEqual(takeawayCopy.red.map((item) => item.action), [undefined, "report", "settings"]);
});
