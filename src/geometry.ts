import type { Manifold, ManifoldToplevel } from "manifold-3d";
import { path, strips, wells, type Kind, type Params } from "./model";

export interface Part { positions: Float32Array; indices: Uint32Array; volume: number; pieces: number }
export interface Chip { plate: Part; cover: Part; strips: Part; body: Part; liquid: Part }

const OVER = 1; // cutters stick out this far so no paper-thin skin is left behind

/** Builds every part as a closed solid. All parts sit on z = 0, ready to print. Sizes in mm. */
export function build(lib: ManifoldToplevel, kind: Kind, p: Params): Chip {
  const { Manifold: M } = lib;
  const made: Manifold[] = [];
  const keep = (m: Manifold) => (made.push(m), m);
  const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) =>
    keep(keep(M.cube([x1 - x0, y1 - y0, z1 - z0])).translate([x0, y0, z0]));
  const post = (x: number, y: number, r: number, z0: number, z1: number, sides = 64) =>
    keep(keep(M.cylinder(z1 - z0, r, r, sides)).translate([x, y, z0]));
  const slab = (h: number) => box(-p.width / 2, p.width / 2, -p.length / 2, p.length / 2, 0, h);
  const cut = (from: Manifold, tools: Manifold[]) => (tools.length ? keep(from.subtract(keep(M.union(tools)))) : from);

  const tools: Manifold[] = [], holes: Manifold[] = [];
  if (kind === "serpentine") {
    const { points, inlet, outlet } = path(p);
    const h = p.channelWidth / 2, z = p.height - p.channelDepth;
    points.slice(1).forEach(([x, y], i) => {
      const [a, b] = points[i];
      tools.push(box(Math.min(a, x) - h, Math.max(a, x) + h, Math.min(b, y) - h, Math.max(b, y) + h, z, p.height + OVER));
    });
    for (const [x, y] of [inlet, outlet]) {
      tools.push(post(x, y, p.port / 2, z, p.height + OVER));
      holes.push(post(x, y, p.port / 2, -OVER, p.cover + OVER));
    }
  } else {
    for (const [x, y] of wells(p)) tools.push(post(x, y, p.wellDiameter / 2, p.height - p.wellDepth, p.height + OVER, 96));
  }

  const solid = slab(p.height);
  const plate = cut(solid, tools);
  const liquid = keep(solid.intersect(keep(M.union(tools))));
  const cover = cut(slab(p.cover), holes);
  const at = strips(kind, p), end = p.length / 2;
  const bars = keep(M.union(at.map((x) => box(x - p.strip / 2, x + p.strip / 2, -end, end, 0, p.heater))));
  const gaps = at.map((x) => box(x - p.strip / 2, x + p.strip / 2, -end - OVER, end + OVER, -OVER, p.heater + OVER));
  const body = cut(slab(p.heater), gaps);

  const part = (m: Manifold): Part => {
    const mesh = m.getMesh();
    const n = mesh.numProp, positions = new Float32Array(mesh.numVert * 3);
    for (let i = 0; i < mesh.numVert; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = mesh.vertProperties[i * n + k];
    const split = m.decompose();
    const pieces = split.length;
    split.forEach((s) => s.delete());
    return { positions, indices: Uint32Array.from(mesh.triVerts), volume: m.volume(), pieces };
  };
  const chip = { plate: part(plate), cover: part(cover), strips: part(bars), body: part(body), liquid: part(liquid) };
  made.forEach((m) => m.delete());
  return chip;
}

export function toStl({ positions: v, indices }: Part, title: string): Uint8Array {
  const count = indices.length / 3, out = new Uint8Array(84 + count * 50), view = new DataView(out.buffer);
  out.set(new TextEncoder().encode(title).slice(0, 80));
  view.setUint32(80, count, true);
  let o = 84;
  for (let t = 0; t < indices.length; t += 3, o += 50) {
    const [a, b, c] = [indices[t] * 3, indices[t + 1] * 3, indices[t + 2] * 3];
    const u = [0, 1, 2].map((k) => v[b + k] - v[a + k]), w = [0, 1, 2].map((k) => v[c + k] - v[a + k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const l = Math.hypot(...n) || 1;
    [...n.map((x) => x / l), ...[a, b, c].flatMap((i) => [v[i], v[i + 1], v[i + 2]])].forEach((x, i) => view.setFloat32(o + i * 4, x, true));
  }
  return out;
}
