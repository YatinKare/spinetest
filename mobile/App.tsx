import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  View,
} from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import {
  type Assessment,
  type RotationReading,
  isComplete,
} from "./src/domain/assessment";
import {
  acknowledge,
  clearLocalData,
  hasAcknowledged,
  loadAssessments,
  saveAssessments,
} from "./src/services/storage";
import {
  BottomAction,
  Button,
  Header,
} from "./src/components/UI";
import { StandingFlow } from "./src/components/StandingFlow";
import { RotationFlow } from "./src/components/RotationFlow";
import { Findings, ReportScreen } from "./src/components/Results";
import { TwoPersonGuide } from "./src/components/TwoPersonGuide";
import {
  NativeTabNavigation,
  type MainTab,
} from "./src/components/NativeTabNavigation";
import { colors, styles } from "./src/theme";
import { localeForLanguage } from "./src/i18n";
import { loadPreferredLanguage, setPreferredLanguage } from "./src/services/language";

const videos = [
  {
    id: "kgTL5G1ibIo",
    color: "#E3EAFE",
    accent: "#315EFB",
    title: "Diaphragmatic breathing",
  },
  {
    id: "qL2gFjggfPY",
    color: "#FFE8CF",
    accent: "#BF6A26",
    title: "Seated side stretch",
  },
  {
    id: "_hnWc4kwVZg",
    color: "#F0E2FC",
    accent: "#8750AF",
    title: "Resistance-band row",
  },
  {
    id: "PhTDzR0TpZs",
    color: "#DCEEF9",
    accent: "#2878A7",
    title: "Glute bridge",
  },
];

function MobileApp() {
  const { t, i18n } = useTranslation();
  const [loaded, setLoaded] = useState(false),
    [accepted, setAccepted] = useState(false),
    [checked, setChecked] = useState(false),
    [helper, setHelper] = useState(false);
  const [assessments, setAssessments] = useState<Assessment[]>([]),
    [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<MainTab>("Home"),
    [flow, setFlow] = useState<"standing" | "findings" | "rotation" | null>(
      null,
    );
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [library, setLibrary] = useState(false);
  const [reportRequest, setReportRequest] = useState(0);
  const selected =
    assessments.find((a) => a.id === selectedId) ?? assessments[0];
  async function load() {
    setError("");
    try {
      const [, consent, data] = await Promise.all([
        loadPreferredLanguage(),
        hasAcknowledged(),
        loadAssessments(),
      ]);
      setAccepted(consent);
      setAssessments(data);
      setLoaded(true);
    } catch {
      setError(
        "Local data could not be opened. Retry before starting an assessment.",
      );
    }
  }
  useEffect(() => {
    void load();
  }, []);
  async function continueOnboarding() {
    setBusy(true);
    try {
      await acknowledge();
      setAccepted(true);
      setHelper(true);
      setError("");
    } catch {
      setError("Your acknowledgment could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function saveStanding(assessment: Assessment) {
    const next = [assessment, ...assessments];
    await saveAssessments(next);
    setAssessments(next);
    setSelectedId(assessment.id);
    setFlow("findings");
  }
  async function saveRotation(reading: RotationReading) {
    if (!selected) throw new Error("No assessment");
    const updated = {
      ...selected,
      rotation: { ...selected.rotation, [reading.region]: reading },
    };
    const next = assessments.map((a) => (a.id === updated.id ? updated : a));
    await saveAssessments(next);
    setAssessments(next);
  }
  function openReport() {
    setReportRequest((value) => value + 1);
    setFlow(null);
    setTab("Report");
  }
  function openVideos() {
    setFlow(null);
    setLibrary(true);
  }
  function deleteData() {
    Alert.alert(
      t("Delete all local assessments?"),
      t("This removes photos, observations and cached reports from this device. Shared PDFs elsewhere are unaffected."),
      [
        { text: t("Cancel"), style: "cancel" },
        {
          text: t("Delete"),
          style: "destructive",
          onPress: () => {
            void clearLocalData()
              .then(() => {
                setAssessments([]);
                setSelectedId(null);
                void load();
              })
              .catch(() => Alert.alert(t("Could not delete"), t("Try again.")));
          },
        },
      ],
    );
  }
  if (!loaded)
    return (
      <View
        style={[
          styles.screen,
          { justifyContent: "center", padding: 24, gap: 20 },
        ]}
      >
        {error ? (
          <>
            <Text style={styles.error}>{t(error)}</Text>
            <Button label={t("Retry")} onPress={() => void load()} />
            <Button secondary label={t("Delete local data")} onPress={deleteData} />
          </>
        ) : (
          <ActivityIndicator color={colors.blue} />
        )}
      </View>
    );
  if (!accepted || helper)
    return (
      <View style={styles.screen}>
        <ScrollView
          contentContainerStyle={[styles.content, { paddingTop: 28 }]}
        >
          <Text style={{ color: colors.navy, fontSize: 26, fontWeight: "700", letterSpacing: -0.6 }}>
            {t("SpineTest")}
          </Text>
          <LanguagePicker language={i18n.language.startsWith("en") ? "en" : "ko"} onChange={setPreferredLanguage} />
          <Text style={styles.title}>{t(helper ? "An operator guides each step" : "Before you begin")}</Text>
          {helper ? (
            <>
              <TwoPersonGuide />
              <Text style={styles.h2}>{t("An operator guides each step")}</Text>
              <Text style={styles.body}>{t("Operator: read and explain each step, take the photo and position the phone.")}</Text>
            </>
          ) : (
            <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 14, borderRadius: 22, backgroundColor: colors.pale, padding: 20 }}>
              <View accessibilityElementsHidden importantForAccessibility="no" style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: colors.blue, alignItems: "center", justifyContent: "center" }}>
                <Text style={{ color: colors.white, fontSize: 24, lineHeight: 28, fontWeight: "700" }}>!</Text>
              </View>
              <Text style={[styles.body, { flex: 1, paddingTop: 4 }]}>{t("This app does not diagnose scoliosis or replace a clinician’s examination.")}</Text>
            </View>
          )}
          {!helper && (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              onPress={() => setChecked(!checked)}
              style={[
                styles.row,
                { justifyContent: "flex-start", paddingVertical: 18 },
              ]}
            >
              <View
                style={{
                  width: 25,
                  height: 25,
                  borderRadius: 7,
                  backgroundColor: checked ? colors.blue : colors.white,
                  borderWidth: 1,
                  borderColor: colors.blue,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ color: colors.white }}>
                  {checked ? "✓" : ""}
                </Text>
              </View>
              <Text style={[styles.body, { flex: 1 }]}>
                {t("I understand this is not a medical diagnosis.")}
              </Text>
            </Pressable>
          )}
          {!!error && <Text style={styles.error}>{t(error)}</Text>}
        </ScrollView>
        <BottomAction
            label={t("Continue")}
          disabled={!helper && !checked}
          busy={busy}
          onPress={() =>
            helper ? setHelper(false) : void continueOnboarding()
          }
        />
      </View>
    );
  if (flow === "standing")
    return (
      <StandingFlow onClose={() => setFlow(null)} onComplete={saveStanding} />
    );
  if (flow === "rotation" && selected)
    return (
      <RotationFlow
        assessment={selected}
        onSave={saveRotation}
        onClose={() => setFlow("findings")}
      />
    );
  if (flow === "findings" && selected)
    return (
      <Findings
        assessment={selected}
        assessments={assessments}
        onSelectAssessment={setSelectedId}
        onVideos={openVideos}
        onClose={() => {
          setFlow(null);
          setTab("Home");
        }}
        onRotation={() => setFlow("rotation")}
        onReport={openReport}
      />
    );
  return (
    <NativeTabNavigation tab={tab} onChange={setTab}>
    <View style={styles.screen}>
      <View style={{ paddingHorizontal: 22, paddingTop: 12, paddingBottom: 8 }}>
        <Text style={{ color: colors.navy, fontWeight: "700", fontSize: 22, letterSpacing: -0.6 }}>{t("SpineTest")}</Text>
      </View>
      {tab === "Home" && (
        <ScrollView contentContainerStyle={styles.content}>
          <View
            style={[styles.card, { backgroundColor: colors.navy, padding: 24 }]}
          >
            <Text style={{ color: "#B6C9FF", fontSize: 12, fontWeight: "600" }}>
              {t("2 PEOPLE REQUIRED")}
            </Text>
            <Text style={[styles.h2, { color: colors.white, fontSize: 26 }]}>
              {t("Start with a standing photo")}
            </Text>
            <Text style={[styles.body, { color: "#D5DFF6" }]}>
              {t("An operator guides the photo, marks five landmarks and records trunk rotation.")}
            </Text>
            <Button
              label={t("New assessment")}
              onPress={() => setFlow("standing")}
            />
          </View>
          {!!selected && (
            <View style={styles.card}>
              <Text style={styles.h2}>{t("Latest assessment")}</Text>
              <Text style={styles.small}>
                {new Date(assessments[0]!.createdAt).toLocaleString(localeForLanguage(i18n.language))}
              </Text>
              <Text style={styles.body}>
                {isComplete(assessments[0]!)
                  ? t("Photo and trunk rotation recorded")
                  : t("Photo recorded · add trunk rotation")}
              </Text>
              <Button
                secondary
                label={t("View observations")}
                onPress={() => {
                  setSelectedId(assessments[0]!.id);
                  setTab("Analysis");
                }}
              />
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("Browse movement videos")}
            onPress={() => setLibrary(true)}
            style={[
              styles.card,
              {
                backgroundColor: "#E3EAFE",
                flexDirection: "row",
                alignItems: "center",
              },
            ]}
          >
            <Text style={{ fontSize: 32, color: colors.blue }}>▶</Text>
            <View style={{ flex: 1, gap: 5 }}>
              <Text style={styles.h2}>{t("Browse movement videos")}</Text>
            </View>
          </Pressable>
        </ScrollView>
      )}
      {tab === "Analysis" &&
        (selected ? (
          <View style={{ flex: 1 }}>
            {assessments.length > 1 && (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0 }}
                contentContainerStyle={{
                  paddingHorizontal: 22,
                  gap: 10,
                  paddingVertical: 6,
                }}
              >
                {assessments.map((a, i) => (
                  <Pressable
                    key={a.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: a.id === selected.id }}
                    onPress={() => setSelectedId(a.id)}
                    style={{
                      backgroundColor:
                        a.id === selected.id ? colors.pale : colors.white,
                      borderRadius: 14,
                      padding: 12,
                    }}
                  >
                    <Text style={{ color: colors.blue }}>
                      {new Date(a.createdAt).toLocaleDateString(localeForLanguage(i18n.language))} ·{" "}
                      {assessments.length - i}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}
            <Findings
              assessment={selected}
              assessments={assessments}
              onSelectAssessment={setSelectedId}
              onVideos={openVideos}
              onRotation={() => setFlow("rotation")}
              onReport={openReport}
            />
          </View>
        ) : (
          <View style={[styles.card, { margin: 22, paddingVertical: 30 }]}>
            <Text style={styles.h2}>{t("No observations yet")}</Text>
            <Button label={t("Start assessment")} onPress={() => setFlow("standing")} />
          </View>
        ))}
      {tab === "Report" && assessments.length === 0 && (
        <View style={[styles.card, { margin: 22, paddingVertical: 30 }]}>
          <Text style={styles.h2}>{t("No report yet")}</Text>
          <Button label={t("Start assessment")} onPress={() => setFlow("standing")} />
        </View>
      )}
      {tab === "Report" && assessments.length > 0 && (
        <View style={{ flex: 1 }}>
          {assessments.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 22, paddingVertical: 8, gap: 8 }}>
            {assessments.map((item) => <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: selected?.id === item.id }} onPress={() => { setSelectedId(item.id); setReportRequest(0); }} style={{ padding: 12, borderRadius: 14, backgroundColor: selected?.id === item.id ? colors.pale : colors.white }}>
              <Text style={{ color: colors.blue }}>{new Date(item.createdAt).toLocaleString(localeForLanguage(i18n.language), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</Text>
            </Pressable>)}
          </ScrollView>}
          <ReportScreen key={selected?.id ?? "empty"} assessment={selected} requestId={reportRequest} onRequestHandled={() => setReportRequest(0)} onRotation={() => setFlow("rotation")} />
        </View>
      )}
      {tab === "Settings" && (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.title}>{t("Settings")}</Text>
          <View style={styles.card}>
            <Text style={styles.h2}>{t("Language")}</Text>
            <LanguagePicker language={i18n.language.startsWith("en") ? "en" : "ko"} onChange={setPreferredLanguage} />
          </View>
          <View style={styles.card}>
            <Text style={styles.h2}>{t("On this device")}</Text>
            <Text style={styles.body}>
              {t(assessments.length === 1 ? "{{count}} local assessment" : "{{count}} local assessments", { count: assessments.length })}
            </Text>
            <Text style={styles.small}>
              {t("Photos and observations stay on this device. Reports leave it only when you share them.")} {" "}
              {t("No account or app sync. Device backups may include saved data.")}
            </Text>
            <Button
              secondary
              label={t("Delete local assessments")}
              onPress={deleteData}
              disabled={!assessments.length}
            />
          </View>
          <View style={styles.card}>
            <Text style={styles.h2}>{t("Before you start")}</Text>
            <Text style={styles.body}>
              {t("Use a second person as the operator. Instructions appear before every assessment.")}
            </Text>
            <Text style={styles.small}>
              {t("These observations do not diagnose scoliosis. Discuss symptoms or concerns with a qualified clinician.")}
            </Text>
          </View>
        </ScrollView>
      )}
      <Modal
        visible={library}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setLibrary(false)}
      >
        <View style={[styles.screen, { paddingTop: 20 }]}>
          <Header
            title={t("Video library")}
            onBack={() => setLibrary(false)}
            backLabel={t("Done")}
          />
          <ScrollView contentContainerStyle={styles.content}>
            <Text style={styles.title}>{t("Movement videos")}</Text>
            <Text style={styles.small}>
              {t("Ask your clinician which movements are suitable for you.")}
            </Text>
            {videos.map((video, i) => (
              <Pressable
                key={video.id}
                accessibilityRole="link"
                accessibilityLabel={t("Play {{title}} on YouTube", { title: t(video.title) })}
                onPress={() => {
                  void Linking.openURL(
                    `https://www.youtube.com/watch?v=${video.id}`,
                  ).catch(() =>
                    Alert.alert(t("Could not open video"), t("Try again.")),
                  );
                }}
                style={[
                  styles.card,
                  {
                    backgroundColor: video.color,
                    minHeight: 135,
                    borderWidth: 0,
                  },
                ]}
              >
                <View style={styles.row}>
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "700",
                      color: video.accent,
                    }}
                  >
                    0{i + 1} · YOUTUBE
                  </Text>
                  <Text style={{ color: video.accent, fontSize: 32 }}>▶</Text>
                </View>
                <Text style={styles.h2}>{t(video.title)}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
    </NativeTabNavigation>
  );
}

function LanguagePicker({
  language,
  onChange,
}: {
  language: "ko" | "en";
  onChange: (language: "ko" | "en") => Promise<void>;
}) {
  const { t } = useTranslation();
  const [pending, setPending] = useState(false);
  async function chooseLanguage(value: "ko" | "en") {
    if (pending || value === language) return;
    setPending(true);
    try {
      await onChange(value);
    } catch {
      Alert.alert(t("Could not save language"), t("Try again."));
    } finally {
      setPending(false);
    }
  }
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={language === "ko" ? "언어 선택" : "Choose language"}
      style={{ flexDirection: "row", alignSelf: "flex-start", gap: 6, marginVertical: 10 }}
    >
      {(["ko", "en"] as const).map((value) => (
        <Pressable
          key={value}
          accessibilityRole="radio"
          accessibilityLabel={value === "ko" ? "한국어" : "English"}
          accessibilityState={{ checked: language === value, disabled: pending }}
          disabled={pending}
          onPress={() => void chooseLanguage(value)}
          style={{
            minHeight: 44,
            minWidth: 74,
            paddingHorizontal: 14,
            justifyContent: "center",
            alignItems: "center",
            borderRadius: 15,
            borderWidth: 1,
            borderColor: language === value ? colors.blue : colors.line,
            backgroundColor: language === value ? colors.pale : colors.white,
          }}
        >
          <Text style={{ color: language === value ? colors.blue : colors.muted, fontWeight: "700" }}>
            {value === "ko" ? "한국어" : "English"}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.screen} edges={["top"]}>
          <StatusBar barStyle="dark-content" />
          <MobileApp />
        </SafeAreaView>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
