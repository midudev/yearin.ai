// Mistral Vibe: one folder per session under ~/.vibe/logs/session/unified (mistral.vibe.unified-session-store/v1).
// CURRENT names the newest generation, whose manifest lists the chunks of the transcript; the journal segments from
// its first_sequence on hold whatever was written after it. Vibe keeps token counts per session, not per message,
// so they are spread evenly across the session's answers.
import { readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { projectKey, type Collector, type Usage } from "../collector.ts";
import { eachJSONL, exists, home, isInjected, num, readJSON, textOf, ts } from "../fsutil.ts";
import type { Provider } from "./types.ts";

const roots = () => [...new Set([process.env.VIBE_HOME, home(".vibe")].filter(Boolean) as string[])].map((r) => join(r, "logs", "session", "unified"));

const list = (p: string) => {
  try {
    return readdirSync(p);
  } catch {
    return [];
  }
};

/** The session's entries by id, and its latest token count from the journal, if any. */
function read(dir: string): { entries: Map<string, any>; tokens: any } {
  const entries = new Map<string, any>();
  let tokens: any;
  const gen = readJSON(join(dir, "CURRENT"))?.generation;
  const manifest = typeof gen === "string" && /^\d+$/.test(gen) ? readJSON(join(dir, "generations", gen, "manifest.json")) : null;
  const chunks = manifest?.projection_state?.chunks;
  for (const sha of Array.isArray(chunks) ? chunks : []) {
    if (typeof sha !== "string" || !/^[0-9a-f]+$/.test(sha)) continue;
    const chunk = readJSON(join(dir, "chunks", sha + ".json"));
    if (Array.isArray(chunk)) for (const e of chunk) if (e?.id) entries.set(e.id, e);
  }
  // older segments are already in the checkpoint; without one, the journal is all there is
  const first = num(manifest?.recovery_journal_segment?.first_sequence);
  const segments = list(join(dir, "journal")).filter((f) => /^\d+\.jsonl$/.test(f) && Number(f.slice(0, -6)) >= first).sort();
  for (const f of segments)
    eachJSONL(join(dir, "journal", f), (r) => {
      if (r?.type !== "projection_delta" || num(r.sequence) < first) return;
      const delta = r.payload?.delta;
      for (const d of Array.isArray(delta) ? delta : []) {
        if ((d?.op === "append_entry" || d?.op === "replace_entry") && d.entry?.id) entries.set(d.entry.id, d.entry);
        else if (d?.op === "set_envelope" && d.state?.session?.tokenUsage) tokens = d.state.session.tokenUsage;
      }
    });
  return { entries, tokens };
}

/** Splits n into k whole parts that add up to n. */
const part = (n: number, i: number, k: number) => Math.floor((n * (i + 1)) / k) - Math.floor((n * i) / k);

function session(dir: string, c: Collector) {
  const meta = readJSON(join(dir, "meta.json")) || {};
  const listed = readJSON(join(dir, "listing-summary.json"))?.entry?.session || {};
  const end = ts(meta.end_time) || num(listed.updatedAt);
  const start = ts(meta.start_time) || num(listed.createdAt);
  if ((end && end < c.from) || start >= c.to) return;
  const id = String(meta.session_id || listed.id || basename(dir));
  const project = projectKey(meta.environment?.working_directory || meta.origin_directory || listed.metadata?.cwd);
  const model = String(meta.config?.model_name || meta.config?.active_model || "");
  // a subagent's prompts come from its parent agent, not from the person
  const sidechain = !!(meta.parent_session_id || listed.parentSessionId);
  const { entries, tokens } = read(dir);
  const answers: number[] = [];
  for (const e of [...entries.values()].sort((a, b) => num(a.createdAt) - num(b.createdAt))) {
    const t = num(e.createdAt);
    if (e.type === "message" && e.role === "user") {
      const text = textOf(e.content);
      if (text && !sidechain && !isInjected(text)) c.prompt("vibe", t, text, { session: id, project });
    } else if (e.type === "message" && e.role === "assistant") {
      answers.push(t);
      c.session("vibe", id, t, project);
      const text = textOf(e.content);
      if (text) c.assistantText(text, t);
    } else if (e.type === "effect" && e.detail?.kind === "tool" && typeof e.detail.toolName === "string") {
      // file_system.bash, connector_web_search.open_url: the part after the dot is the tool
      c.tool("vibe", e.detail.toolName.split(".").pop()!, t, e.detail.input);
    }
  }
  const u = tokens || listed.tokenUsage || {};
  const cached = num(u.cachedInputTokens);
  const input = Math.max(0, num(u.inputTokens) - cached);
  const output = num(u.outputTokens);
  if (input + output + cached === 0) return;
  const at = answers.length ? answers : [end || start];
  at.forEach((t, i) => {
    const tokens: Usage = { input: part(input, i, at.length), output: part(output, i, at.length), cacheRead: part(cached, i, at.length), cacheWrite: 0, reasoning: 0 };
    c.usage("vibe", model, t, tokens, { session: id, project, sidechain });
  });
}

export const vibe: Provider = {
  id: "vibe",
  name: "Mistral Vibe",
  detect: () => roots().some(exists),
  direct(c) {
    for (const root of roots()) for (const d of list(root)) session(join(root, d), c);
  },
};
