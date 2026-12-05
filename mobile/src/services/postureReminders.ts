import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import type { ReminderAdapter } from "../domain/postureReminders";
import { createReminderLifecycle } from "./reminderLifecycle";

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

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
  // Posture reminders are the app’s only scheduled notifications. A full wipe
  // also removes older orphan schedules whose ID is no longer in storage.
  cancelAll: () => Notifications.cancelAllScheduledNotificationsAsync(),
  cancel: (notificationId) =>
    Notifications.cancelScheduledNotificationAsync(notificationId),
};

const lifecycle = createReminderLifecycle(AsyncStorage, adapter);
export const loadReminderPreference = lifecycle.load;
export const saveReminderPreference = lifecycle.save;
export const resyncReminderLanguage = lifecycle.resyncLanguage;
export const clearPostureReminder = lifecycle.clear;
