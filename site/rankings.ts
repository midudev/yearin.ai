import { cells, fetchRankings, list, logo, name, share, showTopLists, tint, type Board } from "./ranking-lists.ts";
import { MAP_CELL, MAP_HEIGHT, MAP_WIDTH, recapYear } from "./rankings-options.ts";
import { compact, countryName, duration, int, money, escHTML as esc } from "../src/shared/format.ts";
import { ACHIEVEMENTS } from "../src/shared/archetypes.ts";
import type { Metric } from "../src/shared/rankings.ts";
import { archetypeAccent, iconPixels } from "../src/video/icons.ts";

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)!;

// the CLI links here with the year of the recap
const asked = Number(new URLSearchParams(location.search).get("year"));
const year = asked >= 2024 && asked <= recapYear() ? asked : recapYear();
for (const e of document.querySelectorAll(".year")) e.textContent = String(year);

const canvas = document.querySelector("canvas")!, c = canvas.getContext("2d")!;
canvas.width = MAP_WIDTH;
canvas.height = MAP_HEIGHT;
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

function personality(id: string, color: string) {
  const { w, h, px } = iconPixels(id, color);
  return `<svg viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges" aria-hidden="true">${px.map((p) => `<rect x="${p.x}" y="${p.y}" width="1" height="1" fill="${p.color}"/>`).join("")}</svg>`;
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

  showTopLists(d, 7, 10);

  const mean = d.averages;
  $("#tokens").textContent = mean.tokens ? compact(mean.tokens) : "—";
  $("#median").textContent = d.medianTokens ? `Half of people used less than ${compact(d.medianTokens)}.` : "";
  $("#facts").innerHTML = FACTS.map(([m, label, format], i) => `<div style="--i:${i}"><dt>${label}</dt><dd class="px">${mean[m] === undefined ? "—" : format(mean[m])}</dd></div>`).join("");

  list("titles", d.titles.slice(0, 10).map((t) => ({
    mark: personality(t.id, archetypeAccent(t.id)), name: ACHIEVEMENTS.find(([id]) => id === t.id)?.[1] ?? t.id, ...share(t.people, d.people), color: archetypeAccent(t.id),
  })));
  list("pairs", d.pairs.slice(0, 10).map((p) => ({
    mark: logo(p.a, 24) + logo(p.b, 24), name: `${name(p.a)} + ${name(p.b)}`, ...share(p.people, d.people), color: [tint(p.a), tint(p.b)],
  })));
  $("main").classList.add("loaded");
}

map();
try {
  show(await fetchRankings(year));
} catch {
  $("#status").textContent = "The rankings didn't load. Reload the page to try again.";
}
