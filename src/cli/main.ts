import { METRICS, best, percentile, rarity } from "../shared/rankings.ts";
import { isMainThread, parentPort, workerData } from "node:worker_threads";
import { parseArgs } from "node:util";
import { existsSync } from "node:fs";
import { release } from "node:os";
import { collect, discover, parseFiles, AGENT_NAMES } from "./collect.ts";
import { writeAtomicJSON } from "./fsutil.ts";
import { FileCache } from "./cache.ts";
import { publishRecap } from "./publish.ts";
import { buildStats } from "./stats.ts";
import { API, compare, forget, installId, rankingId, payload, prefs, savePrefs } from "./share.ts";
import { bold, checklist, confirm, cyan, dim, gray, interactive, lime, logo, pink, progress, stage } from "./ui.ts";
import { compact, countryName, money, int, hour12, duration, topPctNum as top } from "../shared/format.ts";
import type { Stats } from "../shared/types.ts";

declare const YEARIN_AI_VERSION: string, YEARIN_AI_BIN: boolean;
const VERSION = typeof YEARIN_AI_VERSION === "string" ? YEARIN_AI_VERSION : "dev";
/** a standalone executable (src/cli/bin.ts): the same binary is also the preview server */
const BIN = typeof YEARIN_AI_BIN === "boolean" && YEARIN_AI_BIN;

async function main() {
  const { values } = parseArgs({
    options: {
      year: { type: "string", short: "y" },
      port: { type: "string", short: "p" },
      "no-open": { type: "boolean" },
      "no-cache": { type: "boolean" },
      "link-ranking": { type: "boolean" },
      share: { type: "boolean" },
      "no-share": { type: "boolean" },
      publish: { type: "boolean" },
      "no-publish": { type: "boolean" },
      unpublish: { type: "boolean" },
      forget: { type: "boolean" },
      yes: { type: "boolean" },
      json: { type: "boolean" },
      out: { type: "string", short: "o" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
    allowPositionals: true,
  });
  if (values.version) return console.log(VERSION);
  if (values.help) {
    console.log(`
${logo()}

  ${bold(BIN ? "yearin.ai    " : "npx yearin.ai")}        Your year in AI.
  ${gray("--year, -y <yyyy>")}    another year (default: this one)
  ${gray("--yes")}                skip questions, use all agents and stay local unless opted in
  ${gray("--share / --no-share")} share anonymous scores and habits or keep them local
  ${gray("--link-ranking")}       list the recap on world boards with --share --publish
  ${gray("--publish")}            publish or update a public recap and get its URL
  ${gray("--no-publish")}         skip the public link question
  ${gray("--unpublish")}          remove the public recap for this year
  ${gray("--forget")}             delete your anonymous ranking for the year
  ${gray("--json")}               print the stats as JSON and exit
  ${gray("--out, -o <file>")}     save the stats JSON to a file
  ${gray("--no-open")}            don't open the browser
  ${gray("--no-cache")}           re-read every log (normally unchanged files are skipped)
  ${gray("--port, -p <n>")}       local port (default 2026)

  Public links include activity by day, hour and weekday, totals, title,
  agents, languages and tool categories. Prompts, code and paths stay local.
  --no-share keeps everything local. --yes alone also stays local.
`);
    return;
  }

  const now = new Date();
  // in January people want last year's recap
  const year = values.year ? Number(values.year) : now.getMonth() === 0 && now.getDate() < 20 ? now.getFullYear() - 1 : now.getFullYear();
  if (!Number.isInteger(year) || year < 2020 || year > 2100) {
    console.error(`yearin.ai: invalid --year "${values.year}"`);
    process.exit(1);
  }
  if (values["link-ranking"] && (!values.share || values["no-share"] || values.unpublish || values.forget))
    throw new Error("--link-ranking requires --share.");
  if (values["link-ranking"] && !values.publish) throw new Error("--link-ranking requires --publish.");
  if (values["no-share"] && (values.unpublish || values.forget)) {
    throw new Error("Run --forget or --unpublish separately from --no-share.");
  }
  if (values.publish && (values["no-share"] || values["no-publish"] || values.unpublish || values.forget)) {
    console.error("Choose --publish separately from --no-share, --no-publish, --unpublish or --forget.");
    process.exit(1);
  }
  if (values.unpublish) {
    try {
      await publishRecap(year);
      console.log(`  Removed your ${year} recap and its preview image.`);
    } catch (e) {
      console.error("  Could not unpublish.", e instanceof Error ? e.message : "");
      process.exitCode = 1;
    }
    return;
  }
  const port = values.port ? Number(values.port) : 2026;
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error(`yearin.ai: invalid --port "${values.port}"`);
    process.exit(1);
  }
  const from = new Date(year, 0, 1).getTime();
  const to = new Date(year + 1, 0, 1).getTime();
  const quiet = !!values.json;
  const ask = interactive && !quiet && !values.yes;

  if (values.forget) {
    if (!API) return console.log("  Rankings are disabled in this build.");
    const p = prefs();
    if (!p.id) return console.log("  Missing local ranking key. Restore prefs.json to remove an existing entry.");
    const removed = await forget(year, p.id);
    if (removed === null) throw new Error("Could not confirm removal. Try --forget again later.");
    savePrefs({ id: p.id });
    console.log(removed ? `  Removed your ${year} ranking.` : `  No ranking found for ${year}.`);
    return;
  }

  if (!quiet) {
    console.log(`\n${logo(0.7)}\n  ${dim("Your year in AI")}  ${lime(String(year))}`);
    stage(1, "Local agents");
  }
  const found = discover(from);
  if (!found.agents.length) {
    if (quiet) return console.log(JSON.stringify(null));
    console.log(`         No agent history found for ${year}.\n         ${gray(Object.values(AGENT_NAMES).join(", "))}\n`);
    return;
  }
  let only = new Set(found.agents.map((a) => a.id));
  if (ask && found.agents.length > 1) {
    const picked = await checklist(
      "Which agents should we include?",
      found.agents.map((a) => ({ label: a.name, hint: a.bytes ? `${a.files} files · ${size(a.bytes)}` : "database", checked: true })),
    );
    only = new Set(found.agents.filter((_, i) => picked[i]).map((a) => a.id));
  }
  if (!quiet) {
    console.log(`         ${gray([...only].map(id => AGENT_NAMES[id]).join(" · "))}`);
    stage(2, "Build your recap locally");
  }
  const selfURL = new URL(import.meta.url);
  const workerURL = selfURL.pathname.endsWith(".ts") && !("Bun" in globalThis) ? null : selfURL;
  const cache = values["no-cache"] || VERSION === "dev" ? null : new FileCache(VERSION, from, to);
  const build = async (update?: (detail: string, p: number) => void) => {
    const r = await collect(from, to, workerURL, cache, {
      tasks: found.tasks, only,
      onProgress: update && ((done, total) => {
        if (total > 0) update(`${size(done)} / ${size(total)}`, done / total);
      }),
    });
    return buildStats(r.data, year, AGENT_NAMES, r.info.ms);
  };
  const stats = quiet ? await build() : await progress("Reading history…", build);
  const partial = only.size < found.agents.length;
  if (!quiet) printSummary(stats);

  // Both choices are independent. Merely highlighting a choice never starts a request.
  const available = !!API && !!stats.agents.length && !values["no-share"];
  const host = API && new URL(API).host;
  const rank = available && year >= 2024 && year <= now.getUTCFullYear() + 1;
  const askRank = rank && ask && !values.share;
  if (!quiet) stage(3, askRank ? `Join the rankings on ${host}?` : "Rankings");
  let credential: string | undefined;
  const share = rank && (values.share || (askRank && await confirm(
    "Anonymous scores and habits · World + country · No prompt text.",
    "Yes, rank me", "No thanks", [
      "Rounded tokens, API value, prompts and lines. Days and streak.",
      "Agent tokens, output per prompt, title, year and ID hash.",
      "Top scores are public. Rejoining removes previous links.",
      "Habits include session length, nights, mornings, weekends,",
      "swearing, politeness, apologies, go-aheads and stops.",
      "Country comes from Cloudflare. No IP stored in D1.",
      `Remove with --forget -y ${year} using your local key.`,
    ],
  )));
  if (share) {
    const p = prefs();
    const id = installId(p);
    if (!p.id || p.origin !== API) savePrefs({ id });
    const send = () => compare(payload(stats, id));
    const g = quiet ? await send() : await progress("Comparing your totals…", send);
    if (g) { stats.global = g; credential = rankingId(id); }
  } else if (!quiet) console.log(gray(available && !rank ? "         Rankings unavailable for this year" : "         Ranking skipped"));

  const askPage = available && ask && !values.publish && !values["no-publish"];
  if (!quiet) stage(4, askPage ? `Publish your ${year} recap on ${host}?` : "Public recap");
  const publish = values.publish || (askPage && await confirm(
    credential
      ? "Your video and stats will be public and linked to world rankings."
      : "Anyone with the link can see your video and stats.",
    "Publish", "Skip", [
      "Totals, title, agents, tools, languages and link preview.",
      "Activity by date, hour and weekday may identify you.",
      "No prompt text, code, projects, cost or location.",
      ...(credential ? ["Country, cost and habit rankings never link to your recap."] : []),
      "Publish updates the same link. Skip leaves it unchanged.",
      `Remove with --unpublish -y ${year} using your edit key.`,
    ],
  ));
  if (publish) {
    try {
      // Existing scripts that bypass the Publish prompt keep their explicit linking choice.
      if (values["link-ranking"] && !credential) throw new Error("Ranking unavailable. Run again to link your recap.");
      const ranking = askPage || values["link-ranking"] ? credential : undefined;
      const send = () => publishRecap(year, stats, API, ranking);
      stats.publicUrl = quiet ? await send() : await progress("Publishing your recap…", send);
      if (!quiet) console.log(`         ${lime("✓")} ${gray("Published on " + host)}`);
    } catch (e) {
      console.error("         Could not confirm publication.", e instanceof Error ? e.message : "");
      process.exitCode = 1;
    }
  } else if (!quiet) console.log(gray("         Publication skipped"));
  // the full stats hold prompts and project paths: readable by this user only
  if (values.out && !writeAtomicJSON(values.out, stats, true)) throw new Error("Failed to save private stats to --out.");
  if (quiet) {
    if (cache) cache.save(partial);
    const result = stats.publicUrl ? { ...stats, unpublishCommand: unpublishCommand(year) } : stats;
    process.stdout.write(JSON.stringify(result, null, 2) + "\n");
    return;
  }
  if (cache) setImmediate(() => cache.save(partial));
  try {
    const url = await preview(stats, port);
    if (!values["no-open"]) await openBrowser(url);
    console.log(`\n  ${gray("Private preview · expires after 1 h idle")}\n  ${gray(url)}`);
  } catch {
    console.error("  Could not open the private preview.");
    process.exitCode = 1;
  }
  if (share) printRank(stats);
  if (stats.publicUrl) {
    console.log(`\n  ${lime("↗")} ${bold("Share your recap")}\n  ${bold(cyan(stats.publicUrl))}`);
    console.log(`  ${gray("Unpublish from this device")}  ${unpublishCommand(year)}`);
  } else if (!share && !publish) console.log(gray("  Nothing uploaded."));
  if (stats.global || stats.publicUrl) console.log(gray("  Your contribution is always shown without your name."));
  console.log(`\n  ${lime("♥")}  ${bold("Thanks for taking part!")}\n`);
}

function unpublishCommand(year: number) {
  return `${BIN ? "yearin.ai" : "npx yearin.ai"} --unpublish -y ${year}`;
}

// A short-lived loopback server keeps the private page available after exit.
// Only IPC carries the stats and URL, never command-line arguments or a file.
async function preview(stats: Stats, port: number): Promise<string> {
  const { fork, spawn } = await import("node:child_process");
  const stdio: ["ignore", "ignore", "ignore", "ipc"] = ["ignore", "ignore", "ignore", "ipc"];
  // A standalone executable relaunches itself (src/cli/bin.ts). Not fork(): in Bun it sets BUN_BE_BUN to load a
  // module with the bun CLI, which an --aot executable does not include.
  const child = BIN
    ? spawn(process.execPath, [], { detached: true, stdio, env: { ...process.env, YEARIN_AI_PREVIEW: "1" } })
    : fork(new URL(import.meta.url.endsWith(".ts") ? "./preview.ts" : "./preview.js", import.meta.url), [], { detached: true, stdio, execArgv: [] });
  try {
    return await new Promise<string>((resolve, reject) => {
      const fail = () => {
        clearTimeout(timeout);
        reject(new Error("Preview unavailable"));
      };
      const timeout = setTimeout(fail, 10000);
      child.once("error", fail);
      child.once("exit", fail);
      child.once("message", (url) => {
        if (typeof url !== "string" || !url.startsWith("http://localhost:")) return fail();
        clearTimeout(timeout);
        child.off("exit", fail);
        resolve(url);
      });
      child.send({ stats, port }, err => { if (err) fail(); });
    });
  } catch (error) {
    child.kill();
    throw error;
  } finally {
    if (child.connected) child.disconnect();
    child.unref();
  }
}

const size = (b: number) => (b >= 1e9 ? (b / 1e9).toFixed(1) + " GB" : b >= 1e6 ? Math.round(b / 1e6) + " MB" : Math.max(1, Math.round(b / 1e3)) + " KB");

function printSummary(s: Stats) {
  const t = s.totals;
  if (!s.agents.length) return console.log(gray("         No activity in the selected year."));
  const stat = (v: string, label: string) => bold(v) + " " + gray(v === "1" ? label.slice(0, -1) : label);
  console.log(`         ${stat(compact(t.tokens), "tokens")}   ${stat(int(t.prompts), "prompts")}   ${stat(String(t.activeDays), "days")}`);
  const details = [
    t.cost > 0 && money(t.cost) + " API value",
    s.streak.longest > 1 && s.streak.longest + "-day streak",
    s.peakHour >= 0 && hour12(s.peakHour) + " peak",
    s.longestSession && duration(s.longestSession.ms) + " longest run",
  ].filter(Boolean);
  if (details.length) console.log("         " + gray(details.join(" · ")));
  const model = s.models[0]?.name.replace(/[\x00-\x1f\x7f-\x9f]/g, "");
  console.log(`         ${pink(s.archetype.title)}${model ? gray("  ·  " + model) : ""}`);
  for (const n of s.notes) if (n.includes("needs Node")) console.log(gray(`         ! ${n}`));
}

function printRank(s: Stats) {
  const g = s.global;
  if (!g) return console.log(gray("         Could not confirm ranking."));
  if (g.early || g.tokens === undefined) return console.log(gray("         Joined · Rankings open at 30 participants"));
  if (g.ranks) {
    console.log(`\n  ${bold("Your best ranks")}  ${gray(int(g.total) + " participants")}`);
    for (const p of best(g)) {
      const local = p.local && g.country ? `  ·  #${int(p.local)} in ${countryName(g.country)}` : "";
      console.log(`  ${lime(percentile(p).padEnd(10))} ${METRICS[p.metric][0]} ${gray(`#${int(p.position)} worldwide${local}`)}`);
    }
    if (g.personality) console.log(gray(`  ${rarity(g)} share your title · ${s.archetype.title}`));
    console.log(`  ${cyan(API + "/rankings?year=" + s.year)}`);
    return;
  }
  const ranks = (["tokens", "prompts", "cost", "activeDays", "streak", "lines"] as const)
    .filter(k => g[k] !== undefined && (k !== "cost" || s.totals.cost > 0))
    .map(k => lime("Top " + top(g[k]!)) + gray(" " + (k === "activeDays" ? "days" : k)));
  for (let i = 0; i < ranks.length; i += 3) console.log("         " + ranks.slice(i, i + 3).join("   "));
  if (g.country && typeof g.countryTokens === "number") console.log(gray(`         ${countryName(g.country)} · top ${top(g.countryTokens)} in tokens`));
}

/** The default browser on macOS, Windows, WSL and Linux. Best effort: the URL is printed above, and a missing
 *  opener (no xdg-open on a server or WSL) must not take the CLI down, so failures fall through to the next one. */
async function openBrowser(url: string) {
  const { spawn } = await import("node:child_process");
  const wsl = process.platform === "linux" && (!!process.env.WSL_DISTRO_NAME || /microsoft/i.test(release()));
  const openers: [string, string[]][] =
    process.platform === "darwin"
      ? [["open", [url]]]
      : process.platform === "win32"
        ? [["cmd", ["/c", "start", "", url]]]
        : [...(wsl ? ([["wslview", [url]], ["cmd.exe", ["/c", "start", "", url]]] as [string, string[]][]) : []), ["xdg-open", [url]]];
  const tryNext = (i: number) => {
    if (i >= openers.length) return;
    const [cmd, args] = openers[i];
    try {
      const child = spawn(cmd, args, { stdio: "ignore", detached: true, windowsHide: true, ...(cmd === "cmd.exe" && existsSync("/mnt/c") ? { cwd: "/mnt/c" } : {}) });
      let failed = false; // 'exit' can follow 'error': move on once
      const fail = () => !failed && ((failed = true), tryNext(i + 1));
      child.on("error", fail);
      child.on("exit", (code) => code && fail());
      child.unref();
    } catch {
      tryNext(i + 1);
    }
  };
  tryNext(0);
}

// entry last: everything above is initialized before main() runs
if (!isMainThread && workerData?.yearin) {
  const results = await parseFiles(workerData.files, workerData.from, workerData.to, (n) => parentPort!.postMessage({ progress: n }));
  parentPort!.postMessage({ results });
} else {
  main().catch((e) => {
    console.error(e?.stack || e);
    process.exit(1);
  });
}
