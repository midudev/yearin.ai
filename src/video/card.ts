// The shareable images: the whole year on one card, in two shapes that social feeds show without cropping.
import { best, METRICS, percentile } from "../shared/rankings.ts";
import type { Stats } from "../shared/types.ts";
import { accentRamp, compact, hour12, int, money, topPct } from "../shared/format.ts";
import { buildHeatmap } from "../shared/heatmap.ts";
import { agentMark, makerMark, type Mark } from "../shared/logos.ts";
import { archetypeAccent } from "./icons.ts";
import { drawIcon, drawMark, ellipsis, fit, font, type VideoOptions } from "./render.ts";

type Ctx = CanvasRenderingContext2D;
export type CardFormat = "vertical" | "horizontal";
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Layout {
  w: number;
  h: number;
  header: Box;
  hero: Box;
  facts: Box;
  crew: Box;
  heat: Box;
  extras: Box;
  /** type sizes: the total, the facts' numbers, small labels */
  big: number;
  value: number;
  label: number;
}

const LAYOUTS: Record<CardFormat, Layout> = {
  vertical: {
    w: 1080, h: 1440, big: 196, value: 56, label: 30,
    header: { x: 64, y: 64, w: 952, h: 132 },
    hero: { x: 64, y: 248, w: 952, h: 150 },
    facts: { x: 64, y: 440, w: 952, h: 228 },
    crew: { x: 64, y: 702, w: 952, h: 380 },
    extras: { x: 64, y: 1118, w: 952, h: 78 },
    heat: { x: 64, y: 1234, w: 952, h: 126 },
  },
  horizontal: {
    w: 1600, h: 900, big: 160, value: 58, label: 32,
    header: { x: 64, y: 56, w: 1472, h: 124 },
    hero: { x: 64, y: 218, w: 680, h: 138 },
    facts: { x: 64, y: 402, w: 680, h: 246 },
    crew: { x: 836, y: 218, w: 700, h: 422 },
    heat: { x: 64, y: 686, w: 954, h: 126 },
    extras: { x: 1076, y: 680, w: 460, h: 140 },
  },
};

const FG = "#ffffff";
const DIM = "#a8a8a8";
const FAINT = "#262626";

interface TextOptions {
  size: number;
  width: number;
  kind?: "pixel" | "sans";
  color?: string;
  weight?: number;
  align?: "left" | "right";
}
/** One line that shrinks, then ends in …, to fit `width`. Returns the width it took. */
function text(c: Ctx, str: string, x: number, y: number, o: TextOptions) {
  const kind = o.kind ?? "sans";
  font(c, kind, fit(c, str, kind, o.size, o.width, o.weight), o.weight);
  c.fillStyle = o.color ?? FG;
  c.textAlign = o.align ?? "left";
  c.textBaseline = "alphabetic";
  str = ellipsis(c, str, o.width);
  c.fillText(str, x, y);
  return c.measureText(str).width;
}

interface Row {
  name: string;
  mark: Mark | null;
  value: number;
  show: string;
}
interface List {
  title: string;
  note: string;
  rows: Row[];
}

/** The top agents, and the top models under them when there are too few agents to fill the list. */
export function cardLists(s: Stats): List[] {
  const agents = s.agents.slice(0, 5).map((a) => ({
    name: a.name, mark: agentMark(a.id, a.name), value: a.tokens || a.prompts, show: a.tokens ? compact(a.tokens) : int(a.prompts) + " prompts",
  }));
  const lists: List[] = [{ title: agents.length > 1 ? "Top agents" : "My agent", note: s.agents.length > agents.length ? `${s.agents.length} used` : "", rows: agents }];
  const models = agents.length < 3 ? s.models.slice(0, 4 - agents.length) : [];
  if (models.length) lists.push({ title: "Top models", note: "", rows: models.map((m) => ({ name: m.name, mark: makerMark(m.id), value: m.tokens, show: compact(m.tokens) })) });
  return lists;
}

/** The six facts that say the most, skipping what this history doesn't have. */
export function cardFacts(s: Stats, o: Pick<VideoOptions, "showCost">): [label: string, value: string][] {
  const t = s.totals;
  const facts: [string, string, boolean][] = [
    ["Prompts", compact(t.prompts), t.tokens > 0], // without tokens, prompts are the big number
    ["Active days", int(t.activeDays), true],
    ["API value", money(t.cost), o.showCost && t.cost >= 1],
    ["Lines written", compact(t.linesAdded), t.linesAdded > 0],
    ["Best streak", `${s.streak.longest} days`, s.streak.longest > 1],
    ["Peak hour", hour12(s.peakHour), s.peakHour >= 0],
    ["Sessions", compact(t.sessions), true],
    ["Tool calls", compact(t.toolCalls), t.toolCalls > 0],
    ["Hours of work", int(t.activeHours), t.activeHours >= 1],
  ];
  return facts.filter((f) => f[2]).slice(0, 6).map(([label, value]) => [label, value]);
}

function worldRank(s: Stats, o: Pick<VideoOptions, "showCost">) {
  const top = best(s.global).find((p) => o.showCost || p.metric !== "cost");
  if (top) return `${percentile(top)} ${METRICS[top.metric][0]}`;
  return s.global && !s.global.early && typeof s.global.tokens === "number" ? `${topPct(s.global.tokens)} worldwide` : "";
}

export function drawCard(c: Ctx, s: Stats, o: Pick<VideoOptions, "showCost">, format: CardFormat) {
  const L = LAYOUTS[format];
  const accent = archetypeAccent(s.archetype.id);
  c.globalAlpha = 1;
  c.fillStyle = "#000";
  c.fillRect(0, 0, L.w, L.h);
  c.fillStyle = "#121212";
  for (let y = 18; y < L.h; y += 36) for (let x = 18; x < L.w; x += 36) c.fillRect(x, y, 2, 2);

  // whose year, and the personality it earned
  const { header, hero, facts, crew, heat, extras } = L;
  const icon = header.h;
  drawIcon(c, s.archetype.id, header.x + header.w - icon / 2, header.y + icon / 2, icon, 1, accent);
  text(c, `My ${s.year} in AI`, header.x - 4, header.y + 58, { kind: "pixel", size: 76, width: header.w - icon - 32 });
  const title = text(c, s.archetype.title, header.x - 2, header.y + 122, { kind: "pixel", size: 46, width: header.w - icon - 32, color: accent });

  const t = s.totals;
  const novels = t.tokens / 780_000;
  const rank = worldRank(s, o);
  const big = t.tokens ? compact(t.tokens) : int(t.prompts);
  const base = hero.y + hero.h - 12;
  const x = hero.x + text(c, big, hero.x - 6, base, { kind: "pixel", size: L.big, width: hero.w * 0.62, color: accent }) + 26;
  const left = hero.x + hero.w - x;
  // the wide card has no room beside the number: there the rank goes beside the title
  const tall = format === "vertical";
  const aside = !tall ? "" : rank || (novels >= 1 ? `War and Peace ×${compact(novels)}` : "");
  text(c, t.tokens ? "tokens" : "prompts", x, base - (aside ? 50 : 0), { size: 56, width: left, weight: 500 });
  if (aside) text(c, aside, x, base, { size: L.label + 2, width: left, color: rank ? FG : DIM });
  else if (rank) text(c, rank, header.x + title + 32, header.y + 122, { size: 34, width: header.w - icon - title - 64 });

  cardFacts(s, o).forEach(([label, value], i) => {
    const w = facts.w / 3, h = facts.h / 2;
    const fx = facts.x + (i % 3) * w, fy = facts.y + Math.floor(i / 3) * h;
    text(c, label, fx, fy + L.label, { size: L.label, width: w - 32, color: DIM });
    text(c, value, fx - 2, fy + L.label + L.value + 4, { kind: "pixel", size: L.value, width: w - 32 });
  });

  // rows share the height, so one agent or five fill the same box
  const lists = cardLists(s);
  const units = lists.reduce((n, l) => n + l.rows.length + 0.75, (lists.length - 1) * 0.3);
  const unit = Math.min(96, crew.h / units);
  let y = crew.y;
  for (const list of lists) {
    text(c, list.title, crew.x, y + L.label, { size: L.label, width: crew.w * 0.7, color: DIM });
    if (list.note) text(c, list.note, crew.x + crew.w, y + L.label, { size: L.label, width: crew.w * 0.3, color: DIM, align: "right" });
    y += unit * 0.75;
    const max = Math.max(...list.rows.map((r) => r.value), 1);
    list.rows.forEach((r, i) => {
      const size = Math.round(Math.min(44, unit * 0.52));
      const bar = y + unit - 14;
      const line = bar - 14;
      const mark = Math.round(size * 1.05);
      if (r.mark) drawMark(c, r.mark, crew.x, Math.round(line - size * 0.36 - mark / 2), mark, 1);
      const nx = crew.x + (r.mark ? mark + 16 : 0);
      const vw = text(c, r.show, crew.x + crew.w, line, { kind: "pixel", size, width: crew.w * 0.4, align: "right", color: i ? FG : accent });
      text(c, r.name, nx, line, { size, width: crew.x + crew.w - nx - vw - 24, weight: 500 });
      c.fillStyle = FAINT;
      c.fillRect(crew.x, bar, crew.w, 6);
      c.fillStyle = r.mark?.color ?? accent;
      c.fillRect(crew.x, bar, Math.max(6, (r.value / max) * crew.w), 6);
      y += unit;
    });
    y += unit * 0.3;
  }

  const model = lists.length === 1 ? s.models[0] : undefined;
  const maker = model ? makerMark(model.id) : null;
  const more: [string, string, Mark | null][] = [];
  if (model) more.push(["Favorite model", model.name, maker]);
  else if (s.tools[0]) more.push(["Most used tool", `${s.tools[0].name} ×${compact(s.tools[0].count)}`, null]);
  if (s.languages.length) more.push([s.languages.length > 1 ? "Languages" : "Language", s.languages.slice(0, 3).map((l) => l.name).join(", "), null]);
  more.forEach(([label, value, mark], i) => {
    const w = tall ? extras.w / 2 : extras.w;
    const ex = extras.x + (tall ? i * w : 0), ey = extras.y + (tall ? 0 : i * (extras.h / 2));
    const size = tall ? 38 : 34, small = tall ? L.label : 26;
    const line = ey + small + size + (tall ? 8 : 4);
    text(c, label, ex, ey + small, { size: small, width: w - 20, color: DIM });
    if (mark) drawMark(c, mark, ex, Math.round(line - size * 0.86), size, 1);
    text(c, value, ex + (mark ? size + 14 : 0), line, { size, width: w - 20 - (mark ? size + 14 : 0), weight: 500 });
  });

  const { cells } = buildHeatmap(s);
  const step = heat.w / (cells.at(-1)!.col + 1);
  const ramp = accentRamp(accent);
  for (const d of cells) {
    c.fillStyle = ramp[d.level];
    c.fillRect(heat.x + d.col * step, heat.y + d.row * step, step - 3, step - 3);
  }

  text(c, "yearin.ai", header.x - 2, L.h - 34, { kind: "pixel", size: 34, width: header.w / 2 });
  text(c, "Get yours: npx yearin.ai", header.x + header.w, L.h - 34, { kind: "pixel", size: 34, width: header.w / 2, color: DIM, align: "right" });
}
