import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Pressable, Text, View } from "react-native";
import type { Assessment } from "../domain/assessment";
import { localeForLanguage } from "../i18n";
import { colors, styles } from "../theme";

export function AssessmentActions({ assessment, onDelete }: {
  assessment: Assessment;
  onDelete: (id: string) => Promise<void>;
}) {
  const { t, i18n } = useTranslation();
  const [busy, setBusy] = useState(false);
  const date = new Date(assessment.createdAt).toLocaleString(localeForLanguage(i18n.language));
  function confirmDelete() {
    Alert.alert(t("Delete this assessment?"), t("This deletes the photo and observations from {{date}} on this device. Shared PDFs are unaffected.", { date }), [
      { text: t("Cancel"), style: "cancel" },
      { text: t("Delete"), style: "destructive", onPress: () => {
        setBusy(true);
        void onDelete(assessment.id)
          .catch(() => Alert.alert(t("Could not delete"), t("Try again.")))
          .finally(() => setBusy(false));
      } },
    ]);
  }
  return (
    <View style={{ paddingHorizontal: 22, paddingVertical: 8, backgroundColor: colors.white, borderBottomWidth: 1, borderColor: colors.line }}>
      <Text style={styles.small}>{date}</Text>
      <Pressable testID="delete-assessment" accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={confirmDelete}
        style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", opacity: busy || pressed ? 0.5 : 1 })}>
        <Text style={[styles.error, { fontWeight: "600" }]}>{t(busy ? "Deleting assessment…" : "Delete this assessment")}</Text>
      </Pressable>
    </View>
  );
}
