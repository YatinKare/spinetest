import React, { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, AppState, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import {
  Camera,
  EnvironmentalLight,
  FilamentScene,
  FilamentView,
  Light,
  useAnimator,
  useModel,
  type RenderCallback,
  useFilamentContext,
  useWorkletEffect,
} from "react-native-filament";
import { useSharedValue, Worklets } from "react-native-worklets-core";
import generatedPlacements from "../../assets/models/forward-bend-placements.json";
import { type Region } from "../domain/assessment";

const standingModel = require("../../assets/models/standing-instruction.glb");
const forwardBendModel = require("../../assets/models/forward-bend-instruction.glb");
const phoneModel = require("../../assets/models/phone-instruction.glb");
const overviewPairModel = require("../../assets/models/overview-pair-instruction.glb");

export const phoneSideColors = { charger: "#EB7A24", opposite: "#1AA3B0" };

const THORACIC_CREST_LINEAR: [number, number, number, number] = [0.0307, 0.1119, 0.9647, 1.0];
const LUMBAR_CREST_LINEAR: [number, number, number, number] = [0.0086, 0.3050, 0.3712, 1.0];

const phonePlacement = {
  thoracic: {
    position: generatedPlacements.thoracic.position as [number, number, number],
    rotation: generatedPlacements.thoracic.rotation as [number, number, number, number],
  },
  lumbar: {
    position: generatedPlacements.lumbar.position as [number, number, number],
    rotation: generatedPlacements.lumbar.rotation as [number, number, number, number],
  },
};

function StudioLights() {
  return (
    <>
      <EnvironmentalLight source={{ uri: "RNF_default_env_ibl.ktx" }} intensity={10_000} />
      <Light
        type="directional"
        intensity={8_500}
        colorKelvin={5_200}
        direction={[-0.38, -0.72, -0.58]}
        castShadows={false}
      />
      <Light
        type="point"
        intensity={520}
        position={[1.2, 1.5, 1.25]}
        falloffRadius={3}
      />
      <Light
        type="point"
        intensity={680}
        colorKelvin={7_200}
        position={[-1.1, 1.65, -0.7]}
        falloffRadius={2.6}
      />
    </>
  );
}

/** A fixed studio view used for standing posture instructions and upright region previews. */
export function InstructionScene({
  pose,
  play = true,
  height = 270,
  accessibilityLabel,
  region,
  highlightRegion,
  style,
}: {
  pose: "standing" | "forwardBend";
  play?: boolean;
  height?: number;
  accessibilityLabel?: string;
  region?: Region;
  highlightRegion?: Region;
  style?: StyleProp<ViewStyle>;
}) {
  const modelSource = pose === "standing" ? standingModel : forwardBendModel;
  return (
    <View
      testID={`instruction-scene-${pose}`}
      pointerEvents="none"
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
      accessibilityLabel={accessibilityLabel}
      style={[sceneStyles.frame, { height }, style]}
    >
      <FilamentScene
        antiAliasing="FXAA"
        ambientOcclusionOptions={{
          enabled: true,
          radius: 0.14,
          intensity: 0.72,
          power: 1.1,
          quality: "MEDIUM",
        }}
      >
        <StaticSceneModel
          source={modelSource}
          pose={pose}
          play={play}
          region={region}
          highlightRegion={highlightRegion}
        />
      </FilamentScene>
    </View>
  );
}

function StaticSceneModel({
  source,
  pose,
  play,
  region,
  highlightRegion,
}: {
  source: number;
  pose: "standing" | "forwardBend";
  play: boolean;
  region?: Region;
  highlightRegion?: Region;
}) {
  const model = useModel(source);
  const animator = useAnimator(model);
  const { renderableManager, transformManager, camera, view } = useFilamentContext();
  const elapsed = useSharedValue(0);
  const completed = useSharedValue(false);
  const initialPoseApplied = useSharedValue(false);
  const appIsActive = useSharedValue(AppState.currentState === "active");
  const reduceMotion = useSharedValue(true);
  const motionPreferenceReady = useSharedValue(false);
  const activeRegionCode = useSharedValue(
    (highlightRegion ?? region) === "thoracic" ? 1 : (highlightRegion ?? region) === "lumbar" ? 2 : 0,
  );
  const isBackHighlightMode = useSharedValue(pose === "standing" && highlightRegion != null ? 1 : 0);

  useEffect(() => {
    const r = highlightRegion ?? region;
    activeRegionCode.value = r === "thoracic" ? 1 : r === "lumbar" ? 2 : 0;
    isBackHighlightMode.value = pose === "standing" && highlightRegion != null ? 1 : 0;
  }, [activeRegionCode, highlightRegion, isBackHighlightMode, pose, region]);

  useWorkletEffect(() => {
    "worklet";
    if (model.state !== "loaded") return;
    const thor = model.asset.getFirstEntityByName("thoracic");
    const lumb = model.asset.getFirstEntityByName("lumbar");
    const rCode = activeRegionCode.value;
    if (thor != null) {
      const mat = renderableManager.getMaterialInstanceAt(thor, 0);
      mat.setFloat4Parameter("baseColorFactor", [1, 1, 1, rCode === 1 ? 1.0 : 0.0]);
    }
    if (lumb != null) {
      const mat = renderableManager.getMaterialInstanceAt(lumb, 0);
      mat.setFloat4Parameter("baseColorFactor", [1, 1, 1, rCode === 2 ? 1.0 : 0.0]);
    }

    if (pose === "forwardBend") {
      const phone = model.asset.getFirstEntityByName("operator-phone");
      const placement = rCode === 2 ? phonePlacement.lumbar : phonePlacement.thoracic;
      if (phone != null) {
        const [qx, qy, qz, qw] = placement.rotation;
        const angle = 2 * Math.acos(Math.max(-1, Math.min(1, qw)));
        const sinHalf = Math.sqrt(Math.max(0, 1 - qw * qw));
        const axis: [number, number, number] = sinHalf < 1e-6 ? [0, 1, 0] : [qx / sinHalf, qy / sinHalf, qz / sinHalf];
        transformManager.setEntityRotation(phone, angle, axis, false);
        transformManager.setEntityPosition(phone, placement.position, true);
      }
      const hands = model.asset.getFirstEntityByName("operator-hands");
      if (hands != null) transformManager.setEntityScale(hands, [0, 0, 0], false);
      const crest = model.asset.getFirstEntityByName("crest-guide");
      if (crest != null) transformManager.setEntityScale(crest, [0, 0, 0], false);
    }
  });

  useEffect(() => {
    const appListener = AppState.addEventListener("change", (state) => {
      appIsActive.value = state === "active";
    });
    return () => appListener.remove();
  }, [appIsActive]);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) {
        reduceMotion.value = enabled;
        motionPreferenceReady.value = true;
      }
    });
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      reduceMotion.value = enabled;
    });
    return () => {
      mounted = false;
      listener.remove();
    };
  }, [motionPreferenceReady, reduceMotion]);

  const renderCallback = useCallback<RenderCallback>(
    ({ timeSinceLastFrame }) => {
      "worklet";
      if (model.state === "loaded") {
        const thor = model.asset.getFirstEntityByName("thoracic");
        const lumb = model.asset.getFirstEntityByName("lumbar");
        const rCode = activeRegionCode.value;
        if (thor != null) {
          renderableManager.getMaterialInstanceAt(thor, 0).setFloat4Parameter("baseColorFactor", [1, 1, 1, rCode === 1 ? 1.0 : 0.0]);
        }
        if (lumb != null) {
          renderableManager.getMaterialInstanceAt(lumb, 0).setFloat4Parameter("baseColorFactor", [1, 1, 1, rCode === 2 ? 1.0 : 0.0]);
        }
      }

      if (isBackHighlightMode.value === 1) {
        const aspect = Math.max(0.2, view.getAspectRatio());
        const focal = 12 / Math.tan((28 * Math.PI) / 360);
        camera.setLensProjection(focal, aspect, 0.04, 30);
        camera.lookAt([0, 1.34, 2.95], [0, 1.30, 0], [0, 1, 0]);
      } else if (pose === "forwardBend" && model.state === "loaded") {
        if (animator != null && animator.getAnimationCount() > 0) {
          const duration = Math.max(0, animator.getAnimationDuration(0) - 0.002);
          animator.applyAnimation(0, duration);
          animator.updateBoneMatrices();
        }
        const phone = model.asset.getFirstEntityByName("operator-phone");
        let px = 0, py = 1.22, pz = -0.35;
        if (phone != null) {
          const placement = activeRegionCode.value === 2 ? phonePlacement.lumbar : phonePlacement.thoracic;
          const [qx, qy, qz, qw] = placement.rotation;
          const angle = 2 * Math.acos(Math.max(-1, Math.min(1, qw)));
          const sinHalf = Math.sqrt(Math.max(0, 1 - qw * qw));
          const axis: [number, number, number] = sinHalf < 1e-6 ? [0, 1, 0] : [qx / sinHalf, qy / sinHalf, qz / sinHalf];
          transformManager.setEntityRotation(phone, angle, axis, false);
          transformManager.setEntityPosition(phone, placement.position, true);
          const wt = transformManager.getWorldTransform(phone).translation;
          if (Number.isFinite(wt[0]) && Number.isFinite(wt[1]) && Number.isFinite(wt[2])) {
            px = wt[0];
            py = wt[1];
            pz = wt[2];
          }
        }
        const aspect = Math.max(0.2, view.getAspectRatio());
        const focal = 12 / Math.tan((32 * Math.PI) / 360);
        camera.setLensProjection(focal, aspect, 0.04, 30);
        camera.lookAt([px - 0.32, py + 0.44, pz + 0.78], [px, py - 0.05, pz], [0, 1, 0]);
        return;
      }

      if (!motionPreferenceReady.value || animator == null || animator.getAnimationCount() === 0) {
        return;
      }

      const duration = Math.max(0, animator.getAnimationDuration(0) - 0.002);
      if (!play || reduceMotion.value) {
        animator.applyAnimation(0, duration);
        animator.updateBoneMatrices();
        completed.value = true;
        return;
      }
      if (!appIsActive.value || completed.value) return;
      if (!initialPoseApplied.value) {
        animator.applyAnimation(0, 0);
        animator.updateBoneMatrices();
        initialPoseApplied.value = true;
        return;
      }
      const frameDelta = Math.max(0, Math.min(timeSinceLastFrame, 0.05));
      elapsed.value = Math.min(duration, elapsed.value + frameDelta);
      animator.applyAnimation(0, elapsed.value);
      animator.updateBoneMatrices();
      if (elapsed.value >= duration) completed.value = true;
    },
    [
      activeRegionCode,
      animator,
      appIsActive,
      camera,
      completed,
      elapsed,
      initialPoseApplied,
      isBackHighlightMode,
      model,
      motionPreferenceReady,
      play,
      pose,
      reduceMotion,
      renderableManager,
      transformManager,
      view,
    ],
  );

  return (
    <FilamentView style={sceneStyles.canvas} renderCallback={renderCallback}>
      <StudioLights />
      {pose === "standing" && highlightRegion == null && (
        <Camera
          cameraPosition={[0, 1.03, 2.75]}
          cameraTarget={[0, 1.03, 0]}
          cameraUp={[0, 1, 0]}
        />
      )}
    </FilamentView>
  );
}

/** Slide 1: Dual upright 3D back views (Middle Back Thoracic T1-T12 | Lower Back Lumbar L1-L5) inside ONE FilamentScene. */
export function OverviewBackPairScene({
  height = 215,
  accessibilityLabel,
}: {
  height?: number;
  accessibilityLabel?: string;
}) {
  return (
    <View
      testID="overview-dual-3d"
      pointerEvents="none"
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
      accessibilityLabel={accessibilityLabel}
      style={[sceneStyles.frame, sceneStyles.studioBorder, { height }]}
    >
      <FilamentScene
        antiAliasing="FXAA"
        ambientOcclusionOptions={{ enabled: true, radius: 0.14, intensity: 0.65, power: 1.1, quality: "MEDIUM" }}
      >
        <OverviewPairEngine />
      </FilamentScene>
      <View pointerEvents="none" style={sceneStyles.dualDividerOverlay} />
    </View>
  );
}

function OverviewPairEngine() {
  const model = useModel(overviewPairModel);
  const { camera, view } = useFilamentContext();

  const renderCallback = useCallback<RenderCallback>(() => {
    "worklet";
    if (model.state !== "loaded") return;
    const aspect = Math.max(0.2, view.getAspectRatio());
    const focal = 12 / Math.tan((30 * Math.PI) / 360);
    camera.setLensProjection(focal, aspect, 0.04, 30);
    camera.lookAt([0, 1.34, 2.75], [0, 1.30, 0], [0, 1, 0]);
  }, [camera, model, view]);

  return (
    <FilamentView style={sceneStyles.canvas} renderCallback={renderCallback}>
      <StudioLights />
    </FilamentView>
  );
}

type CalloutPositions = {
  portX: number;
  portY: number;
  camX: number;
  camY: number;
  visible: boolean;
};

/**
 * Slide 3: Continuous 4-beat zero-cut game-camera 3D preview inside ONE Filament scene.
 *   step 0 (3a): Full-body 0°→75° bend + smooth orbit
 *   step 1 (3b): Eye-level sighting behind bent back + 3D crest indicator
 *   step 2 (3c): Phone placement (white screen, Dynamic Island, orange port; hands hidden) + callouts
 *   step 3 (3d): Direct-rear close-up on claw-grip Quaternius 3D hands + spine gap (zero pills over 3D)
 */
export function ForwardBendPreviewScene({
  step,
  region,
  replayToken,
  height = 256,
  chargingPortLabel,
  frontCameraLabel,
  accessibilityLabel,
  children,
}: {
  step: 0 | 1 | 2 | 3;
  region: Region;
  replayToken: number;
  height?: number;
  chargingPortLabel: string;
  frontCameraLabel: string;
  accessibilityLabel?: string;
  children?: React.ReactNode;
}) {
  const [layout, setLayout] = useState({ width: 320, height });
  const [callouts, setCallouts] = useState<CalloutPositions>({
    portX: 90,
    portY: 70,
    camX: 230,
    camY: 60,
    visible: false,
  });

  const userYaw = useSharedValue(0);
  const userPitch = useSharedValue(0);
  const dragStartYaw = useRef(0);
  const dragStartPitch = useRef(0);

  const pan = Gesture.Pan()
    .minDistance(4)
    .maxPointers(1)
    .runOnJS(true)
    .onStart(() => {
      dragStartYaw.current = userYaw.value;
      dragStartPitch.current = userPitch.value;
    })
    .onUpdate((e) => {
      userYaw.value = Math.max(-0.9, Math.min(0.9, dragStartYaw.current - e.translationX * 0.008));
      userPitch.value = Math.max(-0.32, Math.min(0.32, dragStartPitch.current + e.translationY * 0.006));
    });

  return (
    <View
      testID={`preview-3d-step-${step}`}
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
      accessibilityLabel={accessibilityLabel}
      onLayout={(e) => {
        const { width: w, height: h } = e.nativeEvent.layout;
        if (w > 20 && h > 20) setLayout({ width: w, height: h });
      }}
      style={[sceneStyles.frame, sceneStyles.studioBorder, { height }]}
    >
      <GestureDetector gesture={pan}>
        <View style={{ flex: 1 }}>
          <FilamentScene
            antiAliasing="FXAA"
            ambientOcclusionOptions={{ enabled: true, radius: 0.14, intensity: 0.72, power: 1.1, quality: "MEDIUM" }}
          >
            <PreviewSceneEngine
              step={step}
              region={region}
              replayToken={replayToken}
              userYaw={userYaw}
              userPitch={userPitch}
              viewportWidth={layout.width}
              viewportHeight={layout.height}
              onCallouts={setCallouts}
            />
          </FilamentScene>
        </View>
      </GestureDetector>

      {/* Clean projected callouts ONLY on 3c (Phone Position) — zero floating pills on 3d! */}
      {step === 2 && callouts.visible && (
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View
            style={[
              sceneStyles.calloutTag,
              sceneStyles.calloutOrange,
              {
                left: Math.max(8, Math.min(layout.width - 148, callouts.portX - 68)),
                top: Math.max(40, Math.min(layout.height - 32, callouts.portY - 40)),
              },
            ]}
          >
            <Text style={sceneStyles.calloutOrangeText} numberOfLines={1}>
              {chargingPortLabel}
            </Text>
          </View>
          <View
            style={[
              sceneStyles.calloutTag,
              sceneStyles.calloutNavy,
              {
                left: Math.max(8, Math.min(layout.width - 116, callouts.camX - 48)),
                top: Math.max(40, Math.min(layout.height - 32, callouts.camY - 40)),
              },
            ]}
          >
            <Text style={sceneStyles.calloutNavyText} numberOfLines={1}>
              {frontCameraLabel}
            </Text>
          </View>
        </View>
      )}

      {children}
    </View>
  );
}

function PreviewSceneEngine({
  step,
  region,
  replayToken,
  userYaw,
  userPitch,
  viewportWidth,
  viewportHeight,
  onCallouts,
}: {
  step: 0 | 1 | 2 | 3;
  region: Region;
  replayToken: number;
  userYaw: ReturnType<typeof useSharedValue<number>>;
  userPitch: ReturnType<typeof useSharedValue<number>>;
  viewportWidth: number;
  viewportHeight: number;
  onCallouts: (c: CalloutPositions) => void;
}) {
  const model = useModel(forwardBendModel);
  const animator = useAnimator(model);
  const { renderableManager, transformManager, camera, view } = useFilamentContext();

  const stepSV = useSharedValue<number>(step);
  const regionSV = useSharedValue<number>(region === "lumbar" ? 1 : 0);
  const bendClock = useSharedValue(0);
  const pulseClock = useSharedValue(0);
  const vpW = useSharedValue(viewportWidth);
  const vpH = useSharedValue(viewportHeight);
  const appIsActive = useSharedValue(AppState.currentState === "active");
  const reduceMotion = useSharedValue(false);

  // Smooth camera & prop animation state (in worklet memory)
  const camPosX = useSharedValue(2.45);
  const camPosY = useSharedValue(1.24);
  const camPosZ = useSharedValue(0.85);
  const camTgtX = useSharedValue(0.0);
  const camTgtY = useSharedValue(1.02);
  const camTgtZ = useSharedValue(-0.02);
  const camFov = useSharedValue(38.0);
  const phoneScale = useSharedValue(0.0);
  const phoneDrop = useSharedValue(0.12);
  const handsScale = useSharedValue(0.0);
  const handsSpread = useSharedValue(0.08);
  const thorAlpha = useSharedValue(0.0);
  const lumbAlpha = useSharedValue(0.0);
  const crestAlpha = useSharedValue(0.0);
  const initialized = useSharedValue(false);

  const lastPortX = useSharedValue(-999);
  const lastPortY = useSharedValue(-999);
  const lastCamX = useSharedValue(-999);
  const lastCamY = useSharedValue(-999);
  const lastVis = useSharedValue(false);

  const pushCalloutsJS = Worklets.createRunOnJS(onCallouts);

  useEffect(() => {
    stepSV.value = step;
    userYaw.value = userYaw.value * 0.25;
    userPitch.value = userPitch.value * 0.25;
  }, [step, stepSV, userPitch, userYaw]);

  useEffect(() => {
    regionSV.value = region === "lumbar" ? 1 : 0;
  }, [region, regionSV]);

  useEffect(() => {
    bendClock.value = 0;
  }, [replayToken, bendClock]);

  useEffect(() => {
    vpW.value = viewportWidth;
    vpH.value = viewportHeight;
  }, [viewportHeight, viewportWidth, vpH, vpW]);

  useEffect(() => {
    const appListener = AppState.addEventListener("change", (state) => {
      appIsActive.value = state === "active";
    });
    return () => appListener.remove();
  }, [appIsActive]);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) reduceMotion.value = enabled;
    });
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      reduceMotion.value = enabled;
    });
    return () => {
      mounted = false;
      listener.remove();
    };
  }, [reduceMotion]);

  const renderCallback = useCallback<RenderCallback>(
    ({ timeSinceLastFrame }) => {
      "worklet";
      if (model.state !== "loaded" || animator == null || animator.getAnimationCount() === 0) return;

      const dt = appIsActive.value ? Math.max(0.001, Math.min(timeSinceLastFrame, 0.05)) : 0;
      const pstep = stepSV.value;
      const isLumbar = regionSV.value === 1;
      const duration = Math.max(0.1, animator.getAnimationDuration(0) - 0.002);

      const smoothstep = (t: number) => {
        const c = Math.max(0, Math.min(1, t));
        return c * c * (3 - 2 * c);
      };

      pulseClock.value += dt;

      // 1. Update skeletal bend progress
      if (pstep === 0) {
        if (reduceMotion.value) {
          bendClock.value = 4.5;
        } else {
          bendClock.value = Math.min(6.0, bendClock.value + dt);
        }
        const bendFrac = smoothstep((bendClock.value - 0.25) / 2.0);
        animator.applyAnimation(0, bendFrac * duration);
      } else {
        animator.applyAnimation(0, duration);
      }
      animator.updateBoneMatrices();

      // 2. Position operator-phone anchor on thoracic or lumbar
      const activePlacement = pstep === 3 ? phonePlacement.thoracic : isLumbar ? phonePlacement.lumbar : phonePlacement.thoracic;
      const phoneNode = model.asset.getFirstEntityByName("operator-phone");
      let pWorldX = 0, pWorldY = 1.22, pWorldZ = -0.35;
      if (phoneNode != null) {
        const [qx, qy, qz, qw] = activePlacement.rotation;
        const ang = 2 * Math.acos(Math.max(-1, Math.min(1, qw)));
        const sinH = Math.sqrt(Math.max(0, 1 - qw * qw));
        const ax: [number, number, number] = sinH < 1e-6 ? [0, 1, 0] : [qx / sinH, qy / sinH, qz / sinH];
        transformManager.setEntityRotation(phoneNode, ang, ax, false);
        transformManager.setEntityPosition(phoneNode, activePlacement.position, true);
        const wt = transformManager.getWorldTransform(phoneNode).translation;
        if (Number.isFinite(wt[0]) && Number.isFinite(wt[1]) && Number.isFinite(wt[2])) {
          pWorldX = wt[0];
          pWorldY = wt[1];
          pWorldZ = wt[2];
        }
      }

      // 3. Determine camera & prop goals for current beat (1:1 with app.js!)
      let goalPosX = 1.25, goalPosY = 1.52, goalPosZ = 2.25;
      let goalTgtX = 0, goalTgtY = 0.88, goalTgtZ = -0.16;
      let goalFov = 38;
      let goalPhoneScale = 0, goalPhoneDrop = 0.12;
      let goalHandsScale = 0, goalHandsSpread = 0.08;
      let goalThor = 0, goalLumb = 0, goalCrest = 0;

      if (pstep === 0) {
        const bendFrac = smoothstep((bendClock.value - 0.25) / 2.0);
        const orbitFrac = smoothstep((bendClock.value - 1.9) / 2.1);
        goalPosX = 2.45 + (1.25 - 2.45) * orbitFrac;
        goalPosY = 1.24 + (1.52 - 1.24) * orbitFrac;
        goalPosZ = 0.85 + (2.25 - 0.85) * orbitFrac;
        goalTgtX = 0;
        goalTgtY = 1.02 + (0.88 - 1.02) * bendFrac;
        goalTgtZ = -0.02 + (-0.16 - -0.02) * bendFrac;
        goalFov = 38;
      } else if (pstep === 1) {
        goalTgtX = pWorldX;
        goalTgtY = pWorldY - 0.06;
        goalTgtZ = pWorldZ;
        goalPosX = pWorldX;
        goalPosY = pWorldY + 0.16;
        goalPosZ = pWorldZ + 0.96;
        goalFov = 33;
        goalThor = isLumbar ? 0 : 1;
        goalLumb = isLumbar ? 1 : 0;
        goalCrest = 1;
      } else if (pstep === 2) {
        goalTgtX = pWorldX;
        goalTgtY = pWorldY - 0.02;
        goalTgtZ = pWorldZ;
        goalPosX = pWorldX - 0.34;
        goalPosY = pWorldY + 0.36;
        goalPosZ = pWorldZ + 0.72;
        goalFov = 32;
        goalPhoneScale = 1;
        goalPhoneDrop = 0;
        goalThor = isLumbar ? 0 : 1;
        goalLumb = isLumbar ? 1 : 0;
      } else {
        goalTgtX = pWorldX;
        goalTgtY = pWorldY - 0.01;
        goalTgtZ = pWorldZ;
        goalPosX = pWorldX;
        goalPosY = pWorldY + 0.07;
        goalPosZ = pWorldZ + 0.84;
        goalFov = 31;
        goalPhoneScale = 1;
        goalPhoneDrop = 0.018;
        goalHandsScale = 1;
        goalHandsSpread = 0;
        goalThor = 0.55;
        goalLumb = 0;
      }

      // 4. Exponentially damp toward goals (instant snap on first frame or reduceMotion)
      const damp = !initialized.value || reduceMotion.value ? 1.0 : 1 - Math.exp(-5.8 * dt);
      initialized.value = true;

      camPosX.value += (goalPosX - camPosX.value) * damp;
      camPosY.value += (goalPosY - camPosY.value) * damp;
      camPosZ.value += (goalPosZ - camPosZ.value) * damp;
      camTgtX.value += (goalTgtX - camTgtX.value) * damp;
      camTgtY.value += (goalTgtY - camTgtY.value) * damp;
      camTgtZ.value += (goalTgtZ - camTgtZ.value) * damp;
      camFov.value += (goalFov - camFov.value) * damp;
      phoneScale.value += (goalPhoneScale - phoneScale.value) * damp;
      phoneDrop.value += (goalPhoneDrop - phoneDrop.value) * damp;
      handsScale.value += (goalHandsScale - handsScale.value) * damp;
      handsSpread.value += (goalHandsSpread - handsSpread.value) * damp;
      thorAlpha.value += (goalThor - thorAlpha.value) * damp;
      lumbAlpha.value += (goalLumb - lumbAlpha.value) * damp;
      crestAlpha.value += (goalCrest - crestAlpha.value) * damp;

      // 5. Apply dorsal highlight alphas
      const thorEntity = model.asset.getFirstEntityByName("thoracic");
      if (thorEntity != null) {
        renderableManager.getMaterialInstanceAt(thorEntity, 0).setFloat4Parameter("baseColorFactor", [1, 1, 1, thorAlpha.value]);
      }
      const lumbEntity = model.asset.getFirstEntityByName("lumbar");
      if (lumbEntity != null) {
        renderableManager.getMaterialInstanceAt(lumbEntity, 0).setFloat4Parameter("baseColorFactor", [1, 1, 1, lumbAlpha.value]);
      }

      // 6. Apply phone-visuals scale + vertical drop, and operator-hands visibility + spread
      const visuals = model.asset.getFirstEntityByName("phone-visuals");
      if (visuals != null) {
        const ps = phoneScale.value > 0.03 ? phoneScale.value : 0.0;
        transformManager.setEntityScale(visuals, [ps, ps, ps], false);
        transformManager.setEntityPosition(visuals, [0, phoneDrop.value, 0], true);
      }

      const hands = model.asset.getFirstEntityByName("operator-hands");
      if (hands != null) {
        const hs = handsScale.value > 0.03 ? handsScale.value : 0.0;
        transformManager.setEntityScale(hands, [hs, hs, hs], false);
      }
      const leftH = model.asset.getFirstEntityByName("operator-hand-left");
      if (leftH != null) {
        transformManager.setEntityPosition(leftH, [-handsSpread.value, 0, 0], false);
      }
      const rightH = model.asset.getFirstEntityByName("operator-hand-right");
      if (rightH != null) {
        transformManager.setEntityPosition(rightH, [handsSpread.value, 0, 0], false);
      }

      // 7. Apply 3D crest-guide indicator (Slide 3b)
      const crest = model.asset.getFirstEntityByName("crest-guide");
      if (crest != null) {
        const cs = crestAlpha.value > 0.04 ? crestAlpha.value : 0.0;
        const pulse = reduceMotion.value ? 0 : 0.005 * Math.sin(pulseClock.value * 4.0);
        transformManager.setEntityScale(crest, [cs, cs, cs], false);
        transformManager.setEntityPosition(crest, [0, -0.056 + pulse, 0], true);
        if (cs > 0.04) {
          const tint = isLumbar ? LUMBAR_CREST_LINEAR : THORACIC_CREST_LINEAR;
          const arcE = model.asset.getFirstEntityByName("crest-arc");
          const peakE = model.asset.getFirstEntityByName("crest-peak");
          if (arcE != null) renderableManager.getMaterialInstanceAt(arcE, 0).setFloat4Parameter("baseColorFactor", tint);
          if (peakE != null) renderableManager.getMaterialInstanceAt(peakE, 0).setFloat4Parameter("baseColorFactor", tint);
        }
      }

      // 8. Apply user drag orbit offset & update camera
      const rx = camPosX.value - camTgtX.value;
      const ry = camPosY.value - camTgtY.value;
      const rz = camPosZ.value - camTgtZ.value;
      const cosY = Math.cos(userYaw.value);
      const sinY = Math.sin(userYaw.value);
      const rotX = rx * cosY + rz * sinY;
      const rotZ = -rx * sinY + rz * cosY;
      const rotY = Math.max(0.06, ry + userPitch.value * 0.55);

      const eyeX = camTgtX.value + rotX;
      const eyeY = camTgtY.value + rotY;
      const eyeZ = camTgtZ.value + rotZ;

      const aspect = Math.max(0.2, view.getAspectRatio());
      const focal = 12 / Math.tan((camFov.value * Math.PI) / 360);
      camera.setLensProjection(focal, aspect, 0.04, 30);
      camera.lookAt([eyeX, eyeY, eyeZ], [camTgtX.value, camTgtY.value, camTgtZ.value], [0, 1, 0]);

      // 9. Project 3c port & front-camera anchors into screen space
      const shouldShow = pstep === 2 && phoneScale.value >= 0.5;
      if (shouldShow) {
        // Compute camera basis vectors (right-handed, camera looks along -Z)
        let fx = camTgtX.value - eyeX;
        let fy = camTgtY.value - eyeY;
        let fz = camTgtZ.value - eyeZ;
        const flen = Math.max(1e-6, Math.hypot(fx, fy, fz));
        fx /= flen; fy /= flen; fz /= flen;

        // right = normalize(cross(fwd, [0,1,0])) = [-fz, 0, fx]
        let rvx = -fz, rvy = 0, rvz = fx;
        const rlen = Math.max(1e-6, Math.hypot(rvx, rvy, rvz));
        rvx /= rlen; rvz /= rlen;

        // up = cross(right, fwd)
        const ux = rvy * fz - rvz * fy;
        const uy = rvz * fx - rvx * fz;
        const uz = rvx * fy - rvy * fx;

        const tanHalf = Math.tan((camFov.value * Math.PI) / 360);
        const w = vpW.value;
        const h = vpH.value;

        // operator-phone is upright in world space (identity world rotation), scaled by normalized-character-root (1.1266)
        const worldScale = 1.1266 * phoneScale.value;
        const portWX = pWorldX - 0.146 * worldScale;
        const portWY = pWorldY + phoneDrop.value * 1.1266;
        const portWZ = pWorldZ + 0.004 * worldScale;

        const camWX = pWorldX + 0.122 * worldScale;
        const camWY = pWorldY + (phoneDrop.value + 0.012) * 1.1266;
        const camWZ = pWorldZ + 0.012 * worldScale;

        const proj = (wx: number, wy: number, wz: number): [number, number] => {
          const dx = wx - eyeX;
          const dy = wy - eyeY;
          const dz = wz - eyeZ;
          const depth = Math.max(0.05, dx * fx + dy * fy + dz * fz);
          const cx = dx * rvx + dy * rvy + dz * rvz;
          const cy = dx * ux + dy * uy + dz * uz;
          const ndcX = cx / (depth * tanHalf * aspect);
          const ndcY = cy / (depth * tanHalf);
          return [(ndcX * 0.5 + 0.5) * w, (-ndcY * 0.5 + 0.5) * h];
        };

        const [ppx, ppy] = proj(portWX, portWY, portWZ);
        const [cpx, cpy] = proj(camWX, camWY, camWZ);

        if (
          !lastVis.value ||
          Math.abs(ppx - lastPortX.value) > 1.5 ||
          Math.abs(ppy - lastPortY.value) > 1.5 ||
          Math.abs(cpx - lastCamX.value) > 1.5 ||
          Math.abs(cpy - lastCamY.value) > 1.5
        ) {
          lastVis.value = true;
          lastPortX.value = ppx;
          lastPortY.value = ppy;
          lastCamX.value = cpx;
          lastCamY.value = cpy;
          pushCalloutsJS({ portX: ppx, portY: ppy, camX: cpx, camY: cpy, visible: true });
        }
      } else if (lastVis.value) {
        lastVis.value = false;
        pushCalloutsJS({ portX: 0, portY: 0, camX: 0, camY: 0, visible: false });
      }
    },
    [
      animator,
      appIsActive,
      bendClock,
      camFov,
      camPosX,
      camPosY,
      camPosZ,
      camTgtX,
      camTgtY,
      camTgtZ,
      camera,
      crestAlpha,
      handsScale,
      handsSpread,
      initialized,
      lastCamX,
      lastCamY,
      lastPortX,
      lastPortY,
      lastVis,
      lumbAlpha,
      model,
      phoneDrop,
      phoneScale,
      pulseClock,
      pushCalloutsJS,
      reduceMotion,
      regionSV,
      renderableManager,
      stepSV,
      thorAlpha,
      transformManager,
      userPitch,
      userYaw,
      view,
      vpH,
      vpW,
    ],
  );

  return (
    <FilamentView style={sceneStyles.canvas} renderCallback={renderCallback}>
      <StudioLights />
    </FilamentView>
  );
}

/**
 * Slides 4 & 5: Standalone 3D phone scene (phone-instruction.glb).
 * - mode="flip": Plays ONCE 90° clockwise from portrait -> landscape and holds, with 3D blue clockwise arrow.
 * - mode="calibrate": Upright landscape phone resting on a flat studio table.
 */
export function PhoneFlipScene({
  mode,
  replayToken = 0,
  height = 232,
  style,
  accessibilityLabel,
  children,
}: {
  mode: "flip" | "calibrate";
  replayToken?: number;
  height?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  children?: React.ReactNode;
}) {
  return (
    <View
      testID={`phone-scene-${mode}`}
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
      accessibilityLabel={accessibilityLabel}
      style={[sceneStyles.frame, sceneStyles.studioBorder, { height }, style]}
    >
      <FilamentScene
        antiAliasing="FXAA"
        ambientOcclusionOptions={{ enabled: true, radius: 0.08, intensity: 0.45, power: 1.0, quality: "MEDIUM" }}
      >
        <PhoneSceneEngine mode={mode} replayToken={replayToken} />
      </FilamentScene>
      {children}
    </View>
  );
}

function PhoneSceneEngine({ mode, replayToken }: { mode: "flip" | "calibrate"; replayToken: number }) {
  const model = useModel(phoneModel);
  const { transformManager, camera, view } = useFilamentContext();
  const modeSV = useSharedValue(mode === "flip" ? 0 : 1);
  const clock = useSharedValue(0);
  const appIsActive = useSharedValue(AppState.currentState === "active");
  const reduceMotion = useSharedValue(false);

  useEffect(() => {
    modeSV.value = mode === "flip" ? 0 : 1;
    clock.value = 0;
  }, [mode, modeSV, replayToken, clock]);

  useEffect(() => {
    const appListener = AppState.addEventListener("change", (state) => {
      appIsActive.value = state === "active";
    });
    return () => appListener.remove();
  }, [appIsActive]);

  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) reduceMotion.value = enabled;
    });
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) => {
      reduceMotion.value = enabled;
    });
    return () => {
      mounted = false;
      listener.remove();
    };
  }, [reduceMotion]);

  const renderCallback = useCallback<RenderCallback>(
    ({ timeSinceLastFrame }) => {
      "worklet";
      if (model.state !== "loaded") return;

      const dt = appIsActive.value ? Math.max(0.001, Math.min(timeSinceLastFrame, 0.05)) : 0;
      const phone = model.asset.getFirstEntityByName("standalone-phone");
      const table = model.asset.getFirstEntityByName("studio-table-root");
      const arrow = model.asset.getFirstEntityByName("flip-arrow");
      const aspect = Math.max(0.2, view.getAspectRatio());

      if (modeSV.value === 0) {
        // Slide 4: Flip Phone (one-shot 90° clockwise rotation + holds in landscape)
        if (table != null) transformManager.setEntityScale(table, [0, 0, 0], false);
        if (arrow != null) transformManager.setEntityScale(arrow, [1, 1, 1], false);

        clock.value = reduceMotion.value ? 2.5 : Math.min(3.0, clock.value + dt);
        const rawT = Math.max(0, Math.min(1, (clock.value - 0.45) / 1.05));
        const t = rawT * rawT * (3 - 2 * rawT);

        if (phone != null) {
          const rotZ = (1 - t) * (Math.PI / 2);
          const rotY = -0.14 * Math.sin(t * Math.PI);
          transformManager.setEntityScale(phone, [1, 1, 1], false);
          transformManager.setEntityRotation(phone, rotZ, [0, 0, 1], true);
          if (Math.abs(rotY) > 1e-4) transformManager.setEntityRotation(phone, rotY, [0, 1, 0], true);
          transformManager.setEntityRotation(phone, 0.05, [1, 0, 0], true);
          transformManager.setEntityPosition(phone, [0, -0.01, 0], true);
        }

        const focal = 12 / Math.tan((36 * Math.PI) / 360);
        camera.setLensProjection(focal, aspect, 0.04, 30);
        camera.lookAt([0, 0.03, 0.72], [0, 0, 0], [0, 1, 0]);
      } else {
        // Slide 5: Calibrate (upright landscape phone resting on flat studio table)
        if (table != null) transformManager.setEntityScale(table, [1, 1, 1], false);
        if (arrow != null) transformManager.setEntityScale(arrow, [0, 0, 0], false);
        if (phone != null) {
          transformManager.setEntityScale(phone, [1, 1, 1], false);
          transformManager.setEntityPosition(phone, [0, 0, 0], true);
        }
        const focal = 12 / Math.tan((30 * Math.PI) / 360);
        camera.setLensProjection(focal, aspect, 0.04, 30);
        camera.lookAt([-0.08, 0.14, 0.52], [0, -0.01, 0], [0, 1, 0]);
      }
    },
    [appIsActive, camera, clock, modeSV, model, reduceMotion, transformManager, view],
  );

  return (
    <FilamentView style={sceneStyles.canvas} renderCallback={renderCallback}>
      <StudioLights />
    </FilamentView>
  );
}

const sceneStyles = StyleSheet.create({
  frame: {
    width: "100%",
    overflow: "hidden",
    borderRadius: 22,
    backgroundColor: "#F1EFEA",
  },
  studioBorder: {
    borderWidth: 1,
    borderColor: "#E4E0D8",
  },
  canvas: { flex: 1, backgroundColor: "#F1EFEA" },
  dualDividerOverlay: {
    position: "absolute",
    top: 10,
    bottom: 10,
    left: "50%",
    width: 1,
    backgroundColor: "rgba(22, 33, 59, 0.10)",
  },
  calloutTag: {
    position: "absolute",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1.2,
    shadowColor: "#16213B",
    shadowOpacity: 0.12,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  calloutOrange: {
    backgroundColor: "#FFF6EE",
    borderColor: "#EB7A24",
  },
  calloutOrangeText: {
    fontSize: 10.5,
    fontWeight: "700",
    color: "#C2530A",
  },
  calloutNavy: {
    backgroundColor: "rgba(255, 255, 255, 0.96)",
    borderColor: "#94A3B8",
  },
  calloutNavyText: {
    fontSize: 10.5,
    fontWeight: "700",
    color: "#16213B",
  },
});
