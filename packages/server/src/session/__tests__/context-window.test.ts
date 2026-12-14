/**
 * Server context-window core: validation, source precedence, registry tier.
 * See change: authoritative-context-window (test-plan #E6, #E7, #E8).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const settled = vi.hoisted(() => ({ map: null as Map<string, { contextWindow: number; defaulted: boolean }> | null }));
vi.mock("../../model-proxy/settled-model-windows.js", () => ({
  getSettledModelWindows: () => settled.map,
}));

import {
  type ContextWindowSource,
  decideContextWindow,
  normalizeWindow,
  registryWindow,
  resolveFallback,
  type WindowCandidate,
  type WindowFields,
} from "../context-window.js";

beforeEach(() => {
  settled.map = null;
});

describe("normalizeWindow (E6)", () => {
  it.each([
    [1, 1],
    [100_000_000, 100_000_000],
    [100_000_001, undefined],
    [0, undefined],
    [-1, undefined],
    [1.5, undefined],
    [Number.NaN, undefined],
    [Number.POSITIVE_INFINITY, undefined],
    ["1000000", undefined],
    [1e12, undefined],
    [undefined, undefined],
  ])("%j → %j", (input, expected) => {
    expect(normalizeWindow(input)).toBe(expected);
  });
});

describe("decideContextWindow (E7)", () => {
  const M = "anthropic/claude-opus-4";
  const fields = (contextWindow: number, source: ContextWindowSource | undefined, model: string): WindowFields => ({
    contextWindow,
    ...(source ? { contextWindowSource: source } : {}),
    contextWindowModel: model,
  });
  const stores: Record<string, WindowFields | undefined> = {
    none: undefined,
    "bridge 1M@M": fields(1_000_000, "bridge", M),
    "registry 1M@M": fields(1_000_000, "registry", M),
    "heuristic 200k@M": fields(200_000, "heuristic", M),
    "untagged 1M@M": fields(1_000_000, undefined, M),
    "bridge 1M@M_other": fields(1_000_000, "bridge", "openai/other"),
  };
  const candidates: Record<string, WindowCandidate> = {
    "bridge 400k": { contextWindow: 400_000, contextWindowSource: "bridge" },
    "registry 1M": { contextWindow: 1_000_000, contextWindowSource: "registry" },
    "registry 500k": { contextWindow: 500_000, contextWindowSource: "registry" },
    "heuristic 200k": { contextWindow: 200_000, contextWindowSource: "heuristic" },
  };
  const rank = (s: ContextWindowSource | undefined) => (s === "bridge" ? 3 : s === "heuristic" ? 1 : 2);

  for (const [sName, stored] of Object.entries(stores)) {
    for (const [cName, cand] of Object.entries(candidates)) {
      it(`stored ${sName} × candidate ${cName}`, () => {
        const got = decideContextWindow(stored, cand, M);
        const stale = !!stored && stored.contextWindowModel !== M;
        const sameValue = stored?.contextWindow === cand.contextWindow;
        let applies: boolean;
        if (!stored || stale) applies = true;
        else if (sameValue) applies = false;
        else applies = rank(cand.contextWindowSource) >= rank(stored.contextWindowSource);
        if (applies) {
          expect(got).toEqual({
            contextWindow: cand.contextWindow,
            contextWindowSource: cand.contextWindowSource,
            contextWindowModel: M,
          });
        } else {
          expect(got).toBeNull();
        }
      });
    }
  }

  it("a registry candidate never downgrades a bridge value for the same model", () => {
    expect(decideContextWindow(stores["bridge 1M@M"], candidates["registry 500k"], M)).toBeNull();
  });

  it("an untagged value is replaced by a different registry value (ranks as registry)", () => {
    expect(decideContextWindow(stores["untagged 1M@M"], candidates["registry 500k"], M)).toMatchObject({
      contextWindow: 500_000,
      contextWindowSource: "registry",
    });
  });

  it("an unsupported persisted source (hand-edited sidecar) ranks as registry, so valid reports still apply", () => {
    const bogus = { contextWindow: 1_000_000, contextWindowSource: "bogus" as any, contextWindowModel: M };
    expect(decideContextWindow(bogus, candidates["registry 500k"], M)).toMatchObject({ contextWindow: 500_000 });
    expect(decideContextWindow(bogus, { contextWindow: 500_000, contextWindowSource: "bridge" }, M)).toMatchObject({
      contextWindowSource: "bridge",
    });
  });
});

describe("registryWindow / resolveFallback (E8)", () => {
  const snapshot = () =>
    new Map([
      ["a/m1", { contextWindow: 1_000_000, defaulted: false }], // native
      ["a/m2", { contextWindow: 128_000, defaulted: true }], // synthesized
      ["a/m3", { contextWindow: 64_000, defaulted: false }], // native window; other fields fell back
      ["a/m4", { contextWindow: 300_000, defaulted: false }], // defaulted, then overridden
    ]);

  it("returns native windows and skips synthesized ones", () => {
    settled.map = snapshot();
    expect(registryWindow("a/m1")).toBe(1_000_000);
    expect(registryWindow("a/m2")).toBeUndefined();
    expect(registryWindow("a/m3")).toBe(64_000);
    expect(registryWindow("a/m4")).toBe(300_000);
    expect(registryWindow("a/unknown")).toBeUndefined();
    expect(registryWindow(undefined)).toBeUndefined();
  });

  it("returns undefined for every model while the registry is unsettled", () => {
    settled.map = null;
    expect(registryWindow("a/m1")).toBeUndefined();
  });

  it("resolveFallback: registry, else heuristic, else nothing for an unknown model name", () => {
    settled.map = snapshot();
    expect(resolveFallback("a/m1")).toEqual({ contextWindow: 1_000_000, contextWindowSource: "registry" });
    expect(resolveFallback("a/m2")).toEqual({ contextWindow: 200_000, contextWindowSource: "heuristic" });
    expect(resolveFallback("anthropic/claude-opus-4")).toEqual({ contextWindow: 200_000, contextWindowSource: "heuristic" });
    expect(resolveFallback(undefined)).toBeUndefined();
  });
});
