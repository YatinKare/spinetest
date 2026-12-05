export type SeverityInput = {
  thoracic?: number | null;
  lumbar?: number | null;
};

export type RotationLike = {
  thoracic?: { degrees: number } | undefined;
  mainThoracic?: { degrees: number } | undefined;
  lumbar?: { degrees: number } | undefined;
};

export type Ma2017Estimate = {
  ti: number;
  li: number;
  tc: number;
  lc: number;
  maxMagnitude: number;
};

export type SeverityRange = {
  minDegrees: number;
  maxDegrees: number;
  start: number;
  end: number;
  center: number;
  mode: "two-zone" | "single-zone";
};

/** AAFP 2020 / Bunnell screening ratio: estimated curve angle = |ATR| * 20/7. */
export const BUNNELL_RATIO = 20 / 7;

/** The wordless Results bar maps 0–10° ATR across its full width. */
export const SEVERITY_SCALE_MAX_ATR = 10;

/** Upper bound used only for normalizing estimated-angle ranges. */
export const SEVERITY_SCALE_MAX_DEGREES = 50;

/** The two faint ticks align with the 5° and 7° ATR takeaway-copy thresholds. */
export const SEVERITY_TICK_POSITIONS = [0.5, 0.7] as const;

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/** Position the Results marker using the larger absolute thoracic/lumbar ATR. */
export function severityPositionFromRotation(rotation: RotationLike): number | null {
  const thoracic = isFiniteNumber(rotation.thoracic?.degrees)
    ? rotation.thoracic?.degrees
    : rotation.mainThoracic?.degrees;
  const magnitudes = [thoracic, rotation.lumbar?.degrees]
    .filter(isFiniteNumber)
    .map(Math.abs);
  if (magnitudes.length === 0) return null;
  return clamp01(Math.max(...magnitudes) / SEVERITY_SCALE_MAX_ATR);
}

/**
 * Convert app sign convention (positive = left side higher) to Ma et al. 2017
 * convention (positive = right hump): TI = -T_app, LI = -L_app.
 */
export function flipToMaSign(appDegrees: number): number {
  return appDegrees === 0 ? 0 : -appDegrees;
}

/** AAFP 2020 / Bunnell single-zone estimate: |ATR| * (20 / 7). */
export function estimateBunnellCobb(atrDegrees: number): number {
  return Math.abs(atrDegrees) * BUNNELL_RATIO;
}

/**
 * Ma et al. 2017 two-parameter formulas after sign flip:
 *   TC =  2.6 * TI - 1.4 * LI
 *   LC = -1.5 * TI + 2.0 * LI
 */
export function estimateMa2017Cobb(
  thoracicApp: number,
  lumbarApp: number,
): Ma2017Estimate {
  const ti = flipToMaSign(thoracicApp);
  const li = flipToMaSign(lumbarApp);
  const tc = 2.6 * ti - 1.4 * li;
  const lc = -1.5 * ti + 2.0 * li;
  return {
    ti,
    li,
    tc,
    lc,
    maxMagnitude: Math.max(Math.abs(tc), Math.abs(lc)),
  };
}

/**
 * Extract thoracic and lumbar readings from an assessment rotation map.
 * Prefers `thoracic` (2-zone schema) and falls back to `mainThoracic` (3-zone schema).
 */
export function severityInputFromRotation(rotation: RotationLike): SeverityInput {
  return {
    thoracic: rotation.thoracic?.degrees ?? rotation.mainThoracic?.degrees,
    lumbar: rotation.lumbar?.degrees,
  };
}

/**
 * Compute internal min–max severity range and normalized [0, 1] gradient positions.
 * - Both zones present: combine AAFP/Bunnell (max |ATR| * 20/7) and Ma et al. 2017 (max(|TC|, |LC|)).
 * - Single zone present: use only the 20/7 rule.
 * - Neither zone present: return null.
 */
export function computeSeverityRange(input: SeverityInput): SeverityRange | null {
  const hasThoracic = isFiniteNumber(input.thoracic);
  const hasLumbar = isFiniteNumber(input.lumbar);

  if (!hasThoracic && !hasLumbar) {
    return null;
  }

  if (hasThoracic && hasLumbar) {
    const thoracic = input.thoracic as number;
    const lumbar = input.lumbar as number;
    const bunnell = Math.max(
      estimateBunnellCobb(thoracic),
      estimateBunnellCobb(lumbar),
    );
    const ma = estimateMa2017Cobb(thoracic, lumbar).maxMagnitude;
    const minDegrees = Math.min(bunnell, ma);
    const maxDegrees = Math.max(bunnell, ma);
    const start = clamp01(minDegrees / SEVERITY_SCALE_MAX_DEGREES);
    const end = clamp01(maxDegrees / SEVERITY_SCALE_MAX_DEGREES);
    return {
      minDegrees,
      maxDegrees,
      start,
      end,
      center: (start + end) / 2,
      mode: "two-zone",
    };
  }

  const atr = (hasThoracic ? input.thoracic : input.lumbar) as number;
  const degrees = estimateBunnellCobb(atr);
  const pos = clamp01(degrees / SEVERITY_SCALE_MAX_DEGREES);
  return {
    minDegrees: degrees,
    maxDegrees: degrees,
    start: pos,
    end: pos,
    center: pos,
    mode: "single-zone",
  };
}
