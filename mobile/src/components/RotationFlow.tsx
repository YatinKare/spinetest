import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, BackHandler, Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { DeviceMotion } from "expo-sensors";
import * as ScreenOrientation from "expo-screen-orientation";
import { RotatePhoneTransition } from "./RotatePhoneTransition";
import * as Haptics from "expo-haptics";
import {
  type Assessment,
  type RotationReading,
  regionLabels,
  regions,
} from "../domain/assessment";
import {
  fusedTilt, isOppositeLandscape, RepositionGate, SteadyCapture,
  CALIBRATION_ACCELERATION_CAP, READING_ACCELERATION_CAP, ROTATION_SPEED_CAP,
  CALIBRATION_CROSS_TILT_CAP, READING_CROSS_TILT_CAP,
  CALIBRATION_ANGLE_CAP, READING_ANGLE_CAP,
} from "../domain/motion";
import { combineReadings, READINGS_PER_ZONE } from "../domain/repeatReadings";
import { colors, styles } from "../theme";
import { ForwardBendGuide } from "./ForwardBendGuide";
import { BottomAction, Button, Header } from "./UI";

type Phase = "intro" | "calibration" | "reposition" | "reading";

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

type RotationProps = {
  assessment: Assessment;
  onSave: (reading: RotationReading) => Promise<void>;
  onClose: () => void;
};

export function RotationFlow(props: RotationProps) {
  const { t } = useTranslation();
  const [mode, setMode] = useState<"entering" | "active" | "exiting">("entering");
  const [orientationError, setOrientationError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const close = useRef(props.onClose);
  close.current = props.onClose;
  useEffect(() => {
    let disposed = false;
    const timer = setTimeout(() => {
      // Interface landscape-left puts the charging port on the person's left.
      const lock = mode === "entering" ? ScreenOrientation.OrientationLock.LANDSCAPE_LEFT : ScreenOrientation.OrientationLock.PORTRAIT_UP;
      void ScreenOrientation.lockAsync(lock).then(() => {
        if (disposed) return;
        if (mode === "entering") setMode("active");
        else if (mode === "exiting") close.current();
      }).catch(() => { if (!disposed) setOrientationError(true); });
    }, 1300);
    if (mode === "active") clearTimeout(timer);
    return () => { disposed = true; clearTimeout(timer); };
  }, [mode, attempt]);
  useEffect(() => () => {
    void ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);
  if (mode !== "active") return (
    <View style={styles.screen}>
      <RotatePhoneTransition key={mode} toLandscape={mode === "entering"} />
      {orientationError && <View style={{ padding: 20, gap: 8 }}>
        <Text accessibilityRole="alert" style={styles.error}>{t("Could not rotate the screen. Try again.")}</Text>
        <Button label={t("Retry")} onPress={() => { setOrientationError(false); setAttempt((n) => n + 1); }} />
        <Button secondary label={t("Done")} onPress={() => {
          setOrientationError(false);
          if (mode === "exiting") close.current();
          else { setMode("exiting"); setAttempt((n) => n + 1); }
        }} />
      </View>}
    </View>
  );
  return <RotationSession {...props} onClose={() => setMode("exiting")} />;
}

function RotationSession({
  assessment,
  onSave,
  onClose,
}: {
  assessment: Assessment;
  onSave: (reading: RotationReading) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const landscape = width > height;
  const [checked, setChecked] = useState<number[]>([]);
  const firstMissing = regions.findIndex((r) => !assessment.rotation[r]);
  const [phase, setPhase] = useState<Phase>("intro"),
    phaseRef = useRef<Phase>("intro");
  const [regionIndex, setRegionIndex] = useState(
      firstMissing < 0 ? 0 : firstMissing,
    ),
    regionRef = useRef(regionIndex);
  const [progress, setProgress] = useState(0),
    [angle, setAngle] = useState<number | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [sensorHint, setSensorHint] = useState(
    "Keep steady · automatic capture",
  );
  const [sensorStarted, setSensorStarted] = useState(false),
    [permissionDenied, setPermissionDenied] = useState(false);
  const capture = useRef(new SteadyCapture()),
    gate = useRef(new RepositionGate(0)),
    calibration = useRef(0);
  const subscription = useRef<ReturnType<
    typeof DeviceMotion.addListener
  > | null>(null);
  const lastEvent = useRef(0),
    saving = useRef(false),
    saveRef = useRef(onSave);
  const repeated = useRef<RotationReading[]>([]);
  const [readingNumber, setReadingNumber] = useState(1);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const pendingReading = useRef<RotationReading | null>(null);
  const mounted = useRef(true);
  const starting = useRef(false);
  const changePhase = (value: Phase) => {
    phaseRef.current = value;
    setPhase(value);
    setProgress(0);
    capture.current.reset();
  };
  saveRef.current = onSave;
  useEffect(() => {
    mounted.current = true;
    const listener = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        capture.current.reset();
        setProgress(0);
      }
    });
    const timer = setInterval(() => {
      if (
        lastEvent.current &&
        Date.now() - lastEvent.current > 2500 &&
        ["calibration", "reading"].includes(phaseRef.current)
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
      listener.remove();
      clearInterval(timer);
    };
  }, []);
  async function persistReading(reading: RotationReading) {
    if (saving.current) return;
    setBusy(true);
    saving.current = true;
    try {
      await saveRef.current(reading);
      if (!mounted.current) return;
      pendingReading.current = null;
      void Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
      const next = regionRef.current + 1;
      repeated.current = [];
      setReadingNumber(1);
      if (next >= regions.length) {
        subscription.current?.remove();
        closeRef.current();
      } else {
        gate.current = new RepositionGate(
          reading.degrees + calibration.current,
        );
        regionRef.current = next;
        setRegionIndex(next);
        changePhase("reposition");
      }
    } catch {
      pendingReading.current = reading;
      setError("This reading could not be saved. Keep the app open and retry.");
    } finally {
      setBusy(false);
      saving.current = false;
    }
  }
  async function start() {
    if (starting.current) return;
    starting.current = true;
    setError("");
    setBusy(true);
    setPermissionDenied(false);
    try {
      const available = await motionAvailable();
      if (!mounted.current) return;
      if (!available) {
        setError(
          "Motion sensing is unavailable on this device. Your standing photo is saved.",
        );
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
        if (AppState.currentState !== "active" || saving.current || pendingReading.current) return;
        const motionInput =
          event.acceleration && event.rotationRate
            ? {
                at: event.accelerationIncludingGravity.timestamp * 1000,
                acceleration: event.acceleration,
                accelerationIncludingGravity:
                  event.accelerationIncludingGravity,
                rotationSpeed: Math.hypot(
                  event.rotationRate.alpha,
                  event.rotationRate.beta,
                  event.rotationRate.gamma,
                ),
              }
            : null;
        const sample = motionInput ? fusedTilt(motionInput) : null;
        const currentPhase = phaseRef.current;
        if (currentPhase === "reposition") {
          if (gate.current.update(sample)) {
            setError("");
            changePhase("reading");
          }
          return;
        }
        if (currentPhase !== "calibration" && currentPhase !== "reading")
          return;
        setError((previous) =>
          previous.startsWith("Motion readings paused.") ? "" : previous,
        );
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
                : sample.acceleration > (currentPhase === "calibration" ? CALIBRATION_ACCELERATION_CAP : READING_ACCELERATION_CAP) || sample.rotationSpeed > ROTATION_SPEED_CAP
                  ? "Let the phone settle"
                  : "Keep steady · automatic capture",
        );
        setAngle(
          sample
            ? sample.degrees -
                (currentPhase === "calibration" ? 0 : calibration.current)
            : null,
        );
        const state = capture.current.update(
          sample,
          currentPhase === "calibration",
        );
        setProgress(state.progress);
        if (!state.result) return;
        setError("");
        if (currentPhase === "calibration") {
          calibration.current = state.result.degrees;
          gate.current = new RepositionGate(state.result.degrees);
          void Haptics.notificationAsync(
            Haptics.NotificationFeedbackType.Success,
          ).catch(() => {});
          changePhase("reposition");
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
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          if (repeated.current.length === READINGS_PER_ZONE) {
            const combined = combineReadings(repeated.current);
            if (combined) {
              void persistReading(combined);
              return;
            }
            repeated.current = [];
            setError("Let's try that reading again");
          }
          setReadingNumber(repeated.current.length + 1);
          gate.current = new RepositionGate(state.result.degrees);
          changePhase("reposition");
        }
      });
      setSensorStarted(true);
      changePhase("calibration");
    } catch {
      if (mounted.current) setError("Motion sensing could not start. Try again.");
    } finally {
      starting.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  useEffect(() => {
    const handler = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!saving.current) onClose();
      return true;
    });
    return () => handler.remove();
  }, [onClose]);
  const setupSteps = [
    "2 people required. Operator: explain each step before you begin.",
    "Feet hip-width apart, side by side, knees fully extended. Hands together; bend forward comfortably. Stop if painful or unsteady.",
    "Case off. Hold upright in landscape, screen facing you. Charging port toward the person’s left.",
    "Rest the long bottom edge lightly across the back. Both thumbs on the edge, spine in the gap.",
    "Thoracic T1–T12: place at the most prominent rib hump.",
    "Lumbar L1–L5: place at the most prominent lumbar muscle prominence.",
  ];
  const region = regions[regionIndex]!;
  return (
    <View style={[styles.screen, { paddingLeft: insets.left, paddingRight: insets.right }]}>
      <Header title="" onBack={onClose} backDisabled={busy} backLabel={t("Done")} />
      <View style={{ flex: 1, flexDirection: landscape ? "row" : "column", paddingHorizontal: 16, gap: 18 }}>
        {landscape && phase !== "calibration" && <View style={{ width: "42%", justifyContent: "center" }}>
          <ForwardBendGuide region={region} compact height={Math.max(80, height - 260)} />
        </View>}
      <ScrollView testID="rotation-setup-scroll" style={{ flex: 1 }} contentContainerStyle={[styles.content, { paddingHorizontal: 4, paddingTop: 4, gap: 10 }]}>
        <Text accessibilityRole="header" style={[styles.title, { fontSize: phase === "intro" ? 28 : 22 }]}>
          {phase === "intro"
            ? t("Trunk rotation")
            : phase === "calibration"
              ? t("Calibrate on a level surface")
              : t(regionLabels[region])}
        </Text>
        {phase === "intro" && (
          <>
            {!landscape && <ForwardBendGuide region={region} />}
            <View style={{ gap: 6 }}>
              {setupSteps.map((step, index) => (
                <Pressable key={step} testID={`rotation-setup-${index + 1}`} accessibilityLabel={`${index + 1}. ${t(step)}`} accessibilityRole="checkbox" accessibilityState={{ checked: checked.includes(index) }} onPress={() => setChecked((current) => current.includes(index) ? current.filter((i) => i !== index) : [...current, index])} style={{ flexDirection: "row", alignItems: "flex-start", gap: 10, paddingVertical: 8, minHeight: 44 }}>
                  <Text style={{ color: checked.includes(index) ? colors.blue : colors.muted, fontSize: 21 }}>{checked.includes(index) ? "☑" : "☐"}</Text>
                  <Text style={[styles.body, { flex: 1, fontSize: 15 }]}>{index + 1}. {t(step)}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.small}>{t("Rest lightly without pressing. Hold still for 2 seconds. A vibration confirms each automatic reading.")}</Text>
            <Text style={styles.small}>
              {t("Phone tilt depends on placement. It is an observation, not a clinical scoliosis diagnosis.")}
            </Text>
          </>
        )}
        {phase === "calibration" && (
          <>
            <Text style={styles.subtitle}>
              {t("Stand the long bottom edge on a level table, screen facing you, charging port to your left. Keep it steady.")}
            </Text>
            <Text style={styles.small}>
              {t("Calibration records automatically. Then lift and reposition the phone on the back.")}
            </Text>
          </>
        )}
        {(phase === "reading" || phase === "reposition") && (
          <Text accessibilityLiveRegion="polite" style={[styles.subtitle, { fontSize: 14, lineHeight: 20 }]}>
            {t("Reading {{current}}/3 · take 3 readings in this zone", { current: readingNumber })}
          </Text>
        )}
        {phase === "reposition" && (
          <>
            {!landscape && <ForwardBendGuide region={region} />}
            <View style={styles.card}>
              <Text style={styles.h2}>{t("Lift, then reposition")}</Text>
              <Text style={styles.body}>
                {t("Lift and tilt the phone away from its last position, then place it in the {{region}} zone.", { region: t(regionLabels[region]).toLowerCase() })}
              </Text>
              <Text style={styles.body}>
                {t(region === "thoracic"
                  ? "Thoracic T1–T12: place at the most prominent rib hump."
                  : "Lumbar L1–L5: place at the most prominent lumbar muscle prominence.")}
              </Text>
              <Text style={styles.small}>
                {t("Recording starts automatically after repositioning. No tap needed.")}
              </Text>
            </View>
            <Text style={styles.small}>
              {t("Upright landscape · charging port toward person’s left · spine between thumbs")}
            </Text>
          </>
        )}
        {(phase === "reading" || phase === "calibration") && (
          <View
            style={[styles.card, { paddingVertical: landscape ? 12 : 38, gap: landscape ? 6 : 12, alignItems: "center" }]}
          >
            {phase === "reading" && !landscape && <ForwardBendGuide region={region} />}
            <Text
              style={{
                color: colors.navy,
                fontSize: landscape ? 48 : 60,
                fontWeight: "600",
                fontVariant: ["tabular-nums"],
              }}
            >
              {angle === null ? "—" : `${angle.toFixed(1)}°`}
            </Text>
            <Text style={styles.body}>{t(busy ? "Recording…" : sensorHint)}</Text>
            <View
              accessibilityRole="progressbar"
              accessibilityValue={{
                min: 0,
                max: 100,
                now: Math.round(progress * 100),
              }}
              style={{
                width: "100%",
                height: 9,
                borderRadius: 5,
                backgroundColor: colors.pale,
                marginTop: landscape ? 12 : 20,
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  width: `${progress * 100}%`,
                  height: 9,
                  backgroundColor: colors.blue,
                }}
              />
            </View>
            <Text style={styles.small}>
              {t("{{progress}}% steady", { progress: Math.round(progress * 100) })}
            </Text>
          </View>
        )}
      </ScrollView>
      </View>
      {!!error && (
        <View style={{ paddingHorizontal: 22, paddingBottom: 8, gap: 10 }}>
          <Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>
          {permissionDenied && (
            <Button
              secondary
              label={t("Open Settings")}
              onPress={() => void Linking.openSettings()}
            />
          )}
          {pendingReading.current && (
            <Button
              label={t("Retry saving reading")}
              busy={busy}
              onPress={() => {
                if (pendingReading.current)
                  void persistReading(pendingReading.current);
              }}
            />
          )}
        </View>
      )}
      {phase === "intro" && (
        <BottomAction
          label={t("Begin calibration")}
          onPress={() => void start()}
          busy={busy}
          disabled={checked.length !== setupSteps.length}
        />
      )}
      {sensorStarted && phase === "reading" && !landscape && (
        <Text
          style={[styles.small, { textAlign: "center", paddingBottom: 12 }]}
        >
          {t("No capture button needed")}
        </Text>
      )}
    </View>
  );
}
