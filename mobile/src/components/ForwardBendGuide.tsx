import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AccessibilityInfo, Animated, Easing, View } from "react-native";
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from "react-native-svg";
import { type Region, regionLabels } from "../domain/assessment";
import { colors } from "../theme";

const levels: Record<Region, { side: number; rear: number }> = {
  upperThoracic: { side: 94, rear: 67 },
  mainThoracic: { side: 118, rear: 84 },
  lumbar: { side: 142, rear: 107 },
};

export function ForwardBendGuide({
  region = "mainThoracic",
  animated = false,
}: {
  region?: Region;
  animated?: boolean;
}) {
  const { t } = useTranslation();
  const movement = useRef(new Animated.Value(1)).current;
  const [bend, setBend] = useState(1);
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (mounted) setReduceMotion(value);
    });
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => {
      mounted = false;
      listener.remove();
    };
  }, []);
  useEffect(() => {
    if (!animated || reduceMotion) {
      movement.setValue(1);
      setBend(1);
      return;
    }
    const listener = movement.addListener(({ value }) => setBend(value));
    movement.setValue(0);
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(movement, { toValue: 1, duration: 2000, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
        Animated.delay(1600),
        Animated.timing(movement, { toValue: 0, duration: 1800, easing: Easing.inOut(Easing.ease), useNativeDriver: false }),
        Animated.delay(500),
      ]),
    );
    animation.start();
    return () => {
      animation.stop();
      movement.removeListener(listener);
    };
  }, [animated, reduceMotion, movement]);
  const level = levels[region];
  const radians = (-bend * 82 * Math.PI) / 180;
  const shoulder = (x: number) => ({
    x: 204 + (x - 204) * Math.cos(radians) + 58 * Math.sin(radians),
    y: 153 + (x - 204) * Math.sin(radians) - 58 * Math.cos(radians),
  });
  const leftShoulder = shoulder(191);
  const rightShoulder = shoulder(201);
  const hands = {
    x: (leftShoulder.x + rightShoulder.x) / 2 - 8,
    y: (leftShoulder.y + rightShoulder.y) / 2 + 78,
  };
  return (
    <View style={{ width: "100%", borderRadius: 20, backgroundColor: colors.pale }}>
      <Svg
        width="100%"
        height={260}
        viewBox="0 0 340 260"
        accessibilityLabel={t("Forward bend with knees straight and hands together. Phone across the {{region}}, screen up, top toward the person’s left.", { region: t(regionLabels[region]).toLowerCase() })}
      >
        <SvgText x={18} y={24} fontSize={11} fill={colors.muted}>{t("Side view")}</SvgText>
        <Line x1={35} y1={238} x2={257} y2={238} stroke="#CCD6E9" strokeWidth={2} />
        <Path d="M194 153L188 195L187 230M211 153L216 195L218 230" fill="none" stroke="#A8B8D1" strokeWidth={19} strokeLinecap="round" />
        <Path d="M184 232H165M216 232H237" fill="none" stroke="#8095B5" strokeWidth={11} strokeLinecap="round" />
        <G transform={`rotate(${-bend * 82} 204 153)`}>
          <Path d="M186 82Q204 72 220 84L218 145Q215 166 195 166L187 146Z" fill="#C4D0E3" />
          <Path d="M216 89Q220 116 215 148" fill="none" stroke="#91A6C7" strokeWidth={3} />
          <Path d="M200 76V64" stroke="#C4D0E3" strokeWidth={13} />
          <Circle cx={202} cy={48} r={20} fill="#D5DEEC" />
          <Path d="M215 32Q228 48 217 62" fill="none" stroke="#8194B0" strokeWidth={5} />
          <Circle cx={218} cy={level.side} r={14} fill="#315EFB22" />
          <Rect x={218} y={level.side - 14} width={8} height={29} rx={3} fill={colors.blue} />
          <Line x1={222} y1={level.side - 8} x2={222} y2={level.side + 9} stroke="#D6E0FF" strokeWidth={2} />
        </G>
        <Path
          d={`M${leftShoulder.x} ${leftShoulder.y}L${hands.x} ${hands.y}M${rightShoulder.x} ${rightShoulder.y}L${hands.x} ${hands.y}`}
          fill="none"
          stroke="#A4B7D4"
          strokeWidth={11}
          strokeLinecap="round"
        />
        <Circle cx={hands.x} cy={hands.y} r={7} fill="#A4B7D4" />
        <Rect x={265} y={32} width={65} height={123} rx={14} fill={colors.white} />
        <Path d="M291 54L289 61L277 67L278 94L283 126H312L317 94L318 67L306 61L304 54" fill="#E2E9F6" stroke="#BBCBE2" />
        <Line x1={297} y1={61} x2={297} y2={125} stroke="#A3B6D4" strokeWidth={2} />
        <Rect x={280} y={level.rear} width={35} height={10} rx={3} fill={colors.blue} />
        <Circle cx={284} cy={level.rear + 5} r={1.7} fill={colors.white} />
        <SvgText x={298} y={146} textAnchor="middle" fontSize={8} fill={colors.muted}>{t("Screen up")}</SvgText>
        <SvgText x={18} y={254} fontSize={10} fill={colors.muted}>{t("Knees straight · hands together")}</SvgText>
      </Svg>
    </View>
  );
}
