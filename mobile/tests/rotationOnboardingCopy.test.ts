import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import i18n from "../src/i18n";
import placements from "../assets/models/forward-bend-placements.json";

const ROTATION_ONBOARDING_KEYS = [
  "Trunk Rotation Test",
  "We’ll check 2 areas of your spine",
  "Middle Back",
  "Thoracic · T1–T12",
  "Lower Back",
  "Lumbar · L1–L5",
  "Before you begin",
  "Please confirm these 3 items before previewing the test.",
  "An operator to hold the phone",
  "The patient is ready",
  "Take the phone case off",
  "Tap all 3 items above to continue",
  "Preview the test",
  "1. Bend",
  "2. Highest spot",
  "3. Phone",
  "4. Hands",
  "Say to the patient",
  "How the patient bends",
  "Find the highest raised spot",
  "Place the phone across that spot",
  "Leave a gap for the spine",
  "Start the test →",
  "Step 4 · Rotate",
  "Turn your phone sideways",
  "Charging port toward the patient’s left",
  "Continue to calibrate",
  "Step 5 · Calibrate",
  "Set on a flat table",
  "Part 1 of 2 · Middle Back",
  "Part 2 of 2 · Lower Back",
  "Lift & place again",
  "Middle Back Complete",
  "Now repeat for the Lower Back",
  "Start Lower Back readings →",
] as const;

function readGlbJson(filePath: string) {
  const buf = fs.readFileSync(filePath);
  assert.equal(buf.toString("ascii", 0, 4), "glTF");
  const jsonLen = buf.readUInt32LE(12);
  const chunkType = buf.readUInt32LE(16);
  assert.equal(chunkType, 0x4e4f534a);
  return JSON.parse(buf.toString("utf8", 20, 20 + jsonLen)) as {
    nodes: Array<{ name?: string; skin?: number }>;
    animations?: Array<{ name?: string }>;
  };
}

test("all redesigned trunk-rotation strings have English and Korean translations", () => {
  for (const key of ROTATION_ONBOARDING_KEYS) {
    const en = i18n.getFixedT("en")(key);
    const ko = i18n.getFixedT("ko")(key);
    assert.ok(en.length > 0, `missing en translation for ${key}`);
    assert.ok(ko.length > 0, `missing ko translation for ${key}`);
    assert.notEqual(ko, en, `Korean translation missing (fell back to English) for: ${key}`);
  }
});

test("forward-bend placements preserve exact 7 mm clearance for thoracic and lumbar", () => {
  for (const region of ["thoracic", "lumbar"] as const) {
    const p = placements[region];
    assert.equal(p.hold, "upright-landscape-charger-left");
    assert.ok(Math.abs(p.edgeClearanceMeters - 0.007) < 1e-6, `${region} clearance drifted`);
    assert.equal(p.position.length, 3);
    assert.equal(p.rotation.length, 4);
  }
});

test("generated 3D GLB assets contain 0->75 bend, Quaternius 3D hands, crest guide, and standalone flip arrow", () => {
  const modelsDir = path.resolve(__dirname, "../assets/models");
  const bendDoc = readGlbJson(path.join(modelsDir, "forward-bend-instruction.glb"));
  const bendNames = new Set(bendDoc.nodes.map((n) => n.name).filter(Boolean));
  assert.equal(bendDoc.animations?.[0]?.name, "Forward bend 0 to 75 degrees");
  for (const required of [
    "operator-phone",
    "phone-visuals",
    "phone-case",
    "phone-screen",
    "charger-port",
    "charger-port-ring",
    "operator-hands",
    "operator-hand-left",
    "operator-hand-right",
    "crest-guide",
    "thoracic",
    "lumbar",
  ]) {
    assert.ok(bendNames.has(required), `missing node ${required} in forward-bend-instruction.glb`);
  }
  assert.ok(!bendNames.has("operator-thumb--1"), "legacy boxy thumb cube should be removed");
  assert.ok(!bendNames.has("operator-thumb-1"), "legacy boxy thumb cube should be removed");

  const phoneDoc = readGlbJson(path.join(modelsDir, "phone-instruction.glb"));
  const phoneNames = new Set(phoneDoc.nodes.map((n) => n.name).filter(Boolean));
  for (const required of ["standalone-phone", "studio-table", "flip-arrow", "flip-arrow-arc", "flip-arrow-head"]) {
    assert.ok(phoneNames.has(required), `missing node ${required} in phone-instruction.glb`);
  }

  const ovDoc = readGlbJson(path.join(modelsDir, "overview-pair-instruction.glb"));
  const ovNames = new Set(ovDoc.nodes.map((n) => n.name).filter(Boolean));
  for (const required of ["overview-left", "overview-right", "overview-thoracic", "overview-lumbar"]) {
    assert.ok(ovNames.has(required), `missing node ${required} in overview-pair-instruction.glb`);
  }
});
