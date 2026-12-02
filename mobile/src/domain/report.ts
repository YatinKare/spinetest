import {
  type Assessment,
  metricLabels,
  regionLabels,
  regions,
  isComplete,
} from "./assessment";

export const formatPercent = (value: number, signed = false) =>
  `${signed && value > 0 ? "+" : ""}${value.toFixed(1)}%`;
export function reportHtml(assessment: Assessment): string {
  const rows = (Object.keys(metricLabels) as (keyof typeof metricLabels)[])
    .map(
      (key) =>
        `<tr><td>${metricLabels[key]}</td><td>${formatPercent(assessment.photo.metrics[key], key === "lowerBackOffset" || key === "scapulaHeightGap")}</td></tr>`,
    )
    .join("");
  const rotation = regions
    .map(
      (region) =>
        `<tr><td>${regionLabels[region]}</td><td>${assessment.rotation[region] ? `${assessment.rotation[region]!.degrees.toFixed(1)}°` : "Not recorded"}</td></tr>`,
    )
    .join("");
  const p = assessment.photo.points;
  const minX = Math.min(...p.map((point) => point.x)),
    maxX = Math.max(...p.map((point) => point.x));
  const scale = Math.min(
    280 / Math.max(1, maxX - minX),
    200 / (p[2].y - p[0].y),
  );
  const mapped = p.map((point) => ({
    x: 180 + (point.x - (minX + maxX) / 2) * scale,
    y: 25 + (point.y - p[0].y) * scale,
  }));
  const date =
    new Date(assessment.createdAt)
      .toISOString()
      .replace("T", " ")
      .slice(0, 16) + " UTC";
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>
    @page{margin:42px}body{font-family:-apple-system,Helvetica,Arial,sans-serif;color:#18233b;font-size:12px;line-height:1.5}h1{font-size:28px;margin:4px 0}h2{font-size:17px;margin:22px 0 8px}.brand{font-weight:700;color:#315efb;letter-spacing:1px}.muted{color:#65738c}.status{padding:10px 14px;background:#edf2ff;border-radius:8px}table{width:100%;border-collapse:collapse}td{padding:8px;border-bottom:1px solid #e3e9f3}td:last-child{text-align:right;font-weight:600}svg{display:block;margin:0 auto}.note{margin-top:22px;border-top:1px solid #e3e9f3;padding-top:12px;font-size:10px}section{break-inside:avoid}
    </style></head><body><div class="brand">SPINECARE BIOLAB</div><h1>Assessment report</h1><p class="muted">${date}</p><p class="status">${isComplete(assessment) ? "Standing photo and three trunk-rotation readings recorded" : "Standing photo recorded · trunk rotation incomplete"}</p>
    <section><h2>Standing alignment</h2><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 250" width="360" height="215"><line x1="${mapped[0]!.x}" y1="${mapped[0]!.y}" x2="${mapped[2]!.x}" y2="${mapped[2]!.y}" stroke="#8493af" stroke-width="2" stroke-dasharray="5 5"/><polyline points="${mapped
      .slice(0, 3)
      .map((point) => `${point.x},${point.y}`)
      .join(
        " ",
      )}" fill="none" stroke="#315efb" stroke-width="2"/><line x1="${mapped[3]!.x}" y1="${mapped[3]!.y}" x2="${mapped[4]!.x}" y2="${mapped[4]!.y}" stroke="#a6b9ef" stroke-width="2"/>${mapped.map((point, i) => `<circle cx="${point.x}" cy="${point.y}" r="5" fill="#315efb"/><text x="${point.x + 9}" y="${point.y + 4}" font-size="11" fill="#18233b">${i + 1}</text>`).join("")}</svg><p class="muted">1 Neck · 2 Mid-back · 3 Lower back · 4 Left shoulder blade · 5 Right shoulder blade</p><table>${rows}</table><p class="muted">All photo distances are percentages of the neck-to-lower-back reference length. Positive horizontal offset is to the person’s right. Positive height gap means the left shoulder-blade mark is higher. These are descriptive 2D observations, not clinical angles.</p></section>
    <section><h2>Trunk rotation</h2><table>${rotation}</table><p class="muted">Separate phone-inclinometer readings in degrees. Positive values indicate the person’s left side is higher. Phone placement, calibration and body position affect results. No Cobb angle is estimated.</p></section>
    <p class="note">This report records local observations. It does not diagnose scoliosis or replace an examination by a qualified clinician. No clinical severity classification is assigned.</p></body></html>`;
}
