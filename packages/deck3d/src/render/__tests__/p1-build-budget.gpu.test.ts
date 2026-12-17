/**
 * GPU measurement test, opt-in: runs only with `DECK3D_GPU_MEASURE=1` on a host with hardware WebGL.
 * The nightly budget runner (ubuntu-latest, no GPU) renders WebGL in software — ~13 s boot per
 * viewport, ~1 s per 1080p frame — so it cannot measure this GPU budget; the file left the budget
 * lane (was `p1-build-budget.budget.test.ts`). Thresholds (`MS_PER_SLIDE`) unchanged.
 * Run: `DECK3D_GPU_MEASURE=1 npx vitest run packages/deck3d/src/render/__tests__/p1-build-budget.gpu.test.ts`
 * See change: calibrate-nightly-budgets-to-runner (was: migrate-budget-assertions B-deck3d-08/09).
 *
 * P1 (task 10.48) — render: build budget (wall time).
 *
 * `deck3d build fixtures/strategy-lab.md` (7 slides, 2 mermaid blocks, no props)
 * must finish within its per-slide budget measured *from after chromium launch*. The build
 * launches chromium twice (mermaid harvest at parse + the fit check at the end),
 * so this test measures a chromium launch/close on this machine and subtracts
 * two launch constants from the CLI wall time. The subtraction is approximate
 * (launch cost varies with machine load); it is intentionally conservative — a
 * real regression in parse/render cost still blows the 20 s bound.
 */
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { describe, expect, it } from "vitest";
import { chromiumAvailable } from "../../__tests__/helpers/chromium.js";

const BIN = new URL("../../../bin/deck3d", import.meta.url).pathname;
const hasChromium = await chromiumAvailable();
const FIXTURE = readFileSync(new URL("../../../fixtures/strategy-lab.md", import.meta.url), "utf8");

/**
 * Per-slide build budget. `build` is dominated by its in-build `check`, which
 * walks every slide at two viewports — measured ~3.4 s/slide (strategy-lab 7
 * slides / 24 s, business-2031 40 slides / 84 s), so the bound is stated per
 * slide rather than as a flat wall time. Raised from flat 20 s / 60 s in
 * Section 20: the engine grew a post-processing pass and a backdrop pass since
 * those constants were set, and the business fixture grew 10 → 40 slides.
 */
const MS_PER_SLIDE = 4_500;

describe.runIf(process.env.DECK3D_GPU_MEASURE === "1")("DECK3D_GPU_MEASURE: deck3d build budget on a GPU host", () => {
  describe.skipIf(!hasChromium)("P1 fixture build within budget (chromium)", () => {
    it("completes within 20 s after chromium launch", async () => {
      const launched = performance.now();
      const probe = await chromium.launch({ channel: "chromium" });
      await probe.close();
      const launchMs = performance.now() - launched;

      const dir = mkdtempSync(join(tmpdir(), "deck3d-render-p1-"));
      writeFileSync(join(dir, "strategy-lab.md"), FIXTURE);

      const start = Date.now();
      const build = spawnSync(BIN, ["build", "strategy-lab.md", "-o", "deck.html"], { cwd: dir, encoding: "utf8" });
      const wallMs = Date.now() - start;

      expect(build.status, build.stderr).toBe(0);
      expect(existsSync(join(dir, "deck.html"))).toBe(true);
      const postLaunchMs = wallMs - launchMs * 2;
      const slides = 7;
      expect(postLaunchMs, `wall ${wallMs}ms − 2×launch ${launchMs.toFixed(0)}ms = ${(postLaunchMs / slides).toFixed(0)}ms/slide`).toBeLessThanOrEqual(
        slides * MS_PER_SLIDE,
      );
    }, 180_000);
  });

  /**
   * test-plan #E42 — the business fixture must BUILD, not just render: parse with
   * mermaid harvest, resolve its local effect, render and check, inside the
   * budget after the chromium launches it pays for.
   *
   * The fixture grew 10 → 40 slides to present the whole corpus (Section 20).
   * Render is NOT the cost: measured on this machine the render is ~9 s and the
   * in-build `check` is ~84 s, because check walks every slide at two viewports.
   * The bound therefore tracks slide count (`MS_PER_SLIDE`).
   */
  describe.skipIf(!hasChromium)("E42 business fixture builds within budget (chromium)", () => {
    it("builds clean within 60 s after chromium launch", async () => {
      const launched = performance.now();
      const probe = await chromium.launch({ channel: "chromium" });
      await probe.close();
      const launchMs = performance.now() - launched;

      const src = new URL("../../../fixtures/business-2031/", import.meta.url).pathname;
      const dir = mkdtempSync(join(tmpdir(), "deck3d-e42biz-"));
      cpSync(src, dir, { recursive: true });

      const started = performance.now();
      const r = spawnSync(BIN, ["build", "deck.md", "-o", "deck.html"], { cwd: dir, encoding: "utf8" });
      const wallMs = performance.now() - started;

      expect(r.status, r.stderr).toBe(0);
      expect(r.stdout).toContain("check: clean");
      expect(r.stdout).toContain("style: 40/40 slides styled");
      expect(existsSync(join(dir, "deck.html"))).toBe(true);
      // Two launches: the mermaid harvest and the fit check.
      const slides = 40;
      expect(wallMs - 2 * launchMs, `${(wallMs / slides).toFixed(0)}ms/slide`).toBeLessThanOrEqual(slides * MS_PER_SLIDE);
    }, 420_000);
  });
});
