import React, { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { LiquidGlassView, isLiquidGlassSupported } from "@callstack/liquid-glass";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, styles } from "../theme";

export function Glass({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const [reduceTransparency, setReduceTransparency] = useState(true);
  useEffect(() => {
    let mounted = true;
    AccessibilityInfo.isReduceTransparencyEnabled().then((value) => {
      if (mounted) setReduceTransparency(value);
    });
    const listener = AccessibilityInfo.addEventListener(
      "reduceTransparencyChanged",
      setReduceTransparency,
    );
    return () => {
      mounted = false;
      listener.remove();
    };
  }, []);
  return isLiquidGlassSupported && !reduceTransparency ? (
    <LiquidGlassView
      effect="regular"
      interactive
      style={[ui.glass, style]}
    >
      {children}
    </LiquidGlassView>
  ) : (
    <View
      style={[
        ui.glass,
        {
          backgroundColor: reduceTransparency
            ? colors.white
            : "rgba(255,255,255,0.92)",
          borderWidth: 1,
          borderColor: colors.line,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}
export function Button({
  label,
  onPress,
  secondary,
  disabled,
  busy,
}: {
  label: string;
  onPress: () => void;
  secondary?: boolean;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || busy }}
      disabled={disabled || busy}
      onPress={onPress}
      style={({ pressed }) => [
        ui.button,
        secondary && ui.secondary,
        { opacity: disabled || busy ? 0.45 : pressed ? 0.75 : 1 },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={secondary ? colors.blue : colors.white} />
      ) : (
        <Text style={[ui.buttonText, secondary && { color: colors.blue }]}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}
export function BottomAction(props: React.ComponentProps<typeof Button>) {
  const insets = useSafeAreaInsets();
  return (
    <Glass
      style={{
        marginHorizontal: 16,
        marginTop: 10,
        marginBottom: Math.max(10, insets.bottom),
        padding: 8,
        borderRadius: 28,
      }}
    >
      <Button {...props} />
    </Glass>
  );
}
export function Header({
  title,
  onBack,
  backLabel = "Back",
  backDisabled = false,
}: {
  title: string;
  onBack?: () => void;
  backLabel?: string;
  backDisabled?: boolean;
}) {
  return (
    <View style={ui.header}>
      {onBack ? (
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: backDisabled }}
          disabled={backDisabled}
          onPress={onBack}
          hitSlop={12}
          style={{ opacity: backDisabled ? 0.4 : 1 }}
        >
          <Text style={ui.back}>‹ {backLabel}</Text>
        </Pressable>
      ) : (
        <View style={{ width: 54 }} />
      )}
      <Text style={ui.headerTitle}>{title}</Text>
      <View style={{ width: 54 }} />
    </View>
  );
}
export function Empty({ title, detail }: { title: string; detail: string }) {
  return (
    <View style={[styles.card, { margin: 22, paddingVertical: 36 }]}>
      <Text style={styles.h2}>{title}</Text>
      <Text style={styles.subtitle}>{detail}</Text>
    </View>
  );
}
const ui = StyleSheet.create({
  glass: { borderRadius: 25, overflow: "hidden" },
  button: {
    minHeight: 54,
    paddingVertical: 15,
    paddingHorizontal: 20,
    backgroundColor: colors.blue,
    borderRadius: 21,
    alignItems: "center",
    justifyContent: "center",
  },
  secondary: { backgroundColor: colors.pale },
  buttonText: {
    color: "white",
    fontSize: 16,
    fontWeight: "700",
    textAlign: "center",
  },
  header: {
    minHeight: 54,
    paddingHorizontal: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  headerTitle: {
    fontSize: 15,
    color: colors.navy,
    fontWeight: "600",
    flex: 1,
    textAlign: "center",
  },
  back: { color: colors.blue, fontSize: 16 },
});
