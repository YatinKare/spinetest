import React from "react";
import Svg, { Circle, Ellipse, Line, Path } from "react-native-svg";
import { colors } from "../theme";
import { landmarks } from "../domain/assessment";
import { useTranslation } from "react-i18next";

export function Anatomy({
  landmark,
  silhouette = false,
  height = 270,
}: {
  landmark?: number;
  silhouette?: boolean;
  height?: number;
}) {
  const { t } = useTranslation();
  const stroke = silhouette ? "#FFFFFF" : "#748EC7";
  const point = landmark === undefined ? undefined : landmarks[landmark];
  return (
    <Svg
      accessibilityLabel={
        point
          ? t("Back view: {{landmark}}", { landmark: t(point.title) })
          : t("Standing back view with relaxed arms and level stance")
      }
      width="100%"
      height={height}
      viewBox="0 0 200 300"
    >
      <Ellipse
        cx="100"
        cy="26"
        rx="20"
        ry="23"
        fill={silhouette ? "#FFFFFF12" : "#E0E9FF"}
        stroke={stroke}
        strokeWidth="2"
      />
      <Path
        d="M86 48 L84 60 Q66 63 52 72 L37 146 L44 151 L64 96 L67 165 Q62 188 66 208 L72 284 L87 284 L98 214 L102 214 L113 284 L128 284 L134 208 Q138 188 133 165 L136 96 L156 151 L163 146 L148 72 Q134 63 116 60 L114 48"
        fill={silhouette ? "#FFFFFF12" : "#EDF2FF"}
        stroke={stroke}
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <Path
        d="M100 65 Q96 95 100 125 Q104 153 100 192 M69 82 Q62 98 66 113 Q83 108 88 89 M131 82 Q138 98 134 113 Q117 108 112 89 M70 195 Q100 185 130 195"
        fill="none"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
      />
      {silhouette && (
        <>
          <Line
            x1="35"
            y1="73"
            x2="165"
            y2="73"
            stroke="white"
            strokeDasharray="5 6"
            opacity="0.6"
          />
          <Line
            x1="53"
            y1="287"
            x2="145"
            y2="287"
            stroke="white"
            strokeWidth="2"
          />
          <Line
            x1="100"
            y1="49"
            x2="100"
            y2="281"
            stroke="white"
            strokeDasharray="4 7"
            opacity="0.4"
          />
        </>
      )}
      {point && (
        <>
          <Circle
            cx={point.x}
            cy={point.y}
            r="11"
            fill={colors.blue}
            opacity="0.15"
          />
          <Circle
            cx={point.x}
            cy={point.y}
            r="5"
            fill={colors.blue}
            stroke="white"
            strokeWidth="2"
          />
        </>
      )}
    </Svg>
  );
}
