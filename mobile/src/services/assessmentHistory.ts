import { migrateAssessment, type Assessment } from "../domain/assessment";
import { analyzeStanding } from "../domain/geometry";

// Keep the existing key and raw records intact when loading or deleting a neighbor.
export const assessmentsKey = "spinecare.assessments.v1";

type Storage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<unknown>;
};

function parseRecords(raw: string | null): unknown[] {
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("Saved assessment data could not be read.");
  return parsed;
}

function validateAssessment(value: unknown): Assessment {
  const item = migrateAssessment(value);
  if (
    typeof item.id !== "string" || !/^\d+-[a-z0-9]+$/.test(item.id) ||
    !item.photo || item.photo.filename !== `${item.id}.jpg` ||
    typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt)) ||
    !Array.isArray(item.photo.points)
  ) throw new Error("Saved assessment data could not be read.");
  const result = analyzeStanding(item.photo.points, item.photo);
  if (!result.valid) throw new Error("Saved assessment data could not be read.");
  for (const reading of Object.values(item.rotation)) {
    if (!reading || typeof reading.capturedAt !== "string" ||
      !Number.isFinite(Date.parse(reading.capturedAt)) ||
      !Number.isFinite(reading.stableForMs) || reading.stableForMs < 0 ||
      !Number.isFinite(reading.rangeDegrees) || reading.rangeDegrees < 0
    ) throw new Error("Saved assessment data could not be read.");
  }
  return { ...item, photo: { ...item.photo, metrics: result.metrics } };
}

function validRecords(records: unknown[], onSkipped?: (count: number) => void) {
  const assessments: Assessment[] = [];
  const ids = new Set<string>();
  for (const record of records) {
    try {
      const item = validateAssessment(record);
      if (ids.has(item.id)) continue;
      ids.add(item.id);
      assessments.push(item);
    } catch {
      // A bad record must not make unrelated history inaccessible.
    }
  }
  onSkipped?.(records.length - assessments.length);
  return assessments;
}

/** Native adapters live in storage.ts; the same load/delete paths run in unit tests. */
export function createAssessmentHistory(
  storage: Storage,
  removePhoto: (assessment: Assessment) => Promise<void>,
) {
  return {
    async loadAssessments(onSkipped?: (count: number) => void): Promise<Assessment[]> {
      return validRecords(parseRecords(await storage.getItem(assessmentsKey)), onSkipped);
    },
    async deleteAssessment(id: string): Promise<Assessment[]> {
      const raw = await storage.getItem(assessmentsKey);
      const records = parseRecords(raw);
      const existing = validRecords(records).find((item) => item.id === id);
      if (!existing) return validRecords(records);
      const remaining = records.filter((record) =>
        !(record && typeof record === "object" && "id" in record && record.id === id),
      );
      await storage.setItem(assessmentsKey, JSON.stringify(remaining));
      try {
        await removePhoto(existing);
      } catch (error) {
        // Keep a failed deletion retryable; never report success with a leftover photo.
        await storage.setItem(assessmentsKey, raw!);
        throw error;
      }
      return validRecords(remaining);
    },
  };
}
