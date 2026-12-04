import React, { useEffect, useRef } from "react";
import { AccessibilityInfo, Animated, Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import { colors, styles } from "../theme";

export function RotatePhoneTransition({ toLandscape }: { toLandscape: boolean }) {
  const { t } = useTranslation();
  const turn = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let disposed = false;
    let animation: Animated.CompositeAnimation | undefined;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (disposed) return;
      if (reduced) turn.setValue(1);
      else {
        animation = Animated.timing(turn, { toValue: 1, duration: 700, useNativeDriver: true });
        animation.start();
      }
    });
    return () => { disposed = true; animation?.stop(); };
  }, [turn]);
  return (
    <View style={[styles.screen, { justifyContent: "center", alignItems: "center", gap: 24, padding: 28 }]}>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: 150, height: 150, alignItems: "center", justifyContent: "center" }}>
        <Animated.View style={{ width: 64, height: 110, borderWidth: 4, borderColor: colors.navy, borderRadius: 14, backgroundColor: colors.pale, alignItems: "center", justifyContent: "flex-end", paddingBottom: 5, transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: toLandscape ? ["0deg", "90deg"] : ["90deg", "0deg"] }) }] }}>
          <View style={{ height: 4, width: 18, borderRadius: 3, backgroundColor: "#D88A35" }} />
        </Animated.View>
      </View>
      <Text accessibilityRole="header" style={[styles.h2, { textAlign: "center" }]}>{t(toLandscape ? "Turn your phone sideways" : "Turn your phone upright")}</Text>
      <Text style={[styles.body, { textAlign: "center" }]}>{t(toLandscape ? "Charging port toward the person’s left" : "Returning to your assessment")}</Text>
    </View>
  );
}
