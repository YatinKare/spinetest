import React, { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StatusBar,
  Text,
  View,
} from "react-native";
import * as ScreenOrientation from "expo-screen-orientation";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import {
  type Assessment,
  type RotationReading,
  isComplete,
} from "./src/domain/assessment";
import { hasUnlockedVideos } from "./src/domain/videos";
import {
  acknowledge,
  clearLocalData,
  deleteAssessment,
  hasAcknowledged,
  loadAssessments,
  saveAssessments,
} from "./src/services/storage";
import {
  BottomAction,
  Button,
} from "./src/components/UI";
import { ErrorBoundary } from "./src/components/ErrorBoundary";
import { AssessmentActions } from "./src/components/AssessmentActions";
import { selectionAfterDeletion } from "./src/domain/assessmentSelection";
import { StandingFlow } from "./src/components/StandingFlow";
import { RotationFlow } from "./src/components/RotationFlow";
import { Findings, ReportScreen } from "./src/components/Results";
import { VideosScreen } from "./src/components/VideosScreen";
import { MethodologyLink } from "./src/components/MethodologySources";
import { openExternalURL, privacyURL, supportURL, supportEmail } from "./src/services/externalLinks";
import { version } from "./package.json";
import { PostureReminderSettings } from "./src/components/PostureReminderSettings";
import { TwoPersonGuide } from "./src/components/TwoPersonGuide";
import {
  NativeTabNavigation,
  type MainTab,
} from "./src/components/NativeTabNavigation";
import { colors, styles } from "./src/theme";
import { localeForLanguage } from "./src/i18n";
import { loadPreferredLanguage, setPreferredLanguage } from "./src/services/language";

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
    [busy, setBusy] = useState(false);
  const [skippedRecords, setSkippedRecords] = useState(0);
  const [reportRequest, setReportRequest] = useState(0);
  const selected =
    assessments.find((a) => a.id === selectedId) ?? assessments[0];
  const showVideos = hasUnlockedVideos(assessments);
  async function load() {
    setError("");
    try {
      const [, consent, data] = await Promise.all([
        loadPreferredLanguage(),
        hasAcknowledged(),
        loadAssessments(setSkippedRecords),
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
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    void load();
  }, []);
  useEffect(() => {
    if (tab === "Videos" && !showVideos) {
      setTab("Home");
    }
  }, [tab, showVideos]);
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
  async function deleteSelectedAssessment(id: string) {
    const next = await deleteAssessment(id);
    setSelectedId(selectionAfterDeletion(assessments, next, selected?.id ?? id));
    setAssessments(next);
    setReportRequest(0);
    if (next.length === 0) {
      setFlow(null);
      setTab("Analysis");
    }
  }
  function openReport() {
    setReportRequest((value) => value + 1);
    setFlow(null);
    setTab("Report");
  }
  function openReportTab() {
    setFlow(null);
    setTab("Report");
  }
  function openVideos() {
    setFlow(null);
    setTab("Videos");
  }
  function openSettings() {
    setFlow(null);
    setTab("Settings");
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
          {helper && (
            <Text style={styles.title}>
              {t("An operator guides each step")}
            </Text>
          )}
          {helper ? (
            <>
              <TwoPersonGuide />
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
      <View style={styles.screen}>
        <AssessmentActions key={selected.id} assessment={selected} onDelete={deleteSelectedAssessment} />
        <Findings
          assessment={selected}
          assessments={assessments}
          onSelectAssessment={setSelectedId}
          onClose={() => {
            setFlow(null);
            setTab("Home");
          }}
          onRotation={() => setFlow("rotation")}
          onReport={openReport}
          onReportTab={openReportTab}
          onVideos={showVideos ? openVideos : undefined}
          onSettings={openSettings}
        />
      </View>
    );
  return (
    <NativeTabNavigation tab={tab} onChange={setTab} showVideos={showVideos}>
    <View style={styles.screen}>
      <View style={{ paddingHorizontal: 22, paddingTop: 12, paddingBottom: 8 }}>
        <Text style={{ color: colors.navy, fontWeight: "700", fontSize: 22, letterSpacing: -0.6 }}>{t("SpineTest")}</Text>
      </View>
      {skippedRecords > 0 && (
        <View accessibilityLiveRegion="polite" style={{ marginHorizontal: 22, marginVertical: 8, padding: 12, borderRadius: 14, backgroundColor: colors.pale }}>
          <Text style={styles.small}>{t("Skipped {{count}} unreadable saved record(s).", { count: skippedRecords })}</Text>
        </View>
      )}
      {tab === "Home" && (
        <ScrollView contentContainerStyle={styles.content}>
          <View
            style={[styles.card, { backgroundColor: colors.navy, padding: 24 }]}
          >
            <Text style={[styles.h2, { color: colors.white, fontSize: 26 }]}>
              {t("Standing photo")}
            </Text>
            <Text style={[styles.body, { color: "#D5DFF6" }]}>
              {t("The participant faces away while the operator frames the back from neck to pelvis.")}
            </Text>
            <Button
              label={t("Start standing photo")}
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
            <AssessmentActions key={selected.id} assessment={selected} onDelete={deleteSelectedAssessment} />
            <Findings
              assessment={selected}
              assessments={assessments}
              onSelectAssessment={setSelectedId}
              onRotation={() => setFlow("rotation")}
              onReport={openReport}
              onReportTab={openReportTab}
              onVideos={showVideos ? openVideos : undefined}
              onSettings={openSettings}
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
      {tab === "Videos" && showVideos && <VideosScreen />}
      {tab === "Settings" && (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.title}>{t("Settings")}</Text>
          {assessments.length > 0 && <PostureReminderSettings />}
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
            <Text style={styles.h2}>{t("About SpineTest")}</Text>
            <MethodologyLink />
            <SettingsLink label={t("Privacy Policy")} url={privacyURL} />
            <SettingsLink label={t("Support")} url={supportURL} />
            <SettingsLink label={supportEmail} url={`mailto:${supportEmail}`} />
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
          <Text style={[styles.small, { textAlign: "center" }]}>{t("Version")} · SpineTest v{version}</Text>
        </ScrollView>
      )}
    </View>
    </NativeTabNavigation>
  );
}

function SettingsLink({ label, url }: { label: string; url: string }) {
  return (
    <Pressable accessibilityRole="link" onPress={() => void openExternalURL(url)}
      style={({ pressed }) => ({ minHeight: 44, justifyContent: "center", opacity: pressed ? 0.65 : 1 })}>
      <Text style={[styles.body, { color: colors.blue, fontWeight: "600" }]}>{label} ↗</Text>
    </Pressable>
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
          <ErrorBoundary>
            <MobileApp />
          </ErrorBoundary>
        </SafeAreaView>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
