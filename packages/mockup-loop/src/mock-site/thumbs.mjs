// @ts-check
// Play-placeholder thumbnails for scripted panes (generic; any project using the mock site).
// A scripted pane loads nothing until Play is clicked; its placeholder shows a pre-rendered
// image of the FIRST state at the pane's final stage size, so Play never resizes the page.
//   mock-thumbs <mock-id> [--url U]   render every scripted pane of the mock, per concrete theme
// Files in <root>/node_modules/.vite-mock-site/thumbs/: `<name>.png` + `<name>.json`
//   { spec, theme, w, h, deps: [{ path, mtimeMs }] }, `<name>` = base64url(`<spec>|<theme>`).
// Current = every dep file exists with the recorded mtime, and theme + width match; a pane
// without a current thumbnail shows no image (page problem `NO THUMBNAIL <spec>`).
// See change: redesign-settings-ux-and-onboarding (design B6).

import * as fs from "node:fs";
import * as path from "node:path";
import { joinUrl } from "./base.mjs";
import { GENERATED_DIR } from "./env.mjs";

/** Thumbnail directory of a project. @param {string} root */
export const thumbDir = (root) => path.join(root, GENERATED_DIR, "thumbs");

/** File name (`^[A-Za-z0-9_-]+\.png$`) of a pane + concrete theme: unique per pair, never a traversal. @param {string} spec @param {string} theme */
export const thumbName = (spec, theme) => `${Buffer.from(`${spec}|${theme}`).toString("base64url")}.png`;

const NAME_RE = /^[A-Za-z0-9_-]+\.png$/;
const MAX_DEPS_BYTES = 8 * 1024 * 1024;

/**
 * Project files a page loaded, from its request URLs: base and query stripped, `/@fs/<abs>` and
 * `/<root-relative>` mapped to paths, `node_modules` (incl. the Vite deps cache) and Vite
 * internals (`/@id/`, `/@vite/`) dropped. `root` is the Vite root (the `mockups/` directory).
 * @param {string[]} urls @param {{ base: string, root: string }} o
 */
export function depsFromUrls(urls, o) {
  const base = o.base.endsWith("/") ? o.base : `${o.base}/`;
  /** @type {Set<string>} */
  const out = new Set();
  for (const raw of urls) {
    let p = raw.split(/[?#]/, 1)[0];
    if (/^[a-z]+:\/\//i.test(p)) { try { p = new URL(p).pathname; } catch { continue; } }
    if (!p.startsWith(base)) continue;
    p = p.slice(base.length - 1);
    try { p = decodeURIComponent(p); } catch { continue; }
    if (p.includes("/node_modules/") || /^\/@(id|vite)\//.test(p)) continue;
    const file = p.startsWith("/@fs/") ? `/${p.slice(5).replace(/^\/+/, "")}` : path.join(o.root, p);
    if (file.split(path.sep).includes("..")) continue;
    out.add(file);
  }
  return [...out];
}

/**
 * Resolve the `__mock/thumb/<name>` URL tail to a file in `dir`, or null (answer 404, read nothing):
 * query stripped, ONE decoded segment (a malformed `%` sequence is a 404), pattern-checked, no `..`,
 * inside `dir`, a regular file (no symlinks).
 * @param {string} dir @param {string} rawTail
 * @param {{ lstat?: (p: string) => { isFile(): boolean } | null }} [io]
 */
export function resolveThumbFile(dir, rawTail, io = {}) {
  const lstat = io.lstat ?? ((/** @type {string} */ p) => fs.lstatSync(p, { throwIfNoEntry: false }) ?? null);
  let name;
  try { name = decodeURIComponent(rawTail.split("?", 1)[0].replace(/^\/+/, "")); } catch { return null; }
  if (!NAME_RE.test(name) || name.includes("..")) return null;
  const file = path.resolve(dir, name);
  if (path.dirname(file) !== path.resolve(dir)) return null;
  try { return lstat(file)?.isFile() ? file : null; } catch { return null; }
}

/**
 * Connect middleware for `__mock/thumb/<name>`.
 * @param {() => string} dirOf
 * @param {{ lstat?: (p: string) => { isFile(): boolean } | null, createReadStream?: (p: string) => import("node:stream").Readable }} [io]
 */
export function thumbFileHandler(dirOf, io = {}) {
  return (/** @type {any} */ req, /** @type {any} */ res) => {
    const file = resolveThumbFile(dirOf(), String(req.url ?? ""), io);
    if (!file) { res.statusCode = 404; return res.end(); }
    res.statusCode = 200;
    res.setHeader("content-type", "image/png");
    res.setHeader("cache-control", "public, max-age=31536000, immutable");
    (io.createReadStream ?? fs.createReadStream)(file).pipe(res);
  };
}

/**
 * @typedef {{ spec: string, theme: string, w: number, h: number, name: string, v: number }} CurrentThumb
 * Current-only thumbnail index of one project: `get(mockId, widths)` -> `{ spec: { theme: { w, h, url } } }`.
 * The dependency check (one `stat` per recorded file) runs once per mock until `invalidate()` (the
 * watcher): a page open never starts a `stat` storm.
 * @param {{ dir: string, themes: string[], stat?: (p: string) => { mtimeMs: number } | null }} o
 */
export function createThumbIndex(o) {
  const stat = o.stat ?? ((/** @type {string} */ p) => fs.statSync(p, { throwIfNoEntry: false }) ?? null);
  /** @type {Map<string, CurrentThumb[]>} */
  const cache = new Map();
  // The generator writes under node_modules, which the Vite watcher ignores: a changed directory
  // (files are renamed into place) drops the cache too.
  let dirStamp = -1;
  const stamp = () => { try { return fs.statSync(o.dir).mtimeMs; } catch { return 0; } };
  /** @param {string} id @returns {CurrentThumb[]} */
  const scan = (id) => {
    /** @type {CurrentThumb[]} */
    const out = [];
    /** @type {Map<string, { mtimeMs: number } | null>} one stat per file per scan (panes share their deps) */
    const seen = new Map();
    const statOnce = (/** @type {string} */ p) => { if (!seen.has(p)) seen.set(p, stat(p)); return seen.get(p) ?? null; };
    let names = [];
    try { names = fs.readdirSync(o.dir); } catch { return out; }
    for (const f of names) {
      if (!f.endsWith(".json")) continue;
      try {
        const file = path.join(o.dir, f);
        if (fs.statSync(file).size > MAX_DEPS_BYTES) continue;
        const t = JSON.parse(fs.readFileSync(file, "utf8"));
        const name = `${f.slice(0, -5)}.png`;
        if (typeof t.spec !== "string" || t.spec.split("/")[0] !== id || thumbName(t.spec, String(t.theme)) !== name) continue;
        if (!o.themes.includes(t.theme) || !(t.w > 0) || !(t.h > 0) || !Array.isArray(t.deps)) continue;
        if (!fs.existsSync(path.join(o.dir, name))) continue;
        let v = 0;
        let ok = true;
        for (const d of t.deps) {
          const s = typeof d?.path === "string" ? statOnce(d.path) : null;
          if (!s || s.mtimeMs !== d.mtimeMs) { ok = false; break; }
          v = Math.max(v, Math.floor(s.mtimeMs));
        }
        if (ok) out.push({ spec: t.spec, theme: t.theme, w: t.w, h: t.h, name, v });
      } catch { /* skip malformed */ }
    }
    return out;
  };
  return {
    /** @param {string} id @param {Record<string, number>} [widths] spec -> layout width; a mismatching thumbnail is not listed */
    get(id, widths) {
      const st = stamp();
      if (st !== dirStamp) { cache.clear(); dirStamp = st; }
      let all = cache.get(id);
      if (!all) cache.set(id, (all = scan(id)));
      /** @type {Record<string, Record<string, { w: number, h: number, url: string }>>} */
      const out = {};
      for (const t of all) {
        if (widths && widths[t.spec] !== t.w) continue;
        (out[t.spec] ??= {})[t.theme] = { w: t.w, h: t.h, url: `__mock/thumb/${t.name}?v=${t.v}` };
      }
      return out;
    },
    invalidate() { cache.clear(); },
  };
}

/** Wait for the pane's `__mkThumb` inside the harness frame. @param {any} page @param {number} ms */
async function waitThumb(page, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const t = await page.evaluate(() => {
      try { return /** @type {any} */ (document.getElementById("mk-thumb-frame"))?.contentWindow?.__mkThumb ?? null; } catch { return null; }
    });
    if (t?.h > 0) return t;
    if (Date.now() > end) return null;
    await new Promise((r) => setTimeout(r, 200));
  }
}

const MAX_RUNS = 4;

/** Rename into place (a half-written file is never read; the directory mtime moves). @param {string} file @param {string | Buffer} data */
function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

/**
 * One pane at one concrete theme, rendered in the SAME harness as the live pane: an iframe of the
 * pane's width and height h (start 240) inside the shell, `?pane=<spec>&mkThumb=1`; its `__mkThumb`
 * height becomes the next iframe height until two runs agree (max 4). Returns the frame screenshot.
 * @param {any} page @param {string} spec @param {number} w
 * @returns {Promise<{ h: number, png: Buffer } | null>}
 */
async function renderPane(page, spec, w) {
  const load = async (/** @type {number} */ h) => {
    await page.setViewportSize({ width: Math.max(w, 400), height: Math.max(h, 600) });
    await page.evaluate(({ src, w: fw, h: fh }) => {
      document.getElementById("mk-thumb-frame")?.remove();
      const f = document.createElement("iframe");
      f.id = "mk-thumb-frame";
      f.src = src;
      f.style.cssText = `position:fixed;left:0;top:0;width:${fw}px;height:${fh}px;border:0;margin:0;z-index:2147483647;background:#fff;max-width:none`;
      document.body.append(f);
    }, { src: `?pane=${encodeURIComponent(spec)}&mkThumb=1`, w, h });
    return waitThumb(page, 30_000);
  };
  let h = 240;
  for (let i = 0; i < MAX_RUNS; i++) {
    const t = await load(h);
    if (!t) return null;
    const next = Math.ceil(t.h);
    if (next === h) return { h, png: await shot(page) };
    h = next;
  }
  // not settled after MAX_RUNS: take the last measured height
  if (!(await load(h))) return null;
  return { h, png: await shot(page) };
}

/** @param {any} page @returns {Promise<Buffer>} */
async function shot(page) {
  await page.waitForTimeout(300);
  return page.locator("#mk-thumb-frame").screenshot();
}

/**
 * Render every scripted pane of mock `id` for every concrete theme, from a RUNNING site. Pane specs +
 * widths come from the shown section's `data-mk-thumbs` (`[[spec, width], ...]`), concrete theme ids
 * from `data-mk-themes`. Writes `.png` + `.json` (with the recorded `deps`) only for panes that rendered.
 * @param {{ id: string, url: string, root: string, browser: any, sectionMs?: number }} o
 * @returns {Promise<string[]>} one line per pane + theme; a failure line starts with `warning:`
 */
export async function makeThumbs(o) {
  const shell = await o.browser.newPage();
  await shell.goto(joinUrl(o.url, `#${o.id}`));
  const sectionMs = o.sectionMs ?? 90_000;
  const sec = await shell.waitForSelector(`section[data-mk-locate-checked="${o.id}"][data-mk-thumbs]`, { timeout: sectionMs }).catch(() => null);
  if (!sec) { await shell.close(); return [`warning: ${o.id}: the site did not render the mock within ${Math.round(sectionMs / 1000)} s`]; }
  /** @type {[string, number][]} */
  const panes = JSON.parse((await sec.getAttribute("data-mk-thumbs")) || "[]");
  /** @type {string[]} */
  const themes = JSON.parse((await sec.getAttribute("data-mk-themes")) || "[]");
  await shell.close();
  if (!panes.length) return [`${o.id}: no scripted panes`];
  const dir = thumbDir(o.root);
  fs.mkdirSync(dir, { recursive: true });
  const base = new URL(o.url).pathname;
  const viteRoot = path.join(o.root, "mockups");
  const lines = [];
  for (const [spec, w] of panes) {
    for (const theme of themes) {
      const page = await o.browser.newPage({ viewport: { width: Math.max(w, 400), height: 900 } });
      /** @type {string[]} */
      const urls = [];
      try {
        page.on("request", (/** @type {any} */ r) => urls.push(r.url()));
        // Theme stored first (the panes read it), Highlights off: rings never draw into the image.
        await page.addInitScript(([t]) => { localStorage.setItem("mk-theme", t); localStorage.setItem("mk-rings", "off"); }, [theme]);
        await page.goto(joinUrl(o.url, `#${o.id}`));
        const r = await renderPane(page, spec, w);
        if (!r) { lines.push(`warning: ${spec} (${theme}): no thumbnail (timed out)`); continue; }
        const deps = depsFromUrls(urls, { base, root: viteRoot }).flatMap((p) => {
          const s = fs.statSync(p, { throwIfNoEntry: false });
          return s?.isFile() ? [{ path: p, mtimeMs: s.mtimeMs }] : [];
        });
        const name = thumbName(spec, theme);
        writeAtomic(path.join(dir, name), r.png);
        writeAtomic(path.join(dir, `${name.slice(0, -4)}.json`), JSON.stringify({ spec, theme, w, h: r.h, deps }));
        lines.push(`${spec} (${theme}): ${w}x${r.h}`);
      } catch (e) {
        lines.push(`warning: ${spec} (${theme}): ${String(/** @type {Error} */ (e)?.message ?? e).split("\n")[0]}`);
      } finally {
        await page.close();
      }
    }
  }
  return lines;
}
