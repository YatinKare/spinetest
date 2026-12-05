import React from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { useTranslation } from "react-i18next";
import { type Region, regionLabels } from "../domain/assessment";
import { colors } from "../theme";
import { InstructionScene } from "./InstructionScene";

/**
 * Compact, informational 3D forward-bend region card used during active
 * landscape measurement (Slides 6 & 7) and the Part 2 handoff interstitial.
 * Zero fake button styling and zero status dots.
 */
export function ForwardBendGuide({
  region = "thoracic",
  height = 84,
  width = 108,
  compact = true,
  style,
}: {
  region?: Region;
  animated?: boolean;
  height?: number;
  width?: number;
  compact?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { t } = useTranslation();
  const isLumbar = region === "lumbar";
  const label = t(
    "Forward bend, feet hip-width apart and knees extended. Upright landscape phone at the {{region}} prominence, charging port toward the person’s left, spine between thumbs.",
    { region: t(regionLabels[region]).toLowerCase() },
  );

  if (!compact) {
    return (
      <InstructionScene
        pose="forwardBend"
        play={false}
        height={height}
        region={region}
        accessibilityLabel={label}
        style={[{ borderRadius: 18, borderWidth: 1, borderColor: "#E4E0D8" }, style]}
      />
    );
  }

  return (
    <View style={[guideStyles.card, style]}>
      <View style={{ width, height }}>
        <InstructionScene
          pose="forwardBend"
          play={false}
          height={height}
          region={region}
          accessibilityLabel={label}
          style={{ borderRadius: 12, borderWidth: 1, borderColor: "#E4E0D8" }}
        />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={guideStyles.title}>
          {t(isLumbar ? "Lower Back" : "Middle Back")}
        </Text>
        <Text style={guideStyles.cue}>
          {t(
            isLumbar
              ? "Highest lower-back spot · spine between thumbs"
              : "Highest rib area · spine between thumbs · rest lightly",
          )}
        </Text>
      </View>
    </View>
  );
}

const guideStyles = StyleSheet.create({
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 18,
    padding: 9,
  },
  title: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.navy,
  },
  cue: {
    fontSize: 11.5,
    lineHeight: 16,
    color: colors.muted,
  },
});
