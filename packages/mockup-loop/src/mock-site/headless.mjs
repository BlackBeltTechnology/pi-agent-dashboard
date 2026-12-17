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
// `mock-check <mock-id>` also measures load: the page and every isolated pane document against the
// budget (requests + ms, warm), written to the per-root cache `node_modules/.vite-mock-site/<rootId>/load/<id>.json`; a closed (decided) mock is refused
// by check / thumbs / video.
// See change: add-mock-site-exact-env (design D4, D7), add-mock-locate-frame (D8), mock-site-load-budget (D4).

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { joinUrl } from "./base.mjs";
import { launchChromium } from "./browser.mjs";
import { readDecisions } from "./decisions.mjs";
import { discoverMocks } from "./discover.mjs";
import { GENERATED_DIR, importProjectVite, loadOptions, optionsFile } from "./env.mjs";
import { hashMockDir, writeLoadRecord } from "./load-record.mjs";
import { budgetOf } from "./options.mjs";
import { parseRef } from "./refs.mjs";
import { makeThumbs } from "./thumbs.mjs";

export const DEFAULT_LOOPS = 3;
const DEFAULT_URL = "http://localhost:5299";
const STEP_BUDGET_MS = 60_000;
/** Total time `mock-check <mock-id>` spends on thumbnails. */
const THUMB_BUDGET_MS = 180_000;
/** A document is loaded once nothing new was requested for this long. */
const QUIET_MS = 1000;
const LOAD_TIMEOUT_MS = 60_000;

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
 * @typedef {{ checked: string | null, problems: string[], panes: string[], isoPanes?: string[] }} MockPage
 * What the site shows for `#<id>`: the shown mock section's id, its Locate problems, its
 * runnable pane specs and every isolated pane spec (`data-mk-locate-checked`,
 * `data-mk-locate-problems`, `data-mk-panes`, `data-mk-iso-panes`).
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
    return { checked: await attr("data-mk-locate-checked"), problems: split(await attr("data-mk-locate-problems"), /,/), panes: split(await attr("data-mk-panes"), /\s+/), isoPanes: split(await attr("data-mk-iso-panes"), /\s+/) };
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
    const h = await waitHealth(page, o.loops);
    // A part that failed to render fails the pane even when the script never needed it (design D3).
    /** @type {string[]} */
    const parts = await page.evaluate(() => Array.from(document.querySelectorAll("[data-mk-part-error]"), (e) =>
      `part failed to render #${e.getAttribute("data-mk-part-error") ?? ""}: ${(e.querySelector(".mk-pe-msg")?.textContent ?? "").split("\n")[0]}`));
    return parts.length ? { ...h, failed: Math.max(h.failed, 1), errors: [...(h.errors ?? []), ...parts] } : h;
  } finally {
    await browser.close();
  }
}

/**
 * `mock-check <mock-id>`: Locate problems first (exit 1, nothing run), then every pane N loops.
 * `page` is returned when the site showed the mock (the load phase measures its documents).
 * @param {{ id: string, loops: number, url: string }} o
 * @param {{ open?: (url: string) => Promise<{ health: any, close: () => Promise<void> }>, inspect?: (url: string, id: string) => Promise<MockPage> }} deps
 * @returns {Promise<{ code: number, out: string, page?: MockPage, partErrors?: string[] }>}
 */
async function checkMock(o, deps) {
  const page = await (deps.inspect ?? inspectMock)(o.url, o.id);
  if (page.checked !== o.id) return { code: 2, out: `unknown mock ${o.id}` };
  if (page.problems.length) return { code: 1, out: page.problems.map((p) => `${p} ${o.id}`).join("\n"), page };
  const lines = [];
  /** @type {string[]} */
  const partErrors = [];
  let failed = false;
  for (const spec of page.panes) {
    const h = await runCheck({ spec, loops: o.loops, url: o.url }, deps);
    failed ||= h.failed > 0;
    partErrors.push(...(h.errors ?? []).filter((/** @type {string} */ e) => e.startsWith("part failed to render")));
    lines.push(`${spec}: ${summary(h)}`);
  }
  return { code: failed ? 1 : 0, out: lines.join("\n") || `${o.id}: no scripted panes`, page, partErrors };
}

/** @typedef {{ ref: string, message: string }} PartError */
/** @typedef {(url: string, doc: string) => Promise<{ requests: number, ms: number, partErrors?: PartError[] }>} Measure */

/** The URL of a measured document: `<id>` = the mock page, else a pane spec (at rest: no `mkLoops`). @param {string} url @param {string} doc */
const docUrl = (url, doc) => joinUrl(url, doc.includes("/") ? `?pane=${encodeURIComponent(doc)}` : `#${doc}`);

/**
 * One document in a fresh context: HTTP requests of its own frame (not its iframes', no WebSocket) and ms from navigation to
 * the start of its last request, read after QUIET_MS without a new request.
 * @param {any} browser @param {string} target
 */
async function measureOnce(browser, target) {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    let requests = 0, last = Date.now();
    const t0 = Date.now();
    page.on("request", (/** @type {any} */ r) => {
      if (r.frame() !== page.mainFrame() || !/^https?:/.test(r.url())) return;
      requests++;
      last = Date.now();
    });
    await page.goto(target);
    while (Date.now() - last < QUIET_MS) {
      if (Date.now() - t0 > LOAD_TIMEOUT_MS) throw new Error(`no ${QUIET_MS} ms without a request within ${LOAD_TIMEOUT_MS / 1000} s`);
      await new Promise((r) => setTimeout(r, 100));
    }
    // Parts that failed to render show an in-place error panel (change: fix-mock-site-stability, D3).
    /** @type {PartError[]} */
    const partErrors = await page.evaluate(() => Array.from(document.querySelectorAll("[data-mk-part-error]"), (e) => ({
      ref: e.getAttribute("data-mk-part-error") ?? "", message: (e.querySelector(".mk-pe-msg")?.textContent ?? "").split("\n")[0] })));
    return { requests, ms: last - t0, partErrors };
  } finally {
    await ctx.close();
  }
}

/** Real measurement: one warm-up load on the server, then the counted load in a fresh context. @param {any} browser @returns {Measure} */
const browserMeasure = (browser) => async (url, doc) => {
  await measureOnce(browser, docUrl(url, doc));
  return measureOnce(browser, docUrl(url, doc));
};

/** The project's load budget (options file, else the default); throws naming `budget` on a bad shape. @param {string} root */
async function readBudget(root) {
  if (!optionsFile(root)) return budgetOf({});
  const o = await loadOptions(root, await importProjectVite(root));
  if (!o.ok) throw new Error(o.error);
  return budgetOf(o.options);
}

/**
 * Load phase of `mock-check <mock-id>`: the page and every isolated pane document against the budget, then the cached load record.
 * A failed measurement writes nothing (exit 1 naming the document).
 * Part errors already seen in scripted panes (`partErrors`) fail the record too.
 * @param {{ id: string, url: string, root: string, isoPanes: string[], partErrors?: string[] }} o @param {Measure | undefined} measure
 * @returns {Promise<{ code: number, out: string }>}
 */
async function loadPhase(o, measure) {
  const mock = discoverMocks(o.root).mocks.find((m) => m.id === o.id);
  if (!mock) return { code: 1, out: `load: mock dir of ${o.id} not found under ${o.root}` };
  let budget;
  try { budget = await readBudget(o.root); } catch (e) { return { code: 1, out: `load: ${String(/** @type {Error} */ (e).message).split("\n")[0]}` }; }
  /** @type {{ doc: string, requests: number, ms: number, pass: boolean }[]} */
  const documents = [];
  /** @type {string[]} */
  const failedParts = [...(o.partErrors ?? [])];
  const docs = [o.id, ...o.isoPanes];
  // The record must describe the revision that was measured: an edit during the run writes nothing.
  const measured = hashMockDir(mock.dir).hash;
  /** @type {any} */
  let browser = null;
  try {
    if (!measure) {
      try { browser = (await launchChromium(await chromium())).browser; } catch (e) { return { code: 1, out: `load: ${String(/** @type {Error} */ (e).message).split("\n")[0]}` }; }
      measure = browserMeasure(browser);
    }
    for (const doc of docs) {
      let m;
      try { m = await measure(o.url, doc); } catch (e) { return { code: 1, out: `load: ${doc}: measurement failed: ${String(/** @type {Error} */ (e).message).split("\n")[0]}` }; }
      documents.push({ doc, requests: m.requests, ms: m.ms, pass: m.requests <= budget.requests && m.ms <= budget.ms });
      for (const e of m.partErrors ?? []) failedParts.push(`part failed to render #${e.ref}: ${e.message}`);
    }
  } finally {
    await browser?.close();
  }
  if (hashMockDir(mock.dir).hash !== measured) return { code: 1, out: `load: ${o.id} changed during the check; nothing written, re-run mock-check ${o.id}` };
  // A part that failed to render fails the record too: `mock-decide accept` reads its `pass`.
  const pass = documents.every((d) => d.pass) && !failedParts.length;
  const lines = documents.map((d) => `${d.doc}: ${d.requests} requests${d.requests > budget.requests ? ` > ${budget.requests}` : ""}, ${d.ms} ms${d.ms > budget.ms ? ` > ${budget.ms}` : ""}`);
  try { writeLoadRecord(o.root, o.id, mock.dir, { budget, documents, pass }); } catch (e) { return { code: 1, out: `load: cannot write load record for ${o.id}: ${String(/** @type {Error} */ (e).message).split("\n")[0]}` }; }
  const parts = failedParts.length ? `\n${failedParts.join("\n")}` : "";
  const over = !documents.every((d) => d.pass);
  return { code: pass ? 0 : 1, out: `load (budget ${budget.requests} requests / ${budget.ms} ms per document):\n${lines.join("\n")}${over ? `\nload over budget: slim the mock, then re-run mock-check ${o.id}` : ""}${parts}` };
}

/**
 * A closed (decided) mock is refused by check / thumbs / video: one line, nothing run or written.
 * @param {string} root @param {string} id @returns {string | null}
 */
function closedRefusal(root, id) {
  const mock = discoverMocks(root).mocks.find((m) => m.id === id);
  const d = mock && readDecisions([mock]).decisions[id];
  return d ? `${id} is closed (${d.status}); reopen it first: mock-decide reopen ${id}` : null;
}

/**
 * `mock-check <mock-id>` path: null when the ref names a frame (the frame path runs instead).
 * @param {{ ref: string, loops: number, url: string }} a @param {Parameters<typeof checkMock>[1]} deps
 * @returns {Promise<{ code: number, out: string, page?: MockPage } | null>}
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
 * @param {{ open?: (url: string) => Promise<{ health: any, close: () => Promise<void> }>, inspect?: (url: string, id: string) => Promise<MockPage>, thumbs?: (id: string) => Promise<string>, measure?: Measure }} [deps]
 * @returns {Promise<{ code: number, out: string }>}
 */
export async function main(kind, argv, cwd = process.cwd(), deps = {}) {
  const a = parseArgs(argv);
  const usage = kind === "check" ? "usage: mock-check <mock-id | ref> [--loops N] [--url U] [--no-thumbs] [--strict-thumbs]" : kind === "thumbs" ? "usage: mock-thumbs <mock-id> [--url U]" : "usage: mock-video <ref> [--out file.webm] [--url U]";
  if (!a.ok) return { code: 2, out: `${a.error}\n${usage}` };
  const { findProjectRoot } = await import("./cli.mjs");
  const root = findProjectRoot(cwd);
  let mockId;
  try { mockId = parseRef(a.ref).id; } catch { mockId = null; }
  const closed = mockId && closedRefusal(root, mockId);
  if (closed) return { code: 1, out: closed };
  const thumbs = deps.thumbs ?? (async (/** @type {string} */ id) => (await runThumbs({ id, url: a.url, root })).join("\n"));
  /** Injected pane deps never reach a real browser unless the matching hook is injected too. */
  const real = !deps.open && !deps.inspect;
  if (kind === "thumbs") {
    try {
      const out = await thumbs(parseRef(a.ref).id);
      return { code: out.split("\n").some((l) => l.startsWith("warning:")) ? 1 : 0, out };
    } catch (e) { return { code: 1, out: String(/** @type {Error} */ (e).message).split("\n")[0] }; }
  }
  if (kind === "check") {
    const byId = await checkBareId(a, deps);
    // No page = a bad ref, an unknown mock or a failed inspection: nothing to measure or thumbnail.
    if (byId && !byId.page) return { code: byId.code, out: byId.out };
    if (byId) {
      const id = parseRef(a.ref).id;
      /** @type {{ code: number, out: string }} */
      let r = { code: byId.code, out: byId.out };
      // The load phase runs for any mock the site showed, independent of Locate / loop results.
      if (byId.page && (deps.measure || real)) {
        const load = await loadPhase({ id, url: a.url, root, isoPanes: byId.page.isoPanes ?? [], partErrors: byId.partErrors }, deps.measure);
        r = { code: Math.max(r.code, load.code), out: `${r.out}\n${load.out}` };
      }
      // Thumbnails follow the existing checks (a budget-only failure still renders them).
      if (byId.code === 0 && !a.noThumbs && (deps.thumbs || real)) {
        const t = await addThumbs(r, thumbs, id, a.strictThumbs);
        r = { code: Math.max(r.code, t.code), out: t.out };
      }
      return r;
    }
  }
  let spec;
  try { spec = paneSpec(a.ref); } catch (e) { return { code: 2, out: String(/** @type {Error} */ (e).message) }; }
  try {
    if (kind === "check") {
      const h = await runCheck({ spec, loops: a.loops, url: a.url }, deps);
      return { code: h.failed > 0 ? 1 : 0, out: `${spec}: ${summary(h)}` };
    }
    const out = videoPath(root, spec, a.out && path.resolve(cwd, a.out));
    const h = await runVideo({ spec, url: a.url, out });
    return { code: h.failed > 0 ? 1 : 0, out: `${h.failed > 0 ? "loop failed" : "video"}: ${out}\n${summary(h)}` };
  } catch (e) {
    return { code: 1, out: String(/** @type {Error} */ (e).message).split("\n")[0] };
  }
}
