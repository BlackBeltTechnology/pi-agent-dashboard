/**
 * Registry-driven docs frame recording (seam: capture run, one boot at a time).
 *
 * capture/run.mjs boots a FRESH dedicated harness per seed profile and per walk and
 * runs this spec once per boot (CAPTURE_BOOT_FILE). The spec records the boot's
 * targets as scrubbed, script-free HTML frames (dark + light from one state) into the
 * shared staging tree and writes this boot's manifest piece to capture/out/boot-<n>.json.
 * Promotion into packages/docs-site/frames happens in run.mjs after every boot passed.
 * A target that cannot be reached writes no frame and fails the run (MISSING).
 *
 * `boot.set === "welcome"` (`run.mjs --set welcome`): the targets are the welcome tutorial's shot manifest
 * (`packages/welcome/capture/shots.manifest.ts`, `ShotTarget.still`); instead of HTML frames each target
 * writes `<theme>/<id>.webp` into CAPTURE_STILLS (light + dark from one state, same colour-scheme flip).
 *
 * Determinism: browser clock fixed to the seed anchor (page.clock.setFixedTime),
 * reducedMotion, animations disabled, caret hidden, scrollbars hidden.
 *
 * See change: add-public-docs-animated-tutorials (design D2, D3); add-end-user-docs (Decision 4).
 */

import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Browser, chromium, expect, type Locator, type Page, test } from "@playwright/test";
import { dirtyMarkdown } from "../../../tests/e2e/helpers/index.js";
import { SHOTS as WELCOME_SHOTS } from "../../welcome/capture/shots.manifest.js";
import { FIXTURE_GIT, findTarget, type Loc, type ShotTarget, type ViewportId } from "../src/docs-registry.js";
import type { FrameManifest } from "../src/frames-manifest.js";
import { compareInventory, type Driver, describeInventory, resolveMocks, runTarget, stillPath, type TargetResult } from "./lib.js";
import { expectedSessionIds } from "./plan.js";
import { recordFrames } from "./recorder.js";
import type { ScrubContext } from "./scrub.js";
import { pngToWebp } from "./webp.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PW_E2E_PORT;
const BASE = `http://localhost:${PORT}`;
const STAGING = process.env.CAPTURE_STAGING ?? join(HERE, ".staging", "frames");
const OUT = process.env.CAPTURE_OUT ?? join(HERE, "out");
const STILLS = process.env.CAPTURE_STILLS ?? join(HERE, ".staging", "stills");

interface BootFile {
  /** Target set; default `docs` (the registry). */
  set?: "docs" | "welcome";
  kind: "profile" | "walk";
  profile: string;
  targets: Array<{ name: string; viewports: ViewportId[]; mode: "still" | "walk" }>;
  secretsFile?: string;
}

const VIEWPORTS: Record<ViewportId, { width: number; height: number; mobile: boolean }> = {
  desktop: { width: 1440, height: 900, mobile: false },
  mobile: { width: 390, height: 844, mobile: true },
};

const HIDE_CHROME = `
  ::-webkit-scrollbar { display: none !important; }
  * { scrollbar-width: none !important; caret-color: transparent !important; }
`;

function locate(page: Page, loc: Loc): Locator {
  if ("testid" in loc) return page.getByTestId(loc.testid).first();
  if ("css" in loc) return page.locator(loc.css).first();
  if ("anyOf" in loc) return loc.anyOf.map((l) => locate(page, l)).reduce((a, b) => a.or(b)).first();
  const scope = loc.within ? page.getByTestId(loc.within) : page;
  return scope.getByText(loc.regex ? new RegExp(loc.text, "i") : loc.text, { exact: !loc.regex }).first();
}

/** Progress breadcrumbs (capture/out/boot-<n>.progress.log): a stuck boot shows where it stopped. */
function trace(msg: string): void {
  try {
    mkdirSync(OUT, { recursive: true });
    appendFileSync(join(OUT, `boot-${process.env.CAPTURE_BOOT_INDEX ?? "1"}.progress.log`), `${new Date().toISOString()} ${msg}\n`);
  } catch { /* diagnostics only */ }
}

function containerName(): string {
  return execFileSync("docker", ["ps", "--filter", `publish=${PORT}`, "--format", "{{.Names}}"], { encoding: "utf8" }).trim().split("\n")[0];
}

/** Session ids present in the harness transcript store (whole store, on disk). */
function storeSessionIds(): string[] {
  const heads = execFileSync("docker", ["exec", containerName(), "sh", "-lc",
    "find /home/pi/.pi/agent/sessions -name '*.jsonl' -exec head -n 1 {} \\;"], { encoding: "utf8" });
  return heads.split("\n").filter(Boolean).map((l) => JSON.parse(l).id as string);
}

/** Exact secret values of this harness (seeded auth tokens, proxy key): never committed, gate-checked. */
function harnessSecrets(): string[] {
  const out = new Set<string>(["pi-proxy-e2e-oauth-filter-000000000000000000000000000000"]);
  try {
    const raw = execFileSync("docker", ["exec", containerName(), "sh", "-lc", "cat /home/pi/.pi/agent/auth.json"], { encoding: "utf8" });
    const walk = (v: unknown): void => {
      if (typeof v === "string" && v.length >= 8) out.add(v);
      else if (v && typeof v === "object") for (const x of Object.values(v)) walk(x);
    };
    walk(JSON.parse(raw));
  } catch { /* no auth.json: nothing to add */ }
  return [...out];
}

/** Ids of sessions in the live server that are not fixture sessions, in creation order. */
async function liveSessionIds(): Promise<string[]> {
  const body = await fetch(`${BASE}/api/sessions`).then((r) => r.json()).catch(() => ({}));
  const list = (Array.isArray(body.data) ? body.data : []) as Array<{ id?: string }>;
  return list.map((s) => s.id ?? "").filter(Boolean);
}

/** Blanked in every still (secrets never leave the page), on top of the shared grey. */
const STILL_MASKS = ['input[type="password"]'];
const STILL_THEMES = ["light", "dark"] as const;

/** Light + dark WebP of the current state (colour-scheme flip, like `recordFrames`); returns the screenshot size. */
async function recordStill(page: Page, req: { target: string; crop?: Loc }): Promise<{ width: number; height: number }> {
  const region = req.crop ? locate(page, req.crop) : null;
  if (region) await region.waitFor({ state: "visible", timeout: 8_000 });
  const shot = (): Promise<Buffer> => {
    const opts = { type: "png", animations: "disabled", caret: "hide", mask: STILL_MASKS.map((m) => page.locator(m)), maskColor: "#7a7a7a" } as const;
    return region ? region.screenshot(opts) : page.screenshot(opts);
  };
  const scratch = await page.context().newPage();
  try {
    const pngs = {} as Record<(typeof STILL_THEMES)[number], Buffer>;
    for (const theme of STILL_THEMES) {
      await page.emulateMedia({ colorScheme: theme });
      await page.waitForTimeout(500);
      pngs[theme] = await shot();
      const out = join(STILLS, stillPath(theme, req.target));
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, await pngToWebp(scratch, pngs[theme]));
    }
    if (pngs.light.equals(pngs.dark)) throw new Error("light and dark stills are identical: the colour-scheme flip did not reach the page");
    // PNG IHDR: width at byte 16, height at byte 20 (big endian).
    return { width: pngs.dark.readUInt32BE(16), height: pngs.dark.readUInt32BE(20) };
  } finally {
    await page.emulateMedia({ colorScheme: "dark" });
    await scratch.close();
  }
}

/** Stub the target's requests (`ShotTarget.mock` / `still.mock`), `$now` tokens resolved to the fixture clock. */
async function installMocks(page: Page, target: ShotTarget, anchor: number): Promise<void> {
  for (const m of resolveMocks(target.mock ?? target.still?.mock ?? [], anchor)) {
    await page.route(m.url, (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(m.json) }));
  }
}

function driver(page: Page, scrub: ScrubContext, fixtureIds: string[], safeCanvases: string[]): Driver {
  const refreshWalkSessions = async (): Promise<void> => {
    for (const id of await liveSessionIds()) {
      if (!fixtureIds.includes(id) && !scrub.walkSessionIds!.includes(id)) scrub.walkSessionIds!.push(id);
    }
  };
  return {
    goto: async (url) => {
      trace(`goto ${url}`);
      await page.goto(url, { waitUntil: "domcontentloaded" });
      trace("goto: loaded");
      await page.getByTestId("header-app-bar").waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
      trace("goto: header settled");
      await page.addStyleTag({ content: HIDE_CHROME }).catch(() => {});
      trace("goto: chrome hidden");
      // A recorded view takes no action that would fire the locator handler, so
      // dismiss the first-launch display chooser explicitly.
      const chooser = page.getByTestId("first-launch-display-backdrop");
      if (await chooser.isVisible().catch(() => false)) {
        trace("goto: dismissing first-launch chooser");
        await chooser.getByRole("button", { name: /^skip$/i }).click().catch(() => {});
      }
      // ENDED fixture sessions collapse behind a per-folder "› N ended" toggle.
      const ended = page.getByTestId(`folder-ended-toggle-${FIXTURE_GIT}`);
      if (await ended.isVisible().catch(() => false)
        && !(await page.getByTestId("session-card-desktop").first().isVisible().catch(() => false))) {
        trace("goto: expanding ended sessions");
        await ended.click({ timeout: 3_000 }).catch(() => {});
      }
      await page.waitForTimeout(400);
      trace("goto: done");
    },
    waitVisible: (loc, timeout) => {
      trace(`waitVisible ${JSON.stringify(loc)}`);
      return locate(page, loc).waitFor({ state: "visible", timeout });
    },
    isVisible: (loc) => locate(page, loc).isVisible().catch(() => false),
    click: (loc) => {
      trace(`click ${JSON.stringify(loc)}`);
      return locate(page, loc).click({ timeout: 8_000 });
    },
    fill: (loc, text) => locate(page, loc).fill(text, { timeout: 8_000 }),
    type: async (loc, text) => {
      await locate(page, loc).click({ timeout: 8_000 });
      await page.keyboard.type(text);
    },
    press: (key) => page.keyboard.press(key),
    waitText: async (loc, re, timeout) => {
      await expect(locate(page, loc)).toHaveText(re, { timeout });
    },
    scrollIntoView: (loc) => locate(page, loc).scrollIntoViewIfNeeded({ timeout: 8_000 }),
    settle: (ms) => page.waitForTimeout(ms),
    dirty: (rel) => dirtyMarkdown(page, FIXTURE_GIT, rel, "docs-capture"),
    box: async (loc) => {
      const b = await locate(page, loc).boundingBox().catch(() => null);
      return b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) } : null;
    },
    recordFrame: async (req) => {
      trace(`record ${req.target} ${req.viewport} #${req.n}`);
      await refreshWalkSessions();
      return recordFrames(page, req, {
        stagingDir: STAGING,
        scrub,
        safeCanvases,
        locate: (loc) => locate(page, loc),
      });
    },
    recordStill: (req) => recordStill(page, req),
    isDeadRoute: () => page.getByText(/Pick a session on the left/i).first().isVisible().catch(() => false),
  };
}

async function armPage(page: Page, anchor: number): Promise<void> {
  await page.clock.setFixedTime(anchor);
  const backdrop = page.getByTestId("first-launch-display-backdrop");
  await page.addLocatorHandler(backdrop, async () => { await backdrop.getByRole("button", { name: /^skip$/i }).click(); });
}

interface Row extends TargetResult { name: string; viewport: ViewportId }

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: linear recording driver: setup, per-target loop and result bookkeeping read top to bottom
test("record this boot's registry targets", async () => {
  test.setTimeout(40 * 60_000);
  expect(PORT, "PW_E2E_PORT").toBeTruthy();
  const boot = JSON.parse(readFileSync(process.env.CAPTURE_BOOT_FILE!, "utf8")) as BootFile;
  const index = process.env.CAPTURE_BOOT_INDEX ?? "1";
  const { anchor } = JSON.parse(readFileSync(join(HERE, ".harness", "anchor.json"), "utf8")) as { anchor: number };
  const manifestIds = (JSON.parse(readFileSync(join(HERE, "fixtures", "manifest.json"), "utf8")).sessions as { id: string }[]).map((s) => s.id);

  // Inventory gate — before any frame is written. Profile-aware: first-run expects an empty store.
  trace(`boot ${boot.kind} ${boot.profile}: ${boot.targets.length} target(s)`);
  const gate = compareInventory(storeSessionIds(), expectedSessionIds(boot.profile as never, manifestIds));
  expect(gate.ok, describeInventory(gate)).toBe(true);

  const secrets = harnessSecrets();
  mkdirSync(OUT, { recursive: true });
  if (boot.secretsFile) writeFileSync(boot.secretsFile, `${JSON.stringify(secrets)}\n`);
  const scrub: ScrubContext = {
    origins: [BASE, `http://127.0.0.1:${PORT}`],
    ports: [Number(PORT), Number(process.env.PW_GATEWAY_PORT ?? 0)].filter(Boolean),
    homeDir: "/home/pi",
    hostCwd: join(HERE, ".harness"),
    sessionIds: expectedSessionIds(boot.profile as never, manifestIds),
    walkSessionIds: [],
    tokens: secrets,
  };

  const rows: Row[] = [];
  const targets: FrameManifest["targets"] = {};
  trace("launching chromium");
  const browser: Browser = await chromium.launch({ headless: true, channel: process.env.PW_CHANNEL }); // unset = the bundled Chromium
  try {
    for (const bt of boot.targets) {
      const target = boot.set === "welcome" ? WELCOME_SHOTS.find((t) => t.name === bt.name) : findTarget(bt.name);
      if (!target) throw new Error(`boot target ${bt.name} not in the registry`);
      for (const viewport of bt.viewports) {
        const vp = VIEWPORTS[viewport];
        const context = await browser.newContext({
          baseURL: BASE, viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1,
          isMobile: vp.mobile, hasTouch: vp.mobile, colorScheme: "dark", reducedMotion: "reduce",
        });
        // A stalled server must fail the target (MISSING), never hang the boot: no timeout means forever.
        context.setDefaultNavigationTimeout(60_000);
        context.setDefaultTimeout(30_000);
        const page = await context.newPage();
        trace(`arming page ${target.name} ${viewport}`);
        await armPage(page, anchor);
        scrub.walkSessionIds = [];
        await installMocks(page, target, anchor);
        const r = await runTarget(driver(page, scrub, manifestIds, target.safeCanvases ?? []), target, viewport, { stagingDir: STAGING });
        // A MISSING target leaves its last screen behind (gitignored capture/out/) so the cause is visible.
        if (r.status !== "ok") await page.screenshot({ path: join(OUT, `missing-${target.name}-${viewport}.png`) }).catch(() => {});
        // CAPTURE_SHOTS=1 (capture:try): also leave a plain screenshot of each OK target for eyeballing.
        else if (process.env.CAPTURE_SHOTS) await page.screenshot({ path: join(OUT, `ok-${target.name}-${viewport}.png`) }).catch(() => {});
        await context.close();
        rows.push({ ...r, name: target.name, viewport });
        if (r.entry) (targets[target.name] ??= {})[viewport] = r.entry;
        console.log(`  ${r.status === "ok" ? "ok     " : "MISSING"} ${boot.profile.padEnd(18)} ${viewport.padEnd(7)} ${target.name}${r.reason ? ` — ${r.reason}` : ""}`);
      }
    }
  } finally {
    await browser.close();
  }

  writeFileSync(join(OUT, `boot-${index}.json`), `${JSON.stringify({ anchor, profile: boot.profile, targets, rows }, null, 2)}\n`);
  const missing = rows.filter((r) => r.status !== "ok");
  expect(missing.map((m) => `${m.viewport}/${m.name}: ${m.reason}`), "MISSING targets").toEqual([]);
});
