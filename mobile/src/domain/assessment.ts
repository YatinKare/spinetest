export type Point = Readonly<{ x: number; y: number }>;
export type ImageSize = Readonly<{ width: number; height: number }>;
export const landmarks = [
  {
    id: "c7",
    title: "Base of neck",
    detail: "Mark C7, the prominent bump at the base of the neck.",
    x: 100,
    y: 62,
  },
  {
    id: "midBack",
    title: "Mid-back midline",
    detail: "Mark the spinal midline halfway down the visible back.",
    x: 100,
    y: 124,
  },
  {
    id: "lowerBack",
    title: "Lower-back midline",
    detail: "Mark the spinal midline just above the top of the pelvis.",
    x: 100,
    y: 192,
  },
  {
    id: "leftScapula",
    title: "Left shoulder blade",
    detail:
      "Mark the lowest tip of the person’s left shoulder blade. Left is image-left.",
    x: 66,
    y: 113,
  },
  {
    id: "rightScapula",
    title: "Right shoulder blade",
    detail:
      "Mark the lowest tip of the person’s right shoulder blade. Right is image-right.",
    x: 134,
    y: 113,
  },
] as const;
export type Landmarks = readonly [Point, Point, Point, Point, Point];
export type PhotoMetrics = {
  lowerBackOffset: number;
  midBackDeviation: number;
  scapulaHeightGap: number;
  leftScapulaDistance: number;
  rightScapulaDistance: number;
  scapulaDistanceDifference: number;
};
export const regions = ["thoracic", "lumbar"] as const;
export type Region = (typeof regions)[number];
export const regionLabels: Record<Region, string> = {
  thoracic: "Thoracic (T1–T12)",
  lumbar: "Lumbar (L1–L5)",
};
export type RotationReading = {
  region: Region;
  degrees: number;
  capturedAt: string;
  calibrationDegrees: number;
  stableForMs: number;
  rangeDegrees: number;
};
export type Assessment = {
  schemaVersion: 2;
  id: string;
  createdAt: string;
  photo: ImageSize & {
    filename: string;
    points: Landmarks;
    metrics: PhotoMetrics;
  };
  rotation: Partial<Record<Region, RotationReading>>;
};
export type CapturedPhoto = ImageSize & { uri: string };
export const isComplete = (assessment: Assessment) =>
  regions.every((region) => assessment.rotation[region]);
export const metricLabels: Record<keyof PhotoMetrics, string> = {
  lowerBackOffset: "Lower-back horizontal offset",
  midBackDeviation: "Mid-back distance from reference",
  scapulaHeightGap: "Shoulder-blade height gap",
  leftScapulaDistance: "Left shoulder-blade distance",
  rightScapulaDistance: "Right shoulder-blade distance",
  scapulaDistanceDifference: "Difference in shoulder-blade distances",
};

/** Storage v1 used three regions. Preserve the largest signed thoracic observation
 * by magnitude, including its original capture/calibration metadata. No new
 * observation is inferred for a missing zone. The storage key stays unchanged. */
export function migrateAssessment(value: unknown): Assessment {
  const item = value as Omit<Assessment, "schemaVersion" | "rotation"> & { schemaVersion: number; rotation: Record<string, RotationReading> };
  if (!item || ![1, 2].includes(item.schemaVersion) || !item.rotation || typeof item.rotation !== "object" || Array.isArray(item.rotation))
    throw new Error("Saved assessment data could not be read.");
  const allowed: readonly string[] = item.schemaVersion === 1 ? ["upperThoracic", "mainThoracic", "lumbar"] : regions;
  for (const [region, reading] of Object.entries(item.rotation)) {
    if (!allowed.includes(region) || !reading || reading.region !== region ||
        !Number.isFinite(reading.degrees) || !Number.isFinite(reading.calibrationDegrees))
      throw new Error("Saved assessment data could not be read.");
  }
  if (item.schemaVersion === 2) return { ...item, schemaVersion: 2 };
  const candidates = [item.rotation.mainThoracic, item.rotation.upperThoracic].filter((r): r is RotationReading => Boolean(r));
  const thoracic = candidates.sort((a, b) => Math.abs(b.degrees) - Math.abs(a.degrees))[0];
  return {
    ...item, schemaVersion: 2,
    rotation: {
      ...(thoracic ? { thoracic: { ...thoracic, region: "thoracic" as const } } : {}),
      ...(item.rotation.lumbar ? { lumbar: item.rotation.lumbar } : {}),
    },
  };
}
