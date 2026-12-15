// Dev server for the landing page: builds unminified into a temp folder, serves it and reloads the browser
// when site/, src/video/ or src/shared/ change.
//   bun run dev:site            → http://localhost:4173
//   PORT=5000 bun run dev:site
import { watch, existsSync, statSync, mkdtempSync } from "node:fs";
import { join, extname, normalize, sep } from "node:path";
import { tmpdir } from "node:os";
import { buildSite, DEFAULT_SITE, root } from "./build.ts";

const out = mkdtempSync(join(tmpdir(), "yearin.ai-site-"));
const port = Number(process.env.PORT) || 4173;
const clients = new Set<ReadableStreamDefaultController<string>>();
const RELOAD = `<script>new EventSource("/__reload").onmessage = (e) => e.data === "reload" ? location.reload() : console.error("[yearin.ai] build failed\\n" + e.data);</script>`;

let building: Promise<void> | null = null;
let again = false;
async function rebuild(reason: string) {
  if (building) {
    again = true;
    return;
  }
  const t0 = performance.now();
  building = buildSite({ out, site: `http://localhost:${port}`, minify: false, inject: RELOAD })
    .then(() => {
      console.log(`  ${reason} → built in ${Math.round(performance.now() - t0)}ms`);
      for (const c of clients) c.enqueue("data: reload\n\n");
    })
    .catch((e) => {
      const msg = String(e?.message || e);
      console.error(`  ✗ ${msg}`);
      for (const c of clients) c.enqueue(`data: ${JSON.stringify(msg)}\n\n`);
    })
    .finally(() => {
      building = null;
      if (again) {
        again = false;
        rebuild("changes");
      }
    });
  await building;
}

await rebuild("start");

let timer: ReturnType<typeof setTimeout> | undefined;
for (const dir of ["site", "src/video", "src/shared", "src/web/fonts"]) {
  watch(join(root, dir), { recursive: true }, (_, file) => {
    if (!file || String(file).startsWith("dist")) return;
    clearTimeout(timer);
    timer = setTimeout(() => rebuild(`${dir}/${file}`), 60);
  });
}

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain", ".xml": "application/xml" };

Bun.serve({
  port,
  idleTimeout: 0,
  fetch(req) {
    const url = new URL(req.url);
    // Both the home page and /rankings read the public leaderboard.
    if (req.method === "GET" && url.pathname === "/api/v1/rankings") {
      const api = new URL(url.pathname, process.env.YEARIN_AI_API_URL || DEFAULT_SITE);
      api.search = url.search;
      return fetch(api).catch(() => new Response(null, { status: 503 }));
    }
    if (url.pathname === "/__reload") {
      let ctrl: ReadableStreamDefaultController<string>;
      return new Response(
        new ReadableStream<string>({
          start(c) {
            ctrl = c;
            clients.add(c);
            c.enqueue(": connected\n\n");
          },
          cancel() {
            clients.delete(ctrl);
          },
        }),
        { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } },
      );
    }
    // like Cloudflare: /privacy serves privacy.html
    const rel = url.pathname === "/" ? "/index.html" : url.pathname;
    let decoded: string;
    try {
      decoded = decodeURIComponent(rel);
    } catch {
      return new Response("bad request", { status: 400 });
    }
    if (decoded.includes("\0")) return new Response("bad request", { status: 400 });
    let path = normalize(join(out, decoded));
    if (!path.startsWith(out + sep)) return new Response(Bun.file(join(out, "404.html")), { status: 404, headers: { "content-type": TYPES[".html"] } });
    if (!extname(path) && existsSync(path + ".html")) path += ".html";
    if (!existsSync(path) || !statSync(path).isFile()) return new Response(Bun.file(join(out, "404.html")), { status: 404, headers: { "content-type": TYPES[".html"] } });
    return new Response(Bun.file(path), { headers: { "content-type": TYPES[extname(path)] || "application/octet-stream", "cache-control": "no-store" } });
  },
});

console.log(`\n  yearin.ai landing (dev) → http://localhost:${port}\n  watching site/, src/video/, src/shared/ · Ctrl+C to stop\n`);
