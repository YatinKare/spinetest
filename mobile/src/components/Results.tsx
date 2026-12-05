import React, { useEffect, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Alert, Modal, Pressable, ScrollView, Text, View } from "react-native";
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
import { localeForLanguage } from "../i18n";
import { AlignmentPlot } from "./AlignmentPlot";
import { SpineView } from "./SpineView";
import { HistoryChart } from "./HistoryChart";
import { SeverityGradient } from "./SeverityGradient";
import { BottomAction, Button, Empty, Header } from "./UI";
import { takeawayBandFromRotation } from "../domain/resultsTakeaway";

function confirmPhotoOnlyReport(
  assessment: Assessment,
  t: TFunction,
  onContinue: () => void,
  onRotation: () => void,
) {
  const missing = regions.filter((region) => !assessment.rotation[region]);
  if (!missing.length) {
    onContinue();
    return;
  }

  Alert.alert(
    t("Trunk rotation not recorded"),
    t(
      "{{regions}} trunk-rotation data is missing. Recording trunk rotation adds observations to the report.",
      { regions: missing.map((region) => t(regionLabels[region])).join(", ") },
    ),
    [
      { text: t("Cancel"), style: "cancel" },
      { text: t("Add trunk rotation"), onPress: onRotation },
      { text: t("Create photo-only report"), onPress: onContinue },
    ],
  );
}

export function Findings({
  assessment,
  assessments = [],
  onSelectAssessment,
  onRotation,
  onReport,
  onReportTab,
  onVideos,
  onSettings,
  onClose,
}: {
  assessment: Assessment;
  assessments?: Assessment[];
  onSelectAssessment?: (id: string) => void;
  onRotation: () => void;
  onReport: () => void;
  onReportTab?: () => void;
  onVideos?: () => void;
  onSettings?: () => void;
  onClose?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const complete = isComplete(assessment);
  const hasRotation = regions.some((region) => !!assessment.rotation[region]);
  const takeawayBand = hasRotation
    ? takeawayBandFromRotation(assessment.rotation)
    : null;
  const takeawayBullets = takeawayBand === "green"
    ? [
        { key: "Based on your results, your back looks fairly even." },
        { key: "No doctor visit looks needed right now." },
        { key: "For stability training, try a few exercises from the Videos tab.", action: onVideos },
      ]
    : takeawayBand === "yellow"
      ? [
          { key: "Based on your results, there is a slight difference between the two sides of your back." },
          { key: "If you have back pain, consider seeing a doctor. You can share your results from the Report tab.", action: onReportTab },
          { key: "For stability training, try a few exercises from the Videos tab.", action: onVideos },
        ]
      : takeawayBand === "red"
        ? [
            { key: "Based on your results, we recommend having a professional look at your back." },
            { key: "Share these results with a doctor or physical therapist who can guide you. You can share them from the Report tab.", action: onReportTab },
            { key: "In the meantime, keep a good posture and turn on posture reminders in Settings.", action: onSettings },
          ]
        : [];
  const createReport = () =>
    confirmPhotoOnlyReport(assessment, t, onReport, onRotation);
  return (
    <View style={styles.screen}>
      {onClose && (
        <Header title={t(complete ? "Analysis" : "Photo findings")} onBack={onClose} backLabel={t("Home")} />
      )}
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>
          {new Date(assessment.createdAt).toLocaleDateString(localeForLanguage(i18n.language), {
            month: "short", day: "numeric", year: "numeric",
          })}
        </Text>
        <Text style={styles.title}>{t(complete ? "Analysis" : "Standing alignment")}</Text>
        <AlignmentPlot assessment={assessment} />
        {hasRotation && <SpineView assessment={assessment} />}
        {hasRotation && <View style={styles.card}>
          <Text style={styles.h2}>{t("Trunk rotation")}</Text>
          <Text style={styles.small}>{t("Thoracic T1–T12: place at the most prominent rib hump.")}</Text>
          <Text style={styles.small}>{t("Lumbar L1–L5: place at the most prominent lumbar muscle prominence.")}</Text>
          {regions.map((region) => {
            const reading = assessment.rotation[region];
            return (
              <View key={region} style={styles.row}>
                <Text style={styles.body}>{t(regionLabels[region])}</Text>
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={{ color: colors.blue, fontWeight: "700" }}>
                    {reading ? `${Math.abs(reading.degrees).toFixed(1)}°` : t("Not recorded")}
                  </Text>
                  {reading && <Text style={styles.small}>
                    {t(Math.abs(reading.degrees) < 0.05 ? "Level" : reading.degrees > 0 ? "Left side higher" : "Right side higher")}
                  </Text>}
                </View>
              </View>
            );
          })}
          {!complete && <Text style={styles.small}>{t("Add trunk rotation to complete this assessment.")}</Text>}
        </View>}
        {(hasRotation || assessments.some((item) => regions.some((region) => !!item.rotation[region]))) && (
          <HistoryChart assessments={assessments} selectedId={assessment.id} onSelectAssessment={onSelectAssessment} />
        )}
        <View style={styles.card}>
          <Text style={styles.h2}>{t("Photo measurements")}</Text>
          <Text style={styles.small}>{t("% of neck-to-lower-back length")}</Text>
          {(Object.keys(metricLabels) as (keyof typeof metricLabels)[]).map((key) => (
            <View key={key} style={[styles.row, { paddingVertical: 10, borderTopWidth: 1, borderColor: colors.line }]}>
              <Text style={[styles.body, { flex: 1 }]}>{t(metricLabels[key])}</Text>
              <Text style={[styles.h2, { fontSize: 18 }]}>{formatPercent(assessment.photo.metrics[key], key === "lowerBackOffset" || key === "scapulaHeightGap")}</Text>
            </View>
          ))}
          <Text style={styles.small}>{t("+ horizontal: right. + height gap: left mark higher.")}</Text>
        </View>
        {!complete && <Button secondary label={t("Create photo report")} onPress={createReport} />}
        {hasRotation && (
          <View style={[styles.card, { paddingVertical: 24 }]} testID="severity-takeaway">
            <Text style={[styles.h2, { alignSelf: "center" }]}>{t("Final takeaway")}</Text>
            <SeverityGradient rotation={assessment.rotation} />
            <View style={{ gap: 12, marginTop: 12 }}>
              {takeawayBullets.map(({ key, action }) => (
                <View key={key} style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
                  <Text style={styles.body}>•</Text>
                  {action ? (
                    <Pressable
                      accessibilityRole="link"
                      onPress={action}
                      style={{ flex: 1 }}
                    >
                      <Text style={styles.body}>{t(key)}</Text>
                    </Pressable>
                  ) : (
                    <Text style={[styles.body, { flex: 1 }]}>{t(key)}</Text>
                  )}
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>
      <BottomAction label={t(complete ? "Create report" : "Continue to trunk rotation")} onPress={complete ? onReport : onRotation} />
    </View>
  );
}
export function ReportScreen({ assessment, requestId = 0, onRequestHandled, onRotation }: { assessment?: Assessment; requestId?: number; onRequestHandled?: () => void; onRotation: () => void }) {
  const { t, i18n } = useTranslation();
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
      title={t("No report yet")}
      detail={t("Take a standing photo to create a report from your observations.")}
      />
    );
  async function generate() {
    if (!assessment) return;
    setBusy(true);
    setError("");
    setPreviewError(false);
    try {
      setUri(await createReport(assessment, i18n.language));
    } catch {
      setError("The PDF could not be created. Try again.");
    } finally {
      setBusy(false);
    }
  }
  function requestGenerate() {
    if (!assessment) return;
    confirmPhotoOnlyReport(assessment, t, () => void generate(), onRotation);
  }
  async function share() {
    if (!uri) return;
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert(
          t("Sharing unavailable"),
          t("Native sharing is unavailable on this device."),
        );
        return;
      }
      await Sharing.shareAsync(uri, {
        mimeType: "application/pdf",
        UTI: "com.adobe.pdf",
        dialogTitle: t("Share assessment report"),
      });
    } catch {
      Alert.alert(t("Could not share"), t("Try sharing the report again."));
    }
  }
  return (
    <View style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>{t("DOCUMENTS")}</Text>
        <Text style={styles.title}>{t("Report")}</Text>
        <Text style={styles.subtitle}>{t("Create a PDF to review or share.")}</Text>
        <View style={[styles.card, { borderRadius: 7, padding: 27, gap: 20 }]}>
          <Text style={styles.eyebrow}>SpineTest</Text>
          <Text style={styles.h2}>{t("Assessment report")}</Text>
          <Text style={styles.small}>
            {new Date(assessment.createdAt).toLocaleString(localeForLanguage(i18n.language))}
          </Text>
          <View
            style={{ height: 3, backgroundColor: colors.blue, width: 45 }}
          />
          <Text style={styles.body}>{t("Standing alignment observations")}</Text>
          <Text style={styles.small}>{t("Five marked landmarks · six descriptive photo measurements")}</Text>
          <Text style={styles.body}>{t("Trunk rotation")}</Text>
          <Text style={styles.small}>
            {t("{{count}} of 2 zones recorded", { count: regions.filter((r) => assessment.rotation[r]).length })}
          </Text>
          <Text
            style={[
              styles.small,
              { borderTopWidth: 1, borderColor: colors.line, paddingTop: 16 },
            ]}
          >
            {t("Observations only. No diagnosis or Cobb angle estimate.")}
          </Text>
        </View>
        {!isComplete(assessment) && (
          <Text style={styles.small}>
            {t("You can create a photo-only report now. Unrecorded trunk-rotation regions will be labeled “Not recorded”.")}
          </Text>
        )}
        {error && (
          <Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>
        )}
      </ScrollView>
      <BottomAction
        label={t("Create report")}
        onPress={requestGenerate}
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
            title={t("PDF preview")}
            onBack={() => setUri(null)}
            backLabel={t("Done")}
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
              title={t("Preview unavailable")}
              detail={t("The PDF was created. You can still open it through the share sheet.")}
            />
          )}
          <BottomAction label={t("Share PDF")} onPress={() => void share()} />
        </SafeAreaView>
      </Modal>
    </View>
  );
}
