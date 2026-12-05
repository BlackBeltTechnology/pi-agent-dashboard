// @ts-check
// Headless runs of a scripted frame against a RUNNING mock site:
//   mock-check <ref> [--loops N] [--url U]   N loops (default 3), exit 1 on any failed loop
//   mock-check <mock-id> [--loops N]         Locate problems (exit 1), then the Locate pane(s) and every
//                                            scripted frame, N loops each; unknown id -> exit 2
//   mock-video <ref> [--out F] [--url U]     record one loop to .webm (default: project build cache)
//   mock-thumbs <mock-id> [--url U]          Play-placeholder thumbnails (thumbs.mjs); a passing
//                                            `mock-check <mock-id>` also refreshes them (180 s budget;
//                                            a failed one is a warning naming the pane; `--no-thumbs`
//                                            skips, `--strict-thumbs` makes a failure exit 1)
// The pane page (`?pane=<id>/<frame>/<side>&mkLoops=N`) runs the script and
// publishes `window.__mkHealth = { completed, failed, errors }`.
// See change: add-mock-site-exact-env (design D4, D7), add-mock-locate-frame (D8).

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { joinUrl } from "./base.mjs";
import { launchChromium } from "./browser.mjs";
import { GENERATED_DIR } from "./env.mjs";
import { parseRef } from "./refs.mjs";
import { makeThumbs } from "./thumbs.mjs";

export const DEFAULT_LOOPS = 3;
const DEFAULT_URL = "http://localhost:5299";
const STEP_BUDGET_MS = 60_000;
/** Total time `mock-check <mock-id>` spends on thumbnails. */
export const THUMB_BUDGET_MS = 180_000;

/**
 * @param {string[]} argv
 * @returns {{ ok: true, ref: string, loops: number, url: string, out?: string, noThumbs: boolean, strictThumbs: boolean } | { ok: false, error: string }}
 */
function parseArgs(argv) {
  /** @type {string[]} */
  const pos = [];
  let loops = DEFAULT_LOOPS, url = DEFAULT_URL, out, noThumbs = false, strictThumbs = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--loops") { loops = Number(argv[++i]); if (!Number.isInteger(loops) || loops < 1) return { ok: false, error: "--loops must be a positive integer" }; }
    else if (a === "--url") url = String(argv[++i] ?? "").replace(/\/+$/, "");
    else if (a === "--out") out = argv[++i];
    else if (a === "--no-thumbs") noThumbs = true;
    else if (a === "--strict-thumbs") strictThumbs = true;
    else pos.push(a);
  }
  if (!pos[0]) return { ok: false, error: "missing <ref> (#<id>[/<frame>[/<side>]])" };
  return { ok: true, ref: pos[0], loops, url, noThumbs, strictThumbs, ...(out ? { out } : {}) };
}

/** `<id>/<frame>/<side>` of a frame ref (side defaults to proposed). @param {string} ref */
function paneSpec(ref) {
  const r = parseRef(ref);
  if (!r.frame) throw new Error(`ref needs a frame: ${ref} (want #<id>/<frame>[/<side>])`);
  return `${r.id}/${r.frame}/${r.side ?? "proposed"}`;
}

/** @param {{ completed: number, failed: number, errors?: string[], loopMs?: number[] }} h */
const summary = (h) => {
  const mean = h.loopMs?.length ? `, mean ${Math.round(h.loopMs.reduce((a, b) => a + b, 0) / h.loopMs.length)} ms` : "";
  return [`completed ${h.completed}, failed ${h.failed}${mean}`, ...(h.errors ?? []).map((e) => `  ${e}`)].join("\n");
};

/**
 * @typedef {{ checked: string | null, problems: string[], panes: string[] }} MockPage
 * What the site shows for `#<id>`: the shown mock section's id, its Locate problems, and its
 * runnable pane specs (`data-mk-locate-checked`, `data-mk-locate-problems`, `data-mk-panes`).
 * @param {string} url @param {string} id @returns {Promise<MockPage>}
 */
async function inspectMock(url, id) {
  await assertSite(url);
  const { browser } = await launchChromium(await chromium());
  try {
    const page = await browser.newPage();
    await page.goto(joinUrl(url, `#${id}`));
    const sec = await page.waitForSelector("section[data-mk-locate-checked]", { timeout: 30_000 }).catch(() => null);
    if (!sec) return { checked: null, problems: [], panes: [] };
    const attr = async (/** @type {string} */ n) => String((await sec.getAttribute(n)) ?? "");
    const split = (/** @type {string} */ v, /** @type {RegExp} */ re) => v.split(re).filter(Boolean);
    return { checked: await attr("data-mk-locate-checked"), problems: split(await attr("data-mk-locate-problems"), /,/), panes: split(await attr("data-mk-panes"), /\s+/) };
  } finally {
    await browser.close();
  }
}

/** Default video file: the project's build cache, never a mock dir. @param {string} root @param {string} spec @param {string} [out] */
export function videoPath(root, spec, out) {
  if (out) return path.resolve(out);
  return path.join(root, GENERATED_DIR, "videos", `${spec.replace(/\//g, "-")}.webm`);
}

/** @param {string} url */
async function assertSite(url) {
  const r = await fetch(joinUrl(url, "__mock/decisions")).then((x) => x.json()).catch(() => null);
  if (!r?.mockSite) throw new Error(`no mock site at ${url}; start it (serve_mock_site, or npm run mocks) or pass --url`);
}

/** @param {any} page @param {number} loops */
async function waitHealth(page, loops) {
  const deadline = Date.now() + STEP_BUDGET_MS * loops;
  for (;;) {
    const h = await page.evaluate(() => /** @type {any} */ (window).__mkHealth ?? null);
    if (h?.error) return { completed: 0, failed: loops, errors: [h.error] };
    if (h && h.completed + h.failed >= loops) return h;
    if (Date.now() > deadline) return { completed: h?.completed ?? 0, failed: loops - (h?.completed ?? 0), errors: [...(h?.errors ?? []), "timed out"] };
    await new Promise((r) => setTimeout(r, 200));
  }
}

async function chromium() {
  const spec = "playwright";
  const pw = await import(spec).catch(() => null);
  if (!pw?.chromium) throw new Error("playwright not installed: npm i -D playwright && npx playwright install chromium");
  return pw.chromium;
}

/**
 * @param {{ spec: string, loops: number, url: string }} o
 * @param {{ open?: (url: string) => Promise<{ health: any, close: () => Promise<void> }> }} [deps]
 */
async function runCheck(o, deps = {}) {
  const target = joinUrl(o.url, `?pane=${encodeURIComponent(o.spec)}&mkLoops=${o.loops}&mkFast=1`);
  if (deps.open) { const r = await deps.open(target); await r.close(); return r.health; }
  await assertSite(o.url);
  const { browser } = await launchChromium(await chromium());
  try {
    const page = await browser.newPage();
    await page.goto(target);
    return await waitHealth(page, o.loops);
  } finally {
    await browser.close();
  }
}

/**
 * `mock-check <mock-id>`: Locate problems first (exit 1, nothing run), then every pane N loops.
 * @param {{ id: string, loops: number, url: string }} o
 * @param {{ open?: (url: string) => Promise<{ health: any, close: () => Promise<void> }>, inspect?: (url: string, id: string) => Promise<MockPage> }} deps
 * @returns {Promise<{ code: number, out: string }>}
 */
async function checkMock(o, deps) {
  const page = await (deps.inspect ?? inspectMock)(o.url, o.id);
  if (page.checked !== o.id) return { code: 2, out: `unknown mock ${o.id}` };
  if (page.problems.length) return { code: 1, out: page.problems.map((p) => `${p} ${o.id}`).join("\n") };
  const lines = [];
  let failed = false;
  for (const spec of page.panes) {
    const h = await runCheck({ spec, loops: o.loops, url: o.url }, deps);
    failed ||= h.failed > 0;
    lines.push(`${spec}: ${summary(h)}`);
  }
  return { code: failed ? 1 : 0, out: lines.join("\n") || `${o.id}: no scripted panes` };
}

/**
 * `mock-check <mock-id>` path: null when the ref names a frame (the frame path runs instead).
 * @param {{ ref: string, loops: number, url: string }} a @param {Parameters<typeof checkMock>[1]} deps
 * @returns {Promise<{ code: number, out: string } | null>}
 */
async function checkBareId(a, deps) {
  let r;
  try { r = parseRef(a.ref); } catch (e) { return { code: 2, out: String(/** @type {Error} */ (e).message) }; }
  if (r.frame !== undefined) return null;
  try { return await checkMock({ id: r.id, loops: a.loops, url: a.url }, deps); }
  catch (e) { return { code: 1, out: String(/** @type {Error} */ (e).message).split("\n")[0] }; }
}

/** `mock-thumbs <mock-id>`. @param {{ id: string, url: string, root: string }} o */
async function runThumbs(o) {
  await assertSite(o.url);
  const { browser } = await launchChromium(await chromium());
  try { return await makeThumbs({ ...o, browser }); } finally { await browser.close(); }
}

/** @param {{ spec: string, url: string, out: string }} o */
async function runVideo(o) {
  await assertSite(o.url);
  const { browser } = await launchChromium(await chromium());
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mock-video-"));
  try {
    const ctx = await browser.newContext({ recordVideo: { dir } });
    const page = await ctx.newPage();
    await page.goto(joinUrl(o.url, `?pane=${encodeURIComponent(o.spec)}&mkLoops=1`));
    const h = await waitHealth(page, 1);
    await page.close();
    fs.mkdirSync(path.dirname(o.out), { recursive: true });
    await page.video()?.saveAs(o.out);
    await ctx.close();
    return h;
  } finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Thumbnails after a passing `mock-check <mock-id>`: lines appended; a failure is a warning naming the pane
 * (exit unchanged) and fatal only with `--strict-thumbs`. The phase ends within THUMB_BUDGET_MS.
 * @param {{ code: number, out: string }} r @param {(id: string) => Promise<string>} run @param {string} id @param {boolean} strict
 */
async function addThumbs(r, run, id, strict) {
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const budget = new Promise((res) => { timer = setTimeout(() => res(`warning: thumbnails did not finish within ${THUMB_BUDGET_MS / 1000} s`), THUMB_BUDGET_MS); });
  let text;
  try { text = await Promise.race([run(id), budget]); } catch (e) { text = `warning: thumbnails failed: ${String(/** @type {Error} */ (e).message).split("\n")[0]}`; } finally { clearTimeout(timer); }
  const bad = String(text).split("\n").filter((l) => l.startsWith("warning:"));
  return { code: strict && bad.length ? 1 : r.code, out: `${r.out}\nthumbnails:\n${text}` };
}

/**
 * @param {"check"|"video"|"thumbs"} kind @param {string[]} argv @param {string} cwd
 * @param {{ open?: (url: string) => Promise<{ health: any, close: () => Promise<void> }>, inspect?: (url: string, id: string) => Promise<MockPage>, thumbs?: (id: string) => Promise<string> }} [deps]
 * @returns {Promise<{ code: number, out: string }>}
 */
export async function main(kind, argv, cwd = process.cwd(), deps = {}) {
  const a = parseArgs(argv);
  const usage = kind === "check" ? "usage: mock-check <mock-id | ref> [--loops N] [--url U] [--no-thumbs] [--strict-thumbs]" : kind === "thumbs" ? "usage: mock-thumbs <mock-id> [--url U]" : "usage: mock-video <ref> [--out file.webm] [--url U]";
  if (!a.ok) return { code: 2, out: `${a.error}\n${usage}` };
  const thumbs = deps.thumbs ?? (async (/** @type {string} */ id) => {
    const { findProjectRoot } = await import("./cli.mjs");
    return (await runThumbs({ id, url: a.url, root: findProjectRoot(cwd) })).join("\n");
  });
  if (kind === "thumbs") {
    try {
      const out = await thumbs(parseRef(a.ref).id);
      return { code: out.split("\n").some((l) => l.startsWith("warning:")) ? 1 : 0, out };
    } catch (e) { return { code: 1, out: String(/** @type {Error} */ (e).message).split("\n")[0] }; }
  }
  if (kind === "check") {
    const byId = await checkBareId(a, deps);
    // A passing mock check renders its Play thumbnails (never with injected pane deps unless `thumbs` is injected too).
    if (byId?.code === 0 && !a.noThumbs && (deps.thumbs || (!deps.open && !deps.inspect))) return addThumbs(byId, thumbs, parseRef(a.ref).id, a.strictThumbs);
    if (byId) return byId;
  }
  let spec;
  try { spec = paneSpec(a.ref); } catch (e) { return { code: 2, out: String(/** @type {Error} */ (e).message) }; }
  try {
    if (kind === "check") {
      const h = await runCheck({ spec, loops: a.loops, url: a.url }, deps);
      return { code: h.failed > 0 ? 1 : 0, out: `${spec}: ${summary(h)}` };
    }
    const { findProjectRoot } = await import("./cli.mjs");
    const out = videoPath(findProjectRoot(cwd), spec, a.out && path.resolve(cwd, a.out));
    const h = await runVideo({ spec, url: a.url, out });
    return { code: h.failed > 0 ? 1 : 0, out: `${h.failed > 0 ? "loop failed" : "video"}: ${out}\n${summary(h)}` };
  } catch (e) {
    return { code: 1, out: String(/** @type {Error} */ (e).message).split("\n")[0] };
  }
}
