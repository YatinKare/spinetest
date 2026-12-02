import type { Region } from "./assessment";

type Vertex = { x: number; y: number; z: number };
type Face = { vertices: Vertex[]; region?: Region };
export type SpineFace = { points: string; depth: number; light: number; region?: Region };
export type SpineAnchor = { x: number; y: number; region: Region };

const faces: Face[] = [];
const anchors: (Vertex & { region: Region })[] = [];

// Original schematic geometry. The fixed sagittal profile never uses readings.
function prism(outline: readonly [number, number][], y: number, height: number, region?: Region) {
  const top = outline.map(([x, z]) => ({ x, y: y - height / 2, z }));
  const bottom = outline.map(([x, z]) => ({ x, y: y + height / 2, z }));
  faces.push({ vertices: top, region }, { vertices: [...bottom].reverse(), region });
  top.forEach((vertex, index) => {
    const next = (index + 1) % top.length;
    faces.push({ vertices: [vertex, top[next]!, bottom[next]!, bottom[index]!], region });
  });
}

for (let index = 0; index < 24; index++) {
  const y = -122 + index * 9;
  const z = 5 * Math.sin((index / 23) * Math.PI * 2);
  const region: Region | undefined = index < 7 ? undefined : index < 12 ? "upperThoracic" : index < 19 ? "mainThoracic" : "lumbar";
  const width = index < 7 ? 7.5 : 9 + (index - 7) * 0.32;
  const ring = Array.from({ length: 8 }, (_, i): [number, number] => {
    const angle = (i / 8) * Math.PI * 2;
    return [Math.cos(angle) * width, z + Math.sin(angle) * 7];
  });
  prism(ring, y, 6.5, region);
  prism([[-4, z - 3], [-width - 7, z - 10], [-3, z - 10], [0, z - 21], [3, z - 10], [width + 7, z - 10], [4, z - 3]], y + 1, 3, region);
  if (region) anchors.push({ x: 0, y, z, region });
}

// Paired iliac wings and a tapered sacrum give the model a pelvic reference.
for (const side of [-1, 1]) {
  prism([[side * 8, -2], [side * 20, -16], [side * 43, -11], [side * 46, 5], [side * 29, 13], [side * 15, 8]], 110, 22);
  prism([[side * 14, 5], [side * 29, 10], [side * 24, 22], [side * 9, 21]], 128, 8);
}
prism([[-12, -10], [12, -10], [8, 9], [-8, 9]], 104, 30);

export function projectSpine(yaw: number, pitch: number): { faces: SpineFace[]; anchors: SpineAnchor[] } {
  const transform = (v: Vertex): Vertex => {
    const x = v.x * Math.cos(yaw) + v.z * Math.sin(yaw);
    const z = -v.x * Math.sin(yaw) + v.z * Math.cos(yaw);
    return { x, y: v.y * Math.cos(pitch) - z * Math.sin(pitch), z: v.y * Math.sin(pitch) + z * Math.cos(pitch) };
  };
  const project = (v: Vertex) => {
    const scale = 500 / (500 - v.z);
    return { x: 126 + v.x * scale, y: 157 + v.y * scale };
  };
  return {
    faces: faces.map((face) => {
      const vertices = face.vertices.map(transform);
      const a = vertices[0]!, b = vertices[1]!, c = vertices[2]!;
      const u = { x: b.x - a.x, y: b.y - a.y, z: b.z - a.z };
      const v = { x: c.x - a.x, y: c.y - a.y, z: c.z - a.z };
      const normal = { x: u.y * v.z - u.z * v.y, y: u.z * v.x - u.x * v.z, z: u.x * v.y - u.y * v.x };
      const length = Math.hypot(normal.x, normal.y, normal.z) || 1;
      const light = 0.58 + 0.38 * Math.abs((-0.4 * normal.x - 0.5 * normal.y + 0.76 * normal.z) / length);
      return {
        points: vertices.map((vertex) => { const p = project(vertex); return `${p.x.toFixed(2)},${p.y.toFixed(2)}`; }).join(" "),
        depth: vertices.reduce((sum, vertex) => sum + vertex.z, 0) / vertices.length,
        light,
        region: face.region,
      };
    }).sort((a, b) => a.depth - b.depth),
    anchors: anchors.map((anchor) => ({ ...project(transform(anchor)), region: anchor.region })),
  };
}
