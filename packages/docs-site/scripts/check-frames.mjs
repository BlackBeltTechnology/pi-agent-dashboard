#!/usr/bin/env node
/**
 * Frame check — filesystem only, no browser (design D11).
 *
 *   node scripts/check-frames.mjs [--dir frames] [--manifest <dir>/manifest.json]
 *
 * Runs on the frame tree (`packages/docs-site/frames`) and its manifest: before promotion
 * of a staged capture, and in deploy-site.yml after `git lfs pull` and before the docs
 * build. For every file: it is listed, present, not a Git LFS pointer and matches its
 * sha256. Text files (frames, stylesheets, SVG assets) are scanned for the denylist
 * (secrets, absolute paths, loopback ports, UUIDs, faux markers). Frames carry no active
 * content, a script-free CSP meta and `noindex`, and reference only `css/<sha>.css` and
 * `assets/…` files that exist in the tree (or `data:` URLs). Budgets bound frame, walk and
 * tree sizes. An absent or empty tree with an empty manifest passes.
 *
 * `frames` never reaches a parser in an unhydrated checkout: this script is the only reader
 * of the source tree and fails loudly on pointer files.
 *
 * See change: add-public-docs-animated-tutorials.
 */

import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, posix, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * @typedef {{ x: number, y: number, w: number, h: number }} FrameBox
 * @typedef {{ files: { dark: string, light: string }, caption: string, focus?: FrameBox }} FrameEntry
 * @typedef {{ width: number, height: number, crop?: FrameBox, frames: FrameEntry[] }} FrameViewport
 * @typedef {{
 *   files: Record<string, string | { sha256: string }>,
 *   targets?: Record<string, Record<string, FrameViewport>>,
 * }} FrameManifest  Design D2: every frame, stylesheet and asset by sha256; frames per target and viewport.
 * @typedef {{ frame: number, walk: number, tree: number }} FrameBudgets
 */

/** Budgets (D11), calibrated from the first full run: largest frame 602 KB (add-ons catalog), largest walk 978 KB, tree 31 MB. @type {FrameBudgets} */
export const DEFAULT_BUDGETS = { frame: 700 * 1024, walk: 1536 * 1024, tree: 50 * 1024 * 1024 };

const LFS_POINTER = /^version https:\/\/git-lfs\.github\.com\/spec\/v1/;
export const isLfsPointer = (buf) => buf.length < 1024 && LFS_POINTER.test(buf.toString("utf8"));

/** Denylist (D11). `id` names the pattern in a violation. */
const DENYLIST = [
  { id: "jwt", re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/ },
  { id: "openai-key", re: /\bsk-[A-Za-z0-9_-]{20,}/ },
  { id: "github-token", re: /\b(?:gh[pousr]_[A-Za-z0-9]{8,}|github_pat_[A-Za-z0-9_]{8,})/ },
  { id: "aws-key", re: /\bAKIA[0-9A-Z]{12,}/ },
  { id: "google-key", re: /AIza[0-9A-Za-z_-]{10,}/ },
  { id: "abs-path", re: /(?<![\w~.-])\/(?:Users|home|fixtures|tmp)\//i },
  { id: "loopback-port", re: /(?:localhost|127\.0\.0\.1|0\.0\.0\.0):\d+/ },
  { id: "uuid", re: /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i },
  { id: "faux-marker", re: /\[\[faux:/ },
];

const FORBIDDEN_ELEMENTS = new Set(["script", "noscript", "iframe", "object", "embed", "base", "style", "use"]);
const URL_ATTRS = new Set(["href", "xlink:href", "src", "poster", "background", "cite", "longdesc", "ping", "data", "icon", "manifest"]);
const CSS_REF = /^css\/[A-Za-z0-9._-]+\.css$/;
const ASSET_REF = /^assets\/[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

const TAG = /<([a-zA-Z][^\s/>]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
const ATTR = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

const decodeEntities = (s) =>
  s
    .replace(/&#x([0-9a-f]+);?/gi, (_m, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff)))
    .replace(/&#(\d+);?/g, (_m, d) => String.fromCodePoint(Math.min(parseInt(d, 10), 0x10ffff)))
    .replace(/&colon;/gi, ":")
    .replace(/&amp;/gi, "&");

const parseAttrs = (src) => [...src.matchAll(ATTR)].map((m) => ({ name: m[1].toLowerCase(), value: m[2] ?? m[3] ?? m[4] ?? null }));
const attrOf = (attrs, name) => attrs.find((a) => a.name === name)?.value ?? null;

function listFiles(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) listFiles(p, out);
    else out.push(p);
  }
  return out;
}

/** srcset candidates → URLs (HTML spec tokenization; data: URLs keep their commas). */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: flat rule list: one independent check per frame property (D11); each branch has its own test case
function srcsetUrls(value) {
  const urls = [];
  let i = 0;
  const n = value.length;
  while (i < n) {
    while (i < n && /[\s,]/.test(value[i])) i++;
    let j = i;
    while (j < n && !/\s/.test(value[j])) j++;
    let url = value.slice(i, j);
    i = j;
    if (!url) break;
    if (url.endsWith(",")) url = url.replace(/,+$/, "");
    else {
      let depth = 0;
      while (i < n && !(value[i] === "," && depth === 0)) {
        if (value[i] === "(") depth++;
        else if (value[i] === ")") depth--;
        i++;
      }
    }
    if (url) urls.push(url);
  }
  return urls;
}

/** `url(...)` targets of a CSS text (comments ignored). */
function cssUrls(css) {
  const stripped = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...stripped.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi)].map((m) => (m[1] ?? m[2] ?? m[3] ?? "").trim());
}

/**
 * Why `ref` (found in the file `from`) is not an allowed resource, or null when it is
 * allowed: a fragment, a `data:` URL, or a present `css/…` / `assets/…` file of the tree.
 */
function refViolation(dir, from, ref, kind) {
  const v = decodeEntities(ref).trim();
  if (v === "" || v.startsWith("#") || /^data:/i.test(v)) return null;
  if (v.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(v)) return `remote or absolute URL "${ref}"`;
  if (v.startsWith("/")) return `absolute path "${ref}"`;
  const resolved = posix.normalize(posix.join(posix.dirname(from), v.split("#")[0]));
  if (resolved.startsWith("..")) return `reference "${ref}" escapes the frame tree`;
  const allowed = kind === "css" ? CSS_REF.test(resolved) : CSS_REF.test(resolved) || ASSET_REF.test(resolved);
  if (!allowed) return `reference "${ref}" is not a css/<sha>.css or assets/ file`;
  if (!existsSync(join(dir, resolved))) return `reference "${ref}" is missing from the tree`;
  return null;
}

const cspDirectives = (content) => {
  const map = new Map();
  for (const part of content.split(";")) {
    const [name, ...tokens] = part.trim().split(/\s+/);
    if (name && !map.has(name.toLowerCase())) map.set(name.toLowerCase(), tokens);
  }
  return map;
};

/** Frame-level checks on one `.html` file. Pushes violation messages (without the file prefix). */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: flat rule list: one independent check per frame property (D11); each branch has its own test case
function checkHtml(dir, rel, html, push) {
  const tags = [];
  // `scrubFrame` drops every comment, so a recorded frame has none. A comment is never stripped here:
  // removing `<!--…-->` text would let `<!<!-- x -->-- <script>` hide a live script (HTML parsers read
  // `<!<!-- x -->` as a bogus comment). Flag it and keep scanning the whole document.
  if (html.includes("<!--")) push("forbidden content: HTML comment");
  for (const m of html.matchAll(TAG)) {
    tags.push({ name: m[1].toLowerCase(), attrs: parseAttrs(m[2].replace(/\/\s*$/, "")) });
  }
  let csp = null;
  let noindex = false;
  for (const { name, attrs } of tags) {
    if (FORBIDDEN_ELEMENTS.has(name)) push(`forbidden active content: <${name}>`);
    if (name === "form" && attrOf(attrs, "action") !== null) push("forbidden active content: form[action]");
    if (name === "meta") {
      const equiv = (attrOf(attrs, "http-equiv") ?? "").toLowerCase();
      if (equiv === "refresh") push("forbidden active content: meta refresh");
      if (equiv === "content-security-policy") csp ??= attrOf(attrs, "content") ?? "";
      if ((attrOf(attrs, "name") ?? "").toLowerCase() === "robots" && /noindex/i.test(attrOf(attrs, "content") ?? "")) noindex = true;
    }
    if (name === "link") {
      const rels = (attrOf(attrs, "rel") ?? "").toLowerCase().split(/\s+/);
      const href = attrOf(attrs, "href") ?? "";
      if (!rels.includes("stylesheet")) push(`forbidden <link rel="${attrOf(attrs, "rel") ?? ""}">`);
      else {
        const why = refViolation(dir, rel, href, "css");
        if (why || /^data:|^#/i.test(href.trim())) push(`confined resources: stylesheet ${why ?? `"${href}" is not a css/<sha>.css file`}`);
      }
    }
    for (const { name: an, value } of attrs) {
      if (value === null) continue;
      if (an.startsWith("on")) push(`forbidden active content: ${an} attribute`);
      if (an === "formaction") push("forbidden active content: formaction attribute");
      if (an === "srcdoc") push("forbidden active content: srcdoc attribute");
      // eslint-disable-next-line no-control-regex
      if (/^javascript:/i.test(decodeEntities(value).replace(/[\u0000-\u0020]/g, ""))) push("forbidden active content: javascript: URL");
      if (name === "link") continue; // handled above
      if (name === "a" && (an === "href" || an === "xlink:href")) {
        if (!value.trim().startsWith("#")) push(`forbidden active content: anchor href "${value}" not neutralized`);
        continue;
      }
      if (URL_ATTRS.has(an)) {
        const why = refViolation(dir, rel, value, "any");
        if (why) push(`confined resources: ${an} ${why}`);
      } else if (an === "srcset") {
        for (const u of srcsetUrls(value)) {
          const why = refViolation(dir, rel, u, "any");
          if (why) push(`confined resources: srcset ${why}`);
        }
      } else if (an === "style") {
        for (const u of cssUrls(value)) {
          const why = refViolation(dir, rel, u, "any");
          if (why) push(`confined resources: style ${why}`);
        }
      }
    }
  }
  if (csp === null) push("frame has no Content-Security-Policy meta");
  else {
    const d = cspDirectives(csp);
    const script = d.get("script-src") ?? d.get("default-src");
    if (script?.length !== 1 || script[0] !== "'none'") push("frame CSP is not script-free (script-src/default-src must be 'none')");
  }
  if (!noindex) push('frame lacks <meta name="robots" content="noindex">');
}

function checkCss(dir, rel, css, push) {
  if (/@import\b/i.test(css)) push("forbidden @import in stylesheet");
  if (/javascript:/i.test(css)) push("forbidden javascript: URL in stylesheet");
  for (const u of cssUrls(css)) {
    const why = refViolation(dir, rel, u, "any");
    if (why) push(`confined resources: url() ${why}`);
  }
}

/**
 * @param {{ dir: string, manifest?: FrameManifest, budgets?: Partial<FrameBudgets> }} a
 * @returns {string[]} violations, each prefixed with the offending file (`<rel>: …`)
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: flat rule list: one independent check per frame property (D11); each branch has its own test case
export function checkFrames({ dir, manifest, budgets }) {
  const limits = { ...DEFAULT_BUDGETS, ...budgets };
  const listed = Object.fromEntries(
    Object.entries(manifest?.files ?? {}).map(([rel, v]) => [rel, typeof v === "string" ? v : v?.sha256]),
  );
  const errors = [];

  const onDisk = new Map();
  for (const file of listFiles(dir)) {
    const rel = relative(dir, file).replace(/\\/g, "/");
    if (rel === "manifest.json" || rel.endsWith("/.gitkeep") || rel === ".gitkeep") continue;
    onDisk.set(rel, file);
  }

  for (const rel of Object.keys(listed)) {
    if (!onDisk.has(rel)) errors.push(`${rel}: listed in the frame manifest but missing`);
  }

  const sizes = new Map();
  for (const [rel, file] of onDisk) {
    const push = (msg) => {
      const line = `${rel}: ${msg}`;
      if (!errors.includes(line)) errors.push(line);
    };
    const buf = readFileSync(file);
    sizes.set(rel, buf.length);
    const isListed = Object.hasOwn(listed, rel);
    if (!isListed) push("file not listed in the frame manifest");
    if (isLfsPointer(buf)) {
      push("is a Git LFS pointer, not hydrated content (LFS not hydrated)");
      continue;
    }
    if (isListed) {
      const sha = createHash("sha256").update(buf).digest("hex");
      if (sha !== listed[rel]) push(`sha256 ${sha} differs from the frame manifest`);
    }
    if (!/\.(?:html|css|svg)$/i.test(rel)) continue;
    const text = buf.toString("utf8");
    for (const { id, re } of DENYLIST) {
      const m = re.exec(text);
      if (m) push(`denylist ${id} matched "${m[0].slice(0, 12)}${m[0].length > 12 ? "…" : ""}"`);
    }
    if (rel.endsWith(".html")) checkHtml(dir, rel, text, push);
    else if (rel.endsWith(".css")) checkCss(dir, rel, text, push);
    else if (/<script\b|\son[a-z]+\s*=|javascript:/i.test(text)) push("forbidden active content in SVG asset");
  }

  // Budgets (D11): per frame file, per walk (a target viewport), whole tree.
  for (const [rel, size] of sizes) {
    if (rel.endsWith(".html") && size > limits.frame) errors.push(`${rel}: ${size} bytes exceeds the per-frame budget of ${limits.frame}`);
  }
  for (const [target, viewports] of Object.entries(manifest?.targets ?? {})) {
    for (const [viewport, vp] of Object.entries(viewports ?? {})) {
      let sum = 0;
      for (const f of vp?.frames ?? []) for (const rel of Object.values(f?.files ?? {})) sum += sizes.get(rel) ?? 0;
      if (sum > limits.walk) errors.push(`${target}/${viewport}: walk is ${sum} bytes, exceeds the per-walk budget of ${limits.walk}`);
    }
  }
  let total = 0;
  for (const size of sizes.values()) total += size;
  if (total > limits.tree) errors.push(`frame tree: ${total} bytes exceeds the total budget of ${limits.tree}`);
  return errors;
}

export function main(argv = process.argv.slice(2)) {
  const arg = (name, fallback) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : fallback;
  };
  const dir = arg("dir", join(HERE, "..", "frames"));
  const manifestPath = arg("manifest", join(dir, "manifest.json"));
  let manifest = { files: {}, targets: {} };
  if (existsSync(manifestPath)) {
    try {
      manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
    } catch (e) {
      console.error(`check-frames: cannot read ${manifestPath}: ${e instanceof Error ? e.message : e}`);
      return 1;
    }
  }
  const errors = checkFrames({ dir, manifest });
  if (errors.length) {
    console.error(`check-frames: ${errors.length} violation(s):\n  ${errors.join("\n  ")}`);
    return 1;
  }
  console.log(`check-frames: ${Object.keys(manifest.files ?? {}).length} files OK`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(main());
