// The floor's calibration chunk count and the drift indicator of `/context status` (K9, K11): a floor entry may
// carry the chunk count it was calibrated at (`chunks`, written by `eval/calibrate-floor.ts --write`); growth of
// the index above 25% is drift. See change: context-manager-kernel (task 11.2).
import { describe, expect, it } from "vitest";
import { DRIFT_THRESHOLD, floorDrift, parseFloor } from "../floor.js";

describe("parseFloor chunks", () => {
  it("keeps a valid calibration chunk count", () => {
    expect(parseFloor({ value: 4, norm: "raw", chunks: 1000 })).toEqual({ value: 4, norm: "raw", chunks: 1000 });
  });
  it.each([["a string", "1000"], ["negative", -1], ["fractional", 1.5], ["NaN", Number.NaN]])("ignores a %s chunk count without making the floor malformed", (_n, chunks) => {
    expect(parseFloor({ value: 4, norm: "raw", chunks })).toEqual({ value: 4, norm: "raw" });
  });
  it("a floor without chunks is unchanged", () => {
    expect(parseFloor({ value: 4 })).toEqual({ value: 4, norm: "raw" });
  });
});

describe("floorDrift", () => {
  it("flags growth above 25%", () => {
    expect(DRIFT_THRESHOLD).toBe(0.25);
    expect(floorDrift({ value: 4, norm: "raw", chunks: 1000 }, 1300)).toEqual({ calibrated: 1000, current: 1300, growth: 0.3, drifted: true });
  });
  it("does not flag growth of exactly 25%, shrinkage, or no change", () => {
    expect(floorDrift({ value: 4, norm: "raw", chunks: 1000 }, 1250)?.drifted).toBe(false);
    expect(floorDrift({ value: 4, norm: "raw", chunks: 1000 }, 400)?.drifted).toBe(false);
    expect(floorDrift({ value: 4, norm: "raw", chunks: 1000 }, 1000)?.drifted).toBe(false);
  });
  it("has no verdict without a calibration chunk count (or a zero one)", () => {
    expect(floorDrift({ value: 4, norm: "raw" }, 1300)).toBeUndefined();
    expect(floorDrift({ value: 4, norm: "raw", chunks: 0 }, 1300)).toBeUndefined();
  });
});
