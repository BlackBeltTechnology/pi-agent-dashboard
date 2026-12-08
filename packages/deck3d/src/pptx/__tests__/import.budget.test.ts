/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * The import entry point refuses a valid, highly compressed huge `--ref` PNG without allocating its 256 MB
 * raster (< 96 MiB of ArrayBuffers). The blocking `import.test.ts` keeps the refusal + no-output outcome.
 * See change: migrate-budget-assertions (B-deck3d-05).
 */
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NO_PATH, tmp, writeDeck } from "../../__tests__/helpers/import-fixtures.js";
import { graphicFrame, titleShape, URI } from "../../__tests__/helpers/pptx.js";
import { importPptx } from "../import.js";

describe("pptx import: untrusted reference renders (R3-B4)", () => {
  it("rejects a valid, highly compressed huge --ref PNG through the import entry point", async () => {
    const { hugePng } = await import("../../__tests__/helpers/huge-png.js");
    const dir = tmp();
    // A chart forces the raster-fallback path, which decodes the slide's reference render.
    const input = writeDeck(dir, { slides: [{ shapes: titleShape("Chart") + graphicFrame(URI.chart, 609600, 1524000, 3048000, 2286000) }] });
    mkdirSync(join(dir, "ref"));
    writeFileSync(join(dir, "ref", "Slide1.png"), await hugePng(8000, 8000));
    const before = process.memoryUsage().arrayBuffers;
    await expect(importPptx({ input, out: join(dir, "talk"), ref: join(dir, "ref"), env: NO_PATH })).rejects.toThrow(/megapixel.*limit/i);
    expect(process.memoryUsage().arrayBuffers - before, "the 256 MB raster was never allocated").toBeLessThan(96 * 1024 * 1024);
    expect(existsSync(join(dir, "talk"))).toBe(false);
  }, 120_000);
});
