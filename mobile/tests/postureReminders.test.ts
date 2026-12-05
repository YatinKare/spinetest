import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defaultReminderPreference,
  isValidReminderInterval,
  reminderBody,
  updateReminderPreference,
  type ReminderAdapter,
} from "../src/domain/postureReminders";

test("one scheduled notification contains both posture reminders in English and Korean", async () => {
  assert.equal(
    reminderBody("en"),
    "Don’t cross your legs.\nMaintain a good posture.",
  );
  assert.equal(
    reminderBody("ko"),
    "다리를 꼬지 마세요.\n바른 자세를 유지하세요.",
  );

  const scheduled: Array<{ body: string; intervalMinutes: number }> = [];
  const adapter: ReminderAdapter = {
    getPermission: async () => "granted",
    requestPermission: async () => "granted",
    schedule: async (body, intervalMinutes) => {
      scheduled.push({ body, intervalMinutes });
      return "notification-1";
    },
    cancel: async () => {},
  };
  const result = await updateReminderPreference(
    defaultReminderPreference,
    true,
    30,
    "en",
    adapter,
  );

  assert.deepEqual(scheduled, [{ body: reminderBody("en"), intervalMinutes: 30 }]);
  assert.equal(result.preference.enabled, true);
  assert.equal(result.preference.notificationId, "notification-1");
  assert.equal(result.permissionDenied, false);
});

test("reminder intervals accept only offered whole-minute presets", () => {
  for (const interval of [15, 30, 60, 90]) assert.equal(isValidReminderInterval(interval), true);
  for (const interval of [0, -5, 20, 30.5, Number.NaN]) assert.equal(isValidReminderInterval(interval), false);
});

test("invalid intervals never reach the scheduler", async () => {
  let scheduled = false;
  const adapter: ReminderAdapter = {
    getPermission: async () => "granted",
    requestPermission: async () => "granted",
    schedule: async () => {
      scheduled = true;
      return "notification-1";
    },
    cancel: async () => {},
  };
  await assert.rejects(
    updateReminderPreference(defaultReminderPreference, true, 20, "en", adapter),
    RangeError,
  );
  assert.equal(scheduled, false);
});

test("denied notification permission leaves reminders disabled", async () => {
  let scheduled = false;
  const cancelled: string[] = [];
  const adapter: ReminderAdapter = {
    getPermission: async () => "undetermined",
    requestPermission: async () => "denied",
    schedule: async () => {
      scheduled = true;
      return "notification-1";
    },
    cancel: async (id) => { cancelled.push(id); },
  };
  const result = await updateReminderPreference(
    { enabled: true, intervalMinutes: 30, notificationId: "old-notification" },
    true,
    30,
    "en",
    adapter,
  );
  assert.equal(result.preference.enabled, false);
  assert.equal(result.preference.notificationId, null);
  assert.equal(result.permissionDenied, true);
  assert.equal(scheduled, false);
  assert.deepEqual(cancelled, ["old-notification"]);
});

test("disabling reminders cancels the scheduled notification and clears enabled state", async () => {
  const cancelled: string[] = [];
  let scheduled = false;
  const adapter: ReminderAdapter = {
    getPermission: async () => "granted",
    requestPermission: async () => "granted",
    schedule: async () => {
      scheduled = true;
      return "new-notification";
    },
    cancel: async (id) => { cancelled.push(id); },
  };
  const result = await updateReminderPreference(
    { enabled: true, intervalMinutes: 30, notificationId: "old-notification" },
    false,
    60,
    "en",
    adapter,
  );
  assert.deepEqual(cancelled, ["old-notification"]);
  assert.equal(scheduled, false);
  assert.deepEqual(result.preference, {
    enabled: false,
    intervalMinutes: 60,
    notificationId: null,
  });
});
