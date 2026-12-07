/**
 * useCodegraphStats / useCodegraphBinary — fetch, 1s poll while a job runs, poll-miss tolerance,
 * double-submit guard, denied, and convergence on a binary change (tasks 5.3, 6.5).
 * See change: add-codegraph-code-plane.
 */
import { act, cleanup, render, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CodegraphBinaryState, CodegraphStatus } from "../../shared/codegraph-plugin-types.js";
import { useCodegraphBinary } from "../useCodegraphBinary.js";
import { MAX_POLL_MISSES, POLL_MS, resetCodegraphStores, useCodegraphStats } from "../useCodegraphStats.js";

beforeEach(() => {
  resetCodegraphStores();
});
afterEach(() => {
  cleanup();
  resetCodegraphStores();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const resp = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, statusText: "", headers: new Headers({ "content-type": "application/json" }), json: async () => body }) as unknown as Response;

const READY = { initialized: true, ready: true, rebuildInProgress: false, fileCount: 10, nodeCount: 100, lastIndexed: null, pending: { added: 0, modified: 0, removed: 0 }, pendingTotal: 0, languages: ["TypeScript"] };
function status(over: Partial<CodegraphStatus> = {}): CodegraphStatus {
  return { folderMissing: false, index: READY, indexing: false, jobStatus: "idle", ...over };
}
const BIN_OK: CodegraphBinaryState = { available: true, path: "/usr/bin/codegraph", rung: "path", version: "1.6.7", rejected: [] };
const BIN_NONE: CodegraphBinaryState = { available: false, reason: "none", installHint: "npm i -g", rejected: [] };

type Route = (url: string, init?: RequestInit) => Response | Promise<Response>;
function routeFetch(route: Route) {
  const f = vi.fn(async (url: string, init?: RequestInit) => route(url, init));
  (globalThis as { fetch?: unknown }).fetch = f;
  return f;
}
const statusCalls = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter((c) => String(c[0]).startsWith("/api/codegraph/status")).length;

function Probe({ cwd, onRun }: { cwd: string; onRun?: (run: (k: "init" | "sync" | "index") => void) => void }): React.ReactElement {
  const s = useCodegraphStats(cwd);
  onRun?.(s.run);
  return (
    <div
      data-testid="probe"
      data-loading={String(s.loading)}
      data-indexing={String(s.status?.indexing ?? "")}
      data-files={s.status?.index?.fileCount ?? ""}
      data-error={s.error ?? ""}
      data-denied={String(s.denied)}
      data-acting={String(s.acting)}
      data-action-error={s.actionError ?? ""}
    />
  );
}

describe("useCodegraphStats", () => {
  it("fetches the folder status once and exposes it", async () => {
    const f = routeFetch((url) => (url.startsWith("/api/codegraph/binary") ? resp(BIN_OK) : resp(status())));
    const { getByTestId } = render(<Probe cwd="/repo/a" />);
    await waitFor(() => expect(getByTestId("probe").dataset.files).toBe("10"));
    expect(getByTestId("probe").dataset.loading).toBe("false");
    expect(statusCalls(f)).toBe(1);
  });

  it("two consumers of one folder share ONE fetch", async () => {
    const f = routeFetch((url) => (url.startsWith("/api/codegraph/binary") ? resp(BIN_OK) : resp(status())));
    render(
      <>
        <Probe cwd="/repo/a" />
        <Probe cwd="/repo/a" />
      </>,
    );
    await waitFor(() => expect(statusCalls(f)).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 30));
    expect(statusCalls(f)).toBe(1);
  });

  it("polls every POLL_MS while a job runs and stops once it settles", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    const f = routeFetch((url) => {
      if (url.startsWith("/api/codegraph/binary")) return resp(BIN_OK);
      n += 1;
      return resp(n < 3 ? status({ indexing: true, jobStatus: "running", jobKind: "init" }) : status());
    });
    const { getByTestId } = render(<Probe cwd="/repo/a" />);
    await waitFor(() => expect(getByTestId("probe").dataset.indexing).toBe("true"));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS);
    });
    await waitFor(() => expect(getByTestId("probe").dataset.indexing).toBe("false"));
    const settled = statusCalls(f);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS * 3);
    });
    expect(statusCalls(f)).toBe(settled); // idle ⇒ no poll
  });

  it("also polls while the index itself reports a rebuild in progress", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const f = routeFetch((url) => (url.startsWith("/api/codegraph/binary") ? resp(BIN_OK) : resp(status({ index: { ...READY, ready: false, rebuildInProgress: true } }))));
    render(<Probe cwd="/repo/a" />);
    await waitFor(() => expect(statusCalls(f)).toBe(1));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(POLL_MS);
    });
    expect(statusCalls(f)).toBeGreaterThanOrEqual(2);
  });

  it("tolerates lone poll misses; surfaces `error` only after MAX_POLL_MISSES consecutive failures", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const f = routeFetch((url) => (url.startsWith("/api/codegraph/binary") ? resp(BIN_OK) : resp({ error: "boom" }, 500)));
    const { getByTestId } = render(<Probe cwd="/repo/a" />);
    await waitFor(() => expect(statusCalls(f)).toBe(1));
    expect(getByTestId("probe").dataset.error).toBe("");
    for (let i = 1; i < MAX_POLL_MISSES; i++) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(POLL_MS);
      });
    }
    await waitFor(() => expect(getByTestId("probe").dataset.error).toBe("boom"));
    expect(getByTestId("probe").dataset.loading).toBe("false");
  });

  it("a 403 refusal is `denied`, not an error, and polling stops", async () => {
    const f = routeFetch((url) => (url.startsWith("/api/codegraph/binary") ? resp(BIN_OK) : resp({ error: "cwd-not-allowed" }, 403)));
    const { getByTestId } = render(<Probe cwd="/repo/a" />);
    await waitFor(() => expect(getByTestId("probe").dataset.denied).toBe("true"));
    expect(getByTestId("probe").dataset.error).toBe("");
    await new Promise((r) => setTimeout(r, 30));
    expect(statusCalls(f)).toBe(1);
  });

  it("run() posts the job, guards a double click, and refetches", async () => {
    let running = false;
    let resolvePost!: () => void;
    const f = routeFetch((url, init) => {
      if (url.startsWith("/api/codegraph/binary")) return resp(BIN_OK);
      if (init?.method === "POST") {
        return new Promise<Response>((r) => {
          resolvePost = () => {
            running = true;
            r(resp({ status: "running", jobId: "codegraph-1", kind: "init" }, 202));
          };
        });
      }
      return resp(status(running ? { indexing: true, jobStatus: "running", jobKind: "init" } : {}));
    });
    let run!: (k: "init" | "sync" | "index") => void;
    const { getByTestId } = render(<Probe cwd="/repo/a" onRun={(r) => (run = r)} />);
    await waitFor(() => expect(getByTestId("probe").dataset.files).toBe("10"));
    act(() => {
      run("init");
      run("init");
    });
    await waitFor(() => expect(getByTestId("probe").dataset.acting).toBe("true"));
    const posts = () => f.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST").length;
    expect(posts()).toBe(1);
    await act(async () => resolvePost());
    await waitFor(() => expect(getByTestId("probe").dataset.indexing).toBe("true"));
    expect(getByTestId("probe").dataset.acting).toBe("false");
  });

  it("a rejected POST surfaces actionError; binary-unavailable also re-probes the host binary", async () => {
    const f = routeFetch((url, init) => {
      if (url.startsWith("/api/codegraph/binary")) return resp(url.includes("refresh=1") ? BIN_NONE : BIN_OK);
      if (init?.method === "POST") return resp({ error: "binary-unavailable" }, 409);
      return resp(status());
    });
    let run!: (k: "init" | "sync" | "index") => void;
    const { getByTestId } = render(<Probe cwd="/repo/a" onRun={(r) => (run = r)} />);
    await waitFor(() => expect(getByTestId("probe").dataset.files).toBe("10"));
    act(() => run("sync"));
    await waitFor(() => expect(getByTestId("probe").dataset.actionError).toBe("binary-unavailable"));
    await waitFor(() => expect(f.mock.calls.some((c) => String(c[0]).includes("refresh=1"))).toBe(true));
  });

  it("a null cwd stays inert (no fetch)", async () => {
    const f = routeFetch(() => resp(status()));
    function Inert(): React.ReactElement {
      const s = useCodegraphStats(null);
      return <div data-testid="inert" data-loading={String(s.loading)} />;
    }
    render(<Inert />);
    await new Promise((r) => setTimeout(r, 20));
    expect(f).not.toHaveBeenCalled();
  });

  it("converges after an install: a binary flip refetches the folder status without a reload", async () => {
    let installed = false;
    const f = routeFetch((url, init) => {
      if (url === "/api/codegraph/binary/install" && init?.method === "POST") {
        installed = true;
        return resp({ binary: BIN_OK });
      }
      if (url.startsWith("/api/codegraph/binary")) return resp(installed ? BIN_OK : BIN_NONE);
      return resp(installed ? status() : status({ index: null }));
    });
    let install!: () => Promise<void>;
    function Both(): React.ReactElement {
      const b = useCodegraphBinary();
      const s = useCodegraphStats("/repo/a");
      install = b.install;
      return <div data-testid="both" data-available={String(b.binary?.available ?? "")} data-index={s.status?.index ? "yes" : "no"} />;
    }
    const { getByTestId } = render(<Both />);
    await waitFor(() => expect(getByTestId("both").dataset.available).toBe("false"));
    await waitFor(() => expect(getByTestId("both").dataset.index).toBe("no"));
    const before = statusCalls(f);
    await act(async () => {
      await install();
    });
    await waitFor(() => expect(getByTestId("both").dataset.available).toBe("true"));
    await waitFor(() => expect(getByTestId("both").dataset.index).toBe("yes"));
    expect(statusCalls(f)).toBeGreaterThan(before);
  });
});

describe("useCodegraphBinary", () => {
  function Bin(): React.ReactElement {
    const b = useCodegraphBinary();
    return (
      <div
        data-testid="bin"
        data-loading={String(b.loading)}
        data-available={String(b.binary?.available ?? "")}
        data-error={b.error ?? ""}
        data-installing={String(b.installing)}
        data-install-error={b.installError?.code ?? ""}
        data-installed={String(b.installed)}
      >
        <button type="button" data-testid="reprobe" onClick={() => void b.reprobe()} />
        <button type="button" data-testid="install" onClick={() => void b.install()} />
      </div>
    );
  }

  it("probes once for any number of consumers (host fact, shared)", async () => {
    const f = routeFetch(() => resp(BIN_OK));
    render(
      <>
        <Bin />
        <Bin />
        <Bin />
      </>,
    );
    await waitFor(() => expect(f.mock.calls.length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 30));
    expect(f.mock.calls.length).toBe(1);
    expect(f.mock.calls[0][0]).toBe("/api/codegraph/binary");
  });

  it("Re-probe asks the server to refresh", async () => {
    const f = routeFetch((url) => resp(url.includes("refresh=1") ? BIN_OK : BIN_NONE));
    const { getAllByTestId } = render(<Bin />);
    await waitFor(() => expect(getAllByTestId("bin")[0].dataset.available).toBe("false"));
    act(() => (getAllByTestId("reprobe")[0] as HTMLButtonElement).click());
    await waitFor(() => expect(getAllByTestId("bin")[0].dataset.available).toBe("true"));
    expect(f.mock.calls.at(-1)?.[0]).toBe("/api/codegraph/binary?refresh=1");
  });

  it("a successful install flips the state and announces it; a typed failure keeps the state", async () => {
    let fail = true;
    routeFetch((_url, init) => {
      if (init?.method === "POST") return fail ? resp({ error: "npm-absent", detail: "npm: not found" }, 409) : resp({ binary: BIN_OK });
      return resp(BIN_NONE);
    });
    const { getAllByTestId } = render(<Bin />);
    const el = () => getAllByTestId("bin")[0];
    await waitFor(() => expect(el().dataset.available).toBe("false"));
    act(() => (getAllByTestId("install")[0] as HTMLButtonElement).click());
    await waitFor(() => expect(el().dataset.installError).toBe("npm-absent"));
    expect(el().dataset.available).toBe("false"); // never claims installed on failure
    expect(el().dataset.installing).toBe("false");
    fail = false;
    act(() => (getAllByTestId("install")[0] as HTMLButtonElement).click());
    await waitFor(() => expect(el().dataset.available).toBe("true"));
    expect(el().dataset.installed).toBe("true");
    expect(el().dataset.installError).toBe("");
  });

  it("a transport failure of the probe itself is `error`, distinct from available:false", async () => {
    routeFetch(() => resp({ error: "boom" }, 500));
    const { getAllByTestId } = render(<Bin />);
    await waitFor(() => expect(getAllByTestId("bin")[0].dataset.error).toBe("boom"));
    expect(getAllByTestId("bin")[0].dataset.available).toBe("");
  });
});
