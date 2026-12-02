import { type Assessment, type Region, regions } from "./assessment";

export type HistorySession = {
  assessment: Assessment;
  timestamp: number;
  values: Record<Region, number | null>;
};

/** Missing or malformed readings remain gaps, including a mismatched region. */
export function regionalDegrees(assessment: Assessment, region: Region): number | null {
  const reading = assessment.rotation?.[region];
  return reading?.region === region && Number.isFinite(reading.degrees)
    ? reading.degrees
    : null;
}

/** Dates are parsed before sorting; equal instants retain input order. */
export function historySessions(assessments: readonly Assessment[]): HistorySession[] {
  return assessments
    .map((assessment, index) => ({ assessment, index, timestamp: Date.parse(assessment.createdAt) }))
    .filter(({ timestamp }) => Number.isFinite(timestamp))
    .sort((a, b) => a.timestamp - b.timestamp || a.index - b.index)
    .map(({ assessment, timestamp }) => ({
      assessment,
      timestamp,
      values: Object.fromEntries(regions.map((region) => [region, regionalDegrees(assessment, region)])) as Record<Region, number | null>,
    }));
}

/** One shared, symmetric degree scale keeps regional and side changes comparable. */
export function historyAxis(sessions: readonly HistorySession[]) {
  let maximum = 0;
  for (const session of sessions) {
    for (const region of regions) maximum = Math.max(maximum, Math.abs(session.values[region] ?? 0));
  }
  const magnitude = Math.max(5, maximum);
  const power = 10 ** Math.floor(Math.log10(magnitude));
  const factor = [1, 2, 5, 10].find((step) => magnitude / power <= step) ?? 10;
  const extent = Number.isFinite(power * factor) ? power * factor : magnitude;
  return { extent, ticks: [-1, -0.5, 0, 0.5, 1].map((ratio) => ratio * extent) };
}

/** Separate runs prevent a missing session from being silently interpolated. */
export function regionalRuns(sessions: readonly HistorySession[], region: Region): number[][] {
  const runs: number[][] = [];
  let run: number[] = [];
  sessions.forEach((session, index) => {
    if (session.values[region] === null) {
      if (run.length) runs.push(run);
      run = [];
    } else run.push(index);
  });
  if (run.length) runs.push(run);
  return runs;
}

export function signedDegrees(value: number): string {
  const displayed = Math.abs(value) < 0.05 ? 0 : value;
  const number = Math.abs(displayed) >= 10000 ? displayed.toExponential(1) : displayed.toFixed(1);
  return `${displayed > 0 ? "+" : ""}${number}°`;
}

export function rotationDirection(value: number): string {
  return Math.abs(value) < 0.05 ? "Level" : value > 0 ? "Left higher" : "Right higher";
}
