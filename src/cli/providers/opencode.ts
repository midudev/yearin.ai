// OpenCode (and its fork Kilo CLI): SQLite opencode.db / kilo.db, or the older JSON storage tree.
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
  /** OpenCode 2 keeps it in its own column; before, data.role */
  role?: string;
  data: any;
}

function handle(agent: string, c: Collector, msgs: Msg[], parts: Map<string, any[]>, sessions: Map<string, any>) {
  const edited = new Set<string>();
  for (const m of msgs) {
    const d = m.data;
    if (!d) continue;
    const t = d.time?.created ?? 0;
    const ses = sessions.get(m.session);
    const project = projectKey(d.path?.cwd || d.path?.root || ses?.directory);
    const role = d.role ?? m.role;
    // OpenCode 2 kept the parts inline before it had session_part, and those messages still do
    const own = [...(parts.get(m.id) || []), ...(Array.isArray(d.content) ? d.content : [])];
    if (role === "assistant") {
      const tk = d.tokens || {};
      const usage = { input: tk.input || 0, output: (tk.output || 0) + (tk.reasoning || 0), cacheRead: tk.cache?.read || 0, cacheWrite: tk.cache?.write || 0, reasoning: tk.reasoning || 0 };
      if (usage.input + usage.output + usage.cacheRead + usage.cacheWrite > 0) c.usage(agent, d.modelID || d.model?.id || d.model || "", t, usage, { session: m.session, project, cost: d.cost });
      const { added, removed } = c.d.lines;
      for (const p of own) {
        if (p.type === "tool") c.tool(agent, p.tool ?? p.name, p.state?.time?.start ?? p.time?.created ?? t, p.state?.input);
        else if (p.type === "text" && typeof p.text === "string") c.assistantText(p.text, t);
      }
      if (c.d.lines.added !== added || c.d.lines.removed !== removed) edited.add(m.session);
      if (d.error?.name === "MessageAbortedError" || d.error?.type === "aborted") c.interrupt(t);
    } else if (role === "user") {
      const text = typeof d.text === "string" ? d.text : own.filter((p) => p.type === "text" && !p.synthetic && typeof p.text === "string").map((p) => p.text).join("\n");
      if (text) c.prompt(agent, t, text, { session: m.session, project });
    }
  }
  // the session's summary covers the same lines as its edits: it only counts when there are none
  for (const [id, s] of sessions) {
    if (edited.has(id)) continue;
    const t = s.time_updated ?? s.time?.updated ?? s.time_created ?? s.time?.created;
    if (t && c.in(t)) c.lines(s.summary_additions ?? s.summary?.additions ?? 0, s.summary_deletions ?? s.summary?.deletions ?? 0);
  }
}

async function fromDb(agent: string, name: string, file: string, c: Collector) {
  const db = await openSQLite(file, name);
  if (!db) return false;
  try {
    const from = c.from, to = c.to;
    const msgs: Msg[] = [];
    const parts = new Map<string, any[]>();
    const sessions = new Map<string, any>();
    const read = (message: string, part: string, session: string) => {
      for (const r of db.all(message, from, to)) msgs.push({ id: r.id, session: r.session_id, role: r.type, data: safeJSON(r.data) ?? null });
      for (const r of db.all(part, from, to)) {
        const p = safeJSON(r.data);
        if (!p || (p.type !== "tool" && p.type !== "text")) continue;
        let l = parts.get(r.message_id);
        if (!l) parts.set(r.message_id, (l = []));
        l.push(p);
      }
      for (const r of db.all(session, from)) if (!sessions.has(r.id)) sessions.set(r.id, r);
    };
    // OpenCode 2 copies the history to new tables and leaves the old ones as a snapshot. session_v2 tells it apart:
    // OpenCode 1 databases already have a session_message table, but their history is in message.
    const v2 = db.all("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'session_v2'").length > 0;
    const year = "time_created >= ? AND time_created < ?";
    if (v2)
      read(
        `SELECT id, session_id, type, data FROM session_message WHERE type IN ('user', 'assistant') AND ${year}`,
        `SELECT message_id, data FROM session_part WHERE type IN ('tool', 'text') AND ${year}`,
        "SELECT * FROM session_v2 WHERE time_updated >= ?",
      );
    // it copies one session at a time, in the background: the ones it hasn't reached are only in the old tables
    const left = v2 ? " AND session_id NOT IN (SELECT session_id FROM session_message)" : "";
    read(`SELECT id, session_id, data FROM message WHERE ${year}${left}`, `SELECT message_id, data FROM part WHERE ${year}${left}`, "SELECT * FROM session WHERE time_updated >= ?");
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
