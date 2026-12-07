/**
 * Shutdown close timeout and fault tolerance (test-plan #BP1). See change: add-dashboard-browser-tool.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeHarness, resetBrowserState } from "./browser-tool-harness.js";

beforeEach(() => {
  resetBrowserState();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

async function used(closeImpl: (argv: string[]) => unknown) {
  const h = makeHarness((argv) => (argv.includes("close") ? (closeImpl(argv) as never) : undefined));
  await h.run("open https://x");
  return h;
}

describe("close at shutdown", () => {
  it("(a) never resolving → settles by 5 s, no throw", async () => {
    const h = await used(() => new Promise(() => {}));
    let settled = false;
    const p = h.shutdown("quit").then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(4_999);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(2);
    await p;
    expect(settled).toBe(true);
    expect(h.calls.filter((c) => c.includes("close"))).toHaveLength(1);
  });

  it("(b) rejecting and (c) ENOENT never throw", async () => {
    for (const impl of [() => Promise.reject(new Error("boom")), () => ({ code: 127, stderr: "ENOENT" })]) {
      resetBrowserState();
      const h = await used(impl);
      await expect(h.shutdown("quit")).resolves.toBeUndefined();
      expect(h.calls.filter((c) => c.includes("close"))).toHaveLength(1);
    }
  });

  it("(d) resolving at 4.9 s completes normally, no retry", async () => {
    const h = await used(() => new Promise((r) => setTimeout(() => r({ code: 0, stdout: "closed" }), 4_900)));
    const p = h.shutdown("quit");
    await vi.advanceTimersByTimeAsync(4_900);
    await p;
    await vi.advanceTimersByTimeAsync(6_000);
    expect(h.calls.filter((c) => c.includes("close"))).toHaveLength(1);
  });
});
