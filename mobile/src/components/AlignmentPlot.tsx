import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import Svg, { Circle, Line, Polyline, Text as SvgText } from "react-native-svg";
import { type Assessment, landmarks } from "../domain/assessment";
import { colors, styles } from "../theme";

export function AlignmentPlot({ assessment }: { assessment: Assessment }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<number | null>(null);
  const points = assessment.photo.points;
  const minX = Math.min(...points.map((p) => p.x)),
    maxX = Math.max(...points.map((p) => p.x));
  const top = points[0],
    bottom = points[2];
  const scale = Math.min(
    230 / Math.max(1, maxX - minX),
    220 / (bottom.y - top.y),
  );
  const center = (minX + maxX) / 2;
  const mapped = points.map((p) => ({
    x: 160 + (p.x - center) * scale,
    y: 35 + (p.y - top.y) * scale,
  }));
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.h2}>{t("Standing alignment")}</Text>
        <Text style={styles.small}>{t("Rear view")}</Text>
      </View>
      <Svg
        width="100%"
        height={290}
        viewBox="0 0 320 290"
        accessibilityLabel={t("Standing alignment plot of five marked landmarks. Dashed line connects neck and lower back.")}
      >
        {[60, 110, 160, 210, 260].map((x) => (
          <Line key={x} x1={x} y1="20" x2={x} y2="260" stroke={colors.line} />
        ))}
        <Line
          x1={mapped[0]!.x}
          y1={mapped[0]!.y}
          x2={mapped[2]!.x}
          y2={mapped[2]!.y}
          stroke="#8C9CBB"
          strokeWidth="2"
          strokeDasharray="5 5"
        />
        <Polyline
          points={mapped
            .slice(0, 3)
            .map((p) => `${p.x},${p.y}`)
            .join(" ")}
          fill="none"
          stroke={colors.blue}
          strokeWidth="2.5"
        />
        <Line
          x1={mapped[3]!.x}
          y1={mapped[3]!.y}
          x2={mapped[4]!.x}
          y2={mapped[4]!.y}
          stroke="#A6B9EF"
          strokeWidth="2"
        />
        {mapped.map((p, i) => (
          <React.Fragment key={i}>
            <Circle
              cx={p.x}
              cy={p.y}
              r="20"
              fill="transparent"
              onPress={() => setSelected(i)}
              accessibilityLabel={t(landmarks[i]!.title)}
            />
            <Circle
              pointerEvents="none"
              cx={p.x}
              cy={p.y}
              r="6"
              fill={colors.blue}
              stroke="white"
              strokeWidth="2"
            />
            <SvgText
              pointerEvents="none"
              x={p.x + 10}
              y={p.y + 4}
              fontSize="11"
              fill={colors.navy}
            >
              {i + 1}
            </SvgText>
          </React.Fragment>
        ))}
        <SvgText x="28" y="282" fill={colors.muted} fontSize="11">
          {t("Person’s left")}
        </SvgText>
        <SvgText x="214" y="282" fill={colors.muted} fontSize="11">
          {t("Person’s right")}
        </SvgText>
      </Svg>
      <Text style={styles.small}>
        {selected === null
          ? t("Tap a landmark to identify it. Dashed line: neck to lower-back reference.")
          : `${selected + 1}. ${t(landmarks[selected]!.title)}`}
      </Text>
    </View>
  );
}
