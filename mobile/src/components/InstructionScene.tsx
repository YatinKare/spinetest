import React, { useCallback, useEffect } from "react";
import { AccessibilityInfo, AppState, StyleSheet, View } from "react-native";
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
import { useSharedValue } from "react-native-worklets-core";
import generatedPlacements from "../../assets/models/forward-bend-placements.json";
import { type Region } from "../domain/assessment";

const standingModel = require("../../assets/models/standing-instruction.glb");
const forwardBendModel = require("../../assets/models/forward-bend-instruction.glb");

/** A fixed studio view used only for the two instructional poses. */
export function InstructionScene({
  pose,
  play = true,
  height = 270,
  accessibilityLabel,
  region,
}: {
  pose: "standing" | "forwardBend";
  play?: boolean;
  height?: number;
  accessibilityLabel?: string;
  region?: Region;
}) {
  const modelSource = pose === "standing" ? standingModel : forwardBendModel;
  return (
    <View
      testID={`instruction-scene-${pose}`}
      pointerEvents="none"
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
      accessibilityLabel={accessibilityLabel}
      style={[sceneStyles.frame, { height }]}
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
        <SceneModel
          source={modelSource}
          pose={pose}
          play={play}
          region={region}
        />
      </FilamentScene>
    </View>
  );
}

function SceneModel({
  source,
  pose,
  play,
  region,
}: {
  source: number;
  pose: "standing" | "forwardBend";
  play: boolean;
  region?: Region;
}) {
  const model = useModel(source);
  const animator = useAnimator(model);
  const { renderableManager, transformManager, camera, view } = useFilamentContext();
  const elapsed = useSharedValue(0);
  const cameraElapsed = useSharedValue(0);
  const completed = useSharedValue(false);
  const initialPoseApplied = useSharedValue(false);
  const appIsActive = useSharedValue(AppState.currentState === "active");
  const reduceMotion = useSharedValue(true);
  const motionPreferenceReady = useSharedValue(false);

  useWorkletEffect(() => {
    "worklet";
    if (region == null || model.state !== "loaded") return;
    for (const targetRegion of regionOrder) {
      const target = model.asset.getFirstEntityByName(regionNodeName[targetRegion]);
      if (target == null) continue;
      const material = renderableManager.getMaterialInstanceAt(target, 0);
      material.setFloat4Parameter(
        "baseColorFactor",
        targetRegion === region ? selectedRegionColor : otherRegionColor,
      );
    }

    const phone = model.asset.getFirstEntityByName("operator-phone");
    if (phone != null) {
      const placement = phonePlacement[region];
      const [qx, qy, qz, qw] = placement.rotation;
      const angle = 2 * Math.acos(Math.max(-1, Math.min(1, qw)));
      const sinHalfAngle = Math.sqrt(Math.max(0, 1 - qw * qw));
      const axis: [number, number, number] = sinHalfAngle < 1e-6
        ? [0, 1, 0]
        : [qx / sinHalfAngle, qy / sinHalfAngle, qz / sinHalfAngle];
      transformManager.setEntityRotation(phone, angle, axis, false);
      // Selected zone uses the same upright, screen-facing-operator hold.
      transformManager.setEntityPosition(phone, placement.position, true);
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
      if (pose === "forwardBend") {
        if (appIsActive.value && motionPreferenceReady.value && play && !reduceMotion.value)
          cameraElapsed.value = Math.min(6.5, cameraElapsed.value + Math.max(0, Math.min(timeSinceLastFrame, 0.05)));
        const fraction = Math.max(0, Math.min(1, (cameraElapsed.value - 0.7) / 5.8));
        const pan = play && !reduceMotion.value ? Math.sin(Math.PI * fraction) ** 2 : 0;
        // Sweep to the charger-port side, pause naturally at the eased midpoint,
        // then return to the same overview. Background/reduced-motion stays still.
        camera.setLensProjection(28 + 4 * pan, view.getAspectRatio(), 0.1, 100);
        camera.lookAt([1.1 - 2.7 * pan, 1.95 - 0.25 * pan, 1.6], [0, 0.65, -0.3], [0, 1, 0]);
      }
      if (
        !motionPreferenceReady.value ||
        animator == null ||
        animator.getAnimationCount() === 0
      ) {
        return;
      }

      // Sample inside the clip boundary so native samplers cannot wrap to its start.
      const duration = Math.max(0, animator.getAnimationDuration(0) - 0.001);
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
      animator,
      camera,
      view,
      pose,
      cameraElapsed,
      appIsActive,
      completed,
      elapsed,
      initialPoseApplied,
      motionPreferenceReady,
      play,
      reduceMotion,
    ],
  );

  return (
    <FilamentView style={sceneStyles.canvas} renderCallback={renderCallback}>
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
      {pose === "standing" && <Camera
        cameraPosition={
          pose === "standing" ? [0, 1.03, 2.75] : [1.1, 1.95, 1.6]
        }
        cameraTarget={pose === "standing" ? [0, 1.03, 0] : [0, 0.65, -0.3]}
        cameraUp={[0, 1, 0]}
      />}
    </FilamentView>
  );
}

const regionNodeName: Record<Region, string> = {
  thoracic: "thoracic",
  lumbar: "lumbar",
};
const regionOrder: Region[] = ["thoracic", "lumbar"];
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
export const phoneSideColors = { charger: "#EB7A24", opposite: "#1AA3B0" };
const selectedRegionColor: [number, number, number, number] = [0.18, 0.38, 0.5, 1];
const otherRegionColor: [number, number, number, number] = [0.62, 0.66, 0.65, 1];

const sceneStyles = StyleSheet.create({
  frame: {
    width: "100%",
    overflow: "hidden",
    borderRadius: 18,
    backgroundColor: "#F1EFEA",
  },
  canvas: { flex: 1, backgroundColor: "#F1EFEA" },
});
