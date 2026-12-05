import React from "react";
import { useTranslation } from "react-i18next";
import { Alert, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { videoGroups } from "../domain/videos";
import { colors, styles } from "../theme";

export function VideosScreen() {
  const { t } = useTranslation();

  function openVideo(url: string) {
    void Linking.openURL(url).catch(() =>
      Alert.alert(t("Could not open video"), t("Try again.")),
    );
  }

  let index = 0;

  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>{t("EXERCISE LIBRARY")}</Text>
        <Text style={styles.title}>{t("Exercise videos")}</Text>
        <Text style={styles.subtitle}>
          {t("General mobility and core exercises. Ask your clinician which movements are suitable for you.")}
        </Text>
        {videoGroups.map((group) => (
          <View key={group.id} style={{ gap: 10 }}>
            <View style={[styles.row, { paddingTop: 6 }]}>
              <Text style={styles.h2}>{t(group.titleKey)}</Text>
              <Text style={[styles.small, { fontWeight: "600", color: group.accent }]}>
                {t("{{count}} clips", { count: group.videos.length })}
              </Text>
            </View>
            {group.videos.map((video) => {
              index += 1;
              const number = String(index).padStart(2, "0");
              const title = t(video.titleKey);
              return (
                <Pressable
                  key={video.id}
                  testID={`video-card-${video.id}`}
                  accessibilityRole="link"
                  accessibilityLabel={t("Play {{title}} on YouTube", { title })}
                  onPress={() => openVideo(video.url)}
                  style={({ pressed }) => [
                    styles.card,
                    {
                      backgroundColor: group.color,
                      borderWidth: 0,
                      padding: 18,
                      gap: 10,
                      opacity: pressed ? 0.78 : 1,
                    },
                  ]}
                >
                  <View style={styles.row}>
                    <Text
                      style={{
                        fontSize: 12,
                        fontWeight: "700",
                        letterSpacing: 0.6,
                        color: group.accent,
                      }}
                    >
                      {number} · {video.isShort ? "YOUTUBE SHORTS" : "YOUTUBE"}
                    </Text>
                    <View
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 17,
                        backgroundColor: colors.white,
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                        style={{ color: group.accent, fontSize: 15, marginLeft: 2 }}
                      >
                        ▶
                      </Text>
                    </View>
                  </View>
                  <Text style={[styles.h2, { fontSize: 18 }]}>{title}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
