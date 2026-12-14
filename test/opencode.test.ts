// OpenCode keeps its history in SQLite: session_message / session_part / session_v2 since
// OpenCode 2, message / part / session before. Both layouts must read the same.
import { test, expect } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { opencode } from "../src/cli/providers/opencode.ts";
import { Collector, totalTokens } from "../src/cli/collector.ts";

const ms = (s: string) => new Date(s).getTime();

/** Runs fn with YEARIN_AI_HOME pointing at a throwaway home, like a fresh machine. */
const withHome = async (fn: (home: string) => Promise<void> | void) => {
  const home = mkdtempSync(join(tmpdir(), "yearin-opencode-"));
  const previous = { YEARIN_AI_HOME: process.env.YEARIN_AI_HOME, XDG_DATA_HOME: process.env.XDG_DATA_HOME };
  process.env.YEARIN_AI_HOME = home;
  delete process.env.XDG_DATA_HOME;
  try {
    await fn(home);
  } finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(home, { recursive: true, force: true });
  }
};

/** Creates the database and inserts rows shaped exactly like OpenCode writes them. */
const database = (home: string, v2: boolean, rows: { sessions: any[]; messages: any[]; parts: any[] }) => {
  const dir = join(home, ".local", "share", "opencode");
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "opencode.db"));
  const ses = v2 ? "session_v2" : "session";
  const msg = v2 ? "session_message" : "message";
  const part = v2 ? "session_part" : "part";
  // OpenCode 2 keeps the message role and the part type in their own columns
  const role = v2 ? "type text NOT NULL, " : "";
  db.exec(`CREATE TABLE ${ses} (id text PRIMARY KEY, directory text NOT NULL, summary_additions integer, summary_deletions integer, time_created integer NOT NULL, time_updated integer NOT NULL)`);
  db.exec(`CREATE TABLE ${msg} (id text PRIMARY KEY, session_id text NOT NULL, ${role}time_created integer NOT NULL, data text NOT NULL)`);
  db.exec(`CREATE TABLE ${part} (message_id text NOT NULL, ${role}time_created integer NOT NULL, data text NOT NULL)`);
  const insert = (table: string, cols: string[], values: any[]) =>
    db.prepare(`INSERT INTO ${table} (${cols.join(", ")}) VALUES (${values.map(() => "?").join(", ")})`).run(...values);
  for (const s of rows.sessions) insert(ses, ["id", "directory", "summary_additions", "summary_deletions", "time_created", "time_updated"], [s.id, s.directory, s.added, s.removed, s.created, s.updated]);
  for (const m of rows.messages) {
    const cols = v2 ? ["id", "session_id", "type", "time_created", "data"] : ["id", "session_id", "time_created", "data"];
    const values = v2 ? [m.id, m.session, m.role, m.created, JSON.stringify(m.data)] : [m.id, m.session, m.created, JSON.stringify(m.data)];
    insert(msg, cols, values);
  }
  for (const p of rows.parts) {
    const cols = v2 ? ["message_id", "type", "time_created", "data"] : ["message_id", "time_created", "data"];
    const values = v2 ? [p.message, p.type, p.created, JSON.stringify(p.data)] : [p.message, p.created, JSON.stringify(p.data)];
    insert(part, cols, values);
  }
  db.close();
};

test("opencode 2: session_message / session_part / session_v2", async () => {
  await withHome(async (home) => {
    const user = ms("2026-06-01T12:00:00");
    database(home, true, {
      sessions: [{ id: "ses_v2", directory: join(home, "code", "web"), added: 7, removed: 2, created: user, updated: ms("2026-06-01T12:05:00") }],
      messages: [
        // the prompt lives in the message payload, not in parts
        { id: "m1", session: "ses_v2", role: "user", created: user, data: { time: { created: user }, text: "add dark mode please", files: [], agents: [], skills: [] } },
        {
          id: "m2",
          session: "ses_v2",
          role: "assistant",
          created: user + 3000,
          data: {
            time: { created: user + 3000 },
            agent: "build",
            model: { id: "claude-sonnet-4-6", providerID: "anthropic" },
            content: [],
            finish: "tool-calls",
            cost: 0.5,
            tokens: { input: 100, output: 40, reasoning: 0, cache: { read: 1000, write: 0 } },
          },
        },
        // injected context is not a prompt anyone typed
        { id: "m3", session: "ses_v2", role: "synthetic", created: user + 4000, data: { time: { created: user + 4000 }, text: "<system-reminder>injected</system-reminder>" } },
        {
          id: "m4",
          session: "ses_v2",
          role: "assistant",
          created: user + 5000,
          data: {
            time: { created: user + 5000 },
            agent: "build",
            model: { id: "claude-sonnet-4-6", providerID: "anthropic" },
            content: [],
            finish: "error",
            error: { type: "aborted", message: "Step interrupted" },
            cost: 0.1,
            tokens: { input: 10, output: 5, reasoning: 0, cache: { read: 0, write: 0 } },
          },
        },
        { id: "m5", session: "ses_v2", role: "user", created: ms("2025-06-01T12:00:00"), data: { time: { created: ms("2025-06-01T12:00:00") }, text: "last year, ignored" } },
      ],
      parts: [
        // tool parts name the tool in `name` and carry their own time
        { message: "m2", type: "tool", created: user + 3100, data: { type: "tool", id: "call_1", name: "edit", executed: true, time: { created: user + 3100 }, state: { status: "completed", input: { filePath: "/x/app.css", oldString: "a", newString: "b" } } } },
        { message: "m2", type: "text", created: user + 3200, data: { type: "text", text: "You're absolutely right.", time: { created: user + 3200 } } },
        { message: "m2", type: "reasoning", created: user + 3050, data: { type: "reasoning", text: "thinking" } },
      ],
    });

    const c = new Collector(ms("2026-01-01"), ms("2027-01-01"));
    await opencode.direct!(c);
    const d = c.finish();
    const a = d.agents.opencode;
    expect(a.usage).toMatchObject({ input: 110, output: 45, cacheRead: 1000 });
    expect(totalTokens(a.usage)).toBe(1155);
    expect(a.messages).toBe(2); // the two assistant messages with tokens
    expect(a.prompts).toBe(1); // the synthetic message is not a prompt
    expect(a.cost).toBeCloseTo(0.6);
    expect(d.models["claude-sonnet-4-6"]).toMatchObject({ agent: "opencode", messages: 2 });
    expect(d.words.interrupts).toBe(1); // error.type "aborted"
    expect(d.words.absolutelyRight).toBe(1);
    expect(d.tools.Edit).toBe(1);
    expect(d.languages.CSS).toBe(1);
    expect(d.lines).toMatchObject({ added: 8, removed: 3 }); // session summary 7/2 + the edit's own one-line diff
    expect(Object.keys(d.projects)).toContain("~/code/web");
  });
});

test("opencode 1: message / part / session", async () => {
  await withHome(async (home) => {
    const user = ms("2026-06-01T12:00:00");
    database(home, false, {
      sessions: [{ id: "ses1", directory: join(home, "code", "web"), added: 7, removed: 2, created: user, updated: ms("2026-06-01T12:05:00") }],
      messages: [
        { id: "msg1", session: "ses1", created: user, data: { id: "msg1", sessionID: "ses1", role: "user", time: { created: user } } },
        {
          id: "msg2",
          session: "ses1",
          created: user + 3000,
          data: {
            id: "msg2",
            sessionID: "ses1",
            role: "assistant",
            modelID: "claude-sonnet-4-6",
            time: { created: user + 3000 },
            cost: 0.5,
            tokens: { input: 100, output: 40, reasoning: 0, cache: { read: 1000, write: 0 } },
          },
        },
      ],
      parts: [
        // the prompt lives in the text parts
        { message: "msg1", created: user, data: { type: "text", text: "add dark mode" } },
        { message: "msg2", created: user + 3100, data: { type: "tool", tool: "edit", state: { input: { filePath: "/x/app.css", oldString: "a", newString: "b" } } } },
      ],
    });

    const c = new Collector(ms("2026-01-01"), ms("2027-01-01"));
    await opencode.direct!(c);
    const d = c.finish();
    const a = d.agents.opencode;
    expect(a.usage).toMatchObject({ input: 100, output: 40, cacheRead: 1000 });
    expect(a.messages).toBe(1);
    expect(a.prompts).toBe(1);
    expect(a.cost).toBeCloseTo(0.5);
    expect(d.tools.Edit).toBe(1);
    expect(d.languages.CSS).toBe(1);
    expect(d.lines).toMatchObject({ added: 8, removed: 3 }); // session summary 7/2 + the edit's own one-line diff
    expect(Object.keys(d.projects)).toContain("~/code/web");
  });
});
