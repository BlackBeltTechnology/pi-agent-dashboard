import { describe, expect, it } from "vitest";
import { Deduper } from "../dedup.js";

const base = "please run the full test suite for the dashboard server package and report any failing tests with their stack traces so that we can triage them quickly today";

describe("dedup", () => {
  it("collapses exact (whitespace/case-normalized) duplicates", async () => {
    const d = new Deduper();
    expect(await d.accept(base)).toBe("kept");
    expect(await d.accept(`  ${base.toUpperCase()}\n`)).toBe("exact");
  });

  it("collapses near-duplicates but keeps distinct text", async () => {
    const d = new Deduper();
    await d.accept(base);
    expect(await d.accept(`${base} thanks`)).toBe("near");
    expect(await d.accept("completely unrelated request about renaming a css class in the settings panel and updating the matching storybook snapshot")).toBe("kept");
  });

  it("reports the dedup ratio", async () => {
    const d = new Deduper();
    await d.accept(base);
    await d.accept(base);
    await d.accept("something entirely different about database migrations and rollback plans for the next release window");
    expect(d.counts).toMatchObject({ kept: 2, exact: 1 });
    expect(d.ratio()).toBeCloseTo(1 / 3);
  });

  it("runs the optional embedding pass only when an embedder is supplied", async () => {
    const embed = async (t: string) => (t.includes("alpha") ? [1, 0] : [0, 1]);
    const d = new Deduper({ near: false, embed });
    expect(await d.accept("alpha one")).toBe("kept");
    expect(await d.accept("alpha two")).toBe("embedding");
    expect(await d.accept("beta")).toBe("kept");
    const off = new Deduper({ near: false });
    await off.accept("alpha one");
    expect(await off.accept("alpha two")).toBe("kept");
  });
});
