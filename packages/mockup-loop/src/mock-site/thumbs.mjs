// @ts-check
// Play-placeholder thumbnails for scripted panes (generic; any project using the mock site).
// A scripted pane loads nothing until Play is clicked; its placeholder shows a pre-rendered
// image of the FIRST state at the pane's final stage size, so Play never resizes the page.
//   mock-thumbs <mock-id> [--url U]   render every scripted pane of the mock (`?pane=<spec>&mkThumb=1`)
// Files: <root>/node_modules/.vite-mock-site/thumbs/<file>.png + <file>.json `{ spec, w, h, v }`;
// `v` = mock.tsx content hash, so an edited mock's thumbnails are ignored until regenerated.
// See change: redesign-settings-ux-and-onboarding (mock player gate).

import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { joinUrl } from "./base.mjs";
import { GENERATED_DIR } from "./env.mjs";

/** Thumbnail directory of a project. @param {string} root */
export const thumbDir = (root) => path.join(root, GENERATED_DIR, "thumbs");

/** File stem of a pane spec: `/` -> `~`, anything outside [A-Za-z0-9._~-] dropped (no traversal). @param {string} spec */
export const thumbFile = (spec) => spec.replace(/\//g, "~").replace(/[^A-Za-z0-9._~-]/g, "");

/** Version of a mock: short hash of its mock.tsx. @param {string} file */
export const mockVersion = (file) => {
  try { return crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 12); } catch { return ""; }
};

/**
 * Every stored thumbnail: spec -> `{ w, h, v, file }`. Malformed files are skipped.
 * @param {string} root @returns {Record<string, { w: number, h: number, v: string, file: string }>}
 */
export function readThumbs(root) {
  /** @type {Record<string, { w: number, h: number, v: string, file: string }>} */
  const out = {};
  const dir = thumbDir(root);
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    try {
      const t = JSON.parse(fs.readFileSync(path.join(dir, name), "utf8"));
      const file = name.slice(0, -5);
      if (typeof t.spec === "string" && thumbFile(t.spec) === file && t.w > 0 && t.h > 0 && fs.existsSync(path.join(dir, `${file}.png`))) {
        out[t.spec] = { w: t.w, h: t.h, v: String(t.v ?? ""), file };
      }
    } catch { /* skip malformed */ }
  }
  return out;
}

/** Wait for the pane's `__mkThumb`. @param {any} page @param {number} ms */
async function waitThumb(page, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const t = await page.evaluate(() => /** @type {any} */ (window).__mkThumb ?? null);
    if (t?.h > 0) return t;
    if (Date.now() > end) return null;
    await new Promise((r) => setTimeout(r, 200));
  }
}

/**
 * Render every scripted pane of mock `id` from a RUNNING site. Pane specs + widths come from the
 * shown section's `data-mk-thumbs` (`[[spec, width], ...]`); the version from `__mock/thumbs`.
 * @param {{ id: string, url: string, root: string, browser: any }} o
 * @returns {Promise<string[]>} one line per pane
 */
export async function makeThumbs(o) {
  const meta = await fetch(joinUrl(o.url, "__mock/thumbs")).then((r) => r.json()).catch(() => null);
  const v = meta?.versions?.[o.id];
  if (!v) return [`${o.id}: unknown mock (no version from ${o.url})`];
  const shell = await o.browser.newPage();
  await shell.goto(joinUrl(o.url, `#${o.id}`));
  const sec = await shell.waitForSelector(`section[data-mk-locate-checked="${o.id}"][data-mk-thumbs]`, { timeout: 90_000 }).catch(() => null);
  /** @type {[string, number][]} */
  const panes = sec ? JSON.parse((await sec.getAttribute("data-mk-thumbs")) || "[]") : [];
  await shell.close();
  if (!sec) return [`${o.id}: the site did not render the mock within 90 s`];
  const dir = thumbDir(o.root);
  fs.mkdirSync(dir, { recursive: true });
  const lines = [];
  for (const [spec, w] of panes) {
    const page = await o.browser.newPage({ viewport: { width: w, height: 4000 } });
    try {
      const target = joinUrl(o.url, `?pane=${encodeURIComponent(spec)}&mkThumb=1`);
      // The live pane measures inside a frame of the thumbnail's height: re-measure at that
      // height until it is stable, so Play lands on exactly this size.
      let h = 0;
      for (let i = 0; i < 4; i++) {
        if (i > 0) await page.setViewportSize({ width: w, height: h });
        await page.goto(target);
        const t = await waitThumb(page, 30_000);
        if (!t) break;
        const next = Math.ceil(t.h);
        if (next === h) break;
        h = next;
      }
      if (!h) { lines.push(`${spec}: no thumbnail (timed out)`); continue; }
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(300);
      const file = thumbFile(spec);
      await page.screenshot({ path: path.join(dir, `${file}.png`), clip: { x: 0, y: 0, width: w, height: h } });
      fs.writeFileSync(path.join(dir, `${file}.json`), JSON.stringify({ spec, w, h, v }));
      lines.push(`${spec}: ${w}x${h}`);
    } finally {
      await page.close();
    }
  }
  return lines.length ? lines : [`${o.id}: no scripted panes`];
}
