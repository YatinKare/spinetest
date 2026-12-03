import React from "react";
import { Text, View } from "react-native";
import { useTranslation } from "react-i18next";
import Svg, { Circle, Line, Path, Rect } from "react-native-svg";
import { colors, styles } from "../theme";

export function TwoPersonGuide() {
  const { t } = useTranslation();
  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={t("Two people: one person being assessed and an operator holding the phone")}
      style={{
        borderRadius: 24,
        backgroundColor: colors.pale,
        paddingHorizontal: 18,
        paddingTop: 18,
        paddingBottom: 14,
        gap: 12,
      }}
    >
      <Svg width="100%" height={142} viewBox="0 0 280 142" accessible={false}>
        <Circle cx="88" cy="25" r="15" fill="#DCE6FF" stroke={colors.blue} strokeWidth="3" />
        <Path
          d="M69 48 Q88 40 107 48 L113 93 L105 95 L101 73 L103 119 L91 119 L88 88 L85 119 L73 119 L75 73 L71 95 L63 93 Z"
          fill="#DCE6FF"
          stroke={colors.blue}
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <Line x1="78" y1="119" x2="74" y2="137" stroke={colors.blue} strokeWidth="4" strokeLinecap="round" />
        <Line x1="98" y1="119" x2="102" y2="137" stroke={colors.blue} strokeWidth="4" strokeLinecap="round" />

        <Circle cx="192" cy="25" r="15" fill="#D5DFF6" stroke={colors.navy} strokeWidth="3" />
        <Path
          d="M173 48 Q192 40 211 48 L217 93 L209 95 L205 73 L207 119 L195 119 L192 88 L189 119 L177 119 L179 73 L175 95 L167 93 Z"
          fill="#D5DFF6"
          stroke={colors.navy}
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <Line x1="182" y1="119" x2="178" y2="137" stroke={colors.navy} strokeWidth="4" strokeLinecap="round" />
        <Line x1="202" y1="119" x2="206" y2="137" stroke={colors.navy} strokeWidth="4" strokeLinecap="round" />
        <Line x1="171" y1="62" x2="153" y2="83" stroke={colors.navy} strokeWidth="4" strokeLinecap="round" />
        <Line x1="211" y1="62" x2="226" y2="83" stroke={colors.navy} strokeWidth="4" strokeLinecap="round" />
        <Rect x="222" y="69" width="21" height="34" rx="4" fill={colors.white} stroke={colors.blue} strokeWidth="3" />
      </Svg>
      <View style={styles.row}>
        <View style={{ flex: 1, alignItems: "center" }}>
          <View style={{ height: 5, width: 30, borderRadius: 3, backgroundColor: colors.blue, marginBottom: 7 }} />
          <View style={{ minHeight: 36, justifyContent: "center" }}>
            <View style={{ width: 110 }}>
              <Label>{t("Person being assessed")}</Label>
            </View>
          </View>
        </View>
        <View style={{ flex: 1, alignItems: "center" }}>
          <View style={{ height: 5, width: 30, borderRadius: 3, backgroundColor: colors.navy, marginBottom: 7 }} />
          <View style={{ minHeight: 36, justifyContent: "center" }}>
            <View style={{ width: 110 }}>
              <Label>{t("Operator")}</Label>
            </View>
          </View>
        </View>
      </View>
    </View>
  );
}

function Label({ children }: { children: string }) {
  return (
    <Text style={{ color: colors.navy, fontSize: 13, lineHeight: 18, fontWeight: "600", textAlign: "center" }}>
      {children}
    </Text>
  );
}
