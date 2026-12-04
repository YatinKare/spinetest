import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppState, Linking, ScrollView, Text, View } from "react-native";
import { DeviceMotion } from "expo-sensors";
import * as Haptics from "expo-haptics";
import {
  type Assessment,
  type RotationReading,
  regionLabels,
  regions,
} from "../domain/assessment";
import {
  fusedTilt, RepositionGate, SteadyCapture,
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

export function RotationFlow({
  assessment,
  onSave,
  onClose,
}: {
  assessment: Assessment;
  onSave: (reading: RotationReading) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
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
        const sample =
          event.acceleration && event.rotationRate
            ? fusedTilt({
                at: event.accelerationIncludingGravity.timestamp * 1000,
                acceleration: event.acceleration,
                accelerationIncludingGravity:
                  event.accelerationIncludingGravity,
                rotationSpeed: Math.hypot(
                  event.rotationRate.alpha,
                  event.rotationRate.beta,
                  event.rotationRate.gamma,
                ),
              })
            : null;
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
            ? "Keep the screen facing up"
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
  const region = regions[regionIndex]!;
  return (
    <View style={styles.screen}>
      <Header title={t("Trunk rotation")} onBack={onClose} backDisabled={busy} backLabel={t("Done")} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.eyebrow}>{t("TRUNK ROTATION")}</Text>
        <Text style={styles.title}>
          {phase === "intro"
            ? t("2 people required")
            : phase === "calibration"
              ? t("Calibrate on a level surface")
              : t(regionLabels[region])}
        </Text>
        {phase === "intro" && (
          <>
            <Text style={styles.subtitle}>
              {t("Operator: read these steps and explain them to the person.")}
            </Text>
            <View style={styles.card}>
              <ForwardBendGuide animated />
              <Text style={styles.body}>
                {t("Feet together, knees straight, hands together. Bend forward comfortably. Stop if painful or unsteady.")}
              </Text>
            </View>
            <View style={styles.card}>
              <Text style={styles.h2}>{t("Phone placement")}</Text>
              <Text style={styles.body}>
                {t("Remove the case. Screen up, long edge across the back, phone top toward the person’s left. Keep this orientation.")}
              </Text>
              <Text style={styles.body}>
                {t("Rest lightly without pressing. Hold still for 2 seconds. A vibration confirms each automatic reading.")}
              </Text>
            </View>
            <Text style={styles.small}>
              {t("Phone tilt depends on placement. It is an observation, not a clinical scoliosis diagnosis.")}
            </Text>
          </>
        )}
        {phase === "calibration" && (
          <>
            <Text style={styles.subtitle}>
              {t("Place the phone screen-up on a known level surface. Do not touch it while the progress fills.")}
            </Text>
            <Text style={styles.small}>
              {t("Calibration records automatically. Then lift and reposition the phone on the back.")}
            </Text>
          </>
        )}
        {(phase === "reading" || phase === "reposition") && (
          <Text accessibilityLiveRegion="polite" style={styles.subtitle}>
            {t("Reading {{current}}/3 · take 3 readings in this zone", { current: readingNumber })}
          </Text>
        )}
        {phase === "reposition" && (
          <>
            <ForwardBendGuide region={region} />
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
              {t("Screen up · long edge across back · phone top toward person’s left")}
            </Text>
          </>
        )}
        {(phase === "reading" || phase === "calibration") && (
          <View
            style={[styles.card, { paddingVertical: 38, alignItems: "center" }]}
          >
            {phase === "reading" && <ForwardBendGuide region={region} />}
            <Text
              style={{
                color: colors.navy,
                fontSize: 60,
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
                marginTop: 20,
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
        />
      )}
      {sensorStarted && phase === "reading" && (
        <Text
          style={[styles.small, { textAlign: "center", paddingBottom: 12 }]}
        >
          {t("No capture button needed")}
        </Text>
      )}
    </View>
  );
}
