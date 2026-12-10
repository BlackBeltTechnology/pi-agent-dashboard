/**
 * Screenshot capture builder CLI (design D8; welcome-capture-builder spec). Drives Chromium through
 * Playwright against a running dashboard and writes `shots/{lang}/{light|dark}/{id}.webp` for every
 * manifest entry × language × mode.
 *
 *   npm run capture:welcome -- [--base <url>|--port <n>] [--out <dir>] [--langs en,hu|all] [--modes light,dark]
 *                              [--only id,id] [--project <cwd>] [--anchor <iso|ms>] [--summary <file>] [--json]
 *                              [--runtime]           # env PI_WELCOME_LOCAL_PROOF_CODE=<code> (set by the server)
 *   npm run capture:welcome -- --detect            # is a browser driver usable? (JSON, exit 0 | 3)
 *
 * Dev / CI: the dashboard is the docker test harness seeded by `seed-welcome.mjs` (`orchestrate.mjs` does the
 * whole lifecycle); the port is read from `.pi-test-harness.json` (`dashboardPort`), never hardcoded.
 * Runtime (`--runtime`, spawned by the server's "Refresh screenshots"): the same manifest against the user's own
 * server; entries that need the fixture project are skipped; the driver is detected, and its absence is a
 * structured result (`{ok:false, code:"no-driver", …}`), never a crash. The server also passes a single-use
 * code in the env var `PI_WELCOME_LOCAL_PROOF_CODE` (not argv: `ps` shows argv; `parseCaptureArgs` removes it from
 * `process.env` so the browser never inherits it): it is redeemed once before the first navigation so a default
 * (`requireLocalProof`) dashboard admits the browser; a refused / missing proof is `{ok:false, code:"auth-refused", …}` before any shot.
 * `build-welcome.mjs` bundles this file to `welcome/capture/run.mjs` in the server package.
 *
 * Determinism: fixed page clock (`page.clock.setFixedTime`), `animations: "disabled"`, reduced motion, DPR 1,
 * UTC, theme + language set by an init script before load, scrollbars/caret hidden, fonts awaited, masks applied
 * to every capture, network stubs from the manifest. Exit codes: 0 ok · 1 some shots failed · 2 usage · 3 no driver · 4 auth refused.
 *
 * See change: add-welcome-tutorial (tasks 5.5, 5.8).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { APIRequestContext, Browser, BrowserContext, Page } from "playwright";
import {
  type CaptureEnv,
  type CaptureOptions,
  type CaptureSummary,
  CaptureUsageError,
  maskSelectors,
  parseCaptureArgs,
  planCaptures,
  resolveMocks,
  type ShotJob,
  type ShotResult,
  summarize,
  summaryLines,
} from "./capture-core";
import { pngToWebp } from "./image-tools";
import { SHOT_MANIFEST_VERSION, tour } from "./shots.manifest";

export { SHOT_MANIFEST_VERSION };

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Hides scrollbars and carets: both vary between runs and platforms. */
const HIDE_CHROME = `
  ::-webkit-scrollbar { display: none !important; }
  * { scrollbar-width: none !important; caret-color: transparent !important; }
`;
const MASK_COLOR = "#7a7a7a";
const NAV_TIMEOUT_MS = 30_000;
const ANCHOR_TIMEOUT_MS = 20_000;

// ── driver detection ────────────────────────────────────────────────────────

type PlaywrightModule = typeof import("playwright");

export type DriverStatus =
  | { ok: true; driver: "playwright"; module: string }
  | { ok: false; code: "no-driver"; message: string; agentBrowser: boolean };

/** `agent-browser` on PATH? Reported in the no-driver message; the unattended capture itself drives Playwright only. */
function hasAgentBrowser(): boolean {
  try {
    return spawnSync("agent-browser", ["--version"], { stdio: "ignore", timeout: 5_000 }).status === 0;
  } catch {
    return false;
  }
}

async function loadPlaywright(): Promise<{ pw: PlaywrightModule; via: string } | null> {
  const attempts: Array<() => Promise<{ mod: unknown; via: string }>> = [
    ...["playwright", "playwright-core"].map((spec) => async () => ({ mod: await import(/* @vite-ignore */ spec), via: spec })),
    // Not resolvable from the runner's own location (e.g. a global install): try the caller's working directory.
    ...["playwright", "playwright-core"].map((spec) => async () => {
      const resolved = createRequire(path.join(process.cwd(), "noop.js")).resolve(spec);
      return { mod: await import(/* @vite-ignore */ pathToFileURL(resolved).href), via: `${spec} (from ${process.cwd()})` };
    }),
  ];
  for (const attempt of attempts) {
    try {
      const { mod, via } = await attempt();
      const m = mod as { chromium?: unknown; default?: { chromium?: unknown } };
      if (m.chromium) return { pw: m as PlaywrightModule, via };
      if (m.default?.chromium) return { pw: m.default as PlaywrightModule, via };
    } catch {
      // not installed here: next candidate
    }
  }
  return null;
}

export type Acquired = { ok: true; browser: Browser; module: string } | { ok: false; status: Extract<DriverStatus, { ok: false }> };

/** Launch Chromium: the bundled build, else the system channel (`PW_CHANNEL`, default `chrome`). */
export async function acquireBrowser(): Promise<Acquired> {
  const agentBrowser = hasAgentBrowser();
  const loaded = await loadPlaywright();
  const note = agentBrowser ? " agent-browser is installed, but the unattended screenshot capture drives Playwright." : "";
  if (!loaded) {
    return {
      ok: false,
      status: {
        ok: false,
        code: "no-driver",
        agentBrowser,
        message: `Playwright is not installed (npm i -D playwright, then npx playwright install chromium).${note}`,
      },
    };
  }
  const channel = process.env.PW_CHANNEL;
  const tries: Array<Record<string, unknown>> = channel ? [{ channel }] : [{}, { channel: "chrome" }];
  let lastError = "";
  for (const opts of tries) {
    try {
      const browser = await loaded.pw.chromium.launch(opts);
      return { ok: true, browser, module: loaded.via };
    } catch (err) {
      lastError = err instanceof Error ? err.message.split("\n")[0] ?? "" : String(err);
    }
  }
  return {
    ok: false,
    status: {
      ok: false,
      code: "no-driver",
      agentBrowser,
      message: `Playwright is installed (${loaded.via}) but no Chromium can be launched (npx playwright install chromium): ${lastError}.${note}`,
    },
  };
}

export async function detectDriver(): Promise<DriverStatus> {
  const got = await acquireBrowser();
  if (!got.ok) return got.status;
  await got.browser.close();
  return { ok: true, driver: "playwright", module: got.module };
}

// ── capture ─────────────────────────────────────────────────────────────────

/** Through the admitted context's request API (carries the proof cookie), never a bare cookie-less `fetch`. */
async function loadedPlugins(baseUrl: string, request: APIRequestContext): Promise<Set<string> | null> {
  try {
    const res = await request.get(`${baseUrl}/api/plugins`, { timeout: 10_000 });
    if (!res.ok()) return null;
    const body = (await res.json()) as { plugins?: Array<{ id?: string; status?: { loaded?: boolean } }> };
    if (!Array.isArray(body.plugins)) return null;
    return new Set(body.plugins.filter((p) => p.status?.loaded && p.id).map((p) => p.id as string));
  } catch {
    return null;
  }
}

async function settle(page: Page, job: ShotJob, opts: CaptureOptions): Promise<void> {
  await page.getByTestId("header-app-bar").waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
  await page.addStyleTag({ content: HIDE_CHROME }).catch(() => {});
  // The first-launch display chooser covers the shell on a fresh state.
  const chooser = page.getByTestId("first-launch-display-backdrop");
  if (await chooser.isVisible().catch(() => false)) {
    await chooser.getByRole("button", { name: /^skip$/i }).click().catch(() => {});
  }
  // Ended sessions collapse behind a per-folder toggle: expand it when no session card shows.
  if (opts.project && job.entry.setup.some((s) => "click" in s && s.click.includes("F-session-card"))) {
    const ended = page.getByTestId(`folder-ended-toggle-${opts.project}`);
    if ((await ended.isVisible().catch(() => false)) && !(await page.locator(tour("F-session-card")).first().isVisible().catch(() => false))) {
      await ended.click({ timeout: 3_000 }).catch(() => {});
    }
  }
}

async function captureOne(
  context: BrowserContext,
  converter: Page,
  job: ShotJob,
  opts: CaptureOptions,
  tuning: Tuning,
): Promise<ShotResult> {
  const base = { id: job.entry.id, lang: job.lang, mode: job.mode };
  const page = await context.newPage();
  try {
    await page.clock.setFixedTime(opts.anchorMs);
    for (const mock of resolveMocks(job.entry.mock, opts.anchorMs)) {
      await page.route(mock.url, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(mock.json) }));
    }
    await page.goto(`${opts.baseUrl}${job.route}`, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT_MS });
    await settle(page, job, opts);
    for (const step of job.entry.setup) {
      if ("click" in step) await page.locator(step.click).first().click({ timeout: 8_000 });
      else if ("fill" in step) await page.locator(step.fill.selector).first().fill(step.fill.value, { timeout: 8_000 });
      else await page.keyboard.press(step.press);
    }
    await page.locator(tour(job.entry.anchor)).first().waitFor({ state: "visible", timeout: tuning.anchorTimeoutMs ?? ANCHOR_TIMEOUT_MS });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(300);
    const masks = maskSelectors(job.entry).map((sel) => page.locator(sel));
    const shotOpts = { animations: "disabled", caret: "hide", scale: "css", mask: masks, maskColor: MASK_COLOR, type: "png" } as const;
    const png = job.entry.crop
      ? await page.locator(tour(job.entry.crop)).first().screenshot(shotOpts)
      : await page.screenshot(shotOpts);
    const webp = await pngToWebp(converter, png);
    const target = path.join(opts.outDir, job.file);
    mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.tmp-${process.pid}`;
    writeFileSync(tmp, webp);
    renameSync(tmp, target);
    return { ...base, status: "produced", file: job.file, bytes: webp.byteLength };
  } catch (err) {
    return { ...base, status: "failed", error: (err instanceof Error ? err.message : String(err)).split("\n")[0] ?? "unknown error" };
  } finally {
    await page.close().catch(() => {});
  }
}

export type CaptureOutcome =
  | { ok: true; summary: CaptureSummary }
  | { ok: false; code: "no-driver"; message: string; agentBrowser: boolean }
  | { ok: false; code: "auth-refused"; message: string };

type StorageCookies = Parameters<BrowserContext["addCookies"]>[0];
type Admission = { ok: true; cookies: StorageCookies; plugins: Set<string> | null } | { ok: false; message: string };

/**
 * Prove the capture browser is admitted BEFORE any shot navigation. A `requireLocalProof` dashboard (the default
 * posture) serves its shell to anyone but refuses the data calls of a cookie-less browser, so every capture would
 * burn its anchor timeout and the run would end `{ok:true, produced:0}`. With a code (runtime mode) it is redeemed
 * ONCE at `/auth/local-proof` (single use) and the resulting `pi_dash_local` cookie is returned for every capture
 * context. The dashboard's own verdict decides: `GET /api/health` carries `localProof` / `networkAccess` exactly
 * when THIS caller would be refused. An unreachable / unparseable health answer is "unknown" and proceeds (the
 * docker harness and stub servers answer neither). The code is never logged or placed in a message.
 */
async function admit(browser: Browser, opts: CaptureOptions, log: (line: string) => void): Promise<Admission> {
  const ctx = await browser.newContext();
  try {
    if (opts.localProofCode) {
      let status: number | null = null;
      try {
        const res = await ctx.request.get(`${opts.baseUrl}/auth/local-proof?code=${encodeURIComponent(opts.localProofCode)}`, {
          maxRedirects: 0,
          failOnStatusCode: false,
          timeout: 10_000,
        });
        status = res.status();
      } catch {
        // unreachable: reported below without the transport error (it would echo the URL, hence the code)
      }
      if (status !== 302) {
        return {
          ok: false,
          message:
            status === null
              ? "The dashboard could not be reached to redeem the local-proof code."
              : `The dashboard rejected the local-proof code (HTTP ${status}): it is spent, expired or not valid for this server.`,
        };
      }
      log("local-proof: code redeemed");
    }
    try {
      const res = await ctx.request.get(`${opts.baseUrl}/api/health`, { timeout: 10_000 });
      const health = res.ok() ? ((await res.json()) as { localProof?: unknown; networkAccess?: unknown }) : null;
      if (health?.localProof !== undefined) {
        return {
          ok: false,
          message: opts.localProofCode
            ? "The dashboard still requires local proof (requireLocalProof) after the local-proof code was redeemed."
            : "The dashboard requires local proof (requireLocalProof) and this capture was not given a valid local-proof code.",
        };
      }
      if (health?.networkAccess !== undefined) {
        return { ok: false, message: "The dashboard's network guard refused the capture browser (network_not_allowed)." };
      }
    } catch {
      // health unknown: proceed, as before
    }
    const plugins = await loadedPlugins(opts.baseUrl, ctx.request);
    return { ok: true, cookies: await ctx.cookies(), plugins };
  } finally {
    await ctx.close().catch(() => {});
  }
}

/** Run the plan. A failed shot never stops the run (and never replaces its previous file). */
/** Test seam: shorten the anchor wait so a missing anchor fails fast. */
export interface Tuning {
  anchorTimeoutMs?: number;
}

export async function runCapture(opts: CaptureOptions, log: (line: string) => void = () => {}, tuning: Tuning = {}): Promise<CaptureOutcome> {
  const got = await acquireBrowser();
  if (!got.ok) return got.status;
  const { browser } = got;
  try {
    const admission = await admit(browser, opts, log);
    if (!admission.ok) return { ok: false, code: "auth-refused", message: admission.message };
    const { plugins, cookies } = admission;
    if (plugins === null) log(`warning: ${opts.baseUrl}/api/plugins unavailable; not skipping plugin-gated shots`);
    const { jobs, skipped } = planCaptures({ langs: opts.langs, modes: opts.modes, only: opts.only, project: opts.project, loadedPlugins: plugins });
    const results: ShotResult[] = skipped.map((s) => ({ id: s.id, lang: s.lang, mode: s.mode, status: "skipped", reason: s.reason, detail: s.detail }));
    const converter = await (await browser.newContext()).newPage();
    for (const job of jobs) {
      const context = await browser.newContext({
        viewport: job.entry.viewport,
        deviceScaleFactor: 1,
        colorScheme: job.mode,
        reducedMotion: "reduce",
        locale: job.lang,
        timezoneId: "UTC",
        serviceWorkers: "block",
      });
      if (cookies.length > 0) await context.addCookies(cookies);
      await context.addInitScript(
        (arg: { theme: string; lang: string }) => {
          try {
            localStorage.setItem("dashboard:theme", arg.theme);
            localStorage.setItem("pi-dashboard-language", arg.lang);
          } catch {
            // storage unavailable (opaque origin): the page falls back to defaults
          }
        },
        { theme: job.mode, lang: job.lang },
      );
      const r = await captureOne(context, converter, job, opts, tuning);
      await context.close().catch(() => {});
      log(r.status === "produced" ? `  ok      ${job.file} (${r.bytes} B)` : `  FAILED  ${job.file}: ${r.status === "failed" ? r.error : ""}`);
      results.push(r);
    }
    return { ok: true, summary: summarize(results, { langs: opts.langs, modes: opts.modes, anchorMs: opts.anchorMs }) };
  } finally {
    await browser.close().catch(() => {});
  }
}

// ── CLI ─────────────────────────────────────────────────────────────────────

/**
 * Where the docker harness and the docs-site seed leave their state. Repo-relative paths apply only when this file
 * runs from the repo (`packages/welcome/capture`); the bundled `welcome/capture/run.mjs` of an install has none
 * (it always gets `--out` / `--port` from the server).
 */
export function defaultCaptureEnv(): CaptureEnv {
  const inRepo = path.basename(HERE) === "capture" && path.basename(path.resolve(HERE, "..")) === "welcome" && path.basename(path.resolve(HERE, "..", "..")) === "packages";
  const repo = path.resolve(HERE, "..", "..", "..");
  const docsHarness = path.join(repo, "packages", "docs-site", "capture", ".harness");
  return {
    env: process.env,
    cwd: process.cwd(),
    readText: (p) => (existsSync(p) ? readFileSync(p, "utf8") : null),
    now: () => Date.now(),
    defaultOutDir: inRepo ? path.join(repo, "packages", "server", "welcome", "shots") : path.join(process.cwd(), "shots"),
    stateFiles: [path.join(process.cwd(), ".pi-test-harness.json"), ...(inRepo ? [path.join(docsHarness, ".pi-test-harness.json")] : [])],
    anchorFiles: [path.join(process.cwd(), ".pi-welcome-anchor.json"), ...(inRepo ? [path.join(docsHarness, "anchor.json")] : [])],
  };
}

/** Exit code of a refused / driver-less run: 3 no driver, 4 auth refused. */
const failureExit = (outcome: Exclude<CaptureOutcome, { ok: true }>): number => (outcome.code === "auth-refused" ? 4 : 3);

export async function main(argv: readonly string[]): Promise<number> {
  const out = (line: string) => process.stdout.write(`${line}\n`);
  const err = (line: string) => process.stderr.write(`${line}\n`);
  let opts: CaptureOptions;
  try {
    opts = parseCaptureArgs(argv, defaultCaptureEnv());
  } catch (e) {
    if (e instanceof CaptureUsageError) {
      err(`capture:welcome: ${e.message}`);
      return 2;
    }
    throw e;
  }
  const human = opts.json ? err : out;
  if (opts.detect) {
    const status = await detectDriver();
    out(JSON.stringify(status));
    return status.ok ? 0 : 3;
  }
  const outcome = await runCapture(opts, human);
  if (!outcome.ok) {
    if (opts.json) out(JSON.stringify(outcome));
    else err(`capture:welcome: ${outcome.message}`);
    return failureExit(outcome);
  }
  for (const line of summaryLines(outcome.summary)) human(line);
  const json = JSON.stringify({ ok: true, ...outcome.summary });
  if (opts.summaryFile) {
    mkdirSync(path.dirname(path.resolve(opts.summaryFile)), { recursive: true });
    writeFileSync(opts.summaryFile, `${json}\n`);
  }
  if (opts.json) out(json);
  return outcome.summary.failed > 0 ? 1 : 0;
}

// Entry guard: also true for the bundled `run.mjs` (argv[1] is the file that was spawned).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      process.stderr.write(`capture:welcome: ${e instanceof Error ? e.stack : String(e)}\n`);
      process.exit(1);
    },
  );
}
