// OpenCode databases in the layouts its versions leave on disk, run through the real reader.
import { test, expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { opencode } from "../src/cli/providers/opencode.ts";
import { Collector, totalTokens } from "../src/cli/collector.ts";

const from = new Date(2026, 0, 1).getTime();
const to = new Date(2027, 0, 1).getTime();
const at = new Date(2026, 5, 1, 12).getTime();

type Insert = (table: string, row: Record<string, string | number>) => void;

const V1 = `
  CREATE TABLE session (id text PRIMARY KEY, directory text, summary_additions integer, summary_deletions integer, time_created integer, time_updated integer);
  CREATE TABLE message (id text PRIMARY KEY, session_id text, time_created integer, time_updated integer, data text);
  CREATE TABLE part (id integer PRIMARY KEY, message_id text, session_id text, time_created integer, time_updated integer, data text);
  CREATE TABLE session_message (id text PRIMARY KEY, session_id text, type text, seq integer, time_created integer, time_updated integer, data text);`;
const V2 = `${V1}
  CREATE TABLE session_v2 (id text PRIMARY KEY, directory text, summary_additions integer, summary_deletions integer, time_created integer, time_updated integer);
  CREATE TABLE session_part (message_id text, session_id text, ordinal integer, type text, call_id text, time_created integer, time_updated integer, data text, PRIMARY KEY (message_id, ordinal));`;

/** Reads a throwaway home whose opencode.db has this schema and these rows. */
async function read(schema: string, fill: (insert: Insert) => void) {
  const home = mkdtempSync(join(tmpdir(), "yearin.ai-opencode-"));
  const previous = { YEARIN_AI_HOME: process.env.YEARIN_AI_HOME, XDG_DATA_HOME: process.env.XDG_DATA_HOME };
  process.env.YEARIN_AI_HOME = home;
  delete process.env.XDG_DATA_HOME;
  try {
    const dir = join(home, ".local", "share", "opencode");
    mkdirSync(dir, { recursive: true });
    const db = new DatabaseSync(join(dir, "opencode.db"));
    db.exec(schema);
    fill((table, row) => {
      const all: Record<string, string | number> = { time_created: at, time_updated: at, ...row };
      db.prepare(`INSERT INTO ${table} (${Object.keys(all).join(", ")}) VALUES (${Object.keys(all).map(() => "?").join(", ")})`).run(...Object.values(all));
    });
    db.close();
    const c = new Collector(from, to);
    await opencode.direct!(c);
    return c.finish();
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(home, { recursive: true, force: true });
  }
}

const time = { created: at };
const tokens = (input: number) => ({ input, output: 10, reasoning: 5, cache: { read: 100, write: 0 } });

/** One session as OpenCode 1 stores it: a prompt and an answer that edits a file. */
function legacy(insert: Insert, id: string, input: number) {
  insert("session", { id, directory: "/code/" + id, summary_additions: 7, summary_deletions: 2 });
  insert("message", { id: id + "-ask", session_id: id, data: JSON.stringify({ role: "user", time }) });
  insert("part", { message_id: id + "-ask", session_id: id, data: JSON.stringify({ type: "text", text: "add dark mode" }) });
  insert("message", { id: id + "-answer", session_id: id, data: JSON.stringify({ role: "assistant", modelID: "minimax-m3", time, tokens: tokens(input), cost: 0.5 }) });
  insert("part", { message_id: id + "-answer", session_id: id, data: JSON.stringify({ type: "tool", tool: "edit", state: { time: { start: at }, input: { filePath: "/x/app.css", oldString: "a", newString: "b" } } }) });
}
/** The same kind of session in OpenCode 2's tables, with the parts inline (as it first did) or in session_part. */
function current(insert: Insert, id: string, input: number, inline: boolean, data: object = {}) {
  const tool = { type: "tool", id: "call", name: "edit", time, state: { status: "completed", input: { path: "/x/app.css", oldString: "a", newString: "b" } } };
  insert("session_v2", { id, directory: "/code/" + id, summary_additions: 7, summary_deletions: 2 });
  insert("session_message", { id: id + "-ask", session_id: id, type: "user", seq: 0, data: JSON.stringify({ text: "add dark mode", time }) });
  insert("session_message", {
    id: id + "-answer", session_id: id, type: "assistant", seq: 1,
    data: JSON.stringify({ agent: "build", model: { providerID: "opencode-go", id: "deepseek-v4.1-flash" }, content: inline ? [tool] : [], tokens: tokens(input), cost: 0.5, time, ...data }),
  });
  if (!inline) insert("session_part", { message_id: id + "-answer", session_id: id, ordinal: 0, type: "tool", data: JSON.stringify(tool) });
}

test("OpenCode 1: reads message even though session_message exists", async () => {
  const d = await read(V1, (insert) => {
    legacy(insert, "a", 1000);
    insert("session_message", { id: "switch", session_id: "a", type: "model-switched", seq: 0, data: "{}" });
  });
  expect(totalTokens(d.agents.opencode.usage)).toBe(1115);
  expect(d.agents.opencode).toMatchObject({ prompts: 1, messages: 1, toolCalls: 1, cost: 0.5 });
  expect(Object.keys(d.models)).toEqual(["minimax-m3"]);
  expect(d.projects["/code/a"].prompts).toBe(1);
});

test("OpenCode 2: counts the new tables, not the snapshot left in the old ones", async () => {
  const d = await read(V2, (insert) => {
    legacy(insert, "a", 1000);
    current(insert, "a", 1000, true);
    current(insert, "b", 2000, false, { error: { type: "aborted", message: "Step interrupted" } });
    insert("session_message", { id: "note", session_id: "b", type: "synthetic", seq: 2, data: JSON.stringify({ text: "injected", time }) });
  });
  expect(totalTokens(d.agents.opencode.usage)).toBe(3230);
  expect(d.agents.opencode).toMatchObject({ prompts: 2, messages: 2, toolCalls: 2, cost: 1 });
  expect(d.models["deepseek-v4.1-flash"].messages).toBe(2);
  expect(d.models["minimax-m3"]).toBeUndefined();
  expect(d.tools).toEqual({ Edit: 2 });
  expect(d.languages).toEqual({ CSS: 2 });
  expect(d.words.interrupts).toBe(1);
  expect(d.lines).toEqual({ added: 2, removed: 2 }); // the edits, not the summaries that repeat them
  expect(Object.keys(d.sessions).sort()).toEqual(["opencode:a", "opencode:b"]);
});

test("OpenCode 2: sessions it hasn't copied yet come from the old tables", async () => {
  const d = await read(V2, (insert) => {
    legacy(insert, "a", 1000);
    legacy(insert, "old", 500);
    current(insert, "a", 1000, true);
  });
  expect(totalTokens(d.agents.opencode.usage)).toBe(1730);
  expect(d.agents.opencode).toMatchObject({ prompts: 2, messages: 2, toolCalls: 2 });
  expect(d.lines).toEqual({ added: 2, removed: 2 });
});

test("counts the lines and files of apply_patch", async () => {
  const patchText = "*** Begin Patch\n*** Add File: src/a.ts\n+one\n+two\n*** Update File: src/b.css\n@@\n-old\n+new\n same\n*** End Patch";
  const state = { status: "completed", time: { start: at }, input: { patchText } };
  const d = await read(V2, (insert) => {
    legacy(insert, "old", 500);
    insert("part", { message_id: "old-answer", session_id: "old", data: JSON.stringify({ type: "tool", tool: "apply_patch", state }) });
    current(insert, "a", 1000, false);
    insert("session_part", { message_id: "a-answer", session_id: "a", ordinal: 1, type: "tool", data: JSON.stringify({ type: "tool", name: "apply_patch", time, state }) });
  });
  expect(d.tools).toEqual({ Edit: 4 });
  expect(d.lines).toEqual({ added: 8, removed: 4 }); // per session, the patch (3, 1) and the edit (1, 1)
  expect(d.languages).toEqual({ TypeScript: 2, CSS: 4 });
});

test("a session without edits counts the lines of its summary", async () => {
  const d = await read(V1, (insert) => insert("session", { id: "a", directory: "/code/a", summary_additions: 7, summary_deletions: 2 }));
  expect(d.lines).toEqual({ added: 7, removed: 2 });
});
