import React from "react";
import { useTranslation } from "react-i18next";
import { severityAccessibilitySummary } from "../domain/severityAccessibility";
import { View } from "react-native";
import Svg, {
  Circle,
  Defs,
  Line,
  LinearGradient,
  Rect,
  Stop,
} from "react-native-svg";
import {
  type RotationLike,
  SEVERITY_TICK_POSITIONS,
  severityPositionFromRotation,
} from "../domain/severity";
import { colors } from "../theme";

const VIEW_WIDTH = 320;
const VIEW_HEIGHT = 34;
const TRACK_X = 12;
const TRACK_WIDTH = VIEW_WIDTH - TRACK_X * 2;
const TRACK_HEIGHT = 12;
const TRACK_Y = (VIEW_HEIGHT - TRACK_HEIGHT) / 2;
const TRACK_CENTER_Y = VIEW_HEIGHT / 2;

export function SeverityGradient({ rotation }: { rotation: RotationLike }) {
  const { t } = useTranslation();
  const position = severityPositionFromRotation(rotation);
  if (position == null) return null;

  const xCenter = TRACK_X + position * TRACK_WIDTH;

  return (
    <View testID="severity-gradient" accessible accessibilityRole="image" accessibilityLabel={severityAccessibilitySummary(rotation, t) ?? undefined} style={{ width: "100%", paddingVertical: 2 }}>
      <Svg
        width="100%"
        height={VIEW_HEIGHT}
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Defs>
          <LinearGradient id="severityScale" x1="0%" y1="0%" x2="100%" y2="0%">
            <Stop offset="0%" stopColor="#7CC4A6" />
            <Stop offset="50%" stopColor="#F1D28B" />
            <Stop offset="70%" stopColor="#D97C7C" />
            <Stop offset="100%" stopColor="#D97C7C" />
          </LinearGradient>
        </Defs>

        <Rect
          x={TRACK_X}
          y={TRACK_Y}
          width={TRACK_WIDTH}
          height={TRACK_HEIGHT}
          rx={TRACK_HEIGHT / 2}
          fill="url(#severityScale)"
          stroke="rgba(22, 33, 59, 0.08)"
          strokeWidth={1}
        />

        {SEVERITY_TICK_POSITIONS.map((pos, index) => {
          const x = TRACK_X + pos * TRACK_WIDTH;
          return (
            <Line
              key={index}
              x1={x}
              y1={TRACK_Y + 2}
              x2={x}
              y2={TRACK_Y + TRACK_HEIGHT - 2}
              stroke="rgba(255, 255, 255, 0.7)"
              strokeWidth={1.25}
              strokeLinecap="round"
            />
          );
        })}

        <Circle
          cx={xCenter}
          cy={TRACK_CENTER_Y}
          r={10}
          fill="rgba(22, 33, 59, 0.14)"
        />
        <Circle
          cx={xCenter}
          cy={TRACK_CENTER_Y}
          r={6}
          fill={colors.navy}
          stroke={colors.white}
          strokeWidth={2.2}
        />
      </Svg>
    </View>
  );
}
