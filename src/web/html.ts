// The recap page's markup as pure functions of the stats. The Worker renders it into the HTML of public
// recaps, so they arrive in their final layout and nothing moves when the script runs (no layout shift);
// the local page renders it in the browser. app.ts then adds behavior to whichever markup is there.
import { best, METRICS, percentile, rarity } from "../shared/rankings.ts";
import type { Stats } from "../shared/types.ts";
import { accentRamp, compact, countryName, escHTML as esc, int, money, pct, hour12, shortDate, topPct, duration, WEEKDAYS, MONTHS } from "../shared/format.ts";
import { buildHeatmap } from "../shared/heatmap.ts";
import { agentMark, makerMark, markHTML } from "../shared/logos.ts";
import { archetypeAccent, iconPixels } from "../video/icons.ts";
import { DEFAULT_TRACK, TRACKS } from "../video/tracks.ts";

interface View {
  published: boolean;
  accent: string;
  ramp: readonly string[];
}

/** Everything inside <main id="app">. `url` is the public link to show, if any. */
export function recapHTML(s: Stats, published: boolean, url = s.publicUrl) {
  if (!s.agents.length)
    return `<div class="empty"><p class="px" style="font-size:32px;color:#fff">No agent history for ${s.year}</p><p>Use Claude Code, Codex, Antigravity, Grok Build, OpenCode, Copilot CLI, Junie, Grok… and come back.</p></div>`;
  // the page wears the color of your archetype
  const accent = archetypeAccent(s.archetype.id);
  const v: View = { published, accent, ramp: accentRamp(accent) };
  return playerHTML(s, v, url && /^https?:\/\//.test(url) ? url : "") + `<div class="stats">${statsHTML(s, v)}</div>`;
}

export const ICON_PLAY = `<svg width="12" height="14" viewBox="0 0 12 14"><path d="M0 0h3v2h3v2h3v2h3v2H9v2H6v2H3v2H0z" fill="#fff"/></svg>`;
export const ICON_PAUSE = `<svg width="12" height="14" viewBox="0 0 12 14"><path d="M1 0h3v14H1zM8 0h3v14H8z" fill="#fff"/></svg>`;
export const ICON_SOUND = `<svg width="16" height="14" viewBox="0 0 16 14"><path d="M0 4h3l4-4h2v14H7l-4-4H0zM11 4h2v6h-2zM14 2h2v10h-2z" fill="#fff"/></svg>`;
export const ICON_MUTED = `<svg width="16" height="14" viewBox="0 0 16 14"><path d="M0 4h3l4-4h2v14H7l-4-4H0zM11 5h2v2h-2zM13 7h2v2h-2zM13 3h2v2h-2zM11 9h2v2h-2z" fill="#fff"/></svg>`;

function playerHTML(s: Stats, v: View, url: string) {
  // The canvas keeps its 9:16 box from CSS; the player sizes its pixels. Options a public page cannot use are not rendered at all.
  return `<section class="player" aria-label="yearin.ai video">
    <div class="screen" id="screen"><canvas id="video" width="270" height="480"></canvas>
      <button class="play" id="play" aria-label="Play"><span><svg width="22" height="26" viewBox="0 0 22 26"><path d="M0 0h4v2h4v2h4v2h4v2h4v2h2v6h-2v2h-4v2h-4v2H8v2H4v2H0z" fill="#000"/></svg></span></button>
    </div>
    <div class="controls">
      <button class="icon-btn" id="toggle" aria-label="Play or pause">${ICON_PLAY}</button>
      <div class="scrub" id="scrub" role="slider" aria-label="Seek" tabindex="0"><i id="fill"></i></div>
      <button class="icon-btn" id="mute" aria-label="Mute">${ICON_SOUND}</button>
      <span class="time px" id="time">0:00 / 0:00</span>
    </div>
    ${url ? linkHTML(url, v.published) : ""}
    <div class="opts">
      <div class="seg" role="radiogroup" aria-label="Music">${TRACKS.map((t) => `<label><input type="radio" name="music" value="${t.id}"${t.id === DEFAULT_TRACK ? " checked" : ""} /><span>${t.name}</span></label>`).join("")}</div>
      ${v.published ? "" : `<label class="check"><input type="checkbox" id="optCost" /> Show API value</label>`}
      ${s.projects[0] ? `<label class="check"><input type="checkbox" id="optProject" /> Show my top project (${esc(s.projects[0].name)})</label>` : ""}
      <div class="actions">
        <button class="btn" id="download"><span class="bar" id="bar"></span><em id="dlLabel">Download video</em></button>
        <button class="btn ghost" id="share" hidden>Share</button>
      </div>
      <p class="note" id="dlNote">1080×1920 MP4 with sound, rendered by your browser.</p>
      <div class="cards">${cardHTML("vertical", 1080, 1440)}${cardHTML("horizontal", 1600, 900)}</div>
    </div>
  </section>`;
}

/** A shareable image (src/video/card.ts), previewed at its real proportions. Clicking it saves the PNG. */
const cardHTML = (format: string, w: number, h: number) =>
  `<button type="button" class="card" style="flex-grow:${w / h}" data-format="${format}" aria-label="Save the ${format} image, ${w}×${h} PNG"><canvas width="${w}" height="${h}"></canvas><span>↓ ${format === "vertical" ? "Vertical" : "Horizontal"}</span></button>`;

function linkHTML(url: string, published: boolean) {
  const label = published ? "<span>Share this recap</span>" : `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Open public recap ↗</a>`;
  // Share comes first: browsers without Web Share drop it, and the right-aligned Copy button stays where it is
  return `<div class="recap-link">${label}<button type="button" class="share-link">Share</button><button type="button" class="copy-link" aria-live="polite">Copy link</button></div>`;
}

function kpi(label: string, value: string, sub = "") {
  return `<div class="kpi"><span>${esc(label)}</span><b>${value}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
}
function row(name: string, value: string, share: number, sub = "", logo = "", color = "") {
  return `<div class="row${share >= 0.999 ? " lead" : ""}"><span class="name">${logo}${esc(name)}${sub ? ` <small>${esc(sub)}</small>` : ""}</span><span class="v">${esc(value)}</span><span class="track"><i style="width:${Math.max(0.6, share * 100).toFixed(1)}%${color ? ";background:" + color : ""}"></i></span></div>`;
}

/** The archetype's pixel icon as SVG, one path per color: drawn with the page, no canvas to paint later. */
function personaSVG(s: Stats, accent: string) {
  const { w, h, px } = iconPixels(s.archetype.id, accent);
  const paths = new Map<string, string>();
  for (const p of px) paths.set(p.color, (paths.get(p.color) ?? "") + `M${p.x} ${p.y}h1v1h-1z`);
  return `<svg id="persona" viewBox="0 0 ${w} ${h}" width="64" height="${Math.round((64 * h) / w)}" shape-rendering="crispEdges" aria-hidden="true">${[...paths]
    .map(([color, d]) => `<path fill="${esc(color)}" d="${d}"/>`)
    .join("")}</svg>`;
}

function statsHTML(s: Stats, v: View) {
  const { published } = v;
  const t = s.totals;
  const multi = s.agents.length > 1;
  const out: string[] = [];
  out.push(`<section class="hero"><h1>${published ? "My" : "Your"} ${s.year} <br><span class="acc">in AI.</span></h1>
    <div class="persona">${personaSVG(s, v.accent)}<div><b>${esc(s.archetype.title)}</b><p>${esc(s.archetype.line)}</p></div></div>
    ${worldwide(s)}
    <div class="kpis">
      ${kpi("Tokens", compact(t.tokens), `${pct(t.cacheRead / Math.max(1, t.tokens))} from cache`)}
      ${published ? kpi("Peak hour", hour12(s.peakHour)) : kpi("API value", t.cost >= 0.01 ? money(t.cost) : "—", "at list prices")}
      ${kpi("Prompts", int(t.prompts), published ? "" : `${Math.round(s.prompt.avgWords)} words on average`)}
      ${kpi("Active days", String(t.activeDays), s.streak.longest > 1 ? `${s.streak.longest}-day best streak` : "")}
      ${kpi("Sessions", int(t.sessions), t.activeHours >= 1 ? `${int(t.activeHours)} hours of active work` : "")}
      ${kpi(t.linesAdded ? "Lines written" : "Tool calls", compact(t.linesAdded || t.toolCalls), t.linesAdded ? `${compact(t.linesRemoved)} removed` : "")}
    </div></section>`);

  out.push(`<section class="sec"><h2><span>Activity</span><em>${s.busiestDay ? `busiest: ${shortDate(s.busiestDay.date)}` : ""}</em></h2>${heatSVG(s, v.ramp)}
    <div class="legend"><span>${s.streak.current > 1 ? `on a ${s.streak.current}-day streak now` : ""}</span><span class="sp"></span>less ${v.ramp.map((c) => `<i style="background:${c}"></i>`).join("")} more</div></section>`);

  const wdMax = Math.max(...s.weekdays, 1);
  out.push(`<section class="sec grid2">
    <div><h2><span>Hour of day</span><em>peak ${hour12(s.peakHour)}</em></h2>${barsSVG(s.hours, s.peakHour, v.accent, (i, n) => `${hour12(i)} · ${int(n)} prompts`)}<div class="axis"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>11 PM</span></div>
      <p class="note">${pct(s.nightShare)} after midnight · ${pct(s.earlyShare)} before 9 AM</p></div>
    <div><h2><span>Day of week</span><em>${pct(s.weekendShare)} on weekends</em></h2><div class="rows">${[1, 2, 3, 4, 5, 6, 0]
      .map((d) => row(WEEKDAYS[d], int(s.weekdays[d]), s.weekdays[d] / wdMax))
      .join("")}</div></div></section>`);

  const aMax = Math.max(...s.agents.map((a) => a.tokens), 1);
  out.push(`<section class="sec"><h2><span>Agents</span><em>${s.agents.length} used</em></h2><div class="rows">${s.agents
    .map((a) => {
      const mark = agentMark(a.id, a.name);
      return row(a.name, a.tokens ? compact(a.tokens) : "—", a.tokens / aMax, `${int(a.prompts)} prompts · ${int(a.sessions)} sessions${a.cost >= 1 ? " · " + money(a.cost) : ""}`, markHTML(mark), mark.color);
    })
    .join("")}</div></section>`);

  const chips = (list: { name: string; count: number }[]) => `<div class="chips">${list.map((x) => `<span class="chip">${esc(x.name)} <b>${compact(x.count)}</b></span>`).join("")}</div>`;
  if (published) {
    if (s.tools.length || s.languages.length) out.push(`<section class="sec grid2">
      ${s.tools.length ? `<div><h2>Tools</h2>${chips(s.tools)}</div>` : ""}
      ${s.languages.length ? `<div><h2>Languages</h2>${chips(s.languages)}</div>` : ""}
    </section>`);
    return out.join("");
  }

  const mMax = Math.max(...s.models.map((m) => m.tokens), 1);
  out.push(`<section class="sec grid2">
    <div><h2><span>Models</span><em>${s.models.length}${s.models.length >= 12 ? "+" : ""}</em></h2><div class="rows">${s.models
      .slice(0, 8)
      .map((m) => {
        const maker = makerMark(m.id);
        return row(m.name, compact(m.tokens), m.tokens / mMax, [maker?.name, m.cost >= 1 ? money(m.cost) : ""].filter(Boolean).join(" · "), markHTML(maker), maker?.color);
      })
      .join("")}</div></div>
    <div><h2><span>Projects</span><em>${int(t.projects)} total</em></h2><div class="rows">${s.projects
      .slice(0, 8)
      .map((p) => row(p.name, int(p.prompts), p.prompts / Math.max(1, s.projects[0].prompts), p.agents.length > 1 ? p.agents.join(", ") : ""))
      .join("")}</div></div></section>`);

  out.push(`<section class="sec grid2">
    <div><h2><span>Tools your agents used</span><em>${compact(t.toolCalls)} calls</em></h2>${chips(s.tools)}</div>
    <div><h2><span>Commands they ran</span></h2>${chips(s.commands)}</div>
    <div><h2><span>Languages touched</span></h2>${chips(s.languages)}</div>
    <div><h2><span>Slash commands</span></h2>${s.slash.length ? chips(s.slash) : `<p class="note">none</p>`}</div></section>`);

  const w = s.words;
  out.push(`<section class="sec"><h2><span>Habits</span><em>${compact(t.promptWords)} words typed</em></h2><div class="habits">
    ${kpi("Please & thanks", int(w.please + w.thanks))}
    ${kpi("Sorry", int(w.sorry))}
    ${kpi("Swear words", int(w.swears))}
    ${kpi("Asked “why?”", int(w.why))}
    ${kpi("Asked for a fix", int(w.fix))}
    ${kpi("Stopped mid-answer", int(w.interrupts))}
    ${kpi("“Continue” and friends", int(w.continue))}
    ${kpi("“Absolutely right”", int(w.absolutelyRight))}
    ${kpi("Catchphrase", s.favoritePrompt ? "“" + esc(s.favoritePrompt.text.slice(0, 18)) + "”" : "—", s.favoritePrompt ? `typed ${s.favoritePrompt.count} times` : "")}
  </div></section>`);

  out.push(`<section class="sec"><h2><span>Sessions</span></h2><div class="kpis">
    ${kpi("Average session", s.avgSessionMin >= 1 ? `${Math.round(s.avgSessionMin)}m` : "—", "of active work")}
    ${kpi(
      "Longest run",
      s.longestSession ? duration(s.longestSession.ms) : "—",
      s.longestSession
        ? `${s.longestSession.project || s.longestSession.agent}${Number.isFinite(s.longestSession.start) ? " · " + shortDate(new Date(s.longestSession.start).toISOString().slice(0, 10)) : ""}`
        : "",
    )}
    ${kpi(
      multi ? "Top agent" : "Top model",
      (multi ? markHTML(s.agents[0] ? agentMark(s.agents[0].id, s.agents[0].name) : null, 28) : markHTML(s.models[0] ? makerMark(s.models[0].id) : null, 28)) +
        esc((multi ? s.agents[0]?.name : s.models[0]?.name) || "—"),
    )}
  </div></section>`);

  const notes = [...s.notes, `Costs use public API list prices (LiteLLM); subscriptions bill differently. Tokens include cache reads and writes.`];
  out.push(`<section class="notes">${notes.map((n) => `<p>${esc(n)}</p>`).join("")}</section>`);
  return out.join("");
}

function worldwide(s: Stats) {
  const g = s.global;
  if (!g) return "";
  if (g.early || g.tokens === undefined)
    return `<div class="world"><span class="world-title px">Worldwide</span><span class="world-sub">You're one of the first ${int(g.total)} people to share. Rankings open once more join.</span></div>`;
  const ranks = best(g);
  if (ranks.length) {
    const chips = ranks.map(p => `<span class="chip"><b class="px">${percentile(p)}</b> ${METRICS[p.metric][0]}
      · #${int(p.position)} worldwide${p.local && g.country ? ` · #${int(p.local)} in ${esc(countryName(g.country))}` : ""}</span>`);
    return `<div class="world"><span class="world-title px">Worldwide</span><span class="world-sub">${int(g.total)} participants</span>
      <div class="chips">${chips.join("")}</div>
      ${g.personality ? `<p>${rarity(g)} of participants share this AI personality · ${esc(s.archetype.title)}</p>` : ""}
      <details><summary>Share a ranking card</summary>
        <canvas id="rank-card" width="1200" height="630" aria-label="Preview your ranking card"></canvas>
        <select id="rank-select" aria-label="Rank to share">${ranks.map(r => `<option>${METRICS[r.metric][0]}</option>`).join("")}</select>
        <button id="rank-save">Save PNG</button> <button id="rank-share">Share PNG</button>
      </details></div>`;
  }
  const items = ([
    ["tokens", g.tokens],
    ["API value", g.cost],
    ["prompts", g.prompts],
    ["active days", g.activeDays],
    ["streak", g.streak],
    ["lines", g.lines],
  ] as [string, number | undefined][]).filter((x): x is [string, number] => typeof x[1] === "number");
  const place = g.country ? countryName(g.country) : "";
  const local = place && typeof g.countryTokens === "number" ? `<span class="chip"><b class="px">${topPct(g.countryTokens)}</b> tokens in ${esc(place)}</span>` : "";
  return `<div class="world"><span class="world-title px">Worldwide</span><span class="world-sub">vs ${int(g.total)} people who shared${place && typeof g.countryTokens === "number" ? ` · ${int(g.countryTotal || 0)} in ${esc(place)}` : ""}</span><div class="chips">${local}${items
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `<span class="chip"><b class="px">${topPct(n)}</b> ${k}</span>`)
    .join("")}</div></div>`;
}

function heatSVG(s: Stats, ramp: readonly string[]) {
  const { cells, monthCols } = buildHeatmap(s);
  const cell = 11, gap = 2, step = cell + gap;
  const rects = cells.map((c) => {
    const tip = c.day ? `${shortDate(c.date)} · ${int(c.day.prompts)} prompts · ${compact(c.day.tokens)} tokens` : `${shortDate(c.date)} · no activity`;
    return `<rect x="${c.col * step}" y="${c.row * step + 16}" width="${cell}" height="${cell}" fill="${ramp[c.level]}" data-tip="${esc(tip)}"/>`;
  });
  const months = MONTHS.map((m, i) => `<text x="${monthCols[i] * step}" y="10" fill="#5c5c5c" font-size="10">${m}</text>`);
  // width and height in the markup give the box its aspect ratio before any CSS applies
  return `<svg class="heat" viewBox="0 0 ${54 * step} ${7 * step + 16}" width="${54 * step}" height="${7 * step + 16}" role="img" aria-label="Daily activity in ${s.year}">${months.join("")}${rects.join("")}</svg>`;
}

function barsSVG(values: number[], peak: number, accent: string, tip: (i: number, v: number) => string) {
  const max = Math.max(...values, 1);
  const bw = 10, gap = 2, h = 120;
  return `<svg class="bars" viewBox="0 0 ${values.length * (bw + gap)} ${h}" preserveAspectRatio="none" role="img" aria-label="Prompts by hour">${values
    .map((v, i) => {
      const bh = Math.max(2, (v / max) * (h - 4));
      return `<rect x="${i * (bw + gap)}" y="${h - bh}" width="${bw}" height="${bh}" fill="${i === peak ? accent : "#3d3d3d"}" data-tip="${esc(tip(i, v))}"/>`;
    })
    .join("")}</svg>`;
}
