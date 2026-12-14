// Codex rollouts as recent versions leave them on disk, run through the real collector.
import { test, expect } from "bun:test";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as zlib from "node:zlib";
import { codex } from "../src/cli/providers/codex.ts";
import { collect } from "../src/cli/collect.ts";
import { canZstd } from "../src/cli/lines.ts";

const from = new Date(2026, 0, 1).getTime();
const to = new Date(2027, 0, 1).getTime();

const at = "2026-04-10T10:00:00.000Z";
const meta = (payload: object) => ({ type: "session_meta", timestamp: at, payload });
const event = (payload: object) => ({ type: "event_msg", timestamp: at, payload });
const count = (total: number, input: number) =>
  event({ type: "token_count", info: { total_token_usage: { total_tokens: total }, last_token_usage: { input_tokens: input, output_tokens: 0 } } });
const record = (input: number) => ({ type: "token_usage_record", timestamp: at, payload: { usage: { input_tokens: input, output_tokens: 0 } } });

/** Collects a fresh CODEX_HOME holding these rollouts (names ending in .zst are compressed). */
async function read(files: Record<string, object[]>) {
  const home = mkdtempSync(join(tmpdir(), "yearin.ai-codex-"));
  const dir = join(home, "sessions", "2026", "04", "10");
  mkdirSync(dir, { recursive: true });
  for (const [name, rows] of Object.entries(files)) {
    const text = rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
    writeFileSync(join(dir, name), name.endsWith(".zst") ? zlib.zstdCompressSync(text) : text);
  }
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  try {
    const tasks = codex.discover!(from);
    return (await collect(from, to, null, null, { tasks, only: new Set(["codex"]) })).data;
  } finally {
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
  }
}

test.skipIf(!canZstd)("compressed rollouts are counted, once", async () => {
  const data = await read({
    "rollout-a.jsonl.zst": [meta({ id: "a" }), count(100, 100)],
    // the same thread in both forms, as while Codex is rewriting it
    "rollout-b.jsonl": [meta({ id: "b" }), count(20, 20)],
    "rollout-b.jsonl.zst": [meta({ id: "b" }), count(20, 20)],
  });
  expect(data.agents.codex.usage.input).toBe(120);
  expect(Object.keys(data.sessions).length).toBe(2);
});

test("totals from before the first usage record are kept, the ones repeating records are not", async () => {
  const data = await read({
    "rollout-a.jsonl": [meta({ id: "a" }), count(100, 100), record(30), count(130, 30), record(7), count(137, 7)],
  });
  expect(data.agents.codex.usage.input).toBe(137);
});

test("a forked thread does not count its parent's history again", async () => {
  const parent = "019a0000-0000-7000-8000-000000000001";
  const child = "019b0000-0000-7000-8000-000000000001";
  const turn = (id: string) => event({ type: "task_started", turn_id: id });
  const said = (message: string) => event({ type: "user_message", message });
  const history = [turn("019a0000-0000-7000-8000-000000000002"), said("from the parent"), count(100, 100)];
  const data = await read({
    "rollout-parent.jsonl": [meta({ id: parent }), ...history],
    "rollout-child.jsonl": [
      meta({ id: child, forked_from_id: parent }),
      meta({ id: parent }),
      turn("rollout-1"),
      ...history,
      record(100),
      turn("019b0000-0000-7000-8000-000000000002"),
      said("from the fork"),
      count(100, 100), // the inherited total, emitted again
      count(105, 5),
    ],
  });
  expect(data.agents.codex.usage.input).toBe(105);
  expect(data.agents.codex.prompts).toBe(2);
  expect(data.sessions["codex:" + child].tokens).toBe(5);
});
