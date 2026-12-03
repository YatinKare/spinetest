import React, { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pressable, StyleSheet, Text, View } from "react-native";
import Svg, { Circle, Line, Polyline, Text as SvgText } from "react-native-svg";
import { type Assessment, type Region, regionLabels, regions } from "../domain/assessment";
import { historyAxis, historySessions, regionalRuns, rotationDirection, signedDegrees } from "../domain/history";
import { colors, styles } from "../theme";

const seriesColors: Record<Region, string> = {
  upperThoracic: colors.blue,
  mainThoracic: "#167D8C",
  lumbar: "#7352AA",
};
export function HistoryChart({
  assessments,
  selectedId,
  onSelectAssessment,
}: {
  assessments: Assessment[];
  selectedId?: string;
  onSelectAssessment?: (id: string) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language.startsWith("ko") ? "ko-KR" : "en-US";
  const sessionDate = (timestamp: number) => new Date(timestamp).toLocaleString(locale, {
    year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC", timeZoneName: "short",
  });
  const sessions = useMemo(() => historySessions(assessments), [assessments]);
  const axis = useMemo(() => historyAxis(sessions), [sessions]);
  const [region, setRegion] = useState<Region>("upperThoracic");
  const [selection, setSelection] = useState(selectedId);
  const [width, setWidth] = useState(0);
  useEffect(() => { setSelection(selectedId); }, [selectedId]);

  const foundIndex = sessions.findIndex((session) => session.assessment.id === selection);
  const index = foundIndex >= 0 ? foundIndex : sessions.length - 1;
  const selected = sessions[index];
  const missingDates = assessments.length - sessions.length;
  const hasReadings = sessions.some((session) => regions.some((key) => session.values[key] !== null));
  const firstTime = sessions[0]?.timestamp ?? 0;
  const lastTime = sessions[sessions.length - 1]?.timestamp ?? 0;
  const left = Math.max(56, ...axis.ticks.map((tick) => signedDegrees(tick).length * 6 + 10));
  const right = Math.max(left, width - 16), top = 22, bottom = 204;
  const x = (position: number) => lastTime === firstTime
    ? (left + right) / 2
    : left + ((sessions[position]!.timestamp - firstTime) / (lastTime - firstTime)) * (right - left);
  const y = (value: number) => top + (1 - value / axis.extent) * (bottom - top) / 2;
  const choose = (position: number) => {
    const session = sessions[position];
    if (!session) return;
    setSelection(session.assessment.id);
    onSelectAssessment?.(session.assessment.id);
  };
  const axisDate = (timestamp: number) => new Date(timestamp).toLocaleString(locale, lastTime - firstTime < 86400000
    ? { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }
    : { month: "short", day: "numeric", year: "2-digit", timeZone: "UTC" });

  return (
    <View style={styles.card}>
      <Text style={styles.h2}>{t("Trunk-rotation history")}</Text>
      <Text style={styles.small}>{t("ATR (°) · + left higher · − right higher")}</Text>
      {sessions.length === 0 ? (
        <Text style={styles.body}>{t(assessments.length ? "No sessions with a valid date." : "Save an assessment to start your history.")}</Text>
      ) : (
        <>
          <View style={chart.legend}>
            {regions.map((key) => (
              <Pressable key={key} accessibilityRole="button" accessibilityLabel={t("{{region}} series", { region: t(regionLabels[key]) })} accessibilityState={{ selected: region === key }} onPress={() => setRegion(key)} style={[chart.legendItem, region === key && { backgroundColor: colors.pale, borderColor: seriesColors[key] }]}>
                <View style={[chart.swatch, { backgroundColor: seriesColors[key] }]} />
                <Text style={[chart.legendText, { color: region === key ? seriesColors[key] : colors.muted }]}>{t(regionLabels[key])}</Text>
              </Pressable>
            ))}
          </View>
          {hasReadings ? (
            <>
              <Pressable
                onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
                style={chart.canvas}
                accessibilityRole="image"
                accessibilityLabel={t("Signed ATR history, {{count}} sessions. {{region}} selected.", { count: sessions.length, region: t(regionLabels[region]) })}
                accessibilityHint={t("Tap to select a session. Previous and next buttons visit every session.")}
                onPress={(event) => {
                  if (!width) return;
                  const tapX = event.nativeEvent.locationX;
                  let distance = Infinity;
                  let candidates: number[] = [];
                  sessions.forEach((_, position) => {
                    const next = Math.abs(x(position) - tapX);
                    if (next < distance - 0.5) { distance = next; candidates = [position]; }
                    else if (Math.abs(next - distance) <= 0.5) candidates.push(position);
                  });
                  // Equal-time sessions share an x coordinate; repeated taps cycle them.
                  const current = candidates.indexOf(index);
                  choose(candidates[(current + 1) % candidates.length] ?? index);
                }}
              >
                {width > 0 && (
                  <Svg width={width} height={248} viewBox={`0 0 ${width} 248`} accessible={false} pointerEvents="none">
                    {axis.ticks.map((tick) => (
                      <React.Fragment key={tick}>
                        <Line x1={left} y1={y(tick)} x2={right} y2={y(tick)} stroke={tick === 0 ? "#8D9BB3" : colors.line} strokeWidth={tick === 0 ? 1.5 : 1} />
                        <SvgText x={left - 8} y={y(tick) + 4} textAnchor="end" fill={colors.muted} fontSize="10">{signedDegrees(tick)}</SvgText>
                      </React.Fragment>
                    ))}
                    {selected && <Line x1={x(index)} y1={top} x2={x(index)} y2={bottom} stroke={colors.muted} strokeDasharray="3 4" strokeOpacity={0.5} />}
                    {[...regions.filter((key) => key !== region), region].map((key) => (
                      <React.Fragment key={key}>
                        {regionalRuns(sessions, key).filter((run) => run.length > 1).map((run) => (
                          <Polyline key={run[0]} points={run.map((position) => `${x(position)},${y(sessions[position]!.values[key]!)}`).join(" ")} fill="none" stroke={seriesColors[key]} strokeOpacity={key === region ? 1 : 0.35} strokeWidth={key === region ? 2.5 : 1.5} />
                        ))}
                        {sessions.map((session, position) => session.values[key] === null ? null : (
                          <Circle key={`${session.assessment.id}-${position}`} cx={x(position)} cy={y(session.values[key]!)} r={key === region ? 4 : 2.5} fill={seriesColors[key]} fillOpacity={key === region ? 1 : 0.45} stroke={colors.white} strokeWidth={key === region ? 1 : 0} />
                        ))}
                      </React.Fragment>
                    ))}
                    {selected && selected.values[region] !== null && <Circle cx={x(index)} cy={y(selected.values[region])} r="7" fill={colors.white} stroke={seriesColors[region]} strokeWidth="2.5" />}
                    {firstTime === lastTime ? (
                      <SvgText x={(left + right) / 2} y="232" textAnchor="middle" fontSize="10" fill={colors.muted}>{axisDate(firstTime)}</SvgText>
                    ) : (
                      <>
                        <SvgText x={left} y="232" fontSize="10" fill={colors.muted}>{axisDate(firstTime)}</SvgText>
                        <SvgText x={right} y="232" textAnchor="end" fontSize="10" fill={colors.muted}>{axisDate(lastTime)}</SvgText>
                      </>
                    )}
                  </Svg>
                )}
              </Pressable>
              <Text style={styles.small}>{t(sessions.length === 1 ? "One session · no trend yet." : "Tap a point to inspect a session. Gaps mark missing readings.")} {t("Times in UTC.")}</Text>
            </>
          ) : <Text style={styles.body}>{t("No trunk-rotation readings in saved sessions.")}</Text>}
          {selected && (
            <View style={chart.selection} accessibilityLiveRegion="polite">
              <Text style={styles.small}>{sessionDate(selected.timestamp)} · {t("{{current}} of {{total}}", { current: index + 1, total: sessions.length })}</Text>
              <Text style={styles.body}>{t(regionLabels[region])}</Text>
              <Text style={chart.value}>{selected.values[region] === null ? t("Not recorded") : signedDegrees(selected.values[region])}</Text>
              {selected.values[region] !== null && <Text style={styles.small}>{rotationDirection(selected.values[region]) === "Level" ? t("Level") : t(rotationDirection(selected.values[region]) === "Left higher" ? "Person’s left higher" : "Person’s right higher")}</Text>}
              <View style={styles.row}>
                <Pressable accessibilityRole="button" accessibilityLabel={t("Previous assessment")} accessibilityState={{ disabled: index <= 0 }} disabled={index <= 0} onPress={() => choose(index - 1)} style={[chart.navigation, index <= 0 && chart.disabled]}><Text style={chart.navigationText}>‹ {t("Previous")}</Text></Pressable>
                <Pressable accessibilityRole="button" accessibilityLabel={t("Next assessment")} accessibilityState={{ disabled: index >= sessions.length - 1 }} disabled={index >= sessions.length - 1} onPress={() => choose(index + 1)} style={[chart.navigation, index >= sessions.length - 1 && chart.disabled]}><Text style={chart.navigationText}>{t("Next ›")}</Text></Pressable>
              </View>
            </View>
          )}
        </>
      )}
      {missingDates > 0 && <Text style={styles.small}>{missingDates} {t(missingDates === 1 ? "session omitted: invalid date." : "sessions omitted: invalid dates.")}</Text>}
    </View>
  );
}

const chart = StyleSheet.create({
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  legendItem: { minHeight: 44, flexDirection: "row", alignItems: "center", paddingHorizontal: 10, gap: 6, borderWidth: 1, borderColor: colors.line, borderRadius: 15 },
  legendText: { fontSize: 12, fontWeight: "600" },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  canvas: { width: "100%", height: 248 },
  selection: { padding: 14, borderRadius: 18, backgroundColor: colors.bg, gap: 5 },
  value: { fontSize: 26, color: colors.navy, fontWeight: "700", fontVariant: ["tabular-nums"] },
  navigation: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
  navigationText: { color: colors.blue, fontWeight: "600", fontSize: 14 },
  disabled: { opacity: 0.35 },
});
