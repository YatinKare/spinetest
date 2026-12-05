export const REMINDER_INTERVALS = [15, 30, 60, 90] as const;
export type ReminderInterval = (typeof REMINDER_INTERVALS)[number];

export type ReminderPreference = {
  enabled: boolean;
  intervalMinutes: ReminderInterval;
  notificationId: string | null;
};

export const defaultReminderPreference: ReminderPreference = {
  enabled: false,
  intervalMinutes: 30,
  notificationId: null,
};

export function isValidReminderInterval(value: number): value is ReminderInterval {
  return REMINDER_INTERVALS.some((interval) => interval === value);
}

export function reminderBody(language: string) {
  return language.startsWith("ko")
    ? "다리를 꼬지 마세요.\n바른 자세를 유지하세요."
    : "Don’t cross your legs.\nMaintain a good posture.";
}

export type ReminderAdapter = {
  getPermission: () => Promise<"granted" | "denied" | "undetermined">;
  requestPermission: () => Promise<"granted" | "denied">;
  schedule: (body: string, intervalMinutes: ReminderInterval) => Promise<string>;
  cancel: (notificationId: string) => Promise<void>;
  cancelAll?: () => Promise<void>;
};

export async function updateReminderPreference(
  previous: ReminderPreference,
  enabled: boolean,
  intervalMinutes: number,
  language: string,
  adapter: ReminderAdapter,
): Promise<{ preference: ReminderPreference; permissionDenied: boolean }> {
  if (!isValidReminderInterval(intervalMinutes)) {
    throw new RangeError("Choose a supported reminder interval.");
  }

  if (!enabled) {
    if (previous.notificationId) await adapter.cancel(previous.notificationId);
    return {
      preference: { enabled: false, intervalMinutes, notificationId: null },
      permissionDenied: false,
    };
  }

  let permission = await adapter.getPermission();
  if (permission === "undetermined") permission = await adapter.requestPermission();
  if (permission !== "granted") {
    if (previous.notificationId) await adapter.cancel(previous.notificationId);
    return {
      preference: { enabled: false, intervalMinutes, notificationId: null },
      permissionDenied: true,
    };
  }

  const notificationId = await adapter.schedule(
    reminderBody(language),
    intervalMinutes,
  );
  if (previous.notificationId) {
    try {
      await adapter.cancel(previous.notificationId);
    } catch (error) {
      await adapter.cancel(notificationId);
      throw error;
    }
  }
  return {
    preference: { enabled: true, intervalMinutes, notificationId },
    permissionDenied: false,
  };
}
