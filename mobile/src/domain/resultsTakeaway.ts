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
