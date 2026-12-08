/**
 * Bounded and abortable calls (test-plan #BX3). See change: add-dashboard-browser-tool.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeHarness, resetBrowserState } from "./browser-tool-harness.js";

beforeEach(() => {
  resetBrowserState();
  vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

const slowOn = (verb: string, ms: number | "never") => (argv: string[]) => {
  if (!argv.includes(verb)) return undefined;
  return ms === "never" ? new Promise<never>(() => {}) : new Promise((r) => setTimeout(() => r({ code: 0, stdout: "done" }), ms));
};

describe("timeout and abort", () => {
  it("(a) exits at 59.9 s → normal result", async () => {
    const h = makeHarness(slowOn("snapshot", 59_900));
    const p = h.run("snapshot");
    await vi.advanceTimersByTimeAsync(60_000);
    expect((await p).isError).toBeFalsy();
  });

  it("(b) never exits → 'timed out' at 60 s; next call still works", async () => {
    let hang = true;
    const h = makeHarness((argv) => (hang && argv.includes("snapshot") ? new Promise<never>(() => {}) : undefined));
    const p = h.run("snapshot");
    await vi.advanceTimersByTimeAsync(60_001);
    const r = await p;
    expect(r.isError).toBe(true);
    expect(h.text(r)).toContain("timed out");
    hang = false;
    expect((await h.run("get title")).isError).toBeFalsy();
  });

  it("passes the 60 s timeout and the signal to exec", async () => {
    const h = makeHarness();
    const ac = new AbortController();
    await h.run("snapshot", { signal: ac.signal });
    const call = h.exec.mock.calls.find((c) => (c[1] as string[]).includes("snapshot"));
    expect(call?.[2]).toMatchObject({ timeout: 60_000, signal: ac.signal });
  });

  it("(c) aborted at t=1 s → 'aborted', not 'timed out'", async () => {
    const h = makeHarness(slowOn("snapshot", "never"));
    const ac = new AbortController();
    const p = h.run("snapshot", { signal: ac.signal });
    await vi.advanceTimersByTimeAsync(1_000);
    ac.abort();
    const r = await p;
    expect(h.text(r)).toContain("aborted");
    expect(h.text(r)).not.toContain("timed out");
  });

  it("(d) already aborted → 'aborted' with 0 exec calls", async () => {
    const h = makeHarness();
    const ac = new AbortController();
    ac.abort();
    const r = await h.run("snapshot", { signal: ac.signal });
    expect(h.text(r)).toContain("aborted");
    expect(h.calls).toEqual([]);
  });
});
