import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import type {
  Assessment,
  CapturedPhoto,
  Landmarks,
  PhotoMetrics,
} from "../domain/assessment";
import { migrateAssessment } from "../domain/assessment";
import { clearPostureReminder } from "./postureReminders";
import { analyzeStanding } from "../domain/geometry";

const key = "spinecare.assessments.v1";
const onboardingKey = "spinecare.acknowledged.v1";
function directory() {
  if (!FileSystem.documentDirectory)
    throw new Error("Local storage is unavailable.");
  return `${FileSystem.documentDirectory}assessments/`;
}
export function photoUri(assessment: Assessment) {
  return directory() + assessment.photo.filename;
}
export async function loadAssessments(): Promise<Assessment[]> {
  const raw = await AsyncStorage.getItem(key);
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (
    !Array.isArray(parsed) ||
    parsed.some(
      (item) =>
        ![1, 2].includes(item?.schemaVersion) ||
        typeof item?.id !== "string" ||
        !/^\d+-[a-z0-9]+$/.test(item.id) ||
        !item?.photo ||
        item.photo.filename !== `${item.id}.jpg` ||
        !Number.isFinite(Date.parse(item.createdAt)) ||
        !Array.isArray(item.photo.points) ||
        !item?.rotation,
    )
  )
    throw new Error("Saved assessment data could not be read.");
  return parsed.map((rawItem: unknown) => {
    const item = migrateAssessment(rawItem);
    const result = analyzeStanding(item.photo.points, item.photo);
    if (
      !result.valid ||
      Object.values(item.rotation).some(
        (r) =>
          !r ||
          !Number.isFinite(r.degrees) ||
          !Number.isFinite(r.calibrationDegrees),
      )
    )
      throw new Error("Saved assessment data could not be read.");
    return { ...item, photo: { ...item.photo, metrics: result.metrics } };
  });
}
export async function saveAssessments(assessments: Assessment[]) {
  await AsyncStorage.setItem(key, JSON.stringify(assessments));
}
export async function createAssessment(
  photo: CapturedPhoto,
  points: Landmarks,
  metrics: PhotoMetrics,
): Promise<Assessment> {
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const filename = `${id}.jpg`;
  await FileSystem.makeDirectoryAsync(directory(), { intermediates: true });
  await FileSystem.copyAsync({ from: photo.uri, to: directory() + filename });
  return {
    schemaVersion: 2,
    id,
    createdAt: new Date().toISOString(),
    photo: {
      filename,
      width: photo.width,
      height: photo.height,
      points,
      metrics,
    },
    rotation: {},
  };
}
export async function removeAssessmentPhoto(assessment: Assessment) {
  await FileSystem.deleteAsync(photoUri(assessment), { idempotent: true });
}
export const hasAcknowledged = async () =>
  (await AsyncStorage.getItem(onboardingKey)) === "yes";
export const acknowledge = async () => {
  await AsyncStorage.setItem(onboardingKey, "yes");
};
export async function clearLocalData() {
  await clearPostureReminder();
  await FileSystem.deleteAsync(directory(), { idempotent: true });
  if (FileSystem.cacheDirectory)
    await FileSystem.deleteAsync(`${FileSystem.cacheDirectory}reports/`, {
      idempotent: true,
    });
  await AsyncStorage.removeItem(key);
}
