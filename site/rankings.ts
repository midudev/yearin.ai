import { flagAt, flagLine } from "./flags.ts";
import { grid, regions } from "./world.ts";
import { MAP_CELL, MAP_HEIGHT, MAP_WIDTH, recapYear } from "./rankings-options.ts";
import { compact, countryName, duration, int, money, escHTML as esc } from "../src/shared/format.ts";
import { PUBLIC_AGENTS } from "../src/shared/known.ts";
import { ACHIEVEMENTS } from "../src/shared/archetypes.ts";
import { agentMark, markHTML } from "../src/shared/logos.ts";
import type { Metric } from "../src/shared/rankings.ts";
import { archetypeAccent, iconPixels } from "../src/video/icons.ts";

type Cell = { id: string; people: number; total: number };
type Country = { id: string; total: number; mean: number };
type Board = {
  people: number;
  tokens: number;
  averages: Partial<Record<Metric, number>>;
  medianTokens: number;
  winners: Record<string, string>;
  /** with real participants */
  places: number;
  countries: Country[];
  agents: Cell[];
  pairs: { a: string; b: string; people: number }[];
  titles: { id: string; people: number }[];
};

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;
const name = (id: string) => PUBLIC_AGENTS.get(id) ?? "Other";
const logo = (id: string, size: number) => markHTML(agentMark(id, name(id)), size);
// The map and the bars use each agent's brand color. These have a white logo, or a color another agent already has.
const OWN: Record<string, string> = {
  opencode: "#ff82c6", copilot: "#f6d364", cursor: "#88e6b6", grok: "#b2bcbf", pi: "#9fd470", droid: "#3ad7ac", goose: "#b99aff",
  cline: "#fec1b0", roo: "#ec9fff", gemini: "#46deff", kimi: "#c2f542", openclaw: "#ce5e98",
};
const tint = (id?: string) => (id ? OWN[id] ?? agentMark(id, name(id)).color : "#34343c");

// the CLI links here with the year of the recap
const asked = Number(new URLSearchParams(location.search).get("year"));
const year = asked >= 2024 && asked <= recapYear() ? asked : recapYear();
for (const e of document.querySelectorAll(".year")) e.textContent = String(year);

const canvas = document.querySelector("canvas")!, c = canvas.getContext("2d")!;
canvas.width = MAP_WIDTH;
canvas.height = MAP_HEIGHT;
const cells = grid.map((row) => Array.from(row, (ch) => regions[ch.charCodeAt(0) - 256] || ""));
let winners: Board["winners"] = {};
let tokens = new Map<string, string>();
let hovered = "";
let blend = 0;
function map() {
  c.clearRect(0, 0, canvas.width, canvas.height);
  cells.forEach((row, y) => row.forEach((id, x) => {
    if (!id) return;
    const w = winners[id];
    const px = x * MAP_CELL, py = y * MAP_CELL, sz = MAP_CELL - 1;
    if (id === hovered) {
      c.fillStyle = "#fff";
      c.fillRect(px, py, sz, sz);
    } else if (w && blend >= 1) {
      c.fillStyle = tint(w);
      c.fillRect(px, py, sz, sz);
    } else {
      c.fillStyle = "#34343c";
      c.fillRect(px, py, sz, sz);
      if (w && blend > 0) {
        c.globalAlpha = blend;
        c.fillStyle = tint(w);
        c.fillRect(px, py, sz, sz);
        c.globalAlpha = 1;
      }
    }
  }));
  const lead = winners[hovered];
  $("#hint").innerHTML = !hovered ? "Point at a country to see its leading agent."
    : `<b>${esc(countryName(hovered))}</b>${lead ? `${logo(lead, 16)}${esc(name(lead))}${tokens.get(hovered) ? ` <small>${tokens.get(hovered)} tokens</small>` : ""}` : "Nobody has shared yet"}`;
}
function revealMap() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    blend = 1;
    map();
    return;
  }
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / 420);
    blend = 1 - (1 - t) ** 3;
    map();
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
canvas.onpointermove = canvas.onpointerdown = (e) => {
  const box = canvas.getBoundingClientRect();
  const id = cells[Math.floor((e.clientY - box.top) * cells.length / box.height)]?.[Math.floor((e.clientX - box.left) * cells[0].length / box.width)] || "";
  if (id === hovered) return;
  hovered = id;
  map();
};
// a tap keeps the country it picked
canvas.onpointerleave = (e) => {
  if (e.pointerType !== "mouse") return;
  hovered = "";
  map();
};

/** A country in the map's own pixels and its flag's colors: only its largest landmass, or far islands would shrink it to nothing.
    The smallest ones, a few pixels on the map, are drawn as their flag. */
function shape(id: string) {
  const rest = new Set(cells.flatMap((row, y) => row.flatMap((v, x) => (v === id ? [y * 1000 + x] : []))));
  let at: number[][] = [];
  for (const start of rest) {
    const land = [start];
    rest.delete(start);
    for (const p of land) for (const step of [-1001, -1000, -999, -1, 1, 999, 1000, 1001]) if (rest.delete(p + step)) land.push(p + step);
    if (land.length > at.length) at = land.map((p) => [p % 1000, Math.floor(p / 1000)]);
  }
  if (at.length < 8) at = Array.from({ length: 24 }, (_, i) => [i % 6, Math.floor(i / 6)]);
  const xs = at.map((p) => p[0]), ys = at.map((p) => p[1]);
  const left = Math.min(...xs), top = Math.min(...ys), w = Math.max(...xs) - left + 1, h = Math.max(...ys) - top + 1;
  const size = Math.max(w, h, 3), dot = size > 12 ? 1 : 0.84;
  return `<svg viewBox="${left - (size - w) / 2} ${top - (size - h) / 2} ${size} ${size}" aria-hidden="true">${at.map(([x, y]) => `<rect x="${x}" y="${y}" width="${dot}" height="${dot}" fill="${flagAt(id, (x - left + 0.5) / w, (y - top + 0.5) / h)}"/>`).join("")}</svg>`;
}
function personality(id: string, color: string) {
  const { w, h, px } = iconPixels(id, color);
  return `<svg viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" aria-hidden="true">${px.map((p) => `<rect x="${p.x}" y="${p.y}" width="1" height="1" fill="${p.color}"/>`).join("")}</svg>`;
}

interface Row {
  mark: string;
  name: string;
  note?: string;
  /** how much of the bar it fills, 0 to 1 */
  fill: number;
  show: string;
  /** of the bar: one, or several in equal parts */
  color: string | string[];
}
function list(id: string, rows: Row[]) {
  $(`#${id} .list`).innerHTML = rows.map((r, i) => {
    const cls = i === 0 ? (r.note ? "lead has-note" : "lead") : "";
    const rank = i === 0 ? "" : `<span class="rank px">${i + 1}</span>`;
    const note = r.note ? `<small>${esc(r.note)}</small>` : "";
    return `<li${cls ? ` class="${cls}"` : ""} style="--i:${i}">${rank}<span class="mark">${r.mark}</span><span class="name">${esc(r.name)}</span>${note}<strong class="px">${esc(r.show)}</strong><i style="--w:${100 * r.fill}%;--c:${[r.color].flat().map((c, j, all) => `${c} 0 ${(100 * (j + 1)) / all.length}%`)}"></i></li>`;
  }).join("") || '<li class="empty">Nothing here yet.</li>';
}
const FACTS: [Metric, string, (n: number) => string][] = [
  ["prompts", "Prompts", compact],
  ["lines", "Lines written", compact],
  ["cost", "API value", money],
  ["activeDays", "Active days", int],
  ["streak", "Best streak", (n) => int(n) + " days"],
  ["marathon", "Longest session", (n) => duration(n * 60000)],
  ["agents", "Agents used", (n) => n.toFixed(1)],
  ["polite", "Polite prompts", (n) => n.toFixed(1) + "%"],
  ["rage", "Sweary prompts", (n) => n.toFixed(1) + "%"],
];

function show(d: Board) {
  const share = (people: number) => ({ fill: people / d.people, show: people / d.people < 0.01 ? "<1%" : Math.round((100 * people) / d.people) + "%" });
  winners = d.winners;
  tokens = new Map(d.countries.map((x) => [x.id, compact(x.total)]));
  const led = new Map<string, number>();
  for (const id of Object.values(winners)) led.set(id, (led.get(id) ?? 0) + 1);
  const places = Object.keys(winners);
  $("#status").innerHTML = d.people
    ? `<b>${int(d.people)}</b> people in <b>${d.places}</b> countries used <b>${compact(d.tokens)}</b> tokens.`
    : `The ${year} rankings are just starting. Run <a class="px" href="/">npx yearin.ai</a> to join.`;
  $("#legend").innerHTML = [...led].sort((a, b) => b[1] - a[1])
    .map(([id, n]) => `<span><i style="background:${tint(id)}"></i>${logo(id, 16)}${esc(name(id))} <small>${n}</small></span>`).join("");
  canvas.setAttribute("aria-label", "Leading agent by country. " + places.map((id) => `${countryName(id)}: ${name(winners[id])}`).join(", "));
  revealMap();

  list("agents", d.agents.slice(0, 7).map((a) => ({
    mark: logo(a.id, 24), name: name(a.id), note: a.total ? compact(a.total) + " tokens" : "", ...share(a.people), color: tint(a.id),
  })));

  const mean = d.averages;
  $("#tokens").textContent = mean.tokens ? compact(mean.tokens) : "—";
  $("#median").textContent = d.medianTokens ? `Half of people used less than ${compact(d.medianTokens)}.` : "";
  $("#facts").innerHTML = FACTS.map(([m, label, format], i) => `<div style="--i:${i}"><dt>${label}</dt><dd class="px">${mean[m] === undefined ? "—" : format(mean[m])}</dd></div>`).join("");

  const countries = d.countries.slice().sort((a, b) => b.total - a.total);
  list("countries", countries.slice(0, 10).map((x) => ({
    mark: shape(x.id), name: countryName(x.id), note: compact(x.mean) + " per person", fill: x.total / countries[0].total, show: compact(x.total), color: flagLine(x.id),
  })));
  list("titles", d.titles.slice(0, 10).map((t) => ({
    mark: personality(t.id, archetypeAccent(t.id)), name: ACHIEVEMENTS.find(([id]) => id === t.id)?.[1] ?? t.id, ...share(t.people), color: archetypeAccent(t.id),
  })));
  list("pairs", d.pairs.slice(0, 10).map((p) => ({
    mark: logo(p.a, 24) + logo(p.b, 24), name: `${name(p.a)} + ${name(p.b)}`, ...share(p.people), color: [tint(p.a), tint(p.b)],
  })));
  $("main").classList.add("loaded");
}

map();
try {
  const res = await fetch("/api/v1/rankings?year=" + year);
  if (!res.ok) throw new Error(String(res.status));
  show(await res.json());
} catch {
  $("#status").textContent = "The rankings didn't load. Reload the page to try again.";
}
