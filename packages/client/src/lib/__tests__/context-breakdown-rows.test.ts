/**
 * deriveRows (test-plan #E50, #E52, #E53, #E54). See change: add-context-breakdown-view.
 */
import { describe, expect, it } from "vitest";
import { approxTokens, deriveRows } from "../context-breakdown-rows.js";
import { makeBreakdown, USAGE } from "./context-breakdown-fixtures.js";

const row = (r: ReturnType<typeof deriveRows>, key: string) => r.categories.find((c) => c.key === key)!;

describe("deriveRows", () => {
  it("E49 category rows from the fixture", () => {
    const r = deriveRows(makeBreakdown(), USAGE);
    expect(r.categories.map((c) => [c.key, approxTokens(c.tokens)])).toEqual([
      ["system", "≈9.1k"],
      ["tools", "≈31.4k"],
      ["project", "≈4.3k"],
      ["skills", "≈12.7k"],
      ["messages", "≈69.5k"],
      ["free", "≈873.0k"],
    ]);
  });

  it("E50 Messages follow live usage without a new breakdown", () => {
    const r = deriveRows(makeBreakdown(), { tokens: 140_000, contextWindow: 1_000_000 });
    expect(approxTokens(row(r, "messages").tokens)).toBe("≈82.5k");
    expect(approxTokens(row(r, "free").tokens)).toBe("≈860.0k");
  });

  it("E51 over the window: Free 0, every share ≤ 1, shares sum to 1", () => {
    const r = deriveRows(makeBreakdown(), { tokens: 1_020_000, contextWindow: 1_000_000 });
    expect(approxTokens(row(r, "free").tokens)).toBe("0");
    for (const c of r.categories) expect(c.share).toBeLessThanOrEqual(1);
    expect(r.categories.reduce((a, c) => a + c.share, 0)).toBeCloseTo(1, 9);
  });

  it("E52 estimate above real usage: Messages 0, Free ≈42.5k, shares sum to 1", () => {
    const b = makeBreakdown({ chars: { systemPrompt: 100_000, tools: 100_000, projectContext: 15_000, skills: 15_000 } });
    const r = deriveRows(b, { tokens: 50_000, contextWindow: 100_000 });
    expect(row(r, "messages").tokens).toBe(0);
    expect(approxTokens(row(r, "free").tokens)).toBe("≈42.5k");
    expect(Math.abs(r.categories.reduce((a, c) => a + c.share, 0) - 1)).toBeLessThan(1e-9);
  });

  it("E53 formatter marks", () => {
    const chars = [0, 1, 3_996, 4_000, 4_000_000, 3_999_996];
    const out = chars.map((c) => approxTokens(deriveRows(makeBreakdown({ chars: { systemPrompt: c, tools: 0, projectContext: 0, skills: 0 } }), USAGE).categories[0].tokens));
    expect(out).toEqual(["0", "≈1", "≈999", "≈1.0k", "≈1.0M", "≈1000.0k"]);
  });

  it("E54 ceil not round", () => {
    const b = makeBreakdown({ tools: [4, 5, 7].map((chars, i) => ({ name: `t${i}`, kind: "sdk" as const, chars })) });
    const t = deriveRows(b, USAGE).tools.rows;
    expect(t.map((r) => approxTokens(r.tokens)).sort()).toEqual(["≈1", "≈2", "≈2"]);
  });

  it("sorts by cost desc with folded last; `other` block last; Overhead never negative", () => {
    const b = makeBreakdown({
      chars: { systemPrompt: 1000, tools: 100, projectContext: 500, skills: 500 },
      tools: [{ name: "a", kind: "builtin", chars: 100 }, { name: "b", kind: "builtin", chars: 300 }],
      contextFiles: [{ path: "x", chars: 250 }, { path: "y", chars: 250 }],
      skills: [{ name: "s", chars: 10 }, { name: "(+5 more)", chars: 400, folded: true }],
      systemBlocks: [{ label: "other", kind: "other", chars: 900 }, { label: "c", kind: "content", chars: 50 }],
    });
    const r = deriveRows(b, USAGE);
    expect(r.tools.rows.map((x) => x.name)).toEqual(["b", "a"]);
    expect(r.tools.overhead).toBe(0);
    expect(r.contextFiles.overhead).toBe(0);
    expect(r.skills.rows.map((x) => x.name)).toEqual(["s", "(+5 more)"]);
    expect(r.skills.overhead).toBe(23);
    expect(r.blocks.rows.map((x) => x.name)).toEqual(["c", "other"]);
  });

  it("uses counts, not list length", () => {
    const b = makeBreakdown({ counts: { tools: 45, contextFiles: 3, skills: 450 } });
    expect(deriveRows(b, USAGE).skills.count).toBe(450);
  });
});
