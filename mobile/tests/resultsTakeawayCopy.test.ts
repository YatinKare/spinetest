import { test } from "node:test";
import assert from "node:assert/strict";
import i18n from "../src/i18n";
import { takeawayCopy } from "../src/domain/resultsTakeaway";

test("all rendered takeaway bullets have explicit English and Korean translations", () => {
  assert.equal(i18n.t("Final takeaway", { lng: "ko" }), "종합 분석");
  for (const lng of ["en", "ko"] as const) {
    const resource = i18n.getResourceBundle(lng, "translation");
    for (const { key } of Object.values(takeawayCopy).flat()) {
      assert.ok(Object.hasOwn(resource, key), `Missing ${lng} translation for "${key}"`);
      assert.ok(resource[key].trim().length > 0);
    }
  }
});

test("green takeaway describes recorded differences and encourages care for concerns", () => {
  assert.equal(takeawayCopy.green[0]?.key, "The recorded readings showed small side-to-side differences.");
  assert.equal(takeawayCopy.green[1]?.key, "Home measurements have limits. Consult a clinician for pain, posture concerns or changes.");
  assert.match(i18n.t(takeawayCopy.green[1]!.key, { lng: "ko" }), /한계.*통증.*의료 전문가와 상담/);
  for (const lng of ["en", "ko"]) {
    const resource = JSON.stringify(i18n.getResourceBundle(lng, "translation"));
    assert.doesNotMatch(resource, /No doctor visit looks needed|병원에 갈 필요가 없어/);
  }
});
