import { test, expect } from "bun:test";
import { Collector, commandsOf, diffLines, emptyData, merge, patchLines, toolFamily } from "../src/cli/collector.ts";
import { buildStats } from "../src/cli/stats.ts";
import { accentRamp, prettyModel, compact, escHTML, formatTime, shortDate, topPct } from "../src/shared/format.ts";
import { agentMark, markHTML } from "../src/shared/logos.ts";
import { buildHeatmap } from "../src/shared/heatmap.ts";
import { pickArchetype, unlockedAchievements } from "../src/shared/archetypes.ts";
import { priceOf, normModel } from "../src/cli/prices.ts";
import pkg from "../package.json";

test("the package has one command and its name has no dot", () => {
  // Windows reads yearin.ai as a document with the .ai extension and opens it instead of running yearin.ai.cmd.
  // With a single command, npx, pnpm dlx and bunx run it whatever it is called.
  expect(Object.keys(pkg.bin)).toEqual(["yearin"]);
});

test("commandsOf ignores heredocs, quoted code and env assignments", () => {
  expect(commandsOf(`cd x && FOO=1 git status; python3 - <<'EOF'\nconst a = 1\nEOF\nnpx vitest run | head`)).toEqual(["git", "python3", "npx vitest"]);
  expect(commandsOf(`node -e "let x = 1; console.log(x)"`)).toEqual(["node"]);
});

test("diffLines and patchLines", () => {
  expect(diffLines("a\nb\nc", "a\nB\nc\nd")).toEqual([2, 1]);
  expect(patchLines("*** Begin Patch\n*** Add File: a.rs\n+x\n+y\n*** Update File: b.rs\n-z\n*** End Patch")).toEqual([2, 1, ["a.rs", "b.rs"]]);
});

test("tool families", () => {
  expect(toolFamily("Bash")).toBe("Shell");
  expect(toolFamily("apply_patch")).toBe("Edit");
  expect(toolFamily("mcp__github__list")).toBe("MCP");
  expect(toolFamily("report_intent")).toBe("");
});

test("model names and prices", () => {
  expect(prettyModel("claude-opus-4-5-20251101")).toBe("Opus 4.5");
  expect(prettyModel("claude-opus-4.6")).toBe("Opus 4.6");
  expect(prettyModel("gpt-5.5")).toBe("GPT-5.5");
  expect(prettyModel("gemini-3-pro-preview")).toBe("Gemini 3 Pro");
  expect(normModel("us.anthropic.claude-sonnet-4-5-20250929-v1:0")).toBe("claude-sonnet-4-5");
  expect(priceOf("claude-sonnet-4-5")?.[0]).toBeGreaterThan(0);
  expect(priceOf("gpt-99-unknown-model")).not.toBeNull(); // family fallback
  expect(priceOf("totally-unknown")).toBeNull();
});

test("compact numbers", () => {
  expect(compact(22_481_841_171)).toBe("22.5B");
  expect(compact(9_999)).toBe("9,999");
  expect(compact(123_456)).toBe("123K");
});

test("collector resists prototype pollution, unsafe keys and NaN timestamps", () => {
  const from = new Date(2026, 0, 1).getTime();
  const to = new Date(2027, 0, 1).getTime();
  const ts = new Date(2026, 5, 1).getTime();
  const c = new Collector(from, to);
  c.prompt("claude", ts, "constructor");
  c.prompt("claude", ts, "__proto__");
  c.prompt("claude", ts, "toString");
  c.tool("claude", "constructor", ts);
  c.tool("claude", "Bash", ts, { command: "toString && __proto__" });
  c.session("claude", "bad-ts", NaN);
  const d = c.finish();
  expect(({} as any).polluted).toBeUndefined();
  expect(d.shortPrompts["tostring"]).toBe(1);
  expect(d.commands["toString"]).toBe(1);
  expect(d.shortPrompts["constructor"]).toBeUndefined();
  expect(d.shortPrompts["__proto__"]).toBeUndefined();
  expect(d.sessions["claude:bad-ts"]).toBeUndefined();
  const evil = JSON.parse('{"shortPrompts":{"__proto__":{"polluted":1},"ok":2}}');
  const merged = merge(emptyData(), evil);
  expect(({} as any).polluted).toBeUndefined();
  expect(merged.shortPrompts.ok).toBe(2);
});

test("escHTML, topPct and shortDate edge cases", () => {
  expect(escHTML(`<img src="x" onerror='alert(1)'>&`)).toBe("&#60;img src=&#34;x&#34; onerror=&#39;alert(1)&#39;&#62;&#38;");
  expect(topPct(0.97)).toBe("Top 3%");
  expect(topPct(0.996)).toBe("Top 0.4%");
  expect(shortDate("2026-03-14")).toBe("Mar 14");
  expect(shortDate("bad")).toBe("bad");
  expect(formatTime(0)).toBe("0:00");
  expect(formatTime(65)).toBe("1:05");
  expect(formatTime(-5)).toBe("0:00");
  expect(accentRamp("#ff6b35")).toBe(accentRamp("#ff6b35")); // cached
});

test("markHTML escapes monogram letters", () => {
  const html = markHTML(agentMark("custom", "<evil>"));
  expect(html).not.toContain("><<");
  expect(html).toContain("&#60;");
});

test("single-prompt peakHour, NaN guards, heatmap and archetypes", () => {
  const from = new Date(2026, 0, 1).getTime();
  const to = new Date(2027, 0, 1).getTime();
  const ts = new Date(2026, 5, 1, 14, 30).getTime();
  const c = new Collector(from, to);
  c.prompt("claude", ts, "hello world");
  c.usage("claude", "claude-opus-5-5", ts, { input: 100, output: 50, cacheRead: 0, cacheWrite: 0, reasoning: 0 }, { cost: NaN });
  c.lines(NaN, -5, ts);
  const s = buildStats(c.finish(), 2026, { claude: "Claude Code" }, 10);
  expect(s.peakHour).toBe(14);
  expect(s.totals.linesAdded).toBe(0);
  expect(s.totals.linesRemoved).toBe(0);
  expect(Number.isFinite(s.totals.cost)).toBe(true);
  const hm = buildHeatmap(s);
  expect(hm.cells.length).toBe(365);
  expect(hm.monthCols.length).toBe(12);
  expect(pickArchetype(s).id).toBe("vibe");
  expect(unlockedAchievements(s).has("vibe")).toBe(true);
});
