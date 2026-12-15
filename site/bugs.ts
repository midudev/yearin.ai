// Easter egg: click a planet in the hero, fly into it, and its agent takes off to squash a swarm of bugs
// crawling toward prod. A fixed shooter crossed with a horde survivor: the agent fires on its own, the
// swarm marches, dives and streams in, squashed bugs drop tokens, and every level up you pick one of three
// upgrades that stack. Every third wave a CEO shows up. The field is a 200×240 framebuffer upscaled with
// `image-rendering: pixelated` like the sky; HUD, cards and screens are HTML in the pixel font.
// Each stage and each boss has its own chiptune (bugs-music.ts). Loaded on the first click only.
import { abgr, flip, sprite, paint, silhouette, capsule, KINDS, SHIELD, SHIP, COMET, HEART, DIGITS, GEM, BIG_GEM, DUCK, ROCKET, DROPS, UPS, BOSSES } from "./bugs-art.ts";
import type { Sprite, DropId, UpId, BossDef } from "./bugs-art.ts";
import { Music, TITLE, MAIN, DUO, FINALE, CREDITS, BOSS_SONGS } from "./bugs-music.ts";
import { ensureBugsStyle } from "./bugs-style.ts";
import { escHTML as esc } from "../src/shared/format.ts";

export interface Pilot {
  name: string;
  /** the planet's lightest shade: shots, thruster, the warp */
  color: string;
  /** the agent's logo as standalone SVG markup */
  logo: string;
}
/** the planet the game was launched from, to fly into it */
export interface Launch {
  tile: HTMLElement;
  planet: HTMLCanvasElement;
  /** the planet's diameter in css px */
  size: number;
  /** Pause the landing page once the game covers it, after the warp. */
  setCovered: (covered: boolean) => void;
}

const W = 200, H = 240;
/** room the side layout's columns take beside the field: 2 × 150px, the 4px XP bar and 3 × 10px gaps (bugs-style.ts) */
const SIDE = 334;
const SY = H - 22; // the ship's top row
const SHIP_N = 13, COL = 18, ROW = 14, CY = 12;
const BEST = "yearin.ai:bugs:best", AUDIO = "yearin.ai:bugs:audio";
/** music and effects, effects only, nothing */
type Audio = "all" | "fx" | "off";
const AUDIO_NEXT: Record<Audio, Audio> = { all: "fx", fx: "off", off: "all" };
const AUDIO_LABEL: Record<Audio, string> = { all: "Music on", fx: "Music off", off: "Sound off" };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16);

const BLACK = abgr("#000000"), WHITE = abgr("#ffffff"), LIME = abgr("#c6f432"), RED = abgr("#ff4f5e");
const YELLOW = abgr("#ffd23f"), ORANGE = abgr("#ff6b35"), PINK = abgr("#ff5cd6"), CYAN = abgr("#38d9ff");
const VIOLET = abgr("#a78bff"), CLAY = abgr("#d97757"), TEAL = abgr("#19c39c"), GROUND = abgr("#262626");
const SAFETY = abgr("#7fb2ff"), GHOST = abgr("#8a8a8a");
const RAINBOW = [LIME, CYAN, VIOLET, PINK, ORANGE, YELLOW];
const STAR_TONES = ["#5c5c5c", "#333333", "#333333", "#a78bff", "#38d9ff"].map(abgr);

const SWARM = KINDS.map(([frames, c]) => frames.map((f) => sprite(flip(f), c)));
const SWARM_HIT = SWARM.map((fs) => fs.map((s) => silhouette(s, WHITE)));
const SWARM_GHOST = SWARM.map((fs) => fs.map((s) => silhouette(s, GHOST)));
const COMET_SP = sprite(COMET, "#ffd23f");
const GEMS = [sprite(GEM, "#38d9ff"), sprite(GEM, "#c6f432"), sprite(BIG_GEM, "#ff5cd6")];
const DROP_SP = Object.fromEntries(Object.entries(DROPS).map(([id, d]) => [id, capsule(d.glyph, d.color)])) as Record<DropId, Sprite>;
const BOSS_SP = BOSSES.map((b) => paint(b.face, b.pal));
const BOSS_HIT = BOSS_SP.map((s) => silhouette(s, WHITE));
const LINTER_SP = paint(["###", "#w#", "###"], { "#": "#c6f432", w: "#ffffff" });
const SHIELD_ICON = ["#######", "#.....#", "#.###.#", "#..#..#", "#..#..#", "#.....#", "#######"];
const HP = [10, 16, 16, 10, 10]; // per kind of bug, wave 1
const XPV = [3, 2, 2, 1, 1];
const LAYOUTS = [
  ["########", "########", "########", "########", "########"],
  ["########", ".######.", "..####..", ".######.", "########"],
  ["##....##", "###..###", "########", "###..###", "##....##"],
  ["...##...", "..####..", ".######.", "########", "########"],
  ["########", "#......#", "#.####.#", "#......#", "########"],
  ["#.#.#.#.", "########", ".#.#.#.#", "########", "#.#.#.#."],
];
const TITLES: [number, string][] = [
  [15000, "The Almost Legend"],
  [7000, "The Exterminator"],
  [3000, "The Debugger"],
  [1000, "The Bug Hunter"],
  [0, "The Intern"],
];
const SAFETY_LINE = "Deploying a safety layer.";
/** a finite campaign: a boss every third wave, two of them at once on wave 12, all three on the last one */
const LAST_WAVE = 15;
const bossCount = (w: number) => (w === LAST_WAVE ? 3 : w === 12 ? 2 : w % 3 === 0 ? 1 : 0);
// what they say when they share the stage, and when the others are gone
const DUO_LINES: Record<string, string> = { elon: "Fine, two of us. Still my game.", sam: "Let's call it a strategic partnership.", dario: "I'm only here to make sure this goes safely." };
const TRIO_LINES: Record<string, string> = { elon: "Board meeting. I'm the chairman.", sam: "Agenda item one: you.", dario: "Let's align on how to stop you." };
const ALONE_LINES: Record<string, string> = { elon: "More market share for me.", sam: "We'll absorb their team.", dario: "That was... a concerning outcome." };

const storeGet = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const pad = (n: number) => String(n).padStart(6, "0");
const rnd = Math.random;
const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const icon = (rows: string[], color: string) =>
  `<svg viewBox="0 0 ${rows[0].length} ${rows.length}" fill="${color}" shape-rendering="crispEdges" aria-hidden="true">${rows
    .flatMap((r, y) => [...r].map((ch, x) => (ch === "#" ? `<rect x="${x}" y="${y}" width="1" height="1"/>` : "")))
    .join("")}</svg>`;

async function loadImage(svg: string): Promise<HTMLImageElement | null> {
  if (!svg) return null;
  try {
    const img = new Image();
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    await img.decode();
    return img;
  } catch {
    return null;
  }
}
/** The agent's logo as a tiny sprite: hard alpha, dark marks lifted to the planet's color. */
function logoSprite(img: HTMLImageElement | null, tint: number): Sprite | null {
  if (!img) return null;
  const cv = document.createElement("canvas");
  cv.width = cv.height = SHIP_N;
  const ctx = cv.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, SHIP_N, SHIP_N);
  const d = ctx.getImageData(0, 0, SHIP_N, SHIP_N).data;
  const px = new Uint32Array(SHIP_N * SHIP_N);
  let solid = 0;
  for (let i = 0; i < px.length; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
    if (d[i * 4 + 3] < 110) continue;
    solid++;
    px[i] = r * 0.3 + g * 0.59 + b * 0.11 < 50 ? tint : (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;
  }
  return solid > 12 ? { w: SHIP_N, h: SHIP_N, px } : null;
}

// ── sound: tiny synth blips, made on the fly ─────────────────────────────────────────
class Sfx {
  ac: AudioContext | null = null;
  out: GainNode | null = null;
  hiss: AudioBuffer | null = null;
  muted = false;
  last = new Map<string, number>();
  start() {
    try {
      this.ac = new AudioContext();
      this.out = this.ac.createGain();
      this.out.gain.value = 1;
      this.out.connect(this.ac.destination);
      const len = this.ac.sampleRate;
      this.hiss = this.ac.createBuffer(1, len, len);
      const ch = this.hiss.getChannelData(0);
      for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;
    } catch {
      this.ac = null;
    }
  }
  /** at most one of this sound every `ms` */
  gate(key: string, ms: number) {
    const now = performance.now();
    if (now - (this.last.get(key) || 0) < ms) return false;
    this.last.set(key, now);
    return true;
  }
  tone(f0: number, f1: number, dur: number, type: OscillatorType = "square", vol = 0.03, at = 0) {
    const ac = this.ac;
    if (!ac || this.muted) return;
    const t = ac.currentTime + at;
    const o = ac.createOscillator(), g = ac.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  noise(dur: number, vol: number, f0: number, f1 = 120) {
    const ac = this.ac;
    if (!ac || this.muted || !this.hiss) return;
    const t = ac.currentTime;
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = this.hiss;
    f.type = "lowpass";
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.out!);
    s.start(t, Math.random() * 0.4);
    s.stop(t + dur);
  }
  notes(fs: number[], step: number, type: OscillatorType = "square", vol = 0.03, at = 0) {
    fs.forEach((f, i) => this.tone(f, f * 0.98, step * 1.1, type, vol, at + i * step));
  }
  warp() {
    const ac = this.ac;
    if (!ac || this.muted || !this.hiss) return;
    this.tone(70, 900, 1.25, "sawtooth", 0.035);
    this.tone(140, 1800, 1.25, "square", 0.012);
    const t = ac.currentTime;
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = this.hiss;
    f.type = "bandpass";
    f.Q.value = 2;
    f.frequency.setValueAtTime(200, t);
    f.frequency.exponentialRampToValueAtTime(5000, t + 1.2);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 1.1);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
    s.connect(f).connect(g).connect(this.out!);
    s.start(t);
    s.stop(t + 1.5);
  }
  /** browsers may start it suspended when it wasn't made right inside the click */
  wake() {
    if (this.ac?.state === "suspended") this.ac.resume().catch(() => {});
  }
  close() {
    this.ac?.close().catch(() => {});
  }
}

// ── the way in: the page warps into the planet you clicked ──────────────────────────
/** Resolves once the planet fills the screen; the warp canvas then dissolves away on its own. */
function warp(from: Launch, color: string, logo: HTMLImageElement | null): Promise<void> {
  return new Promise((done) => {
    const PX = 3;
    const cv = document.createElement("canvas");
    cv.className = "bugs-warp";
    cv.setAttribute("aria-hidden", "true");
    const VW = (cv.width = Math.ceil(innerWidth / PX));
    const VH = (cv.height = Math.ceil(innerHeight / PX));
    document.body.append(cv);
    const ctx = cv.getContext("2d")!;
    ctx.imageSmoothingEnabled = false;
    const r = from.planet.getBoundingClientRect();
    const p0x = (r.left + r.width / 2) / PX, p0y = (r.top + r.height / 2) / PX;
    const pw = r.width / PX, ph = r.height / PX, disc = from.size / PX;
    const kEnd = (Math.hypot(VW, VH) / disc) * 1.15;
    from.tile.style.visibility = "hidden";
    const stars = Array.from({ length: 180 }, () => ({ a: rnd() * Math.PI * 2, d: 4 + rnd() * 30, v: 0.6 + rnd() * 1.6, c: rnd() < 0.75 ? "#ffffff" : pick(["#c6f432", "#38d9ff", "#ff5cd6", "#ffd23f", color]) }));
    const T = 1.2, start = performance.now();
    let fade: ImageData | null = null, fadeT = 0, resolved = false;
    const land = () => {
      if (resolved) return;
      resolved = true;
      from.tile.style.visibility = "";
      done();
    };

    const frame = (now: number) => {
      const t = (now - start) / 1000;
      if (!fade) {
        const k = Math.min(1, t / T), e = k * k * k, m = Math.min(1, k * 1.4);
        const cx = p0x + (VW / 2 - p0x) * m, cy = p0y + (VH / 2 - p0y) * m;
        ctx.clearRect(0, 0, VW, VH);
        // the page goes dark
        ctx.globalAlpha = Math.min(1, k * 1.6);
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, VW, VH);
        // hyperspace: stars streak out of the planet
        ctx.globalAlpha = Math.min(1, t * 3);
        for (const s of stars) {
          const d0 = s.d * (1 + t * t * 9 * s.v), d1 = s.d * (1 + Math.max(0, t - 0.06) ** 2 * 9 * s.v);
          const x0 = cx + Math.cos(s.a) * d1, y0 = cy + Math.sin(s.a) * d1, x1 = cx + Math.cos(s.a) * d0, y1 = cy + Math.sin(s.a) * d0;
          const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0)));
          ctx.fillStyle = s.c;
          for (let i = 0; i <= n; i++) ctx.fillRect(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), 1, 1);
        }
        // a pixel shockwave from the click
        if (t < 0.4) {
          const rad = disc / 2 + t * 90, q = Math.round(rad * 5);
          ctx.globalAlpha = 1 - t / 0.4;
          ctx.fillStyle = color;
          for (let i = 0; i < q; i++) {
            if (i % 3 === 0) continue;
            const a = (i / q) * Math.PI * 2;
            ctx.fillRect(Math.round(p0x + Math.cos(a) * rad), Math.round(p0y + Math.sin(a) * rad), 1, 1);
          }
        }
        // and in we go: the planet's own pixels grow until they fill the screen
        const s = Math.exp(Math.log(kEnd) * e) * (1 + Math.max(0, 0.12 - t) * 1.5);
        ctx.globalAlpha = 1;
        ctx.drawImage(from.planet, Math.round(cx - (pw * s) / 2), Math.round(cy - (ph * s) / 2), Math.round(pw * s), Math.round(ph * s));
        if (logo && k < 0.6) {
          ctx.globalAlpha = 1 - k / 0.6;
          const ls = disc * 0.48 * s;
          ctx.drawImage(logo, Math.round(cx - ls / 2), Math.round(cy - ls / 2), Math.round(ls), Math.round(ls));
        }
        // a flash in the planet's color as we land
        if (k > 0.8) {
          ctx.globalAlpha = (k - 0.8) / 0.2;
          ctx.fillStyle = color;
          ctx.fillRect(0, 0, VW, VH);
        }
        ctx.globalAlpha = 1;
        if (k >= 1) {
          fade = ctx.getImageData(0, 0, VW, VH);
          fadeT = t;
          land();
        }
      } else {
        // dissolve into the game, 4×4 ordered dither
        const j = (t - fadeT) / 0.45;
        const px = new Uint32Array(fade.data.buffer);
        for (let y = 0; y < VH; y++) for (let x = 0; x < VW; x++) if (BAYER[(y & 3) * 4 + (x & 3)] < j) px[y * VW + x] = 0;
        ctx.putImageData(fade, 0, 0);
        if (j >= 1) return cv.remove();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    // never get stuck behind the warp if frames stop (hidden tab)
    setTimeout(() => {
      if (resolved) return;
      cv.remove();
      land();
    }, 2500);
  });
}

// ── the game ────────────────────────────────────────────────────────────────────────
interface Bug {
  k: number; // kind of bug
  r: number;
  c: number; // slot in the formation
  hp: number;
  max: number;
  x: number;
  y: number;
  mode: "form" | "dive" | "back" | "free";
  t: number;
  fired: boolean;
  dead: boolean;
  flash: number;
  ocd: number; // linter hit cooldown
}
interface Shot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  dmg: number;
  kind: 0 | 1 | 2 | 3; // main, missile, fork shell, shard
  t: number;
  pierce: number;
  hit?: Set<Bug>;
  aim?: Bug | null;
}
type BoltKind = "bolt" | "rocket" | "token" | "orb" | "pellet" | "wall";
interface Bolt {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kind: BoltKind;
}
const BOLT_BOX: Record<BoltKind, [number, number]> = { bolt: [3, 5], rocket: [3, 7], token: [3, 3], orb: [3, 3], pellet: [2, 2], wall: [2, 2] };
interface Shield {
  x: number;
  y: number;
  mask: Uint8Array;
}
interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  max: number;
  c: number;
}
interface Boss {
  def: BossDef;
  i: number;
  k: number; // place in its group
  n: number; // bosses in the group
  rage: number; // attacks faster once the others are gone
  x: number;
  y: number;
  hp: number;
  max: number;
  t: number;
  enter: number;
  a: number;
  b: number;
  flash: number;
  dying: number;
  sayT: number;
  safety: number;
  safetyT: number;
  drops: number;
}
type State = "title" | "play" | "level" | "clear" | "over" | "won";
type Box = { x: number; y: number; w: number; h: number };
const SW = SHIELD[0].length, SH = SHIELD.length;

let open = false;

export async function play(pilot: Pilot, from?: Launch) {
  if (open) return;
  open = true;
  ensureBugsStyle();
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const touch = matchMedia("(pointer: coarse)").matches;
  const before = document.activeElement as HTMLElement | null;
  const overflow = document.documentElement.style.overflow;
  document.documentElement.style.overflow = "hidden";
  const sfx = new Sfx();
  sfx.start();
  const savedAudio = storeGet(AUDIO) as Audio;
  let audio: Audio = savedAudio in AUDIO_NEXT ? savedAudio : "all";
  sfx.muted = audio === "off";
  const music = sfx.ac ? new Music(sfx.ac) : null;
  const logo = await loadImage(pilot.logo);
  const warped = !!from && !reduce;
  if (warped) {
    sfx.warp();
    await warp(from!, pilot.color, logo);
  }

  const root = document.createElement("div");
  root.className = warped ? "bugs warped" : "bugs";
  root.tabIndex = -1;
  root.setAttribute("role", "dialog");
  root.setAttribute("aria-modal", "true");
  root.setAttribute("aria-label", "Squash the bugs, a minigame");
  root.innerHTML = `<div class="bugs-box">
    <div class="bugs-hud bugs-score px">
      <span>Score <b data-score>000000</b></span>
      <span class="bugs-mult" data-mult></span>
    </div>
    <div class="bugs-hud bugs-run px">
      <span>Lv <b data-level>1</b></span>
      <span>Wave <b data-wave>1</b></span>
      <span class="bugs-lives" data-lives></span>
      <span class="bugs-best">Best <b data-best>000000</b></span>
    </div>
    <div class="bugs-ctl px">
      <button type="button" class="bugs-btn" data-mute></button>
      <button type="button" class="bugs-btn" data-close aria-label="Close the game">Esc</button>
    </div>
    <div class="bugs-xp" aria-hidden="true"><i data-xp></i></div>
    <div class="bugs-stage">
      <canvas class="bugs-cv" width="${W}" height="${H}"></canvas>
      <div class="bugs-boss" data-boss hidden></div>
      <p class="bugs-toast px" data-toast hidden></p>
      <p class="bugs-say" data-say hidden></p><p class="bugs-say" data-say hidden></p><p class="bugs-say" data-say hidden></p>
      <div class="bugs-screen" data-screen></div>
    </div>
    <div class="bugs-foot">
      <button type="button" class="bugs-vibe px" data-vibe><span>Vibe</span><i><b data-vibe-bar></b></i>${touch ? "" : "<kbd>E</kbd>"}</button>
      <span class="bugs-kit" data-kit></span>
      <span class="bugs-help">${(touch ? ["Drag anywhere to move", "it fires on its own"] : ["← → or mouse", "Space dash", "E vibe", "P pause"]).map((s) => `<span>${s}</span>`).join("")}</span>
    </div>
  </div>`;
  document.body.append(root);
  from?.setCovered(true);
  const $ = <T extends HTMLElement>(s: string) => root.querySelector<T>(s)!;
  const box = $(".bugs-box"), stage = $(".bugs-stage"), cv = $<HTMLCanvasElement>("canvas"), scr = $("[data-screen]");
  const $score = $("[data-score]"), $mult = $("[data-mult]"), $level = $("[data-level]"), $wave = $("[data-wave]"), $best = $("[data-best]"), $lives = $("[data-lives]");
  const $xp = $("[data-xp]"), $vibe = $<HTMLButtonElement>("[data-vibe]"), $vibeBar = $("[data-vibe-bar]"), $kit = $("[data-kit]");
  const $boss = $("[data-boss]"), $says = [...root.querySelectorAll<HTMLElement>("[data-say]")];
  const $toast = $("[data-toast]"), $mute = $<HTMLButtonElement>("[data-mute]");
  root.focus({ preventScroll: true });

  const ctx = cv.getContext("2d", { alpha: false })!;
  const img = ctx.createImageData(W, H);
  const fb = new Uint32Array(img.data.buffer);
  let ox = 0, oy = 0;
  const put = (x: number, y: number, c: number) => {
    x = Math.round(x) + ox;
    y = Math.round(y) + oy;
    if (x >= 0 && y >= 0 && x < W && y < H) fb[y * W + x] = c;
  };
  /** a sprite; `fade` 0..1 dithers it away */
  const blit = (sp: Sprite, x: number, y: number, fade = 0) => {
    x = Math.round(x) + ox;
    y = Math.round(y) + oy;
    for (let j = 0; j < sp.h; j++) {
      const Y = y + j;
      if (Y < 0 || Y >= H) continue;
      for (let i = 0; i < sp.w; i++) {
        const c = sp.px[j * sp.w + i], X = x + i;
        if (!c || X < 0 || X >= W || (fade && BAYER[(Y & 3) * 4 + (X & 3)] < fade)) continue;
        fb[Y * W + X] = c;
      }
    }
  };
  const line = (x0: number, y0: number, x1: number, y1: number, c: number, jitter = 0) => {
    const n = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= n; i++) put(x0 + ((x1 - x0) * i) / n + (jitter ? (rnd() - 0.5) * jitter : 0), y0 + ((y1 - y0) * i) / n, c);
  };

  // whole art pixels when there's room for 3× or more; below that, any size beats a tiny field
  const whole = (s: number) => (s >= 3 ? Math.floor(s) : s);
  const size = (s: number, side: boolean) => {
    root.classList.toggle("side", side);
    // too narrow for one HUD row: score and buttons on top, the run's stats below
    root.classList.toggle("tight", !side && W * s < 620);
    cv.style.width = stage.style.width = `${W * s}px`;
    cv.style.height = `${H * s}px`;
    box.style.width = side ? "" : `${W * s}px`;
  };
  const fit = () => {
    const iw = innerWidth - 24, ih = innerHeight - 24;
    // stacked: HUD above the field and controls below, as tall as they wrap at that width
    let s = Math.min(iw / W, (ih - 88) / H);
    for (let i = 0; i < 4; i++) {
      size(whole(s), false);
      const n = Math.min(iw / W, (ih - box.offsetHeight + cv.offsetHeight) / H);
      if (n >= s - 0.01) break;
      s = n;
    }
    // short, wide windows: HUD and controls in columns either side, so the field takes the whole height
    const side = whole(Math.min((iw - SIDE) / W, ih / H));
    if (side > whole(s) * 1.15) size(side, true);
  };

  const tint = abgr(pilot.color);
  const ship = logoSprite(logo, tint) || sprite(SHIP, tint);
  const shipRainbow = RAINBOW.map((c) => silhouette(ship, c));

  // ── run state ──
  let state: State = "title", paused = false;
  let t = 0, time = 0, score = 0, wave = 1, lives = 3, maxLives = 3, level = 1, xp = 0, need = 11, kills = 0, pending = 0;
  let best = Number(storeGet(BEST)) || 0;
  const lv = {} as Record<UpId, number>, cds = {} as Record<UpId, number>;
  let sx = W / 2 - SHIP_N / 2, lastDir = 1, moving = 0, inv = 0, dashT = 0, dashCd = 0, dashDir = 1, shieldOn = false, shieldT = 0, muzzle = 0;
  let vibe = 0, vibeT = 0, laserTick = 0, combo = 0, comboT = 0, streak = 0, streakT = 0;
  let target: number | null = null, holding = false;
  const keys = new Set<string>();
  let bugs: Bug[] = [], shields: Shield[] = [];
  let fx = 0, fy = 0, dir = 1, stepAcc = 0, frame = 0, fireT = 0, diveT = 0, streamT = 0;
  const shots: Shot[] = [], bolts: Bolt[] = [], beams: { x: number; w: number; t: number; tick: number }[] = [];
  const gems: { x: number; y: number; vx: number; vy: number; v: number; pull: boolean; t: number }[] = [];
  const drops: { x: number; y: number; vy: number; id: DropId; t: number }[] = [];
  const zaps: { pts: number[]; t: number }[] = [], ghosts: { x: number; y: number; vx: number; vy: number; k: number; t: number }[] = [];
  const trail: { x: number; t: number }[] = [];
  let bits: Bit[] = [];
  const pops: { x: number; y: number; t: number; s: string; c: number }[] = [];
  let comet: { x: number; d: number } | null = null, cometT = 0, duck: { x: number; t: number } | null = null;
  let bosses: Boss[] = [], order: BossDef[] = [...BOSSES], bossPhase = 0;
  let eventT = 0, evented = false, slowT = 0, fridayT = 0, machineT = 0;
  let shake = 0, flashT = 0, freeze = 0, clearT = 0, overAt = 0, levelAt = 0, sel = 0, toastT = 0;
  const sayTs = [0, 0, 0];
  let choices: UpId[] = [];
  const stars = Array.from({ length: 50 }, () => ({ x: rnd() * W, y: rnd() * H, v: 2 + rnd() * 8, c: pick(STAR_TONES), tw: rnd() * 6.28 }));

  const dmgMul = () => 1 + 0.2 * (lv.prompt || 0);
  const cdMul = () => Math.max(0.5, 1 - 0.1 * (lv.ci || 0));
  const magnet = () => 16 + 10 * (lv.context || 0);
  const speed = () => 100 * (1 + 0.12 * (lv.coffee || 0));
  const slow = () => (slowT > 0 ? 0.45 : 1);
  const mid = () => sx + SHIP_N / 2;
  const mult = () => Math.min(5, 1 + Math.floor(combo / 8));

  // ── HTML bits ──
  const shown = { xp: -1, vibe: -1, boss: "" };
  const hud = () => {
    $score.textContent = pad(score);
    $level.textContent = String(level);
    $wave.textContent = `${wave}/${LAST_WAVE}`;
    $best.textContent = pad(Math.max(best, score));
    const m = mult();
    $mult.textContent = m > 1 ? `x${m}` : "";
    $lives.innerHTML = Array.from({ length: maxLives }, (_, i) => icon(HEART, i < lives ? "#ff6fae" : "#262626")).join("") + icon(SHIELD_ICON, "#ffffff").replace("<svg", `<svg class="bugs-shield${shieldOn ? "" : " off"}"`);
    $lives.setAttribute("aria-label", `${lives} ${lives === 1 ? "life" : "lives"} left`);
  };
  const bars = () => {
    const x = Math.round((xp / need) * 100);
    if (x !== shown.xp) $xp.style.setProperty("--xp", `${(shown.xp = x)}%`);
    const v = vibeT > 0 ? Math.round((vibeT / 5) * 100) : Math.round(vibe * 100);
    if (v !== shown.vibe) {
      $vibeBar.style.width = `${(shown.vibe = v)}%`;
      $vibe.classList.toggle("ready", vibe >= 1 && vibeT <= 0);
      $vibe.classList.toggle("on", vibeT > 0);
    }
    const b = bosses.map((q) => Math.round((q.hp / q.max) * 400)).join();
    if (b !== shown.boss) {
      shown.boss = b;
      $boss.hidden = !bosses.length;
      bosses.forEach((q, k) => $boss.children[k]?.querySelector("b")?.style.setProperty("width", `${(q.hp / q.max) * 100}%`));
    }
  };
  /** one health bar per boss on stage */
  const bossRows = () => {
    $boss.innerHTML = bosses.map((q) => `<div><span class="px">${esc(q.def.name)}</span><i><b></b></i></div>`).join("");
    $boss.style.setProperty("--n", String(Math.max(1, bosses.length)));
    shown.boss = "";
  };
  const kit = () => {
    $kit.innerHTML = (Object.keys(UPS) as UpId[])
      .filter((id) => lv[id])
      .map((id) => `<span title="${esc(UPS[id].name)} · Lv ${lv[id]}" style="color:${UPS[id].color}">${icon(UPS[id].icon, UPS[id].color)}<b>${lv[id]}</b></span>`)
      .join("");
    fit();
  };
  const setAudio = (a: Audio) => {
    audio = a;
    sfx.muted = a === "off";
    music?.setMuted(a !== "all");
    try {
      localStorage.setItem(AUDIO, a);
    } catch {}
    $mute.textContent = AUDIO_LABEL[a];
    $mute.setAttribute("aria-label", `${AUDIO_LABEL[a]}. Switch to ${AUDIO_LABEL[AUDIO_NEXT[a]].toLowerCase()}`);
    fit();
  };
  setAudio(audio);
  /** the main theme carries on through every regular wave without restarting; each boss fight has its own */
  const waveMusic = () => {
    const n = bossCount(wave);
    music?.play(n === 3 ? FINALE : n === 2 ? DUO : n === 1 ? BOSS_SONGS[order[(wave / 3 - 1) % order.length].id] : MAIN);
  };
  const show = (html: string) => {
    scr.innerHTML = html;
    scr.hidden = !html;
  };
  const toast = (text: string, color = "#c6f432") => {
    $toast.textContent = text;
    $toast.style.color = color;
    $toast.hidden = false;
    $toast.classList.remove("in");
    void $toast.offsetWidth;
    $toast.classList.add("in");
    toastT = 2.6;
  };
  const placeSay = (b: Boss) => {
    const el = $says[b.k], sp = BOSS_SP[b.i], edge = b.n > 1 ? 17 : 24;
    el.style.left = `${clamp(((b.x + sp.w / 2) / W) * 100, edge, 100 - edge)}%`;
    el.style.top = `${((b.y + sp.h + 4) / H) * 100}%`;
  };
  const say = (b: Boss, text: string) => {
    const el = $says[b.k];
    el.textContent = text;
    el.hidden = false;
    el.classList.toggle("narrow", b.n > 1);
    sayTs[b.k] = 3;
    placeSay(b);
  };

  // ── effects ──
  const burst = (sp: Sprite, x0: number, y0: number, force: number, white: number) => {
    const cx = x0 + sp.w / 2, cy = y0 + sp.h / 2;
    for (let i = 0; i < sp.px.length; i++) {
      if (!sp.px[i]) continue;
      const x = x0 + (i % sp.w), y = y0 + Math.floor(i / sp.w);
      const a = Math.atan2(y - cy + 0.01, x - cx) + (rnd() - 0.5) * 0.9, v = force * (0.35 + rnd());
      bits.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 0, max: 0.3 + rnd() * 0.55, c: rnd() < white ? WHITE : sp.px[i] });
    }
  };
  const sparks = (x: number, y: number, n: number, c: number, v = 40) => {
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, s = v * (0.3 + rnd());
      bits.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0, max: 0.15 + rnd() * 0.3, c });
    }
  };
  const pop = (x: number, y: number, s: string, c: number) => {
    if (pops.length > 36) pops.shift();
    pops.push({ x, y, t: 0, s, c });
  };

  // ── waves ──
  const place = (b: Bug) => {
    b.x = fx + b.c * COL;
    b.y = fy + b.r * ROW;
  };
  const spawnBosses = () => {
    const n = bossCount(wave);
    const defs = n === 1 ? [order[(wave / 3 - 1) % order.length]] : order.slice(0, n);
    // together each has less health, and they take turns attacking (see updateBoss)
    const hp = Math.round((480 + wave * 45) * [1, 1, 0.75, 0.62][n]);
    bosses = defs.map((def, k) => ({ def, i: BOSSES.indexOf(def), k, n, rage: 1, x: W / 2 - 12, y: -34, hp, max: hp, t: 0, enter: 1.8 + k * 0.7, a: 1.5 + k * 0.8, b: 3 + k * 1.1, flash: 0, dying: 0, sayT: 7 + k * 2.6, safety: 0, safetyT: 6 + k * 2, drops: 2 }));
    bossPhase = 0;
    bossRows();
    toast(n === 3 ? "Final wave: the whole board is here" : n === 2 ? "Warning: two CEOs at once" : `Warning: ${defs[0].name} approaching`, "#ff4f5e");
    for (let i = 0; i < 2 + n; i++) sfx.tone(110, 104, 0.12, "sawtooth", 0.05, i * 0.3);
  };
  const newWave = () => {
    bugs = [];
    shots.length = bolts.length = beams.length = ghosts.length = 0;
    duck = comet = null;
    bosses = [];
    bossRows();
    cometT = 8 + rnd() * 8;
    evented = false;
    eventT = 7 + rnd() * 8;
    fireT = 1.6;
    diveT = 5;
    streamT = 8;
    dir = 1;
    stepAcc = frame = 0;
    shields = [1, 2, 3, 4].map((i) => ({ x: Math.round((W * i) / 5 - SW / 2), y: SY - 30, mask: Uint8Array.from(SHIELD.join(""), (ch) => (ch === "#" ? 1 : 0)) }));
    if (bossCount(wave)) return spawnBosses();
    const L = LAYOUTS[(wave - 1 - Math.floor(wave / 3)) % LAYOUTS.length];
    const hpMul = 1 + 0.4 * (wave - 1);
    for (let r = 0; r < 5; r++)
      for (let c = 0; c < 8; c++) {
        if (L[r][c] !== "#") continue;
        const hp = Math.round(HP[r] * hpMul * (wave >= 4 && (r === 1 || r === 2) ? 1.6 : 1));
        bugs.push({ k: r, r, c, hp, max: hp, x: 0, y: 0, mode: "form", t: 0, fired: false, dead: false, flash: 0, ocd: 0 });
      }
    fx = Math.round((W - (7 * COL + 11)) / 2);
    fy = 24 + Math.min(wave - 1, 8) * 3;
    for (const b of bugs) place(b);
  };
  const newGame = () => {
    score = kills = time = combo = 0;
    wave = level = 1;
    lives = maxLives = 3;
    xp = pending = vibe = vibeT = 0;
    need = 11;
    for (const id of Object.keys(UPS) as UpId[]) {
      lv[id] = 0;
      cds[id] = 0.5;
    }
    lv.main = 1;
    shieldOn = false;
    gems.length = drops.length = trail.length = 0;
    slowT = fridayT = machineT = 0;
    order = [...BOSSES].sort(() => rnd() - 0.5);
    newWave();
    waveMusic();
    sx = W / 2 - SHIP_N / 2;
    inv = 1;
    state = "play";
    paused = false;
    show("");
    hud();
    kit();
  };
  const waveClear = (beat?: string) => {
    state = "clear";
    if (beat) music?.stop(0.4);
    clearT = 2.2;
    bolts.length = 0;
    for (const g of gems) g.pull = true;
    for (const d of drops) d.t = 99;
    const next = wave + 1, n = bossCount(next);
    hud();
    sfx.notes([523, 659, 784, 1047], 0.09);
    show(`<p class="px bugs-kicker">${beat ? esc(beat) : `Wave ${wave} squashed`}</p>
      <h2 class="px">${n === 3 ? "Final wave" : n ? "Boss incoming" : `Wave ${next}`}</h2>
      <p>${n === 3 ? "The whole board is coming. All three at once." : n === 2 ? "Two CEOs. One stage." : n ? "Rumor says a CEO wants a word with you." : pick(["They're faster now.", "More bugs. Same prod.", "Someone merged without a review.", "The backlog keeps growing."])}</p>`);
  };
  const titleHTML = () => `<p class="px bugs-kicker">You found the easter egg</p>
    <h2 class="px">Squash the <span class="hl">bugs</span></h2>
    <p>A swarm is crawling toward prod. <b style="color:${esc(pilot.color)}">${esc(pilot.name)}</b> fires on its own: dodge, grab the tokens, level up and stack upgrades.</p>
    <ul class="bugs-legend px">${[0, 1, 3].map((k) => `<li>${icon(flip(KINDS[k][0][0]), KINDS[k][1])}${KINDS[k][2]}</li>`).join("")}<li>${icon(GEM, "#38d9ff")}xp</li></ul>
    <p class="bugs-rumor">${LAST_WAVE} waves. A CEO shows up every third one, and they don't come alone at the end.</p>
    <p class="px bugs-go">${touch ? "Tap to start" : "Press Space to start"}</p>`;
  const gameOver = () => {
    burst(ship, sx, SY, 80, 0.3);
    shake = 0.6;
    sfx.noise(0.8, 0.14, 900);
    state = "over";
    overAt = t;
    vibeT = 0;
    music?.stop(0.5);
    const record = score > best;
    if (record) {
      best = score;
      try {
        localStorage.setItem(BEST, String(best));
      } catch {}
    }
    hud();
    sfx.notes([392, 330, 262, 196], 0.16, "triangle", 0.05, 0.4);
    show(`<p class="px bugs-kicker">${esc(pilot.name)} crashed on wave ${wave}/${LAST_WAVE}</p>
      <p class="px bugs-sub">Your title</p>
      <h2 class="px">${TITLES.find(([min]) => score >= min)![1]}</h2>
      ${ending(record)}`);
  };
  const ending = (record: boolean) => {
    const m = Math.floor(time / 60), s = Math.floor(time % 60);
    return `<p class="px bugs-stats">${score.toLocaleString("en-US")} pts · lv ${level} · ${m}:${String(s).padStart(2, "0")} · ${kills} bugs${record ? ` · <span class="bugs-new">new best!</span>` : ""}</p>
      <button type="button" class="copy-btn" data-again>Play again</button>
      <p class="bugs-hint">${touch ? "Tap to play again" : "Enter to play again · Esc to leave"}</p>`;
  };
  /** the last boss is down: the game is over, and you won it */
  const victory = () => {
    state = "won";
    overAt = t;
    vibeT = 0;
    bolts.length = drops.length = 0;
    // the tokens left on screen count now, then fly home for show
    for (const g of gems) {
      score += g.v;
      g.v = 0;
      g.pull = true;
    }
    music?.play(CREDITS);
    const record = score > best;
    if (record) {
      best = score;
      try {
        localStorage.setItem(BEST, String(best));
      } catch {}
    }
    hud();
    sfx.notes([523, 659, 784, 1047, 784, 1047, 1319, 1568], 0.1, "square", 0.04, 0.3);
    show(`<p class="px bugs-kicker">All ${LAST_WAVE} waves cleared</p>
      <h2 class="px">Prod is <span class="hl">bug-free</span></h2>
      <p>The board has been dissolved. ${esc(pilot.name)} ships on a Friday and nothing breaks.</p>
      <p class="px bugs-sub">Your title</p>
      <p class="px bugs-final">The Zero-Bug Legend</p>
      ${ending(record)}`);
  };

  // ── level ups ──
  const gain = (v: number) => {
    xp += v;
    score += v;
    if (vibeT <= 0) vibe = Math.min(1, vibe + v * 0.009);
    while (xp >= need) {
      xp -= need;
      level++;
      need = 6 + level * 5;
      pending++;
      hud();
    }
  };
  const renderLevel = () => {
    show(`<p class="px bugs-kicker bugs-lvl">Level up · Lv ${level - pending + 1}</p>
      <h2 class="px">Pick an upgrade</h2>
      <div class="bugs-cards">${choices
        .map((id, i) => {
          const u = UPS[id], l = lv[id] || 0;
          return `<button type="button" class="bugs-card${i === sel ? " on" : ""}" data-pick="${i}" style="--c:${u.color}">${icon(u.icon, u.color)}<span><b class="px">${esc(u.name)}</b><small class="px">${l ? `Lv ${l} → ${l + 1}` : u.kind === "weapon" ? "New weapon" : "New"}</small><em>${esc(u.next(l))}</em></span>${touch ? "" : `<kbd class="px">${i + 1}</kbd>`}</button>`;
        })
        .join("")}</div>`);
  };
  const openLevel = () => {
    const pool = (Object.keys(UPS) as UpId[]).filter((id) => (lv[id] || 0) < UPS[id].max);
    if (!pool.length) {
      pending = 0;
      lives = maxLives;
      score += 1000;
      toast("Everything maxed out. +1000", "#ffd23f");
      return;
    }
    const weight = (id: UpId) => (UPS[id].kind === "weapon" ? (lv[id] ? 1 : 1.4) : 0.8);
    choices = [];
    while (choices.length < Math.min(3, pool.length)) {
      const left = pool.filter((id) => !choices.includes(id));
      let r = rnd() * left.reduce((s, id) => s + weight(id), 0);
      choices.push(left.find((id) => (r -= weight(id)) <= 0) || left[0]);
    }
    state = "level";
    sel = 0;
    levelAt = t;
    music?.duck(true);
    keys.clear();
    holding = false;
    renderLevel();
    sfx.notes([523, 784, 1047, 1568], 0.06, "square", 0.03);
  };
  const choose = (i: number) => {
    const id = choices[i];
    if (!id || state !== "level" || t - levelAt < 0.25) return;
    lv[id] = (lv[id] || 0) + 1;
    cds[id] = Math.min(cds[id] || 0, 0.4);
    if (id === "ram") {
      maxLives++;
      lives = Math.min(maxLives, lives + 1);
    }
    if (id === "types" && lv.types === 1) shieldOn = true;
    pending--;
    sfx.tone(880, 1760, 0.12, "square", 0.03);
    kit();
    hud();
    if (pending > 0) return openLevel();
    state = "play";
    show("");
    music?.duck(false);
    inv = Math.max(inv, 0.5);
  };

  // ── hits ──
  const hitPlayer = (force = false) => {
    if (!force && (inv > 0 || dashT > 0 || machineT > 0)) return;
    if (!force && shieldOn) {
      shieldOn = false;
      shieldT = 20 - 3 * lv.types;
      inv = 0.7;
      sparks(mid(), SY + 6, 24, WHITE, 60);
      sfx.tone(1500, 300, 0.2, "triangle", 0.05);
      hud();
      return;
    }
    lives--;
    combo = 0;
    inv = 1.6;
    shake = 0.45;
    freeze = 0.08;
    flashT = 0.12;
    burst(ship, sx, SY, 45, 0.4);
    sfx.noise(0.5, 0.12, 900);
    sfx.tone(180, 30, 0.5, "sawtooth", 0.05);
    hud();
    if (lives <= 0) gameOver();
  };
  const drop = (id: DropId, x: number, y: number) => drops.push({ x, y, vy: -20, id, t: 0 });
  const killBug = (b: Bug) => {
    if (b.dead) return;
    b.dead = true;
    kills++;
    combo++;
    comboT = 1.5;
    const diver = b.mode !== "form";
    score += KINDS[b.k][2] * (diver ? 2 : 1) * mult();
    burst(SWARM[b.k][frame], b.x, b.y, 45, 0.2);
    // tokens spill out
    gems.push({ x: b.x + 5, y: b.y + 4, vx: (rnd() - 0.5) * 30, vy: -20 - rnd() * 20, v: XPV[b.k] * (diver ? 2 : 1), pull: false, t: 0 });
    const r = rnd();
    if (r < 0.012) drop("life", b.x + 2, b.y);
    else if (r < 0.02) drop("chest", b.x + 2, b.y);
    else if (r < 0.027) drop("reset", b.x + 2, b.y);
    if (sfx.gate("squash", 40)) {
      sfx.noise(0.1, 0.05, 2600);
      sfx.tone(440, 90, 0.09, "square", 0.02);
    }
    hud();
    if (!bosses.length && state === "play" && !bugs.some((q) => !q.dead && q.mode !== "free")) waveClear();
  };
  const hurtBug = (b: Bug, dmg: number) => {
    if (b.dead) return;
    const crit = rnd() < 0.1, d = Math.round(dmg * dmgMul() * (crit ? 2 : 1));
    b.hp -= d;
    b.flash = 0.06;
    pop(b.x + 3, b.y - 2, String(d), crit ? YELLOW : WHITE);
    if (b.hp <= 0) killBug(b);
    else if (sfx.gate("tick", 50)) sfx.tone(900, 600, 0.03, "square", 0.012);
  };
  /** where a boss can be hit, or null while it flies in or blows up */
  const bossBox = (b: Boss): Box | null => {
    if (b.enter > 0 || b.dying > 0) return null;
    const sp = BOSS_SP[b.i];
    return { x: b.x + 2, y: b.y + 2, w: sp.w - 4, h: sp.h - 4 };
  };
  /** the hittable boss nearest to a point */
  const aimBoss = (x: number, y: number) => {
    let found: { b: Boss; box: Box } | null = null, bd = 1e9;
    for (const b of bosses) {
      const box = bossBox(b);
      const d = box ? Math.hypot(box.x + box.w / 2 - x, box.y + box.h / 2 - y) : 1e9;
      if (box && d < bd) {
        bd = d;
        found = { b, box };
      }
    }
    return found;
  };
  const hurtBoss = (b: Boss, dmg: number, x: number, y: number) => {
    if (!bossBox(b)) return;
    const crit = rnd() < 0.1, d = Math.round(dmg * dmgMul() * (crit ? 2 : 1));
    b.hp -= d;
    b.flash = 0.05;
    pop(x - 2, y - 4, String(d), crit ? YELLOW : WHITE);
    if (sfx.gate("bosshit", 60)) sfx.tone(300, 150, 0.05, "square", 0.02);
    if (b.hp <= 0) {
      b.hp = 0;
      b.dying = 1.6;
      freeze = 0.18;
      shake = 0.7;
      if (bosses.every((q) => q.dying > 0)) bolts.length = 0;
      say(b, b.def.defeat);
      sfx.noise(1.2, 0.14, 1400);
    }
  };
  const finishBoss = (b: Boss) => {
    const sp = BOSS_SP[b.i];
    burst(sp, b.x, b.y, 110, 0.3);
    burst(sp, b.x, b.y, 60, 0.1);
    flashT = 0.2;
    score += 2500;
    for (let i = 0; i < (b.n > 1 ? 18 : 26); i++) gems.push({ x: b.x + rnd() * sp.w, y: b.y + rnd() * sp.h, vx: (rnd() - 0.5) * 90, vy: -30 - rnd() * 50, v: 3, pull: false, t: 0 });
    drop("chest", b.x + sp.w / 2 - 3, b.y + sp.h);
    lives = Math.min(maxLives, lives + 1);
    sfx.notes([523, 659, 784, 1047, 1319, 1568], 0.08);
    bosses = bosses.filter((q) => q !== b);
    bossRows();
    hud();
    if (bosses.length) {
      // the ones left get angry
      for (const q of bosses) {
        q.rage = 1.3;
        if (q.dying <= 0) say(q, ALONE_LINES[q.def.id]);
      }
      return;
    }
    if (wave >= LAST_WAVE) return victory();
    waveClear(b.n > 1 ? "Both CEOs defeated" : `${b.def.name} defeated`);
  };
  const take = (id: DropId) => {
    const d = DROPS[id];
    toast(`${d.name}: ${d.note}`, d.color);
    sfx.notes([660, 990, 1320], 0.05);
    if (id === "life") {
      if (lives < maxLives) lives++;
      else score += 500;
    } else if (id === "chest") pending++;
    else {
      // git reset --hard: nothing survives
      flashT = 0.25;
      shake = 0.4;
      for (const b of bolts) sparks(b.x, b.y, 3, WHITE);
      bolts.length = 0;
      for (const b of [...bugs]) hurtBug(b, 45);
      for (const b of [...bosses]) hurtBoss(b, 80, b.x + 12, b.y + 20);
      sfx.noise(0.7, 0.14, 4000);
    }
    hud();
  };

  // a bolt hits a test: chip a few pixels off it
  const hitShield = (x: number, ya: number, yb: number) => {
    for (const s of shields) {
      const lx = Math.round(x) - s.x;
      if (lx < 0 || lx >= SW) continue;
      const a = Math.floor(Math.min(ya, yb)), b = Math.ceil(Math.max(ya, yb));
      for (let y = a; y <= b; y++) {
        const ly = y - s.y;
        if (ly < 0 || ly >= SH || !s.mask[ly * SW + lx]) continue;
        for (let dy = -2; dy <= 2; dy++)
          for (let dx = -2; dx <= 2; dx++) {
            const d = Math.abs(dx) + Math.abs(dy), X = lx + dx, Y = ly + dy + 1;
            if (d > 3 || (d > 1 && rnd() < 0.55) || X < 0 || Y < 0 || X >= SW || Y >= SH) continue;
            if (s.mask[Y * SW + X] && rnd() < 0.3) sparks(s.x + X, s.y + Y, 1, LIME);
            s.mask[Y * SW + X] = 0;
          }
        if (sfx.gate("shield", 60)) sfx.noise(0.05, 0.03, 3500);
        return true;
      }
    }
    return false;
  };
  // bugs chew through the tests they crawl over
  const chew = (b: Bug) => {
    const sp = SWARM[b.k][0], x = Math.round(b.x), y = Math.round(b.y);
    for (const s of shields) {
      if (x + sp.w <= s.x || x >= s.x + SW || y + sp.h <= s.y || y >= s.y + SH) continue;
      for (let j = 0; j < sp.h; j++)
        for (let i = 0; i < sp.w; i++) {
          const X = x + i - s.x, Y = y + j - s.y;
          if (X >= 0 && Y >= 0 && X < SW && Y < SH) s.mask[Y * SW + X] = 0;
        }
    }
  };

  // ── the swarm ──
  const formation = () => bugs.filter((b) => !b.dead && b.mode !== "free");
  const march = (dt: number) => {
    const form = formation();
    if (!form.length) return;
    stepAcc += dt * (fridayT > 0 ? 1.8 : 1);
    const T = (0.022 + 0.42 * Math.pow(form.length / 40, 1.4)) * Math.pow(0.9, wave - 1);
    if (stepAcc < T) return;
    stepAcc = 0;
    frame ^= 1;
    let minC = 99, maxC = -1;
    for (const b of form) {
      minC = Math.min(minC, b.c);
      maxC = Math.max(maxC, b.c);
    }
    const left = fx + minC * COL, right = fx + maxC * COL + 11;
    if ((dir > 0 && right + 2 > W - 3) || (dir < 0 && left - 2 < 3)) {
      fy += 4;
      dir = -dir;
    } else fx += 2 * dir;
    if (sfx.gate("march", 60)) sfx.tone(frame ? 110 : 92, frame ? 100 : 84, 0.07, "triangle", 0.05);
    let bottom = 0;
    for (const b of form)
      if (b.mode === "form") {
        place(b);
        chew(b);
        bottom = Math.max(bottom, b.y + 9);
      }
    // reaching prod costs a life, then everything rolls back
    if (bottom >= SY - 2) {
      hitPlayer(true);
      fy = Math.max(20, fy - 56);
      for (const b of form) if (b.mode === "form") place(b);
      toast("Prod incident! Rolled back.", "#ff4f5e");
    }
  };
  const fire = (dt: number) => {
    fireT -= dt;
    if (fireT > 0 || bolts.length >= Math.min(3 + wave, 10)) return;
    fireT = Math.max(0.35, 1.5 - wave * 0.12) * (0.5 + rnd());
    // only the lowest bug of each column shoots; often the one right above the ship
    const low = new Map<number, Bug>();
    for (const b of bugs) if (!b.dead && b.mode === "form" && (low.get(b.c)?.r ?? -1) < b.r) low.set(b.c, b);
    const list = [...low.values()];
    if (!list.length) return;
    const b = rnd() < 0.35 ? list.reduce((p, q) => (Math.abs(q.x + 5 - mid()) < Math.abs(p.x + 5 - mid()) ? q : p)) : pick(list);
    bolts.push({ x: b.x + 4, y: b.y + 9, vx: 0, vy: 70 + wave * 6, kind: "bolt" });
  };
  const dives = (dt: number) => {
    diveT -= dt * (fridayT > 0 ? 2 : 1);
    if (diveT > 0) return;
    diveT = Math.max(0.9, 4.6 - wave * 0.35) * (0.7 + rnd() * 0.6);
    const divers = bugs.filter((b) => !b.dead && (b.mode === "dive" || b.mode === "back")).length;
    const ready = bugs.filter((b) => !b.dead && b.mode === "form");
    if (!ready.length || divers >= Math.min(1 + Math.floor(wave / 2), 5)) return;
    const b = pick(ready);
    b.mode = "dive";
    b.t = 0;
    b.fired = false;
    if (sfx.gate("dive", 200)) sfx.tone(900, 300, 0.25, "triangle", 0.025);
  };
  const spawnFree = (x: number, y: number, k: number) => {
    const hp = Math.round(HP[k] * 0.8 * (1 + 0.35 * (wave - 1)));
    bugs.push({ k, r: 0, c: 0, hp, max: hp, x, y, mode: "free", t: rnd() * 3, fired: true, dead: false, flash: 0, ocd: 0 });
  };
  const stream = (dt: number) => {
    streamT -= dt;
    if (streamT > 0) return;
    streamT = Math.max(3.2, 9 - wave * 0.6) * (0.8 + rnd() * 0.4);
    const n = Math.min(2 + Math.floor(wave / 2), 6), x0 = 20 + rnd() * (W - 40);
    for (let i = 0; i < n; i++) spawnFree(clamp(x0 + (rnd() - 0.5) * 30, 2, W - 13), -10 - i * 12, rnd() < 0.5 ? 0 : 4);
  };
  const moveBugs = (dt: number) => {
    for (const b of bugs) {
      if (b.dead) continue;
      b.flash -= dt;
      b.ocd -= dt;
      if (b.mode === "form") continue;
      b.t += dt;
      if (b.mode === "back") {
        b.x = fx + b.c * COL;
        b.y += 80 * dt;
        if (b.y >= fy + b.r * ROW) {
          b.mode = "form";
          place(b);
        }
        continue;
      }
      // dive at the ship in a swaying curve
      b.y += (55 + wave * 4 + b.t * 28) * dt;
      b.x += (mid() - 5.5 - b.x) * 1.1 * dt + Math.sin(b.t * 5) * 28 * dt;
      if (!b.fired && b.y > 100) {
        b.fired = true;
        bolts.push({ x: b.x + 4, y: b.y + 9, vx: 0, vy: 90 + wave * 5, kind: "bolt" });
      }
      chew(b);
      if (b.x + 10 > sx + 1 && b.x + 1 < sx + SHIP_N - 1 && b.y + 8 > SY + 2 && b.y < SY + SHIP_N - 1) {
        hitPlayer();
        killBug(b);
        if (state !== "play") return;
        continue;
      }
      if (b.y > H + 6) {
        if (b.mode === "free") b.dead = true;
        else {
          b.mode = "back";
          b.y = -14;
        }
      }
    }
    bugs = bugs.filter((b) => !b.dead);
  };

  // ── bosses ──
  /** each boss keeps to its lane, and a group sways together so they never overlap */
  const bossX = (b: Boss, sp: Sprite) => {
    const lane = W / (b.n + 1), sway = (W - (b.n - 1) * lane - sp.w) / 2 - 6;
    return lane * (b.k + 1) - sp.w / 2 + Math.sin(bossPhase) * sway;
  };
  const updateBosses = (dt: number) => {
    if (!bosses.some((b) => b.enter > 0)) bossPhase += dt * (bosses.some((b) => b.hp < b.max / 2) ? 0.95 : 0.6);
    for (const b of [...bosses]) updateBoss(b, dt);
  };
  const updateBoss = (b: Boss, dt: number) => {
    const sp = BOSS_SP[b.i];
    b.flash = Math.max(0, b.flash - dt);
    if (b.dying > 0) {
      b.dying -= dt;
      shake = Math.max(shake, 0.2);
      if (rnd() < 0.5) sparks(b.x + rnd() * sp.w, b.y + rnd() * sp.h, 8, pick(RAINBOW), 60);
      if (sfx.gate("bossdie", 120)) sfx.noise(0.2, 0.08, 2000);
      if (b.dying <= 0) finishBoss(b);
      return;
    }
    b.t += dt;
    const top = 18 + (b.n === 3 && b.k === 1 ? 8 : 0);
    if (b.enter > 0) {
      b.enter -= dt;
      const k = 1 - clamp(b.enter / 1.8, 0, 1);
      b.y = -34 + (top + 34) * (1 - (1 - k) ** 3);
      b.x = bossX(b, sp);
      if (b.enter <= 0) say(b, (b.n === 3 ? TRIO_LINES : b.n === 2 ? DUO_LINES : b.def.vs)?.[b.n > 1 ? b.def.id : pilot.name] || b.def.intro);
      return;
    }
    // in a group they attack less often each, faster once alone
    const p2 = b.hp < b.max / 2, e = (dt * slow() * b.rage) / [1, 1, 1.35, 1.7][b.n];
    b.x = bossX(b, sp);
    b.y = top + Math.sin(b.t * 1.7) * 3;
    b.a -= e;
    b.b -= e;
    const mx = b.x + sp.w / 2, my = b.y + sp.h - 6;
    if (b.def.id === "elon") {
      // rockets that steer at you, and fans of debris
      if (b.a <= 0) {
        b.a = p2 ? 1.1 : 1.7;
        for (const x of p2 ? [mx - 10, mx + 10] : [mx]) bolts.push({ x: x - 1, y: my, vx: 0, vy: 40, kind: "rocket" });
        sfx.noise(0.3, 0.05, 1500);
      }
      if (b.b <= 0) {
        b.b = 2.3;
        const n = p2 ? 7 : 5;
        for (let i = 0; i < n; i++) {
          const a = Math.PI / 2 + (i - (n - 1) / 2) * 0.22;
          bolts.push({ x: mx, y: my, vx: Math.cos(a) * 80, vy: Math.sin(a) * 80, kind: "pellet" });
        }
      }
    } else if (b.def.id === "sam") {
      // rings of tokens, and fresh bugs shipped straight at you
      if (b.a <= 0) {
        b.a = p2 ? 1.6 : 2.3;
        const n = p2 ? 16 : 12;
        for (let i = 0; i < n; i++) {
          const a = b.t + (i / n) * Math.PI * 2;
          bolts.push({ x: mx, y: b.y + sp.h / 2, vx: Math.cos(a) * 55, vy: Math.sin(a) * 55 + 12, kind: "token" });
        }
        sfx.tone(600, 1200, 0.15, "triangle", 0.03);
      }
      if (b.b <= 0) {
        b.b = p2 ? 3.5 : 4.5;
        for (let i = 0; i < 3; i++) spawnFree(mx - 16 + i * 13, my, 0);
        say(b, pick(["Shipping GPT-bugs to everyone.", "Introducing: more bugs.", "This is our best bug yet."]));
      }
    } else {
      // careful walls with one safe gap, aimed orbs, and a safety layer
      if (b.a <= 0) {
        b.a = p2 ? 2.6 : 3.4;
        const gap = clamp(mid() + (rnd() - 0.5) * 60, 16, W - 16);
        for (let x = 2; x < W; x += 6) if (Math.abs(x - gap) > 13) bolts.push({ x, y: my, vx: 0, vy: 40, kind: "wall" });
      }
      if (b.b <= 0) {
        b.b = p2 ? 1.3 : 1.9;
        const a = Math.atan2(SY + 6 - my, mid() - mx);
        for (const k of [-1, 0, 1]) bolts.push({ x: mx, y: my, vx: Math.cos(a + k * 0.16) * 78, vy: Math.sin(a + k * 0.16) * 78, kind: "orb" });
      }
      b.safety -= dt;
      if ((b.safetyT -= dt) <= 0) {
        b.safety = 2.6;
        b.safetyT = 9;
        say(b, SAFETY_LINE);
      }
    }
    if ((b.sayT -= dt) <= 0) {
      b.sayT = 7 + rnd() * 4 + (b.n - 1) * 3;
      say(b, pick(b.def.lines));
    }
    if ((b.drops === 2 && b.hp < b.max * 0.66) || (b.drops === 1 && b.hp < b.max * 0.33)) {
      drop(b.drops === 2 ? "chest" : "life", mx - 3, my);
      b.drops--;
    }
  };

  // ── weapons: everything fires on its own ──
  const nearest = (x: number, y: number, skip?: Set<Bug>) => {
    let found: Bug | null = null, bd = 1e9;
    for (const b of bugs) {
      if (b.dead || skip?.has(b)) continue;
      const d = Math.hypot(b.x + 5 - x, b.y + 4 - y);
      if (d < bd) {
        bd = d;
        found = b;
      }
    }
    return { bug: found, d: bd };
  };
  const linters = () => {
    const n = lv.linter || 0, out: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const a = t * (3 + 0.4 * n) + (i / n) * Math.PI * 2;
      out.push([mid() + Math.cos(a) * 18, SY + 6 + Math.sin(a) * 11]);
    }
    return out;
  };
  const forkBurst = (s: Shot) => {
    const n = 6 + 2 * lv.fork;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      shots.push({ x: s.x, y: s.y, vx: Math.cos(a) * 120, vy: Math.sin(a) * 120, dmg: 10, kind: 3, t: 0, pierce: 0 });
    }
    sparks(s.x, s.y, 10, ORANGE, 70);
    if (sfx.gate("fork", 80)) sfx.noise(0.15, 0.06, 3000);
  };
  const weapons = (dt: number) => {
    const cm = cdMul(), x0 = Math.round(sx) + (SHIP_N >> 1);
    // main thread
    const l = lv.main;
    if ((cds.main -= dt * (vibeT > 0 ? 2 : 1)) <= 0) {
      cds.main = (l >= 4 ? 0.27 : 0.36) * cm;
      const dmg = 10 * (l >= 2 ? 1.4 : 1), pierce = l >= 6 ? 1 : 0;
      const shot = (x: number, vx: number) => shots.push({ x, y: SY - 4, vx, vy: -250, dmg, kind: 0, t: 0, pierce });
      if (l >= 5) {
        shot(x0, 0);
        shot(x0 - 2, -28);
        shot(x0 + 2, 28);
      } else if (l >= 3) {
        shot(x0 - 2, 0);
        shot(x0 + 2, 0);
      } else shot(x0, 0);
      muzzle = 0.05;
      if (sfx.gate("shoot", 90)) sfx.tone(1400, 500, 0.04, "square", 0.014);
    }
    // autocomplete: homing missiles
    if (lv.auto && (cds.auto -= dt) <= 0) {
      cds.auto = (2.5 - 0.25 * lv.auto) * cm;
      const n = 1 + Math.floor(lv.auto / 2);
      for (let i = 0; i < n; i++) shots.push({ x: x0, y: SY, vx: (i - (n - 1) / 2) * 50 + (rnd() - 0.5) * 20, vy: -70, dmg: 22, kind: 1, t: 0, pierce: 0, aim: null });
      sfx.tone(300, 900, 0.12, "triangle", 0.02);
    }
    // grep: a beam down the column of the lowest bug
    if (lv.grep && (cds.grep -= dt) <= 0) {
      cds.grep = (4.6 - 0.55 * lv.grep) * cm;
      let x = mid();
      const low = bugs.filter((b) => !b.dead).sort((a, b) => b.y - a.y)[0];
      const ab = aimBoss(mid(), SY);
      if (ab) x = ab.box.x + ab.box.w / 2;
      else if (low) x = low.x + 5;
      beams.push({ x: Math.round(x), w: [3, 3, 5, 5, 7][lv.grep - 1], t: 0, tick: 0 });
      sfx.tone(200, 900, 0.5, "sawtooth", 0.018);
    }
    // fork bomb
    if (lv.fork && (cds.fork -= dt) <= 0) {
      cds.fork = (3.4 - 0.35 * lv.fork) * cm;
      shots.push({ x: x0, y: SY - 4, vx: 0, vy: -150, dmg: 16, kind: 2, t: 0, pierce: 0 });
    }
    // hot reload: lightning that chains
    if (lv.reload && (cds.reload -= dt) <= 0) {
      cds.reload = (3 - 0.3 * lv.reload) * cm;
      const hit = new Set<Bug>(), pts = [x0, SY];
      let fromX = x0, fromY = SY;
      for (let i = 0; i < 2 + lv.reload; i++) {
        const { bug, d } = nearest(fromX, fromY, hit);
        if (!bug || (i > 0 && d > 50)) break;
        hit.add(bug);
        fromX = bug.x + 5;
        fromY = bug.y + 4;
        pts.push(fromX, fromY);
      }
      const ab = aimBoss(x0, SY);
      if (hit.size) {
        for (const b of hit) hurtBug(b, 20);
        zaps.push({ pts, t: 0.2 });
        sfx.tone(1800, 200, 0.14, "sawtooth", 0.02);
      } else if (ab) {
        const bx = ab.box.x + ab.box.w / 2, by = ab.box.y + ab.box.h - 4;
        zaps.push({ pts: [x0, SY, bx, by], t: 0.2 });
        hurtBoss(ab.b, 20 + 6 * lv.reload, bx, by);
      }
    }
    // linter: orbits the ship
    for (const [lx, ly] of linters())
      for (const b of bugs)
        if (!b.dead && b.ocd <= 0 && Math.abs(b.x + 5 - lx) < 7 && Math.abs(b.y + 4 - ly) < 6) {
          b.ocd = 0.35;
          hurtBug(b, 9);
        }
    // beams burn
    for (let i = beams.length - 1; i >= 0; i--) {
      const bm = beams[i];
      bm.t += dt;
      if (bm.t > 0.12 && (bm.tick -= dt) <= 0) {
        bm.tick = 0.09;
        for (const b of bugs) if (!b.dead && b.x + 11 > bm.x - bm.w / 2 && b.x < bm.x + bm.w / 2) hurtBug(b, 14);
        for (const b of [...bosses]) {
          const bb = bossBox(b);
          if (bb && bm.x > bb.x && bm.x < bb.x + bb.w) hurtBoss(b, 14, bm.x, bb.y + bb.h);
        }
        for (let k = bolts.length - 1; k >= 0; k--) if (Math.abs(bolts[k].x + 1 - bm.x) < bm.w / 2 + 1) bolts.splice(k, 1);
      }
      if (bm.t > 0.6) beams.splice(i, 1);
    }
    // vibe mode: a rainbow laser
    if (vibeT > 0) {
      vibeT -= dt;
      if ((laserTick -= dt) <= 0) {
        laserTick = 0.08;
        const x = mid();
        for (const b of bugs) if (!b.dead && b.y < SY && b.x + 11 > x - 3 && b.x < x + 3) hurtBug(b, 12);
        for (const b of [...bosses]) {
          const bb = bossBox(b);
          if (bb && x > bb.x && x < bb.x + bb.w) hurtBoss(b, 12, x, bb.y + bb.h);
        }
        for (let k = bolts.length - 1; k >= 0; k--) if (Math.abs(bolts[k].x + 1 - x) < 4) bolts.splice(k, 1);
      }
      if (vibeT <= 0) toast("Vibe mode over", "#8f8f8f");
    }
    if (lv.types && !shieldOn && (shieldT -= dt) <= 0) {
      shieldOn = true;
      hud();
    }
  };
  const moveShots = (dt: number) => {
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i], y0 = s.y;
      s.t += dt;
      if (s.kind === 1) {
        // missiles pick a target and turn toward it
        if (!s.aim || s.aim.dead) s.aim = nearest(s.x, s.y).bug;
        const bb = s.aim ? null : aimBoss(s.x, s.y)?.box;
        const tx = s.aim ? s.aim.x + 5 : bb ? bb.x + bb.w / 2 : s.x, ty = s.aim ? s.aim.y + 4 : bb ? bb.y + bb.h / 2 : -20;
        let a = Math.atan2(s.vy, s.vx), d = Math.atan2(ty - s.y, tx - s.x) - a;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        a += clamp(d, -6 * dt, 6 * dt);
        const v = Math.min(160, Math.hypot(s.vx, s.vy) + 200 * dt);
        s.vx = Math.cos(a) * v;
        s.vy = Math.sin(a) * v;
        if (rnd() < 0.6) bits.push({ x: s.x, y: s.y, vx: 0, vy: 0, life: 0, max: 0.2, c: rnd() < 0.5 ? CYAN : WHITE });
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      let gone = s.y < -8 || s.y > H + 8 || s.x < -8 || s.x > W + 8 || (s.kind === 3 && s.t > 0.5) || (s.kind === 1 && s.t > 3);
      if (s.kind === 2 && s.t > 0.55) {
        forkBurst(s);
        gone = true;
      }
      // the safety layer eats shots
      for (const b of bosses) {
        if (gone || b.safety <= 0) continue;
        const sp = BOSS_SP[b.i], ly = b.y + sp.h + 3;
        if (s.y <= ly && y0 >= ly - 1 && Math.abs(s.x - (b.x + sp.w / 2)) < 32) {
          sparks(s.x, ly, 3, SAFETY);
          gone = true;
        }
      }
      if (!gone)
        for (const b of bugs) {
          if (b.dead || s.hit?.has(b)) continue;
          if (s.x < b.x - 0.5 || s.x > b.x + 11.5 || s.y >= b.y + 9 || Math.max(y0, s.y) + 3 < b.y) continue;
          hurtBug(b, s.dmg);
          if (s.kind === 2) forkBurst(s);
          if (s.pierce > 0) {
            s.pierce--;
            (s.hit ??= new Set()).add(b);
            continue;
          }
          gone = true;
          break;
        }
      for (const b of bosses) {
        const bb = gone ? null : bossBox(b);
        if (!bb || s.x <= bb.x || s.x >= bb.x + bb.w || s.y <= bb.y || s.y >= bb.y + bb.h) continue;
        hurtBoss(b, s.dmg, s.x, s.y);
        if (s.kind === 2) forkBurst(s);
        gone = true;
      }
      if (!gone && comet && Math.abs(s.x - comet.x) <= 3 && s.y <= CY + 3 && y0 + 4 >= CY - 3) {
        gone = true;
        score += 250;
        pop(comet.x - 6, CY + 4, "250", YELLOW);
        burst(COMET_SP, comet.x - 2, CY - 2, 50, 0.5);
        drop("chest", comet.x - 3, CY);
        sfx.notes([660, 880, 1320, 1760], 0.06);
        comet = null;
        cometT = 14 + rnd() * 10;
        hud();
      }
      if (!gone && duck && s.x > duck.x && s.x < duck.x + 9 && s.y > 114 && s.y < 127) {
        gone = true;
        rubberDuck();
      }
      if (gone) shots.splice(i, 1);
      if (state !== "play") return;
    }
  };
  const moveBolts = (dt: number) => {
    const L = linters();
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i], y0 = b.y;
      if (b.kind === "rocket") {
        b.vx = clamp(b.vx + Math.sign(mid() - b.x) * 50 * dt, -30, 30);
        b.vy = Math.min(85, b.vy + 30 * dt);
        if (rnd() < 0.7) bits.push({ x: b.x + 1, y: b.y - 1, vx: (rnd() - 0.5) * 10, vy: -15, life: 0, max: 0.25, c: rnd() < 0.5 ? ORANGE : YELLOW });
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      const [bw, bh] = BOLT_BOX[b.kind];
      let gone = b.y > H || b.y < -12 || b.x < -6 || b.x > W + 6;
      if (!gone && b.vy > 0 && hitShield(b.x + (bw >> 1), y0 + bh, b.y + bh)) gone = true;
      if (!gone)
        for (const [lx, ly] of L)
          if (Math.abs(b.x + bw / 2 - lx) < 3.5 && Math.abs(b.y + bh / 2 - ly) < 3.5) {
            sparks(lx, ly, 5, LIME);
            gone = true;
            break;
          }
      if (!gone && b.x + bw > sx + 2 && b.x < sx + SHIP_N - 2 && b.y + bh > SY + 3 && b.y < SY + SHIP_N - 1 && !(inv > 0 || dashT > 0 || machineT > 0)) {
        gone = true;
        bolts.splice(i, 1);
        hitPlayer();
        return;
      }
      if (gone) bolts.splice(i, 1);
    }
  };

  // ── loot ──
  const loot = (dt: number) => {
    const cx = mid(), cy = SY + 6, mag = magnet();
    for (let i = gems.length - 1; i >= 0; i--) {
      const g = gems[i], dx = cx - g.x, dy = cy - g.y, d = Math.hypot(dx, dy) || 1;
      if (g.pull || d < mag) {
        g.pull = true;
        g.t += dt;
        const v = 120 + g.t * 260;
        g.x += (dx / d) * Math.min(d, v * dt);
        g.y += (dy / d) * Math.min(d, v * dt);
        if (d < 6) {
          gems.splice(i, 1);
          gain(g.v);
          streak++;
          streakT = 0.5;
          if (sfx.gate("gem", 35)) sfx.tone(900 + (streak % 16) * 70, 1400 + (streak % 16) * 70, 0.05, "square", 0.02);
        }
      } else {
        g.vy = Math.min(45, g.vy + 70 * dt);
        g.vx *= Math.max(0, 1 - 2 * dt);
        g.x = clamp(g.x + g.vx * dt, 2, W - 3);
        g.y += g.vy * dt;
        // tokens settle on the ground: sweep over them
        if (g.y > H - 5) {
          g.y = H - 5;
          g.vy = g.vx = 0;
        }
      }
    }
    if (gems.length > 160) gems.splice(0, gems.length - 160);
    if ((streakT -= dt) <= 0) streak = 0;
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.t += dt;
      d.vy = Math.min(26, d.vy + 60 * dt);
      d.y = Math.min(H - 10, d.y + d.vy * dt);
      const dx = cx - (d.x + 3), dy = cy - (d.y + 3), dist = Math.hypot(dx, dy) || 1;
      if (dist < mag * 0.7 || d.t > 90) {
        d.x += (dx / dist) * Math.min(dist, 120 * dt);
        d.y += (dy / dist) * Math.min(dist, 120 * dt);
      }
      if (dist < 8) {
        drops.splice(i, 1);
        take(d.id);
      }
    }
  };

  // ── odd things that happen ──
  const rubberDuck = () => {
    if (!duck) return;
    const dx = duck.x + 4, dy = 120;
    const victims = formation().sort(() => rnd() - 0.5).slice(0, 8);
    for (const b of victims) zaps.push({ pts: [dx, dy, b.x + 5, b.y + 4], t: 0.3 });
    burst(DUCK, duck.x, dy - 5, 60, 0.3);
    duck = null;
    toast("Rubber duck debugging! Bugs explained away.", "#ffd23f");
    sfx.notes([880, 660, 880, 1320], 0.07);
    for (const b of victims) killBug(b);
  };
  const EVENTS: (() => boolean)[] = [
    () => ((fridayT = 7), toast("Friday 5 PM deploy. What could go wrong?", "#ff4f5e"), true),
    () => ((slowT = 5), toast("Coffee break. Everything slows down.", "#ff6b35"), true),
    () => {
      for (let i = 0; i < 7; i++) ghosts.push({ x: 20 + rnd() * (W - 40), y: 30 + rnd() * 100, vx: (rnd() - 0.5) * 60, vy: (rnd() - 0.5) * 40, k: Math.floor(rnd() * 5), t: 6 });
      toast("Your agent is hallucinating. Those bugs aren't real.", "#a78bff");
      return true;
    },
    () => ((duck = { x: -10, t: 0 }), toast("A rubber duck appeared. Shoot it!", "#ffd23f"), true),
    () => {
      const form = formation();
      if (!form.length) return false;
      const top = Math.min(...form.map((b) => b.r));
      if (fy + (top - 1) * ROW < 14) return false;
      const hp = Math.round(HP[0] * (1 + 0.4 * (wave - 1)));
      for (let c = 0; c < 8; c++) {
        const b: Bug = { k: 0, r: top - 1, c, hp, max: hp, x: 0, y: 0, mode: "form", t: 0, fired: false, dead: false, flash: 0, ocd: 0 };
        place(b);
        bugs.push(b);
        sparks(b.x + 5, b.y + 4, 6, PINK);
      }
      toast("The intern pushed to main. More bugs!", "#ff5cd6");
      return true;
    },
    () => ((machineT = 5), toast("Works on my machine: invincible for 5s.", "#38d9ff"), true),
    () => (drop("chest", 20 + rnd() * (W - 46), -8), toast("Code review: LGTM. Grab the commit!", "#c6f432"), true),
  ];
  const events = (dt: number) => {
    if (evented || (eventT -= dt) > 0) return;
    evented = true;
    for (const run of [...EVENTS].sort(() => rnd() - 0.5)) if (run()) break;
  };

  // ── actions ──
  const dash = () => {
    if (state !== "play" || dashCd > 0) return;
    dashT = 0.16;
    dashDir = moving || lastDir;
    dashCd = 1.1 * (1 - 0.1 * (lv.coffee || 0));
    inv = Math.max(inv, 0.22);
    sfx.noise(0.14, 0.05, 6000, 800);
  };
  const goVibe = () => {
    if (state !== "play" || vibe < 1 || vibeT > 0) return;
    vibe = 0;
    vibeT = 5;
    toast("VIBE MODE", "#ff5cd6");
    sfx.notes([523, 659, 784, 1047, 1319], 0.05, "sawtooth", 0.025);
  };

  const update = (dt: number) => {
    t += dt;
    if (music) {
      // the music speeds up with every wave, in a boss's second half and in vibe mode
      music.speed = (1 + Math.min(0.15, (wave - 1) * 0.015)) * (bosses.some((b) => b.hp < b.max / 2) ? 1.12 : 1) * (vibeT > 0 ? 1.08 : 1);
      music.bright = vibeT > 0;
    }
    const warpy = vibeT > 0 ? 6 : 1;
    for (const s of stars) {
      s.y += s.v * dt * (state === "play" ? warpy : 0.5);
      if (s.y >= H) {
        s.y -= H;
        s.x = rnd() * W;
      }
    }
    const fr = Math.max(0, 1 - 2.6 * dt);
    bits = bits.filter((b) => {
      b.life += dt;
      b.vx *= fr;
      b.vy = b.vy * fr + 30 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      return b.life < b.max;
    });
    if (bits.length > 1600) bits.splice(0, bits.length - 1600);
    for (let i = pops.length - 1; i >= 0; i--) if ((pops[i].t += dt) > 0.55) pops.splice(i, 1);
    for (const p of pops) p.y -= 22 * dt;
    for (let i = zaps.length - 1; i >= 0; i--) if ((zaps[i].t -= dt) <= 0) zaps.splice(i, 1);
    for (let i = trail.length - 1; i >= 0; i--) if ((trail[i].t -= dt) <= 0) trail.splice(i, 1);
    shake = Math.max(0, shake - dt);
    flashT = Math.max(0, flashT - dt);
    if ((toastT -= dt) <= 0) $toast.hidden = true;
    $says.forEach((el, k) => {
      if ((sayTs[k] -= dt) <= 0) el.hidden = true;
      const b = bosses.find((q) => q.k === k);
      if (b && !el.hidden) placeSay(b);
    });
    if (freeze > 0) {
      freeze -= dt;
      return;
    }
    if (state === "won") loot(dt); // the bosses' tokens fly home
    if (state === "won" && rnd() < dt * 4) {
      // fireworks over the credits
      const x = 20 + rnd() * (W - 40), y = 30 + rnd() * 110, c = pick(RAINBOW);
      sparks(x, y, 34, c, 75);
      sparks(x, y, 8, WHITE, 30);
    }
    if (state === "title" || state === "over" || state === "won" || state === "level") {
      if ((stepAcc += dt) > 0.45) {
        stepAcc = 0;
        frame ^= 1;
      }
      return;
    }

    // the ship
    time += dt;
    inv = Math.max(0, inv - dt);
    machineT = Math.max(0, machineT - dt);
    dashCd -= dt;
    let mv = (keys.has("right") ? 1 : 0) - (keys.has("left") ? 1 : 0);
    let spd = speed();
    if (!mv && target !== null) {
      const d = target - mid();
      mv = Math.abs(d) < 0.8 ? 0 : Math.sign(d) * Math.min(1, Math.abs(d) / 5);
      spd *= 1.5;
    }
    moving = Math.sign(mv);
    if (moving) lastDir = moving;
    if (dashT > 0) {
      dashT -= dt;
      sx += dashDir * 330 * dt;
      trail.push({ x: sx, t: 0.2 });
    } else sx += mv * spd * dt;
    sx = clamp(sx, 2, W - SHIP_N - 2);
    muzzle -= dt;
    if (moving && rnd() < 0.5) bits.push({ x: mid() - moving * 3, y: SY + SHIP_N, vx: -moving * 10, vy: 20, life: 0, max: 0.25, c: rnd() < 0.5 ? tint : ORANGE });
    loot(dt);
    if (state === "clear") {
      if ((stepAcc += dt) > 0.45) {
        stepAcc = 0;
        frame ^= 1;
      }
      if ((clearT -= dt) <= 0) {
        wave++;
        newWave();
        waveMusic();
        state = "play";
        show("");
        hud();
      }
      return;
    }

    const e = dt * slow();
    slowT -= dt;
    fridayT -= dt;
    if ((comboT -= dt) <= 0 && combo) {
      combo = 0;
      hud();
    }
    weapons(dt);
    if (state !== "play") return;
    moveShots(dt);
    if (state !== "play") return; // that shot may have cleared the wave
    if (bosses.length) updateBosses(dt);
    else {
      march(e);
      fire(e);
      dives(e);
      stream(e);
      events(dt);
    }
    if (state !== "play") return;
    moveBugs(e);
    if (state !== "play") return;
    moveBolts(e);
    if (state !== "play") return;
    for (const g of ghosts) {
      g.t -= dt;
      g.x += g.vx * dt;
      g.y += g.vy * dt;
      if (g.x < 4 || g.x > W - 15) g.vx *= -1;
      if (g.y < 20 || g.y > 150) g.vy *= -1;
    }
    for (let i = ghosts.length - 1; i >= 0; i--) if (ghosts[i].t <= 0) ghosts.splice(i, 1);
    if (duck) {
      duck.t += dt;
      duck.x += 32 * dt;
      if (duck.x > W + 10) duck = null;
    }
    if (comet) {
      comet.x += comet.d * 46 * dt;
      if (comet.x < -16 || comet.x > W + 16) {
        comet = null;
        cometT = 14 + rnd() * 10;
      }
    } else if (!bosses.length && (cometT -= dt) <= 0) {
      const d = rnd() < 0.5 ? 1 : -1;
      comet = { x: d > 0 ? -8 : W + 8, d };
    }
    if (pending > 0) openLevel();
  };

  const draw = () => {
    fb.fill(BLACK);
    ox = oy = 0;
    // stars, stretched into streaks in vibe mode
    for (const s of stars) {
      if (Math.sin(t * 2 + s.tw) < -0.7) continue;
      put(Math.floor(s.x), Math.floor(s.y), s.c);
      if (vibeT > 0) for (let k = 1; k < 4; k++) put(Math.floor(s.x), Math.floor(s.y) - k, s.c);
    }
    if (shake > 0 && !reduce) {
      const k = Math.min(1, shake / 0.3) * 3;
      ox = Math.round((rnd() - 0.5) * k);
      oy = Math.round((rnd() - 0.5) * k);
    }
    for (let x = 1; x < W; x += 3) put(x, H - 3, GROUND);
    for (const s of shields)
      for (let i = 0; i < s.mask.length; i++) if (s.mask[i]) put(s.x + (i % SW), s.y + Math.floor(i / SW), LIME);
    // grep beams: a blinking guide line, then the burn
    for (const bm of beams) {
      if (bm.t < 0.12) {
        if (Math.floor(t * 30) % 2) for (let y = 0; y < SY; y += 2) put(bm.x, y, PINK);
        continue;
      }
      const w = Math.max(1, Math.round(bm.w * (bm.t > 0.5 ? 1 - (bm.t - 0.5) / 0.1 : 1))), h = Math.floor(w / 2);
      for (let y = 0; y < SY; y++) for (let k = -h; k <= h; k++) put(bm.x + k, y, k === 0 ? WHITE : (y + Math.floor(t * 60)) % 4 ? PINK : VIOLET);
    }
    for (const g of gems) blit(GEMS[g.v >= 3 ? 2 : g.v >= 2 ? 1 : 0], g.x - 1, g.y - 1);
    for (const d of drops) if (!(d.t > 0.3 && Math.floor(t * 8) % 4 === 0)) blit(DROP_SP[d.id], d.x, d.y);
    if (state !== "title")
      for (const b of bugs) {
        if (b.dead) continue;
        blit((b.flash > 0 ? SWARM_HIT : SWARM)[b.k][b.mode === "form" ? frame : Math.floor(t * 8) % 2], b.x, b.y);
      }
    for (const g of ghosts) blit(SWARM_GHOST[g.k][Math.floor(t * 6) % 2], g.x, g.y, g.t < 1 ? 1 - g.t : 0.35 + 0.25 * Math.sin(t * 20));
    for (const b of bosses) {
      const sp = (b.flash > 0 ? BOSS_HIT : BOSS_SP)[b.i];
      const jx = b.dying > 0 ? Math.round((rnd() - 0.5) * 4) : 0;
      blit(sp, b.x + jx, b.y, b.dying > 0 ? Math.max(0, 1 - b.dying / 1.6) * 0.8 : 0);
      if (b.safety > 0) {
        const ly = Math.round(b.y + sp.h + 3), cx = Math.round(b.x + sp.w / 2);
        for (let x = cx - 32; x <= cx + 32; x++) if ((x + Math.floor(t * 20)) % 3) put(x, ly, SAFETY);
      }
    }
    if (duck) blit(DUCK, duck.x, 115 + Math.sin(duck.t * 4) * 2);
    if (comet) {
      const cx = Math.round(comet.x);
      for (let k = 1; k < 14; k++) {
        if (k > 6 && (k + Math.floor(t * 20)) % 2) continue;
        put(cx - comet.d * (2 + k), CY, k < 5 ? YELLOW : ORANGE);
        if (k < 6 && k % 2) put(cx - comet.d * (2 + k), CY + (k % 4 === 1 ? -1 : 1), ORANGE);
      }
      blit(COMET_SP, cx - 2, CY - 2);
      put(cx, CY, WHITE);
    }
    const zig = Math.floor(t * 14) % 2;
    for (const s of shots) {
      if (s.kind === 0) {
        put(s.x, s.y, WHITE);
        for (let k = 1; k < 5; k++) put(s.x, s.y + k, tint);
      } else if (s.kind === 1) {
        put(s.x, s.y, WHITE);
        put(s.x - Math.sign(s.vx), s.y - Math.sign(s.vy), CYAN);
      } else if (s.kind === 2) {
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) put(s.x + dx, s.y + dy, zig ? ORANGE : YELLOW);
      } else put(s.x, s.y, ORANGE);
    }
    for (const b of bolts) {
      const x = Math.round(b.x), y = Math.round(b.y);
      if (b.kind === "bolt") {
        for (let k = 0; k < 5; k++) put(x + ((k + zig) % 2 ? 0 : 2), y + k, RED);
        put(x + 1, y + 2, WHITE);
      } else if (b.kind === "rocket") blit(ROCKET, x, y);
      else if (b.kind === "token") {
        for (const [dx, dy] of [[1, 0], [0, 1], [2, 1], [1, 2]]) put(x + dx, y + dy, TEAL);
        if (zig) put(x + 1, y + 1, WHITE);
      } else if (b.kind === "orb") {
        for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [2, 1], [1, 2]]) put(x + dx, y + dy, CLAY);
        if (zig) put(x + 1, y + 1, WHITE);
      } else for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) put(x + dx, y + dy, b.kind === "wall" ? CLAY : ORANGE);
    }
    for (const [lx, ly] of linters()) blit(LINTER_SP, lx - 1, ly - 1);
    // the ship, its dash ghosts, shield and thruster
    if (state !== "over") {
      for (const g of trail) blit(ship, g.x, SY, 1 - g.t / 0.2 + 0.2);
      if (!(inv > 0 && dashT <= 0 && Math.floor(t * 14) % 2)) {
        const x = Math.round(sx), m = x + (SHIP_N >> 1);
        blit(machineT > 0 ? shipRainbow[Math.floor(t * 12) % RAINBOW.length] : ship, x, SY);
        const f = Math.floor(t * 20) % 3;
        put(m, SY + SHIP_N, tint);
        put(m, SY + SHIP_N + 1, f ? YELLOW : ORANGE);
        if (f === 2) put(m, SY + SHIP_N + 2, ORANGE);
        if (muzzle > 0) {
          put(m, SY - 2, WHITE);
          put(m - 1, SY - 1, WHITE);
          put(m + 1, SY - 1, WHITE);
        }
      }
      if (shieldOn) {
        const cx = mid(), cy = SY + 6, sp = Math.floor(t * 10);
        for (let i = 0; i < 28; i++) {
          if ((i + sp) % 4 === 0) continue;
          const a = (i / 28) * Math.PI * 2;
          put(cx + Math.cos(a) * 10, cy + Math.sin(a) * 9, (i + sp) % 7 ? CYAN : WHITE);
        }
      }
    }
    // vibe laser
    if (vibeT > 0) {
      const x = Math.round(mid()), sh = Math.floor(t * 30);
      for (let y = 0; y < SY - 1; y++)
        for (let k = -2; k <= 2; k++) {
          if (Math.abs(k) === 2 && (y + sh) % 3) continue;
          put(x + k, y, k === 0 ? WHITE : RAINBOW[(Math.floor(y / 3) + sh + k + 6) % RAINBOW.length]);
        }
    }
    for (const z of zaps) for (let i = 0; i + 3 < z.pts.length; i += 2) line(z.pts[i], z.pts[i + 1], z.pts[i + 2], z.pts[i + 3], Math.floor(t * 30) % 2 ? YELLOW : WHITE, 3);
    for (const b of bits) {
      const x = Math.round(b.x), y = Math.round(b.y), k = b.life / b.max;
      if (k > 0.5 && BAYER[(y & 3) * 4 + (x & 3)] < (k - 0.5) * 2) continue;
      put(x, y, b.c);
    }
    for (const p of pops) {
      const y = Math.round(p.y), x0 = Math.round(p.x);
      for (let i = 0; i < p.s.length; i++) {
        const g = DIGITS[p.s[i]];
        if (!g) continue;
        for (let j = 0; j < 5; j++) for (let k = 0; k < 3; k++) if (g[j][k] === "#") put(x0 + i * 4 + k, y + j, p.c);
      }
    }
    if (flashT > 0) {
      const k = flashT / 0.25;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (BAYER[(y & 3) * 4 + (x & 3)] < k) fb[y * W + x] = WHITE;
    }
    ctx.putImageData(img, 0, 0);
  };

  // ── input ──
  const MOVE: Record<string, string> = { ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" };
  const canRestart = () => state === "title" || ((state === "over" || state === "won") && t - overAt > 0.9);
  const pause = (on: boolean) => {
    if (paused === on || (on && state !== "play" && state !== "clear")) return;
    paused = on;
    keys.clear();
    holding = false;
    if (on) music?.pause();
    else music?.resume();
    show(on ? `<h2 class="px">Paused</h2><p class="px bugs-go">${touch ? "Tap to resume" : "Press P to resume"}</p>` : "");
  };
  const onKey = (e: KeyboardEvent) => {
    const down = e.type === "keydown";
    sfx.wake();
    if (e.code === "Escape") {
      e.preventDefault();
      if (down) close();
      return;
    }
    if (e.target instanceof HTMLButtonElement && (e.code === "Enter" || e.code === "Space") && state !== "level") return;
    const k = MOVE[e.code];
    if (k) {
      e.preventDefault();
      if (down) keys.add(k);
      else keys.delete(k);
      if (down) target = null;
      if (down && !e.repeat && state === "level") {
        sel = (sel + (k === "right" ? 1 : choices.length - 1)) % choices.length;
        renderLevel();
      }
    }
    if (["Space", "ArrowUp", "ArrowDown", "Enter"].includes(e.code)) e.preventDefault();
    if (!down || e.repeat) return;
    if (state === "level") {
      if (/^Digit[1-3]$/.test(e.code)) choose(Number(e.code.slice(5)) - 1);
      else if (e.code === "Space" || e.code === "Enter") choose(sel);
      else if (e.code === "ArrowUp" || e.code === "ArrowDown") {
        sel = (sel + (e.code === "ArrowDown" ? 1 : choices.length - 1)) % choices.length;
        renderLevel();
      }
      return;
    }
    if (e.code === "KeyP") pause(!paused);
    else if (e.code === "KeyM") setAudio(AUDIO_NEXT[audio]);
    else if (paused && (e.code === "Space" || e.code === "Enter")) pause(false);
    else if ((e.code === "Space" || e.code === "Enter") && canRestart()) newGame();
    else if (e.code === "Space" || e.code === "ShiftLeft" || e.code === "ShiftRight" || e.code === "ArrowUp") dash();
    else if (e.code === "KeyE" || e.code === "KeyV" || e.code === "ArrowDown") goVibe();
  };
  const fieldX = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    return ((e.clientX - r.left) / r.width) * W;
  };
  // the mouse steers over the field; a finger anywhere but the buttons, so it can drag below the field
  // and keep the ship in sight
  root.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "mouse" ? e.target !== cv : (e.target as Element).closest("button")) return;
    e.preventDefault();
    sfx.wake();
    if (paused) return pause(false);
    if (canRestart()) newGame();
    holding = true;
    target = fieldX(e);
    cv.setPointerCapture(e.pointerId);
  });
  root.addEventListener("pointermove", (e) => {
    if (e.pointerType === "mouse" ? e.target === cv : holding) target = fieldX(e);
  });
  const release = (e: PointerEvent) => {
    holding = false;
    if (e.pointerType !== "mouse") target = null;
  };
  root.addEventListener("pointerup", release);
  root.addEventListener("pointercancel", release);
  cv.addEventListener("pointerleave", (e) => e.pointerType === "mouse" && !holding && (target = null));
  root.addEventListener("click", (e) => {
    const el = (e.target as Element).closest<HTMLElement>("button");
    if (!el) return;
    if (el.matches("[data-close]")) close();
    else if (el.matches("[data-mute]")) setAudio(AUDIO_NEXT[audio]);
    else if (el.matches("[data-again]")) newGame();
    else if (el.matches("[data-vibe]")) goVibe();
    else if (el.matches("[data-pick]")) choose(Number(el.dataset.pick));
  });
  const onBlur = () => {
    keys.clear();
    holding = false;
    pause(true);
  };
  const onVisibility = () => document.hidden && onBlur();
  addEventListener("keydown", onKey);
  addEventListener("keyup", onKey);
  addEventListener("blur", onBlur);
  addEventListener("resize", fit);
  document.addEventListener("visibilitychange", onVisibility);

  // ── loop ──
  let last = performance.now(), raf = 0;
  const loop = (now: number) => {
    const dt = Math.min(1 / 30, (now - last) / 1000);
    last = now;
    if (!paused) {
      update(dt);
      draw();
      bars();
    }
    raf = requestAnimationFrame(loop);
  };
  const close = () => {
    cancelAnimationFrame(raf);
    removeEventListener("keydown", onKey);
    removeEventListener("keyup", onKey);
    removeEventListener("blur", onBlur);
    removeEventListener("resize", fit);
    document.removeEventListener("visibilitychange", onVisibility);
    music?.close();
    sfx.close();
    root.classList.add("out");
    from?.setCovered(false);
    setTimeout(() => root.remove(), 160);
    document.documentElement.style.overflow = overflow;
    open = false;
    before?.focus?.({ preventScroll: true });
  };

  for (const id of Object.keys(UPS) as UpId[]) lv[id] = 0;
  lv.main = 1;
  newWave();
  hud();
  show(titleHTML());
  // the HUD wraps by what it holds and the pixel font's width: size the field again once both are in
  fit();
  document.fonts?.ready.then(() => root.isConnected && fit());
  music?.play(TITLE);
  draw();
  raf = requestAnimationFrame(loop);
}
