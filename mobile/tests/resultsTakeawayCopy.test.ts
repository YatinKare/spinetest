import { test } from "node:test";
import assert from "node:assert/strict";
import i18n from "../src/i18n";

const takeawayKeys = [
  "Based on your results, your back looks fairly even.",
  "No doctor visit looks needed right now.",
  "For stability training, try a few exercises from the Videos tab.",
  "Based on your results, there is a slight difference between the two sides of your back.",
  "If you have back pain, consider seeing a doctor. You can share your results from the Report tab.",
  "Based on your results, we recommend having a professional look at your back.",
  "Share these results with a doctor or physical therapist who can guide you. You can share them from the Report tab.",
  "In the meantime, keep a good posture and turn on posture reminders in Settings.",
];

test("all takeaway bullets have English and Korean translations", () => {
  for (const lng of ["en", "ko"] as const) {
    for (const key of takeawayKeys) {
      assert.ok(i18n.exists(key, { lng }), `Missing ${lng} translation for "${key}"`);
      assert.ok(i18n.t(key, { lng }).trim().length > 0, `Empty ${lng} translation for "${key}"`);
    }
  }
});
