// E31: hit rate = fixed / (fixed + reduced + missed), reverted and backfilled excluded; none → null.
// Moved from the plugin client, which no longer shows the rate; agent deliveries and `pi-sim view` still do.
import { describe, expect, it } from "vitest";
import { type AttemptView, hitRate } from "../core/problems.js";

const view = (status: AttemptView["status"], results: string[]): AttemptView =>
  ({
    attempt: { backfilled: false },
    status,
    outcomes: results.map((result) => ({ result, source: "manual" })),
  }) as unknown as AttemptView;

describe("E31 hit rate", () => {
  it("observed (1 fixed, 1 missed) + reverted (1 missed) → one half", () => {
    expect(hitRate([view("observed", ["fixed", "missed"]), view("reverted", ["missed"])])).toBe(0.5);
  });
  it("only pending / inconclusive → null", () => {
    expect(hitRate([view("pending", ["pending"]), view("observed", ["inconclusive"])])).toBeNull();
  });
});
