import type { ImageSize, Landmarks, PhotoMetrics, Point } from "./assessment";

export type GeometryResult =
  | { valid: true; points: Landmarks; metrics: PhotoMetrics }
  | { valid: false; message: string };
export function analyzeStanding(
  points: readonly Point[],
  image: ImageSize,
): GeometryResult {
  if (points.length !== 5)
    return {
      valid: false,
      message: "Place all five landmarks before continuing.",
    };
  if (
    ![image.width, image.height].every((n) => Number.isFinite(n) && n > 0) ||
    points.some(
      (p) =>
        !Number.isFinite(p.x) ||
        !Number.isFinite(p.y) ||
        p.x < 0 ||
        p.y < 0 ||
        p.x > image.width ||
        p.y > image.height,
    )
  ) {
    return { valid: false, message: "Keep every landmark inside the photo." };
  }
  const full = points as unknown as Landmarks;
  const [top, mid, bottom, left, right] = full;
  const length = Math.hypot(bottom.x - top.x, bottom.y - top.y);
  if (length < Math.max(20, Math.min(image.width, image.height) * 0.03)) {
    return {
      valid: false,
      message:
        "The neck and lower-back marks are too close. Check those two landmarks.",
    };
  }
  if (!(top.y < mid.y && mid.y < bottom.y)) {
    return {
      valid: false,
      message:
        "Check the three spinal marks: neck first, mid-back below it, then lower back.",
    };
  }
  if (
    !(left.x < mid.x && mid.x < right.x) ||
    ![left, right].every((p) => p.y > top.y && p.y < bottom.y)
  ) {
    return {
      valid: false,
      message:
        "Check the shoulder-blade tips. Left is image-left; both tips belong between neck and lower back.",
    };
  }
  const distance = (p: Point) =>
    Math.abs(
      (bottom.x - top.x) * (top.y - p.y) - (top.x - p.x) * (bottom.y - top.y),
    ) / length;
  const pct = (n: number) => (n / length) * 100;
  const leftDistance = distance(left),
    rightDistance = distance(right);
  return {
    valid: true,
    points: full,
    metrics: {
      lowerBackOffset: pct(bottom.x - top.x),
      midBackDeviation: pct(distance(mid)),
      scapulaHeightGap: pct(right.y - left.y),
      leftScapulaDistance: pct(leftDistance),
      rightScapulaDistance: pct(rightDistance),
      scapulaDistanceDifference: pct(Math.abs(leftDistance - rightDistance)),
    },
  };
}

export type Viewport = {
  width: number;
  height: number;
  zoom: number;
  panX: number;
  panY: number;
};
export function fitScale(
  image: ImageSize,
  viewport: Pick<Viewport, "width" | "height">,
) {
  "worklet";
  return Math.min(viewport.width / image.width, viewport.height / image.height);
}
export function constrainPan(
  image: ImageSize,
  viewport: Pick<Viewport, "width" | "height">,
  zoom: number,
  pan: Point,
): Point {
  "worklet";
  const scale = fitScale(image, viewport) * zoom;
  const maxX = Math.max(0, (image.width * scale - viewport.width) / 2);
  const maxY = Math.max(0, (image.height * scale - viewport.height) / 2);
  return {
    x: Math.min(maxX, Math.max(-maxX, pan.x)),
    y: Math.min(maxY, Math.max(-maxY, pan.y)),
  };
}
export function imageToScreen(
  point: Point,
  image: ImageSize,
  viewport: Viewport,
): Point {
  "worklet";
  const scale = fitScale(image, viewport) * viewport.zoom;
  return {
    x: viewport.width / 2 + viewport.panX + (point.x - image.width / 2) * scale,
    y:
      viewport.height / 2 +
      viewport.panY +
      (point.y - image.height / 2) * scale,
  };
}
export function screenToImage(
  point: Point,
  image: ImageSize,
  viewport: Viewport,
): Point | null {
  "worklet";
  const scale = fitScale(image, viewport) * viewport.zoom;
  if (!Number.isFinite(scale) || scale <= 0) return null;
  const x =
    (point.x - viewport.width / 2 - viewport.panX) / scale + image.width / 2;
  const y =
    (point.y - viewport.height / 2 - viewport.panY) / scale + image.height / 2;
  return x < 0 || y < 0 || x > image.width || y > image.height
    ? null
    : { x, y };
}
