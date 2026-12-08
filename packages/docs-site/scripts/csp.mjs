#!/usr/bin/env node
/**
 * Post-build CSP step for the docs (design.md Decision 6b).
 *
 *   node scripts/csp.mjs [dist]      (run by `npm run build` after `astro build`)
 *
 * 1. Every inline <script> must hash to an entry of the committed
 *    scripts/csp-inline-allowlist.json — a new or edited inline script fails the
 *    build until a human allowlists it (no auto-trust).
 * 2. A CSP <meta> carrying exactly that page's allowlisted hashes is injected as
 *    the FIRST child of <head>, so it also governs Starlight's inline theme script.
 * 3. The final HTML is verified: meta present and first, every inline hash in the
 *    page policy, every page-loaded resource same-origin (or a Google Fonts host
 *    for stylesheets/fonts), url()/@import in inline styles, style attributes and
 *    every built .css file likewise, unsupported resource forms rejected.
 * 4. Every same-origin reference under /docs/ resolves to a file in dist/ (frame
 *    iframe refs resolve into dist/frames/; that directory is never parsed).
 *
 * `checkInlineHashes` from site/csp.mjs is deliberately NOT reused: it rejects
 * 'unsafe-inline', every <script src> and unhashed inline styles, all of which
 * Starlight output needs. Only `cspHash` is shared.
 *
 * See change: add-end-user-docs.
 */

import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { cspHash } from "../../../site/csp.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
export const ALLOWLIST_PATH = join(HERE, "csp-inline-allowlist.json");

export const SITE_ORIGIN = "https://pi-dashboard.dev";
export const BASE = "/docs";
const FONT_CSS_HOST = "https://fonts.googleapis.com";
const FONT_FILE_HOST = "https://fonts.gstatic.com";

/** Link rels that load (or pre-connect to) something. */
const RESOURCE_RELS = new Set(["stylesheet", "preload", "modulepreload", "icon", "shortcut", "apple-touch-icon", "manifest", "preconnect", "dns-prefetch", "prefetch"]);
/** Link rels that are metadata or navigation, never fetched by the page. */
const META_RELS = new Set(["canonical", "alternate", "sitemap", "author", "license", "me", "next", "prev"]);

/** `sha256-…` (no quotes) of an inline script body. */
export const scriptHash = (body) => cspHash(body).slice(1, -1);

export function policyFor(hashes) {
  const h = [...new Set(hashes)].map((x) => `'${x}'`).join(" ");
  return [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval'${h ? ` ${h}` : ""}`,
    `style-src 'self' 'unsafe-inline' ${FONT_CSS_HOST}`,
    `font-src 'self' ${FONT_FILE_HOST}`,
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join("; ");
}

/** Inline (no src) script bodies with their hashes. */
export function inlineScripts(html) {
  const out = [];
  // End tags as browsers accept them (`</script >`, `</script foo>`) — a stricter
  // pattern would let such a script skip the hash check.
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi)) {
    if (/\bsrc\s*=/i.test(m[1])) continue;
    if (/type\s*=\s*["']?application\/(ld\+)?json/i.test(m[1])) continue;
    out.push({ body: m[2], hash: scriptHash(m[2]) });
  }
  return out;
}

const attr = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : null;
};

/** Classify a URL: "local" (same origin), "data", "fragment", or the absolute origin. */
export function classify(url) {
  const u = url.trim().replace(/&amp;/g, "&");
  if (u === "" || u.startsWith("#")) return { kind: "fragment" };
  if (/^data:/i.test(u)) return { kind: "data" };
  if (/^(mailto|tel|javascript):/i.test(u)) return { kind: "scheme", value: u };
  if (u.startsWith("//")) return { kind: "origin", origin: `https:${u}`.match(/^https?:\/\/[^/]+/i)[0] };
  const abs = u.match(/^https?:\/\/[^/?#]+/i);
  if (abs) return abs[0] === SITE_ORIGIN ? { kind: "local", path: u.slice(abs[0].length) || "/" } : { kind: "origin", origin: abs[0] };
  return { kind: "local", path: u };
}

/** CSS `url()` and `@import` targets. */
export function cssUrls(css) {
  const out = [];
  for (const m of css.matchAll(/url\(\s*(['"]?)([^'")]*)\1\s*\)/gi)) out.push(m[2]);
  for (const m of css.matchAll(/@import\s+(['"])([^'"]+)\1/gi)) out.push(m[2]);
  return out;
}

function checkUrl(url, allowed, where, errors) {
  const c = classify(url);
  if (c.kind === "origin" && !allowed.includes(c.origin)) errors.push(`${where}: third-party resource ${url}`);
  if (c.kind === "scheme" && !/^mailto|^tel/i.test(c.value)) errors.push(`${where}: unsupported resource scheme ${url}`);
}

/** Verify one built CSS file / inline style text. */
export function verifyCss(css, label) {
  const errors = [];
  for (const u of cssUrls(css)) checkUrl(u, [], `${label} css`, errors);
  return errors;
}

/**
 * Inject the CSP meta (first child of <head>) after checking every inline
 * script against the allowlist. Returns { html, errors }.
 */
export function injectCsp(html, allowlist, label) {
  const errors = [];
  const allowed = new Set(Object.keys(allowlist));
  const hashes = [];
  for (const s of inlineScripts(html)) {
    if (!allowed.has(s.hash)) errors.push(`${label}: inline script ${s.hash} not in csp-inline-allowlist.json`);
    hashes.push(s.hash);
  }
  const stripped = html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i, "");
  const meta = `<meta http-equiv="Content-Security-Policy" content="${policyFor(hashes.filter((h) => allowed.has(h)))}">`;
  if (!/<head\b[^>]*>/i.test(stripped)) return { html, errors: [...errors, `${label}: no <head>`] };
  return { html: stripped.replace(/<head\b[^>]*>/i, (h) => `${h}${meta}`), errors };
}

function checkMetaAndHashes(html, label, errors) {
  const head = html.match(/<head\b[^>]*>([\s\S]*)/i);
  const first = head?.[1].trimStart().match(/^<[^>]+>/)?.[0] ?? "";
  if (!/^<meta http-equiv="Content-Security-Policy"/i.test(first)) errors.push(`${label}: CSP meta missing or not the first child of <head>`);
  const policy = first.match(/content="([^"]*)"/)?.[1] ?? "";
  for (const s of inlineScripts(html)) {
    if (!policy.includes(`'${s.hash}'`)) errors.push(`${label}: inline script ${s.hash} not in page CSP`);
  }
}

function checkScriptSrcs(html, label, errors) {
  for (const m of html.matchAll(/<script\b[^>]*>/gi)) {
    const src = attr(m[0], "src");
    if (src !== null) checkUrl(src, [], `${label} script`, errors);
  }
}

/** Origins a link may load from, by rel. */
function linkAllowance(rels) {
  if (rels.includes("stylesheet")) return [FONT_CSS_HOST];
  if (rels.some((r) => r === "preconnect" || r === "dns-prefetch")) return [FONT_CSS_HOST, FONT_FILE_HOST];
  return [];
}

function checkLinks(html, label, errors) {
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    const rels = (attr(m[0], "rel") ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const href = attr(m[0], "href");
    if (href === null || rels.every((r) => META_RELS.has(r))) continue;
    if (rels.some((r) => RESOURCE_RELS.has(r))) checkUrl(href, linkAllowance(rels), `${label} link`, errors);
    else errors.push(`${label}: unsupported link rel "${rels.join(" ")}"`);
  }
}

function checkMedia(html, label, errors) {
  for (const m of html.matchAll(/<(img|source|video|audio|track|iframe|embed|object|input)\b[^>]*>/gi)) {
    const where = `${label} <${m[1]}>`;
    for (const name of ["src", "poster", "data"]) {
      const v = attr(m[0], name);
      if (v !== null) checkUrl(v, [], where, errors);
    }
    const srcset = attr(m[0], "srcset") ?? "";
    for (const part of srcset.split(",").filter((p) => p.trim())) checkUrl(part.trim().split(/\s+/)[0], [], `${where} srcset`, errors);
  }
}

function checkStylesAndForms(html, label, errors) {
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style\b[^>]*>/gi)) errors.push(...verifyCss(m[1], `${label} <style>`));
  for (const m of html.matchAll(/\sstyle\s*=\s*"([^"]*)"/gi)) errors.push(...verifyCss(m[1].replace(/&quot;/g, '"'), `${label} style attr`));
  for (const bad of [/<base\b/i, /<frame\b/i, /<applet\b/i, /<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i]) {
    if (bad.test(html)) errors.push(`${label}: unsupported resource form ${bad.source}`);
  }
}

/** Verify a final page. */
export function verifyPage(html, label) {
  const errors = [];
  checkMetaAndHashes(html, label, errors);
  checkScriptSrcs(html, label, errors);
  checkLinks(html, label, errors);
  checkMedia(html, label, errors);
  checkStylesAndForms(html, label, errors);
  return errors;
}

/**
 * Why a same-origin path fails, or null when it resolves (or is outside BASE).
 * Decode first, then contain: `/docs/%2e%2e/x` must not resolve outside dist/.
 */
function localRefProblem(rawPath, distDir) {
  let path;
  try { path = decodeURIComponent(rawPath.split(/[?#]/)[0]); } catch { return "is undecodable"; }
  if (!path.startsWith(`${BASE}/`) && path !== BASE) return null; // other parts of the site (apex, /app/)
  const root = resolve(distDir);
  const abs = resolve(root, `.${path.slice(BASE.length) || "/"}`);
  if (abs !== root && !abs.startsWith(root + sep)) return "escapes dist/";
  const ok = existsSync(abs) && statSync(abs).isFile() ? true : existsSync(join(abs, "index.html"));
  return ok ? null : "does not resolve in dist/";
}

/** Same-origin references under BASE must resolve to a file in dist. */
export function checkLocalRefs(html, label, distDir) {
  const errors = [];
  const refs = [];
  // Metadata links (canonical, alternate, …) name URLs, they do not load them.
  const scanned = html.replace(/<link\b[^>]*>/gi, (tag) =>
    (attr(tag, "rel") ?? "").toLowerCase().split(/\s+/).filter(Boolean).every((r) => META_RELS.has(r)) ? "" : tag);
  for (const m of scanned.matchAll(/\s(?:src|href|poster)\s*=\s*"([^"]*)"/gi)) refs.push(m[1]);
  for (const m of scanned.matchAll(/\ssrcset\s*=\s*"([^"]*)"/gi)) for (const p of m[1].split(",")) refs.push(p.trim().split(/\s+/)[0]);
  for (const ref of refs) {
    const c = classify(ref);
    if (c.kind !== "local") continue;
    const problem = localRefProblem(c.path, distDir);
    if (problem) errors.push(`${label}: local reference ${ref} ${problem}`);
  }
  return errors;
}

/**
 * Recursive file listing. `skipDir` (absolute) is not entered: dist/frames/ holds
 * standalone recorded frames with their own CSP; they are validated on source by
 * check-frames and must never reach a parser here (unhydrated checkouts hold LFS
 * pointer text). See change: add-public-docs-animated-tutorials (design D1).
 */
function walk(dir, ext, out = [], skipDir = null) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (p === skipDir) continue;
    if (statSync(p).isDirectory()) walk(p, ext, out, skipDir);
    else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

export function processDist(distDir, allowlist) {
  const errors = [];
  const framesDir = join(distDir, "frames");
  const pages = walk(distDir, ".html", [], framesDir);
  for (const page of pages) {
    const label = relative(distDir, page);
    const { html, errors: injErr } = injectCsp(readFileSync(page, "utf8"), allowlist, label);
    errors.push(...injErr);
    writeFileSync(page, html);
    errors.push(...verifyPage(html, label), ...checkLocalRefs(html, label, distDir));
  }
  for (const css of walk(distDir, ".css", [], framesDir)) errors.push(...verifyCss(readFileSync(css, "utf8"), relative(distDir, css)));
  return { pages: pages.length, errors };
}

export function main(argv = process.argv.slice(2)) {
  const dist = argv[0] ?? join(HERE, "..", "dist");
  const allowlist = JSON.parse(readFileSync(ALLOWLIST_PATH, "utf8"));
  const { pages, errors } = processDist(dist, allowlist);
  if (errors.length) {
    console.error(`docs csp: ${errors.length} violation(s):\n  ${errors.join("\n  ")}`);
    return 1;
  }
  console.log(`docs csp: ${pages} pages carry a verified CSP`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(main());
