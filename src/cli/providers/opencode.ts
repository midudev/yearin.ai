// OpenCode (and its fork Kilo CLI): SQLite opencode.db / kilo.db, or the older JSON storage tree.
// OpenCode 2 renamed the SQLite tables and moved the role and the prompt text out of the JSON
// payloads, so both layouts are read below: the tables are picked by what the database has.
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { Collector, projectKey } from "../collector.ts";
import { exists, home, openSQLite, readJSON, safeJSON } from "../fsutil.ts";
import type { Provider } from "./types.ts";

const dataDirs = (name: string) => {
  const xdg = process.env.XDG_DATA_HOME;
  return [...new Set([xdg && join(xdg, name), home(".local", "share", name), process.platform === "win32" && process.env.APPDATA && join(process.env.APPDATA, name)].filter(Boolean) as string[])];
};

interface Msg {
  id: string;
  session: string;
  /** OpenCode 2 keeps the role in its own column instead of the JSON payload. */
  role?: string;
  data: any;
}

function handle(agent: string, c: Collector, msgs: Msg[], parts: Map<string, any[]>, sessions: Map<string, any>) {
  for (const m of msgs) {
    const d = m.data;
    if (!d) continue;
    const t = d.time?.created ?? 0;
    const ses = sessions.get(m.session);
    const project = projectKey(d.path?.cwd || d.path?.root || ses?.directory);
    const role = d.role ?? m.role;
    if (role === "assistant") {
      const tk = d.tokens || {};
      const usage = { input: tk.input || 0, output: (tk.output || 0) + (tk.reasoning || 0), cacheRead: tk.cache?.read || 0, cacheWrite: tk.cache?.write || 0, reasoning: tk.reasoning || 0 };
      // OpenCode 2 reports the model as an object with the provider it ran on
      const model = d.modelID || (typeof d.model === "string" ? d.model : d.model?.id) || "";
      if (usage.input + usage.output + usage.cacheRead + usage.cacheWrite > 0) c.usage(agent, model, t, usage, { session: m.session, project, cost: d.cost });
      for (const p of parts.get(m.id) || []) {
        if (p.type === "tool") c.tool(agent, p.tool ?? p.name, p.state?.time?.start ?? p.time?.created ?? t, p.state?.input);
        else if (p.type === "text" && typeof p.text === "string") c.assistantText(p.text, t);
      }
      if (d.error?.name === "MessageAbortedError" || d.error?.type === "aborted") c.interrupt(t);
    } else if (role === "user") {
      // OpenCode 2 stores the prompt in the message payload, OpenCode 1 in its text parts
      const text = (typeof d.text === "string" ? d.text : "") || (parts.get(m.id) || []).filter((p) => p.type === "text" && !p.synthetic && typeof p.text === "string").map((p) => p.text).join("\n");
      if (text) c.prompt(agent, t, text, { session: m.session, project });
    }
  }
  for (const [, s] of sessions) {
    const t = s.time_updated ?? s.time?.updated ?? s.time_created ?? s.time?.created;
    if (t && c.in(t)) c.lines(s.summary_additions ?? s.summary?.additions ?? 0, s.summary_deletions ?? s.summary?.deletions ?? 0);
  }
}

async function fromDb(agent: string, name: string, file: string, c: Collector) {
  const db = await openSQLite(file, name);
  if (!db) return false;
  try {
    // OpenCode 2: session_message / session_part / session_v2. OpenCode 1: message / part / session.
    const v2 = db.all("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'session_message'").length > 0;
    const t = v2 ? { msg: "session_message", part: "session_part", ses: "session_v2" } : { msg: "message", part: "part", ses: "session" };
    const from = c.from, to = c.to;
    const msgs: Msg[] = db
      .all(`SELECT id, session_id, ${v2 ? "type, " : ""}data FROM ${t.msg} WHERE time_created >= ? AND time_created < ?`, from, to)
      .map((r: any) => ({ id: r.id, session: r.session_id, role: r.type, data: safeJSON(r.data) ?? null }));
    const parts = new Map<string, any[]>();
    for (const r of db.all(`SELECT message_id, data FROM ${t.part} WHERE time_created >= ? AND time_created < ?`, from, to) as any[]) {
      const p = safeJSON(r.data);
      if (!p || (p.type !== "tool" && p.type !== "text")) continue;
      let l = parts.get(r.message_id);
      if (!l) parts.set(r.message_id, (l = []));
      l.push(p);
    }
    const sessions = new Map<string, any>();
    for (const r of db.all(`SELECT * FROM ${t.ses} WHERE time_updated >= ?`, from) as any[]) sessions.set(r.id, r);
    handle(agent, c, msgs, parts, sessions);
    return true;
  } finally {
    db.close();
  }
}

function fromStorage(agent: string, dir: string, c: Collector) {
  const storage = join(dir, "storage");
  if (!exists(join(storage, "message"))) return;
  const list = (p: string) => {
    try {
      return readdirSync(p);
    } catch {
      return [];
    }
  };
  const sessions = new Map<string, any>();
  for (const proj of list(join(storage, "session"))) for (const f of list(join(storage, "session", proj))) {
    const s = readJSON(join(storage, "session", proj, f));
    if (s?.id) sessions.set(s.id, s);
  }
  const msgs: Msg[] = [];
  for (const ses of list(join(storage, "message"))) for (const f of list(join(storage, "message", ses))) {
    const d = readJSON(join(storage, "message", ses, f));
    if (d && c.in(d.time?.created ?? 0)) msgs.push({ id: d.id, session: d.sessionID || ses, data: d });
  }
  const parts = new Map<string, any[]>();
  for (const m of msgs) parts.set(m.id, list(join(storage, "part", m.id)).map((f) => readJSON(join(storage, "part", m.id, f))).filter(Boolean));
  handle(agent, c, msgs, parts, sessions);
}

const make = (id: string, name: string, dir: string, db: string): Provider => ({
  id,
  name,
  detect: () => dataDirs(dir).some((d) => exists(join(d, db)) || exists(join(d, "storage", "message"))),
  async direct(c) {
    for (const d of dataDirs(dir)) {
      const ok = await fromDb(id, name, join(d, db), c);
      if (!ok) fromStorage(id, d, c);
    }
  },
});

export const opencode = make("opencode", "OpenCode", "opencode", "opencode.db");
export const kilo = make("kilo", "Kilo Code", "kilo", "kilo.db");
