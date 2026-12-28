/**
 * `matchesPattern` / `modelInScope` on minimatch ≥ 11.0.9, which throws on a
 * pattern it rejects as too long (since 11.0.28 an over-expansive brace pattern
 * is truncated instead of rejected). pi lets that throw escape
 * for a glob pattern; the replica reports "no match" instead, because its
 * callers (bridge model filtering, the settings scope editor) must not crash
 * on user input. See change: update-pi-core-1-8-adopt-apis (D4, test-plan #X2,
 * #X3).
 */
import { minimatch } from "minimatch";
import { describe, expect, it } from "vitest";
import { matchesPattern, modelInScope } from "../enabled-models-match.js";

const SONNET = { provider: "anthropic", id: "claude-sonnet-4" };
/** Over minimatch's 64 KiB pattern limit. */
const REJECTED = `${"a".repeat(64 * 1024 + 1)}*`;
const EXPANSIVE = `${"{a,b,c,d,e,f,g,h,i,j}".repeat(6)}*`;

describe("enabledModels replica never throws (#X2)", () => {
  it("a pattern minimatch rejects matches nothing instead of throwing", () => {
    // Guard: the fixture really is one minimatch rejects, so the next assertions exercise the catch.
    expect(() => minimatch("anthropic/x", REJECTED, { nocase: true })).toThrow();
    expect(() => matchesPattern({ provider: "anthropic", id: "x" }, REJECTED)).not.toThrow();
    expect(matchesPattern({ provider: "anthropic", id: "x" }, REJECTED)).toBe(false);
  });

  it("an over-expansive brace pattern neither throws nor matches", () => {
    expect(matchesPattern({ provider: "anthropic", id: "x" }, EXPANSIVE)).toBe(false);
    expect(modelInScope(SONNET, [EXPANSIVE, "*sonnet*"])).toBe(true);
  });

  it("modelInScope skips the rejected entry and still honours the next one", () => {
    expect(modelInScope(SONNET, [REJECTED, "*sonnet*"])).toBe(true);
    expect(modelInScope(SONNET, [REJECTED])).toBe(false);
  });
});

describe("normal globs are unaffected (#X3)", () => {
  it.each([
    ["*sonnet*", true],
    ["anthropic/*", true],
    ["openai/*", false],
  ])("%s → %s", (pattern, expected) => {
    expect(matchesPattern(SONNET, pattern)).toBe(expected);
  });
});
