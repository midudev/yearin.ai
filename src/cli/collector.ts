import { homedir } from "node:os";
import { basename } from "node:path";
import { costOf } from "./prices.ts";

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  reasoning: number;
}

export interface AgentData {
  prompts: number;
  messages: number;
  toolCalls: number;
  usage: Usage;
  cost: number;
  first: number;
  last: number;
}
export interface ModelData {
  usage: Usage;
  cost: number;
  messages: number;
  first: number;
  last: number;
  agent: string;
}
export interface DayData {
  prompts: number;
  messages: number;
  tokens: number;
  cost: number;
}
export interface SessionData {
  agent: string;
  start: number;
  end: number;
  active: number;
  prompts: number;
  tokens: number;
  project: string;
}
export interface ProjectData {
  prompts: number;
  tokens: number;
  messages: number;
  last: number;
  agents: Record<string, number>;
}

export const WORDS = ["please", "thanks", "sorry", "swears", "absolutelyRight", "interrupts", "fix", "continue", "ultrathink", "why"] as const;
export type WordKey = (typeof WORDS)[number];

export interface Data {
  agents: Record<string, AgentData>;
  models: Record<string, ModelData>;
  days: Record<string, DayData>;
  hours: number[];
  weekdays: number[];
  sessions: Record<string, SessionData>;
  projects: Record<string, ProjectData>;
  tools: Record<string, number>;
  commands: Record<string, number>;
  languages: Record<string, number>;
  slash: Record<string, number>;
  shortPrompts: Record<string, number>;
  matches: { polite: number; rage: number; sorry: number };
  words: Record<WordKey, number>;
  lines: { added: number; removed: number };
  prompts: { count: number; words: number; longest: number };
  notes: string[];
}

export const emptyUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 });
export const totalTokens = (u: Usage) => u.input + u.output + u.cacheRead + u.cacheWrite;
const dict = <T,>(): Record<string, T> => Object.create(null);
const UNSAFE_KEY = new Set(["__proto__", "constructor", "prototype"]);
const safeKey = (k: string) => !!k && !UNSAFE_KEY.has(k);
const inc = (m: Record<string, number>, k: string, n = 1) => {
  if (safeKey(k)) m[k] = (m[k] || 0) + n;
};

export function emptyData(): Data {
  return {
    agents: dict(),
    models: dict(),
    days: dict(),
    hours: Array(24).fill(0),
    weekdays: Array(7).fill(0),
    sessions: dict(),
    projects: dict(),
    tools: dict(),
    commands: dict(),
    languages: dict(),
    slash: dict(),
    shortPrompts: dict(),
    matches: { polite: 0, rage: 0, sorry: 0 },
    words: Object.fromEntries(WORDS.map((w) => [w, 0])) as Record<WordKey, number>,
    lines: { added: 0, removed: 0 },
    prompts: { count: 0, words: 0, longest: 0 },
    notes: [],
  };
}

const pad = (n: number) => (n < 10 ? "0" + n : "" + n);
let dayStart = 0;
let dayEnd = 0;
let dayCached = "";
export function dayKey(ts: number) {
  if (ts >= dayStart && ts < dayEnd) return dayCached;
  const d = new Date(ts);
  const y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
  dayStart = new Date(y, m, day).getTime();
  dayEnd = new Date(y, m, day + 1).getTime();
  dayCached = `${y}-${pad(m + 1)}-${pad(day)}`;
  return dayCached;
}

/** Multilingual word detectors for prompts (what people type to their agents). */
const RX: Partial<Record<WordKey, RegExp>> = {
  please: /\b(please|pls|plz|por favor|porfa|porfis|s'il (?:te|vous) pla[iî]t|bitte|per favore|prego|proszę|alsjeblieft|lütfen)\b/gi,
  thanks: /\b(thanks|thank you|thx|tysm|ty|gracias|merci|danke|grazie|obrigad[oa]|valeu|dzięki|bedankt|teşekkür(?:ler)?)\b|ありがとう|谢谢|감사합니다/gi,
  sorry: /\b(sorry|perd[oó]n|perdona|lo siento|disculpa|pardon|désolée?|entschuldigung|scusa|desculpa)\b/gi,
  swears:
    /\b(fuck\w*|shit\w*|damn\w*|wtf|crap|bullshit|ffs|joder|jodid[oa]s?|mierda|coño|hostias?|puta\w*|cojones|carajo|pendej[oa]s?|ching\w+|verga|cabr[oó]n\w*|gilipollas|me cago|porra|caralho|merda|putain|merde|scheiße|scheisse|verdammt|cazzo|kurwa)\b/gi,
  fix: /\b(fix|fixea|arregla\w*|corrige|corregir|repara|soluciona|debug|corrigé|répare|behebe)\b/gi,
  continue: /^\s*(continue|go on|keep going|go ahead|proceed|carry on|sigue|continúa|continua|dale|adelante|vamos|vale|ok|yes|sí|si|y|weiter|vas-y|avanti)\s*[.!]*\s*$/i,
  ultrathink: /\bultrathink\b/gi,
  why: /\b(why|por qu[eé]|pourquoi|warum|perché|porque)\b/gi,
};
const COUNT_WORDS = ["please", "thanks", "sorry", "swears", "fix", "ultrathink", "why"] as const;
const ABSOLUTELY = /you['’]re (?:absolutely|totally|completely) right|you are (?:absolutely|totally|completely) right|tienes (?:toda la )?raz[oó]n|tienes absolutamente raz[oó]n|vous avez (?:tout à fait |entièrement )?raison|du hast (?:völlig |absolut )?recht|hai (?:assolutamente )?ragione|você tem (?:toda a )?razão/gi;

const count = (rx: RegExp, s: string) => {
  rx.lastIndex = 0;
  let n = 0;
  while (rx.exec(s)) n++;
  return n;
};

// the home folder, normalized once per value: read on every call, like fsutil's home(), never frozen at import
let homeRaw = "";
let homeNorm = "";
export function projectKey(cwd: string | undefined | null) {
  if (!cwd) return "";
  const h = process.env.YEARIN_AI_HOME || homedir();
  if (h !== homeRaw) {
    homeRaw = h;
    homeNorm = h.replace(/\\/g, "/");
  }
  let p = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  if (homeNorm && p.startsWith(homeNorm)) p = "~" + p.slice(homeNorm.length);
  return p;
}
export const projectName = (key: string) => basename(key) || key;

/** Canonical tool families so stats read the same across agents. */
const META_TOOLS = /^(report_intent|rename_session|think|wait|sleep|request_user_input\w*|ask_user\w*|askuserquestion|exitplanmode|enterplanmode|attempt_completion|toolsearch|tool_search|search_tool_functions|write_stdin|yield)$/;
const toolFamilyCache = new Map<string, string>();
export function toolFamily(raw: string): string {
  const hit = toolFamilyCache.get(raw);
  if (hit !== undefined) return hit;
  const n = raw.toLowerCase();
  let fam: string;
  if (META_TOOLS.test(n)) fam = "";
  else if (n.startsWith("mcp__") || n.startsWith("mcp_") || n.includes("mcp")) fam = "MCP";
  else if (/^(bash|shell|exec|exec_command|local_shell|run_terminal_cmd|run_shell_command|terminal|command|powershell|run_command|execute_command|bashoutput|killshell)/.test(n)) fam = "Shell";
  else if (/(multiedit|^edit|str_replace|apply_patch|replace|patch|edit_file|search_replace|applydiff|apply_diff)/.test(n)) fam = "Edit";
  else if (/^(write|create|write_file|create_file|writefile|notebookedit|write_to_file)/.test(n)) fam = "Write";
  else if (/^(read|view|read_file|cat|open|readfile|read_many_files|notebookread|list_files|ls|list_directory|list|readdir)/.test(n)) fam = "Read";
  else if (/(grep|glob|search|find|codebase_search|file_search|ripgrep|rg)/.test(n) && !/web/.test(n)) fam = "Search";
  else if (/(web|fetch|browse|url|http)/.test(n)) fam = "Web";
  else if (/^(task|agent|spawn|subagent|dispatch_agent|delegate|new_task)/.test(n)) fam = "Subagents";
  else if (/(todo|plan|update_plan)/.test(n)) fam = "Plan";
  else if (/(skill)/.test(n)) fam = "Skills";
  else fam = raw.length > 24 ? raw.slice(0, 24) : raw;
  if (toolFamilyCache.size < 512) toolFamilyCache.set(raw, fam);
  return fam;
}

const EXT_LANG: Record<string, string> = {
  ts: "TypeScript", tsx: "TypeScript", mts: "TypeScript", cts: "TypeScript", js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", ipynb: "Python", rs: "Rust", go: "Go", java: "Java", kt: "Kotlin", kts: "Kotlin", swift: "Swift", m: "Objective-C",
  c: "C", h: "C", cc: "C++", cpp: "C++", cxx: "C++", hpp: "C++", cs: "C#", fs: "F#", rb: "Ruby", php: "PHP", lua: "Lua", dart: "Dart",
  scala: "Scala", ex: "Elixir", exs: "Elixir", erl: "Erlang", hs: "Haskell", clj: "Clojure", zig: "Zig", nim: "Nim", jl: "Julia", r: "R",
  sql: "SQL", sh: "Shell", bash: "Shell", zsh: "Shell", fish: "Shell", ps1: "PowerShell", html: "HTML", htm: "HTML", css: "CSS", scss: "CSS",
  sass: "CSS", less: "CSS", vue: "Vue", svelte: "Svelte", astro: "Astro", md: "Markdown", mdx: "Markdown", json: "JSON", jsonc: "JSON",
  yaml: "YAML", yml: "YAML", toml: "TOML", xml: "XML", graphql: "GraphQL", gql: "GraphQL", proto: "Protobuf", sol: "Solidity", tf: "Terraform",
  glsl: "GLSL", wgsl: "WGSL", metal: "Metal", prisma: "Prisma", gd: "GDScript", tex: "LaTeX", ml: "OCaml", elm: "Elm", gleam: "Gleam", v: "V",
};
export function languageOf(path: string): string | undefined {
  const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  const base = slash >= 0 ? path.slice(slash + 1) : path;
  if (!base) return undefined;
  const dot = base.lastIndexOf(".");
  if (dot >= 0) {
    const lang = EXT_LANG[base.slice(dot + 1).toLowerCase()];
    if (lang) return lang;
  }
  const low = base.toLowerCase();
  if (low.startsWith("dockerfile")) return "Docker";
  if (low === "makefile") return "Make";
  return undefined;
}

const SKIP_CMDS = new Set(["cd", "echo", "true", "false", "set", "export", "then", "fi", "do", "done", "else", "if", "for", "while", "sleep", "exit", "local", "[", "test", "pwd", "source", "."]);
export function commandsOf(cmd: string): string[] {
  const out: string[] = [];
  // heredoc bodies and quoted strings are data, not commands
  const clean = cmd
    .replace(/<<-?\s*['"]?(\w+)['"]?[^\n]*\n[\s\S]*?(\n\s*\1\b|$)/g, "")
    .replace(/'[^']*'|"(?:[^"\\]|\\.)*"|`[^`]*`|\$\([^)]*\)/g, "''");
  for (const seg of clean.split(/&&|\|\||[;\n]/)) {
    const words = seg.trim().split(/\s+/);
    let i = 0;
    while (i < words.length && (/^[A-Z_][A-Z0-9_]*=/.test(words[i]) || words[i] === "sudo" || words[i] === "time" || words[i] === "env" || words[i] === "(" || words[i] === "{")) i++;
    let w = words[i];
    if (!w) continue;
    w = w.replace(/^[("'`]+|[)"'`]+$/g, "").split("/").pop()!;
    if (!w || SKIP_CMDS.has(w) || w.length > 20 || !/^[\w.+-]+$/.test(w)) continue;
    if (/^(npx|bunx|pnpx|uvx)$/.test(w) && words[i + 1]) w = `${w} ${words[i + 1].split("@")[0]}`.slice(0, 24);
    out.push(w);
  }
  return out;
}

const countLines = (s: string) => {
  let n = 1;
  for (let i = s.indexOf("\n"); i >= 0; i = s.indexOf("\n", i + 1)) n++;
  return n;
};
const countWords = (s: string) => {
  let n = 0;
  let inWord = false;
  for (let i = 0, len = s.length; i < len; i++) {
    const c = s.charCodeAt(i);
    const ws = c <= 32 || c === 160;
    if (!ws && !inWord) {
      n++;
      inWord = true;
    } else if (ws) inWord = false;
  }
  return n;
};

/** Line diff by multiset: lines present only in `after` are added, only in `before` removed. */
export function diffLines(before: string, after: string): [number, number] {
  if (before === after) return [0, 0];
  if (!before) return [countLines(after), 0];
  if (!after) return [0, countLines(before)];
  const a = before.split("\n");
  const b = after.split("\n");
  if (a.length + b.length > 20000) return [b.length, a.length];
  const m = new Map<string, number>();
  for (const l of a) m.set(l, (m.get(l) || 0) + 1);
  let added = 0;
  for (const l of b) {
    const c = m.get(l);
    if (c) m.set(l, c - 1);
    else added++;
  }
  let removed = 0;
  for (const c of m.values()) removed += c;
  return [added, removed];
}

/** Counts +/- lines of an apply_patch / unified diff payload. */
export function patchLines(patch: string): [number, number, string[]] {
  let added = 0, removed = 0;
  const files: string[] = [];
  for (const l of patch.split("\n")) {
    if (l.startsWith("*** Update File: ") || l.startsWith("*** Add File: ")) files.push(l.slice(l.indexOf(":") + 2).trim());
    else if (l.startsWith("+++ ")) {
      const f = l.slice(4).replace(/^b\//, "").trim();
      if (f !== "/dev/null") files.push(f);
    } else if (l.startsWith("+") && !l.startsWith("+++")) added++;
    else if (l.startsWith("-") && !l.startsWith("---")) removed++;
  }
  return [added, removed, files];
}

const IDLE = 30 * 60 * 1000;

export class Collector {
  d: Data = emptyData();
  private times = new Map<string, number[]>();
  constructor(public from: number, public to: number) {}

  in(ts: number) {
    return ts >= this.from && ts < this.to;
  }
  private agent(id: string): AgentData {
    return (this.d.agents[id] ??= { prompts: 0, messages: 0, toolCalls: 0, usage: emptyUsage(), cost: 0, first: Infinity, last: 0 });
  }
  private day(ts: number): DayData {
    return (this.d.days[dayKey(ts)] ??= { prompts: 0, messages: 0, tokens: 0, cost: 0 });
  }
  private project(key: string, agent: string, ts: number): ProjectData | undefined {
    if (!safeKey(key)) return;
    const p = (this.d.projects[key] ??= { prompts: 0, tokens: 0, messages: 0, last: 0, agents: dict() });
    inc(p.agents, agent);
    if (ts > p.last) p.last = ts;
    return p;
  }
  session(agent: string, id: string | undefined, ts: number, project?: string, track = true): SessionData | undefined {
    if (!id || !this.in(ts)) return;
    const key = agent + ":" + id;
    if (!safeKey(key)) return;
    const s = (this.d.sessions[key] ??= { agent, start: ts, end: ts, active: 0, prompts: 0, tokens: 0, project: project || "" });
    if (ts < s.start) s.start = ts;
    if (ts > s.end) s.end = ts;
    if (project && !s.project) s.project = project;
    if (track) {
      let t = this.times.get(key);
      if (!t) this.times.set(key, (t = []));
      t.push(ts);
    }
    return s;
  }
  private touch(a: AgentData, ts: number) {
    if (ts < a.first) a.first = ts;
    if (ts > a.last) a.last = ts;
  }

  usage(agent: string, model: string, ts: number, u: Usage, o: { cost?: number; session?: string; project?: string; sidechain?: boolean; countMessage?: boolean } = {}) {
    if (!this.in(ts) || !safeKey(agent)) return;
    const tokens = totalTokens(u);
    const cost = typeof o.cost === "number" && Number.isFinite(o.cost) && o.cost > 0 ? o.cost : costOf(model, u);
    const incMsg = o.countMessage !== false ? 1 : 0;
    const a = this.agent(agent);
    a.messages += incMsg;
    addUsage(a.usage, u);
    a.cost += cost;
    this.touch(a, ts);
    if (model && safeKey(model)) {
      const m = (this.d.models[model] ??= { usage: emptyUsage(), cost: 0, messages: 0, first: Infinity, last: 0, agent });
      m.messages += incMsg;
      addUsage(m.usage, u);
      m.cost += cost;
      if (ts < m.first) m.first = ts;
      if (ts > m.last) m.last = ts;
    }
    const d = this.day(ts);
    d.messages += incMsg;
    d.tokens += tokens;
    d.cost += cost;
    const s = this.session(agent, o.session, ts, o.project, !o.sidechain);
    if (s) s.tokens += tokens;
    const p = this.project(o.project || s?.project || "", agent, ts);
    if (p) {
      p.tokens += tokens;
      p.messages += incMsg;
    }
  }

  /** Usage known only per day (aggregated caches): no session, no hour. */
  dailyUsage(agent: string, model: string, day: string | null, ts: number, u: Usage) {
    if (!this.in(ts) || !safeKey(agent)) return;
    const tokens = totalTokens(u);
    const cost = costOf(model, u);
    const a = this.agent(agent);
    addUsage(a.usage, u);
    a.cost += cost;
    this.touch(a, ts);
    if (model && safeKey(model)) {
      const m = (this.d.models[model] ??= { usage: emptyUsage(), cost: 0, messages: 0, first: Infinity, last: 0, agent });
      addUsage(m.usage, u);
      m.cost += cost;
      if (ts < m.first) m.first = ts;
      if (ts > m.last) m.last = ts;
    }
    if (!day || !safeKey(day)) return;
    const d = (this.d.days[day] ??= { prompts: 0, messages: 0, tokens: 0, cost: 0 });
    d.tokens += tokens;
    d.cost += cost;
  }

  prompt(agent: string, ts: number, text: string, o: { session?: string; project?: string } = {}) {
    if (!this.in(ts)) return;
    text = text.trim();
    if (!text) return;
    const a = this.agent(agent);
    a.prompts++;
    this.touch(a, ts);
    const date = new Date(ts);
    this.d.hours[date.getHours()]++;
    this.d.weekdays[date.getDay()]++;
    this.day(ts).prompts++;
    const s = this.session(agent, o.session, ts, o.project);
    if (s) s.prompts++;
    const p = this.project(o.project || s?.project || "", agent, ts);
    if (p) p.prompts++;
    const pr = this.d.prompts;
    pr.count++;
    const sample = text.length > 4000 ? text.slice(0, 4000) : text;
    const words = text.length > 200000 ? Math.round(text.length / 6) : countWords(text);
    pr.words += words;
    if (words > pr.longest) pr.longest = words;
    let polite = false;
    for (const k of COUNT_WORDS) {
      const n = count(RX[k]!, sample);
      if (!n) continue;
      this.d.words[k] += n;
      if (k === "thanks" || k === "please") polite = true;
      if (k === "swears") this.d.matches.rage++;
      if (k === "sorry") this.d.matches.sorry++;
    }
    if (polite) this.d.matches.polite++;
    if (RX.continue!.test(sample)) this.d.words.continue++;
    if (text.length <= 24 && !text.includes("\n")) {
      const k = text.toLowerCase().replace(/[.!¡¿?\s]+$/g, "");
      if (k) inc(this.d.shortPrompts, k);
    }
  }

  slash(cmd: string, ts: number) {
    if (!this.in(ts)) return;
    const name = cmd.trim().split(/\s/)[0];
    if (/^\/[\w:-]{1,32}$/.test(name)) inc(this.d.slash, name);
  }

  assistantText(text: string, ts: number) {
    if (!this.in(ts) || text.length < 12) return;
    const n = count(ABSOLUTELY, text.length > 2000 ? text.slice(0, 2000) : text);
    if (n) this.d.words.absolutelyRight += n;
  }

  interrupt(ts: number) {
    if (this.in(ts)) this.d.words.interrupts++;
  }

  tool(agent: string, name: string, ts: number, input?: any) {
    if (!this.in(ts) || !name) return;
    const fam = toolFamily(name);
    if (!fam) return;
    inc(this.d.tools, fam);
    this.agent(agent).toolCalls++;
    if (!input || typeof input !== "object") return;
    const cmd = input.command ?? input.cmd ?? input.commandLine ?? input.CommandLine;
    if (fam === "Shell" && cmd) {
      const str = Array.isArray(cmd) ? (cmd[0] === "bash" || cmd[0] === "zsh" || cmd[0] === "sh" ? cmd.slice(2).join(" ") : cmd.join(" ")) : String(cmd);
      if (str.includes("*** Begin Patch")) {
        const [a, r, files] = patchLines(str);
        this.lines(a, r, ts);
        for (const f of files) this.lang(f);
      } else for (const c of commandsOf(str)) inc(this.d.commands, c);
      return;
    }
    const file = input.file_path ?? input.filePath ?? input.path ?? input.Path ?? input.target_file ?? input.file ?? input.notebook_path;
    if (fam === "Edit" || fam === "Write") {
      if (typeof file === "string") this.lang(file);
      const patch = [input.patch, input.patchText, input.input, input.diff].find((p) => typeof p === "string");
      if (patch !== undefined) {
        const [a, r, files] = patchLines(patch);
        this.lines(a, r, ts);
        if (typeof file !== "string") for (const f of files) this.lang(f);
      } else if (Array.isArray(input.edits)) {
        for (const e of input.edits) {
          const [a, r] = diffLines(String(e.old_string ?? e.oldText ?? e.old_str ?? ""), String(e.new_string ?? e.newText ?? e.new_str ?? ""));
          this.lines(a, r, ts);
        }
      } else {
        const before = input.old_string ?? input.oldString ?? input.old_str ?? input.oldText ?? input.search ?? input.Target ?? "";
        const after = input.new_string ?? input.newString ?? input.new_str ?? input.newText ?? input.replace ?? input.Replacement ?? input.content ?? input.Content ?? input.file_text ?? input.text ?? input.contents ?? "";
        if (typeof before === "string" && typeof after === "string" && (before || after)) {
          const [a, r] = diffLines(before, after);
          this.lines(a, r, ts);
        }
      }
    }
  }

  lang(file: string, n = 1) {
    const l = languageOf(file);
    if (l) this.d.languages[l] = (this.d.languages[l] || 0) + n;
  }

  lines(added: number, removed: number, ts?: number) {
    if (ts !== undefined && !this.in(ts)) return;
    if (Number.isFinite(added) && added > 0) this.d.lines.added += added;
    if (Number.isFinite(removed) && removed > 0) this.d.lines.removed += removed;
  }

  /** Turns per-session timestamps into active time (gaps over 30 min are breaks). */
  finish(): Data {
    for (const [key, t] of this.times) {
      let sorted = true;
      for (let i = 1; i < t.length; i++) {
        if (t[i] < t[i - 1]) {
          sorted = false;
          break;
        }
      }
      if (!sorted) t.sort((a, b) => a - b);
      let active = 0;
      for (let i = 1; i < t.length; i++) {
        const gap = t[i] - t[i - 1];
        if (gap < IDLE) active += gap;
      }
      this.d.sessions[key].active += active;
    }
    this.times.clear();
    return this.d;
  }
}

export function addUsage(a: Usage, b: Usage) {
  a.input += b.input;
  a.output += b.output;
  a.cacheRead += b.cacheRead;
  a.cacheWrite += b.cacheWrite;
  a.reasoning += b.reasoning;
}

/** Deep-merges collector outputs coming from worker threads. */
export function merge(into: Data, from: Data): Data {
  const sumObj = (a: any, b: any) => {
    for (const k of Object.keys(b)) {
      if (UNSAFE_KEY.has(k)) continue;
      const v = b[k];
      if (v === null || v === undefined) continue; // Infinity round-trips through JSON as null
      if (typeof v === "number") {
        if (k === "first") a[k] = Math.min(a[k] ?? Infinity, v);
        else if (k === "last" || k === "end") a[k] = Math.max(a[k] ?? 0, v);
        else if (k === "start") a[k] = Math.min(a[k] ?? Infinity, v);
        else a[k] = (a[k] || 0) + v;
      } else if (typeof v === "string") {
        if (!a[k]) a[k] = v;
      } else if (Array.isArray(v)) {
        if (typeof v[0] === "number" || v.length === 0) {
          a[k] ??= Array(v.length).fill(0);
          for (let i = 0; i < v.length; i++) a[k][i] = (a[k][i] || 0) + v[i];
        } else {
          if (!a[k]) a[k] = [...v];
          else a[k].push(...v);
        }
      } else if (v && typeof v === "object") sumObj((a[k] ??= dict()), v);
    }
  };
  sumObj(into, from);
  return into;
}
