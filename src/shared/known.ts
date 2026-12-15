// Allowlisted categories only. Model names stay local.
export const PUBLIC_AGENTS = new Map(Object.entries({
  claude: "Claude Code", codex: "Codex", antigravity: "Antigravity", gemini: "Gemini CLI", opencode: "OpenCode",
  copilot: "Copilot CLI", cursor: "Grok Build", junie: "Junie", grok: "Grok", amp: "Amp", droid: "Droid", qwen: "Qwen Code",
  kimi: "Kimi Code", pi: "Pi", goose: "Goose", cline: "Cline", roo: "Roo Code", kilo: "Kilo Code", "kilo-ext": "Kilo Code", openclaw: "OpenClaw", vibe: "Mistral Vibe",
}));
export const AGENT_IDS = [...PUBLIC_AGENTS.keys()];
export const TOOL_FAMILIES = ["Shell", "Read", "Edit", "Write", "Search", "Web", "MCP", "Subagents", "Plan", "Skills"];
export const LANGUAGES = [
  "TypeScript", "JavaScript", "Python", "Rust", "Go", "Java", "Kotlin", "Swift", "Objective-C", "C", "C++", "C#", "F#", "Ruby", "PHP", "Lua", "Dart",
  "Scala", "Elixir", "Erlang", "Haskell", "Clojure", "Zig", "Nim", "Julia", "R", "SQL", "Shell", "PowerShell", "HTML", "CSS", "Vue", "Svelte", "Astro",
  "Markdown", "JSON", "YAML", "TOML", "XML", "GraphQL", "Protobuf", "Solidity", "Terraform", "GLSL", "WGSL", "Metal", "Prisma", "GDScript", "LaTeX",
  "OCaml", "Elm", "Gleam", "V", "Docker", "Make",
];
export const ARCHETYPE_IDS = ["whale", "polite", "owl", "bird", "streak", "marathon", "poly", "weekend", "boss", "delegator", "spicy", "vibe"];

/** Three significant digits for large totals, applied both before transfer and before storage. */
export function round3(n: number) {
  if (!Number.isFinite(n) || n <= 0) return 0;
  const k = 10 ** Math.max(0, Math.floor(Math.log10(n)) - 2);
  return Math.round(n / k) * k;
}
