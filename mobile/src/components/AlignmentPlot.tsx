import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, Text, View } from "react-native";
import Svg, { Circle, Line, Polyline, Text as SvgText } from "react-native-svg";
import { type Assessment, landmarks } from "../domain/assessment";
import { colors, styles } from "../theme";

const plot = { left: 70, right: 250, top: 50, bottom: 250 };
const horizontalTicks = [-40, -20, 0, 20, 40];
const verticalTicks = [0, 50, 100];

export function AlignmentPlot({ assessment }: { assessment: Assessment }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<number | null>(null);
  const [explanationOpen, setExplanationOpen] = useState(false);
  const points = assessment.photo.points;
  const top = points[0];
  const bottom = points[2];
  const referenceLength = Math.hypot(bottom.x - top.x, bottom.y - top.y);
  const scale = (plot.bottom - plot.top) / referenceLength;
  const centerX = (top.x + bottom.x) / 2;
  const mapped = points.map((point) => ({
    x: 160 + (point.x - centerX) * scale,
    y: plot.top + (point.y - top.y) * scale,
  }));
  const selectedLandmark = selected === null ? null : landmarks[selected]!;

  return (
    <View style={styles.card}>
      <Svg
        width="100%"
        height={340}
        viewBox="0 0 320 340"
        accessibilityLabel={t("Standing alignment plot of five marked landmarks. Dashed line connects neck and lower back.")}
      >
        {horizontalTicks.map((tick) => {
          const x = 160 + (tick / 100) * referenceLength * scale;
          return (
            <React.Fragment key={`x-${tick}`}>
              <Line x1={x} y1={plot.top} x2={x} y2={plot.bottom} stroke={colors.line} />
              <Line x1={x} y1={plot.top - 3} x2={x} y2={plot.top + 3} stroke={colors.muted} />
              <SvgText x={x} y={plot.top - 7} textAnchor="middle" fill={colors.muted} fontSize="10">
                {tick > 0 ? `+${tick}` : tick}
              </SvgText>
            </React.Fragment>
          );
        })}
        {verticalTicks.map((tick) => {
          const y = plot.top + (tick / 100) * referenceLength * scale;
          return (
            <React.Fragment key={`y-${tick}`}>
              <Line x1={plot.left} y1={y} x2={plot.right} y2={y} stroke={colors.line} />
              <Line x1={157} y1={y} x2={163} y2={y} stroke={colors.muted} />
              <SvgText x={plot.left - 8} y={y + 4} textAnchor="end" fill={colors.muted} fontSize="10">
                {tick}
              </SvgText>
            </React.Fragment>
          );
        })}
        <Line x1="160" y1={plot.top} x2="160" y2={plot.bottom} stroke={colors.navy} strokeWidth="1.5" />
        <Line x1={plot.left} y1={plot.top} x2={plot.right} y2={plot.top} stroke={colors.navy} strokeWidth="1.5" />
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
          points={mapped.slice(0, 3).map((point) => `${point.x},${point.y}`).join(" ")}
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
        {mapped.map((point, index) => {
          const isSelected = selected === index;
          return (
            <React.Fragment key={index}>
              {isSelected && (
                <Circle pointerEvents="none" cx={point.x} cy={point.y} r="13" fill={colors.blue} opacity="0.18" />
              )}
              <Circle
                cx={point.x}
                cy={point.y}
                r="20"
                fill="transparent"
                onPress={() => {
                  setSelected(index);
                  setExplanationOpen(false);
                }}
                accessible
                accessibilityLabel={t("Landmark {{number}}: {{name}}", { number: index + 1, name: t(landmarks[index]!.title) })}
              />
              <Circle
                pointerEvents="none"
                cx={point.x}
                cy={point.y}
                r={isSelected ? 8 : 6}
                fill={isSelected ? colors.navy : colors.blue}
                stroke="white"
                strokeWidth="2"
              />
              <SvgText pointerEvents="none" x={point.x + 10} y={point.y + 4} fontSize="11" fill={colors.navy}>
                {index + 1}
              </SvgText>
            </React.Fragment>
          );
        })}
        <SvgText x="30" y="15" fill={colors.muted} fontSize="10">
          {t("Down from neck (% of reference length)")}
        </SvgText>
        <SvgText x="85" y="286" textAnchor="middle" fill={colors.muted} fontSize="9">
          {t("Person’s left")}
        </SvgText>
        <SvgText x="235" y="286" textAnchor="middle" fill={colors.muted} fontSize="9">
          {t("Person’s right")}
        </SvgText>
        <SvgText x="160" y="309" textAnchor="middle" fill={colors.muted} fontSize="10">
          {t("Horizontal offset (% of reference length)")}
        </SvgText>
      </Svg>
      {!selectedLandmark && (
        <Text style={styles.small}>{t("Horizontal zero is the neck-to-lower-back midpoint; vertical zero is the base of the neck. Values are photo-coordinate percentages of that reference length.")}</Text>
      )}
      {selectedLandmark && !explanationOpen && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("Read about {{landmark}}", { landmark: t(selectedLandmark.title) })}
          onPress={() => setExplanationOpen(true)}
          style={{ borderTopWidth: 1, borderColor: colors.line, marginTop: 12, paddingTop: 12 }}
        >
          <Text style={[styles.body, { color: colors.blue, fontWeight: "700" }]}>
            {selected! + 1}. {t(selectedLandmark.title)} ›
          </Text>
          <Text style={styles.small}>{t("Open landmark explanation")}</Text>
        </Pressable>
      )}
      {selectedLandmark && explanationOpen && (
        <View style={{ borderTopWidth: 1, borderColor: colors.line, marginTop: 12, paddingTop: 12 }}>
          <View style={[styles.row, { alignItems: "flex-start" }]}>
            <Text style={[styles.body, { flex: 1, fontWeight: "700" }]}>
              {selected! + 1}. {t(selectedLandmark.title)}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Close landmark explanation")}
              onPress={() => {
                setExplanationOpen(false);
                setSelected(null);
              }}
              hitSlop={8}
            >
              <Text style={[styles.body, { color: colors.blue }]}>{t("Close")}</Text>
            </Pressable>
          </View>
          <Text style={[styles.small, { marginTop: 6 }]}>{t(`${selectedLandmark.id} explanation`)}</Text>
        </View>
      )}
    </View>
  );
}
