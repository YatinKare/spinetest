import React, { useCallback, useEffect } from "react";
import { AccessibilityInfo, AppState, StyleSheet, View } from "react-native";
import {
  Camera,
  DefaultLight,
  FilamentScene,
  FilamentView,
  useAnimator,
  useModel,
  type RenderCallback,
  useFilamentContext,
  useWorkletEffect,
} from "react-native-filament";
import { useSharedValue } from "react-native-worklets-core";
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
      <FilamentScene>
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
  const { renderableManager, transformManager } = useFilamentContext();
  const elapsed = useSharedValue(0);
  const completed = useSharedValue(false);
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
      const [x, , z] = phonePlacement[region];
      transformManager.setEntityPosition(
        phone,
        [x, phonePlacement[region][1], z],
        false,
      );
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

      const frameDelta = Math.max(0, Math.min(timeSinceLastFrame, 0.05));
      elapsed.value = Math.min(duration, elapsed.value + frameDelta);
      animator.applyAnimation(0, elapsed.value);
      animator.updateBoneMatrices();
      if (elapsed.value >= duration) completed.value = true;
    },
    [animator, appIsActive, completed, elapsed, motionPreferenceReady, play, reduceMotion],
  );

  return (
    <FilamentView style={sceneStyles.canvas} renderCallback={renderCallback}>
      <DefaultLight />
      <Camera
        cameraPosition={
          pose === "standing" ? [0, 1.03, 2.75] : [1.1, 1.95, 1.6]
        }
        cameraTarget={pose === "standing" ? [0, 1.03, 0] : [0, 0.65, -0.3]}
        cameraUp={[0, 1, 0]}
      />
    </FilamentView>
  );
}

const regionNodeName: Record<Region, string> = {
  upperThoracic: "upper-thoracic",
  mainThoracic: "main-thoracic",
  lumbar: "lumbar",
};
const regionOrder: Region[] = ["upperThoracic", "mainThoracic", "lumbar"];
const phonePlacement: Record<Region, [number, number, number]> = {
  upperThoracic: [0, 0.56, 0.19],
  mainThoracic: [0, 0.35, 0.19],
  lumbar: [0, 0.11, 0.19],
};
const selectedRegionColor: [number, number, number, number] = [0.07, 0.2, 0.95, 1];
const otherRegionColor: [number, number, number, number] = [0.42, 0.53, 0.72, 1];

const sceneStyles = StyleSheet.create({
  frame: {
    width: "100%",
    overflow: "hidden",
    borderRadius: 18,
    backgroundColor: "#E8EEFF",
  },
  canvas: { flex: 1, backgroundColor: "#E8EEFF" },
});
