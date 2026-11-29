// E31: hit rate = fixed / (fixed + reduced + missed), reverted and backfilled excluded; none → n/a.
import { type AttemptView, hitRate } from "@blackbelt-technology/pi-dashboard-sim-extension/core";
import { describe, expect, it } from "vitest";
import { formatHitRate } from "../sim-api.js";

const view = (status: AttemptView["status"], results: string[]): AttemptView =>
  ({
    attempt: { backfilled: false },
    status,
    outcomes: results.map((result) => ({ result, source: "manual" })),
  }) as unknown as AttemptView;

describe("E31 hit rate", () => {
  it("observed (1 fixed, 1 missed) + reverted (1 missed) → 50%", () => {
    expect(formatHitRate(hitRate([view("observed", ["fixed", "missed"]), view("reverted", ["missed"])]))).toBe("50%");
  });
  it("only pending / inconclusive → n/a", () => {
    expect(formatHitRate(hitRate([view("pending", ["pending"]), view("observed", ["inconclusive"])]))).toBe("n/a");
  });
});
