/**
 * Pure layout helpers behind the Frame / Walk components (resolveCapture, the
 * per-capture scale ladder). Browser behaviour is covered by the built-output
 * test and the docs-site Playwright lane. See change: add-public-docs-animated-tutorials (D1).
 */
import { describe, expect, it } from "vitest";
import { frameCss, resolveCapture, resolveWalk } from "../frames-layout.js";
import type { FrameManifest } from "../frames-manifest.js";

const pair = (n: number, vp = "desktop") => ({ dark: `t/${vp}-dark-${n}.html`, light: `t/${vp}-light-${n}.html` });
const manifest: FrameManifest = {
  files: {},
  targets: {
    still: { desktop: { width: 1440, height: 900, frames: [{ files: pair(1) }] } },
    dialog: { desktop: { width: 1440, height: 900, crop: { x: 300, y: 150, w: 900, h: 500 }, frames: [{ files: pair(1) }] } },
    walk: {
      desktop: {
        width: 1440, height: 900,
        frames: [
          { files: pair(1), caption: "Open it", focus: { x: 1, y: 2, w: 3, h: 4 } },
          { files: pair(2), caption: "Done" },
        ],
      },
      mobile: { width: 390, height: 844, frames: [{ files: pair(1, "mobile") }] },
    },
  },
};

describe("resolveCapture", () => {
  it("returns one view per recorded viewport with display size = crop for cutouts", () => {
    const still = resolveCapture(manifest, "still", "/docs/p");
    expect(still.map((v) => [v.viewport, v.displayWidth, v.displayHeight])).toEqual([["desktop", 1440, 900]]);
    const dialog = resolveCapture(manifest, "dialog", "/docs/p");
    expect([dialog[0].displayWidth, dialog[0].displayHeight, dialog[0].offset]).toEqual([900, 500, { x: 300, y: 150 }]);
  });

  it("an unknown capture names page and capture", () => {
    expect(() => resolveCapture(manifest, "nope", "/docs/tools/editor")).toThrow(/unknown capture "nope" on \/docs\/tools\/editor/);
  });

  it("a mobile entry without a light frame names page and capture", () => {
    const bad: FrameManifest = structuredClone(manifest);
    delete (bad.targets.walk.mobile!.frames[0].files as Partial<Record<string, string>>).light;
    expect(() => resolveCapture(bad, "walk", "/docs/p")).toThrow(/missing light frame for mobile viewport of capture "walk" on \/docs\/p/);
  });
});

describe("resolveWalk", () => {
  it("requires a desktop entry with a step frame and an outcome frame", () => {
    expect(() => resolveWalk(manifest, "still", "/docs/p")).toThrow(/capture "still" on \/docs\/p is not a walk/);
    const walk = resolveWalk(manifest, "walk", "/docs/p");
    expect(walk.steps.map((s) => s.caption)).toEqual(["Open it", "Done"]);
    expect(walk.mobile?.viewport).toBe("mobile");
  });
});

describe("frameCss", () => {
  const [view] = resolveCapture(manifest, "still", "/docs/p");
  it("emits a container ladder ending at scale 1 for the display width", () => {
    const css = frameCss(view);
    const rules = [...css.matchAll(/@container \(min-width:(\d+)px\)\{\.[\w-]+\{--s:([\d.]+)\}\}/g)];
    expect(rules.length).toBeGreaterThan(20);
    const widths = rules.map((r) => Number(r[1]));
    expect(widths).toEqual([...widths].sort((a, b) => a - b));
    expect(widths.at(-1)).toBe(1440);
    expect(Number(rules.at(-1)![2])).toBe(1);
    for (const r of rules) expect(Number(r[2])).toBeCloseTo(Number(r[1]) / 1440, 4);
  });

  it("lays the iframe out at the recorded size; cutouts crop by translation and size to the crop", () => {
    expect(frameCss(view)).toMatch(/width:1440px;height:900px;transform:scale\(var\(--s\)\)\}/);
    const [dialog] = resolveCapture(manifest, "dialog", "/docs/p");
    const css = frameCss(dialog);
    expect(css).toContain("transform:scale(var(--s)) translate(-300px,-150px)");
    expect(css).toContain("max-width:900px");
    expect(css).toContain("aspect-ratio:900/500");
    expect(css).toMatch(/min-width:900px\)\{[^}]*--s:1\}/);
  });
});
