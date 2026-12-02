import React, { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Svg, { Circle, Ellipse, Line, Polygon, Text as SvgText } from "react-native-svg";
import { type Assessment, type Region, regionLabels, regions } from "../domain/assessment";
import { regionalDegrees, rotationDirection, signedDegrees } from "../domain/history";
import { projectSpine } from "../domain/spineGeometry";
import { colors, styles } from "../theme";

const initialRotation = { yaw: -0.35, pitch: -0.08 };
const shade = (selected: boolean, light: number, regional: boolean) => {
  const rgb = selected ? [49, 94, 251] : regional ? [171, 191, 222] : [198, 209, 226];
  return `rgb(${rgb.map((channel) => Math.round(channel * light)).join(",")})`;
};

export function SpineView({ assessment }: { assessment: Assessment }) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<Region>(() => regions.find((region) => regionalDegrees(assessment, region) !== null) ?? "upperThoracic");
  const [rotation, setRotation] = useState(initialRotation);
  const [width, setWidth] = useState(0);
  const rotationRef = useRef(rotation);
  rotationRef.current = rotation;
  const start = useRef(rotation);
  const geometry = useMemo(() => projectSpine(rotation.yaw, rotation.pitch), [rotation]);
  const value = regionalDegrees(assessment, selected);
  const pan = Gesture.Pan().minDistance(7).maxPointers(1).runOnJS(true)
    .onStart(() => { start.current = rotationRef.current; })
    .onUpdate((event) => {
      setRotation({
        yaw: (start.current.yaw + event.translationX * 0.012) % (Math.PI * 2),
        pitch: Math.max(-0.6, Math.min(0.6, start.current.pitch - event.translationY * 0.008)),
      });
    });
  const tap = Gesture.Tap().maxDistance(7).runOnJS(true).onEnd((event, success) => {
    if (!success || !width) return;
    const x = event.x * 340 / width;
    const y = event.y * 340 / width;
    const nearest = geometry.anchors.reduce<{ distance: number; region: Region } | null>((best, anchor) => {
      const distance = Math.hypot(anchor.x - x, anchor.y - y);
      return best === null || distance < best.distance ? { distance, region: anchor.region } : best;
    }, null);
    if (nearest && nearest.distance <= 32) setSelected(nearest.region);
    // Labels are also direct regional targets.
    if (x >= 204 && x <= 338) {
      const index = [88, 168, 247].findIndex((labelY) => Math.abs(labelY - y) <= 26);
      if (index >= 0) setSelected(regions[index]!);
    }
  });

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={[styles.h2, { flex: 1 }]}>{t("Regional rotation")}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={t("Reset spine view")} onPress={() => setRotation(initialRotation)} style={spine.reset}>
          <Text style={spine.resetText}>{t("Reset view")}</Text>
        </Pressable>
      </View>
      <GestureDetector gesture={Gesture.Race(pan, tap)}>
        <View
          style={{ width: "100%", aspectRatio: 1 }}
          onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel={t("Rotatable schematic spine and pelvis")}
          accessibilityHint={t("Drag to rotate. Use the region buttons below to select a reading.")}
          accessibilityValue={{ text: t("Rotation {{degrees}} degrees", { degrees: Math.round(rotation.yaw * 180 / Math.PI) }) }}
          accessibilityActions={[{ name: "increment", label: t("Rotate right") }, { name: "decrement", label: t("Rotate left") }]}
          onAccessibilityAction={(event) => setRotation((current) => ({ ...current, yaw: current.yaw + (event.nativeEvent.actionName === "increment" ? 0.3 : -0.3) }))}
        >
          <Svg width="100%" height="100%" viewBox="0 0 340 340" accessible={false}>
            <Ellipse cx="126" cy="306" rx="58" ry="8" fill={colors.pale} />
            {geometry.faces.map((face, index) => (
              <Polygon key={index} points={face.points} fill={shade(face.region === selected, face.light, Boolean(face.region))} stroke={face.region === selected ? "#274ACC" : "#8FA4C3"} strokeWidth={0.45} strokeLinejoin="round" />
            ))}
            {regions.map((region, index) => {
              const anchors = geometry.anchors.filter((anchor) => anchor.region === region);
              const anchor = anchors[Math.floor(anchors.length / 2)]!;
              const y = [88, 168, 247][index]!;
              const reading = regionalDegrees(assessment, region);
              const color = selected === region ? colors.blue : colors.muted;
              return (
                <React.Fragment key={region}>
                  <Line x1={anchor.x + 13} y1={anchor.y} x2="210" y2={y} stroke={color} strokeWidth={selected === region ? 1.5 : 0.8} />
                  <Circle cx={anchor.x + 13} cy={anchor.y} r="3" fill={color} />
                  <SvgText x="218" y={y - 7} fill={color} fontSize="11" fontWeight="600">{t(regionLabels[region])}</SvgText>
                  <SvgText x="218" y={y + 10} fill={colors.navy} fontSize="13" fontWeight="700">{reading === null ? t("Not recorded") : signedDegrees(reading)}</SvgText>
                  {reading !== null && <SvgText x="218" y={y + 25} fill={colors.muted} fontSize="10">{t(rotationDirection(reading))}</SvgText>}
                </React.Fragment>
              );
            })}
          </Svg>
        </View>
      </GestureDetector>
      <Text style={styles.small}>{t("Drag to rotate · tap a region")}</Text>
      <View style={spine.chips}>
        {regions.map((region) => (
          <Pressable key={region} accessibilityRole="button" accessibilityState={{ selected: region === selected }} accessibilityLabel={`${t(regionLabels[region])}, ${regionalDegrees(assessment, region) === null ? t("Not recorded") : `${signedDegrees(regionalDegrees(assessment, region)! )}, ${t(rotationDirection(regionalDegrees(assessment, region)!))}`}`} onPress={() => setSelected(region)} style={[spine.chip, selected === region && spine.activeChip]}>
            <Text style={[spine.chipText, selected === region && { color: colors.blue }]}>{t(regionLabels[region])}</Text>
          </Pressable>
        ))}
      </View>
      <View style={spine.reading} accessibilityLiveRegion="polite">
        <Text style={styles.small}>{t(regionLabels[selected])} · ATR</Text>
        <Text style={spine.value}>{value === null ? t("Not recorded") : signedDegrees(value)}</Text>
        {value !== null && <Text style={styles.body}>{t(rotationDirection(value))}</Text>}
      </View>
      <Text style={styles.small}>{t("Schematic anatomy; recorded ATR does not determine spine shape.")}</Text>
    </View>
  );
}

const spine = StyleSheet.create({
  reset: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  resetText: { fontSize: 13, fontWeight: "600", color: colors.blue },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  chip: { minHeight: 44, justifyContent: "center", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.line },
  activeChip: { backgroundColor: colors.pale, borderColor: colors.blue },
  chipText: { fontSize: 13, fontWeight: "600", color: colors.muted },
  reading: { gap: 4, backgroundColor: colors.pale, padding: 16, borderRadius: 18 },
  value: { color: colors.navy, fontSize: 28, fontWeight: "700", fontVariant: ["tabular-nums"] },
});
