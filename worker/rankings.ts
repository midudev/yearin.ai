import { AGENT_IDS, round3 } from "../src/shared/known.ts";
import { habits, linkable, metrics, METRICS, MIN_GROUP, relative, type Metric, type Place } from "../src/shared/rankings.ts";
import type { Global } from "../src/shared/types.ts";
import type { Env } from "./index";

const columns = ["delegators", ...habits] as const;
export function extraFields(body: any, days: number, prompts: number, tokens: number) {
  return columns.map(m => {
    const v = m === "delegators" ? body[m] : body.habits?.[m];
    if (!Number.isFinite(v) || v < 0 || (relative(m) && (days < 7 || prompts < 100))) return null;
    if (m === "delegators") return round3(Math.min(v, tokens / prompts));
    if (m === "marathon") return Math.min(527040, Math.round(v));
    return Math.min(m === "stops" ? 10000 : 100, Math.round(v * 10) / 10);
  });
}
export function saveExtras(db: D1Database, id: string, n: number, values: (number|null)[]) {
  return db.prepare(`INSERT OR REPLACE INTO extras(rid,agents,${columns.join(",")})
    SELECT rid,?2,${columns.map((_,i) => "?"+(i+3))} FROM results WHERE id=?1`).bind(id, n, ...values);
}

// Only constants from the shared catalog enter SQL. NULL scores don't qualify.
const expression = (m: Metric) => {
  if (m === "activeDays") return "active_days";
  if (m === "power") return "CASE WHEN active_days>=7 AND prompts>=100 THEN tokens*1.0/active_days END";
  if (m === "minimal") return "CASE WHEN active_days>=7 AND prompts>=100 AND tokens>=1000000 THEN prompts*1e6/tokens END";
  return m;
};
const source = "results r JOIN extras e USING(rid)";
const projection = (list: Metric[]) => list.map(m => expression(m) + " AS " + m).join(",");
const visible = metrics.filter(linkable);
type Row = Record<string,number>;

// One pass per scope, including the tie size and number of eligible participants.
export function standings(db: D1Database, id: string, local = false, linked = false) {
  const list = linked ? visible : metrics;
  const mine = linked ? "JOIN ranking_links l USING(rid) WHERE l.uuid=?1" : "WHERE r.id=?1";
  const stats = list.map(m => `count(s.${m}) AS ${m}_n, sum(s.${m} ${m==="minimal" ? "<" : ">"} me.${m}) AS ${m}_ahead,
     sum(s.${m}=me.${m}) AS ${m}_ties, max(me.${m}) AS ${m}_value`);
  return db.prepare(`WITH me AS (SELECT r.year,r.country,r.archetype,${projection(list)} FROM ${source} ${mine}),
    s AS (SELECT r.year,r.country,r.archetype,${projection(list)} FROM ${source})
    SELECT count(*) AS total,sum(s.archetype=me.archetype) AS peers,${stats.join(",")}
    FROM me JOIN s ON s.year=me.year ${local ? "AND s.country=me.country" : ""}`).bind(id);
}

export function personal(row: Row, local?: Row, country?: string|null): Global {
  const { total, peers } = row;
  if (total < MIN_GROUP) return { total, early: true };
  const out: Global = { total, ranks: [] };
  if (peers >= MIN_GROUP) out.personality = peers;
  if (country && local && local.total >= MIN_GROUP) {
    out.country = country;
    out.countryTotal = local.total;
  }
  for (const metric of metrics) {
    const n = row[metric+"_n"], ties = row[metric+"_ties"];
    if (!ties || n < MIN_GROUP) continue;
    const position = row[metric+"_ahead"] + 1;
    const p: Place = { metric, position, total: n, ties };
    const legacy = (r: Row) => {
      const step = r.total < 1000 ? 100 : 1000;
      return Math.round((1-(r[metric+"_ahead"]+(r[metric+"_ties"]-1)/2)/(r.total-1))*step)/step;
    };
    if (metric === "tokens" || metric === "cost" || metric === "activeDays" || metric === "streak" || metric === "lines" || metric === "prompts") out[metric] = legacy(row);
    if (out.country && local && local[metric+"_n"] >= MIN_GROUP) {
      p.local = local[metric+"_ahead"] + 1;
      p.localTotal = local[metric+"_n"];
      if (metric === "tokens") out.countryTokens = legacy(local);
    }
    if (row[metric+"_value"] > 0) out.ranks!.push(p);
  }
  return out;
}

// Calculate both middle values for even groups. Suppress small cells independently.
function distribution(sql: string, min = MIN_GROUP) {
  return `WITH cells AS (${sql}), ordered AS (
    SELECT *,row_number() OVER (PARTITION BY id ORDER BY v) AS seq,count(*) OVER (PARTITION BY id) AS n FROM cells WHERE v IS NOT NULL)
    SELECT id,count(*) AS people,sum(v) AS total,avg(v) AS mean,max(v) AS peak,
      avg(v) FILTER (WHERE seq BETWEEN (n+1)/2 AND (n+2)/2) AS median
    FROM ordered GROUP BY id HAVING count(*)>=${min} ORDER BY people DESC,id`;
}
const tidy = (n: unknown) => Number(Number(n).toPrecision(4));
export async function leaderboard(url: URL, { DB }: Env) {
  const q = url.searchParams, now = new Date().getUTCFullYear();
  const year = Number(q.get("year") ?? now), m = (q.get("metric") ?? "tokens") as Metric;
  const region = q.get("country") || "", agent = q.get("agent") || "";
  if (!Number.isInteger(year) || year < 2024 || year > now+1 || !Object.hasOwn(METRICS,m) ||
    (region && !/^[A-Z]{2}$/.test(region)) || (agent && !AGENT_IDS.includes(agent))) return Response.json({ error:"invalid filters" }, { status:400 });
  const val = expression(m), order = m === "minimal" ? "ASC" : "DESC";
  const scope = "r.year=?1" + (region ? " AND r.country=?2" : "");
  const scoped = (s: string) => DB.prepare(s).bind(year,...(region ? [region] : []));
  const allowLink = !region && linkable(m);
  const byTokens = m === "tokens" && !agent;
  const countrySql = agent
    ? "SELECT country AS id,value AS v FROM results JOIN parts USING(rid) WHERE year=?1 AND country IS NOT NULL AND name=?2"
    : `SELECT country AS id,${val} AS v FROM ${source} WHERE year=?1 AND country IS NOT NULL`;
  const [size, people, nations, leaders, agents, pairs, titles, means, spread] = await DB.batch([
    scoped(`SELECT count(*) AS n,count(DISTINCT r.country) AS places,count(${val}) AS eligible,sum(r.tokens) AS tokens FROM ${source} WHERE ${scope}`),
    scoped(`SELECT ${val} AS v ${allowLink ? ",l.uuid" : ""} FROM ${source}
      ${allowLink ? "LEFT JOIN ranking_links l USING(rid)" : ""} WHERE ${scope} AND (${val})>0 ORDER BY v ${order} LIMIT 20`),
    // every country shows its tokens; its other scores and those of one agent still need a group
    DB.prepare(distribution(countrySql, byTokens ? 1 : MIN_GROUP)).bind(year,...(agent ? [agent] : [])),
    // the map: every country, but only the agent's name, so no MIN_GROUP here
    DB.prepare(`SELECT country AS id,name,count(*) AS people,sum(value) AS tokens FROM results JOIN parts USING(rid)
      WHERE year=?1 AND country IS NOT NULL GROUP BY country,name
      ORDER BY people DESC,tokens DESC,name`).bind(year),
    scoped(distribution(`SELECT name AS id,value AS v FROM results r JOIN parts USING(rid) WHERE ${scope}`)),
    scoped(`SELECT a.name AS a,b.name AS b,count(*) AS people FROM results r JOIN parts a USING(rid)
      JOIN parts b ON b.rid=r.rid AND a.name<b.name WHERE ${scope} GROUP BY a.name,b.name
      HAVING count(*)>=${MIN_GROUP} ORDER BY people DESC,a.name,b.name LIMIT 10`),
    scoped(`SELECT archetype AS id,count(*) AS people FROM results r WHERE ${scope} AND archetype IS NOT NULL
      GROUP BY archetype HAVING count(*)>=${region ? MIN_GROUP : 1} ORDER BY people DESC,id`),
    scoped(`SELECT ${metrics.map(x => `avg(${expression(x)}) AS ${x},count(${expression(x)}) AS ${x}_n`)} FROM ${source} WHERE ${scope}`),
    scoped(distribution(`SELECT 'tokens' AS id,tokens AS v FROM results r WHERE ${scope}`)),
  ]);
  const { n, places, eligible, tokens } = size.results![0] as Row;
  const winners = new Map<string,unknown>();
  for (const x of leaders.results!) if (!winners.has(String(x.id))) winners.set(String(x.id),x.name);
  const cells = (res: D1Result) => res.results!.map(x => ({
    id: x.id, people: x.people, total: tidy(x.total), mean: tidy(x.mean), peak: tidy(x.peak), median: tidy(x.median),
  }));
  // countries with fewer than MIN_GROUP participants: two digits, and neither how many nor the peak or the median
  const rough = (n: unknown) => Number(Number(n).toPrecision(2));
  const countries = cells(nations).map(x => Number(x.people) >= MIN_GROUP ? x : { id:x.id, total:rough(x.total), mean:rough(x.mean) });
  const mean = means.results![0] as Row;
  let position = 0;
  return Response.json({
    year, metric:m, people:n >= MIN_GROUP ? n : 0, tokens:n >= MIN_GROUP ? round3(tokens) : 0,
    eligible:eligible >= MIN_GROUP ? eligible : 0,
    board: eligible < MIN_GROUP ? [] : people.results!.map(({v,uuid}, i) => {
      if (!i || v !== people.results![i-1].v) position = i+1;
      return { position, value:tidy(v), ...(uuid ? { uuid } : {}) };
    }),
    averages:Object.fromEntries(metrics.filter(x => mean[x+"_n"] >= MIN_GROUP).map(x => [x,tidy(mean[x])])),
    medianTokens:tidy(spread.results![0]?.median ?? 0),
    places:n >= MIN_GROUP ? places : 0, countries, winners:Object.fromEntries(winners), agents:cells(agents), pairs:pairs.results, titles:titles.results,
  }, { headers: { "cache-control": "no-store" } });
}
