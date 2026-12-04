import React, { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, { Line, Path, Rect } from "react-native-svg";
import { CameraView, useCameraPermissions } from "expo-camera";
import * as FileSystem from "expo-file-system/legacy";
import { useIsFocusedCamera } from "../services/useIsFocusedCamera";
import {
  type Assessment,
  type CapturedPhoto,
  type Point,
  landmarks,
} from "../domain/assessment";
import { analyzeStanding } from "../domain/geometry";
import { createAssessment, removeAssessmentPhoto } from "../services/storage";
import { colors, styles } from "../theme";
import { BottomAction, Button, Header } from "./UI";
import { PhotoMarker } from "./PhotoMarker";
import { InstructionScene } from "./InstructionScene";

const instructions = [
  {
    title: "2 people required",
    text: "The operator reads each step and explains it to the person being assessed. Ask for permission before taking a back photo.",
    landmark: undefined,
  },
  {
    title: "Stand naturally",
    text: "Face away from the camera. Keep feet level, arms relaxed and back visible from the base of the neck to the pelvis.",
    landmark: 1,
  },
  {
    title: "Keep the camera level",
    text: "Use the rear camera at mid-back height. Stand directly behind, keep the whole back in frame and avoid tilting the phone.",
    landmark: 3,
  },
];
export function StandingFlow({
  onClose,
  onComplete,
}: {
  onClose: () => void;
  onComplete: (assessment: Assessment) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState<
    "instructions" | "camera" | "capture" | "mark" | "review"
  >("instructions");
  const [page, setPage] = useState(0);
  const [cameraAttempt, setCameraAttempt] = useState(0);
  const { width, height: screenHeight } = useWindowDimensions();
  const slides = useRef<ScrollView>(null),
    camera = useRef<CameraView>(null);
  const [permission, requestPermission, refreshPermission] = useCameraPermissions();
  const operationActive = useRef(false);
  const [photo, setPhoto] = useState<CapturedPhoto | null>(null),
    [points, setPoints] = useState<Point[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [showPhotoExample, setShowPhotoExample] = useState(false);
  const undo = useRef<Point[][]>([]);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [ready, setReady] = useState(false);
  const cameraActive = useIsFocusedCamera();
  const reviewImageMaxHeight = Math.max(
    160,
    screenHeight - (showPhotoExample ? 390 : 300),
  );
  useEffect(() => {
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshPermission().catch(() => {});
    });
    return () => listener.remove();
  }, [refreshPermission]);
  useEffect(() => {
    if (step === "camera" || !cameraActive) setReady(false);
  }, [step, cameraActive]);
  useEffect(() => {
    if (step !== "camera" || !permission?.granted || !cameraActive || ready)
      return;
    const timeout = setTimeout(() => {
      setError("The camera did not start. Try again.");
    }, 10000);
    return () => clearTimeout(timeout);
  }, [step, permission?.granted, cameraActive, ready, cameraAttempt]);
  useEffect(
    () => () => {
      if (photo)
        void FileSystem.deleteAsync(photo.uri, { idempotent: true }).catch(
          () => {},
        );
    },
    [photo],
  );
  const close = () => {
    if (operationActive.current) return;
    Alert.alert(
      t("Leave assessment?"),
      t("This unfinished photo will be discarded."),
      [
        { text: t("Keep assessing"), style: "cancel" },
        {
          text: t("Leave"),
          style: "destructive",
          onPress: () => {
            if (!operationActive.current) onClose();
          },
        },
      ],
    );
  };
  async function openCamera() {
    try {
      if (!permission?.granted) await requestPermission();
      setStep("camera");
    } catch {
      setError("Camera permission could not be requested. Try again.");
    }
  }
  async function capture() {
    if (operationActive.current || !ready) return;
    operationActive.current = true;
    setBusy(true);
    setError("");
    try {
      const image = await camera.current?.takePictureAsync({
        quality: 0.92,
        exif: false,
        mirror: false,
      });
      if (!image?.width || !image.height) throw new Error("capture");
      setPhoto({ uri: image.uri, width: image.width, height: image.height });
      setPoints([]);
      undo.current = [];
      setStep("capture");
    } catch {
      setError(
        "The photo could not be taken. Hold the phone steady and try again.",
      );
    } finally {
      operationActive.current = false;
      setBusy(false);
    }
  }
  function place(point: Point) {
    undo.current.push([...points]);
    setPoints((old) =>
      selected === null
        ? [...old, point]
        : old.map((p, i) => (i === selected ? point : p)),
    );
    setSelected(null);
    setError("");
  }
  function review() {
    if (!photo) return;
    const result = analyzeStanding(points, photo);
    if (!result.valid) {
      setError(result.message);
      return;
    }
    setSelected(null);
    setStep("review");
  }
  async function confirm() {
    if (!photo || operationActive.current) return;
    const result = analyzeStanding(points, photo);
    if (!result.valid) {
      setError(result.message);
      return;
    }
    operationActive.current = true;
    setBusy(true);
    setError("");
    let assessment: Assessment | undefined;
    try {
      assessment = await createAssessment(photo, result.points, result.metrics);
      await onComplete(assessment);
    } catch {
      if (assessment) await removeAssessmentPhoto(assessment).catch(() => {});
      setError("The assessment could not be saved on this device. Try again.");
    } finally {
      operationActive.current = false;
      setBusy(false);
    }
  }
  const current = selected ?? Math.min(points.length, 4);
  return (
    <View style={styles.screen}>
      <Header
        title={t("Standing photo")}
        onBack={close}
        backLabel={t("Close")}
        backDisabled={busy}
      />
      {step === "instructions" && (
        <>
          <ScrollView
            ref={slides}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={16}
            onScroll={(e) =>
              setPage(Math.round(e.nativeEvent.contentOffset.x / width))
            }
            onMomentumScrollEnd={(e) =>
              setPage(Math.round(e.nativeEvent.contentOffset.x / width))
            }
            style={{ flex: 1 }}
          >
            {instructions.map((slide, i) => (
              <ScrollView
                key={slide.title}
                style={{ width }}
                contentContainerStyle={{ padding: 26, gap: 20 }}
              >
                <Text style={styles.eyebrow}>
                  {t("STANDING PHOTO · {{current}} OF 3", { current: i + 1 })}
                </Text>
                <View
                  style={[
                    styles.card,
                    {
                      backgroundColor: "#F1EFEA",
                      borderColor: "#E1DED7",
                      minHeight: 260,
                    },
                  ]}
                >
                  {page === i ? (
                    <InstructionScene
                      pose="standing"
                      height={270}
                      accessibilityLabel={
                        slide.landmark === undefined
                          ? t("Standing back view with relaxed arms and level stance")
                          : t("Back view: {{landmark}}", {
                              landmark: t(landmarks[slide.landmark]!.title),
                            })
                      }
                    />
                  ) : (
                    <View style={{ height: 270 }} />
                  )}
                </View>
                <Text style={styles.title}>{t(slide.title)}</Text>
                <Text style={styles.subtitle}>{t(slide.text)}</Text>
              </ScrollView>
            ))}
          </ScrollView>
          <View
            style={{ flexDirection: "row", justifyContent: "center", gap: 8 }}
          >
            {instructions.map((_, i) => (
              <View
                key={i}
                style={{
                  height: 6,
                  width: i === page ? 22 : 6,
                  borderRadius: 3,
                  backgroundColor: i === page ? colors.blue : "#CFD8EB",
                }}
              />
            ))}
          </View>
          {error && (
            <Text style={[styles.error, { marginHorizontal: 22 }]}>
              {t(error)}
            </Text>
          )}
          <BottomAction
            label={t(page === 2 ? "Open camera" : "Continue")}
            onPress={() =>
              page === 2
                ? void openCamera()
                : slides.current?.scrollTo({
                    x: width * (page + 1),
                    animated: true,
                  })
            }
          />
        </>
      )}
      {step === "camera" && (
        <>
          <View style={flow.cameraToolbar}>
            <Text style={styles.small}>{t("Frame neck to pelvis")}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("Capture reminders")}
              onPress={() => Alert.alert(t("Capture reminders"), t("Stand facing away, relax the arms, keep the phone level, and include the back from neck to pelvis."))}
              hitSlop={10}
              style={flow.infoButton}
            >
              <Text style={flow.infoText}>i</Text>
            </Pressable>
          </View>
          {!permission ? (
            <ActivityIndicator />
          ) : permission.granted ? (
            <View style={flow.camera}>
              {cameraActive && (
                <CameraView
                  key={cameraAttempt}
                  ref={camera}
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  mode="picture"
                  animateShutter
                  onCameraReady={() => {
                    setReady(true);
                    setError("");
                  }}
                  onMountError={() => {
                    setReady(false);
                    setError(
                      "The rear camera is unavailable. Try opening the camera again.",
                    );
                  }}
                />
              )}
              <View pointerEvents="none" style={flow.overlay}>
                <StandingBackGuide />
              </View>
            </View>
          ) : (
            <View style={[styles.card, { margin: 22 }]}>
              <Text style={styles.h2}>{t("Camera access needed")}</Text>
              <Text style={styles.body}>
                {t("Allow the rear camera to take a standing photo. Photos are saved in the app.")}
              </Text>
              <Button
                label={
                  t(permission.canAskAgain ? "Allow camera" : "Open Settings")
                }
                onPress={() =>
                  permission.canAskAgain
                    ? void requestPermission()
                    : void Linking.openSettings()
                }
              />
            </View>
          )}
          {!!error && (
            <View style={{ marginHorizontal: 22, marginTop: 12, gap: 10 }}>
              <Text accessibilityRole="alert" style={styles.error}>{t(error)}</Text>
              {permission?.granted && !ready && (
                <Button
                  secondary
                  label={t("Retry camera")}
                  onPress={() => {
                    setError("");
                    setReady(false);
                    setCameraAttempt((attempt) => attempt + 1);
                  }}
                />
              )}
            </View>
          )}
          <BottomAction
            label={t("Take photo for review")}
            onPress={() => void capture()}
            disabled={!permission?.granted || !ready}
            busy={busy}
          />
        </>
      )}
      {step === "capture" && photo && (
        <>
          <View style={flow.reviewHeader}>
            <Text style={styles.h2}>{t("Check the photo")}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showPhotoExample }}
              onPress={() => setShowPhotoExample((visible) => !visible)}
              style={flow.exampleButton}
            >
              <Text style={flow.exampleButtonText}>{t("Framing example")}</Text>
            </Pressable>
          </View>
          {showPhotoExample && (
            <View style={flow.exampleCard}>
              <StandingBackGuide compact />
              <Text style={[styles.small, { flex: 1 }]}>{t("Include the full back from the base of the neck to the pelvis, with the person centered and standing naturally.")}</Text>
            </View>
          )}
          <Image
            source={{ uri: photo.uri }}
            style={[
              flow.photo,
              {
                  width: Math.min(
                    width - 24,
                    reviewImageMaxHeight * (photo.width / photo.height),
                  ),
                  height: Math.min(
                    reviewImageMaxHeight,
                    (width - 24) * (photo.height / photo.width),
                  ),
              },
            ]}
            resizeMode="contain"
          />
          <View style={{ padding: 16, gap: 10 }}>
            <Button
              secondary
              label={t("Retake")}
              onPress={() => {
                setPhoto(null);
                setError("");
                setStep("camera");
              }}
            />
            <Button label={t("Use photo")} onPress={() => setStep("mark")} />
          </View>
        </>
      )}
      {(step === "mark" || step === "review") && photo && (
        <>
          <View style={{ paddingHorizontal: 22, paddingVertical: 12, gap: 5 }}>
            <Text style={styles.eyebrow}>
              {step === "review"
                ? t("REVIEW ALL FIVE MARKS")
                : t(`${selected === null ? "PLACE" : "CORRECT"} LANDMARK {{current}} OF 5`, { current: current + 1 })}
            </Text>
            <Text style={styles.h2}>
              {step === "review"
                ? t("Confirm the landmarks")
                : points.length === 5 && selected === null
                  ? t("All five marks placed")
                  : t(landmarks[current]!.title)}
            </Text>
            <Text style={styles.small}>
              {step === "review" || (points.length === 5 && selected === null)
                ? t("Tap any dot, then tap its corrected position. Pinch to inspect.")
                : t(landmarks[current]!.detail)}
            </Text>
          </View>
          <PhotoMarker
            photo={photo}
            points={points}
            selected={selected}
            onSelect={(index) =>
              setSelected((old) => (old === index ? null : index))
            }
            onPlace={place}
          />
          <Text style={[styles.small, { textAlign: "center", paddingTop: 9 }]}>
            {t("Pinch to zoom · drag to pan · tap to mark")}
          </Text>
          {error && (
            <Text
              accessibilityRole="alert"
              style={[styles.error, { paddingHorizontal: 22, paddingTop: 8 }]}
            >{t(error)}</Text>
          )}
          <Pressable
            accessibilityRole="button"
            disabled={!undo.current.length || busy}
            onPress={() => {
              const previous = undo.current.pop();
              if (previous) setPoints(previous);
              setSelected(null);
              setStep("mark");
              setError("");
            }}
            style={{
              padding: 14,
              alignItems: "center",
              opacity: undo.current.length ? 1 : 0.35,
            }}
          >
            <Text style={{ color: colors.blue, fontSize: 15 }}>
              {t("Undo last placement")}
            </Text>
          </Pressable>
          <BottomAction
            label={
              t(step === "review" ? "Confirm five landmarks" : "Review landmarks")
            }
            disabled={points.length !== 5 || selected !== null}
            busy={busy}
            onPress={() => (step === "review" ? void confirm() : review())}
          />
        </>
      )}
    </View>
  );
}
const flow = StyleSheet.create({
  cameraToolbar: {
    paddingHorizontal: 22,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  infoButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: "center",
    justifyContent: "center",
  },
  infoText: { color: colors.blue, fontSize: 18, fontWeight: "800" },
  reviewHeader: {
    paddingHorizontal: 22,
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  exampleButton: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, backgroundColor: colors.pale },
  exampleButtonText: { color: colors.blue, fontSize: 13, fontWeight: "700" },
  exampleCard: {
    marginHorizontal: 22,
    marginBottom: 8,
    padding: 8,
    minHeight: 84,
    borderRadius: 16,
    backgroundColor: colors.pale,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  camera: {
    flex: 1,
    marginHorizontal: 12,
    borderRadius: 26,
    overflow: "hidden",
    backgroundColor: colors.navy,
    minHeight: 250,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "center",
    alignItems: "center",
    opacity: 0.7,
  },
  photo: {
    alignSelf: "center",
    marginVertical: 4,
    borderRadius: 12,
  },
});

function StandingBackGuide({ compact = false }: { compact?: boolean }) {
  return (
    <Svg
      width={compact ? 76 : "76%"}
      height={compact ? 72 : "100%"}
      viewBox="0 0 220 360"
    >
      <Rect x="34" y="20" width="152" height="320" rx="68" fill="rgba(255,255,255,0.05)" stroke="white" strokeWidth="2" strokeDasharray="7 7" />
      <Path d="M82 57 Q110 43 138 57 L162 83 L151 120 L145 184 Q110 198 75 184 L69 120 L58 83 Z" fill="rgba(255,255,255,0.13)" stroke="white" strokeWidth="3" strokeLinejoin="round" />
      <Path d="M110 61 L110 183 M79 96 Q93 108 101 127 M141 96 Q127 108 119 127" fill="none" stroke="white" strokeWidth="2" strokeDasharray="5 6" opacity="0.8" />
      <Line x1="58" y1="64" x2="162" y2="64" stroke="white" strokeWidth="2" />
      <Line x1="58" y1="191" x2="162" y2="191" stroke="white" strokeWidth="2" />
      {!compact && <Path d="M48 55 L48 200 M42 62 L48 54 L54 62 M42 193 L48 201 L54 193" fill="none" stroke="white" strokeWidth="2" />}
    </Svg>
  );
}
