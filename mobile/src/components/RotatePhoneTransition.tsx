import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { colors, styles } from "../theme";
import { PhoneFlipScene } from "./InstructionScene";

/**
 * Slide 4 (Flip Phone) & portrait return screen using the real 3D Filament phone
 * + 3D clockwise rotation arrow (zero 2D SVG/View phone shapes).
 */
export function RotatePhoneTransition({
  toLandscape,
  onContinue,
  continueBusy = false,
}: {
  toLandscape: boolean;
  onContinue?: () => void;
  continueBusy?: boolean;
}) {
  const { t } = useTranslation();
  const [replayToken, setReplayToken] = useState(0);

  if (!toLandscape) {
    return (
      <View style={[styles.screen, flipStyles.returnWrap]}>
        <Text accessibilityRole="header" style={[styles.h2, { textAlign: "center" }]}>
          {t("Turn your phone upright")}
        </Text>
        <Text style={[styles.body, { textAlign: "center", color: colors.muted }]}>
          {t("Returning to your assessment")}
        </Text>
      </View>
    );
  }

  return (
    <View style={flipStyles.container}>
      <View style={flipStyles.center}>
        <PhoneFlipScene
          mode="flip"
          replayToken={replayToken}
          height={232}
          accessibilityLabel={t("Rotate 90° clockwise with the screen facing you.")}
        >
          <View style={flipStyles.hudTop} pointerEvents="box-none">
            <View />
            <Pressable
              testID="flip-replay-btn"
              accessibilityRole="button"
              onPress={() => setReplayToken((n) => n + 1)}
              style={({ pressed }) => [flipStyles.replayBtn, { opacity: pressed ? 0.72 : 1 }]}
            >
              <Text style={flipStyles.replayText}>↻ {t("Replay")}</Text>
            </Pressable>
          </View>
        </PhoneFlipScene>

        <View style={flipStyles.copyBlock}>
          <Text style={flipStyles.eyebrow}>{t("Step 4 · Rotate")}</Text>
          <Text accessibilityRole="header" style={flipStyles.title}>
            {t("Turn your phone sideways")}
          </Text>
          <Text style={flipStyles.lead}>
            {t("Rotate 90° clockwise with the screen facing you.")}
          </Text>
        </View>

        <View style={flipStyles.callout}>
          <Text style={flipStyles.calloutText}>
            {t("Charging port toward the patient’s left")}
          </Text>
        </View>
      </View>

      {onContinue && (
        <View style={flipStyles.ctaWrap}>
          <Pressable
            testID="flip-continue-btn"
            accessibilityRole="button"
            accessibilityState={{ disabled: continueBusy }}
            disabled={continueBusy}
            onPress={onContinue}
            style={({ pressed }) => [
              flipStyles.primaryBtn,
              { opacity: continueBusy ? 0.5 : pressed ? 0.84 : 1 },
            ]}
          >
            <Text style={flipStyles.primaryBtnText}>
              {t("Continue to calibrate")}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const flipStyles = StyleSheet.create({
  returnWrap: {
    justifyContent: "center",
    alignItems: "center",
    gap: 10,
    padding: 28,
  },
  container: {
    flex: 1,
    justifyContent: "space-between",
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  hudTop: {
    position: "absolute",
    top: 10,
    left: 10,
    right: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  replayBtn: {
    backgroundColor: "rgba(255, 255, 255, 0.92)",
    borderWidth: 1,
    borderColor: "rgba(22, 33, 59, 0.10)",
    borderRadius: 999,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  replayText: {
    fontSize: 11.5,
    fontWeight: "700",
    color: colors.blue,
  },
  copyBlock: {
    alignItems: "center",
    gap: 5,
    paddingHorizontal: 8,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.9,
    textTransform: "uppercase",
    color: colors.blue,
  },
  title: {
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: -0.5,
    color: colors.navy,
    textAlign: "center",
  },
  lead: {
    fontSize: 13.5,
    lineHeight: 20,
    color: colors.muted,
    textAlign: "center",
  },
  callout: {
    backgroundColor: "#FFF2E6",
    borderWidth: 1,
    borderColor: "#FAD7B8",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  calloutText: {
    fontSize: 12.5,
    fontWeight: "700",
    color: "#9A4809",
  },
  ctaWrap: {
    paddingTop: 10,
  },
  primaryBtn: {
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.blue,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: colors.blue,
    shadowOpacity: 0.24,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 3,
  },
  primaryBtnText: {
    color: colors.white,
    fontSize: 15.5,
    fontWeight: "700",
  },
});
