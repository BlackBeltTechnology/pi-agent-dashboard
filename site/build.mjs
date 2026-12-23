#!/usr/bin/env node
/**
 * Assemble site/dist/ — the artifact GitHub Pages uploads.
 *
 *   node build.mjs        (or: npm run build)
 *   node build.mjs --strict   (deploy-site.yml) — also refuses a [[placeholder]]
 *                             in the legal pages (privacy.html, terms.html)
 *
 * The site is a hand-written static page, so "build" is a copy with a
 * manifest, not a compile. It still exists as a step for three reasons:
 *   1. `dist/` is what deploy-site.yml uploads; keeping that contract means
 *      the workflow's artifact path and the /app shell copy are untouched.
 *   2. design-scratch/ (236 MB of renders, labs and reference captures) must
 *      never reach the artifact. An explicit allowlist guarantees that far
 *      more reliably than an ignore list.
 *   3. It fails loudly when a referenced asset is missing, instead of
 *      deploying a page with a broken <img> nobody notices.
 */
import { cp, mkdir, rm, readFile, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkInlineHashes } from "./csp.mjs";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const DIST = join(HERE, "dist");

/** Everything the deployed site consists of. Anything not listed never ships. */
const ENTRIES = [
  "index.html",
  "404.html",
  "privacy.html", // Google verification: privacy policy
  "terms.html", // Google verification: terms of service
  "oauth", // return.html: static Google sign-in return page (meta-CSP pinned by hash)
  "field.js",
  "webgl.js", // software-renderer check shared by field.js and gol.js
  "gol.js", // Conway board background (combined mode floor)
  "media", // hero film + posters
  "vendor", // three.module.min.js
];

// Google verification reviews the live policy pages: deploying an unfilled
// legal draft is a release blocker, so the deploy build stops before dist/ exists.
const LEGAL_PAGES = ["privacy.html", "terms.html"];
if (process.argv.includes("--strict")) {
  const drafts = [];
  for (const page of LEGAL_PAGES) {
    if ((await readFile(join(HERE, page), "utf8")).includes("[[")) drafts.push(page);
  }
  if (drafts.length) {
    console.error(`build: ${drafts.join(", ")} still contain [[placeholders]] — fill in the legal text before deploying`);
    process.exit(1);
  }
}

await rm(DIST, { recursive: true, force: true });
await mkdir(DIST, { recursive: true });

for (const entry of ENTRIES) {
  const src = join(HERE, entry);
  if (!existsSync(src)) throw new Error(`build: missing ${entry}`);
  await cp(src, join(DIST, entry), { recursive: true });
}

// public/ is copied to the root, as Astro did: CNAME (the pi-dashboard.dev
// apex binding — losing it takes the custom domain down), favicon, og-card.jpg,
// and the crawler files (robots.txt, sitemap.xml, llms.txt).
for (const name of await readdir(join(HERE, "public"))) {
  await cp(join(HERE, "public", name), join(DIST, name), { recursive: true });
}

// Fail on a reference the artifact cannot satisfy. A missing hero poster or
// favicon is invisible in review and obvious to every visitor. Every shipped
// HTML page is checked, relative to its own directory (root-absolute refs resolve
// from dist/), and any page with a meta CSP must carry matching inline hashes.
const pages = [];
const collect = async (dir) => {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) await collect(p);
    else if (e.name.endsWith(".html")) pages.push(p);
  }
};
await collect(DIST);

const broken = [];
const problems = [];
let refCount = 0;
for (const page of pages) {
  const rel = page.slice(DIST.length + 1);
  const html = await readFile(page, "utf8");
  const refs = [...html.matchAll(/(?:src|href)="(?!https?:|\/\/|#|mailto:|data:)([^"]+)"/g)].map((m) => m[1]);
  refCount += new Set(refs).size;
  for (const ref of new Set(refs)) {
    const path = ref.split(/[?#]/)[0];
    const target = path.startsWith("/") ? join(DIST, path) : join(dirname(page), path);
    if (!existsSync(target)) broken.push(`${rel} -> ${ref}`);
  }
  problems.push(...checkInlineHashes(html, rel));
  // Policy drafts ship with [[placeholders]] until legal review fills them in.
  if (html.includes("[[")) console.warn(`build: WARNING ${rel} still contains [[placeholders]] (legal review pending)`);
}
if (broken.length) throw new Error(`build: references missing files: ${broken.join(", ")}`);
if (problems.length) throw new Error(`build: CSP check failed:\n  ${problems.join("\n  ")}`);

let bytes = 0;
const walk = async (dir) => {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) await walk(p);
    else bytes += (await stat(p)).size;
  }
};
await walk(DIST);
console.log(`dist/ ready — ${(bytes / 1024 / 1024).toFixed(1)} MB, ${pages.length} pages, ${refCount} local refs all resolved`);
