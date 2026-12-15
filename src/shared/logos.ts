// Brand marks for agents and model makers, as monochrome SVG (they take the text color).
import { LOGOS } from "./logos.gen.ts";
import { escHTML } from "./format.ts";

const AGENT: Record<string, string> = {
  claude: "claudecode",
  codex: "codex",
  antigravity: "antigravity",
  gemini: "gemini",
  qwen: "qwen",
  opencode: "opencode",
  kilo: "kilocode",
  "kilo-ext": "kilocode",
  copilot: "githubcopilot",
  cursor: "cursor",
  junie: "junie",
  grok: "grok",
  amp: "amp",
  kimi: "kimi",
  pi: "pi",
  openclaw: "openclaw",
  goose: "goose",
  cline: "cline",
  roo: "roocode",
  vibe: "mistral",
};

const MAKERS: [RegExp, string, string][] = [
  [/claude|opus|sonnet|haiku|fable/, "anthropic", "Anthropic"],
  [/gpt|codex|^o\d|davinci|openai/, "openai", "OpenAI"],
  [/gemini|gemma|palm|bard/, "google", "Google"],
  [/grok|xai/, "xai", "xAI"],
  [/kimi|moonshot/, "moonshot", "Moonshot AI"],
  [/glm|zhipu|z-ai|zai/, "zai", "Z.ai"],
  [/qwen|qwq|coder-model/, "alibaba", "Alibaba"],
  [/deepseek/, "deepseek", "DeepSeek"],
  [/minimax/, "minimax", "MiniMax"],
  [/mistral|codestral|devstral|magistral/, "mistral", "Mistral"],
  [/llama|meta/, "meta", "Meta"],
];

// Base color of each mark (from the brand's color logo); white for brands whose logo is black/white.
const BRAND: Record<string, string> = {
  claudecode: "#D97757",
  anthropic: "#D97757",
  codex: "#7A9DFF",
  antigravity: "#3186FF",
  gemini: "#3186FF",
  junie: "#47E054",
  grok: "#FFFFFF",
  google: "#4285F4",
  qwen: "#615CED",
  alibaba: "#FF6003",
  kimi: "#1783FF",
  moonshot: "#1783FF",
  amp: "#F34E3F",
  openclaw: "#FF4D4D",
  deepseek: "#4D6BFE",
  minimax: "#F23F5D",
  mistral: "#FF8205",
  meta: "#0082FB",
  kilocode: "#F8F675",
  githubcopilot: "#FFFFFF",
};

const legibleCache = new Map<string, string>();
/** Brand color made legible on black: dark hues are lifted toward white (cached). */
function legible(hex: string) {
  const cached = legibleCache.get(hex);
  if (cached) return cached;
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const lum = () => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  while (lum() < 0.34) {
    r += (255 - r) * 0.15;
    g += (255 - g) * 0.15;
    b += (255 - b) * 0.15;
  }
  const out = "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  legibleCache.set(hex, out);
  return out;
}

export interface Mark {
  /** brand color, legible on black */
  color: string;
  key: string;
  /** Inner SVG markup for a 24×24 viewBox, or "" when we only have a monogram */
  svg: string;
  letter: string;
  name?: string;
}

export function agentMark(id: string, name: string): Mark {
  const key = AGENT[id] || "";
  return { key: key || "mono:" + id, svg: key ? LOGOS[key] || "" : "", letter: (name[0] || "?").toUpperCase(), color: legible(BRAND[key] || "#FFFFFF") };
}

export function makerMark(modelId: string): Mark | null {
  const m = modelId.toLowerCase();
  const hit = MAKERS.find(([rx]) => rx.test(m));
  if (!hit) return null;
  return { key: hit[1], svg: LOGOS[hit[1]] || "", letter: hit[2][0], name: hit[2], color: legible(BRAND[hit[1]] || "#FFFFFF") };
}

/** Inline <svg> for HTML. */
export function markHTML(mark: Mark | null, size = 18, cls = "logo") {
  if (!mark) return "";
  if (!mark.svg) return `<span class="${cls} mono" style="width:${size}px;height:${size}px;color:${mark.color}" aria-hidden="true">${escHTML(mark.letter)}</span>`;
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" style="color:${mark.color}" aria-hidden="true">${mark.svg}</svg>`;
}

/** Standalone SVG document in a given color, for <img>/canvas. */
export function markSVG(mark: Mark, color = "#fff", px = 128) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 24 24" fill="${color}" fill-rule="evenodd" style="color:${color}">${mark.svg.replace(/currentColor/g, color)}</svg>`;
}
