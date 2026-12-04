import React, { useEffect, useMemo, useState } from "react";
import { Platform, type ImageSourcePropType, View } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import TabView, { type AppleIcon } from "react-native-bottom-tabs";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors } from "../theme";

export type MainTab = "Home" | "Analysis" | "Report" | "Videos" | "Settings";

const tabIcons: Record<MainTab, { ios: string; android: string }> = {
  Home: { ios: "house", android: "home" },
  Analysis: { ios: "chart.xyaxis.line", android: "activity" },
  Report: { ios: "doc.text", android: "file-text" },
  Videos: { ios: "play.rectangle", android: "play-circle" },
  Settings: { ios: "gearshape", android: "settings" },
};
type TabRoute = {
  key: MainTab;
  title: string;
  testID: string;
  focusedIcon?: AppleIcon | ImageSourcePropType;
  unfocusedIcon?: AppleIcon | ImageSourcePropType;
};

export function NativeTabNavigation({
  tab,
  onChange,
  showVideos = false,
  children,
}: {
  tab: MainTab;
  onChange: (tab: MainTab) => void;
  showVideos?: boolean;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [androidIcons, setAndroidIcons] = useState<
    Partial<Record<MainTab, ImageSourcePropType>>
  >({});
  useEffect(() => {
    if (Platform.OS !== "android") return;
    let active = true;
    void Promise.all(
      (Object.keys(tabIcons) as MainTab[]).map(async (name) => [
        name,
        await Feather.getImageSource(
          tabIcons[name].android as keyof typeof Feather.glyphMap,
          24,
          colors.muted,
        ),
      ] as const),
    ).then((entries) => {
      if (!active) return;
      setAndroidIcons(
        Object.fromEntries(
          entries.filter((entry) => entry[1]).map(([name, source]) => [name, source!]),
        ),
      );
    });
    return () => {
      active = false;
    };
  }, []);

  const visibleTabs = useMemo(
    () =>
      (Object.keys(tabIcons) as MainTab[]).filter(
        (name) => showVideos || name !== "Videos",
      ),
    [showVideos],
  );

  const routes = useMemo(
    () =>
      visibleTabs.map((name): TabRoute => {
        if (Platform.OS === "ios") {
          return {
            key: name,
            title: t(name),
            testID: `tab-${name.toLowerCase()}`,
            focusedIcon: {
              sfSymbol: tabIcons[name].ios as AppleIcon["sfSymbol"],
            },
            unfocusedIcon: {
              sfSymbol: tabIcons[name].ios as AppleIcon["sfSymbol"],
            },
          };
        }
        return {
          key: name,
          title: t(name),
          testID: `tab-${name.toLowerCase()}`,
          focusedIcon: androidIcons[name],
          unfocusedIcon: androidIcons[name],
        };
      }),
    [androidIcons, t, visibleTabs],
  );
  const index = routes.findIndex((route) => route.key === tab);

  return (
    <TabView
      navigationState={{ index: Math.max(index, 0), routes }}
      renderScene={({ route }) =>
        route.key === tab ? (
          <View
            style={{
              flex: 1,
              paddingBottom: Platform.OS === "ios" ? insets.bottom + 8 : 0,
            }}
          >
            {children}
          </View>
        ) : null
      }
      onIndexChange={(nextIndex) => {
        const next = routes[nextIndex];
        if (next) onChange(next.key);
      }}
      labeled
      hapticFeedbackEnabled
      minimizeBehavior="never"
      scrollEdgeAppearance="default"
      tabBarActiveTintColor={colors.blue}
      tabBarInactiveTintColor={colors.muted}
    />
  );
}
