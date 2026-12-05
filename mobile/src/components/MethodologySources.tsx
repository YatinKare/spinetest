import React, { useState } from "react";
import { Modal, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { methodologySections, methodologySources } from "../domain/methodology";
import { openExternalURL } from "../services/externalLinks";
import { colors, styles } from "../theme";
import { Header } from "./UI";

export function MethodologySources({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={styles.screen}>
        <Header title={t("Methodology & Sources")} onBack={onClose} backLabel={t("Done")} />
        <ScrollView contentContainerStyle={styles.content}>
          {methodologySections.map(({ title, body }) => (
            <View key={title} style={{ gap: 8 }}>
              <Text accessibilityRole="header" style={styles.h2}>{t(title)}</Text>
              <Text style={styles.body}>{t(body)}</Text>
            </View>
          ))}
          <View style={styles.card}>
            <Text accessibilityRole="header" style={styles.h2}>{t("Published sources")}</Text>
            {methodologySources.map(({ title, detail, url }) => (
              <Pressable key={url} accessibilityRole="link" onPress={() => void openExternalURL(url)}
                style={({ pressed }) => ({ gap: 4, paddingVertical: 8, opacity: pressed ? 0.65 : 1 })}>
                <Text style={[styles.body, { color: colors.blue, fontWeight: "600" }]}>{title} ↗</Text>
                <Text style={styles.small}>{t(detail)}</Text>
              </Pressable>
            ))}
          </View>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

export function MethodologyLink() {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  return (
    <>
      <Pressable accessibilityRole="button" onPress={() => setVisible(true)}
        style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", opacity: pressed ? 0.65 : 1 })}>
        <Text style={[styles.body, { color: colors.blue, fontWeight: "600" }]}>{t("Methodology & Sources")} ›</Text>
      </Pressable>
      <MethodologySources visible={visible} onClose={() => setVisible(false)} />
    </>
  );
}
