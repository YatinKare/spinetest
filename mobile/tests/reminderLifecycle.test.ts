import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { assessmentsKey, createAssessmentHistory } from "../src/services/assessmentHistory";
import { createReminderLifecycle } from "../src/services/reminderLifecycle";
import { reminderBody, type ReminderAdapter } from "../src/domain/postureReminders";

// Run service entry points with native storage/filesystem bridges substituted.
// The lifecycle, notification replacement and sequencing remain real code.
function nativeService(path: string, mocks: Record<string, unknown>) {
  const source = readFileSync(new URL(path, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  });
  const exports: Record<string, (...args: never[]) => Promise<unknown>> = {};
  runInNewContext(outputText, { exports, require: (name: string) => {
    assert.ok(Object.hasOwn(mocks, name), `Unexpected native dependency: ${name}`);
    return mocks[name];
  } });
  return exports;
}

function fixture() {
  const values = new Map<string, string>([
    ["spinetest.language.v1", "ko"],
    ["spinecare.acknowledged.v1", "yes"],
    ["spinecare.assessments.v1", "[]"],
    ["spinetest.posture-reminder.v1", JSON.stringify({ enabled: true, intervalMinutes: 60, notificationId: "old" })],
  ]);
  const events: string[] = [];
  const active = new Map<string, string>([["old", reminderBody("ko")]]);
  let counter = 0;
  let cancelFails = false;
  let writeFails = false;
  const storage = {
    getItem: async (key: string) => values.get(key) ?? null,
    setItem: async (key: string, value: string) => {
      if (writeFails) throw new Error("storage unavailable");
      values.set(key, value);
    },
    removeItem: async (key: string) => { events.push(`remove:${key}`); values.delete(key); },
  };
  const adapter: ReminderAdapter = {
    getPermission: async () => "granted",
    requestPermission: async () => { throw new Error("unexpected permission prompt"); },
    schedule: async (body, interval) => {
      assert.equal(interval, 60);
      const id = `new-${++counter}`;
      events.push(`schedule:${id}`);
      active.set(id, body);
      return id;
    },
    cancelAll: async () => {
      for (const id of active.keys()) await adapter.cancel(id);
    },
    cancel: async (id) => {
      if (cancelFails && id === "old") throw new Error("cancel failed");
      events.push(`cancel:${id}`);
      active.delete(id);
    },
  };
  const lifecycle = createReminderLifecycle(storage, adapter);
  return { values, events, active, storage, lifecycle,
    failCancel: () => { cancelFails = true; }, failWrite: () => { writeFails = true; } };
}

test("clearLocalData cancels the reminder before removing data and preserves language/consent", async () => {
  const f = fixture();
  const storageService = nativeService("../src/services/storage.ts", {
    "@react-native-async-storage/async-storage": f.storage,
    "expo-file-system/legacy": {
      documentDirectory: "documents/", cacheDirectory: "cache/",
      deleteAsync: async (path: string) => { f.events.push(`delete:${path}`); },
    },
    "./postureReminders": { clearPostureReminder: f.lifecycle.clear },
    "./assessmentHistory": { assessmentsKey, createAssessmentHistory },
  });
  await storageService.clearLocalData!();
  assert.equal(f.active.size, 0);
  assert.equal(f.values.has("spinetest.posture-reminder.v1"), false);
  assert.equal(f.values.has("spinecare.assessments.v1"), false);
  assert.equal(f.values.get("spinetest.language.v1"), "ko");
  assert.equal(f.values.get("spinecare.acknowledged.v1"), "yes");
  assert.deepEqual(f.events, ["cancel:old", "remove:spinetest.posture-reminder.v1", "delete:documents/assessments/", "delete:cache/reports/", "remove:spinecare.assessments.v1"]);
});

test("switching language replaces the saved reminder body in both directions without a permission prompt", async () => {
  const f = fixture();
  let displayedLanguage = "ko";
  const service = nativeService("../src/services/language.ts", {
    "@react-native-async-storage/async-storage": f.storage,
    "../i18n": { changeLanguage: async (language: string) => { displayedLanguage = language; } },
    "./postureReminders": { resyncReminderLanguage: f.lifecycle.resyncLanguage },
  });
  for (const language of ["en", "ko"]) {
    await (service.setPreferredLanguage as (language: string) => Promise<void>)(language);
    assert.equal(displayedLanguage, language);
    assert.equal(f.values.get("spinetest.language.v1"), language);
    assert.deepEqual([...f.active.values()], [reminderBody(language)]);
    const preference = await f.lifecycle.load();
    assert.equal(preference.intervalMinutes, 60);
    assert.equal(f.active.has(preference.notificationId!), true);
  }
});

test("a queued language sync followed by a wipe leaves no orphan reminder", async () => {
  const f = fixture();
  await Promise.all([f.lifecycle.resyncLanguage("en"), f.lifecycle.clear()]);
  assert.equal(f.active.size, 0);
  assert.equal(f.values.has("spinetest.posture-reminder.v1"), false);
});

test("a settings toggle after language sync cancels the latest persisted ID", async () => {
  const f = fixture();
  await f.lifecycle.resyncLanguage("en");
  await f.lifecycle.save(false, 60, "en");
  assert.equal(f.active.size, 0);
  assert.equal((await f.lifecycle.load()).enabled, false);
});

test("disabled reminders stay disabled during language changes", async () => {
  const f = fixture();
  await f.lifecycle.clear();
  await f.lifecycle.resyncLanguage("en");
  assert.equal(f.active.size, 0);
  assert.equal(f.values.has("spinetest.posture-reminder.v1"), false);
});

test("failed cancellation retains the ID for a retry and rolls back a replacement", async () => {
  const f = fixture();
  f.failCancel();
  await assert.rejects(f.lifecycle.clear(), /cancel failed/);
  assert.equal((await f.lifecycle.load()).notificationId, "old");
  await assert.rejects(f.lifecycle.resyncLanguage("en"), /cancel failed/);
  assert.deepEqual([...f.active.keys()], ["old"]);
});

test("a failed preference save cancels the new notification", async () => {
  const f = fixture();
  f.failWrite();
  await assert.rejects(f.lifecycle.resyncLanguage("en"), /storage unavailable/);
  assert.equal(f.active.size, 0);
});

test("a failed reminder resync leaves the selected language unchanged", async () => {
  const f = fixture();
  f.failCancel();
  let displayedLanguage = "ko";
  const service = nativeService("../src/services/language.ts", {
    "@react-native-async-storage/async-storage": f.storage,
    "../i18n": { changeLanguage: async (language: string) => { displayedLanguage = language; } },
    "./postureReminders": { resyncReminderLanguage: f.lifecycle.resyncLanguage },
  });
  await assert.rejects((service.setPreferredLanguage as (language: string) => Promise<void>)("en"), /cancel failed/);
  assert.equal(f.values.get("spinetest.language.v1"), "ko");
  assert.equal(displayedLanguage, "ko");
});

test("privacy, support and email links open directly and failures show the address", async () => {
  const opened: string[] = [];
  const alerts: unknown[][] = [];
  let fail = false;
  const service = nativeService("../src/services/externalLinks.ts", {
    "react-native": {
      Linking: { openURL: async (url: string) => { if (fail) throw new Error("no handler"); opened.push(url); } },
      Alert: { alert: (...args: unknown[]) => { alerts.push(args); } },
    },
    "../i18n": { t: (key: string, options?: { address: string }) => options?.address ?? key },
  });
  const openURL = service.openExternalURL as (url: string) => Promise<void>;
  for (const url of ["https://spinetest.pages.dev/privacy.html", "https://spinetest.pages.dev/", "mailto:yatin.kare@gmail.com"]) {
    await openURL(url);
  }
  assert.equal(opened.length, 3);
  assert.equal(alerts.length, 0);
  fail = true;
  await openURL("mailto:yatin.kare@gmail.com");
  assert.deepEqual(alerts, [["Could not open link", "mailto:yatin.kare@gmail.com"]]);
});


test("a data wipe cancels older orphan schedules even if the preference is missing or corrupt", async () => {
  for (const stored of [null, "corrupt"]) {
    const f = fixture();
    if (stored === null) f.values.delete("spinetest.posture-reminder.v1");
    else f.values.set("spinetest.posture-reminder.v1", stored);
    await f.lifecycle.clear();
    assert.equal(f.active.size, 0);
    assert.equal(f.values.has("spinetest.posture-reminder.v1"), false);
  }
});
