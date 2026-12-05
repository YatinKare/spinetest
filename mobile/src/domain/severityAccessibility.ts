import type { TFunction } from "i18next";
import { severityPositionFromRotation, type RotationLike } from "./severity";

type Translate = TFunction;

/** Describe recorded magnitudes and the visual marker, without a clinical classification. */
export function severityAccessibilitySummary(rotation: RotationLike, t: Translate): string | null {
  const position = severityPositionFromRotation(rotation);
  if (position == null) return null;
  const thoracic = Number.isFinite(rotation.thoracic?.degrees)
    ? rotation.thoracic?.degrees : rotation.mainThoracic?.degrees;
  const readings = [
    ["Thoracic", thoracic], ["Lumbar", rotation.lumbar?.degrees],
  ] as const;
  return t("{{readings}}. Scale shows the largest absolute trunk-rotation reading from 0 to 10 degrees. Marker position: {{position}}%.", {
    readings: readings.filter(([, value]) => typeof value === "number" && Number.isFinite(value))
      .map(([region, value]) => t("{{region}}: {{degrees}} degrees absolute rotation", {
        region: t(region), degrees: Math.abs(value!).toFixed(1),
      })).join("; "),
    position: Math.round(position * 100),
  });
}
