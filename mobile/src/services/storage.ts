import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import type {
  Assessment,
  CapturedPhoto,
  Landmarks,
  PhotoMetrics,
} from "../domain/assessment";
import { clearPostureReminder } from "./postureReminders";
import { assessmentsKey as key, createAssessmentHistory } from "./assessmentHistory";

const onboardingKey = "spinecare.acknowledged.v1";
function directory() {
  if (!FileSystem.documentDirectory)
    throw new Error("Local storage is unavailable.");
  return `${FileSystem.documentDirectory}assessments/`;
}
export function photoUri(assessment: Assessment) {
  return directory() + assessment.photo.filename;
}
export const { loadAssessments, deleteAssessment } = createAssessmentHistory(
  AsyncStorage, removeAssessmentPhoto,
);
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
