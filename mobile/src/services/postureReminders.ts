import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import {
  defaultReminderPreference,
  isValidReminderInterval,
  updateReminderPreference,
  type ReminderAdapter,
  type ReminderPreference,
} from "../domain/postureReminders";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

const preferenceKey = "spinetest.posture-reminder.v1";

const adapter: ReminderAdapter = {
  async getPermission() {
    const { status } = await Notifications.getPermissionsAsync();
    return status === "granted" ? "granted" : status === "undetermined" ? "undetermined" : "denied";
  },
  async requestPermission() {
    const { status } = await Notifications.requestPermissionsAsync();
    return status === "granted" ? "granted" : "denied";
  },
  schedule(body, intervalMinutes) {
    return Notifications.scheduleNotificationAsync({
      content: { title: "SpineTest", body, sound: true },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: intervalMinutes * 60,
        repeats: true,
      },
    });
  },
  cancel: (notificationId) =>
    Notifications.cancelScheduledNotificationAsync(notificationId),
};

export async function loadReminderPreference(): Promise<ReminderPreference> {
  const stored = await AsyncStorage.getItem(preferenceKey);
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
    ) {
      return parsed as ReminderPreference;
    }
  } catch {
    // Ignore a corrupt preference and use the safe, disabled default.
  }
  return defaultReminderPreference;
}

export async function saveReminderPreference(
  previous: ReminderPreference,
  enabled: boolean,
  intervalMinutes: number,
  language: string,
) {
  const result = await updateReminderPreference(
    previous,
    enabled,
    intervalMinutes,
    language,
    adapter,
  );
  await AsyncStorage.setItem(preferenceKey, JSON.stringify(result.preference));
  return result;
}
