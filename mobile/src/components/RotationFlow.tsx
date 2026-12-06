import React, { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AppState,
  BackHandler,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type TextStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DeviceMotion } from "expo-sensors";
import * as ScreenOrientation from "expo-screen-orientation";
import * as Haptics from "expo-haptics";
import {
  type Assessment,
  type Region,
  type RotationReading,
  regionLabels,
  regions,
} from "../domain/assessment";
import {
  fusedTilt,
  isOppositeLandscape,
  RepositionGate,
  SteadyCapture,
  CALIBRATION_ACCELERATION_CAP,
  READING_ACCELERATION_CAP,
  CALIBRATION_ROTATION_SPEED_CAP,
  READING_ROTATION_SPEED_CAP,
  CALIBRATION_CROSS_TILT_CAP,
  READING_CROSS_TILT_CAP,
  CALIBRATION_ANGLE_CAP,
  READING_ANGLE_CAP,
} from "../domain/motion";
import { combineReadings, READINGS_PER_ZONE } from "../domain/repeatReadings";
import { colors, styles } from "../theme";
import { CalibrationRing, MeasurementRing } from "./CircularProgressRing";
import { ForwardBendGuide } from "./ForwardBendGuide";
import { ForwardBendPreviewScene, OverviewBackPairScene, PhoneFlipScene } from "./InstructionScene";
import { RotatePhoneTransition } from "./RotatePhoneTransition";
import { Button } from "./UI";

type Stage = "overview" | "checklist" | "preview" | "flip" | "calibrate" | "measure";
type MeasurePhase = "idle" | "calibration" | "reposition" | "reading" | "handoff";

async function motionAvailable() {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      DeviceMotion.isAvailableAsync(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error("Motion availability timed out")), 8000);
      }),
    ]);
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

/** Renders localized text with inline **bold** segments cleanly across languages. */
function RichText({
  text,
  style,
  boldStyle,
}: {
  text: string;
  style?: TextStyle;
  boldStyle?: TextStyle;
}) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <Text style={style}>
      {parts.map((part, idx) =>
        part.startsWith("**") && part.endsWith("**") ? (
          <Text key={idx} style={[{ fontWeight: "700", color: colors.navy }, boldStyle]}>
            {part.slice(2, -2)}
          </Text>
        ) : (
          <React.Fragment key={idx}>{part}</React.Fragment>
        ),
      )}
    </Text>
  );
}

function BulletList({
  items,
  tone = "operator",
}: {
  items: readonly string[];
  tone?: "operator" | "patient";
}) {
  const bulletColor = tone === "patient" ? "#D97706" : colors.blue;
  return (
    <View style={{ gap: 7, marginTop: 8 }}>
      {items.map((item, idx) => (
        <View key={idx} style={ui.bulletRow}>
          <View style={[ui.bulletMark, { backgroundColor: bulletColor }]} />
          <RichText text={item} style={ui.bulletText} />
        </View>
      ))}
    </View>
  );
}

type RotationProps = {
  assessment: Assessment;
  onSave: (reading: RotationReading) => Promise<void>;
  onClose: () => void;
};

export function RotationFlow({ assessment, onSave, onClose }: RotationProps) {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();

  const firstMissing = regions.findIndex((r) => !assessment.rotation[r]);
  const initialRegionIndex = firstMissing < 0 ? 0 : firstMissing;

  const [stage, setStage] = useState<Stage>("overview");
  const [previewStep, setPreviewStep] = useState<0 | 1 | 2 | 3>(0);
  const [previewRegion, setPreviewRegion] = useState<Region>("thoracic");
  const [bendReplayToken, setBendReplayToken] = useState(0);
  const [checkedItems, setCheckedItems] = useState<number[]>([]);
  const [orientationBusy, setOrientationBusy] = useState(false);
  const [orientationError, setOrientationError] = useState(false);

  // Active landscape measurement state
  const [regionIndex, setRegionIndex] = useState(initialRegionIndex);
  const regionRef = useRef(initialRegionIndex);
  const [phase, setPhase] = useState<MeasurePhase>("idle");
  const phaseRef = useRef<MeasurePhase>("idle");
  const [progress, setProgress] = useState(0);
  const [angle, setAngle] = useState<number | null>(null);
  const [capturedAngles, setCapturedAngles] = useState<number[]>([]);
  const [calibratedDone, setCalibratedDone] = useState(false);
  const [sensorHint, setSensorHint] = useState("Rest on table");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [showQuickGuide, setShowQuickGuide] = useState(false);
  const [quickGuideStep, setQuickGuideStep] = useState<1 | 2 | 3>(2);

  const capture = useRef(new SteadyCapture());
  const gate = useRef(new RepositionGate(0));
  const calibration = useRef(0);
  const repeated = useRef<RotationReading[]>([]);
  const subscription = useRef<ReturnType<typeof DeviceMotion.addListener> | null>(null);
  const lastEvent = useRef(0);
  const saving = useRef(false);
  const starting = useRef(false);
  const mounted = useRef(true);
  const pendingReading = useRef<RotationReading | null>(null);
  const guideOpenRef = useRef(false);
  const saveRef = useRef(onSave);
  const closeRef = useRef(onClose);

  saveRef.current = onSave;
  closeRef.current = onClose;
  guideOpenRef.current = showQuickGuide;

  const changePhase = useCallback((value: MeasurePhase) => {
    phaseRef.current = value;
    setPhase(value);
    setProgress(0);
    capture.current.reset();
  }, []);

  const stopMotion = useCallback(() => {
    subscription.current?.remove();
    subscription.current = null;
    lastEvent.current = 0;
    capture.current.reset();
    setProgress(0);
    setAngle(null);
  }, []);

  const exitFlow = useCallback(() => {
    if (saving.current) return;
    stopMotion();
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
      .catch(() => {})
      .finally(() => {
        if (mounted.current) closeRef.current();
      });
  }, [stopMotion]);

  // Keep portrait locked during onboarding Slides 1–4 and always restore portrait on unmount
  useEffect(() => {
    mounted.current = true;
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});

    const appListener = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        capture.current.reset();
        setProgress(0);
      }
    });
    const stallTimer = setInterval(() => {
      if (
        lastEvent.current &&
        Date.now() - lastEvent.current > 2500 &&
        !guideOpenRef.current &&
        (phaseRef.current === "calibration" || phaseRef.current === "reading")
      ) {
        capture.current.reset();
        setProgress(0);
        setAngle(null);
        setError("Motion readings paused. Keep the app open and try again.");
      }
    }, 1000);

    return () => {
      mounted.current = false;
      subscription.current?.remove();
      appListener.remove();
      clearInterval(stallTimer);
      void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, []);

  const persistReading = useCallback(async (reading: RotationReading) => {
    if (saving.current) return;
    setBusy(true);
    saving.current = true;
    try {
      await saveRef.current(reading);
      if (!mounted.current) return;
      pendingReading.current = null;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      const next = regionRef.current + 1;
      repeated.current = [];
      if (next >= regions.length) {
        stopMotion();
        void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
          .catch(() => {})
          .finally(() => {
            if (mounted.current) closeRef.current();
          });
      } else {
        gate.current = new RepositionGate(reading.degrees + calibration.current);
        regionRef.current = next;
        setRegionIndex(next);
        setCapturedAngles([]);
        changePhase("handoff");
      }
    } catch {
      pendingReading.current = reading;
      setError("This reading could not be saved. Keep the app open and retry.");
    } finally {
      setBusy(false);
      saving.current = false;
    }
  }, [changePhase, stopMotion]);

  const startMotion = useCallback(async () => {
    if (starting.current) return;
    starting.current = true;
    setError("");
    setBusy(true);
    setPermissionDenied(false);
    setCalibratedDone(false);
    setSensorHint("Rest on table");
    try {
      const available = await motionAvailable();
      if (!mounted.current) return;
      if (!available) {
        setError("Motion sensing is unavailable on this device. Your standing photo is saved.");
        return;
      }
      const permission = await DeviceMotion.requestPermissionsAsync();
      if (!mounted.current) return;
      if (!permission.granted) {
        setPermissionDenied(true);
        setError("Allow motion access in Settings to record trunk rotation.");
        return;
      }
      subscription.current?.remove();
      lastEvent.current = Date.now();
      DeviceMotion.setUpdateInterval(50);
      subscription.current = DeviceMotion.addListener((event) => {
        lastEvent.current = Date.now();
        if (
          AppState.currentState !== "active" ||
          saving.current ||
          pendingReading.current ||
          guideOpenRef.current
        ) {
          return;
        }
        const motionInput =
          event.acceleration && event.rotationRate
            ? {
                at: event.accelerationIncludingGravity.timestamp * 1000,
                acceleration: event.acceleration,
                accelerationIncludingGravity: event.accelerationIncludingGravity,
                rotationSpeed: Math.hypot(
                  event.rotationRate.alpha,
                  event.rotationRate.beta,
                  event.rotationRate.gamma,
                ),
              }
            : null;
        const sample = motionInput ? fusedTilt(motionInput) : null;
        const currentPhase = phaseRef.current;

        if (currentPhase === "handoff" || currentPhase === "idle") return;

        if (currentPhase === "reposition") {
          setAngle(sample ? sample.degrees - calibration.current : null);
          if (gate.current.update(sample)) {
            setError("");
            setSensorHint("Keep steady");
            changePhase("reading");
          }
          return;
        }

        if (currentPhase !== "calibration" && currentPhase !== "reading") return;

        setError((previous) => (previous.startsWith("Motion readings paused.") ? "" : previous));
        setSensorHint(
          !sample
            ? motionInput && isOppositeLandscape(motionInput)
              ? "Flip phone · charging port toward person’s left"
              : "Hold upright · charging port toward person’s left"
            : Math.abs(sample.crossTilt) >
                (currentPhase === "calibration" ? CALIBRATION_CROSS_TILT_CAP : READING_CROSS_TILT_CAP)
              ? "Keep the long edge across the back"
              : Math.abs(sample.degrees) >
                  (currentPhase === "calibration" ? CALIBRATION_ANGLE_CAP : READING_ANGLE_CAP)
                ? currentPhase === "calibration"
                  ? "Use a level surface"
                  : "Check the phone’s placement"
                : sample.acceleration >
                      (currentPhase === "calibration" ? CALIBRATION_ACCELERATION_CAP : READING_ACCELERATION_CAP) ||
                    sample.rotationSpeed >
                      (currentPhase === "calibration" ? CALIBRATION_ROTATION_SPEED_CAP : READING_ROTATION_SPEED_CAP)
                  ? "Let the phone settle"
                  : currentPhase === "calibration"
                    ? "Calibrating…"
                    : "Keep steady",
        );

        setAngle(
          sample ? sample.degrees - (currentPhase === "calibration" ? 0 : calibration.current) : null,
        );

        const state = capture.current.update(sample, currentPhase === "calibration");
        setProgress(state.progress);
        if (!state.result) return;

        setError("");
        if (currentPhase === "calibration") {
          calibration.current = state.result.degrees;
          gate.current = new RepositionGate(state.result.degrees);
          setCalibratedDone(true);
          setSensorHint("Calibrated ✓");
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          changePhase("reposition");
          setTimeout(() => {
            if (!mounted.current) return;
            setStage("measure");
          }, 450);
        } else {
          const reading: RotationReading = {
            region: regions[regionRef.current]!,
            degrees: state.result.degrees - calibration.current,
            capturedAt: new Date().toISOString(),
            calibrationDegrees: calibration.current,
            stableForMs: state.result.stableForMs,
            rangeDegrees: state.result.rangeDegrees,
          };
          repeated.current.push(reading);
          setCapturedAngles(repeated.current.map((r) => Math.abs(r.degrees)));
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          if (repeated.current.length === READINGS_PER_ZONE) {
            const combined = combineReadings(repeated.current);
            if (combined) {
              void persistReading(combined);
              return;
            }
            repeated.current = [];
            setCapturedAngles([]);
            setError("Let's try that reading again");
          }
          gate.current = new RepositionGate(state.result.degrees);
          changePhase("reposition");
        }
      });
      changePhase("calibration");
    } catch {
      if (mounted.current) setError("Motion sensing could not start. Try again.");
    } finally {
      starting.current = false;
      if (mounted.current) setBusy(false);
    }
  }, [changePhase, persistReading]);

  const enterLandscapeCalibration = useCallback(async () => {
    if (orientationBusy) return;
    setOrientationBusy(true);
    setOrientationError(false);
    try {
      // LANDSCAPE_LEFT places the charging port toward the patient's left.
      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE_LEFT);
      if (!mounted.current) return;
      setStage("calibrate");
      void startMotion();
    } catch {
      if (mounted.current) setOrientationError(true);
    } finally {
      if (mounted.current) setOrientationBusy(false);
    }
  }, [orientationBusy, startMotion]);

  const handleBack = useCallback(() => {
    if (saving.current) return;
    if (stage === "overview") {
      exitFlow();
    } else if (stage === "checklist") {
      setStage("overview");
    } else if (stage === "preview") {
      if (previewStep > 0) {
        setPreviewStep((previewStep - 1) as 0 | 1 | 2 | 3);
      } else {
        setStage("checklist");
      }
    } else if (stage === "flip") {
      setPreviewStep(3);
      setStage("preview");
    } else if (stage === "calibrate") {
      stopMotion();
      changePhase("idle");
      void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
      setStage("flip");
    } else {
      exitFlow();
    }
  }, [changePhase, exitFlow, previewStep, stage, stopMotion]);

  useEffect(() => {
    const handler = BackHandler.addEventListener("hardwareBackPress", () => {
      handleBack();
      return true;
    });
    return () => handler.remove();
  }, [handleBack]);

  // Logical step index (0..6 -> displayed as 1/7 .. 7/7)
  const region = regions[regionIndex]!;
  const logicalStep =
    stage === "overview"
      ? 0
      : stage === "checklist"
        ? 1
        : stage === "preview"
          ? 2
          : stage === "flip"
            ? 3
            : stage === "calibrate"
              ? 4
              : region === "thoracic"
                ? 5
                : 6;

  const isLandscapeStage = stage === "calibrate" || stage === "measure";
  const ringSize = Math.max(160, Math.min(206, height - 96));

  const checklistItems = [
    {
      title: t("An operator to hold the phone"),
      desc: t("Someone to read steps and place the phone"),
    },
    {
      title: t("The patient is ready"),
      desc: t("Standing in a clear area with their spine visible"),
    },
    {
      title: t("Take the phone case off"),
      desc: t("The bottom edge should rest flat and evenly on the back"),
    },
  ];
  const remainingChecks = checklistItems.length - checkedItems.length;
  const checklistBtnLabel =
    remainingChecks === 0
      ? t("Preview the test")
      : remainingChecks === 3
        ? t("Tap all 3 items above to continue")
        : remainingChecks === 1
          ? t("Confirm 1 more item to continue")
          : t("Confirm {{count}} more items to continue", { count: remainingChecks });

  const previewTabs = [
    t("1. Bend"),
    t("2. Highest spot"),
    t("3. Phone"),
    t("4. Hands"),
  ];

  const previewNextLabel =
    previewStep === 0
      ? t("Next: Find the highest spot →")
      : previewStep === 1
        ? t("Next: Phone position →")
        : previewStep === 2
          ? t("Next: Hand grip →")
          : t("Start the test →");

  const toggleCheck = (idx: number) => {
    setCheckedItems((prev) => (prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx]));
  };

  return (
    <View
      style={[
        styles.screen,
        {
          paddingLeft: isLandscapeStage ? Math.max(12, insets.left) : insets.left,
          paddingRight: isLandscapeStage ? Math.max(12, insets.right) : insets.right,
          paddingBottom: Math.max(10, insets.bottom),
        },
      ]}
    >
      {/* Shared 7-step top bar */}
      <View style={[ui.header, isLandscapeStage && ui.headerLandscape]}>
        <Pressable
          testID="rotation-back-btn"
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={handleBack}
          hitSlop={12}
          style={{ opacity: busy ? 0.4 : 1, minWidth: 56 }}
        >
          <Text style={ui.backText}>‹ {t(stage === "measure" ? "Done" : "Back")}</Text>
        </Pressable>

        <View style={ui.stepDots} accessible={false}>
          {Array.from({ length: 7 }).map((_, i) => (
            <View
              key={i}
              style={[
                ui.stepDot,
                i < logicalStep && ui.stepDotDone,
                i === logicalStep && ui.stepDotActive,
              ]}
            />
          ))}
        </View>

        <Text testID="rotation-step-label" style={ui.headerStepLabel}>
          {logicalStep + 1} / 7
        </Text>
      </View>

      {/* SLIDE 1: OVERVIEW (Portrait) */}
      {stage === "overview" && (
        <View style={ui.portraitBody}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 12 }}
            showsVerticalScrollIndicator={false}
          >
            <Text style={ui.eyebrow}>{t("Trunk Rotation Test")}</Text>
            <Text accessibilityRole="header" style={ui.h1}>
              {t("We’ll check 2 areas of your spine")}
            </Text>
            <Text style={ui.lead}>
              {t("We’ll use your phone as a gentle level across two areas of the back while the patient bends forward.")}
            </Text>

            <View style={{ marginTop: 14, gap: 10 }}>
              <OverviewBackPairScene
                height={Math.max(195, Math.min(230, height * 0.28))}
                accessibilityLabel={t("Dual upright back views highlighting Middle Back Thoracic T1–T12 and Lower Back Lumbar L1–L5")}
              />

              {/* Informational tinted region cards — zero dots, NOT clickable buttons */}
              <View style={ui.twoColRow}>
                <View style={[ui.regionCaptionCard, ui.regionMiddleCard]}>
                  <Text style={[ui.regionTag, { color: "#2148D4" }]}>{t("Middle Back")}</Text>
                  <Text style={ui.regionSub}>{t("Thoracic · T1–T12")}</Text>
                  <Text style={ui.regionPlain}>{t("Shoulder blades & ribcage")}</Text>
                </View>
                <View style={[ui.regionCaptionCard, ui.regionLowerCard]}>
                  <Text style={[ui.regionTag, { color: "#0E7480" }]}>{t("Lower Back")}</Text>
                  <Text style={ui.regionSub}>{t("Lumbar · L1–L5")}</Text>
                  <Text style={ui.regionPlain}>{t("Above the waist & hips")}</Text>
                </View>
              </View>
            </View>

            <View style={ui.overviewNote}>
              <RichText
                text={t("Takes about **2 minutes** · **3 quick readings** per area.")}
                style={ui.overviewNoteText}
              />
            </View>
          </ScrollView>

          <View style={ui.ctaWrap}>
            <Pressable
              testID="rotation-overview-continue"
              accessibilityRole="button"
              onPress={() => setStage("checklist")}
              style={({ pressed }) => [ui.primaryBtn, { opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={ui.primaryBtnText}>{t("Continue")}</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* SLIDE 2: BEFORE YOU BEGIN CHECKLIST (Portrait) */}
      {stage === "checklist" && (
        <View style={ui.portraitBody}>
          <ScrollView
            testID="rotation-setup-scroll"
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 12 }}
            showsVerticalScrollIndicator={false}
          >
            <Text style={ui.eyebrow}>{t("Before you begin")}</Text>
            <Text accessibilityRole="header" style={ui.h1}>
              {t("2 people required")}
            </Text>
            <Text style={ui.lead}>
              {t("Please confirm these 3 items before previewing the test.")}
            </Text>

            {/* Tinted role mini cards — zero status dots */}
            <View style={[ui.twoColRow, { marginTop: 14 }]}>
              <View style={[ui.roleMiniBox, ui.operatorMiniBox]}>
                <Text style={[ui.roleMiniTitle, { color: colors.blue }]}>{t("Operator")}</Text>
                <Text style={ui.roleMiniText}>
                  {t("Holds the phone, reads cues aloud, places phone on back.")}
                </Text>
              </View>
              <View style={[ui.roleMiniBox, ui.patientMiniBox]}>
                <Text style={[ui.roleMiniTitle, { color: "#B45309" }]}>{t("Patient")}</Text>
                <Text style={ui.roleMiniText}>
                  {t("Stands straight, then bends forward comfortably.")}
                </Text>
              </View>
            </View>

            {/* 3 confirmation checkboxes */}
            <View style={{ marginTop: 14, gap: 10 }}>
              {checklistItems.map((item, idx) => {
                const isChecked = checkedItems.includes(idx);
                return (
                  <Pressable
                    key={idx}
                    testID={`rotation-setup-${idx + 1}`}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: isChecked }}
                    accessibilityLabel={`${item.title}. ${item.desc}`}
                    onPress={() => toggleCheck(idx)}
                    style={[ui.checkCard, isChecked && ui.checkCardChecked]}
                  >
                    <View style={[ui.checkBox, isChecked && ui.checkBoxChecked]}>
                      {isChecked && <Text style={ui.checkMark}>✓</Text>}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={ui.checkTitle}>{item.title}</Text>
                      <Text style={ui.checkDesc}>{item.desc}</Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </ScrollView>

          <View style={ui.ctaWrap}>
            <Pressable
              testID="rotation-checklist-continue"
              accessibilityRole="button"
              accessibilityState={{ disabled: remainingChecks > 0 }}
              disabled={remainingChecks > 0}
              onPress={() => {
                setPreviewStep(0);
                setBendReplayToken((n) => n + 1);
                setStage("preview");
              }}
              style={({ pressed }) => [
                ui.primaryBtn,
                remainingChecks > 0 && ui.primaryBtnDisabled,
                remainingChecks === 0 && pressed && { opacity: 0.85 },
              ]}
            >
              <Text
                style={[
                  ui.primaryBtnText,
                  remainingChecks > 0 && ui.primaryBtnTextDisabled,
                ]}
              >
                {checklistBtnLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* SLIDE 3: CONTINUOUS 4-BEAT 3D GAME-CAMERA PREVIEW (ONE Filament scene, Portrait) */}
      {stage === "preview" && (
        <View style={ui.portraitBody}>
          <ForwardBendPreviewScene
            step={previewStep}
            region={previewRegion}
            replayToken={bendReplayToken}
            height={Math.max(225, Math.min(268, height * 0.33))}
            chargingPortLabel={t("Charging port (left)")}
            frontCameraLabel={t("Front camera")}
            accessibilityLabel={t(
              "Forward bend, feet hip-width apart and knees extended. Upright landscape phone at the {{region}} prominence, charging port toward the person’s left, spine between thumbs.",
              { region: t(regionLabels[previewRegion]).toLowerCase() },
            )}
          >
            {/* Top HUD: orbit chip + Replay bend button on 3a */}
            <View style={ui.hudTop} pointerEvents="box-none">
              <View style={ui.hudChip}>
                <Text style={ui.hudChipText}>{t("3D view · drag to orbit")}</Text>
              </View>
              {previewStep === 0 && (
                <Pressable
                  testID="preview-replay-bend"
                  accessibilityRole="button"
                  onPress={() => setBendReplayToken((n) => n + 1)}
                  style={({ pressed }) => [ui.hudBtn, { opacity: pressed ? 0.72 : 1 }]}
                >
                  <Text style={ui.hudBtnText}>↻ {t("Replay bend")}</Text>
                </Pressable>
              )}
            </View>

            {/* Bottom HUD: Middle / Lower toggle ONLY on 3b & 3c (ZERO pills on 3d!) */}
            {(previewStep === 1 || previewStep === 2) && (
              <View style={ui.hudBottom} pointerEvents="box-none">
                <View style={ui.segToggle}>
                  <Pressable
                    testID="preview-region-thoracic"
                    accessibilityRole="button"
                    accessibilityState={{ selected: previewRegion === "thoracic" }}
                    onPress={() => setPreviewRegion("thoracic")}
                    style={[ui.segOpt, previewRegion === "thoracic" && ui.segOptActive]}
                  >
                    <Text
                      style={[
                        ui.segOptText,
                        previewRegion === "thoracic" && ui.segOptTextActive,
                      ]}
                    >
                      {t("Middle")}
                    </Text>
                  </Pressable>
                  <Pressable
                    testID="preview-region-lumbar"
                    accessibilityRole="button"
                    accessibilityState={{ selected: previewRegion === "lumbar" }}
                    onPress={() => setPreviewRegion("lumbar")}
                    style={[ui.segOpt, previewRegion === "lumbar" && ui.segOptActive]}
                  >
                    <Text
                      style={[
                        ui.segOptText,
                        previewRegion === "lumbar" && ui.segOptTextActive,
                      ]}
                    >
                      {t("Lower")}
                    </Text>
                  </Pressable>
                </View>
              </View>
            )}
          </ForwardBendPreviewScene>

          {/* 4 preview sub-step progress tabs */}
          <View style={ui.previewTabsRow}>
            {previewTabs.map((label, idx) => {
              const s = idx as 0 | 1 | 2 | 3;
              const active = previewStep === s;
              const done = s < previewStep;
              return (
                <Pressable
                  key={idx}
                  testID={`preview-tab-${idx}`}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  onPress={() => {
                    if (s === 0) setBendReplayToken((n) => n + 1);
                    setPreviewStep(s);
                  }}
                  style={ui.pstepTab}
                >
                  <View
                    style={[
                      ui.pstepBar,
                      done && ui.pstepBarDone,
                      active && ui.pstepBarActive,
                    ]}
                  />
                  <Text
                    style={[ui.pstepLabel, active && ui.pstepLabelActive]}
                    numberOfLines={1}
                  >
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingBottom: 8 }}
            showsVerticalScrollIndicator={false}
          >
            {previewStep === 0 && (
              <View>
                <View style={[ui.roleBadge, ui.roleBadgePatient]}>
                  <Text style={ui.roleBadgePatientText}>{t("Say to the patient")}</Text>
                </View>
                <Text accessibilityRole="header" style={ui.h2}>
                  {t("How the patient bends")}
                </Text>
                <BulletList
                  tone="patient"
                  items={[
                    t("Stand with **feet hip-width apart**, side by side"),
                    t("Keep **knees straight**, arms hanging with hands together"),
                    t("**Bend forward comfortably** from the waist"),
                    t("**Stop right away** if painful or unsteady"),
                  ]}
                />
              </View>
            )}

            {previewStep === 1 && (
              <View>
                <View style={[ui.roleBadge, ui.roleBadgeOperator]}>
                  <Text style={ui.roleBadgeOperatorText}>{t("Operator")}</Text>
                </View>
                <Text accessibilityRole="header" style={ui.h2}>
                  {t("Find the highest raised spot")}
                </Text>
                <BulletList
                  items={[
                    t("**Look from directly behind** at eye level with the patient’s bent back"),
                    t("Scan across the highlighted area to spot where the **ribs or back curve rises highest**"),
                    t("**Middle Back:** check across the shoulder blades & ribcage"),
                    t("**Lower Back:** check just above the waist"),
                  ]}
                />
              </View>
            )}

            {previewStep === 2 && (
              <View>
                <View style={[ui.roleBadge, ui.roleBadgeOperator]}>
                  <Text style={ui.roleBadgeOperatorText}>{t("Operator")}</Text>
                </View>
                <Text accessibilityRole="header" style={ui.h2}>
                  {t("Place the phone across that spot")}
                </Text>
                <BulletList
                  items={[
                    t("Hold upright in **landscape, screen facing you**"),
                    t("**Charging port on patient’s left** (front camera on right)"),
                    t("Rest the long bottom edge **lightly across the highest spot** — don’t press down"),
                  ]}
                />
              </View>
            )}

            {previewStep === 3 && (
              <View>
                <View style={[ui.roleBadge, ui.roleBadgeOperator]}>
                  <Text style={ui.roleBadgeOperatorText}>{t("Operator")}</Text>
                </View>
                <Text accessibilityRole="header" style={ui.h2}>
                  {t("Leave a gap for the spine")}
                </Text>
                <BulletList
                  items={[
                    t("Grip the sides with **both thumbs inline under the bottom edge**"),
                    t("Leave a **clear gap between your thumbs** right over the spine"),
                    t("Hold **still for 2 seconds** — a vibration confirms each reading"),
                  ]}
                />
              </View>
            )}
          </ScrollView>

          <View style={ui.ctaWrap}>
            <Pressable
              testID="preview-next-btn"
              accessibilityRole="button"
              onPress={() => {
                if (previewStep < 3) {
                  setPreviewStep((previewStep + 1) as 0 | 1 | 2 | 3);
                } else {
                  setStage("flip");
                }
              }}
              style={({ pressed }) => [ui.primaryBtn, { opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={ui.primaryBtnText}>{previewNextLabel}</Text>
            </Pressable>
          </View>
        </View>
      )}

      {/* SLIDE 4: FLIP PHONE (Portrait, one-shot 3D clockwise rotation + 3D arrow) */}
      {stage === "flip" && (
        <View style={ui.portraitBody}>
          <RotatePhoneTransition
            toLandscape
            continueBusy={orientationBusy}
            onContinue={() => void enterLandscapeCalibration()}
          />
          {orientationError && (
            <View style={{ paddingTop: 10, gap: 8 }}>
              <Text accessibilityRole="alert" style={styles.error}>
                {t("Could not rotate the screen. Try again.")}
              </Text>
              <Button label={t("Retry")} onPress={() => void enterLandscapeCalibration()} />
            </View>
          )}
        </View>
      )}

      {/* SLIDE 5: CALIBRATE (Landscape) */}
      {stage === "calibrate" && (
        <View style={ui.landscapeGrid}>
          <View style={ui.landLeft}>
            <View style={[ui.roleBadge, ui.roleBadgeOperator, { marginBottom: 0 }]}>
              <Text style={ui.roleBadgeOperatorText}>{t("Step 5 · Calibrate")}</Text>
            </View>
            <Text accessibilityRole="header" style={ui.h2}>
              {t("Set on a flat table")}
            </Text>
            <View style={ui.landCard}>
              <View style={{ width: 112, height: 74 }}>
                <PhoneFlipScene
                  mode="calibrate"
                  height={74}
                  style={{ borderRadius: 12 }}
                  accessibilityLabel={t("Stand the long bottom edge on a level surface. Charging port on left, screen facing you.")}
                />
              </View>
              <RichText
                text={t("Stand the long bottom edge on a level surface. **Charging port on left**, screen facing you.")}
                style={ui.landCardText}
              />
            </View>

            {!!error && (
              <View style={{ gap: 6, alignItems: "flex-start" }}>
                <Text accessibilityRole="alert" style={[styles.error, { fontSize: 12, lineHeight: 17 }]}>
                  {t(error)}
                </Text>
                {permissionDenied ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void Linking.openSettings()}
                    style={ui.compactGhostBtn}
                  >
                    <Text style={ui.compactGhostText}>{t("Open Settings")}</Text>
                  </Pressable>
                ) : (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void startMotion()}
                    style={ui.compactPrimaryBtn}
                  >
                    <Text style={ui.compactPrimaryText}>{t("Retry")}</Text>
                  </Pressable>
                )}
              </View>
            )}
          </View>

          <View style={ui.landRight}>
            <CalibrationRing
              size={ringSize}
              progress={calibratedDone ? 1 : progress}
              done={calibratedDone}
              angleText={angle === null ? "—" : `${Math.abs(angle).toFixed(1)}°`}
              statusText={t(busy ? "Recording…" : sensorHint)}
              countText={t("{{progress}}% steady", {
                progress: Math.round((calibratedDone ? 1 : progress) * 100),
              })}
            />
          </View>
        </View>
      )}

      {/* SLIDES 6 & 7: MIDDLE BACK (3x) & LOWER BACK (3x) (Landscape) */}
      {stage === "measure" && phase === "handoff" && (
        <View style={ui.handoffWrap}>
          <View style={{ width: Math.min(176, width * 0.28) }}>
            <ForwardBendGuide region="lumbar" compact={false} height={Math.min(200, height - 92)} />
          </View>
          <View style={{ flex: 1, maxWidth: 360, gap: 8 }}>
            <View style={[ui.roleBadge, ui.roleBadgeSuccess, { marginBottom: 0 }]}>
              <Text style={ui.roleBadgeSuccessText}>{t("Middle Back Complete")}</Text>
            </View>
            <Text accessibilityRole="header" style={ui.h2}>
              {t("Now repeat for the Lower Back")}
            </Text>
            <RichText
              text={t("Move down to the **lower back (above the waist)**. Rest the phone lightly on the highest raised spot for 3 quick readings.")}
              style={ui.lead}
            />
            <View style={{ flexDirection: "row", marginTop: 4 }}>
              <Pressable
                testID="measure-handoff-start-btn"
                accessibilityRole="button"
                onPress={() => {
                  setSensorHint("Keep steady");
                  changePhase("reposition");
                }}
                style={({ pressed }) => [ui.compactPrimaryBtn, { opacity: pressed ? 0.85 : 1 }]}
              >
                <Text style={ui.compactPrimaryText}>{t("Start Lower Back readings →")}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}

      {stage === "measure" && phase !== "handoff" && (
        <View style={ui.landscapeGrid}>
          <View style={ui.landLeft}>
            {/* Consistent SpineTest blue badge, zero dots */}
            <View style={[ui.roleBadge, ui.roleBadgeOperator, { marginBottom: 0 }]}>
              <Text style={ui.roleBadgeOperatorText}>
                {t(
                  region === "lumbar"
                    ? "Part 2 of 2 · Lower Back"
                    : "Part 1 of 2 · Middle Back",
                )}
              </Text>
            </View>

            {/* Compact informational 3D region card (NOT a button!) */}
            {showQuickGuide ? (
              <View style={{ height: 98, borderRadius: 18, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.line }} />
            ) : (
              <ForwardBendGuide region={region} compact width={104} height={80} />
            )}

            {/* 3 reading pills */}
            <View style={ui.readingPills}>
              {[0, 1, 2].map((i) => {
                const capturedVal = capturedAngles[i];
                const isCaptured = capturedVal !== undefined;
                const isCurrent = i === capturedAngles.length && phase !== "reposition";
                return (
                  <View
                    key={i}
                    style={[
                      ui.rPill,
                      isCaptured && ui.rPillCaptured,
                      isCurrent && ui.rPillCurrent,
                    ]}
                  >
                    <Text
                      style={[
                        ui.rPillText,
                        isCaptured && { color: "#16A34A" },
                        isCurrent && { color: colors.blue },
                      ]}
                    >
                      {isCaptured
                        ? `${i + 1}: ${capturedVal.toFixed(1)}°`
                        : isCurrent
                          ? `${i + 1}: …`
                          : `${i + 1}: —`}
                    </Text>
                  </View>
                );
              })}
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Pressable
                testID="measure-guide-btn"
                accessibilityRole="button"
                onPress={() => {
                  setQuickGuideStep(2);
                  setShowQuickGuide(true);
                }}
                style={({ pressed }) => [ui.compactGhostBtn, { opacity: pressed ? 0.75 : 1 }]}
              >
                <Text style={ui.compactGhostText}>? {t("Guide")}</Text>
              </Pressable>
              {pendingReading.current && (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => {
                    if (pendingReading.current) void persistReading(pendingReading.current);
                  }}
                  style={ui.compactPrimaryBtn}
                >
                  <Text style={ui.compactPrimaryText}>{t("Retry saving reading")}</Text>
                </Pressable>
              )}
            </View>

            {!!error && (
              <Text accessibilityRole="alert" style={[styles.error, { fontSize: 12, lineHeight: 16 }]}>
                {t(error)}
              </Text>
            )}
          </View>

          <View style={ui.landRight}>
            <MeasurementRing
              size={ringSize}
              capturedCount={capturedAngles.length}
              activeProgress={progress}
              tiltDegrees={angle}
              statusTone={
                capturedAngles.length >= READINGS_PER_ZONE
                  ? "success"
                  : phase === "reposition"
                    ? "reposition"
                    : "active"
              }
              angleText={angle === null ? "—" : `${Math.abs(angle).toFixed(1)}°`}
              statusText={
                capturedAngles.length >= READINGS_PER_ZONE
                  ? t("Area complete!")
                  : phase === "reposition"
                    ? t("Lift & place again")
                    : progress > 0.02
                      ? t("Hold steady… {{progress}}%", { progress: Math.round(progress * 100) })
                      : t(busy ? "Recording…" : sensorHint)
              }
              countText={
                capturedAngles.length >= READINGS_PER_ZONE
                  ? t("3 of 3 saved")
                  : phase === "reposition"
                    ? t("{{count}} of 3 saved", { count: capturedAngles.length })
                    : t("Reading {{current}} of 3", { current: Math.min(3, capturedAngles.length + 1) })
              }
            />
          </View>
        </View>
      )}

      {/* Quick-reference 3D placement & hands modal (preserves calibration & readings!) */}
      <Modal
        visible={showQuickGuide}
        animationType="fade"
        transparent
        supportedOrientations={["landscape-left", "landscape-right", "portrait"]}
        onRequestClose={() => setShowQuickGuide(false)}
      >
        <View style={ui.modalBackdrop}>
          <View style={ui.modalSheet}>
            <View style={{ width: "48%" }}>
              <ForwardBendPreviewScene
                step={quickGuideStep}
                region={region}
                replayToken={0}
                height={Math.min(220, height - 80)}
                chargingPortLabel={t("Charging port (left)")}
                frontCameraLabel={t("Front camera")}
              />
            </View>
            <View style={{ flex: 1, justifyContent: "space-between", gap: 8 }}>
              <View style={{ gap: 8 }}>
                <View style={ui.segToggle}>
                  {([1, 2, 3] as const).map((s) => (
                    <Pressable
                      key={s}
                      accessibilityRole="button"
                      onPress={() => setQuickGuideStep(s)}
                      style={[ui.segOpt, quickGuideStep === s && ui.segOptActive]}
                    >
                      <Text style={[ui.segOptText, quickGuideStep === s && ui.segOptTextActive]}>
                        {s === 1 ? t("Highest spot") : s === 2 ? t("Phone") : t("Hands")}
                      </Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={ui.h2}>
                  {quickGuideStep === 1
                    ? t("Find the highest raised spot")
                    : quickGuideStep === 2
                      ? t("Place the phone across that spot")
                      : t("Leave a gap for the spine")}
                </Text>
                <Text style={ui.lead}>
                  {quickGuideStep === 1
                    ? t("Look from directly behind at eye level to find where the back curve rises highest.")
                    : quickGuideStep === 2
                      ? t("Hold upright in landscape with the screen facing you and charging port on the patient’s left.")
                      : t("Grip the sides with both thumbs inline under the bottom edge, leaving a clear gap over the spine.")}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowQuickGuide(false)}
                style={ui.compactPrimaryBtn}
              >
                <Text style={ui.compactPrimaryText}>{t("Back to measurement")}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const ui = StyleSheet.create({
  header: {
    height: 46,
    paddingHorizontal: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerLandscape: {
    height: 36,
    paddingHorizontal: 12,
  },
  backText: {
    color: colors.blue,
    fontSize: 15,
    fontWeight: "600",
  },
  stepDots: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
  },
  stepDot: {
    width: 6,
    height: 6,
    borderRadius: 99,
    backgroundColor: "#CFD8E8",
  },
  stepDotDone: {
    backgroundColor: "#9BB1FC",
  },
  stepDotActive: {
    width: 18,
    backgroundColor: colors.blue,
  },
  headerStepLabel: {
    fontSize: 11.5,
    fontWeight: "700",
    color: colors.muted,
    minWidth: 56,
    textAlign: "right",
    fontVariant: ["tabular-nums"],
  },
  portraitBody: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 6,
    paddingBottom: 6,
  },
  eyebrow: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.9,
    textTransform: "uppercase",
    color: colors.blue,
    marginBottom: 4,
  },
  h1: {
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: -0.6,
    lineHeight: 28,
    color: colors.navy,
  },
  h2: {
    fontSize: 19,
    fontWeight: "800",
    letterSpacing: -0.35,
    lineHeight: 23,
    color: colors.navy,
  },
  lead: {
    fontSize: 13.5,
    lineHeight: 19.5,
    color: colors.muted,
    marginTop: 5,
  },
  twoColRow: {
    flexDirection: "row",
    gap: 10,
  },
  regionCaptionCard: {
    flex: 1,
    borderRadius: 16,
    borderWidth: 1.2,
    paddingVertical: 10,
    paddingHorizontal: 10,
    alignItems: "center",
  },
  regionMiddleCard: {
    backgroundColor: "#F4F7FF",
    borderColor: "#CEDBFF",
  },
  regionLowerCard: {
    backgroundColor: "#F0FAFB",
    borderColor: "#BFE7EC",
  },
  regionTag: {
    fontSize: 14,
    fontWeight: "800",
  },
  regionSub: {
    marginTop: 2,
    fontSize: 11,
    fontWeight: "600",
    color: colors.muted,
  },
  regionPlain: {
    marginTop: 3,
    fontSize: 11.5,
    color: colors.muted,
    textAlign: "center",
    lineHeight: 15,
  },
  overviewNote: {
    marginTop: 10,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 15,
    paddingVertical: 10,
    paddingHorizontal: 12,
    alignItems: "center",
  },
  overviewNoteText: {
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.muted,
    textAlign: "center",
  },
  roleMiniBox: {
    flex: 1,
    borderRadius: 15,
    borderWidth: 1.4,
    paddingVertical: 10,
    paddingHorizontal: 11,
  },
  operatorMiniBox: {
    backgroundColor: "#F2F6FF",
    borderColor: "#C7D7FE",
  },
  patientMiniBox: {
    backgroundColor: "#FFFBEB",
    borderColor: "#FDE08D",
  },
  roleMiniTitle: {
    fontSize: 13,
    fontWeight: "800",
  },
  roleMiniText: {
    fontSize: 11.5,
    lineHeight: 16,
    color: "#4C5B73",
    marginTop: 4,
  },
  checkCard: {
    backgroundColor: colors.white,
    borderWidth: 1.5,
    borderColor: colors.line,
    borderRadius: 18,
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  checkCardChecked: {
    borderColor: colors.blue,
    backgroundColor: "#F7F9FF",
  },
  checkBox: {
    width: 24,
    height: 24,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: "#C2CEE2",
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  checkBoxChecked: {
    backgroundColor: colors.blue,
    borderColor: colors.blue,
  },
  checkMark: {
    color: colors.white,
    fontSize: 14,
    fontWeight: "800",
  },
  checkTitle: {
    fontSize: 14.5,
    fontWeight: "700",
    color: colors.navy,
  },
  checkDesc: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.muted,
    marginTop: 2,
  },
  hudTop: {
    position: "absolute",
    top: 9,
    left: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  hudBottom: {
    position: "absolute",
    bottom: 9,
    left: 10,
    right: 10,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  hudChip: {
    backgroundColor: "rgba(255, 255, 255, 0.92)",
    borderWidth: 1,
    borderColor: "rgba(22, 33, 59, 0.08)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  hudChipText: {
    fontSize: 10.5,
    fontWeight: "700",
    color: colors.navy,
  },
  hudBtn: {
    backgroundColor: "rgba(255, 255, 255, 0.92)",
    borderWidth: 1,
    borderColor: "rgba(22, 33, 59, 0.10)",
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  hudBtnText: {
    fontSize: 10.5,
    fontWeight: "700",
    color: colors.blue,
  },
  segToggle: {
    flexDirection: "row",
    backgroundColor: "rgba(255, 255, 255, 0.94)",
    borderWidth: 1,
    borderColor: "rgba(22, 33, 59, 0.08)",
    borderRadius: 999,
    padding: 2,
    gap: 2,
    alignSelf: "flex-start",
  },
  segOpt: {
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  segOptActive: {
    backgroundColor: colors.blue,
  },
  segOptText: {
    fontSize: 10.5,
    fontWeight: "700",
    color: colors.muted,
  },
  segOptTextActive: {
    color: colors.white,
  },
  previewTabsRow: {
    flexDirection: "row",
    gap: 6,
    marginTop: 10,
    marginBottom: 8,
  },
  pstepTab: {
    flex: 1,
    gap: 4,
  },
  pstepBar: {
    height: 4,
    borderRadius: 99,
    backgroundColor: "#DAE1EE",
  },
  pstepBarDone: {
    backgroundColor: "#98B0FD",
  },
  pstepBarActive: {
    backgroundColor: colors.blue,
  },
  pstepLabel: {
    fontSize: 10,
    fontWeight: "700",
    color: colors.muted,
  },
  pstepLabelActive: {
    color: colors.blue,
  },
  roleBadge: {
    alignSelf: "flex-start",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    marginBottom: 6,
  },
  roleBadgePatient: {
    backgroundColor: "#FEF3C7",
  },
  roleBadgePatientText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#B45309",
  },
  roleBadgeOperator: {
    backgroundColor: "#EBF0FF",
  },
  roleBadgeOperatorText: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.blue,
  },
  roleBadgeSuccess: {
    backgroundColor: "#E9F9EF",
  },
  roleBadgeSuccessText: {
    fontSize: 11,
    fontWeight: "700",
    color: "#16A34A",
  },
  bulletRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 9,
  },
  bulletMark: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginTop: 6.5,
  },
  bulletText: {
    flex: 1,
    fontSize: 13.2,
    lineHeight: 19,
    color: colors.text,
  },
  ctaWrap: {
    paddingTop: 10,
  },
  primaryBtn: {
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.blue,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    shadowColor: colors.blue,
    shadowOpacity: 0.24,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 5 },
    elevation: 3,
  },
  primaryBtnDisabled: {
    backgroundColor: "#CBD5E8",
    shadowOpacity: 0,
    elevation: 0,
  },
  primaryBtnText: {
    color: colors.white,
    fontSize: 15.5,
    fontWeight: "700",
  },
  primaryBtnTextDisabled: {
    color: "#586780",
    fontSize: 14,
  },
  landscapeGrid: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 14,
    gap: 18,
  },
  landLeft: {
    flex: 1.1,
    gap: 8,
    justifyContent: "center",
  },
  landRight: {
    flex: 0.9,
    alignItems: "center",
    justifyContent: "center",
  },
  landCard: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 18,
    padding: 9,
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  landCardText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 17,
    color: "#475569",
  },
  readingPills: {
    flexDirection: "row",
    gap: 6,
  },
  rPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
  },
  rPillCaptured: {
    backgroundColor: "#E9F9EF",
    borderColor: "#B7EBC9",
  },
  rPillCurrent: {
    backgroundColor: "#EBF0FF",
    borderColor: "#BFD0FD",
  },
  rPillText: {
    fontSize: 11,
    fontWeight: "700",
    color: colors.muted,
    fontVariant: ["tabular-nums"],
  },
  compactPrimaryBtn: {
    backgroundColor: colors.blue,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 9,
    alignItems: "center",
    justifyContent: "center",
  },
  compactPrimaryText: {
    color: colors.white,
    fontSize: 12.5,
    fontWeight: "700",
  },
  compactGhostBtn: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  compactGhostText: {
    color: colors.navy,
    fontSize: 12,
    fontWeight: "700",
  },
  handoffWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    gap: 20,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: "rgba(15, 23, 42, 0.55)",
    alignItems: "center",
    justifyContent: "center",
    padding: 18,
  },
  modalSheet: {
    width: "100%",
    maxWidth: 660,
    backgroundColor: colors.bg,
    borderRadius: 24,
    padding: 16,
    flexDirection: "row",
    gap: 16,
    borderWidth: 1,
    borderColor: colors.line,
  },
});
