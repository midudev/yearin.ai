// The hero's little universe, all pixel art: a starfield with twinkles and the odd shooting star behind
// everything, and a spinning pixel planet under each logo. Planets and sky are drawn at low resolution
// (≈1 art pixel per 3 css pixels) at 12 fps and upscaled with `image-rendering: pixelated`; the logos
// tilt toward the pointer with CSS 3D. Nothing runs while the hero is off screen or the tab is hidden.

const FPS = 12;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => v / 16 - 0.5);

// five shades per planet, dark → light (ABGR when written to a Uint32Array on little-endian)
const abgr = (h: string) => {
  const n = parseInt(h.slice(1), 16);
  return (0xff000000 | ((n & 255) << 16) | (n & 0xff00) | ((n >> 16) & 255)) >>> 0;
};
const PALETTES: Record<string, string[]> = {
  violet: ["#140c29", "#2a1a57", "#46308c", "#7558d1", "#b8a2ff"],
  rose: ["#22091c", "#46173a", "#822b66", "#cf55a0", "#ffa8dc"],
  amber: ["#231504", "#523207", "#94600f", "#dda024", "#ffe28c"],
  lime: ["#0f1a07", "#243a0f", "#46701a", "#86bf2e", "#d6ff78"],
  teal: ["#041a21", "#0a3a49", "#137086", "#2db4d3", "#9cf0ff"],
  ember: ["#220a04", "#4f170a", "#923013", "#e2662a", "#ffb07a"],
};
const KIND: Record<string, { gas: boolean; ring: boolean; speed: number }> = {
  violet: { gas: true, ring: false, speed: 0.22 },
  rose: { gas: false, ring: false, speed: 0.16 },
  amber: { gas: false, ring: false, speed: -0.14 },
  lime: { gas: true, ring: true, speed: 0.2 },
  teal: { gas: false, ring: false, speed: 0.12 },
  ember: { gas: true, ring: true, speed: -0.18 },
};

// periodic value noise (period P along x so the surface wraps around the planet)
const hash = (x: number, y: number) => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function noise(x: number, y: number, P: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % P) + P) % P, x1 = (x0 + 1) % P;
  const a = hash(x0, yi), b = hash(x1, yi), c = hash(x0, yi + 1), d = hash(x1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

interface Planet {
  cv: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  img: ImageData;
  px: Uint32Array;
  /** pre-rendered background with back ring (copied in one typed-array set per frame) */
  back: Uint32Array;
  /** precomputed front ring pixels: interleaved [pixelIndex, colorAbgr] */
  front: Uint32Array;
  /** precomputed sphere pixels (only pixels inside d2 <= 1) */
  sIdx: Uint32Array;
  sLon: Float32Array;
  sLat: Float32Array;
  /** base lighting level (0..3), or 4 if on the lit rim */
  sBase: Uint8Array;
  pal: Uint32Array;
  kind: (typeof KIND)[string];
  seed: number;
}

function setupPlanet(tile: HTMLElement, i: number): Planet | null {
  const cv = tile.querySelector<HTMLCanvasElement>("canvas.planet");
  if (!cv) return null;
  const name = tile.dataset.planet || "violet";
  const kind = KIND[name] || KIND.violet;
  const size = parseFloat(getComputedStyle(tile).getPropertyValue("--s")) || 100;
  const n = Math.max(16, Math.round(size / 3));
  const w = kind.ring ? Math.round(n * 1.9) : n + 2;
  const h = n + 2;
  cv.width = w;
  cv.height = h;
  // css size keeps whole art pixels: (w/n) of the planet's size
  cv.style.width = `${(w / n) * 100}%`;
  cv.style.height = `${(h / n) * 100}%`;
  const ctx = cv.getContext("2d")!;
  const img = ctx.createImageData(w, h);
  const pal = new Uint32Array((PALETTES[name] || PALETTES.violet).map(abgr));
  const cx = w / 2, cy = h / 2, R = n / 2;
  const ringA = n * 0.92, ringB = n * 0.2;
  const back = new Uint32Array(w * h);
  const frontList: number[] = [];
  if (kind.ring) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const dy = y + 0.5 - cy;
        const dx = x + 0.5 - cx;
        const e = (dx / ringA) ** 2 + (dy / ringB) ** 2;
        if (e < 0.62 || e > 1) continue;
        const front = dy >= 0;
        if (!front && dx * dx + dy * dy < R * R) continue;
        const band = e < 0.78 ? 3 : e < 0.88 ? 2 : 1;
        const th = BAYER[(y & 3) * 4 + (x & 3)];
        const shade = (x - cx) / ringA < -0.2 + th * 0.4 ? band + 1 : band;
        const col = pal[Math.min(4, shade)];
        if (front) frontList.push(y * w + x, col);
        else back[y * w + x] = col;
      }
  }
  const idxList: number[] = [];
  const lonList: number[] = [];
  const latList: number[] = [];
  const baseList: number[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const nx = (x + 0.5 - cx) / R, ny = (y + 0.5 - cy) / R;
      const d2 = nx * nx + ny * ny;
      if (d2 > 1) continue;
      const nz = Math.sqrt(1 - d2);
      const lit = Math.max(0, nx * LX + ny * LY + nz * LZ);
      const th = BAYER[(y & 3) * 4 + (x & 3)];
      let level = Math.max(0, Math.min(3, Math.floor(lit * 3.2 + th * 0.9 + 0.35)));
      if (d2 > 0.86 && lit > 0.45) level = 4;
      idxList.push(y * w + x);
      lonList.push(Math.atan2(nx, nz) / (Math.PI * 2));
      latList.push(Math.asin(ny));
      baseList.push(level);
    }
  return {
    cv,
    ctx,
    img,
    px: new Uint32Array(img.data.buffer),
    back,
    front: new Uint32Array(frontList),
    sIdx: new Uint32Array(idxList),
    sLon: new Float32Array(lonList),
    sLat: new Float32Array(latList),
    sBase: new Uint8Array(baseList),
    pal,
    kind,
    seed: i * 17.3,
  };
}

const LX = -0.55, LY = -0.62, LZ = 0.56; // light from the upper left, a little in front

function drawPlanet(p: Planet, t: number) {
  const { px, back, front, sIdx, sLon, sLat, sBase, pal, kind, seed } = p;
  px.set(back);
  const rot = t * kind.speed + seed;
  const gas = kind.gas;
  for (let k = 0, len = sIdx.length; k < len; k++) {
    const base = sBase[k];
    if (base === 4) {
      px[sIdx[k]] = pal[4];
      continue;
    }
    const lon = sLon[k] + rot;
    const lat = sLat[k];
    let feature: number;
    if (gas) {
      const warp = noise(lon * 8, lat * 3 + seed, 8) * 1.6;
      feature = Math.sin(lat * 9 + warp) > 0.15 ? 1 : 0;
    } else {
      const v = noise(lon * 10, lat * 4 + seed, 10) * 0.65 + noise(lon * 22, lat * 9 + seed, 22) * 0.35;
      feature = v > 0.56 ? 1 : 0;
    }
    px[sIdx[k]] = pal[base + feature];
  }
  for (let k = 0, len = front.length; k < len; k += 2) px[front[k]] = front[k + 1];
  p.ctx.putImageData(p.img, 0, 0);
}

// ── sky ─────────────────────────────────────────────────────────────────────────────
interface Star {
  x: number;
  y: number;
  c: string;
  big: boolean;
  tw: number;
}
function sky(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d", { alpha: false })!;
  let W = 0, H = 0, PX = 3;
  let base: HTMLCanvasElement | null = null;
  let stars: Star[] = [];
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const ACC = ["#ff6b35", "#c6f432", "#38d9ff", "#ff5cd6", "#a78bff", "#ffd23f"];

  const resize = () => {
    PX = innerWidth < 700 ? 2 : 3;
    W = Math.ceil(innerWidth / PX);
    H = Math.ceil(innerHeight / PX);
    canvas.width = W;
    canvas.height = H;
    seed = 3;
    stars = Array.from({ length: Math.round((W * H) / 900) }, () => ({ x: Math.floor(rnd() * W), y: Math.floor(rnd() * H), c: rnd() < 0.82 ? "#ffffff" : ACC[Math.floor(rnd() * ACC.length)], big: rnd() < 0.07, tw: rnd() * 6.28 }));
    // static layer: a dithered glow behind the headline
    base = document.createElement("canvas");
    base.width = W;
    base.height = H;
    const b = base.getContext("2d")!;
    b.fillStyle = "#000";
    b.fillRect(0, 0, W, H);
    const img = b.getImageData(0, 0, W, H);
    const px = new Uint32Array(img.data.buffer);
    // three faint steps of violet, blended into each other with ordered dithering
    const steps = [abgr("#030206"), abgr("#06040b"), abgr("#0a0612")];
    const gx = W / 2, gy = H * 0.44, rx = W * 0.5, ry = H * 0.5;
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const d = Math.sqrt(((x - gx) / rx) ** 2 + ((y - gy) / ry) ** 2) + BAYER[(y & 3) * 4 + (x & 3)] * 0.5;
        if (d < 0.45) px[y * W + x] = steps[2];
        else if (d < 0.75) px[y * W + x] = steps[1];
        else if (d < 1.05) px[y * W + x] = steps[0];
      }
    b.putImageData(img, 0, 0);
  };

  let shoot = { t0: 2, x: 0, y: 0, dx: 0, dy: 0 };
  const draw = (t: number) => {
    if (!base) return;
    ctx.drawImage(base, 0, 0);
    for (const s of stars) {
      const tw = Math.sin(t * 1.6 + s.tw);
      if (tw < -0.75) continue; // blinked out
      // stars behind the headline and the command stay quiet
      const quiet = Math.abs(s.x - W / 2) < W * 0.22 && s.y > H * 0.15 && s.y < H * 0.85 ? 0.3 : 1;
      ctx.globalAlpha = (s.c === "#ffffff" ? 0.35 + 0.35 * (tw + 1) * 0.5 : 0.6) * quiet;
      ctx.fillStyle = s.c;
      ctx.fillRect(s.x, s.y, 1, 1);
      if (s.big && tw > 0.4) {
        // four-point sparkle
        ctx.globalAlpha *= 0.55;
        ctx.fillRect(s.x - 1, s.y, 1, 1);
        ctx.fillRect(s.x + 1, s.y, 1, 1);
        ctx.fillRect(s.x, s.y - 1, 1, 1);
        ctx.fillRect(s.x, s.y + 1, 1, 1);
      }
    }
    // a shooting star every few seconds
    const st = t - shoot.t0;
    if (st > 0 && st < 0.9) {
      for (let k = 0; k < 10; k++) {
        const f = st * 1.1 - k * 0.012;
        if (f < 0) break;
        ctx.globalAlpha = (1 - k / 10) * (1 - st / 0.9);
        ctx.fillStyle = k < 2 ? "#ffffff" : "#ffd23f";
        ctx.fillRect(Math.round(shoot.x + shoot.dx * f), Math.round(shoot.y + shoot.dy * f), 1, 1);
      }
    } else if (st >= 0.9) {
      shoot = { t0: t + 4 + rnd() * 6, x: W * (0.2 + rnd() * 0.6), y: H * rnd() * 0.3, dx: W * (rnd() < 0.5 ? -0.35 : 0.35), dy: H * 0.25 };
    }
    ctx.globalAlpha = 1;
  };
  return { resize, draw };
}

/** A tile's logo as standalone SVG markup, in its tint, for the minigame's ship. */
function logoSVG(tile: HTMLElement) {
  const ref = tile.querySelector(".glyph.top use")?.getAttribute("href");
  const sym = ref ? document.querySelector(ref) : null;
  if (!sym) return "";
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", sym.getAttribute("viewBox") || "0 0 24 24");
  svg.setAttribute("color", getComputedStyle(tile).color);
  svg.setAttribute("fill", "currentColor");
  for (const c of sym.childNodes) svg.append(c.cloneNode(true));
  return new XMLSerializer().serializeToString(svg);
}

// ── loop ────────────────────────────────────────────────────────────────────────────
export function startTiles() {
  const hero = document.querySelector<HTMLElement>(".hero");
  if (!hero) return;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const skyCanvas = document.createElement("canvas");
  skyCanvas.id = "sky";
  skyCanvas.setAttribute("aria-hidden", "true");
  document.body.prepend(skyCanvas);
  const s = sky(skyCanvas);

  const tiles = [...document.querySelectorAll<HTMLElement>(".tile")].map((el, i) => ({
    el,
    logo: el.querySelector<HTMLElement>(".logo-3d")!,
    planet: setupPlanet(el, i),
    depth: Number(el.dataset.depth) || 1,
    phase: i * 1.7,
    shown: true,
    position: "",
    tilt: "",
  }));

  let winW = innerWidth, winH = innerHeight;
  const syncShown = () => {
    winW = innerWidth;
    winH = innerHeight;
    for (const tile of tiles) tile.shown = !!tile.el.offsetParent;
  };
  let px = 0.5, py = 0.4, cx = 0.5, cy = 0.4, raf = 0, visible = true, last = performance.now(), t = 0, acc = 1;

  // easter egg: a planet launches its agent into a bug-squashing minigame (bugs.ts). The hero's text sits
  // above the tiles, so the planet under the pointer is found by position, not by the event's target.
  const UI = "a, button, input, label, .cmd";
  const planetAt = (e: MouseEvent) =>
    e.target instanceof Element && e.target.closest(UI)
      ? undefined
      : tiles.find(({ el, planet, shown }) => {
          if (!planet || !shown) return false;
          const r = el.getBoundingClientRect();
          return Math.hypot(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2) < r.width * 0.52;
        });
  const game = () => import("./bugs.ts");
  let hot: (typeof tiles)[number] | undefined;
  let covered = false;
  const setCovered = (value: boolean) => {
    covered = value;
    if (covered) {
      cancelAnimationFrame(raf);
      raf = 0;
      pointer = null;
      hot?.el.classList.remove("hot");
      hot = undefined;
      hero.classList.remove("on-planet");
    } else {
      resume();
    }
  };
  hero.addEventListener("click", async (e) => {
    const tile = planetAt(e);
    if (!tile) return;
    const { play } = await game();
    const color = (PALETTES[tile.el.dataset.planet!] || PALETTES.violet)[4];
    play({ name: tile.el.dataset.name || "Your agent", color, logo: logoSVG(tile.el) },
      { tile: tile.el, planet: tile.planet!.cv, size: tile.el.offsetWidth, setCovered });
  });

  let pointer: PointerEvent | null = null;
  const hover = () => {
    const e = pointer;
    pointer = null;
    if (!e || !visible) return;
    const h = planetAt(e);
    if (h === hot) return;
    hot?.el.classList.remove("hot");
    h?.el.classList.add("hot");
    hero.classList.toggle("on-planet", !!h);
    if (h && !hot) game(); // warm it up
    hot = h;
  };
  addEventListener("pointermove", (e: PointerEvent) => {
    if (!visible || covered) return;
    px = e.clientX / winW;
    py = e.clientY / winH;
    if (e.pointerType !== "mouse") return;
    // Hit-test once per frame, before writing transforms. Reduced motion has no frame loop.
    if (reduce && !pointer) requestAnimationFrame(hover);
    pointer = e;
  }, { passive: true });

  const syncScroll = () => {
    skyCanvas.style.opacity = String(1 - Math.min(1, scrollY / (winH || 1)) * 0.5);
  };
  addEventListener("scroll", syncScroll, { passive: true });

  const paint = () => {
    s.draw(t);
    for (const tile of tiles) if (tile.planet && tile.shown) drawPlanet(tile.planet, t);
  };
  const frame = (now: number) => {
    if (pointer) hover();
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    cx += (px - cx) * Math.min(1, dt * 4);
    cy += (py - cy) * Math.min(1, dt * 4);
    // smooth 3D tilt every frame; the pixel art steps at 12 fps like a sprite animation
    for (const tile of tiles) {
      if (!tile.shown) continue;
      const d = tile.depth;
      const ry = -14 + (cx - 0.5) * 50 * d;
      const rx = 12 - (cy - 0.5) * 40 * d;
      const fy = Math.sin(t * 0.9 + tile.phase) * 7 * d;
      const position = `translate3d(${((cx - 0.5) * -26 * d).toFixed(1)}px, ${((cy - 0.5) * -18 * d + fy).toFixed(1)}px, 0)`;
      const tilt = `rotateX(${rx.toFixed(1)}deg) rotateY(${ry.toFixed(1)}deg)`;
      if (position !== tile.position) tile.el.style.transform = tile.position = position;
      if (tilt !== tile.tilt) tile.logo.style.transform = tile.tilt = tilt;
    }
    acc += dt;
    if (acc >= 1 / FPS) {
      acc = 0;
      paint();
    }
    raf = visible && !document.hidden ? requestAnimationFrame(frame) : 0;
  };
  const resume = () => {
    if (!raf && visible && !covered && !document.hidden && !reduce) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  };
  addEventListener("resize", () => {
    syncShown();
    s.resize();
    paint();
    syncScroll();
  }, { passive: true });
  syncShown();
  s.resize();
  paint();
  requestAnimationFrame(() => {
    skyCanvas.classList.add("on");
    syncScroll();
  });
  if (reduce) return;
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    resume();
  }).observe(hero);
  document.addEventListener("visibilitychange", resume);
  resume();
}
