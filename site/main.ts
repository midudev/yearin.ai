// Landing page: copy button right away; hero tiles after first paint; below-the-fold sections load as you approach them.
import { DEFAULT_TRACK, type TrackId } from "../src/video/tracks.ts";

const copy = document.getElementById("copy") as HTMLButtonElement;
const cmd = document.getElementById("cmd")!;
const command = document.getElementById("cmd-text")!;
const npx = document.getElementById("npx");

// npx, pnpm or bun: the choice sets both commands on the page and is remembered
const PM = "yearin.ai:pm";
const pms = [...document.querySelectorAll<HTMLButtonElement>("#pm button")];
const run = () => command.textContent.trim();
const pick = (b: HTMLButtonElement) => {
  for (const o of pms) o.setAttribute("aria-pressed", String(o === b));
  command.textContent = b.dataset.cmd!;
  cmd.classList.toggle("long", b.dataset.cmd!.length > 15);
  if (npx) {
    npx.style.minWidth = "";
    npx.querySelector("code")!.textContent = b.dataset.cmd!;
  }
};
for (const b of pms) b.addEventListener("click", () => {
  pick(b);
  try {
    localStorage.setItem(PM, b.dataset.pm!);
  } catch {}
});
try {
  const saved = pms.find((b) => b.dataset.pm === localStorage.getItem(PM));
  if (saved) pick(saved);
} catch {}
let fx: Promise<typeof import("./celebrate.ts")> | null = null;
const warmFx = () => (fx ??= import("./celebrate.ts"));
copy.addEventListener("pointerenter", warmFx, { once: true, passive: true });
copy.addEventListener("focus", warmFx, { once: true });
let reset = 0;
copy.addEventListener("click", async () => {
  let ok = true;
  try {
    await navigator.clipboard.writeText(run());
  } catch {
    ok = false;
    const r = document.createRange();
    r.selectNodeContents(command);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(r);
  }
  clearTimeout(reset);
  copy.classList.remove("done");
  void copy.offsetWidth; // restart the pop animation
  copy.classList.add("done");
  cmd.classList.add("done");
  (await warmFx()).celebrate(copy, ok ? "Copied!" : "⌘C");
  reset = window.setTimeout(() => {
    copy.classList.remove("done");
    cmd.classList.remove("done");
    copy.textContent = "Copy";
  }, 1900);
});

// the command in "how it works" copies too
let npxReset = 0;
npx?.addEventListener("click", async () => {
  let ok = true;
  try {
    await navigator.clipboard.writeText(run());
  } catch {
    ok = false;
  }
  const code = npx.querySelector("code")!;
  npx.style.minWidth = `${npx.offsetWidth}px`; // "Copied!" is shorter: keep the line still
  (await warmFx()).celebrate(code, ok ? "Copied!" : "⌘C");
  clearTimeout(npxReset);
  npxReset = window.setTimeout(() => (code.textContent = run()), 1600);
});

const canvas = document.getElementById("demo") as HTMLCanvasElement;
const NAMES: Record<string, string> = { intro: "Intro", tokens: "Tokens", cost: "API value", days: "Days on", hours: "Peak hour", crew: "Your crew", craft: "Code", habits: "Habits", archetype: "Your achievements", summary: "Your card" };
const start = async () => {
  const [{ Player }, { loadAssets }, { demoStats }] = await Promise.all([import("../src/video/player.ts"), import("../src/video/render.ts"), import("./demo.ts")]);
  const stats = demoStats();
  await loadAssets(stats, "");
  const track = document.querySelector<HTMLInputElement>('input[name="track"]:checked');
  const player = new Player(canvas, stats, { showCost: true, showProject: false, music: (track?.value as TrackId) || DEFAULT_TRACK });
  player.loop = true;
  player.setMuted(true);
  const watch = document.getElementById("watch")!;
  const sound = document.getElementById("sound") as HTMLButtonElement;
  const setSound = (on: boolean) => {
    sound.setAttribute("aria-pressed", String(on));
    sound.textContent = on ? "Sound on" : "Sound off";
    player.setMuted(!on);
    if (on && !player.playing) player.play();
  };
  sound.addEventListener("click", () => setSound(sound.getAttribute("aria-pressed") !== "true"));
  canvas.addEventListener("click", () => player.toggle());

  // chapters that follow the video; click one to jump there
  const list = document.getElementById("chapters")!;
  const fmt = (x: number) => `${Math.floor(x / 60)}:${String(Math.floor(x % 60)).padStart(2, "0")}`;
  let items: HTMLElement[] = [];
  const renderChapters = () => {
    list.innerHTML = player.tl.scenes
      .map((sc, i) => `<li data-i="${i}" style="--c:${sc.accent}" role="button" tabindex="0"><b>${String(i + 1).padStart(2, "0")}</b><span>${NAMES[sc.id] || sc.id}</span><small>${fmt(sc.start)}</small><i></i></li>`)
      .join("");
    items = [...list.querySelectorAll<HTMLElement>("li")];
  };
  renderChapters();
  const jumpTo = (li: HTMLElement | null) => {
    if (!li) return;
    player.seek(player.tl.scenes[Number(li.dataset.i)].start + 0.05);
    if (!player.playing) player.play();
  };
  list.addEventListener("click", (e) => jumpTo((e.target as Element).closest<HTMLElement>("li[data-i]")));
  list.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const li = (e.target as Element).closest<HTMLElement>("li[data-i]");
    if (!li) return;
    e.preventDefault();
    jumpTo(li);
  });
  let current = -1;
  player.onTick = (t) => {
    const scenes = player.tl.scenes;
    let i = scenes.findIndex((sc) => t < sc.end);
    if (i < 0) i = scenes.length - 1;
    if (i !== current) {
      current = i;
      items.forEach((li, k) => {
        li.classList.toggle("past", k < i);
        li.classList.toggle("now", k === i);
        if (k !== i) li.style.removeProperty("--p");
      });
      watch.style.setProperty("--glow", scenes[i].accent);
    }
    const sc = scenes[i];
    items[i]?.style.setProperty("--p", Math.min(1, (t - sc.start) / (sc.end - sc.start)).toFixed(3));
  };
  player.onTick(player.pos, player.tl.duration);

  // soundtrack, live
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="track"]'))
    r.addEventListener("change", () => {
      player.opts.music = r.value as TrackId;
      player.rebuild();
      if (r.value !== "none") setSound(true);
    });
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) return;
  // play only while visible
  let visible = false;
  let resume = true;
  const sync = () => {
    if (visible && !document.hidden) {
      if (resume) player.play();
    } else if (player.playing) {
      resume = true;
      player.pause();
    }
  };
  player.onState = playing => { if (visible && !document.hidden) resume = playing; };
  document.addEventListener("visibilitychange", sync);
  new IntersectionObserver(([e]) => {
    visible = e.intersectionRatio >= 0.4;
    sync();
  }, { threshold: 0.4 }).observe(canvas);
};
// hydrate below-the-fold sections as the user approaches them so initial load only pays for the hero
const whenNear = (el: Element | null, fn: () => void, margin = 420) => {
  if (!el) return;
  let ran = false;
  const go = () => {
    if (ran) return;
    ran = true;
    io.disconnect();
    fn();
  };
  const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && go(), { rootMargin: margin + "px 0px" });
  io.observe(el);
};
const idle = (window as any).requestIdleCallback || ((f: () => void) => setTimeout(f, 120));
idle(() => {
  import("./tiles.ts").then(({ startTiles }) => startTiles());
});
const preview = document.querySelector<HTMLElement>(".rankings.preview")!;
whenNear(preview, async () => {
  try {
    const { fetchRankings, showTopLists } = await import("./ranking-lists.ts");
    showTopLists(await fetchRankings(), 5, 5);
  } catch {
    for (const list of preview.querySelectorAll(".list")) {
      list.innerHTML = '<li class="empty">Rankings unavailable. Try again later.</li>';
    }
  } finally {
    preview.classList.add("loaded");
  }
});
whenNear(canvas, start, 120);
whenNear(document.querySelector(".band"), async () => {
  import("./reads.ts").then(({ startReads }) => startReads());
  const { agentMark, markHTML } = await import("../src/shared/logos.ts");
  for (const li of document.querySelectorAll<HTMLElement>(".agents li[data-agent]")) {
    const slot = li.querySelector(".logo");
    if (slot) slot.outerHTML = markHTML(agentMark(li.dataset.agent!, (li.querySelector(".name") || li).textContent!.trim()), 22);
  }
});
whenNear(document.querySelector(".steps"), () => {
  import("./pixels.ts").then(({ startSteps }) => startSteps());
});
whenNear(document.getElementById("levels"), () => {
  import("./levels.ts").then(({ startLevels }) => startLevels());
});
