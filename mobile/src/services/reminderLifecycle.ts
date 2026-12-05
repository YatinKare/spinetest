import {
  defaultReminderPreference,
  isValidReminderInterval,
  updateReminderPreference,
  type ReminderAdapter,
  type ReminderPreference,
} from "../domain/postureReminders";

const preferenceKey = "spinetest.posture-reminder.v1";
type PreferenceStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<unknown>;
  removeItem: (key: string) => Promise<unknown>;
};

// All mutations share a queue and read the current ID from storage. A mounted
// Settings card may still hold an older ID after a language change.
export function createReminderLifecycle(storage: PreferenceStorage, adapter: ReminderAdapter) {
  let pending: Promise<unknown> = Promise.resolve();
  function serialize<T>(operation: () => Promise<T>): Promise<T> {
    const next = pending.then(operation);
    pending = next.catch(() => {});
    return next;
  }
  async function load(): Promise<ReminderPreference> {
    const stored = await storage.getItem(preferenceKey);
    if (!stored) return defaultReminderPreference;
    try {
      const parsed: unknown = JSON.parse(stored);
      if (
        typeof parsed === "object" && parsed !== null &&
        "enabled" in parsed && typeof parsed.enabled === "boolean" &&
        "intervalMinutes" in parsed && typeof parsed.intervalMinutes === "number" &&
        isValidReminderInterval(parsed.intervalMinutes) &&
        "notificationId" in parsed &&
        (parsed.notificationId === null || typeof parsed.notificationId === "string")
      ) return parsed as ReminderPreference;
    } catch {
      // Ignore a corrupt preference and use the safe, disabled default.
    }
    return defaultReminderPreference;
  }
  async function update(previous: ReminderPreference, enabled: boolean, interval: number, language: string) {
    const result = await updateReminderPreference(previous, enabled, interval, language, adapter);
    try {
      await storage.setItem(preferenceKey, JSON.stringify(result.preference));
    } catch (error) {
      // Never leave an untracked repeating notification after a failed save.
      if (result.preference.notificationId) await adapter.cancel(result.preference.notificationId);
      throw error;
    }
    return result;
  }
  return {
    load: () => serialize(load),
    save: (enabled: boolean, interval: number, language: string) => serialize(async () =>
      update(await load(), enabled, interval, language)),
    resyncLanguage: (language: string) => serialize(async () => {
      const previous = await load();
      if (previous.enabled) await update(previous, true, previous.intervalMinutes, language);
    }),
    clear: () => serialize(async () => {
      const previous = await load();
      if (adapter.cancelAll) await adapter.cancelAll();
      else if (previous.notificationId) await adapter.cancel(previous.notificationId);
      // Keep the ID available for retry if cancellation fails.
      await storage.removeItem(preferenceKey);
    }),
  };
}
