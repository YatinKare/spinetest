import React, { useEffect, useState } from "react";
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
import { Anatomy } from "./src/components/Anatomy";
import {
  BottomAction,
  Button,
  Empty,
  Glass,
  Header,
} from "./src/components/UI";
import { StandingFlow } from "./src/components/StandingFlow";
import { RotationFlow } from "./src/components/RotationFlow";
import { Findings, ReportScreen } from "./src/components/Results";
import { colors, styles } from "./src/theme";

type Tab = "Home" | "Analysis" | "Report" | "Settings";
const tabs: { name: Tab; icon: string }[] = [
  { name: "Home", icon: "⌂" },
  { name: "Analysis", icon: "⌁" },
  { name: "Report", icon: "▤" },
  { name: "Settings", icon: "⚙" },
];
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
  const [loaded, setLoaded] = useState(false),
    [accepted, setAccepted] = useState(false),
    [checked, setChecked] = useState(false),
    [helper, setHelper] = useState(false);
  const [assessments, setAssessments] = useState<Assessment[]>([]),
    [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("Home"),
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
      const [consent, data] = await Promise.all([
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
      "Delete all local assessments?",
      "This removes photos, observations and cached reports from this device. Shared PDFs elsewhere are unaffected.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            void clearLocalData()
              .then(() => {
                setAssessments([]);
                setSelectedId(null);
                void load();
              })
              .catch(() => Alert.alert("Could not delete", "Try again."));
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
            <Text style={styles.error}>{error}</Text>
            <Button label="Retry" onPress={() => void load()} />
            <Button secondary label="Delete local data" onPress={deleteData} />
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
          contentContainerStyle={[styles.content, { paddingTop: 40 }]}
        >
          <Text style={styles.eyebrow}>SPINECARE BIOLAB</Text>
          <View style={{ paddingVertical: 20 }}>
            <Anatomy height={260} />
          </View>
          <Text style={styles.title}>
            {helper ? "An operator guides each step" : "Before you begin"}
          </Text>
          <Text style={styles.subtitle}>
            {helper
              ? "One person is assessed. A second person operates the camera, marks landmarks and positions the phone for trunk rotation."
              : "SpineCare records posture observations. It does not diagnose scoliosis or replace a doctor’s examination."}
          </Text>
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
                I understand this is not a medical diagnosis.
              </Text>
            </Pressable>
          )}
          {!!error && <Text style={styles.error}>{error}</Text>}
        </ScrollView>
        <BottomAction
          label="Continue"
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
    <View style={styles.screen}>
      <View style={{ paddingHorizontal: 22, paddingTop: 12, paddingBottom: 8 }}>
        <Text
          style={{
            color: colors.navy,
            fontWeight: "700",
            fontSize: 17,
            letterSpacing: -0.5,
          }}
        >
          SpineCare <Text style={{ color: colors.blue }}>BioLab</Text>
        </Text>
      </View>
      {tab === "Home" && (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.eyebrow}>POSTURE OBSERVATIONS</Text>
          <Text style={styles.title}>Home</Text>
          <View
            style={[styles.card, { backgroundColor: colors.navy, padding: 24 }]}
          >
            <Text style={{ color: "#B6C9FF", fontSize: 12, fontWeight: "600" }}>
              2 PEOPLE REQUIRED
            </Text>
            <Text style={[styles.h2, { color: colors.white, fontSize: 26 }]}>
              Start with a standing photo
            </Text>
            <Text style={[styles.body, { color: "#D5DFF6" }]}>
              An operator guides the photo, marks five landmarks and records
              trunk rotation.
            </Text>
            <Button
              label="New assessment"
              onPress={() => setFlow("standing")}
            />
          </View>
          {!!selected && (
            <View style={styles.card}>
              <Text style={styles.h2}>Latest assessment</Text>
              <Text style={styles.small}>
                {new Date(assessments[0]!.createdAt).toLocaleString()}
              </Text>
              <Text style={styles.body}>
                {isComplete(assessments[0]!)
                  ? "Photo and trunk rotation recorded"
                  : "Photo recorded · add trunk rotation"}
              </Text>
              <Button
                secondary
                label="View observations"
                onPress={() => {
                  setSelectedId(assessments[0]!.id);
                  setTab("Analysis");
                }}
              />
            </View>
          )}
          <View style={styles.row}>
            <Text style={styles.h2}>Video library</Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setLibrary(true)}
            >
              <Text style={{ color: colors.blue, fontWeight: "600" }}>
                View all 4 →
              </Text>
            </Pressable>
          </View>
          <Pressable
            accessibilityRole="button"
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
              <Text style={styles.h2}>Movement videos</Text>
              <Text style={styles.small}>Four videos · open in YouTube</Text>
            </View>
          </Pressable>
          <Text style={styles.small}>
            Photos and observations stay on this device. Reports leave it only
            when you share them.
          </Text>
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
                      {new Date(a.createdAt).toLocaleDateString()} ·{" "}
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
          <Empty
            title="No observations yet"
            detail="Start an assessment on Home. Your standing photo comes first."
          />
        ))}
      {tab === "Report" && (
        <View style={{ flex: 1 }}>
          {assessments.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: 22, paddingVertical: 8, gap: 8 }}>
            {assessments.map((item) => <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: selected?.id === item.id }} onPress={() => { setSelectedId(item.id); setReportRequest(0); }} style={{ padding: 12, borderRadius: 14, backgroundColor: selected?.id === item.id ? colors.pale : colors.white }}>
              <Text style={{ color: colors.blue }}>{new Date(item.createdAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</Text>
            </Pressable>)}
          </ScrollView>}
          <ReportScreen key={selected?.id ?? "empty"} assessment={selected} requestId={reportRequest} onRequestHandled={() => setReportRequest(0)} />
        </View>
      )}
      {tab === "Settings" && (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.title}>Settings</Text>
          <View style={styles.card}>
            <Text style={styles.h2}>On this device</Text>
            <Text style={styles.body}>
              {assessments.length} local assessment
              {assessments.length === 1 ? "" : "s"}
            </Text>
            <Text style={styles.small}>
              No account or app sync. Device backups may include saved data.
            </Text>
            <Button
              secondary
              label="Delete local assessments"
              onPress={deleteData}
              disabled={!assessments.length}
            />
          </View>
          <View style={styles.card}>
            <Text style={styles.h2}>Before you start</Text>
            <Text style={styles.body}>
              Use a second person as the operator. Instructions appear before
              every assessment.
            </Text>
            <Text style={styles.small}>
              These observations do not diagnose scoliosis. Discuss symptoms or
              concerns with a qualified clinician.
            </Text>
          </View>
        </ScrollView>
      )}
      <Glass
        style={{
          marginHorizontal: 16,
          marginTop: 6,
          marginBottom: 4,
          padding: 6,
        }}
      >
        <View style={{ flexDirection: "row" }}>
          {tabs.map((item) => (
            <Pressable
              key={item.name}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === item.name }}
              onPress={() => setTab(item.name)}
              style={{
                flex: 1,
                alignItems: "center",
                justifyContent: "center",
                paddingVertical: 9,
                borderRadius: 20,
                backgroundColor:
                  tab === item.name ? colors.pale : "transparent",
                gap: 3,
              }}
            >
              <Text
                style={{
                  color: tab === item.name ? colors.blue : colors.muted,
                  fontSize: 22,
                }}
              >
                {item.icon}
              </Text>
              <Text
                style={{
                  color: tab === item.name ? colors.blue : colors.muted,
                  fontSize: 11,
                  fontWeight: "600",
                }}
              >
                {item.name}
              </Text>
            </Pressable>
          ))}
        </View>
      </Glass>
      <Modal
        visible={library}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setLibrary(false)}
      >
        <View style={[styles.screen, { paddingTop: 20 }]}>
          <Header
            title="Video library"
            onBack={() => setLibrary(false)}
            backLabel="Done"
          />
          <ScrollView contentContainerStyle={styles.content}>
            <Text style={styles.title}>Movement videos</Text>
            <Text style={styles.small}>
              Ask your clinician which movements are suitable for you.
            </Text>
            {videos.map((video, i) => (
              <Pressable
                key={video.id}
                accessibilityRole="link"
                accessibilityLabel={`Play ${video.title} on YouTube`}
                onPress={() => {
                  void Linking.openURL(
                    `https://www.youtube.com/watch?v=${video.id}`,
                  ).catch(() =>
                    Alert.alert("Could not open video", "Try again."),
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
                <Text style={styles.h2}>{video.title}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </View>
  );
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.screen} edges={["top", "bottom"]}>
          <StatusBar barStyle="dark-content" />
          <MobileApp />
        </SafeAreaView>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
