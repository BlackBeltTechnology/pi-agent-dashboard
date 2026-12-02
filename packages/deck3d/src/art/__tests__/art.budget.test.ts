/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Art-tooling resource bounds (deck3d-pptx-import): a valid compressed 64 MP PNG is refused without allocating
 * its raster (< 64 MiB of ArrayBuffers), and over-cap curves / circles / ellipses are refused up front (< 1500 ms /
 * < 300 ms). The blocking `art.test.ts` keeps the refusal outcomes without the time / memory bound.
 * See change: migrate-budget-assertions (B-deck3d-01, B-deck3d-02, B-deck3d-03).
 */
import { describe, expect, it } from "vitest";
import { hugePng } from "../../__tests__/helpers/huge-png.js";
import { svgToPolylines } from "../icon.js";
import { decodePng, encodePng } from "../png.js";

describe("decodePng limits (R3-B4)", () => {
  it("refuses a VALID compressed large PNG without allocating it, and still decodes ordinary ones", async () => {
    const big = await hugePng(8000, 8000); // 64 MP of pixels in well under 1 MB of PNG
    expect(big.length).toBeLessThan(1024 * 1024);
    const before = process.memoryUsage().arrayBuffers;
    expect(() => decodePng(big)).toThrow(/megapixel.*limit/i);
    expect(process.memoryUsage().arrayBuffers - before, "nothing like the 256 MB raster was allocated").toBeLessThan(64 * 1024 * 1024);
    const small = encodePng({ width: 4, height: 4, data: new Uint8Array(64).fill(7) });
    expect(decodePng(small).width).toBe(4);
  });
});

describe("art icon robustness (B9)", () => {
  it("rejects a curve whose flattening would exceed the point cap, without building it", () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0 C 1e9 1e9 -1e9 1e9 1e12 0"/></svg>';
    const t0 = Date.now();
    expect(() => svgToPolylines(new TextEncoder().encode(svg), "huge.svg")).toThrow(/huge\.svg.*500000 points/);
    expect(Date.now() - t0, "must fail fast, not allocate millions of points first").toBeLessThan(1500);
  });

  it("rejects a circle or ellipse of enormous radius before building its points (sibling of the curve cap)", () => {
    for (const shape of ['<circle cx="0" cy="0" r="1e13"/>', '<ellipse cx="0" cy="0" rx="1e13" ry="5"/>']) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${shape}</svg>`;
      const t0 = Date.now();
      expect(() => svgToPolylines(new TextEncoder().encode(svg), "round.svg"), shape).toThrow(/round\.svg.*500000 points/);
      // Building the 22 M points first takes ~0.9 s; refusing up front is instant.
      expect(Date.now() - t0, `${shape}: must refuse before allocating`).toBeLessThan(300);
    }
  }, 20_000);
});
