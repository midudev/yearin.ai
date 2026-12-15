// Mistral Vibe session folders, as its unified session store leaves them, run through the real reader.
import { test, expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { vibe } from "../src/cli/providers/vibe.ts";
import { Collector } from "../src/cli/collector.ts";

const from = new Date(2026, 0, 1).getTime();
const to = new Date(2027, 0, 1).getTime();
const at = new Date(2026, 5, 1, 12).getTime();

interface Session {
  id: string;
  start?: number;
  parent?: string;
  model?: string;
  /** entries in the checkpoint */
  chunk: any[];
  /** journal records written after the checkpoint */
  journal?: any[];
  tokens?: { inputTokens: number; outputTokens: number; cachedInputTokens: number };
}

const user = (id: string, t: number, text: string) => ({ id, type: "message", role: "user", source: "turn_start", createdAt: t, content: [{ type: "text", text }] });
const answer = (id: string, t: number, text: string) => ({ id, type: "message", role: "assistant", source: "harness", createdAt: t, content: [{ type: "text", text }] });
const tool = (id: string, t: number, toolName: string, input: object) => ({ id, type: "effect", createdAt: t, detail: { kind: "tool", toolName, input }, state: { status: "completed" } });

function write(root: string, s: Session) {
  const dir = join(root, ".vibe", "logs", "session", "unified", s.id);
  const start = s.start ?? at;
  for (const d of ["chunks", "journal", "generations/0000000000000004"]) mkdirSync(join(dir, d), { recursive: true });
  const json = (p: string, v: unknown) => writeFileSync(join(dir, p), JSON.stringify(v));
  json("meta.json", {
    session_id: s.id, parent_session_id: s.parent ?? null, start_time: new Date(start).toISOString(), end_time: new Date(start + 600_000).toISOString(),
    environment: { working_directory: "/code/app" }, config: { model_name: s.model ?? "mistral-large-4" },
  });
  json("listing-summary.json", { entry: { session: { id: s.id, createdAt: start, updatedAt: start + 600_000, tokenUsage: s.tokens ?? { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 } } } });
  json("CURRENT", { generation: "0000000000000004", session_id: s.id });
  json("generations/0000000000000004/manifest.json", { projection_state: { chunks: ["abc123"] }, recovery_journal_segment: { first_sequence: 5, path: "journal/0000000000000005.jsonl" } });
  json("chunks/abc123.json", s.chunk);
  // the segment before the checkpoint repeats what it holds; the reader must not count it twice
  writeFileSync(join(dir, "journal", "0000000000000001.jsonl"), s.chunk.map((entry, i) => JSON.stringify({ sequence: i + 1, type: "projection_delta", payload: { delta: [{ op: "append_entry", entry }] } })).join("\n"));
  writeFileSync(join(dir, "journal", "0000000000000005.jsonl"), (s.journal ?? []).map((r, i) => JSON.stringify({ sequence: 5 + i, type: "projection_delta", payload: { delta: [r] } })).join("\n"));
}

async function read(sessions: Session[]) {
  const home = mkdtempSync(join(tmpdir(), "yearin.ai-vibe-"));
  const previous = { YEARIN_AI_HOME: process.env.YEARIN_AI_HOME, VIBE_HOME: process.env.VIBE_HOME };
  process.env.YEARIN_AI_HOME = home;
  delete process.env.VIBE_HOME;
  try {
    for (const s of sessions) write(home, s);
    expect(vibe.detect!()).toBe(true);
    const c = new Collector(from, to);
    await vibe.direct!(c);
    return c.finish();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(home, { recursive: true, force: true });
  }
}

test("reads prompts, answers and tools, and spreads the session's tokens over its answers", async () => {
  const d = await read([
    {
      id: "s1",
      chunk: [
        user("u1", at, "add dark mode"),
        tool("t1", at + 1000, "file_system.read_file", { path: "/code/app/src/app.ts" }),
        tool("t2", at + 2000, "file_system.bash", { command: "git status" }),
        answer("a1", at + 3000, "Done."),
      ],
      // written after the checkpoint: a second turn, and the newest token count
      journal: [
        { op: "append_entry", entry: user("u2", at + 60_000, "now the tests") },
        { op: "append_entry", entry: tool("t3", at + 61_000, "connector_web_search.web_search", { query: "bun test" }) },
        { op: "append_entry", entry: answer("a2", at + 62_000, "Added.") },
        { op: "set_envelope", state: { session: { tokenUsage: { inputTokens: 1001, outputTokens: 21, cachedInputTokens: 401 } } } },
      ],
      tokens: { inputTokens: 500, outputTokens: 10, cachedInputTokens: 200 },
    },
  ]);
  const a = d.agents.vibe;
  expect(a.prompts).toBe(2);
  expect(a.messages).toBe(2);
  expect(a.toolCalls).toBe(3);
  expect(a.usage).toEqual({ input: 600, output: 21, cacheRead: 401, cacheWrite: 0, reasoning: 0 });
  expect(d.tools).toMatchObject({ Read: 1, Shell: 1, Web: 1 });
  expect(Object.keys(d.sessions)).toEqual(["vibe:s1"]);
});

test("a subagent's tokens count, its prompts don't, and other years are skipped", async () => {
  const d = await read([
    { id: "child", parent: "root", chunk: [user("u1", at, "review the diff"), answer("a1", at + 1000, "LGTM")], tokens: { inputTokens: 100, outputTokens: 5, cachedInputTokens: 0 } },
    { id: "old", start: new Date(2025, 5, 1).getTime(), chunk: [user("u2", new Date(2025, 5, 1).getTime(), "hi")], tokens: { inputTokens: 999, outputTokens: 9, cachedInputTokens: 0 } },
  ]);
  const a = d.agents.vibe;
  expect(a.prompts).toBe(0);
  expect(a.messages).toBe(1);
  expect(a.usage.input).toBe(100);
});
