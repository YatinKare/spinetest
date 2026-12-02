import React, { useEffect, useRef, useState } from "react";
import { Alert, Modal, ScrollView, Text, View } from "react-native";
import { WebView } from "react-native-webview";
import { SafeAreaView } from "react-native-safe-area-context";
import * as Sharing from "expo-sharing";
import {
  type Assessment,
  metricLabels,
  isComplete,
  regions,
  regionLabels,
} from "../domain/assessment";
import { createReport } from "../services/report";
import { formatPercent } from "../domain/report";
import { colors, styles } from "../theme";
import { AlignmentPlot } from "./AlignmentPlot";
import { SpineView } from "./SpineView";
import { HistoryChart } from "./HistoryChart";
import { BottomAction, Button, Empty, Header } from "./UI";

export function Findings({
  assessment,
  assessments = [],
  onSelectAssessment,
  onRotation,
  onReport,
  onVideos,
  onClose,
}: {
  assessment: Assessment;
  assessments?: Assessment[];
  onSelectAssessment?: (id: string) => void;
  onRotation: () => void;
  onReport: () => void;
  onVideos?: () => void;
  onClose?: () => void;
}) {
  const complete = isComplete(assessment);
  const hasRotation = regions.some((region) => !!assessment.rotation[region]);
  return (
    <View style={styles.screen}>
      {onClose && (
        <Header title={complete ? "Analysis" : "Photo findings"} onBack={onClose} backLabel="Home" />
      )}
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>
          {new Date(assessment.createdAt).toLocaleDateString(undefined, {
            month: "short", day: "numeric", year: "numeric",
          })}
        </Text>
        <Text style={styles.title}>{complete ? "Analysis" : "Standing alignment"}</Text>
        <AlignmentPlot assessment={assessment} />
        {hasRotation && <SpineView assessment={assessment} />}
        <View style={styles.card}>
          <Text style={styles.h2}>Trunk rotation</Text>
          {regions.map((region) => {
            const reading = assessment.rotation[region];
            return (
              <View key={region} style={styles.row}>
                <Text style={styles.body}>{regionLabels[region]}</Text>
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={{ color: colors.blue, fontWeight: "700" }}>
                    {reading ? `${Math.abs(reading.degrees).toFixed(1)}°` : "Not recorded"}
                  </Text>
                  {reading && <Text style={styles.small}>
                    {Math.abs(reading.degrees) < 0.05 ? "Level" : reading.degrees > 0 ? "Left side higher" : "Right side higher"}
                  </Text>}
                </View>
              </View>
            );
          })}
          {!complete && <Text style={styles.small}>Add trunk rotation to complete this assessment.</Text>}
        </View>
        {(hasRotation || assessments.some((item) => regions.some((region) => !!item.rotation[region]))) && (
          <HistoryChart assessments={assessments} selectedId={assessment.id} onSelectAssessment={onSelectAssessment} />
        )}
        <View style={styles.card}>
          <Text style={styles.h2}>Photo measurements</Text>
          <Text style={styles.small}>% of neck-to-lower-back length</Text>
          {(Object.keys(metricLabels) as (keyof typeof metricLabels)[]).map((key) => (
            <View key={key} style={[styles.row, { paddingVertical: 10, borderTopWidth: 1, borderColor: colors.line }]}>
              <Text style={[styles.body, { flex: 1 }]}>{metricLabels[key]}</Text>
              <Text style={[styles.h2, { fontSize: 18 }]}>{formatPercent(assessment.photo.metrics[key], key === "lowerBackOffset" || key === "scapulaHeightGap")}</Text>
            </View>
          ))}
          <Text style={styles.small}>+ horizontal: right. + height gap: left mark higher.</Text>
        </View>
        {!complete && <Button secondary label="Create photo report" onPress={onReport} />}
        {onVideos && <Button secondary label="Exercise videos" onPress={onVideos} />}
      </ScrollView>
      <BottomAction label={complete ? "Create report" : "Continue to trunk rotation"} onPress={complete ? onReport : onRotation} />
    </View>
  );
}
export function ReportScreen({ assessment, requestId = 0, onRequestHandled }: { assessment?: Assessment; requestId?: number; onRequestHandled?: () => void }) {
  const [uri, setUri] = useState<string | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [previewError, setPreviewError] = useState(false);
  const requested = useRef("");
  useEffect(() => {
    if (!assessment || !requestId) return;
    const key = `${assessment.id}:${requestId}`;
    if (requested.current === key) return;
    requested.current = key;
    onRequestHandled?.();
    void generate();
  }, [assessment?.id, requestId]);
  if (!assessment)
    return (
      <Empty
        title="No report yet"
        detail="Take a standing photo to create a report from your observations."
      />
    );
  async function generate() {
    if (!assessment) return;
    setBusy(true);
    setError("");
    setPreviewError(false);
    try {
      setUri(await createReport(assessment));
    } catch {
      setError("The PDF could not be created. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function share() {
    if (!uri) return;
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert(
          "Sharing unavailable",
          "Native sharing is unavailable on this device.",
        );
        return;
      }
      await Sharing.shareAsync(uri, {
        mimeType: "application/pdf",
        UTI: "com.adobe.pdf",
        dialogTitle: "Share assessment report",
      });
    } catch {
      Alert.alert("Could not share", "Try sharing the report again.");
    }
  }
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>DOCUMENTS</Text>
        <Text style={styles.title}>Report</Text>
        <Text style={styles.subtitle}>Create a PDF to review or share.</Text>
        <View style={[styles.card, { borderRadius: 7, padding: 27, gap: 20 }]}>
          <Text style={styles.eyebrow}>SPINECARE BIOLAB</Text>
          <Text style={styles.h2}>Assessment report</Text>
          <Text style={styles.small}>
            {new Date(assessment.createdAt).toLocaleString()}
          </Text>
          <View
            style={{ height: 3, backgroundColor: colors.blue, width: 45 }}
          />
          <Text style={styles.body}>Standing alignment observations</Text>
          <Text style={styles.small}>
            Five marked landmarks · six descriptive photo measurements
          </Text>
          <Text style={styles.body}>Trunk rotation</Text>
          <Text style={styles.small}>
            {regions.filter((r) => assessment.rotation[r]).length} of 3 regions
            recorded
          </Text>
          <Text
            style={[
              styles.small,
              { borderTopWidth: 1, borderColor: colors.line, paddingTop: 16 },
            ]}
          >
            Observations only. No diagnosis or Cobb angle estimate.
          </Text>
        </View>
        {!isComplete(assessment) && (
          <Text style={styles.small}>
            You can create a photo-only report now. Unrecorded trunk-rotation
            regions will be labeled “Not recorded”.
          </Text>
        )}
        {error && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
      </ScrollView>
      <BottomAction
        label="Create report"
        onPress={() => void generate()}
        busy={busy}
      />
      <Modal
        visible={!!uri}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setUri(null)}
      >
        <SafeAreaView
          edges={["bottom"]}
          style={[styles.screen, { paddingTop: 20 }]}
        >
          <Header
            title="PDF preview"
            onBack={() => setUri(null)}
            backLabel="Done"
          />
          {uri && !previewError ? (
            <WebView
              source={{ uri }}
              originWhitelist={["file://*"]}
              allowingReadAccessToURL={uri.substring(
                0,
                uri.lastIndexOf("/") + 1,
              )}
              onError={() => setPreviewError(true)}
              style={{ flex: 1, backgroundColor: "#E5EAF2" }}
            />
          ) : (
            <Empty
              title="Preview unavailable"
              detail="The PDF was created. You can still open it through the share sheet."
            />
          )}
          <BottomAction label="Share PDF" onPress={() => void share()} />
        </SafeAreaView>
      </Modal>
    </View>
  );
}
