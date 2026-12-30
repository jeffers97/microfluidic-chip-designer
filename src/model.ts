export type Kind = "serpentine" | "wells";

export const LIMITS = {
  width: { name: "Width", min: 10, max: 50, step: 0.1, unit: "mm" },
  length: { name: "Length", min: 20, max: 100, step: 0.1, unit: "mm" },
  height: { name: "Plate height", min: 0.6, max: 6, step: 0.1, unit: "mm" },
  cover: { name: "Cover thickness", min: 0.2, max: 3, step: 0.1, unit: "mm" },
  channelWidth: { name: "Channel width", min: 0.15, max: 1.5, step: 0.05, unit: "mm" },
  channelDepth: { name: "Channel depth", min: 0.1, max: 1, step: 0.05, unit: "mm" },
  wall: { name: "Wall between", min: 0.3, max: 2, step: 0.05, unit: "mm" },
  passes: { name: "Passes", min: 2, max: 20, step: 1, unit: "" },
  port: { name: "Port diameter", min: 0.5, max: 3, step: 0.1, unit: "mm" },
  columns: { name: "Columns", min: 1, max: 4, step: 1, unit: "" },
  rows: { name: "Rows", min: 1, max: 6, step: 1, unit: "" },
  wellDiameter: { name: "Well diameter", min: 1.5, max: 8, step: 0.5, unit: "mm" },
  wellDepth: { name: "Well depth", min: 0.3, max: 3, step: 0.1, unit: "mm" },
  pitch: { name: "Center to center", min: 3, max: 14, step: 0.5, unit: "mm" },
  heater: { name: "Plate thickness", min: 0.6, max: 3, step: 0.1, unit: "mm" },
  strip: { name: "Strip width", min: 0.3, max: 6, step: 0.1, unit: "mm" },
  flow: { name: "Flow rate", min: 0.1, max: 50, step: 0.1, unit: "µL/min" },
} as const;
export type Key = keyof typeof LIMITS;
export type Params = Record<Key, number>;
export const KEYS = Object.keys(LIMITS) as Key[];

export const DEFAULTS: Params = {
  width: 25.4, length: 76.2, height: 1.2, cover: 0.4,
  channelWidth: 0.4, channelDepth: 0.2, wall: 0.6, passes: 8, port: 1,
  columns: 2, rows: 3, wellDiameter: 4, wellDepth: 1.2, pitch: 7,
  heater: 1.2, strip: 0.5, flow: 5,
};

export const PRESETS: Record<Kind, Record<string, Partial<Params>>> = {
  serpentine: {
    Standard: {},
    Narrow: { channelWidth: 0.2, channelDepth: 0.15, wall: 0.6, passes: 12, port: 0.8, strip: 0.4 },
    "Wide mixer": { channelWidth: 0.8, channelDepth: 0.4, wall: 1, passes: 5, port: 1.5, strip: 0.8 },
    "Long path": { channelWidth: 0.3, channelDepth: 0.25, wall: 0.5, passes: 16, height: 1.5, strip: 0.4 },
  },
  wells: {
    "2 × 3": { height: 2, strip: 2.4 },
    "3 × 4": { columns: 3, rows: 4, wellDiameter: 3, wellDepth: 1, pitch: 6, height: 2, strip: 1.8 },
    "1 × 6": { width: 15, columns: 1, rows: 6, wellDiameter: 5, wellDepth: 1.5, pitch: 10, height: 2.5, strip: 3 },
    "4 × 4": { width: 40, columns: 4, rows: 4, wellDiameter: 3.5, wellDepth: 1.2, pitch: 7.5, height: 2, strip: 2.1 },
  },
};
export const preset = (kind: Kind, name: string): Params => ({ ...DEFAULTS, ...PRESETS[kind][name] });

export const round = (key: Key, v: number) => {
  const { min, max, step } = LIMITS[key];
  return Math.min(max, Math.max(min, +(Math.round(v / step) * step).toFixed(3)));
};

const EDGE = 2; // solid rim around ports, in mm
const LEAD = 1.5; // straight run between a port and the first turn
const FLOOR = 0.3; // thinnest floor allowed under a channel or well

/** Where the channel runs: x across the chip, y along it, both from the middle. */
export function path(p: Params) {
  const pitch = p.channelWidth + p.wall;
  const xs = Array.from({ length: p.passes }, (_, i) => (i - (p.passes - 1) / 2) * pitch);
  const portY = p.length / 2 - EDGE - p.port / 2;
  const turnY = portY - p.port / 2 - LEAD;
  const points: [number, number][] = [[xs[0], -portY]];
  xs.forEach((x, i) => {
    const up = i % 2 === 0;
    if (i > 0) points.push([x, up ? -turnY : turnY]);
    if (i < p.passes - 1) points.push([x, up ? turnY : -turnY]);
  });
  const last = p.passes - 1;
  points.push([xs[last], last % 2 === 0 ? portY : -portY]);
  return { points, xs, inlet: points[0], outlet: points[points.length - 1] };
}

export const pathLength = (points: [number, number][]) =>
  points.slice(1).reduce((s, [x, y], i) => s + Math.hypot(x - points[i][0], y - points[i][1]), 0);

export function wells(p: Params): [number, number][] {
  const out: [number, number][] = [];
  for (let r = 0; r < p.rows; r++) for (let c = 0; c < p.columns; c++) out.push([(c - (p.columns - 1) / 2) * p.pitch, (r - (p.rows - 1) / 2) * p.pitch]);
  return out;
}

/** Middle of each heater strip: one under every channel pass, or under every column of wells. */
export const strips = (kind: Kind, p: Params) =>
  kind === "serpentine" ? path(p).xs : Array.from({ length: p.columns }, (_, c) => (c - (p.columns - 1) / 2) * p.pitch);

/** Pressure to push water through a rectangular channel, in kPa (laminar flow, 20 °C). */
export function pressureDrop(width: number, depth: number, length: number, flow: number) {
  const w = Math.max(width, depth), h = Math.min(width, depth);
  let sum = 0;
  for (let n = 1; n < 40; n += 2) sum += Math.tanh((n * Math.PI * w) / (2 * h)) / n ** 5;
  const shape = 1 - ((192 * h) / (Math.PI ** 5 * w)) * sum;
  const q = (flow * 1e-9) / 60;
  return (12 * 1.0e-3 * length * 1e-3 * q) / (w * 1e-3 * (h * 1e-3) ** 3 * shape) / 1000;
}

export function flowNumbers(p: Params, volume: number) {
  const area = p.channelWidth * p.channelDepth;
  const velocity = p.flow / 60 / area; // mm/s
  const across = (2 * area) / (p.channelWidth + p.channelDepth); // hydraulic diameter, mm
  return {
    velocity,
    reynolds: velocity * across, // water at 20 °C is 1 mm²/s
    fill: volume / (p.flow / 60),
    pressure: pressureDrop(p.channelWidth, p.channelDepth, pathLength(path(p).points), p.flow),
  };
}

/** Everything that stops the parts from being made, in plain words, with the settings to change. */
export function problems(kind: Kind, p: Params): { text: string; keys: Key[] }[] {
  const out: { text: string; keys: Key[] }[] = [];
  const add = (bad: boolean, text: string, ...keys: Key[]) => { if (bad) out.push({ text, keys }); };
  const e = 1e-6;
  const at = strips(kind, p);
  if (kind === "serpentine") {
    const total = p.passes * p.channelWidth + (p.passes - 1) * p.wall;
    add(total > p.width - 2 + e, "The channels are wider than the chip. Use fewer passes or a wider chip.", "passes", "width");
    add(p.channelDepth > p.height - FLOOR + e, `Leave at least ${FLOOR} mm of floor under the channel. Raise the plate height.`, "channelDepth", "height");
    const { inlet, outlet } = path(p);
    add(Math.abs(inlet[1] - outlet[1]) < e && Math.abs(inlet[0] - outlet[0]) < p.port + 0.5 - e, "The two ports are too close together. Use smaller ports, or an odd number of passes to put them at opposite ends.", "port", "passes");
    add(Math.abs(inlet[0]) + p.port / 2 > p.width / 2 - 1 + e, "The ports are too close to the side of the chip.", "port", "width");
  } else {
    add((p.columns - 1) * p.pitch + p.wellDiameter > p.width - 2 + e, "The wells don't fit across the chip. Use fewer columns or a wider chip.", "columns", "width");
    add((p.rows - 1) * p.pitch + p.wellDiameter > p.length - 2 + e, "The wells don't fit along the chip. Use fewer rows or a longer chip.", "rows", "length");
    add((p.rows > 1 || p.columns > 1) && p.pitch < p.wellDiameter + 0.4 - e, "The wells run into each other. Space them out or make them smaller.", "pitch", "wellDiameter");
    add(p.wellDepth > p.height - FLOOR + e, `Leave at least ${FLOOR} mm of floor under the wells. Raise the plate height.`, "wellDepth", "height");
  }
  add(at.length > 1 && p.strip > at[1] - at[0] - 0.3 + e, "The heater strips would touch each other. Make them narrower.", "strip");
  add(Math.abs(at[0]) + p.strip / 2 > p.width / 2 - 0.5 + e, "The heater strips are too close to the side.", "strip", "width");
  return out;
}

// --- Share links ---
export const toHash = (kind: Kind, p: Params) => new URLSearchParams({ type: kind, ...Object.fromEntries(KEYS.map((k) => [k, String(p[k])])) }).toString();
export function fromHash(hash: string): { kind: Kind; params: Params } | null {
  const q = new URLSearchParams(hash.replace(/^#/, ""));
  const kind = q.get("type");
  if (kind !== "serpentine" && kind !== "wells") return null;
  const params = { ...DEFAULTS };
  for (const k of KEYS) {
    const raw = q.get(k), v = Number(raw);
    if (raw && Number.isFinite(v)) params[k] = round(k, v);
  }
  return { kind, params };
}
