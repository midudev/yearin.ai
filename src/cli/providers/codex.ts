// OpenAI Codex CLI: $CODEX_HOME/sessions/YYYY/MM/DD/rollout-*.jsonl (Codex compresses older ones to .jsonl.zst)
// and history.jsonl.
import { join } from "node:path";
import { Collector, projectKey, type Usage } from "../collector.ts";
import { eachJSONL, exists, home, isInjected, NOTES, textOf, walk, type FileTask } from "../fsutil.ts";
import { canZstd, eachLine, eachZstdLine } from "../lines.ts";
import type { Provider } from "./types.ts";

const root = () => process.env.CODEX_HOME || home(".codex");

const UUID7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7/;

const usageOf = (u: any): Usage => {
  const cached = u.cached_input_tokens || 0;
  return {
    input: Math.max(0, (u.input_tokens || 0) - cached),
    output: u.output_tokens || 0,
    cacheRead: cached,
    cacheWrite: u.cache_write_input_tokens || 0,
    reasoning: u.reasoning_output_tokens || 0,
  };
};

const parseArgs = (a: unknown): any => {
  if (typeof a !== "string") return a;
  try {
    return JSON.parse(a);
  } catch {
    return { input: a };
  }
};

async function parseFile(file: string, c: Collector) {
  let session = /([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl(?:\.zst)?$/.exec(file)?.[1] || file;
  let project = "";
  let model = "";
  let prevTotal = -1;
  // newer Codex writes token_usage_record per response and user_message events; older ones only have
  // token_count totals and raw user messages. One file can hold both.
  let hasRecords = false;
  let hasUserEvents = false;
  // A forked thread's rollout opens with a copy of its parent's history, which the parent's file already counts.
  // Thread and turn ids are UUIDv7, so they sort by age: the fork's own turns start at the first one that sorts
  // after the thread itself (copied turns are older, or carry a placeholder "rollout-N" id). Holds the fork's id
  // while still reading the copy.
  let copying = "";
  const rawPrompts: [number, string][] = [];
  const read = file.endsWith(".zst") ? eachZstdLine : eachLine;
  await read(
    file,
    // tool outputs and reasoning blobs are most of the bytes and carry nothing we need
    (head) => !head.includes('"function_call_output"') && !head.includes('"custom_tool_call_output"') && !head.includes('"type":"reasoning"') && !head.includes('"type":"world_state"'),
    (line) => {
      let o: any;
      try {
        o = JSON.parse(line);
      } catch {
        return;
      }
      const p = o.payload || {};
      const t = Date.parse(o.timestamp);
      if (copying) {
        if (p.type === "task_started" && UUID7.test(p.turn_id) && p.turn_id > copying) copying = "";
        // the copy still tells us the model, and the running totals a fork may emit again
        else if (o.type !== "turn_context" && p.type !== "token_count") return;
      }
      switch (o.type) {
        case "session_meta":
          if (p.forked_from_id && UUID7.test(p.id)) copying = p.id;
          if (p.id) session = p.id;
          if (p.cwd) project = projectKey(p.cwd);
          if (p.model) model = p.model;
          break;
        case "turn_context":
          if (p.model) model = p.model;
          if (p.cwd && !project) project = projectKey(p.cwd);
          break;
        case "token_usage_record":
          hasRecords = true;
          if (p.usage) c.usage("codex", p.model || model, t, usageOf(p.usage), { session, project });
          break;
        case "event_msg":
          if (p.type === "token_count" && p.info) {
            const total = p.info.total_token_usage?.total_tokens;
            // the same totals get re-emitted; only count when they move
            if (typeof total === "number" && total === prevTotal) break;
            if (typeof total === "number") prevTotal = total;
            const last = p.info.last_token_usage;
            // Records arrive before the totals that repeat them, so totals seen before the first record are
            // requests from an older Codex that the file has no record for.
            if (last && !hasRecords && !copying) c.usage("codex", model, t, usageOf(last), { session, project });
          } else if (p.type === "user_message" && typeof p.message === "string") {
            hasUserEvents = true;
            if (!isInjected(p.message)) c.prompt("codex", t, p.message, { session, project });
          } else if (p.type === "turn_aborted") c.interrupt(t);
          break;
        case "response_item":
          if (p.type === "message") {
            const msg = textOf(p.content);
            if (p.role === "user" && msg && !isInjected(msg)) rawPrompts.push([t, msg]);
            else if (p.role === "assistant") c.assistantText(msg, t);
            else if (p.role === "developer" && msg.startsWith("<turn_aborted>")) c.interrupt(t);
          } else if (p.type === "function_call") {
            c.tool("codex", p.name, t, normalize(p.name, parseArgs(p.arguments)));
          } else if (p.type === "custom_tool_call") {
            c.tool("codex", p.name, t, normalize(p.name, { input: p.input }));
          } else if (p.type === "local_shell_call") {
            c.tool("codex", "shell", t, { command: p.action?.command });
          }
          c.session("codex", session, t, project);
          break;
      }
    },
  );
  if (!hasUserEvents) for (const [t, msg] of rawPrompts) c.prompt("codex", t, msg, { session, project });
}

/** Codex tools take JS or patches as a string; turn them into the shapes Collector.tool understands. */
function normalize(name: string, args: any) {
  if (!args || typeof args !== "object") return args;
  const input = typeof args.input === "string" ? args.input : undefined;
  if (input?.includes("*** Begin Patch")) return { patch: input };
  if (name === "exec" && input) {
    // exec runs JS like Promise.all([["label","git status && ls"], …]): pull the shell strings out
    const cmds: string[] = [];
    for (const m of input.matchAll(/\[\s*"[^"\n]{0,40}"\s*,\s*"((?:[^"\\]|\\.){1,400})"/g)) cmds.push(m[1].replace(/\\"/g, '"'));
    return { command: cmds.join("\n") || input.slice(0, 200) };
  }
  return args;
}

export const codex: Provider = {
  id: "codex",
  name: "Codex",
  discover(from) {
    const r = root();
    const tasks: FileTask[] = [];
    for (const dir of ["sessions", "archived_sessions"]) {
      // while Codex swaps a rollout between its two forms both can exist: read the plain one
      const isRollout = (n: string, path: string) => n.endsWith(".jsonl") || (n.endsWith(".jsonl.zst") && !exists(path.slice(0, -4)));
      for (const f of walk(join(r, dir), isRollout, from, 5)) {
        // noted here and not while parsing: workers can't report back to the main thread's notes
        if (!canZstd && f.path.endsWith(".zst")) NOTES.add(`Compressed Codex history was found but needs Node 22.15 or newer to read (you have ${process.version}).`);
        else tasks.push({ provider: "codex", path: f.path, size: f.size, mtime: f.mtime, group: "codex:" + f.path });
      }
    }
    return tasks;
  },
  parse: parseFile,
  post(c, merged) {
    const file = join(root(), "history.jsonl");
    if (!exists(file)) return;
    eachJSONL(file, (h) => {
      const t = typeof h.ts === "number" ? h.ts * 1000 : Date.parse(h.ts);
      if (!c.in(t) || typeof h.text !== "string") return;
      if (merged.sessions["codex:" + h.session_id]?.prompts > 0) return;
      c.prompt("codex", t, h.text, { session: h.session_id });
    });
  },
};
