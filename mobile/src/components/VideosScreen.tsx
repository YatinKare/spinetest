import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Image, Linking, Pressable, ScrollView, Text, View } from "react-native";
import { videoGroups } from "../domain/videos";
import { colors, styles } from "../theme";

function VideoPreview({ id, color, accent }: { id: string; color: string; accent: string }) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState(false);
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: "100%", aspectRatio: 16 / 9, backgroundColor: color, alignItems: "center", justifyContent: "center" }}>
      <View style={{ alignItems: "center", gap: 6, padding: 20 }}>
        <Text style={{ color: accent, fontWeight: "700", fontSize: 15 }}>{t("YouTube preview")}</Text>
        {failed && <Text style={styles.small}>{t("Preview unavailable · tap to open")}</Text>}
      </View>
      {!failed && <Image
        source={{ uri: `https://img.youtube.com/vi/${id}/hqdefault.jpg` }}
        resizeMode="cover"
        onError={() => setFailed(true)}
        style={{ position: "absolute", width: "100%", height: "100%" }}
      />}
      <View style={{ position: "absolute", right: 14, bottom: 14, width: 42, height: 42, borderRadius: 21, backgroundColor: "rgba(22,33,59,0.82)", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "rgba(255,255,255,0.35)" }}>
        <Text style={{ color: colors.white, fontSize: 17, marginLeft: 3 }}>▶</Text>
      </View>
    </View>
  );
}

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
                {t(group.videos.length === 1 ? "{{count}} clip" : "{{count}} clips", { count: group.videos.length })}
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
                  style={({ pressed }) => [styles.card, { padding: 0, gap: 0, overflow: "hidden", opacity: pressed ? 0.78 : 1 }]}
                >
                  <VideoPreview id={video.id} color={group.color} accent={group.accent} />
                  <View style={{ padding: 18, gap: 10 }}>
                    <View style={styles.row}>
                      <View style={{ borderRadius: 12, backgroundColor: group.color, paddingHorizontal: 10, paddingVertical: 5 }}>
                        <Text style={{ fontSize: 12, fontWeight: "700", color: group.accent }}>{t(group.titleKey)}</Text>
                      </View>
                      <Text style={[styles.small, { fontSize: 10, fontWeight: "700", letterSpacing: 0.6 }]}>
                        {number} · {video.isShort ? "YOUTUBE SHORTS" : "YOUTUBE"}
                      </Text>
                    </View>
                    <Text style={[styles.h2, { fontSize: 18 }]}>{title}</Text>
                    <Text style={[styles.small, { color: colors.muted }]}>{t("Opens on YouTube")} ↗</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
