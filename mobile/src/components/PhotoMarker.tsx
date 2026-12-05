import React, { useState } from "react";
import { useTranslation } from "react-i18next";
import { Image, StyleSheet, Text, View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import {
  type CapturedPhoto,
  type Point,
  landmarks,
} from "../domain/assessment";
import {
  constrainPan,
  fitScale,
  imageToScreen,
  screenToImage,
} from "../domain/geometry";
import { colors, styles } from "../theme";
import { Anatomy } from "./Anatomy";
import { Glass } from "./UI";

export function PhotoMarker({
  photo,
  points,
  selected,
  onSelect,
  onPlace,
}: {
  photo: CapturedPhoto;
  points: Point[];
  selected: number | null;
  onSelect: (index: number) => void;
  onPlace: (point: Point) => void;
}) {
  const { t } = useTranslation();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const zoom = useSharedValue(1),
    panX = useSharedValue(0),
    panY = useSharedValue(0);
  const startZoom = useSharedValue(1),
    startX = useSharedValue(0),
    startY = useSharedValue(0);
  const pinchX = useSharedValue(0),
    pinchY = useSharedValue(0),
    focalX = useSharedValue(0),
    focalY = useSharedValue(0);
  const fit = size.width ? fitScale(photo, size) : 1;
  const active = selected ?? Math.min(points.length, 4);
  const handleTap = (
    x: number,
    y: number,
    z: number,
    px: number,
    py: number,
  ) => {
    const viewport = { ...size, zoom: z, panX: px, panY: py };
    const point = screenToImage({ x, y }, photo, viewport);
    if (selected !== null) {
      if (point) onPlace(point);
      return;
    }
    const hit = points.findIndex((p) => {
      const screen = imageToScreen(p, photo, viewport);
      return Math.hypot(screen.x - x, screen.y - y) <= 24;
    });
    if (hit >= 0) {
      onSelect(hit);
      return;
    }
    if (point && points.length < 5) onPlace(point);
  };
  const tap = Gesture.Tap()
    .maxDistance(8)
    .onEnd((e, success) => {
      if (success)
        runOnJS(handleTap)(e.x, e.y, zoom.value, panX.value, panY.value);
    });
  const pan = Gesture.Pan()
    .minDistance(8)
    .maxPointers(1)
    .onStart(() => {
      startX.value = panX.value;
      startY.value = panY.value;
    })
    .onUpdate((e) => {
      const pan = constrainPan(photo, size, zoom.value, {
        x: startX.value + e.translationX,
        y: startY.value + e.translationY,
      });
      panX.value = pan.x;
      panY.value = pan.y;
    });
  const pinch = Gesture.Pinch()
    .onStart((e) => {
      startZoom.value = zoom.value;
      pinchX.value = panX.value;
      pinchY.value = panY.value;
      focalX.value = e.focalX - size.width / 2;
      focalY.value = e.focalY - size.height / 2;
    })
    .onUpdate((e) => {
      const next = Math.min(6, Math.max(1, startZoom.value * e.scale));
      const ratio = next / startZoom.value;
      const pan = constrainPan(photo, size, next, {
        x: e.focalX - size.width / 2 - (focalX.value - pinchX.value) * ratio,
        y: e.focalY - size.height / 2 - (focalY.value - pinchY.value) * ratio,
      });
      panX.value = pan.x;
      panY.value = pan.y;
      zoom.value = next;
    });
  const imageStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: panX.value },
      { translateY: panY.value },
      { scale: zoom.value },
    ],
  }));
  const dotStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 / zoom.value }],
  }));
  return (
    <View style={marker.container}>
      <View style={marker.reference} pointerEvents="none">
        <Glass style={marker.referenceCard}>
          <Anatomy height={54} landmark={active} />
          <Text style={[styles.small, marker.referenceTitle]}>
            {t(landmarks[active]!.title)}
          </Text>
        </Glass>
      </View>
      <View
        style={marker.frame}
        onLayout={(e) => setSize(e.nativeEvent.layout)}
      >
        {size.width > 0 && (
          <GestureDetector
            gesture={Gesture.Race(tap, Gesture.Simultaneous(pan, pinch))}
          >
            <Animated.View
              style={StyleSheet.absoluteFill}
              accessible
              accessibilityLabel={t("Photo marking canvas. Pinch to zoom, drag to pan, tap to place the current landmark.")}
            >
              <Animated.View
                style={[
                  {
                    position: "absolute",
                    width: photo.width * fit,
                    height: photo.height * fit,
                    left: (size.width - photo.width * fit) / 2,
                    top: (size.height - photo.height * fit) / 2,
                  },
                  imageStyle,
                ]}
              >
                <Image
                  source={{ uri: photo.uri }}
                  style={StyleSheet.absoluteFill}
                  resizeMode="stretch"
                />
                {points.map((point, index) => (
                  <Animated.View
                    key={index}
                    pointerEvents="none"
                    style={[
                      marker.dot,
                      { left: point.x * fit - 10, top: point.y * fit - 10 },
                      dotStyle,
                    ]}
                  >
                    <Text style={marker.number}>{index + 1}</Text>
                  </Animated.View>
                ))}
              </Animated.View>
            </Animated.View>
          </GestureDetector>
        )}
      </View>
    </View>
  );
}
const marker = StyleSheet.create({
  container: { flex: 1, minHeight: 240, marginHorizontal: 12 },
  reference: { alignItems: "center", justifyContent: "center", paddingBottom: 8 },
  referenceCard: {
    width: 128,
    minHeight: 92,
    borderRadius: 18,
    padding: 6,
    alignItems: "center",
    justifyContent: "center",
  },
  referenceTitle: { textAlign: "center", fontSize: 12, lineHeight: 15, marginTop: 2 },
  frame: {
    flex: 1,
    minHeight: 240,
    backgroundColor: "#111B2E",
    overflow: "hidden",
    borderRadius: 24,
  },
  dot: {
    position: "absolute",
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.blue,
    borderWidth: 2,
    borderColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
  },
  number: { color: colors.white, fontSize: 9, fontWeight: "800" },
});
