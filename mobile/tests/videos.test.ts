import { test } from "node:test";
import assert from "node:assert/strict";
import {
  type Assessment,
  regions,
  type Region,
} from "../src/domain/assessment";
import {
  curatedVideos,
  hasUnlockedVideos,
  videoGroups,
} from "../src/domain/videos";
import i18n from "../src/i18n";

function makeAssessment(
  id: string,
  recordedRegions: readonly Region[],
): Assessment {
  return {
    schemaVersion: 2,
    id,
    createdAt: "2026-01-01T12:00:00Z",
    photo: {
      filename: `${id}.jpg`,
      width: 1000,
      height: 1600,
      points: [
        { x: 500, y: 200 },
        { x: 500, y: 600 },
        { x: 500, y: 1000 },
        { x: 300, y: 500 },
        { x: 700, y: 500 },
      ],
      metrics: {
        lowerBackOffset: 0,
        midBackDeviation: 0,
        scapulaHeightGap: 0,
        leftScapulaDistance: 25,
        rightScapulaDistance: 25,
        scapulaDistanceDifference: 0,
      },
    },
    rotation: Object.fromEntries(
      recordedRegions.map((region) => [
        region,
        {
          region,
          degrees: 2.5,
          capturedAt: "2026-01-01T12:05:00Z",
          calibrationDegrees: 0,
          stableForMs: 2000,
          rangeDegrees: 0.2,
        },
      ]),
    ),
  };
}

test("video catalog contains the 5 required groups and exact 11 curated YouTube URLs", () => {
  assert.deepEqual(
    videoGroups.map((group) => group.id),
    ["general", "cervical", "thoracic", "lumbar", "core"],
  );
  assert.equal(curatedVideos.length, 11);

  const expectedUrls = [
    "https://www.youtube.com/shorts/tTOrG_uKpAA",
    "https://www.youtube.com/watch?v=a7Euem_ciWE",
    "https://www.youtube.com/shorts/l3Ze_9iXL-M",
    "https://www.youtube.com/shorts/xzdvuM4iy4A",
    "https://www.youtube.com/shorts/Ol8c0KXA6Rk",
    "https://www.youtube.com/shorts/1pOMjt6gkiE",
    "https://www.youtube.com/shorts/tixxCri4TBg",
    "https://www.youtube.com/shorts/GO3AaSGao0I",
    "https://www.youtube.com/shorts/_Vb7-Lo8z_U",
    "https://www.youtube.com/shorts/EiMNKM3XnH8",
    "https://www.youtube.com/shorts/nJSD7VrlKu0",
  ];

  assert.deepEqual(
    curatedVideos.map((video) => video.url),
    expectedUrls,
  );
  assert.equal(new Set(curatedVideos.map((video) => video.id)).size, 11);
});

test("every video group, title, and Videos tab label has EN and KO translations", () => {
  const keys = [
    "Videos",
    "EXERCISE LIBRARY",
    "Exercise videos",
    "General mobility and core exercises. Ask your clinician which movements are suitable for you.",
    "{{count}} clips",
    ...videoGroups.map((group) => group.titleKey),
    ...curatedVideos.map((video) => video.titleKey),
  ];

  for (const lng of ["en", "ko"] as const) {
    for (const key of keys) {
      assert.ok(
        i18n.exists(key, { lng }),
        `Missing ${lng} translation for "${key}"`,
      );
      const value = i18n.t(key, { lng, count: 2 });
      assert.ok(value.trim().length > 0, `Empty ${lng} translation for "${key}"`);
    }
  }
});

test("videos unlock only after both standing photo and all trunk-rotation regions are complete", () => {
  assert.equal(hasUnlockedVideos([]), false);
  assert.equal(hasUnlockedVideos([makeAssessment("photo-only", [])]), false);
  assert.equal(
    hasUnlockedVideos([makeAssessment("partial", regions.slice(0, -1))]),
    false,
  );
  assert.equal(
    hasUnlockedVideos([makeAssessment("complete", regions)]),
    true,
  );
  assert.equal(
    hasUnlockedVideos([
      makeAssessment("new-photo-only", []),
      makeAssessment("earlier-complete", regions),
    ]),
    true,
  );
});
