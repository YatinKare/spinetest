import React from "react";
import { Pressable, Text, View } from "react-native";
import i18n from "../i18n";
import { colors, styles } from "../theme";

export function RecoveryScreen({ onReload }: { onReload: () => void }) {
  // Resolve the language at render time, including failures during language loading.
  const t = i18n.getFixedT(i18n.language?.startsWith("en") ? "en" : "ko");
  return (
    <View testID="app-recovery" style={[styles.screen, { justifyContent: "center", padding: 22 }]}>
      <View style={[styles.card, { padding: 24, gap: 18 }]}>
        <View accessible={false} style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.pale, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ fontSize: 26, color: colors.blue }}>↻</Text>
        </View>
        <Text accessibilityRole="header" style={styles.title}>{t("Something went wrong")}</Text>
        <Text style={styles.subtitle}>{t("Your saved assessments are still on this device. Reload to try again.")}</Text>
        <Pressable accessibilityRole="button" onPress={onReload} style={({ pressed }) => ({ minHeight: 54, borderRadius: 21, backgroundColor: colors.blue, alignItems: "center", justifyContent: "center", padding: 15, opacity: pressed ? 0.75 : 1 })}>
          <Text style={{ color: colors.white, fontSize: 16, fontWeight: "700" }}>{t("Reload app")}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export class ErrorBoundary extends React.Component<React.PropsWithChildren, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <RecoveryScreen onReload={() => this.setState({ failed: false })} />
      : this.props.children;
  }
}
