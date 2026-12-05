import type { RotationLike } from "./severity";

export type TakeawayBand = "green" | "yellow" | "red";

/** Choose the copy band from the larger recorded trunk-rotation magnitude. */
export function takeawayBandFromRotation(rotation: RotationLike): TakeawayBand {
  const thoracic = rotation.thoracic?.degrees;
  const fallbackThoracic = rotation.mainThoracic?.degrees;
  const selectedThoracic = Number.isFinite(thoracic)
    ? thoracic
    : fallbackThoracic;
  const magnitudes = [selectedThoracic, rotation.lumbar?.degrees]
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value))
    .map(Math.abs);

  if (magnitudes.length === 0) {
    throw new RangeError("At least one valid trunk-rotation reading is required.");
  }

  const largest = Math.max(...magnitudes);
  if (largest < 5) return "green";
  if (largest < 7) return "yellow";
  return "red";
}

export const takeawayCopy: Record<TakeawayBand, readonly { key: string; action?: "videos" | "report" | "settings" }[]> = {
  green: [
    { key: "The recorded readings showed small side-to-side differences." },
    { key: "Home measurements have limits. Consult a clinician for pain, posture concerns or changes." },
    { key: "For stability training, try a few exercises from the Videos tab.", action: "videos" },
  ],
  yellow: [
    { key: "Based on your results, there is a slight difference between the two sides of your back." },
    { key: "If you have back pain, consider seeing a doctor. You can share your results from the Report tab.", action: "report" },
    { key: "For stability training, try a few exercises from the Videos tab.", action: "videos" },
  ],
  red: [
    { key: "Based on your results, we recommend having a professional look at your back." },
    { key: "Share these results with a doctor or physical therapist who can guide you. You can share them from the Report tab.", action: "report" },
    { key: "In the meantime, keep a good posture and turn on posture reminders in Settings.", action: "settings" },
  ],
};
