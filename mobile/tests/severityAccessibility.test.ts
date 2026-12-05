import { test } from "node:test";
import assert from "node:assert/strict";
import i18n from "../src/i18n";
import { severityAccessibilitySummary } from "../src/domain/severityAccessibility";

const summary = (rotation: Parameters<typeof severityAccessibilitySummary>[0], lng: "en" | "ko" = "en") => severityAccessibilitySummary(rotation, i18n.getFixedT(lng));

test("scale accessibility describes recorded zones, magnitudes and marker position in English and Korean", () => {
  const rotation = { thoracic: { degrees: -6.5 }, lumbar: { degrees: 2 } };
  assert.equal(summary(rotation), "Thoracic: 6.5 degrees absolute rotation; Lumbar: 2.0 degrees absolute rotation. Scale shows the largest absolute trunk-rotation reading from 0 to 10 degrees. Marker position: 65%.");
  assert.equal(summary(rotation, "ko"), "흉추: 몸통 회전 절댓값 6.5도; 요추: 몸통 회전 절댓값 2.0도. 눈금은 몸통 회전 절댓값 중 가장 큰 값을 0도부터 10도까지 표시합니다. 표시점 위치: 65%.");
});

test("single, legacy, zero, absent, invalid and off-scale readings have honest summaries", () => {
  assert.equal(summary({}), null);
  assert.equal(summary({ thoracic: { degrees: NaN }, lumbar: { degrees: Infinity } }), null);
  assert.match(summary({ lumbar: { degrees: 0 } })!, /^Lumbar: 0.0.*position: 0%/);
  assert.doesNotMatch(summary({ lumbar: { degrees: 0 } })!, /Thoracic/);
  assert.match(summary({ mainThoracic: { degrees: -4 } })!, /^Thoracic: 4.0.*position: 40%/);
  assert.match(summary({ thoracic: { degrees: 12 } })!, /^Thoracic: 12.0.*position: 100%/);
  assert.match(summary({ thoracic: { degrees: 2 }, mainThoracic: { degrees: 9 } })!, /position: 20%/);
});
