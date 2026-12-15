import { flagAt, flagLine } from "./flags.ts";
import { grid, regions } from "./world.ts";
import { recapYear } from "./rankings-options.ts";
import { compact, countryName, escHTML as esc } from "../src/shared/format.ts";
import { PUBLIC_AGENTS } from "../src/shared/known.ts";
import { agentMark, markHTML } from "../src/shared/logos.ts";
import type { Metric } from "../src/shared/rankings.ts";

type Cell = { id: string; people: number; total: number };
type Country = { id: string; total: number; mean: number };
export type Board = {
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

export async function fetchRankings(year = recapYear()): Promise<Board> {
  const res = await fetch("/api/v1/rankings?year=" + year);
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

export const name = (id: string) => PUBLIC_AGENTS.get(id) ?? "Other";
export const logo = (id: string, size: number) => markHTML(agentMark(id, name(id)), size);
// The map and the bars use each agent's brand color. These have a white logo, or a color another agent already has.
const OWN: Record<string, string> = {
  opencode: "#ff82c6", copilot: "#f6d364", cursor: "#88e6b6", grok: "#b2bcbf", pi: "#9fd470", droid: "#3ad7ac", goose: "#b99aff",
  cline: "#fec1b0", roo: "#ec9fff", gemini: "#46deff", kimi: "#c2f542", openclaw: "#ce5e98",
};
export const tint = (id?: string) => (id ? OWN[id] ?? agentMark(id, name(id)).color : "#34343c");

export const cells = grid.map((row) => Array.from(row, (ch) => regions[ch.charCodeAt(0) - 256] || ""));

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
export function list(id: string, rows: Row[]) {
  document.querySelector(`#${id} .list`)!.innerHTML = rows.map((r, i) => {
    const cls = i === 0 ? (r.note ? "lead has-note" : "lead") : "";
    const rank = i === 0 ? "" : `<span class="rank px">${i + 1}</span>`;
    const note = r.note ? `<small>${esc(r.note)}</small>` : "";
    return `<li${cls ? ` class="${cls}"` : ""} style="--i:${i}">${rank}<span class="mark">${r.mark}</span><span class="name">${esc(r.name)}</span>${note}<strong class="px">${esc(r.show)}</strong><i style="--w:${100 * r.fill}%;--c:${[r.color].flat().map((c, j, all) => `${c} 0 ${(100 * (j + 1)) / all.length}%`)}"></i></li>`;
  }).join("") || '<li class="empty">Nothing here yet.</li>';
}

export const share = (people: number, total: number) => ({ fill: people / total, show: people / total < 0.01 ? "<1%" : Math.round((100 * people) / total) + "%" });

export function showTopLists(d: Board, agentLimit: number, countryLimit: number) {
  list("agents", d.agents.slice(0, agentLimit).map((a) => ({
    mark: logo(a.id, 24), name: name(a.id), note: a.total ? compact(a.total) + " tokens" : "", ...share(a.people, d.people), color: tint(a.id),
  })));

  const countries = d.countries.slice().sort((a, b) => b.total - a.total);
  list("countries", countries.slice(0, countryLimit).map((x) => ({
    mark: shape(x.id), name: countryName(x.id), note: compact(x.mean) + " per person", fill: x.total / (countries[0].total || 1), show: compact(x.total), color: flagLine(x.id),
  })));
}
