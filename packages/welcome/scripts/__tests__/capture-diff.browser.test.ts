// @vitest-environment node
/**
 * CI visual-diff (`capture/diff.ts`) in REAL Chromium: identical shots are quiet, a changed region and a
 * resized capture are reported, new / missing files are listed, no baseline is a graceful no-op, and a diff
 * PNG is written for each drifted shot. Self-skips when no Chromium is installed.
 * @structural-pin writes synthetic WebP files and reads the report/diff PNG bytes; no source text is asserted.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { compareShotDirs, listShots } from "../../capture/diff";
import { compareImages, pngToWebp } from "../../capture/image-tools";

async function chromiumAvailable(): Promise<boolean> {
  try {
    const b = await chromium.launch();
    await b.close();
    return true;
  } catch {
    return false;
  }
}
const hasChromium = await chromiumAvailable();

let tmp: string;
let blue: Uint8Array;
let blueWithRed: Uint8Array;
let bigger: Uint8Array;

/** A WebP of a `w`×`h` blue box, optionally with a red `rw`×`rh` square at the top left. */
async function makeWebp(w: number, h: number, red?: { w: number; h: number }): Promise<Uint8Array> {
  const browser = await chromium.launch();
  try {
    const page = await (await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })).newPage();
    await page.setContent(
      `<body style="margin:0;background:#2040a0">${red ? `<div style="position:absolute;left:0;top:0;width:${red.w}px;height:${red.h}px;background:#e02020"></div>` : ""}</body>`,
    );
    return await pngToWebp(page, await page.screenshot({ type: "png" }));
  } finally {
    await browser.close();
  }
}

beforeAll(async () => {
  if (!hasChromium) return;
  tmp = mkdtempSync(path.join(tmpdir(), "welcome-diff-"));
  blue = await makeWebp(200, 100);
  blueWithRed = await makeWebp(200, 100, { w: 50, h: 50 });
  bigger = await makeWebp(220, 100);
});
afterAll(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

function put(dir: string, rel: string, bytes: Uint8Array): void {
  const file = path.join(dir, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}

describe.skipIf(!hasChromium)("welcome screenshot diff in real Chromium", () => {
  it("compareImages: identical = 0, a 50×50 square = 12.5% of 200×100, different size = mismatch", async () => {
    const browser = await chromium.launch();
    try {
      const page = await (await browser.newContext()).newPage();
      expect((await compareImages(page, blue, blue)).diffPixels).toBe(0);
      const c = await compareImages(page, blue, blueWithRed);
      expect(c.ratio).toBeGreaterThan(0.12);
      expect(c.ratio).toBeLessThan(0.14);
      expect(Buffer.from(c.diffPng ?? []).subarray(1, 4).toString("latin1")).toBe("PNG");
      expect((await compareImages(page, blue, bigger)).sizeMismatch).toBe(true);
    } finally {
      await browser.close();
    }
  });

  it("reports changed / resized / new / missing, writes diff PNGs, leaves unchanged quiet", async () => {
    const base = path.join(tmp, "base");
    const cur = path.join(tmp, "cur");
    put(base, "en/dark/same.webp", blue);
    put(base, "en/dark/changed.webp", blue);
    put(base, "en/dark/resized.webp", blue);
    put(base, "en/dark/gone.webp", blue);
    put(base, "hu/dark/other-lang.webp", blue); // language not captured this run: not "missing"
    put(cur, "en/dark/same.webp", blue);
    put(cur, "en/dark/changed.webp", blueWithRed);
    put(cur, "en/dark/resized.webp", bigger);
    put(cur, "en/dark/fresh.webp", blue);

    const report = await compareShotDirs({ baselineDir: base, currentDir: cur, diffDir: path.join(tmp, "diff") });
    expect(report.status).toBe("ok");
    expect(report.compared).toBe(3);
    expect(report.unchanged).toBe(1);
    expect(report.drift.map((d) => `${d.kind}:${d.file}`).sort()).toEqual([
      "changed:en/dark/changed.webp",
      "missing:en/dark/gone.webp",
      "new:en/dark/fresh.webp",
      "resized:en/dark/resized.webp",
    ]);
    expect(readFileSync(path.join(tmp, "diff", "en", "dark", "changed.png")).subarray(1, 4).toString()).toBe("PNG");
    expect(listShots(cur)).toHaveLength(4);
  }, 60_000);

  it("no committed baseline is a graceful no-op", async () => {
    const empty = path.join(tmp, "nobase");
    mkdirSync(empty, { recursive: true });
    expect(await compareShotDirs({ baselineDir: empty, currentDir: path.join(tmp, "cur") })).toEqual({ status: "no-baseline", compared: 0, unchanged: 0, drift: [] });
    expect((await compareShotDirs({ baselineDir: path.join(tmp, "does-not-exist"), currentDir: path.join(tmp, "cur") })).status).toBe("no-baseline");
  });
});
