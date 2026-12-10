#!/usr/bin/env node
import { createReadStream, existsSync, statSync } from "node:fs";
/**
 * Serve packages/docs-site/dist under /docs/ (the deployed path) for the
 * static-dist browser test (tests/e2e/docs-site.spec.ts). Local only.
 *
 *   node packages/docs-site/scripts/serve-dist.mjs <port>
 *
 * See change: add-end-user-docs.
 */
import { createServer } from "node:http";
import { dirname, extname, join, normalize, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

// DOCS_DIST serves another built dist (the Playwright fixture site) instead of the package dist.
const DIST = process.env.DOCS_DIST ? resolve(process.env.DOCS_DIST) : join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
const PORT = Number(process.argv[2] ?? 4329);
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".wasm": "application/wasm",
  ".xml": "application/xml", ".txt": "text/plain", ".pf_meta": "application/octet-stream",
  ".pf_fragment": "application/octet-stream", ".pf_index": "application/octet-stream", ".pagefind": "application/octet-stream",
};

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (!url.pathname.startsWith("/docs")) { res.writeHead(404).end(); return; }
  const rel = decodeURIComponent(url.pathname.slice("/docs".length)) || "/";
  let file = normalize(join(DIST, rel));
  if (file !== DIST && !file.startsWith(DIST + sep)) { res.writeHead(403).end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
  if (!existsSync(file)) { res.writeHead(404).end(); return; }
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
  createReadStream(file).pipe(res);
}).listen(PORT, "127.0.0.1", () => console.log(`docs dist on http://127.0.0.1:${PORT}/docs/`));
