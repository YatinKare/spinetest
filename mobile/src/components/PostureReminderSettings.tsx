import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Linking, Pressable, Switch, Text, View } from "react-native";
import {
  defaultReminderPreference,
  REMINDER_INTERVALS,
  reminderBody,
  type ReminderPreference,
} from "../domain/postureReminders";
import {
  loadReminderPreference,
  saveReminderPreference,
} from "../services/postureReminders";
import { colors, styles } from "../theme";

export function PostureReminderSettings() {
  const { t, i18n } = useTranslation();
  const [preference, setPreference] = useState<ReminderPreference>(defaultReminderPreference);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);

  useEffect(() => {
    let active = true;
    setLoaded(false);
    void loadReminderPreference().then((value) => {
      if (!active) return;
      setPreference(value);
      setLoaded(true);
    }).catch(() => { if (active) setLoaded(true); });
    return () => { active = false; };
  }, [i18n.language]);

  async function update(enabled: boolean, intervalMinutes = preference.intervalMinutes) {
    if (!loaded || busy) return;
    setBusy(true);
    setPermissionDenied(false);
    try {
      const result = await saveReminderPreference(
        enabled,
        intervalMinutes,
        i18n.language,
      );
      setPreference(result.preference);
      setPermissionDenied(result.permissionDenied);
    } catch {
      setPermissionDenied(false);
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={[styles.h2, { flex: 1 }]}>{t("Posture reminders")}</Text>
        <Switch
          accessibilityLabel={t("Posture reminders")}
          value={preference.enabled}
          disabled={!loaded || busy}
          onValueChange={(enabled) => void update(enabled)}
          trackColor={{ true: colors.blue }}
        />
      </View>
      <Text style={styles.body}>{t("Get one reminder with both posture tips.")}</Text>
      <Text style={styles.small}>{reminderBody(i18n.language)}</Text>
      <Text style={styles.small}>{t("Reminder interval")}</Text>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {REMINDER_INTERVALS.map((interval) => {
          const selected = preference.intervalMinutes === interval;
          return (
            <Pressable
              key={interval}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: !loaded || busy }}
              disabled={!loaded || busy}
              onPress={() => void update(preference.enabled, interval)}
              style={{
                minHeight: 44,
                minWidth: 62,
                paddingHorizontal: 14,
                justifyContent: "center",
                alignItems: "center",
                borderRadius: 14,
                borderWidth: 1,
                borderColor: selected ? colors.blue : colors.line,
                backgroundColor: selected ? colors.pale : colors.white,
              }}
            >
              <Text style={{ color: selected ? colors.blue : colors.text, fontWeight: "700" }}>
                {t("{{minutes}} min", { minutes: interval })}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {permissionDenied && (
        <View style={{ gap: 8 }}>
          <Text accessibilityRole="alert" style={styles.error}>
            {t("Notifications are off. Allow them in your device settings to receive reminders.")}
          </Text>
          <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()}>
            <Text style={{ color: colors.blue, fontWeight: "700" }}>{t("Open Settings")}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
