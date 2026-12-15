import { best, METRICS, percentile, rarity } from "../shared/rankings.ts";
// The yearin.ai video: a deterministic function of (stats, options, time) drawn on a 1080×1920 canvas.
// The same code draws the live preview and every exported frame, so what you see is what you download.
import { artwork } from "./art.ts";
import type { Stats } from "../shared/types.ts";
import { accentRamp, compact, int, money, hour12, shortDate, WEEKDAYS, MONTHS, pct, duration as dur, shade, topPctNum } from "../shared/format.ts";
import { ACHIEVEMENTS, unlockedAchievements } from "../shared/archetypes.ts";
import { buildHeatmap, type HeatCell } from "../shared/heatmap.ts";
import { ACCENTS, archetypeAccent, iconPixels } from "./icons.ts";
export { ACCENTS, archetypeAccent };
import { agentMark, makerMark, markSVG, type Mark } from "../shared/logos.ts";

export const W = 1080;
export const H = 1920;
export const FPS = 30;
export const BEAT = 0.5; // 120 BPM: scenes start on beats, counters land on downbeats, reveals sit on 16ths (BEAT / 4) for the score

export interface VideoOptions {
  showCost: boolean;
  showProject: boolean;
  /** soundtrack id from music.ts (TRACKS) */
  music: "pixel" | "neon" | "none";
}

type Ctx = CanvasRenderingContext2D;
type SceneId = "intro" | "tokens" | "cost" | "days" | "hours" | "crew" | "craft" | "habits" | "archetype" | "summary";
/** A moment the soundtrack's effects follow, in scene seconds. */
export interface Fx {
  /** count: a number rolling up (outExpo) · glyphs: pixel text materializing · burst: the achievement burst · static: the intro's flickering noise */
  kind: "count" | "glyphs" | "burst" | "static";
  from: number;
  to: number;
}
const fx = (kind: Fx["kind"], [from, to]: readonly [number, number]): Fx => ({ kind, from, to });
interface Scene {
  id: SceneId;
  /** Local seconds for visual accents shared with the score. */
  reveals?: number[];
  /** Local moments for the soundtrack's effects. */
  fx?: Fx[];
  dur: number;
  draw(c: Ctx, t: number): void;
}
export interface Timeline {
  duration: number;
  cues: number[];
  /** each scene with its time range and the accent color it wears */
  scenes: { id: SceneId; reveals: number[]; fx: Fx[]; start: number; end: number; accent: string }[];
  draw(c: Ctx, t: number): void;
}

const PIXEL = '"Geist Pixel", "Geist Mono", ui-monospace, monospace';
const CLI_COMMAND = "npx yearin.ai";
const SANS = 'Geist, "Geist Sans", ui-sans-serif, system-ui, sans-serif';
const X = 96;
const CW = W - X * 2;
const FG = "#ffffff";
const DIM = "#a8a8a8";
const FAINT = "#262626";
let ACC = ACCENTS[0];

// ── easing & timing ────────────────────────────────────────────────────────────────
const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const outCubic = (x: number) => 1 - (1 - x) ** 3;
const outExpo = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * x));
const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// ── text ───────────────────────────────────────────────────────────────────────────
export function font(c: Ctx, kind: "pixel" | "sans", size: number, weight = 400) {
  c.font = kind === "pixel" ? `${size}px ${PIXEL}` : `${weight} ${size}px ${SANS}`;
}
export function fit(c: Ctx, text: string, kind: "pixel" | "sans", max: number, width: number, weight = 400) {
  let size = max;
  font(c, kind, size, weight);
  const w = c.measureText(text).width;
  if (w > width) size = Math.max(24, Math.floor((size * width) / w));
  return size;
}
/** Text that slides up and fades in as p goes 0 → 1. */
function rise(c: Ctx, text: string, x: number, y: number, p: number, o: { kind?: "pixel" | "sans"; size: number; color?: string; weight?: number; align?: CanvasTextAlign }) {
  if (p <= 0) return;
  const e = outCubic(p);
  c.save();
  c.globalAlpha *= e;
  font(c, o.kind || "sans", o.size, o.weight);
  c.fillStyle = o.color || FG;
  c.textAlign = o.align || "left";
  c.textBaseline = "alphabetic";
  c.fillText(text, x, y + (1 - e) * 36, CW);
  c.restore();
}
/** Keep an unusually long model ID legible even at the minimum type size. */
export function ellipsis(c: Ctx, text: string, width: number) {
  if (c.measureText(text).width <= width) return text;
  const chars = Array.from(text);
  let lo = 0, hi = chars.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (c.measureText(chars.slice(0, mid).join("") + "…").width <= width) lo = mid;
    else hi = mid;
  }
  return chars.slice(0, lo).join("") + "…";
}

function wrap(c: Ctx, text: string, width: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const next = line ? line + " " + w : w;
    if (c.measureText(next).width > width && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

// Pixel dissolve: text is rasterized once and cut into blocks on the font's own pixel grid. The blocks appear in a
// pseudo-random sweep, each one showing exactly its piece of that raster (through a clip), so once every block is
// in, the frame already is the finished text, pixel for pixel, and p = 1 has nothing left to change.
// Geist Pixel draws every glyph, and every kerning pair, on a grid of 38/1000 em from the pen and the baseline.
const PIXEL_GRID = 0.038;
const PAD = 2;
interface Glyphs {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  w: number;
  asc: number;
  /** clip rects as [appears at p, x, y, w, h] */
  rects: Float32Array;
}
const glyphCache = new Map<string, Glyphs>();
let probeCtx: Ctx | null = null;
const getProbe = () => (probeCtx ??= makeCanvas(8, 8).getContext("2d") as Ctx);
function glyphs(text: string, size: number, color: string, seed: number): Glyphs {
  const key = text + "|" + size + "|" + color + "|" + seed;
  let g = glyphCache.get(key);
  if (g) return g;
  const probe = getProbe();
  font(probe, "pixel", size);
  const m = probe.measureText(text);
  const asc = Math.ceil(m.actualBoundingBoxAscent || size * 0.8);
  const desc = Math.ceil(m.actualBoundingBoxDescent || size * 0.2);
  const w = Math.ceil(m.width) + PAD * 2;
  const h = asc + desc + PAD * 2;
  const base = asc + PAD;
  const cv = makeCanvas(w, h);
  const cx = cv.getContext("2d", { willReadFrequently: true }) as Ctx;
  font(cx, "pixel", size);
  cx.fillStyle = color;
  cx.textBaseline = "alphabetic";
  cx.fillText(text, PAD, base);

  const data = cx.getImageData(0, 0, w, h).data;

  // font pixels on the grid through the pen and the baseline, read at their centres (edges shift a little with the
  // platform's rasterizer: macOS thickens glyphs, so antialiased coverage says nothing reliable about geometry)
  const px = size * PIXEL_GRID;
  const mx = PAD - Math.ceil(PAD / px) * px;
  const my = base - Math.ceil(base / px) * px;
  const mc = Math.ceil((w - mx) / px);
  const mr = Math.ceil((h - my) / px);
  const on = new Uint8Array(mc * mr);
  for (let j = 0; j < mr; j++)
    for (let i = 0; i < mc; i++) {
      const x = clamp(Math.floor(mx + (i + 0.5) * px), 0, w - 1), y = clamp(Math.floor(my + (j + 0.5) * px), 0, h - 1);
      on[j * mc + i] = +(data[((y * w + x) << 2) + 3] > 127);
    }
  // blocks of k × k font pixels, about size/13 across; the ones holding font pixels sweep in
  const k = Math.max(1, Math.round(Math.max(4, size / 13) / px));
  const bc = Math.ceil(mc / k), br = Math.ceil(mr / k);
  const blockOf = (i: number, j: number) => ((j / k) | 0) * bc + ((i / k) | 0);
  const th = new Float32Array(bc * br).fill(2);
  let n = 0;
  const sweep = (b: number) => clamp(hash(n++ * 0.37 + seed) * 0.55 + ((mx + (b % bc) * k * px) / w) * 0.45, 0, 0.999);
  for (let j = 0; j < mr; j++) for (let i = 0; i < mc; i++) if (on[j * mc + i] && th[blockOf(i, j)] > 1) th[blockOf(i, j)] = sweep(blockOf(i, j));
  // every pixel of ink belongs to the nearest font pixel that is on, so a block brings its own antialiased rim and
  // nobody else's; ink with no font pixel around (a fallback font's glyphs) stays with its block
  const owner = new Int32Array(w * h).fill(-1);
  const loose: number[] = [];
  for (let y = 0; y < h; y++) {
    const fy = (y + 0.5 - my) / px, j = Math.floor(fy);
    for (let x = 0; x < w; x++) {
      if (!data[((y * w + x) << 2) + 3]) continue;
      const fx = (x + 0.5 - mx) / px, i = Math.floor(fx);
      let best = -1;
      if (on[j * mc + i]) best = blockOf(i, j);
      else
        for (let d = Infinity, dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const ii = i + di, jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= mc || jj >= mr || !on[jj * mc + ii]) continue;
            const dd = Math.max(0, ii - fx, fx - ii - 1) ** 2 + Math.max(0, jj - fy, fy - jj - 1) ** 2;
            if (dd < d) (d = dd), (best = blockOf(ii, jj));
          }
      if (best < 0) loose.push((best = blockOf(i, j)));
      owner[y * w + x] = best;
    }
  }
  // a block with only loose ink comes in with its first neighbouring block
  for (const b of loose) {
    if (th[b] <= 1) continue;
    const bi = b % bc, bj = (b / bc) | 0;
    let t = 2;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const ii = bi + di, jj = bj + dj;
        if (ii >= 0 && jj >= 0 && ii < bc && jj < br && (di || dj)) t = Math.min(t, th[jj * bc + ii]);
      }
    th[b] = t <= 1 ? t : sweep(b);
  }
  // clip rects: each row's runs of one owner (empty pixels go with either side), stacked while they repeat
  const rects: number[] = [];
  let above = new Map<string, number>();
  for (let y = 0; y < h; y++) {
    const here = new Map<string, number>();
    for (let x = 0; x < w; ) {
      const o = owner[y * w + x];
      if (o < 0) {
        x++;
        continue;
      }
      let e = x + 1, last = x;
      for (; e < w && (owner[y * w + e] === o || owner[y * w + e] < 0); e++) if (owner[y * w + e] === o) last = e;
      const key = x + "," + last + "," + o;
      const r = above.get(key);
      if (r === undefined) here.set(key, rects.push(th[o], x, y, last + 1 - x, 1) - 5);
      else {
        rects[r + 4]++;
        here.set(key, r);
      }
      x = e;
    }
    above = here;
  }
  g = { canvas: cv, w, asc: base, rects: new Float32Array(rects) };
  glyphCache.set(key, g);
  if (glyphCache.size > 300) glyphCache.delete(glyphCache.keys().next().value!);
  return g;
}
function pixelText(c: Ctx, text: string, x: number, y: number, size: number, p: number, o: { color?: string; align?: "left" | "center" | "right"; seed?: number } = {}) {
  if (p <= 0 || !text) return;
  // Rasterized at the canvas's own resolution and drawn on whole device pixels, so nothing is resampled: the frames
  // of the sweep and the finished text are composed the same way at any player size (a scaled drawImage is not,
  // clipped or not, or once the browser caches the raster on the GPU). The player only ever scales uniformly.
  const t = c.getTransform();
  const s = t.a || 1;
  const scaled = Math.round(size * s * 100) / 100;
  const color = o.color || FG;
  // Fast path once the dissolve is finished (especially hot during count-up numbers): draw directly at the exact
  // same integer device pixels with zero offscreen canvas, zero getImageData, and zero glyphCache churn.
  if (p >= 1) {
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    font(c, "pixel", scaled);
    const w = Math.ceil(c.measureText(text).width);
    const tw = w / s;
    const pen = o.align === "center" ? x - tw / 2 : o.align === "right" ? x - tw - PAD : x + PAD;
    const left = Math.round(pen * s + t.e);
    const base = Math.round(y * t.d + t.f);
    c.fillStyle = color;
    c.textAlign = "left";
    c.textBaseline = "alphabetic";
    c.fillText(text, left, base);
    c.restore();
    return;
  }
  const g = glyphs(text, scaled, color, o.seed || 1);
  const tw = (g.w - PAD * 2) / s;
  const pen = o.align === "center" ? x - tw / 2 : o.align === "right" ? x - tw - PAD : x + PAD;
  const left = Math.round(pen * s + t.e) - PAD;
  const top = Math.round(y * t.d + t.f) - g.asc;
  c.save();
  c.setTransform(1, 0, 0, 1, 0, 0);
  // one path for all the blocks in: their union has no seams between neighbours
  const r = g.rects;
  let shown = 0;
  c.beginPath();
  for (let i = 0; i < r.length; i += 5)
    if (r[i] < p) {
      c.rect(left + r[i + 1], top + r[i + 2], r[i + 3], r[i + 4]);
      shown++;
    }
  if (shown) {
    c.clip();
    c.drawImage(g.canvas as CanvasImageSource, left, top);
  }
  c.restore();
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  return cv;
}

// ── shared pieces ──────────────────────────────────────────────────────────────────
let dots: HTMLCanvasElement | OffscreenCanvas | null = null;
function background(c: Ctx) {
  c.fillStyle = "#000";
  c.fillRect(0, 0, W, H);
  if (!dots) {
    dots = makeCanvas(W, H);
    const d = dots.getContext("2d") as Ctx;
    d.fillStyle = "#121212";
    for (let y = 18; y < H; y += 36) for (let x = 18; x < W; x += 36) d.fillRect(x, y, 2, 2);
  }
  c.drawImage(dots as CanvasImageSource, 0, 0);
}

function label(c: Ctx, text: string, y: number, p: number) {
  rise(c, text, X, y, p, { size: 50, color: DIM, weight: 450 });
}
/** A huge pixel number that counts up. */
function bigNumber(c: Ctx, text: string, y: number, p: number, max = 300) {
  const size = fit(c, text, "pixel", max, CW);
  pixelText(c, text, X - 6, y, size, p < 1 ? Math.min(1, p * 1.6) : 1, { seed: text.length, color: ACC });
}

function drawHeatmap(c: Ctx, cells: HeatCell[], x: number, y: number, cell: number, gap: number, reveal: number, highlight = 0) {
  const step = cell + gap;
  const maxCol = reveal * (cells.at(-1)!.col + 1);
  const colors = accentRamp(ACC);
  for (let i = 0; i < cells.length; i++) {
    const d = cells[i];
    if (d.col > maxCol) continue;
    c.fillStyle = colors[d.level];
    c.fillRect(x + d.col * step, y + d.row * step, cell, cell);
  }
  if (highlight > 0) {
    c.save();
    c.globalAlpha = highlight;
    c.strokeStyle = FG;
    // Outline the run as a whole, leaving the intensity of individual days visible.
    c.lineWidth = 3;
    c.lineCap = "square";
    c.beginPath();
    for (let i = 0; i < cells.length; i++) {
      const d = cells[i];
      if (!d.streak || d.col > maxCol) continue;
      const left = x + d.col * step - gap / 2, top = y + d.row * step - gap / 2;
      if (!cells[i - 7]?.streak) { c.moveTo(left, top); c.lineTo(left, top + step); }
      if (!cells[i + 7]?.streak) { c.moveTo(left + step, top); c.lineTo(left + step, top + step); }
      if (!d.row || !cells[i - 1]?.streak) { c.moveTo(left, top); c.lineTo(left + step, top); }
      if (d.row === 6 || !cells[i + 1]?.streak) { c.moveTo(left, top + step); c.lineTo(left + step, top + step); }
    }
    c.stroke();
    c.restore();
  }
}

/** the archetype's pixel icon, `size` px wide, pixels popping in from the top as `p` goes 0 → 1 */
export function drawIcon(c: Ctx, id: string, cx: number, cy: number, size: number, p: number, color = ACC, shadow = false) {
  if (p <= 0) return;
  const { w, h, px: dots } = iconPixels(id, color);
  const px = Math.max(2, Math.round(size / Math.max(w, h)));
  const gap = px >= 10 ? 2 : px >= 6 ? 1 : 0;
  const left = Math.round(cx - (w * px) / 2), top = Math.round(cy - (h * px) / 2);
  if (shadow) c.fillStyle = "#353535";
  for (const d of dots) {
    if (p < 1) {
      const th = hash(d.y * 31 + d.x) * 0.6 + (d.y / h) * 0.4;
      if (th > p) continue;
    }
    if (!shadow) c.fillStyle = d.color;
    c.fillRect(left + d.x * px, top + d.y * px, px - gap, px - gap);
  }
}

// Brand marks: SVGs rasterized once (white), drawn like any image. Monogram when there is no logo.
const marks = new Map<string, HTMLImageElement>();
async function loadMarks(list: (Mark | null)[]) {
  await Promise.all(
    list.map(async (m) => {
      if (!m || !m.svg || marks.has(m.key) || typeof Image === "undefined") return;
      const img = new Image();
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(markSVG(m, m.color, 256));
      try {
        await img.decode();
        marks.set(m.key, img);
      } catch {}
    }),
  );
}
export function drawMark(c: Ctx, m: Mark | null, x: number, y: number, size: number, p: number) {
  if (!m || p <= 0) return;
  const e = outCubic(p);
  c.save();
  c.globalAlpha *= e;
  const yy = y + (1 - e) * 24;
  const img = marks.get(m.key);
  if (img) c.drawImage(img, x, yy, size, size);
  else {
    c.strokeStyle = m.color;
    c.lineWidth = Math.max(2, size / 20);
    c.strokeRect(x + 1, yy + 1, size - 2, size - 2);
    font(c, "pixel", Math.round(size * 0.62));
    c.fillStyle = m.color;
    c.textAlign = "center";
    c.fillText(m.letter, x + size / 2, yy + size * 0.74);
  }
  c.restore();
}

/** A mark sized to a line of text and centered on its capitals; returns how far the text must move right. */
function markBeside(c: Ctx, m: Mark | null, x: number, baseline: number, textSize: number, p: number, scale = 1.05) {
  if (!m) return 0;
  const size = Math.round(textSize * scale);
  drawMark(c, m, x, baseline - textSize * 0.36 - size / 2, size, p);
  return size + Math.round(textSize * 0.42);
}

// Measure the value first. Model names can be much longer than their friendly display names.
function ranking(c: Ctx, y: number, name: string, value: string, mark: Mark | null, fraction: number, p: number, first: boolean, size: number) {
  if (!p) return;
  const off = markBeside(c, mark, X, y, size, p);
  const numberSize = fit(c, value, "pixel", size, CW * 0.48);
  font(c, "pixel", numberSize);
  const available = CW - off - c.measureText(value).width - 30;
  const labelSize = Math.max(34, fit(c, name, "sans", size, available, 500));
  font(c, "sans", labelSize, 500);
  rise(c, ellipsis(c, name, available), X + off, y, p, { size: labelSize, weight: 500 });
  rise(c, value, W - X, y, p, { kind: "pixel", size: numberSize, align: "right", color: first ? ACC : DIM });
  const w = Math.max(8, fraction * CW) * p;
  c.fillStyle = mark?.color || (first ? ACC : DIM);
  c.globalAlpha = first ? 1 : 0.8;
  c.fillRect(X, y + 30, w, 14);
  // A glint rides the leading edge and disappears when the bar lands.
  c.globalAlpha = Math.sin(p * Math.PI);
  c.fillStyle = FG;
  c.fillRect(X + w - Math.min(w, 16), y + 30, Math.min(w, 16), 14);
  c.globalAlpha = 1;
}

// ── ambient scene backgrounds (low-opacity pixel motion in the scene's accent) ─────
function bgIntro(c: Ctx, tt: number) {
  // gentle twinkling pixel stars that emerge as the initial noise settles
  const fade = seg(tt, 0.4, 1.5);
  if (fade <= 0) return;
  c.fillStyle = ACC;
  for (let i = 0; i < 48; i++) {
    const x = Math.floor(hash(i * 2.3) * 30) * 36 + 18;
    const y = Math.floor(hash(i * 6.1) * 53) * 36 + 18;
    const tw = 0.5 + 0.5 * Math.sin(tt * (2 + hash(i * 4.7) * 3) + i * 1.9);
    c.globalAlpha = fade * (0.04 + hash(i * 8.3) * 0.14) * tw;
    const sz = hash(i * 11.1) > 0.78 ? 14 : 8;
    c.fillRect(x, y, sz, sz);
  }
  c.globalAlpha = 1;
}

function bgTokens(c: Ctx, tt: number, tokens: number) {
  // token rain with per-stream opacity & fading trail for depth
  const density = clamp(Math.log10(Math.max(10, tokens)) / 11, 0.2, 1);
  const count = Math.round(70 * density);
  c.fillStyle = ACC;
  for (let i = 0; i < count; i++) {
    const sx = Math.floor(hash(i * 1.7) * 30) * 36 + 18;
    const speed = 180 + hash(i * 9.1) * 520;
    const baseAlpha = 0.06 + hash(i * 13.7) * 0.24;
    const y = ((hash(i * 4.3) * H + tt * speed) % (H + 240)) - 120;
    for (let k = 0; k < 5; k++) {
      c.globalAlpha = baseAlpha * (1 - k * 0.19);
      c.fillRect(sx, y - k * 36, 14, 14);
    }
  }
  c.globalAlpha = 1;
}

function bgCost(c: Ctx, tt: number) {
  // rising pixel bars / value columns drifting upward with varied opacity
  c.fillStyle = ACC;
  for (let i = 0; i < 44; i++) {
    const sx = Math.floor(hash(i * 2.9) * 30) * 36 + 18;
    const speed = 110 + hash(i * 7.3) * 260;
    const baseAlpha = 0.05 + hash(i * 11.7) * 0.16;
    const y = H + 140 - ((hash(i * 5.1) * (H + 280) + tt * speed) % (H + 280));
    const len = 2 + Math.floor(hash(i * 3.7) * 3);
    for (let k = 0; k < len; k++) {
      c.globalAlpha = baseAlpha * (1 - k * 0.24);
      c.fillRect(sx, y + k * 28, 16, 12);
    }
  }
  c.globalAlpha = 1;
}

function bgDays(c: Ctx, tt: number) {
  // diagonal calendar-grid wave pulsing softly across the background
  c.fillStyle = ACC;
  const step = 72;
  for (let r = 0; r < 27; r++)
    for (let col = 0; col < 15; col++) {
      const wave = Math.sin(col * 0.45 + r * 0.3 - tt * 2.4);
      if (wave < 0.25) continue;
      const n = hash(r * 31 + col * 17);
      if (n < 0.42) continue;
      c.globalAlpha = (wave - 0.25) * 0.16 * (0.5 + n * 0.5);
      c.fillRect(col * step + 18, r * step + 18, 20, 20);
    }
  c.globalAlpha = 1;
}

function bgHours(c: Ctx, tt: number) {
  // slow pixel clock rings & sweeping radial pulses from the center
  const cx = W / 2, cy = 960;
  c.fillStyle = ACC;
  for (let ring = 0; ring < 5; ring++) {
    const r = ((ring * 180 + tt * 75) % 900) + 90;
    const fade = Math.sin((r / 990) * Math.PI);
    const dots = 24 + ring * 6;
    const rot = tt * (ring % 2 ? 0.22 : -0.18);
    c.globalAlpha = fade * (0.06 + (ring % 3) * 0.035);
    for (let k = 0; k < dots; k++) {
      const a = (k / dots) * Math.PI * 2 + rot;
      const x = Math.round((cx + Math.cos(a) * r) / 18) * 18;
      const y = Math.round((cy + Math.sin(a) * r) / 18) * 18;
      c.fillRect(x, y, 12, 12);
    }
  }
  c.globalAlpha = 1;
}

function bgCrew(c: Ctx, tt: number) {
  // horizontal pixel streams gliding in parallel lanes (agents working together)
  c.fillStyle = ACC;
  for (let i = 0; i < 36; i++) {
    const lane = Math.floor(hash(i * 4.1) * 48) * 36 + 54;
    const dir = i % 2 === 0 ? 1 : -1;
    const speed = 140 + hash(i * 8.9) * 320;
    const baseAlpha = 0.05 + hash(i * 12.3) * 0.15;
    const raw = (hash(i * 3.1) * (W + 300) + tt * speed) % (W + 300);
    const x = dir > 0 ? raw - 150 : W + 150 - raw;
    for (let k = 0; k < 4; k++) {
      c.globalAlpha = baseAlpha * (1 - k * 0.22);
      c.fillRect(x - dir * k * 28, lane, 16, 10);
    }
  }
  c.globalAlpha = 1;
}

function bgCraft(c: Ctx, tt: number) {
  // faint scrolling pixel code-line blocks drifting upward
  c.fillStyle = ACC;
  for (let i = 0; i < 34; i++) {
    const indent = (Math.floor(hash(i * 2.7) * 5) * 48) + 72;
    const width = 80 + Math.floor(hash(i * 5.9) * 7) * 48;
    const speed = 70 + hash(i * 9.7) * 110;
    const y = H + 60 - ((hash(i * 6.3) * (H + 120) + tt * speed) % (H + 120));
    c.globalAlpha = 0.04 + hash(i * 14.1) * 0.11;
    c.fillRect(indent, Math.round(y / 12) * 12, width, 10);
  }
  c.globalAlpha = 1;
}

function bgHabits(c: Ctx, tt: number) {
  // softly floating pixel sparkles / cross pulses
  c.fillStyle = ACC;
  for (let i = 0; i < 42; i++) {
    const x = Math.floor(hash(i * 3.7) * 28) * 36 + 36;
    const speed = 45 + hash(i * 7.1) * 95;
    const y = H + 80 - ((hash(i * 5.3) * (H + 160) + tt * speed) % (H + 160));
    const pulse = 0.45 + 0.55 * Math.sin(tt * 3 + i * 2.1);
    c.globalAlpha = (0.05 + hash(i * 10.9) * 0.14) * pulse;
    const ry = Math.round(y / 12) * 12;
    if (i % 3 === 0) {
      c.fillRect(x - 10, ry, 28, 8);
      c.fillRect(x, ry - 10, 8, 28);
    } else c.fillRect(x, ry, 14, 14);
  }
  c.globalAlpha = 1;
}

function bgArchetype(c: Ctx, tt: number) {
  // ongoing ambient pixel embers rising gently behind the title
  c.fillStyle = ACC;
  for (let i = 0; i < 48; i++) {
    const x = Math.floor(hash(i * 2.1) * 30) * 36 + 18;
    const speed = 90 + hash(i * 6.7) * 210;
    const y = H + 80 - ((hash(i * 4.9) * (H + 160) + tt * speed) % (H + 160));
    const sway = Math.round(Math.sin(tt * 2 + i) * 18);
    c.globalAlpha = 0.05 + hash(i * 11.3) * 0.16;
    const sz = i % 4 === 0 ? 16 : 10;
    c.fillRect(x + sway, Math.round(y / 12) * 12, sz, sz);
  }
  c.globalAlpha = 1;
}

function bgSummary(c: Ctx, tt: number) {
  // calm ambient pixel constellation & slow diagonal sheen for the shareable card
  c.fillStyle = ACC;
  for (let i = 0; i < 44; i++) {
    const x = Math.floor(hash(i * 1.9) * 30) * 36 + 18;
    const speed = 30 + hash(i * 5.7) * 65;
    const y = ((hash(i * 3.3) * H + tt * speed) % (H + 80)) - 40;
    const tw = 0.4 + 0.6 * Math.sin(tt * 2.2 + i * 1.7);
    c.globalAlpha = (0.04 + hash(i * 9.3) * 0.11) * tw;
    c.fillRect(x, Math.round(y / 12) * 12, 12, 12);
  }
  c.globalAlpha = 1;
}

// ── scenes ─────────────────────────────────────────────────────────────────────────
function scenes(s: Stats, o: VideoOptions): Scene[] {
  const t = s.totals;
  const list: Scene[] = [];
  const heat = buildHeatmap(s);
  const week = (CW + 2) / (heat.cells.at(-1)!.col + 1);

  const noise = [0, 1.1] as const, yearIn = [0.7, 1.4] as const;
  list.push({
    id: "intro",
    fx: [fx("static", noise), fx("glyphs", yearIn)],
    dur: 3,
    draw(c, tt) {
      // pixel noise that settles into the wordmark
      bgIntro(c, tt);
      artwork(c, "intro", tt, ACC, 1140);
      const settle = seg(tt, ...noise);
      c.fillStyle = "#303030";
      for (let i = 0; i < 260; i++) {
        const life = hash(i * 7.1);
        if (life < settle) continue;
        const x = Math.floor(hash(i * 3.3 + Math.floor(tt * 10) * 0.01) * 45) * 24;
        const y = Math.floor(hash(i * 5.7 + Math.floor(tt * 10) * 0.013) * 80) * 24;
        if (y < 780 || y > 1410) c.fillRect(x, y, 18, 18);
      }
      pixelText(c, "yearin.ai", W / 2, 506, 204, seg(tt, 0.1, 1.0), { align: "center", seed: 3 });
      pixelText(c, String(s.year), W / 2, 700, 158, seg(tt, ...yearIn), { align: "center", color: ACC, seed: 9 });
      rise(c, "Your year in AI.", W / 2, 1480, seg(tt, 1.2, 1.8), { size: 60, weight: 500, align: "center" });
      rise(c, CLI_COMMAND, W / 2, 1600, seg(tt, 1.7, 2.3), { kind: "pixel", size: 42, color: DIM, align: "center" });
    },
  });

  const tokenReveals = [2, 2.25];
  const tokenCount = [0.2, tokenReveals[0]] as const;
  list.push({
    id: "tokens",
    reveals: tokenReveals,
    fx: [fx("count", tokenCount)],
    dur: 4,
    draw(c, tt) {
      bgTokens(c, tt, t.tokens);
      artwork(c, "tokens", tt, ACC, 370);
      label(c, "This year your agents processed", 690, seg(tt, 0, 0.5));
      const v = t.tokens * outExpo(seg(tt, ...tokenCount));
      bigNumber(c, compact(v), 1000, seg(tt, 0.2, 0.6));
      rise(c, "tokens", X, 1110, seg(tt, 0.5, 1.0), { size: 68, weight: 500 });
      const wap = t.tokens / 780_000;
      if (wap >= 1) rise(c, `That's War and Peace ${compact(wap)} times over.`, X, 1230, seg(tt, 1.7, 2.3), { size: 42, color: DIM });
      // where the tokens went
      const p = outCubic(seg(tt, tokenReveals[1], 3.0));
      if (p > 0) {
        const novels = t.output / 120_000;
        const parts = [
          [`Read from cache · ${pct(t.cacheRead / Math.max(1, t.tokens))}`, t.cacheRead, ACC],
          [novels >= 1 ? `Written by AI ≈ ${compact(novels)} novels` : "Written by AI", t.output, FG],
          ["Sent fresh", t.input + t.cacheWrite, "#81818a"],
        ] as const;
        const total = Math.max(1, t.cacheRead + t.output + t.input + t.cacheWrite);
        let x = X;
        parts.forEach(([name, val, color], i) => {
          const width = (val / total) * CW * p;
          const show = seg(tt, 2.375 + i * 0.125, 2.875 + i * 0.125);
          const y = 1450 + i * 92;
          c.fillStyle = color;
          c.fillRect(x, 1340, Math.max(0, width - Math.min(4, width * 0.25)), 22);
          c.fillRect(X, y - 22, 18 * outCubic(show), 18 * outCubic(show));
          font(c, "pixel", 48);
          const available = CW - 68 - c.measureText(compact(val)).width;
          rise(c, name, X + 42, y, show, { size: fit(c, name, "sans", 40, available), color: DIM });
          rise(c, compact(val), W - X, y, show, { kind: "pixel", size: 48, color: i ? FG : ACC, align: "right" });
          x += width;
        });
      }
    },
  });

  if (o.showCost && t.cost >= 1) {
    const models = s.models.filter((m) => m.cost > 0).slice(0, 3).map((m) => ({ ...m, mark: makerMark(m.id) }));
    const maxCost = Math.max(1, ...models.map((m) => m.cost));
    const costRows = models.map((_, i) => 1.25 + i * 0.25);
    const costCount = [0.2, 1.8] as const;
    list.push({
      id: "cost",
      reveals: costRows,
      fx: [fx("count", costCount)],
      dur: 3.5,
      draw(c, tt) {
        bgCost(c, tt);
        artwork(c, "cost", tt, ACC, 390);
        label(c, "At API list prices, that's", 690, seg(tt, 0, 0.5));
        bigNumber(c, money(t.cost * outExpo(seg(tt, ...costCount))), 1000, seg(tt, 0.2, 0.6));
        rise(c, "worth of tokens", X, 1110, seg(tt, 0.5, 1.0), { size: 68, weight: 500 });
        models.forEach((m, i) => {
          const p = outCubic(seg(tt, costRows[i], costRows[i] + 0.8));
          ranking(c, 1290 + i * 144, m.name, money(m.cost), m.mark, m.cost / maxCost, p, i === 0, 50);
        });
      },
    });
  }

  const calendar = [0.5, 2.0];
  const dayCount = [0.2, 1.4] as const;
  list.push({
    id: "days",
    reveals: calendar,
    fx: [fx("count", dayCount)],
    dur: 4,
    draw(c, tt) {
      bgDays(c, tt);
      artwork(c, "days", tt, ACC, 402);
      label(c, "You showed up on", 690, seg(tt, 0, 0.5));
      bigNumber(c, String(Math.round(t.activeDays * outExpo(seg(tt, ...dayCount)))), 1000, seg(tt, 0.2, 0.6));
      rise(c, t.activeDays === 1 ? "day" : "days", X, 1110, seg(tt, 0.5, 1.0), { size: 68, weight: 500 });
      drawHeatmap(c, heat.cells, X, 1240, week - 2, 2, inOut(seg(tt, calendar[0], calendar[1])), seg(tt, 2.2, 2.6));
      // month ticks
      c.save();
      c.globalAlpha = seg(tt, 1.2, 1.8);
      font(c, "sans", 32);
      c.fillStyle = "#949494";
      for (let i = 0; i < 4; i++) c.fillText(MONTHS[i * 3], X + heat.monthCols[i * 3] * week, 1400);
      c.restore();
      if (s.streak.longest > 1) rise(c, `Longest streak · ${s.streak.longest} days in a row`, X, 1510, seg(tt, 2.3, 2.8), { size: 42 });
      if (s.busiestDay) rise(c, `Busiest day · ${shortDate(s.busiestDay.date)} (${int(s.busiestDay.prompts)} prompts)`, X, 1575, seg(tt, 2.5, 3.0), { size: 42, color: DIM });
    },
  });

  if (s.peakHour >= 0) {
    const hourBar = (h: number) => 0.375 + h / 32;
    const peakIn = [0.2, 0.7] as const;
    list.push({
      id: "hours",
      reveals: [hourBar(0), hourBar(s.peakHour)],
      fx: [fx("glyphs", peakIn)],
      dur: 3.5,
      draw(c, tt) {
        bgHours(c, tt);
        artwork(c, { hour: s.peakHour }, tt, ACC, 474);
        label(c, "Your peak hour", 690, seg(tt, 0, 0.5));
        bigNumber(c, hour12(s.peakHour), 1000, seg(tt, ...peakIn));
        const max = Math.max(...s.hours, 1);
        const bw = CW / 24;
        const base = 1440;
        const nightColor = shade(ACC, 0.42);
        for (let h = 0; h < 24; h++) {
          const p = outCubic(seg(tt, hourBar(h), hourBar(h) + 0.8));
          const bh = Math.max(4, (s.hours[h] / max) * 280 * p);
          c.fillStyle = h === s.peakHour ? ACC : h < 5 ? nightColor : "#515156";
          for (let j = 0; j < bh; j += 14)
            c.fillRect(X + h * bw + 3, base - j, bw - 6, -Math.min(11, bh - j));
        }
        c.save();
        c.globalAlpha = seg(tt, 0.8, 1.3);
        font(c, "sans", 32);
        c.fillStyle = "#949494";
        ["12 AM", "6 AM", "12 PM", "6 PM"].forEach((l, i) => c.fillText(l, X + i * 6 * bw + 3, base + 46));
        c.restore();
        const line =
          s.nightShare >= 0.08
            ? `${pct(s.nightShare)} of your prompts came after midnight.`
            : s.weekendShare >= 0.25
              ? `${pct(s.weekendShare)} of your prompts happened on weekends.`
              : `${WEEKDAYS[s.favoriteWeekday]}s were your most productive days.`;
        rise(c, line, X, 1600, seg(tt, 1.5, 2.0), { size: 42, color: DIM });
      },
    });
  }

  const multi = s.agents.length > 1 || !s.models.length;
  const rows = multi
    ? s.agents.slice(0, 5).map((a) => ({ name: a.name, mark: agentMark(a.id, a.name) as Mark | null, value: a.tokens || a.prompts, show: a.tokens ? compact(a.tokens) : int(a.prompts) + " prompts" }))
    : s.models.slice(0, 5).map((m) => ({ name: m.name, mark: makerMark(m.id), value: m.tokens, show: compact(m.tokens) }));
  if (rows.length) {
    const fav = s.models[0];
    const crewRows = rows.map((_, i) => 0.25 + i * 0.25);
    const fleet = { crew: rows.map((r, i) => ({ color: r.mark?.color, at: crewRows[i] })) };
    const max = Math.max(...rows.map((r) => r.value), 1);
    const favIn = [1.8, 2.6] as const;
    list.push({
      id: "crew",
      reveals: crewRows,
      fx: fav && multi ? [fx("glyphs", favIn)] : [],
      dur: 4,
      draw(c, tt) {
        bgCrew(c, tt);
        artwork(c, fleet, tt, ACC, 374);
        label(c, multi && s.agents.length > 1 ? `Your crew · ${s.agents.length} agents` : `You and ${s.agents[0]?.name ?? "your models"}`, 610, seg(tt, 0, 0.5));
        rows.forEach((r, i) => {
          const p = outCubic(seg(tt, crewRows[i], crewRows[i] + 0.65));
          ranking(c, 756 + i * 146, r.name, r.show, r.mark, r.value / max, p, i === 0, 54);
        });
        if (fav && multi) {
          const maker = makerMark(fav.id);
          // Leave room for the paused player's center button and the demo's bottom-right sound toggle.
          rise(c, "Favorite model", X, 1550, seg(tt, 1.6, 2.1), { size: 42, color: DIM });
          const size = Math.max(44, fit(c, fav.name, "pixel", 116, CW - (maker ? 160 : 0)));
          const off = markBeside(c, maker, X, 1718, size, seg(tt, 1.7, 2.3), 0.95);
          font(c, "pixel", size);
          pixelText(c, ellipsis(c, fav.name, CW - off), X - 4 + off, 1718, size, seg(tt, ...favIn), { seed: 5 });
          const share = `${maker?.name ? "by " + maker.name + " · " : ""}${pct(fav.tokens / Math.max(1, t.tokens))} of all your tokens`;
          rise(c, share, X, 1794, seg(tt, 2.3, 2.8), { size: fit(c, share, "sans", 38, 656), color: DIM });
        } else if (fav) {
          rise(c, `${int(t.prompts)} prompts · ${int(t.sessions)} sessions`, X, 1650, seg(tt, 1.6, 2.1), { size: 42, color: DIM });
        }
      },
    });
  }

  const tools = s.tools.slice(0, 3);
  const lines = t.linesAdded;
  const toolRows = tools.map((_, i) => 1.75 + i * 0.25);
  const craftCount = [0.2, 1.8] as const;
  list.push({
    id: "craft",
    reveals: toolRows,
    fx: [fx("count", craftCount)],
    dur: 4,
    draw(c, tt) {
      bgCraft(c, tt);
      artwork(c, "craft", tt, ACC, 390);
      if (lines > 0) {
        label(c, "Your agents wrote", 690, seg(tt, 0, 0.5));
        bigNumber(c, int(lines * outExpo(seg(tt, ...craftCount))), 1000, seg(tt, 0.2, 0.6));
        rise(c, "lines of code", X, 1110, seg(tt, 0.5, 1.0), { size: 68, weight: 500 });
      } else {
        label(c, "Your agents ran", 690, seg(tt, 0, 0.5));
        bigNumber(c, int(t.toolCalls * outExpo(seg(tt, ...craftCount))), 1000, seg(tt, 0.2, 0.6));
        rise(c, "tool calls", X, 1110, seg(tt, 0.5, 1.0), { size: 68, weight: 500 });
      }
      const langs = s.languages.slice(0, 3).map((l) => l.name);
      let y = 1250;
      if (langs.length) {
        rise(c, `Mostly ${langs.join(", ").replace(/, ([^,]*)$/, " and $1")}`, X, y, seg(tt, 1.2, 1.7), { size: 42, color: DIM });
        y += 70;
      }
      if (o.showProject && s.projects[0]) {
        font(c, "sans", 42);
        rise(c, ellipsis(c, `Most time in ${s.projects[0].name}`, CW), X, y, seg(tt, 1.4, 1.9), { size: 42, color: DIM });
        y += 70;
      }
      tools.forEach((tool, i) => {
        const p = seg(tt, toolRows[i], toolRows[i] + 0.6);
        const yy = Math.max(y + 60, 1440) + i * 110;
        font(c, "pixel", 56);
        const width = CW - c.measureText("×" + int(tool.count)).width - 30;
        const size = Math.max(36, fit(c, tool.name, "sans", 50, width, 500));
        font(c, "sans", size, 500);
        rise(c, ellipsis(c, tool.name, width), X, yy, p, { size, weight: 500 });
        rise(c, "×" + int(tool.count), W - X, yy, p, { kind: "pixel", size: 56, align: "right", color: i === 0 ? ACC : DIM });
      });
    },
  });

  const w = s.words;
  const habits: [number, string][] = [];
  if (w.interrupts) habits.push([w.interrupts, w.interrupts === 1 ? "time you hit stop mid-answer" : "times you hit stop mid-answer"]);
  if (w.please + w.thanks) habits.push([w.please + w.thanks, "pleases and thank-yous"]);
  if (w.swears) habits.push([w.swears, w.swears === 1 ? "swear word. Just one." : "swear words. They had it coming."]);
  if (w.why) habits.push([w.why, "times you asked “why?”"]);
  if (w.absolutelyRight) habits.push([w.absolutelyRight, "times you were “absolutely right”"]);
  if (w.fix) habits.push([w.fix, "times you asked for a fix"]);
  const picked = habits.slice(0, 4);
  if (picked.length || s.favoritePrompt) {
    const habitRows = Array.from({ length: picked.length + (s.favoritePrompt ? 1 : 0) }, (_, i) => 0.25 + i * BEAT);
    list.push({
      id: "habits",
      reveals: habitRows,
      fx: habitRows.map((r) => fx("glyphs", [r, r + BEAT / 1.5])),
      dur: 4.5,
      draw(c, tt) {
        bgHabits(c, tt);
        artwork(c, "habits", tt, ACC, 330);
        label(c, "Your habits", 608, seg(tt, 0, 0.5));
        picked.forEach(([n, text], i) => {
          const p = seg(tt, habitRows[i], habitRows[i] + BEAT);
          const y = 758 + i * 190;
          pixelText(c, int(n), X - 4, y + 20, fit(c, int(n), "pixel", 110, CW), p * 1.5, { seed: i + 2, color: ACCENTS[(i + 1) % ACCENTS.length] });
          rise(c, text, X, y + 90, p, { size: 40, color: DIM });
        });
        if (s.favoritePrompt) {
          const p = seg(tt, habitRows[picked.length], habitRows[picked.length] + BEAT);
          const y = 758 + picked.length * 190;
          const q = `“${s.favoritePrompt.text}”`;
          const size = Math.max(42, fit(c, q, "pixel", 96, CW));
          font(c, "pixel", size);
          pixelText(c, `“${ellipsis(c, s.favoritePrompt.text, CW - c.measureText("“”").width)}”`, X - 4, y + 20, size, p * 1.5, { seed: 11 });
          rise(c, `your catchphrase · typed ${int(s.favoritePrompt.count)} times`, X, y + 90, p, { size: 40, color: DIM });
        }
      },
    });
  }

  const a = s.archetype;
  const unlocked = unlockedAchievements(s);
  const unlockedCount = unlocked.size;
  const cols = 4;
  const badges = ACHIEVEMENTS.map((_, i) => 1.125 + i * 0.0625);
  const burstIn = [0.15, 1.3] as const, titleIn = [0.5, 1.25] as const;
  list.push({
    id: "archetype",
    reveals: badges,
    fx: [fx("burst", burstIn), fx("glyphs", titleIn)],
    dur: 4,
    draw(c, tt) {
      bgArchetype(c, tt);
      artwork(c, "archetype", tt, ACC, 532);
      // burst of pixels from the main achievement icon
      const burst = seg(tt, ...burstIn);
      if (burst > 0 && burst < 1) {
        c.fillStyle = ACC;
        for (let i = 0; i < 80; i++) {
          const ang = hash(i * 2.1) * Math.PI * 2;
          const r = 130 + outCubic(burst) * (240 + hash(i * 5.3) * 460);
          const x = W / 2 + Math.cos(ang) * r, y = 550 + Math.sin(ang) * r;
          c.globalAlpha = (1 - burst) ** 2;
          c.fillRect(Math.round(x / 12) * 12, Math.round(y / 12) * 12, 16, 16);
        }
        c.globalAlpha = 1;
      }
      rise(c, "Your achievements", W / 2, 310, seg(tt, 0, 0.45), { size: 48, color: DIM, align: "center" });
      drawIcon(c, a.id, W / 2, 532 + Math.round(8 * Math.sin(tt * Math.PI)), 288, seg(tt, 0.1, 0.85));
      const title = a.title.toUpperCase();
      const size = fit(c, title, "pixel", 112, CW + 20);
      pixelText(c, title, W / 2, 820, size, seg(tt, ...titleIn), { align: "center", seed: 21, color: ACC });
      font(c, "sans", 38);
      const l = wrap(c, a.line, CW - 40);
      l.forEach((ln, i) => rise(c, ln, W / 2, 905 + i * 54, seg(tt, 0.95 + i * 0.1, 1.45 + i * 0.1), { size: 38, color: DIM, align: "center" }));

      // all 12 achievements: unlocked ones shine in their color, locked ones stay in shadow
      const gridY = 1130;
      rise(c, `${unlockedCount} / ${ACHIEVEMENTS.length} unlocked`, W / 2, gridY - 40, seg(tt, 1.05, 1.5), { kind: "pixel", size: 36, color: DIM, align: "center" });
      const gapX = 16, gapY = 16;
      const cellW = (CW - gapX * (cols - 1)) / cols;
      const cellH = 192;
      for (let idx = 0; idx < ACHIEVEMENTS.length; idx++) {
        const [id, shortName] = ACHIEVEMENTS[idx];
        const p = outCubic(seg(tt, badges[idx], badges[idx] + 0.4));
        if (p <= 0) continue;
        const col = idx % cols, row = Math.floor(idx / cols);
        const cx = X + col * (cellW + gapX);
        const cy = gridY + row * (cellH + gapY) + (1 - p) * 20;
        const isMain = id === a.id;
        const isOpen = unlocked.has(id);
        const ic = archetypeAccent(id);
        c.save();
        c.globalAlpha = p;
        // card surface
        c.fillStyle = isMain ? shade(ic, 0.16) : isOpen ? shade(ic, 0.07) : "#070707";
        c.fillRect(cx, cy, cellW, cellH);
        c.strokeStyle = isMain ? ic : isOpen ? shade(ic, 0.5) : "#242424";
        c.lineWidth = isMain ? 3 : 1.5;
        c.strokeRect(cx + 1, cy + 1, cellW - 2, cellH - 2);
        // icon: full color if unlocked, dark silhouette if locked
        drawIcon(c, id, cx + cellW / 2, cy + 74, 80, 1, ic, !isOpen);
        // short title
        font(c, "pixel", fit(c, shortName, "pixel", 30, cellW - 12));
        c.fillStyle = isMain ? ic : isOpen ? "#d4d4d4" : "#737373";
        c.textAlign = "center";
        c.textBaseline = "alphabetic";
        c.fillText(shortName, cx + cellW / 2, cy + cellH - 22);
        c.restore();
      }
    },
  });

  const topName = multi ? s.agents[0]?.name : s.models[0]?.name;
  const topMark = multi ? (s.agents[0] ? agentMark(s.agents[0].id, s.agents[0].name) : null) : s.models[0] ? makerMark(s.models[0].id) : null;
  const summaryCells: [string, string][] = [
    ["Tokens", compact(t.tokens)],
    [o.showCost && t.cost >= 1 ? "API value" : "Sessions", o.showCost && t.cost >= 1 ? money(t.cost) : int(t.sessions)],
    ["Prompts", compact(t.prompts)],
    ["Active days", String(t.activeDays)],
    ["Peak hour", hour12(s.peakHour)],
    [multi ? "Top agent" : "Top model", topName || "—"],
  ];
  const highlights = best(s.global).filter(p => o.showCost || p.metric !== "cost");
  const rankingLine = highlights.length ? highlights.slice(0,2).map(p =>
    `${percentile(p)} ${METRICS[p.metric][0]}`).join("  ·  ") : [
    s.global && !s.global.early && typeof s.global.tokens === "number" ? `top ${topPctNum(s.global.tokens)} worldwide` : "",
    s.global?.country && typeof s.global.countryTokens === "number" ? `top ${topPctNum(s.global.countryTokens)} in ${s.global.country}` : "",
  ].filter(Boolean).join("  ·  ");
  const activityLine = [
    s.streak.longest > 1 ? `${s.streak.longest}-day streak` : "",
    lines > 0 ? `${compact(lines)} lines` : "",
    s.longestSession ? `longest run ${dur(s.longestSession.ms)}` : "",
  ]
    .filter(Boolean)
    .join("  ·  ");
  const cardCells = summaryCells.map((_, i) => 0.5 + i * 0.125);
  const brandIn = [0, 0.5] as const, cardTitleIn = [0.3, 0.9] as const;
  list.push({
    id: "summary",
    reveals: cardCells,
    fx: [fx("glyphs", brandIn), fx("glyphs", cardTitleIn)],
    dur: 5,
    draw(c, tt) {
      bgSummary(c, tt);
      artwork(c, "summary", tt, ACC, 1872);
      pixelText(c, "yearin.ai", X - 4, 250, 96, seg(tt, ...brandIn), { seed: 1 });
      rise(c, String(s.year), W - X, 250, seg(tt, 0.1, 0.5), { kind: "pixel", size: 96, align: "right", color: DIM });
      c.fillStyle = FAINT;
      c.fillRect(X, 300, CW * outCubic(seg(tt, 0.2, 0.7)), 2);
      const title = a.title;
      const ts = fit(c, title, "pixel", 88, CW - 132);
      drawIcon(c, a.id, X + 51, 394, 104, seg(tt, ...cardTitleIn));
      pixelText(c, title, X + 132, 424, ts, seg(tt, ...cardTitleIn), { seed: 4, color: ACC });
      summaryCells.forEach(([k, v], i) => {
        const col = i % 2, row = Math.floor(i / 2);
        const x = X + col * (CW / 2 + 10);
        const y = 560 + row * 212;
        const p = seg(tt, cardCells[i], cardCells[i] + 0.5);
        rise(c, k, x, y, p, { size: 40, color: DIM });
        const logo = i === 5 ? topMark : null;
        const width = CW / 2 - 24;
        const size = Math.max(36, fit(c, v, "pixel", logo ? 78 : 104, width - (logo ? 84 : 0)));
        const off = markBeside(c, logo, x, y + 120, size, p);
        font(c, "pixel", size);
        pixelText(c, ellipsis(c, v, width - off), x - 3 + off, y + 120, size, p * 1.4, { seed: i + 30 });
      });
      drawHeatmap(c, heat.cells, X, 1196, week - 2, 2, inOut(seg(tt, 1.2, 2.2)));
      [rankingLine, activityLine, s.global?.personality ? `${rarity(s.global)} share this AI personality` : ""].filter(Boolean).forEach((line, i) =>
        rise(c, line, X, 1400 + i * 62, seg(tt, 1.6, 2.1), { size: fit(c,line,"sans",40,CW), color: DIM })
      );
      rise(c, CLI_COMMAND, X, 1660, seg(tt, 2.0, 2.5), { kind: "pixel", size: 50, color: FG });
    },
  });
  return list;
}

// ── timeline ───────────────────────────────────────────────────────────────────────
const WIPE = 0.22;

export function buildTimeline(s: Stats, o: VideoOptions): Timeline {
  const list = scenes(s, o);
  let acc = 0;
  const placed = list.map((sc) => {
    const start = acc;
    acc += sc.dur;
    return { scene: sc, start, end: acc };
  });
  const duration = acc;
  const cues = placed.map((p) => p.start);
  const cellCols = 27, cellRows = 48, cw = W / cellCols, ch = H / cellRows;
  const order = new Float32Array(cellCols * cellRows);
  let orderFor = -1;
  const own = archetypeAccent(s.archetype.id);
  const pool = ACCENTS.filter((c) => c !== own);
  const sceneAccents = placed.map((p, idx) => (p.scene.id === "archetype" || p.scene.id === "summary" ? own : pool[idx % pool.length]));
  const draws = (c: Ctx, idx: number, t: number) => {
    const p = placed[idx];
    ACC = sceneAccents[idx];
    p.scene.draw(c, Math.max(0, Math.min(p.scene.dur, t - p.start)));
  };
  return {
    duration,
    cues,
    scenes: placed.map((p, i) => ({ id: p.scene.id, reveals: p.scene.reveals ?? [], fx: p.scene.fx ?? [], start: p.start, end: p.end, accent: sceneAccents[i] })),
    draw(c, t) {
      t = clamp(t, 0, duration - 1e-6);
      background(c);
      let i = placed.findIndex((p) => t < p.end);
      if (i < 0) i = placed.length - 1;
      const next = placed[i + 1];
      const prev = placed[i - 1];
      // pixel wipe across each boundary: old scene, then the new one inside the revealed cells
      let boundary = -1, from = -1, to = -1;
      if (next && t > next.start - WIPE) (boundary = next.start), (from = i), (to = i + 1);
      else if (prev && t < placed[i].start + WIPE) (boundary = placed[i].start), (from = i - 1), (to = i);
      if (boundary >= 0) {
        const f = (t - (boundary - WIPE)) / (2 * WIPE);
        if (orderFor !== to) {
          orderFor = to;
          const kind = to % 3;
          for (let r = 0; r < cellRows; r++)
            for (let k = 0; k < cellCols; k++) {
              const x = (k + 0.5) / cellCols, y = (r + 0.5) / cellRows;
              const sweep = kind === 0 ? x * 0.4 + y * 0.6 : kind === 1 ? y : 1 - y;
              order[r * cellCols + k] = sweep * 0.76 + hash(r * cellCols + k + to) * 0.14;
            }
        }
        draws(c, from, t);
        c.save();
        c.beginPath();
        for (let q = 0; q < order.length; q++) if (order[q] < f) c.rect((q % cellCols) * cw, Math.floor(q / cellCols) * ch, cw + 0.5, ch + 0.5);
        c.clip();
        background(c);
        draws(c, to, t);
        c.restore();
        c.fillStyle = sceneAccents[to];
        for (let q = 0; q < order.length; q++) {
          const d = f - order[q];
          if (d <= 0 || d >= 0.1) continue;
          const life = 1 - d * 10;
          const size = Math.round(32 * life);
          c.globalAlpha = life * 0.85;
          c.fillRect((q % cellCols + 0.5) * cw - size / 2, (Math.floor(q / cellCols) + 0.5) * ch - size / 2, size, size);
        }
        c.globalAlpha = 1;
      } else draws(c, i, t);

      // story-style progress at the top
      const n = placed.length;
      const gap = 10;
      const sw = (CW - gap * (n - 1)) / n;
      for (let k = 0; k < n; k++) {
        const p = placed[k];
        const fill = clamp((t - p.start) / (p.end - p.start));
        c.fillStyle = "#2b2b2b";
        c.fillRect(X + k * (sw + gap), 64, sw, 6);
        if (fill > 0) {
          c.fillStyle = FG;
          c.fillRect(X + k * (sw + gap), 64, sw * fill, 6);
        }
      }
      const id = placed[i].scene.id;
      if (id !== "intro" && id !== "summary") {
        font(c, "pixel", 36);
        c.fillStyle = "#939393";
        c.textAlign = "left";
        c.fillText("yearin.ai", X, 140);
        c.textAlign = "right";
        c.fillText(String(s.year), W - X, 140);
        c.textAlign = "left";
      }
    },
  };
}

/** Fonts and every brand mark the video can show, so frames draw synchronously afterwards. */
export async function loadAssets(s: Stats, base = "") {
  // every character the stats can put on screen: a font's extended Latin file only loads for text that needs it
  const text = [...new Set(JSON.stringify(s))].join("");
  await Promise.all([loadFonts(base, text), loadMarks([...s.agents.map((a) => agentMark(a.id, a.name)), ...s.models.map((m) => makerMark(m.id))])]);
}

export async function loadFonts(base = "", text = "") {
  // The pages declare both faces in CSS and preload them: wait for those instead of fetching them again.
  // Each face is split by unicode-range; asking with the text loads every file that text needs.
  text = "Aa0" + text;
  const declared = await Promise.all([document.fonts.load('400 100px "Geist Pixel"', text), document.fonts.load('500 100px "Geist"', text)])
    .then((r) => r.every((faces) => faces.length > 0))
    .catch(() => false);
  if (!declared) {
    const faces = [
      new FontFace("Geist Pixel", `url(${base}fonts/GeistPixel-Square.woff2)`),
      new FontFace("Geist", `url(${base}fonts/Geist-Variable.woff2)`, { weight: "400 560" }),
    ];
    await Promise.all(
      faces.map(async (f) => {
        try {
          document.fonts.add(await f.load());
        } catch {}
      }),
    );
  }
  glyphCache.clear();
}
