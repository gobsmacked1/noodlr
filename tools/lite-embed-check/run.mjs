#!/usr/bin/env node
/**
 * Memory Lite embedder check in a real browser (Playwright Chromium, headless), outside Foundry.
 *
 *   npm run build                          (in noodlr-main, so dist/ort/ exists)
 *   cd tools/lite-embed-check && npm install && npx playwright install chromium && node run.mjs
 *
 * Bundles src/rag/local/embedder.ts exactly as written, serves noodlr-main under the same
 * /modules/noodlr/ path Foundry uses (so models/ and dist/ort/ resolve as in play), stubs
 * foundry.utils.getRoute, and embeds three sentences. Use it after any transformers.js /
 * onnxruntime-web upgrade: it is the only check that runs the in-browser embedder at all.
 */
import { createRequire } from "node:module";
import { createServer } from "node:http";
import { readFile, rm } from "node:fs/promises";
import { extname, join, resolve, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const HERE = resolve(fileURLToPath(new URL(".", import.meta.url)));
const MAIN = resolve(HERE, "../..");
const OUT = join(HERE, "out");
// The same esbuild that builds the module (this tool has none of its own).
const { build } = createRequire(join(MAIN, "package.json"))("esbuild");

await rm(OUT, { recursive: true, force: true });
await build({
  entryPoints: [join(HERE, "entry.ts")],
  outdir: OUT,
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  nodePaths: [join(MAIN, "node_modules")],
  logLevel: "warning",
});

const TYPES = {
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".wasm": "application/wasm",
  ".json": "application/json",
  ".onnx": "application/octet-stream",
  ".html": "text/html",
};
const PAGE = `<!doctype html><meta charset="utf-8"><script>
  globalThis.foundry = { utils: { getRoute: (p) => "/" + p.replace(/\\/+$/, "") } };
</script><script type="module" src="/check/entry.js"></script>`;

const server = createServer(async (req, res) => {
  const url = decodeURIComponent((req.url ?? "/").split("?")[0]);
  let file = null;
  if (url === "/") {
    res.writeHead(200, { "content-type": "text/html" }).end(PAGE);
    return;
  }
  if (url.startsWith("/check/")) file = join(OUT, url.slice(7));
  else if (url.startsWith("/modules/noodlr/")) file = join(MAIN, url.slice(16));
  if (!file || !normalize(file).startsWith(normalize(file.startsWith(OUT) ? OUT : MAIN))) {
    res.writeHead(404).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const port = server.address().port;

const browser = await chromium.launch({ headless: true });
let exitCode = 0;
try {
  const page = await browser.newPage();
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning")
      console.log(`[page ${m.type()}] ${m.text()}`);
  });
  page.on("response", (res) => {
    if (res.status() >= 400) console.log(`[http ${res.status()}] ${res.url()}`);
  });
  page.on("request", (req) => {
    if (process.env.VERBOSE) console.log(`[req] ${req.url()}`);
  });
  await page.goto(`http://127.0.0.1:${port}/`);
  await page.waitForFunction('typeof window.runCheck === "function"', null, { timeout: 30000 });
  const r = await page.evaluate("window.runCheck()");
  console.log(JSON.stringify(r));
  const ok =
    r.dims === r.expectedDims && Math.abs(r.norm - 1) < 1e-3 && r.related > r.unrelated + 0.3;
  console.log(ok ? "PASS" : "FAIL");
  if (!ok) exitCode = 1;
} catch (err) {
  console.error(`FAIL: ${err?.message ?? err}`);
  exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
process.exit(exitCode);
