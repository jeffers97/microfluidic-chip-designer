import Module from "manifold-3d";
import { beforeAll, describe, expect, it } from "vitest";
import { build, toStl, type Part } from "./geometry";
import { DEFAULTS, LIMITS, KEYS, PRESETS, flowNumbers, fromHash, path, pathLength, preset, pressureDrop, problems, round, toHash, type Kind } from "./model";

let lib: Awaited<ReturnType<typeof Module>>;
beforeAll(async () => { lib = await Module(); lib.setup(); });

/** Every edge must be shared by exactly two triangles facing opposite ways. */
function closed({ indices }: Part) {
  const seen = new Map<string, number>();
  for (let t = 0; t < indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = indices[t + k], b = indices[t + ((k + 1) % 3)];
    seen.set(`${a},${b}`, (seen.get(`${a},${b}`) ?? 0) + 1);
  }
  return [...seen].every(([e, n]) => n === 1 && seen.get(e.split(",").reverse().join(",")) === 1);
}
const all = (Object.keys(PRESETS) as Kind[]).flatMap((k) => Object.keys(PRESETS[k]).map((n) => [k, n] as const));

describe("parts", () => {
  it.each(all)("%s %s: every part is closed, in one piece, and has no problems", (kind, name) => {
    const p = preset(kind, name);
    expect(problems(kind, p)).toEqual([]);
    const c = build(lib, kind, p);
    for (const part of [c.plate, c.cover, c.strips, c.body]) expect(closed(part)).toBe(true);
    expect(c.plate.pieces).toBe(1);
    expect(c.cover.pieces).toBe(1);
    const strips = kind === "serpentine" ? p.passes : p.columns;
    expect(c.strips.pieces).toBe(strips);
    expect(c.body.pieces).toBe(strips + 1);
  });
  it("wells are really hollow", () => {
    const p = preset("wells", "2 × 3"), c = build(lib, "wells", p);
    expect(c.liquid.volume).toBeCloseTo(6 * Math.PI * 4 * 1.2, 0);
    expect(c.plate.volume + c.liquid.volume).toBeCloseTo(p.width * p.length * p.height, 2);
  });
  it("the cover is open over both ports", () => {
    const p = preset("serpentine", "Standard"), c = build(lib, "serpentine", p);
    const missing = p.width * p.length * p.cover - c.cover.volume;
    expect(missing).toBeCloseTo(2 * Math.PI * 0.25 * p.cover, 2);
  });
  it("channel volume is its length times its cross-section, plus the ports", () => {
    const p = preset("serpentine", "Standard"), c = build(lib, "serpentine", p);
    const plain = pathLength(path(p).points) * p.channelWidth * p.channelDepth;
    expect(c.liquid.volume).toBeGreaterThan(plain);
    expect(c.liquid.volume - plain).toBeLessThan(0.5);
  });
  it("heater strips and body fill the plate with no overlap", () => {
    const p = preset("serpentine", "Standard"), c = build(lib, "serpentine", p);
    expect(c.strips.volume + c.body.volume).toBeCloseTo(p.width * p.length * p.heater, 1);
  });
  it("an STL has the right size", () => {
    const { plate } = build(lib, "serpentine", DEFAULTS);
    expect(toStl(plate, "x").length).toBe(84 + (plate.indices.length / 3) * 50);
  });
  it("any settings without problems give closed single plates", () => {
    let s = 5;
    const random = () => (s = (s * 16807) % 2147483647) / 2147483647;
    let good = 0;
    for (let i = 0; i < 400; i++) {
      const p = { ...DEFAULTS };
      for (const k of KEYS) p[k] = round(k, LIMITS[k].min + random() * (LIMITS[k].max - LIMITS[k].min));
      const kind: Kind = i % 2 ? "wells" : "serpentine";
      if (problems(kind, p).length) continue;
      good++;
      const c = build(lib, kind, p);
      expect([c.plate.pieces, c.cover.pieces]).toEqual([1, 1]);
      expect([c.plate, c.cover, c.strips, c.body].every(closed)).toBe(true);
      expect(c.liquid.volume).toBeGreaterThan(0);
    }
    expect(good).toBeGreaterThan(10);
  });
});

describe("flow", () => {
  it("matches the known result for a square channel", () => {
    // Square duct: pressure = 28.454 μ L Q / a⁴
    const a = 0.5e-3, q = (10e-9) / 60;
    expect(pressureDrop(0.5, 0.5, 100, 10) * 1000).toBeCloseTo((28.454 * 1e-3 * 0.1 * q) / a ** 4, 2);
  });
  it("matches two flat plates when the channel is very wide", () => {
    const q = (10e-9) / 60;
    expect((pressureDrop(100, 0.1, 100, 10) * 1000) / ((12 * 1e-3 * 0.1 * q) / (0.1 * 1e-12))).toBeCloseTo(1, 2);
  });
  it("gives speed, Reynolds number and fill time", () => {
    const f = flowNumbers({ ...DEFAULTS, flow: 4.8 }, 40);
    expect(f.velocity).toBeCloseTo(1);
    expect(f.reynolds).toBeCloseTo((2 * 0.4 * 0.2) / 0.6);
    expect(f.fill).toBeCloseTo(500);
  });
});

describe("settings", () => {
  it("catches designs that can't be made", () => {
    const has = (kind: Kind, change: object) => problems(kind, { ...preset(kind, Object.keys(PRESETS[kind])[0]), ...change }).length > 0;
    expect(has("serpentine", { passes: 20, wall: 2 })).toBe(true);
    expect(has("serpentine", { channelDepth: 1 })).toBe(true);
    expect(has("serpentine", { passes: 2 })).toBe(true);
    expect(has("wells", { wellDepth: 2 })).toBe(true);
    expect(has("wells", { pitch: 4 })).toBe(true);
    expect(has("serpentine", { strip: 1 })).toBe(true);
  });
  it("survives a trip through a share link, and ignores bad ones", () => {
    const p = preset("wells", "4 × 4");
    expect(fromHash("#" + toHash("wells", p))).toEqual({ kind: "wells", params: p });
    expect(fromHash("#type=other")).toBeNull();
    expect(fromHash("#type=wells&width=9999&rows=x")!.params).toMatchObject({ width: 50, rows: DEFAULTS.rows });
  });
});
