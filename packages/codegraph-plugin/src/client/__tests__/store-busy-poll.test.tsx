/**
 * Folder status polling for a folder another process holds: a SHORT-lived holder keeps the 1 s poll (it converges soon),
 * a LONG-lived owner is polled slowly (60 s), Retry stays usable and is double-submit guarded.
 * See change: codegraph-project-config-wizard (task 3.2; spec "Long-lived holder").
 */
import { act, cleanup, render, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CodegraphBinaryState, CodegraphStatus } from "../../shared/codegraph-plugin-types.js";
import { LONG_LIVED_POLL_MS, POLL_MS, resetCodegraphStores, useCodegraphStats } from "../useCodegraphStats.js";

beforeEach(() => resetCodegraphStores());
afterEach(() => {
  cleanup();
  resetCodegraphStores();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const resp = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, statusText: "", headers: new Headers({ "content-type": "application/json" }), json: async () => body }) as unknown as Response;
const READY = { initialized: true, ready: true, rebuildInProgress: false, fileCount: 10, nodeCount: 100, lastIndexed: null, pending: { added: 0, modified: 0, removed: 0 }, pendingTotal: 0, languages: [] };
const status = (over: Partial<CodegraphStatus> = {}): CodegraphStatus => ({ folderMissing: false, index: READY, indexing: false, jobStatus: "idle", ...over });
const BIN: CodegraphBinaryState = { available: true, path: "/b", rung: "path", version: "1", rejected: [] };
const SHORT = { lockHolder: { pid: 7, kind: "short-lived" as const } };
const LONG = { lockHolder: { pid: 8, kind: "long-lived" as const } };

function serve(next: () => CodegraphStatus) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith("/api/codegraph/binary")) return resp(BIN);
    if (init?.method === "POST") return resp({ status: "running", jobId: "codegraph-1", kind: "index" }, 202);
    return resp(next());
  });
  (globalThis as { fetch?: unknown }).fetch = f;
  return f;
}
const statusCalls = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter((c) => String(c[0]).startsWith("/api/codegraph/status")).length;
const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

function Probe({ onRun }: { onRun?: (run: (k: "init" | "sync" | "index") => void) => void }): React.ReactElement {
  const s = useCodegraphStats("/repo/a");
  onRun?.(s.run);
  return <div data-testid="probe" data-holder={s.status?.lockHolder?.kind ?? ""} data-acting={String(s.acting)} />;
}

describe("polling a folder held by another process", () => {
  it("keeps polling every POLL_MS while a short-lived holder is live, and stops when it is gone", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    const f = serve(() => (++n < 4 ? status(SHORT) : status()));
    const { getByTestId } = render(<Probe />);
    await waitFor(() => expect(getByTestId("probe").dataset.holder).toBe("short-lived"));
    await tick(POLL_MS);
    await tick(POLL_MS);
    await tick(POLL_MS);
    await waitFor(() => expect(getByTestId("probe").dataset.holder).toBe(""));
    const settled = statusCalls(f);
    await tick(POLL_MS * 5);
    expect(statusCalls(f)).toBe(settled);
  });

  it("polls a long-lived owner only every LONG_LIVED_POLL_MS (60 s)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    expect(LONG_LIVED_POLL_MS).toBe(60_000);
    const f = serve(() => status(LONG));
    const { getByTestId } = render(<Probe />);
    await waitFor(() => expect(getByTestId("probe").dataset.holder).toBe("long-lived"));
    expect(statusCalls(f)).toBe(1);
    await tick(POLL_MS * 30);
    expect(statusCalls(f)).toBe(1); // not at the fast cadence
    await tick(LONG_LIVED_POLL_MS - POLL_MS * 30);
    expect(statusCalls(f)).toBe(2);
  });

  it("Retry (run) is allowed on a busy folder and a second click while it is in flight is dropped", async () => {
    let post!: () => void;
    const f = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/codegraph/binary")) return resp(BIN);
      if (init?.method === "POST") return new Promise<Response>((r) => (post = () => r(resp({ status: "running", jobId: "codegraph-1", kind: "index" }, 202))));
      return resp(status(SHORT));
    });
    (globalThis as { fetch?: unknown }).fetch = f;
    let run!: (k: "index") => void;
    const { getByTestId } = render(<Probe onRun={(r) => (run = r as typeof run)} />);
    await waitFor(() => expect(getByTestId("probe").dataset.holder).toBe("short-lived"));
    act(() => run("index"));
    act(() => run("index"));
    await waitFor(() => expect(getByTestId("probe").dataset.acting).toBe("true"));
    post();
    await waitFor(() => expect(getByTestId("probe").dataset.acting).toBe("false"));
    expect(f.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST")).toHaveLength(1);
  });

  it("Retry still posts when another process is rebuilding: busy (short-lived holder) outranks rebuildInProgress", async () => {
    const f = serve(() => status({ ...SHORT, index: { ...READY, rebuildInProgress: true } }));
    let run!: (k: "index") => void;
    const { getByTestId } = render(<Probe onRun={(r) => (run = r as typeof run)} />);
    await waitFor(() => expect(getByTestId("probe").dataset.holder).toBe("short-lived"));
    act(() => run("index"));
    await waitFor(() => expect(f.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST")).toHaveLength(1));
  });

  it("run is still dropped while our own job is indexing, or for an unattributed rebuild (no holder)", async () => {
    for (const s of [status({ indexing: true }), status({ index: { ...READY, rebuildInProgress: true } })]) {
      resetCodegraphStores();
      const f = serve(() => s);
      let run!: (k: "index") => void;
      const { getByTestId, unmount } = render(<Probe onRun={(r) => (run = r as typeof run)} />);
      await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).startsWith("/api/codegraph/status"))).toBe(true));
      await waitFor(() => expect(getByTestId("probe")).toBeTruthy());
      await act(async () => void (await new Promise((r) => setTimeout(r, 20))));
      act(() => run("index"));
      expect(f.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST")).toHaveLength(0);
      unmount();
    }
  });
});
