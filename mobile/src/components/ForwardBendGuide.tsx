import React from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { type Region, regionLabels, regions } from "../domain/assessment";
import { colors, styles } from "../theme";
import { InstructionScene } from "./InstructionScene";

export function ForwardBendGuide({
  region = "thoracic",
  animated = true,
}: {
  region?: Region;
  animated?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ width: "100%", gap: 10 }}>
      <InstructionScene
        key={`bend-${region}`}
        pose="forwardBend"
        play={animated}
        height={260}
        region={region}
        accessibilityLabel={t(
          "Forward bend with knees straight and hands together. Phone across the {{region}}, screen up, top toward the person’s left.",
          { region: t(regionLabels[region]).toLowerCase() },
        )}
      />
      <Text style={styles.small}>{t(region === "thoracic"
        ? "Thoracic T1–T12: place at the most prominent rib hump."
        : "Lumbar L1–L5: place at the most prominent lumbar muscle prominence.")}</Text>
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
      <Text style={[styles.small, { textAlign: "center" }]}>
        {t("Screen up · long edge across back · phone top toward person’s left")}
      </Text>
    </View>
  );
}
