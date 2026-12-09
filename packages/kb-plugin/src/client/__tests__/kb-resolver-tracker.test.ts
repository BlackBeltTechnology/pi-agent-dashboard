/**
 * Resolver tracker: poll /stats at 1 s for ≤ 30 s, toast with Open once `resolver.sessionId` is known,
 * a toast without action after 30 s (test-plan #F1–#F3, L1 half). Exemplar: kb-api.test.ts.
 * See change: redesign-kb-folder-page-and-stale-resolver (design D7).
 */
import type { ShellToast } from "@blackbelt-technology/dashboard-plugin-runtime";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KbStats } from "../../shared/kb-plugin-types.js";
import { resetResolverTrackers, sessionHref, TRACK_MAX_MS, trackResolverStart } from "../kb-resolver-tracker.js";
import { resetKbStatsStores } from "../kb-stats-store.js";

const stats = (over: Partial<KbStats> = {}): KbStats => ({
  files: 1,
  chunks: 5,
  indexed: true,
  staleCount: 3,
  indexing: false,
  jobStatus: "idle",
  ...over,
});
const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

const texts = { started: 'Started "KB: resolve 36 stale rows"', startedLater: "later", open: "Open" };
let body: KbStats;
let fetchMock: ReturnType<typeof vi.fn>;
let toast: ReturnType<typeof vi.fn<ShellToast>>;
let navigate: ReturnType<typeof vi.fn<(to: string) => void>>;

beforeEach(() => {
  vi.useFakeTimers();
  resetKbStatsStores();
  resetResolverTrackers();
  body = stats({ resolver: { running: true } });
  fetchMock = vi.fn(async () => json(body));
  vi.stubGlobal("fetch", fetchMock);
  toast = vi.fn<ShellToast>();
  navigate = vi.fn<(to: string) => void>();
});
afterEach(() => {
  resetResolverTrackers();
  resetKbStatsStores();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const start = () => trackResolverStart({ cwd: "/repo", name: "n", toast, navigate, texts });

describe("trackResolverStart", () => {
  it("raises one sticky toast with Open once the id is known; Open navigates to the session", async () => {
    start();
    await vi.advanceTimersByTimeAsync(3000);
    expect(toast).not.toHaveBeenCalled(); // no toast before the id
    body = stats({ resolver: { running: true, sessionId: "s-kb" } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(toast).toHaveBeenCalledTimes(1);
    const t = toast.mock.calls[0][0];
    expect(t).toMatchObject({ text: texts.started, variant: "success", noAutoDismiss: true });
    expect(t.action?.label).toBe("Open");
    t.action?.onClick();
    expect(navigate).toHaveBeenCalledWith(sessionHref("s-kb"));
    expect(sessionHref("s a/b")).toBe("/session/s%20a%2Fb");
    // done: no further polling
    const n = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchMock.mock.calls.length).toBe(n);
  });

  it("survives the starter going away: only the module-level state and the passed callbacks are used", async () => {
    start(); // the caller (a dialog) is gone right after this line; nothing here references it
    body = stats({ resolver: { running: true, sessionId: "s-kb" } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("no id for 30 s → one toast without an action", async () => {
    start();
    await vi.advanceTimersByTimeAsync(TRACK_MAX_MS + 1000);
    expect(toast).toHaveBeenCalledTimes(1);
    const t = toast.mock.calls[0][0];
    expect(t.text).toBe("later");
    expect(t.action).toBeUndefined();
    const n = fetchMock.mock.calls.length;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchMock.mock.calls.length).toBe(n);
  });

  it("tolerates a failing poll and keeps trying", async () => {
    fetchMock.mockImplementationOnce(async () => new Response("<html>", { status: 502, headers: { "content-type": "text/html" } }));
    start();
    await vi.advanceTimersByTimeAsync(500);
    body = stats({ resolver: { running: true, sessionId: "s-kb" } });
    await vi.advanceTimersByTimeAsync(1500);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it("a second start for the same folder replaces the first tracker", async () => {
    start();
    const toast2 = vi.fn<ShellToast>();
    trackResolverStart({ cwd: "/repo", name: "n2", toast: toast2, navigate, texts });
    body = stats({ resolver: { running: true, sessionId: "s-2" } });
    await vi.advanceTimersByTimeAsync(1000);
    expect(toast).not.toHaveBeenCalled();
    expect(toast2).toHaveBeenCalledTimes(1);
  });
});
