import { test } from "node:test";
import assert from "node:assert/strict";
import { assessmentsKey, createAssessmentHistory } from "../src/services/assessmentHistory";
import { selectionAfterDeletion } from "../src/domain/assessmentSelection";
import { hasUnlockedVideos } from "../src/domain/videos";
import type { Assessment } from "../src/domain/assessment";

function assessment(id: string, complete = false): Assessment {
  const reading = (region: "thoracic" | "lumbar") => ({ region, degrees: 3, calibrationDegrees: 0, capturedAt: "2026-12-04T12:00:00Z", stableForMs: 2000, rangeDegrees: 0.2 });
  return {
    schemaVersion: 2, id, createdAt: "2026-12-04T12:00:00Z",
    photo: { filename: `${id}.jpg`, width: 100, height: 200,
      points: [{ x: 50, y: 10 }, { x: 50, y: 60 }, { x: 50, y: 110 }, { x: 25, y: 50 }, { x: 75, y: 50 }],
      metrics: { lowerBackOffset: 999, midBackDeviation: 0, scapulaHeightGap: 0, leftScapulaDistance: 25, rightScapulaDistance: 25, scapulaDistanceDifference: 0 },
    },
    rotation: complete ? { thoracic: reading("thoracic"), lumbar: reading("lumbar") } : {},
  };
}
function fixture(records: unknown) {
  let raw: string | null = JSON.stringify(records);
  const removed: Assessment[] = [];
  const writes: string[] = [];
  let failWrite = false, failPhoto = false;
  const store = createAssessmentHistory({
    getItem: async (key) => { assert.equal(key, assessmentsKey); return raw; },
    setItem: async (key, value) => {
      assert.equal(key, assessmentsKey);
      if (failWrite) throw new Error("storage full");
      writes.push(value); raw = value;
    },
  }, async (item) => {
    if (failPhoto) throw new Error("photo unavailable");
    removed.push(item);
  });
  return { store, removed, writes, get raw() { return raw; }, set raw(value) { raw = value; },
    failWrite() { failWrite = true; }, failPhoto() { failPhoto = true; } };
}

test("loadAssessments isolates corrupt records, keeps order and recomputes metrics without rewriting storage", async () => {
  const first = assessment("1-first"), last = assessment("3-last", true);
  const legacy = { ...assessment("2-legacy", true), schemaVersion: 1, rotation: { mainThoracic: { ...last.rotation.thoracic!, region: "mainThoracic" }, lumbar: last.rotation.lumbar } };
  const corrupt = [null, "bad", { ...first, id: "../escape" }, { ...first, photo: { ...first.photo, points: [null] } },
    { ...first, rotation: { lumbar: { ...last.rotation.lumbar, degrees: "3" } } },
    { ...first, rotation: { lumbar: { ...last.rotation.lumbar, capturedAt: "invalid" } } },
    { ...first, photo: { ...first.photo, filename: "other.jpg" } },
    { ...first, schemaVersion: 99 }, { ...first, photo: { ...first.photo, width: 0 } }];
  const f = fixture([first, ...corrupt, legacy, last, first]);
  let skipped = -1;
  const data = await f.store.loadAssessments((count) => skipped = count);
  assert.deepEqual(data.map((item) => item.id), ["1-first", "2-legacy", "3-last"]);
  assert.equal(data[0]!.photo.metrics.lowerBackOffset, 0);
  assert.equal(data[1]!.rotation.thoracic?.degrees, 3);
  assert.equal(data[1]!.schemaVersion, 2);
  assert.equal(skipped, corrupt.length + 1);
  assert.deepEqual(f.writes, []);
});

test("invalid entries are skipped; unreadable containers and I/O errors still fail for retry", async () => {
  const f = fixture([null, {}]);
  let skipped = 0;
  assert.deepEqual(await f.store.loadAssessments((count) => skipped = count), []);
  assert.equal(skipped, 2);
  for (const raw of [null, "", "[]"]) { f.raw = raw; assert.deepEqual(await f.store.loadAssessments(), []); }
  for (const raw of ["{", "{}", "null"]) { f.raw = raw; await assert.rejects(f.store.loadAssessments()); }
  const broken = createAssessmentHistory({ getItem: async () => { throw Error("I/O"); }, setItem: async () => {} }, async () => {});
  await assert.rejects(broken.loadAssessments(), /I\/O/);
});

test("deletes only the requested assessment/photo, preserving unrelated raw records and corrupt neighbors", async () => {
  const a = assessment("1-a"), b = assessment("2-b", true), c = assessment("3-c");
  const corrupt = { id: "4-bad", schemaVersion: 99 };
  const f = fixture([a, b, corrupt, c]);
  const next = await f.store.deleteAssessment(b.id);
  assert.deepEqual(next.map((item) => item.id), [a.id, c.id]);
  assert.deepEqual(JSON.parse(f.raw!), [a, corrupt, c]);
  assert.deepEqual(f.removed.map((item) => item.photo.filename), ["2-b.jpg"]);
  assert.equal(selectionAfterDeletion([a, b, c], next, b.id), c.id);
  assert.equal(selectionAfterDeletion([a, b, c], next, a.id), a.id);
  assert.equal(selectionAfterDeletion([a, b, c], [a, b], c.id), b.id);
  assert.equal(hasUnlockedVideos(next), false);
});

test("last deletion yields empty state; unknown IDs do not mutate history or photos", async () => {
  const item = assessment("1-only", true), f = fixture([item]);
  assert.equal((await f.store.deleteAssessment("not-found")).length, 1);
  assert.deepEqual(f.writes, []);
  assert.deepEqual(f.removed, []);
  const next = await f.store.deleteAssessment(item.id);
  assert.deepEqual(next, []);
  assert.equal(f.raw, "[]");
  assert.equal(selectionAfterDeletion([item], next, item.id), null);
  assert.equal(hasUnlockedVideos(next), false);
  await f.store.deleteAssessment(item.id);
  assert.equal(f.removed.length, 1);
});

test("failed writes keep photos; failed photo removal restores the record for retry", async () => {
  const item = assessment("1-only");
  for (const failure of ["failWrite", "failPhoto"] as const) {
    const f = fixture([item]), original = f.raw;
    f[failure]();
    await assert.rejects(f.store.deleteAssessment(item.id));
    assert.equal(f.raw, original);
    assert.deepEqual(f.removed, []);
  }
});
