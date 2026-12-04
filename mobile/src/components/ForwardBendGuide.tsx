import React from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { type Region, regionLabels, regions } from "../domain/assessment";
import { colors, styles } from "../theme";
import { InstructionScene, phoneSideColors } from "./InstructionScene";

export function ForwardBendGuide({
  region = "thoracic",
  animated = true,
  height = 260,
  compact = false,
}: {
  region?: Region;
  animated?: boolean;
  height?: number;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ width: "100%", gap: compact ? 6 : 10 }}>
      <InstructionScene
        key={`bend-${region}`}
        pose="forwardBend"
        play={animated}
        height={height}
        region={region}
        accessibilityLabel={t(
          "Forward bend, feet hip-width apart and knees extended. Upright landscape phone at the {{region}} prominence, charging port toward the person’s left, spine between thumbs.",
          { region: t(regionLabels[region]).toLowerCase() },
        )}
      />
      {!compact && <Text style={styles.small}>{t(region === "thoracic"
        ? "Thoracic T1–T12: place at the most prominent rib hump."
        : "Lumbar L1–L5: place at the most prominent lumbar muscle prominence.")}</Text>}
      <View style={{ flexDirection: "row", gap: 6 }}>
        {regions.map((key) => {
          const selected = key === region;
          return (
            <View
              key={key}
              style={{
                flex: 1,
                minHeight: 36,
                justifyContent: "center",
                alignItems: "center",
                borderRadius: 10,
                borderWidth: 1,
                borderColor: selected ? colors.blue : "#D9E1EF",
                backgroundColor: selected ? "#E8EEFF" : colors.white,
                paddingHorizontal: 4,
              }}
            >
              <Text
                accessibilityState={{ selected }}
                numberOfLines={1}
                style={[
                  styles.small,
                  {
                    color: selected ? colors.blue : colors.muted,
                    fontWeight: selected ? "700" : "500",
                    fontSize: 11,
                  },
                ]}
              >
                {t(regionLabels[key])}
              </Text>
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 12 }}>
        {(["charger", "opposite"] as const).map((side) => <View key={side} style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: phoneSideColors[side] }} />
          <Text style={styles.small}>{t(side === "charger" ? "Charger-port side" : "Opposite side")}</Text>
        </View>)}
      </View>
      {!compact && <Text style={[styles.small, { textAlign: "center" }]}>
        {t("Upright landscape · charging port toward person’s left · spine between thumbs")}
      </Text>}
    </View>
  );
}
