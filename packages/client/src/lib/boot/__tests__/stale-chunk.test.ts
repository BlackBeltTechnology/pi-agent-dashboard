import { describe, expect, it, vi } from "vitest";
import { isChunkLoadError, reloadOnceForStaleChunk } from "../stale-chunk.js";

function memStorage(initial?: string) {
  let v = initial ?? null;
  return { getItem: () => v, setItem: (_k: string, val: string) => { v = val; } };
}

describe("isChunkLoadError", () => {
  it("matches Chrome, Firefox and Safari dynamic-import failures", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: http://x/assets/a.js"))).toBe(true);
    expect(isChunkLoadError(new TypeError("error loading dynamically imported module"))).toBe(true);
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
  });
  it("ignores other errors", () => {
    expect(isChunkLoadError(new Error("boom"))).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});

describe("reloadOnceForStaleChunk", () => {
  it("reloads the first time", () => {
    const reload = vi.fn();
    expect(reloadOnceForStaleChunk(1_000_000, memStorage(), reload)).toBe(true);
    expect(reload).toHaveBeenCalledOnce();
  });
  it("does not reload again within the cooldown (loop guard)", () => {
    const reload = vi.fn();
    expect(reloadOnceForStaleChunk(1_010_000, memStorage("1000000"), reload)).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
  it("reloads again after the cooldown", () => {
    const reload = vi.fn();
    expect(reloadOnceForStaleChunk(1_100_000, memStorage("1000000"), reload)).toBe(true);
  });
});
