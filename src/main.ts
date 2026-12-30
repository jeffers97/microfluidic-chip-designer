import Module from "manifold-3d";
import wasm from "manifold-3d/manifold.wasm?url";
import { zipSync } from "fflate";
import { build, toStl, type Chip } from "./geometry";
import { DEFAULTS, LIMITS, PRESETS, flowNumbers, fromHash, path, pathLength, preset, problems, round, toHash, type Key, type Kind, type Params } from "./model";
import { Viewer, type Layer, type View } from "./viewer";
import "./style.css";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const button = (parent: string, text: string, act: () => void) => {
  const b = Object.assign(document.createElement("button"), { type: "button", textContent: text });
  b.addEventListener("click", act);
  $(parent).append(b);
  return b;
};

let kind: Kind = "serpentine";
let params: Params = { ...DEFAULTS };
const SAVED = "ufluidic";
const read = () => { try { return localStorage.getItem(SAVED) ?? ""; } catch { return ""; } };
const start = fromHash(location.hash) ?? fromHash(read());
if (start) ({ kind, params } = start);

let toastTimer = 0;
function toast(text: string) {
  $("toast").textContent = text;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => ($("toast").hidden = true), 2400);
}

// --- Undo ---
let past: string[] = [toHash(kind, params)], spot = 0;
function remember() {
  const now = toHash(kind, params);
  if (now === past[spot]) return;
  past = [...past.slice(0, spot + 1), now].slice(-100);
  spot = past.length - 1;
}
function step(by: number) {
  if (!past[spot + by]) return;
  spot += by;
  ({ kind, params } = fromHash(past[spot])!);
  update();
}
$("undo").addEventListener("click", () => step(-1));
$("redo").addEventListener("click", () => step(1));

// --- Settings ---
const rows = new Map<Key, { row: HTMLElement; range: HTMLInputElement; number: HTMLInputElement }>();
document.querySelectorAll<HTMLElement>("[data-group]").forEach((group) => {
  for (const key of group.dataset.group!.split(" ") as Key[]) {
    const { name, min, max, step: by, unit } = LIMITS[key];
    const row = document.createElement("div");
    row.className = "row";
    row.innerHTML = `<label for="${key}">${name}</label><input id="${key}" type="number" inputmode="decimal" min="${min}" max="${max}" step="${by}" /><span>${unit}</span><input type="range" aria-label="${name}" min="${min}" max="${max}" step="${by}" />`;
    const [number, range] = row.querySelectorAll("input");
    range.addEventListener("input", () => { params = { ...params, [key]: round(key, +range.value) }; update(); });
    range.addEventListener("change", () => { remember(); update(); });
    number.addEventListener("change", () => {
      if (number.value !== "" && Number.isFinite(+number.value)) params = { ...params, [key]: round(key, +number.value) };
      remember();
      update();
    });
    rows.set(key, { row, range, number });
    group.append(row);
  }
});

function choose(next: Kind, name: string) {
  const { flow } = params;
  kind = next;
  params = { ...preset(next, name), flow };
  remember();
  update();
}
document.querySelectorAll<HTMLButtonElement>("[data-kind]").forEach((b) => b.addEventListener("click", () => {
  const next = b.dataset.kind as Kind;
  if (next !== kind) choose(next, Object.keys(PRESETS[next])[0]);
}));

// --- Parts ---
const PARTS: [Layer, string][] = [["cover", "Cover"], ["plate", "Plate"], ["strips", "Heater strips"], ["body", "Heater body"]];
const FILES: Record<Layer, string> = { cover: "cover", plate: "channel-plate", strips: "heater-strips-conductive", body: "heater-body-insulating" };
const file = (id: Layer) => `${kind === "wells" && id === "plate" ? "well-plate" : FILES[id]}.stl`;
function save(data: Uint8Array | Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data as BlobPart]));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
let chip: Chip | null = null;
const exports = [$<HTMLButtonElement>("zip")];
$("zip").addEventListener("click", () => {
  if (chip) save(zipSync(Object.fromEntries(PARTS.map(([id]) => [file(id), toStl(chip![id], `uFluidic ${id}`)]))), `${kind}-chip.zip`);
});
for (const [id, name] of PARTS) exports.push(button("downloads", name, () => { if (chip) save(toStl(chip[id], `uFluidic ${id}`), file(id)); }));

const viewer = new Viewer($("view"));
const layerButtons = PARTS.map(([id, name]) => {
  const b = button("layers", name, () => b.setAttribute("aria-pressed", String(viewer.toggle(id))));
  b.setAttribute("aria-pressed", "true");
  return b;
});
for (const v of ["Angle", "Top", "Front"] as View[]) button("cameras", v, () => viewer.look(v));
button("cameras", "Picture", async () => save(await viewer.picture(), `${kind}-chip.png`));
$("apart").addEventListener("input", () => viewer.setApart(+$<HTMLInputElement>("apart").value));

$("share").addEventListener("click", async () => {
  history.replaceState(null, "", "#" + toHash(kind, params));
  try { await navigator.clipboard.writeText(location.href); toast("Link copied"); }
  catch { toast("The link is in the address bar"); }
});

addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type === "number") return;
  const k = e.key.toLowerCase();
  if (e.metaKey || e.ctrlKey) {
    if (k === "z") { e.preventDefault(); step(e.shiftKey ? 1 : -1); }
    else if (k === "y") { e.preventDefault(); step(1); }
    return;
  }
  if (e.altKey) return;
  const views: Record<string, View> = { a: "Angle", t: "Top", f: "Front" };
  if (views[k]) viewer.look(views[k]);
  else layerButtons[Number(k) - 1]?.click();
});

// --- Numbers ---
const list = (id: string, items: [string, string][]) => $(id).replaceChildren(...items.flatMap(([k, v]) => [Object.assign(document.createElement("dt"), { textContent: k }), Object.assign(document.createElement("dd"), { textContent: v })]));
const neat = (v: number, unit: string) => `${v.toLocaleString("en-US", { maximumSignificantDigits: 3 })} ${unit}`.trim();
const time = (s: number) => (s < 90 ? neat(s, "s") : s < 5400 ? neat(s / 60, "min") : neat(s / 3600, "h"));

let lib: Awaited<ReturnType<typeof Module>> | null = null;
function update() {
  const issues = problems(kind, params), bad = new Set(issues.flatMap((i) => i.keys));
  for (const [key, { row, range, number }] of rows) {
    range.value = number.value = String(params[key]);
    row.classList.toggle("bad", bad.has(key));
  }
  document.querySelectorAll<HTMLElement>("[data-only]").forEach((s) => (s.hidden = s.dataset.only !== kind));
  document.querySelectorAll<HTMLElement>("[data-kind]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.kind === kind)));
  $("presets").replaceChildren();
  for (const name of Object.keys(PRESETS[kind])) {
    const same = toHash(kind, { ...preset(kind, name), flow: params.flow }) === toHash(kind, params);
    button("presets", name, () => choose(kind, name)).setAttribute("aria-pressed", String(same));
  }
  $("problems").replaceChildren(...issues.map((i) => Object.assign(document.createElement("p"), { textContent: i.text })));
  $("heater-note").textContent = kind === "serpentine" ? "One conductive strip runs under each pass of the channel." : "One conductive strip runs under each column of wells.";
  $<HTMLButtonElement>("undo").disabled = spot === 0;
  $<HTMLButtonElement>("redo").disabled = spot === past.length - 1;
  try { localStorage.setItem(SAVED, toHash(kind, params)); } catch { /* private window */ }
  if (location.hash) history.replaceState(null, "", "#" + toHash(kind, params));

  // A design with problems keeps the last good model on screen and can't be downloaded.
  exports.forEach((b) => (b.disabled = !lib || issues.length > 0));
  if (!lib || issues.length) return;
  chip = build(lib, kind, params);
  viewer.show(chip, params);
  const f = flowNumbers(params, chip.liquid.volume);
  list("flow", [["Speed", neat(f.velocity, "mm/s")], ["Time to fill", time(f.fill)], ["Pressure needed", neat(f.pressure, "kPa")], ["Reynolds number", `${neat(f.reynolds, "")}${f.reynolds < 2000 ? " (smooth)" : " (turbulent)"}`]]);
  const floor = params.height - (kind === "serpentine" ? params.channelDepth : params.wellDepth);
  list("sizes", [
    ...(kind === "serpentine"
      ? [["Channel length", neat(pathLength(path(params).points), "mm")], ["Holds", neat(chip.liquid.volume, "µL")]]
      : [["Each well holds", neat(chip.liquid.volume / (params.rows * params.columns), "µL")], ["All wells", neat(chip.liquid.volume, "µL")]]) as [string, string][],
    ["Floor underneath", neat(floor, "mm")],
    ["Stack height", neat(params.heater + params.height + params.cover, "mm")],
  ]);
}

update();
Module({ locateFile: () => wasm }).then((m) => { m.setup(); lib = m; $("loading").hidden = true; update(); }, () => { $("loading").textContent = "The 3D engine didn't load. Try refreshing the page."; });
