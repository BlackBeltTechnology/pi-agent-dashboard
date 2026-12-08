/**
 * Registry-driven docs screenshot capture (seam: capture run).
 *
 * Runs every registry target × [dark, light] × its viewports against the
 * DEDICATED harness booted by capture/run.mjs, writes into a staging dir, and
 * promotes into public/screenshots + src/shots-manifest.json only when every
 * target was captured and the staged tree passes check-shots. A target that
 * cannot be reached writes no image and fails the run (MISSING).
 *
 * Determinism: browser clock fixed to the seed anchor (page.clock.setFixedTime),
 * reducedMotion, animations disabled, caret hidden, scrollbars hidden.
 *
 * See change: add-end-user-docs (design.md Decision 4).
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { type Browser, chromium, expect, type Locator, type Page, test } from "@playwright/test";
import { dirtyMarkdown, gotoDashboard, pinDirectory } from "../../../tests/e2e/helpers/index.js";
// @ts-expect-error — plain ESM script without type declarations
import { checkShots } from "../scripts/check-shots.mjs";
import { FIXTURE_GIT, flattenRegistry, type Loc, type ThemeId, type ViewportId } from "../src/docs-registry.js";
import {
  compareInventory,
  type Driver,
  describeInventory,
  promoteStaged,
  runTarget,
  type ShotManifest,
  sortManifest,
  type TargetResult,
} from "./lib.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = join(HERE, "..");
const STAGING = join(HERE, ".staging", "screenshots");
const OUT = join(HERE, "out");
const PORT = process.env.PW_E2E_PORT;
const BASE = `http://localhost:${PORT}`;

const VIEWPORTS: Record<ViewportId, { width: number; height: number; dsf: number; mobile: boolean }> = {
  desktop: { width: 1440, height: 900, dsf: 2, mobile: false },
  mobile: { width: 390, height: 844, dsf: 2, mobile: true },
};
const THEMES: ThemeId[] = ["dark", "light"];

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

function driver(page: Page): Driver {
  return {
    goto: async (url) => {
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await page.getByTestId("header-app-bar").waitFor({ state: "visible", timeout: 15_000 }).catch(() => {});
      await page.addStyleTag({ content: HIDE_CHROME }).catch(() => {});
      // A view shot takes no action that would fire the locator handler, so
      // dismiss the first-launch display chooser explicitly.
      const chooser = page.getByTestId("first-launch-display-backdrop");
      if (await chooser.isVisible().catch(() => false)) {
        await chooser.getByRole("button", { name: /^skip$/i }).click().catch(() => {});
      }
      // ENDED fixture sessions collapse behind a per-folder "› N ended" toggle.
      const ended = page.getByTestId(`folder-ended-toggle-${FIXTURE_GIT}`);
      if (await ended.isVisible().catch(() => false)
        && !(await page.getByTestId("session-card-desktop").first().isVisible().catch(() => false))) {
        await ended.click({ timeout: 3_000 }).catch(() => {});
      }
      await page.waitForTimeout(400);
    },
    waitVisible: (loc, timeout) => locate(page, loc).waitFor({ state: "visible", timeout }),
    isVisible: (loc) => locate(page, loc).isVisible().catch(() => false),
    click: (loc) => locate(page, loc).click({ timeout: 8_000 }),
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
    screenshot: async (file, loc) => {
      const opts = { path: file, animations: "disabled" as const, caret: "hide" as const };
      if (loc) await locate(page, loc).screenshot(opts);
      else await page.screenshot({ ...opts, fullPage: false });
    },
    isDeadRoute: () => page.getByText(/Pick a session on the left/i).first().isVisible().catch(() => false),
  };
}

/** Session ids present in the harness transcript store (whole store, on disk). */
function storeSessionIds(): string[] {
  const c = execFileSync("docker", ["ps", "--filter", `publish=${PORT}`, "--format", "{{.Names}}"], { encoding: "utf8" })
    .trim().split("\n")[0];
  const heads = execFileSync("docker", ["exec", c, "sh", "-lc",
    "find /home/pi/.pi/agent/sessions -name '*.jsonl' -exec head -n 1 {} \\;"], { encoding: "utf8" });
  return heads.split("\n").filter(Boolean).map((l) => JSON.parse(l).id as string);
}

const pngSize = (buf: Buffer) => ({ width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) });

interface Row extends TargetResult { name: string; feature: string; theme: ThemeId; viewport: ViewportId; file: string }
type Variant = ReturnType<typeof flattenRegistry>["targets"][number];

async function armPage(page: Page, anchor: number): Promise<void> {
  await page.clock.setFixedTime(anchor);
  const backdrop = page.getByTestId("first-launch-display-backdrop");
  await page.addLocatorHandler(backdrop, async () => { await backdrop.getByRole("button", { name: /^skip$/i }).click(); });
}

/** Capture one (theme, viewport) batch in its own context. Returns rows + the first session-card text seen. */
async function captureBatch(browser: Browser, theme: ThemeId, viewport: ViewportId, batch: Variant[], anchor: number): Promise<{ rows: Row[]; label: string }> {
  const vp = VIEWPORTS[viewport];
  const context = await browser.newContext({
    baseURL: BASE, viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dsf,
    isMobile: vp.mobile, hasTouch: vp.mobile, colorScheme: theme, reducedMotion: "reduce",
  });
  const rows: Row[] = [];
  let label = "";
  let page = await context.newPage();
  await armPage(page, anchor);
  for (const v of batch) {
    if (page.isClosed()) { page = await context.newPage(); await armPage(page, anchor); }
    const r = await runTarget(driver(page), v.target, join(STAGING, v.file));
    rows.push({ ...r, name: v.target.name, feature: v.feature, theme, viewport, file: v.file });
    console.log(`  ${r.status === "ok" ? "ok     " : "MISSING"} ${theme.padEnd(5)} ${viewport.padEnd(7)} ${v.target.name}${r.reason ? ` — ${r.reason}` : ""}`);
    if (!label && r.status === "ok" && viewport === "desktop") {
      label = (await page.getByTestId("session-card-desktop").first().innerText().catch(() => "")).replace(/\s+/g, " ").trim();
    }
  }
  await context.close();
  return { rows, label };
}

function stagedManifest(rows: Row[]): ShotManifest {
  const staged: ShotManifest = { images: {} };
  for (const r of rows) {
    const buf = readFileSync(join(STAGING, r.file));
    staged.images[r.file] = { ...pngSize(buf), sha256: createHash("sha256").update(buf).digest("hex") };
  }
  return sortManifest(staged);
}

test("capture every registry target", async ({ page: seedPage }) => {
  test.setTimeout(40 * 60_000);
  expect(PORT, "PW_E2E_PORT").toBeTruthy();
  const { anchor } = JSON.parse(readFileSync(join(HERE, ".harness", "anchor.json"), "utf8")) as { anchor: number };
  const manifestIds = (JSON.parse(readFileSync(join(HERE, "fixtures", "manifest.json"), "utf8")).sessions as { id: string }[])
    .map((s) => s.id);

  // Inventory gate — before any image is written.
  const inventory = compareInventory(storeSessionIds(), manifestIds);
  expect(inventory.ok, describeInventory(inventory)).toBe(true);

  await gotoDashboard(seedPage);
  await pinDirectory(seedPage, FIXTURE_GIT).catch(() => { /* already pinned */ });

  rmSync(join(HERE, ".staging"), { recursive: true, force: true });
  mkdirSync(STAGING, { recursive: true });
  // CAPTURE_ONLY=name,name — dev iteration against a live harness; never promotes.
  const only = process.env.CAPTURE_ONLY?.split(",").filter(Boolean);
  const targets = flattenRegistry().targets.filter((t) => !only || only.includes(t.target.name));
  const rows: Row[] = [];
  let label = "";
  const browser: Browser = await chromium.launch({ headless: true });
  try {
    for (const theme of THEMES) {
      for (const viewport of Object.keys(VIEWPORTS) as ViewportId[]) {
        const batch = targets.filter((t) => t.theme === theme && t.viewport === viewport);
        if (batch.length === 0) continue;
        const out = await captureBatch(browser, theme, viewport, batch, anchor);
        rows.push(...out.rows);
        label ||= out.label;
      }
    }
  } finally {
    await browser.close();
  }

  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "coverage.json"), `${JSON.stringify({ anchor, sessionCardText: label, rows }, null, 2)}\n`);
  const missing = rows.filter((r) => r.status !== "ok");
  expect(missing.map((m) => `${m.theme}/${m.viewport}/${m.name}: ${m.reason}`), "MISSING targets").toEqual([]);
  if (only) { console.log(`  CAPTURE_ONLY: ${rows.length} staged in ${STAGING}, not promoted`); return; }

  const result = promoteStaged({
    stagingDir: STAGING, stagedManifest: stagedManifest(rows),
    liveDir: join(PKG, "public", "screenshots"), liveManifestPath: join(PKG, "src", "shots-manifest.json"),
    check: (dir, manifest) => checkShots({ dir, manifest }),
  });
  expect(result.errors, "shot check on the staged tree").toEqual([]);
  console.log(`\n  ${rows.length} images promoted → public/screenshots`);
});
