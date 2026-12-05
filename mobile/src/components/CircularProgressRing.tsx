import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle, G, Line, Path } from "react-native-svg";
import { colors } from "../theme";

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArc(cx: number, cy: number, r: number, startDeg: number, endDeg: number) {
  const sweep = endDeg - startDeg;
  if (Math.abs(sweep) < 0.01) return "";
  const clampedEnd = Math.abs(sweep) >= 359.9 ? startDeg + 359.9 : endDeg;
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, clampedEnd);
  const largeArc = clampedEnd - startDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/** Step 5: Circular calibration progress ring around the live angle readout. */
export function CalibrationRing({
  size = 200,
  progress,
  done = false,
  angleText,
  statusText,
  countText,
}: {
  size?: number;
  progress: number;
  done?: boolean;
  angleText: string;
  statusText: string;
  countText: string;
}) {
  const clamped = Math.max(0, Math.min(1, progress));
  const vb = 214;
  const cx = vb / 2;
  const cy = vb / 2;
  const r = 83;
  const strokeW = 14;
  const arcPath = clamped > 0.004 ? describeArc(cx, cy, r, -90, -90 + clamped * 360) : "";

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(clamped * 100) }}
      style={[ringStyles.wrap, { width: size, height: size }]}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${vb} ${vb}`} accessible={false}>
        <Circle
          cx={cx}
          cy={cy}
          r={r}
          stroke="#DCE4F2"
          strokeWidth={strokeW}
          fill="none"
        />
        {!!arcPath && (
          <Path
            d={arcPath}
            stroke={done ? "#16A34A" : colors.blue}
            strokeWidth={strokeW}
            strokeLinecap="round"
            fill="none"
          />
        )}
      </Svg>
      <View style={ringStyles.center} pointerEvents="none">
        <Text style={[ringStyles.angle, size < 185 && { fontSize: 34 }]}>{angleText}</Text>
        <Text
          style={[
            ringStyles.status,
            done && { color: "#16A34A" },
          ]}
          numberOfLines={2}
        >
          {statusText}
        </Text>
        <Text style={ringStyles.count}>{countText}</Text>
      </View>
    </View>
  );
}

// 3 equal 100° arcs separated by 20° gaps: Top, Bottom-Right, Bottom-Left
const SEGMENTS: readonly [number, number][] = [
  [-140, -40],
  [-20, 80],
  [100, 200],
];

/**
 * Steps 6 & 7: 3-segment circular measurement ring with live rotating tilt horizon line.
 * Each captured reading locks a segment green; the active reading fills SpineTest blue.
 */
export function MeasurementRing({
  size = 204,
  capturedCount,
  activeProgress,
  tiltDegrees,
  statusTone = "active",
  angleText,
  statusText,
  countText,
}: {
  size?: number;
  capturedCount: number;
  activeProgress: number;
  tiltDegrees: number | null;
  statusTone?: "active" | "reposition" | "success";
  angleText: string;
  statusText: string;
  countText: string;
}) {
  const vb = 214;
  const cx = vb / 2;
  const cy = vb / 2;
  const r = 83;
  const strokeW = 15;
  const clampedProg = Math.max(0, Math.min(1, activeProgress));
  const visualTilt = tiltDegrees === null ? 0 : Math.max(-35, Math.min(35, tiltDegrees));

  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{
        min: 0,
        max: 100,
        now: Math.round(((capturedCount + (statusTone === "reposition" ? 0 : clampedProg)) / 3) * 100),
      }}
      style={[ringStyles.wrap, { width: size, height: size }]}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${vb} ${vb}`} accessible={false}>
        {/* Subtle live tilt horizon line inside the ring */}
        <G transform={`rotate(${visualTilt.toFixed(2)}, ${cx}, ${cy})`}>
          <Line
            x1={cx - 58}
            y1={cy}
            x2={cx + 58}
            y2={cy}
            stroke="#DDE5F2"
            strokeWidth={2}
            strokeDasharray="4 4"
          />
          <Circle cx={cx - 58} cy={cy} r={2.6} fill="#C4D0E4" />
          <Circle cx={cx + 58} cy={cy} r={2.6} fill="#C4D0E4" />
        </G>

        {/* 3 circular segments */}
        {SEGMENTS.map(([a0, a1], idx) => {
          const trackD = describeArc(cx, cy, r, a0, a1);
          let fillD = "";
          let fillColor = colors.blue;
          if (idx < capturedCount) {
            fillD = trackD;
            fillColor = "#16A34A";
          } else if (idx === capturedCount && statusTone !== "reposition" && clampedProg > 0.005) {
            fillD = describeArc(cx, cy, r, a0, a0 + (a1 - a0) * clampedProg);
            fillColor = colors.blue;
          }
          return (
            <React.Fragment key={idx}>
              <Path
                d={trackD}
                stroke="#DCE4F2"
                strokeWidth={strokeW}
                strokeLinecap="round"
                fill="none"
              />
              {!!fillD && (
                <Path
                  d={fillD}
                  stroke={fillColor}
                  strokeWidth={strokeW}
                  strokeLinecap="round"
                  fill="none"
                />
              )}
            </React.Fragment>
          );
        })}
      </Svg>

      <View style={ringStyles.center} pointerEvents="none">
        <Text style={[ringStyles.angle, size < 185 && { fontSize: 34 }]}>{angleText}</Text>
        <Text
          style={[
            ringStyles.status,
            statusTone === "reposition" && { color: "#EB7A24" },
            statusTone === "success" && { color: "#16A34A" },
          ]}
          numberOfLines={2}
        >
          {statusText}
        </Text>
        <Text style={ringStyles.count}>{countText}</Text>
      </View>
    </View>
  );
}

const ringStyles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    justifyContent: "center",
  },
  center: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 26,
  },
  angle: {
    fontSize: 38,
    fontWeight: "800",
    letterSpacing: -1.4,
    color: colors.navy,
    fontVariant: ["tabular-nums"],
    lineHeight: 42,
  },
  status: {
    marginTop: 4,
    fontSize: 11.5,
    fontWeight: "700",
    color: colors.blue,
    textAlign: "center",
    lineHeight: 15,
  },
  count: {
    marginTop: 3,
    fontSize: 10.5,
    fontWeight: "600",
    color: colors.muted,
    textAlign: "center",
  },
});
