import { rankCard } from "./rank-card.ts";
import { recapHTML, ICON_MUTED, ICON_PAUSE, ICON_PLAY, ICON_SOUND } from "./html.ts";
import type { Stats } from "../shared/types.ts";
import { formatTime } from "../shared/format.ts";
import { Player } from "../video/player.ts";
import { loadAssets, archetypeAccent, type VideoOptions } from "../video/render.ts";
import { drawCard, type CardFormat } from "../video/card.ts";
import { DEFAULT_TRACK, TRACKS, type TrackId } from "../video/tracks.ts";

declare global {
  interface Window {
    __YEARIN_AI__?: Stats;
  }
}

const $ = <T extends HTMLElement | null = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const storeGet = (k: string, d: string) => {
  try {
    return localStorage.getItem("yearin.ai:" + k) ?? localStorage.getItem("vibeyear:" + k) ?? localStorage.getItem("vibed:" + k) ?? d;
  } catch {
    return d;
  }
};
const storeSet = (k: string, v: string) => {
  try {
    localStorage.setItem("yearin.ai:" + k, v);
  } catch {}
};
let ACCENT = "#ffffff";

const recap = document.getElementById("recap");
const published = !!recap;

function linkControls(panel: HTMLElement, url: string) {
  const copy = $(".copy-link", panel);
  copy.onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      copy.textContent = "Copied!";
      setTimeout(() => copy.textContent = "Copy link", 2000);
    } catch {
      window.prompt("Copy the public link", url);
    }
  };
  const share = $(".share-link", panel);
  if (!navigator.share) share.remove();
  else share.onclick = () => navigator.share({ title: document.title, url }).catch(() => {});
}

async function boot() {
  const data = recap ?? document.getElementById("local-stats");
  const s: Stats = data ? JSON.parse(data.textContent) : window.__YEARIN_AI__ ?? (await (await fetch("/stats.json" + location.search)).json());
  data?.remove();
  const year = $("#year");
  if (year.textContent !== String(s.year)) year.textContent = String(s.year);
  if (published) s.publicUrl = location.origin + location.pathname;
  else $("#meta").textContent = `read locally in ${(s.collectMs / 1000).toFixed(1)}s`;
  ACCENT = archetypeAccent(s.archetype.id);
  document.documentElement.style.setProperty("--accent", ACCENT);
  // Public recaps arrive rendered by the Worker: only behavior is added, nothing in the page moves.
  const app = $("#app");
  if (!app.firstElementChild) app.innerHTML = recapHTML(s, published);
  if (!s.agents.length) return;
  const assets = loadAssets(s, "/");
  const links = $(".recap-link");
  if (links && s.publicUrl) linkControls(links, s.publicUrl);
  stickyPlayer();
  rankCard(s, ACCENT);
  tooltips();
  await assets;
  const music = storeGet("music", DEFAULT_TRACK);
  const opts: VideoOptions = {
    showCost: !published && storeGet("cost", "1") === "1",
    showProject: !published && storeGet("project", "0") === "1",
    music: TRACKS.find((t) => t.id === music)?.id ?? DEFAULT_TRACK,
  };
  setupPlayer(s, opts);
}

/** Lets tall controls scroll into view before the player pins (see .player in app.css). Set early, before anything can scroll. */
function stickyPlayer() {
  const panel = $(".player");
  new ResizeObserver(([entry]) => {
    panel.style.setProperty("--player-height", Math.ceil(entry.contentRect.height) + "px");
  }).observe(panel);
}

function tooltips() {
  const tip = $("#tip");
  let shown = false;
  document.addEventListener("pointermove", (e) => {
    const el = (e.target as Element).closest?.("[data-tip]");
    if (!el) {
      if (shown) {
        shown = false;
        tip.classList.remove("on");
      }
      return;
    }
    const text = el.getAttribute("data-tip");
    if (tip.textContent !== text) tip.textContent = text;
    tip.style.left = e.clientX + "px";
    tip.style.top = e.clientY + "px";
    if (!shown) {
      shown = true;
      tip.classList.add("on");
    }
  }, { passive: true });
}

function setupPlayer(s: Stats, opts: VideoOptions) {
  const canvas = $<HTMLCanvasElement>("#video");
  const screen = $("#screen");
  const fill = $("#fill");
  const timeEl = $("#time");
  const toggleBtn = $("#toggle");
  const muteBtn = $("#mute");
  const player = new Player(canvas, s, opts);
  (window as any).__yearin = player;
  let lastTime = "";
  player.onTick = (t, d) => {
    fill.style.transform = `scaleX(${(t / d).toFixed(4)})`;
    const txt = `${formatTime(t)} / ${formatTime(d)}`;
    if (txt !== lastTime) {
      lastTime = txt;
      timeEl.textContent = txt;
    }
  };
  player.onState = (p) => {
    screen.classList.toggle("playing", p);
    toggleBtn.innerHTML = p ? ICON_PAUSE : ICON_PLAY;
  };
  player.onTick(player.pos, player.tl.duration);
  screen.addEventListener("click", () => player.toggle());
  toggleBtn.addEventListener("click", () => player.toggle());
  muteBtn.addEventListener("click", () => {
    player.setMuted(!player.muted);
    muteBtn.innerHTML = player.muted ? ICON_MUTED : ICON_SOUND;
  });
  const scrub = $("#scrub");
  const seekTo = (e: PointerEvent) => {
    const r = scrub.getBoundingClientRect();
    player.seek(((e.clientX - r.left) / r.width) * player.tl.duration);
  };
  scrub.addEventListener("pointerdown", (e) => {
    scrub.setPointerCapture(e.pointerId);
    seekTo(e);
    const move = (ev: PointerEvent) => seekTo(ev);
    const stop = () => {
      scrub.removeEventListener("pointermove", move);
      scrub.removeEventListener("pointerup", stop);
      scrub.removeEventListener("pointercancel", stop);
    };
    scrub.addEventListener("pointermove", move);
    scrub.addEventListener("pointerup", stop);
    scrub.addEventListener("pointercancel", stop);
  });
  scrub.addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") player.seek(player.pos + 2);
    if (e.key === "ArrowLeft") player.seek(player.pos - 2);
  });
  document.addEventListener("keydown", (e) => {
    if (e.code === "Space" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      player.toggle();
    }
  });

  // rendered only where they apply: no API value on public pages, no project without projects
  const cost = $<HTMLInputElement | null>("#optCost");
  const project = $<HTMLInputElement | null>("#optProject");
  const radios = [...document.querySelectorAll<HTMLInputElement>('input[name="music"]')];
  for (const r of radios) r.checked = r.value === opts.music;
  if (cost) cost.checked = opts.showCost;
  if (project) project.checked = opts.showProject;
  let blob: Blob | null = null;
  const update = () => {
    opts.showCost = !!cost?.checked;
    opts.showProject = !!project?.checked;
    opts.music = (radios.find((r) => r.checked)?.value as TrackId) || DEFAULT_TRACK;
    storeSet("music", opts.music);
    if (!published) storeSet("cost", opts.showCost ? "1" : "0");
    if (!published) storeSet("project", opts.showProject ? "1" : "0");
    blob = null;
    $("#dlLabel").textContent = "Download video";
    share.hidden = true;
    $("#dlNote").textContent = `1080×1920 MP4${opts.music === "none" ? "" : " with sound"}, rendered by your browser.`;
    player.rebuild();
    drawCards();
  };
  cost?.addEventListener("change", update);
  project?.addEventListener("change", update);
  for (const r of radios) r.addEventListener("change", update);

  const shareText = `My ${s.year} in AI. ${s.publicUrl || "https://yearin.ai"}`;
  const file = (b: Blob, suffix: string) => new File([b], `yearin.ai-${s.year}${suffix}`, { type: b.type });
  const save = (b: Blob, suffix: string) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(b);
    a.download = `yearin.ai-${s.year}${suffix}`;
    a.style.display = "none";
    document.body.append(a); // Firefox only downloads from a link that is in the page
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  };
  const dl = $<HTMLButtonElement>("#download");
  const share = $<HTMLButtonElement>("#share");
  dl.addEventListener("click", async () => {
    if (blob) return save(blob, ".mp4");
    const controls = [dl, cost, project, ...radios].filter((c) => !!c);
    for (const control of controls) control.disabled = true;
    if (player.playing) player.pause();
    const label = $("#dlLabel");
    const bar = $("#bar");
    const t0 = performance.now();
    try {
      label.textContent = "Preparing video…";
      const [{ exportMP4 }, music] = await Promise.all([import("../video/export.ts"), player.music]);
      const made = await exportMP4(player.tl, music, (p) => {
        bar.style.width = p * 100 + "%";
        label.textContent = `Rendering ${Math.round(p * 100)}%`;
      });
      blob = made.blob;
      label.textContent = `Download again · ${(blob.size / 1e6).toFixed(1)} MB`;
      // say so when this browser could only make a file that some apps won't play
      const gaps = [
        made.video !== "avc" && `the video is ${made.video.toUpperCase()}, not H.264`,
        opts.music !== "none" && !made.audio && "it has no sound",
        made.audio === "opus" && "the sound is Opus, not AAC",
      ].filter(Boolean);
      if (gaps.length) $("#dlNote").textContent = `This browser can't do better: ${gaps.join(" and ")}. For a file every app plays, export it from Chrome or Edge.`;
      save(blob, ".mp4");
      console.info(`yearin.ai: exported in ${((performance.now() - t0) / 1000).toFixed(1)}s`);
      if (navigator.canShare?.({ files: [file(blob, ".mp4")] })) share.hidden = false;
    } catch (e: any) {
      label.textContent = e?.message?.slice(0, 60) || "Export failed";
    } finally {
      bar.style.width = "0";
      for (const control of controls) control.disabled = false;
    }
  });
  share.addEventListener("click", () => blob && navigator.share({ files: [file(blob, ".mp4")], text: shareText }).catch(() => {}));
  const cards = [...document.querySelectorAll<HTMLButtonElement>(".card")].map((button) => ({
    button,
    canvas: $<HTMLCanvasElement>("canvas", button),
    format: button.dataset.format as CardFormat,
  }));
  const drawCards = () => {
    for (const { canvas, format } of cards) drawCard(canvas.getContext("2d")!, s, opts, format);
  };
  drawCards();
  // phones get the share sheet, which can also save to the photos; a mouse gets the file
  const touch = matchMedia("(pointer: coarse)").matches;
  for (const { button, canvas, format } of cards)
    button.addEventListener("click", () =>
      canvas.toBlob((b) => {
        if (!b) return;
        const suffix = `-${format}.png`;
        const files = [file(b, suffix)];
        if (touch && navigator.canShare?.({ files })) navigator.share({ files, text: shareText }).catch((e) => e?.name !== "AbortError" && save(b, suffix));
        else save(b, suffix);
      }, "image/png"),
    );
}

boot();
