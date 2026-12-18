/**
 * Package queue mirror: state follows server frames; no FIFO, dedupe or 409 retry.
 * See changes: rework-addons-browse-tab (D5), addons-queue-strip-and-result-banners (D4, D7).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { packageQueue } from "../package/package-queue.js";
import { notificationStack } from "../state/notification-stack.js";

const job = (id: string, source: string, action = "install", extra: Record<string, unknown> = {}) => ({
  id,
  kind: "package" as const,
  action,
  source,
  label: `${action} ${source}`,
  position: 0,
  ...extra,
});

function pkgEvent(detail: Record<string, unknown>) {
  window.dispatchEvent(new CustomEvent("pi-package-event", { detail }));
}
const queueState = (running: any, queued: any[] = []) => pkgEvent({ type: "package_queue_state", running, queued });
const complete = (operationId: string, source: string, success = true, extra: Record<string, unknown> = {}) =>
  pkgEvent({ type: "package_operation_complete", operationId, action: "install", source, scope: "global", success, ...extra });

const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

beforeEach(() => {
  packageQueue.__resetForTests();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("package queue mirror", () => {
  it("marks (source, action) queued before the POST resolves", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    packageQueue.enqueue({ source: "npm:a", action: "install", scope: "global" });
    expect(packageQueue.getStateForSource("npm:a")).toBe("queued");
  });

  it("the 202 only records the id and never downgrades a state a frame already set", async () => {
    let release!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>((r) => { release = r; })));
    packageQueue.enqueue({ source: "npm:a", action: "install", scope: "global" });
    queueState(job("op-1", "npm:a"));
    expect(packageQueue.getStateForSource("npm:a")).toBe("running");
    complete("op-1", "npm:a");
    queueState(null);
    expect(packageQueue.getStateForSource("npm:a")).toBe("success");
    release(json({ success: true, data: { operationId: "op-1", position: 0 } }));
    await flush();
    expect(packageQueue.getStateForSource("npm:a")).toBe("success");
  });

  it("shows running/queued from package_queue_state and counts the depth", () => {
    queueState(job("1", "npm:a"), [job("2", "npm:b"), job("3", "npm:c")]);
    expect(packageQueue.getStateForSource("npm:a")).toBe("running");
    expect(packageQueue.getStateForSource("npm:b")).toBe("queued");
    expect(packageQueue.getQueueDepth()).toBe(2);
    expect(packageQueue.isAnyRunning()).toBe(true);
    queueState(null);
    expect(packageQueue.getStateForSource("npm:b")).toBe("idle");
    expect(packageQueue.isAnyRunning()).toBe(false);
  });

  it("keeps the latest progress line as the running message", () => {
    queueState(job("1", "npm:a"));
    pkgEvent({ type: "package_progress", operationId: "1", event: { type: "progress", action: "install", source: "npm:a", message: "added 12 packages" } });
    expect(packageQueue.getMessageForSource("npm:a")).toBe("added 12 packages");
  });

  it("a failed completion becomes a sticky error with the server text", () => {
    queueState(job("1", "npm:a"));
    complete("1", "npm:a", false, { error: "npm ERR! 404" });
    queueState(null);
    expect(packageQueue.getStateForSource("npm:a")).toBe("error");
    expect(packageQueue.getMessageForSource("npm:a")).toBe("npm ERR! 404");
    expect(packageQueue.getSourceOp("npm:a")).toEqual({ action: "install", status: "error" });
  });

  it("a cancelled completion settles to idle, not an error", () => {
    queueState(job("1", "npm:a"), [job("2", "npm:b")]);
    complete("2", "npm:b", false, { cancelled: true });
    queueState(job("1", "npm:a"));
    expect(packageQueue.getStateForSource("npm:b")).toBe("idle");
  });

  it("notifies completion listeners on success only", () => {
    const cb = vi.fn();
    packageQueue.onAnyCompletion(cb);
    queueState(job("1", "npm:a"));
    complete("1", "npm:a", false, { error: "x" });
    expect(cb).not.toHaveBeenCalled();
    complete("2", "npm:b");
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("a POST failure shows the server error and leaves no queued mark", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ success: false, error: "bad source" }, 400)));
    packageQueue.enqueue({ source: "npm:a", action: "install", scope: "global" });
    await flush();
    expect(packageQueue.getStateForSource("npm:a")).toBe("error");
    expect(packageQueue.getMessageForSource("npm:a")).toBe("bad source");
  });

  it("a 409 is an error, never retried", async () => {
    const fetchMock = vi.fn(async () => json({ success: false, error: "Server busy" }, 409));
    vi.stubGlobal("fetch", fetchMock);
    packageQueue.enqueue({ source: "npm:a", action: "install", scope: "global" });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(packageQueue.getStateForSource("npm:a")).toBe("error");
  });

  it("two enqueues of the same (source, action) both POST: the server dedupes", async () => {
    const fetchMock = vi.fn(async () => json({ success: true, data: { operationId: "op-1", position: 0, deduped: true } }, 202));
    vi.stubGlobal("fetch", fetchMock);
    packageQueue.enqueue({ source: "npm:a", action: "install", scope: "global" });
    packageQueue.enqueue({ source: "npm:a", action: "install", scope: "global" });
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  // fix-addons-browse-schema-drift test-plan #7: Install on A, then "Install all missing" (A, B).
  it("a bulk install overlapping a queued manual install runs A once", async () => {
    const fetchMock = vi.fn(async (_url: string, init: RequestInit) => {
      const { source } = JSON.parse(String(init.body));
      return json({ success: true, data: { operationId: `op-${source}`, position: 0 } }, 202);
    });
    vi.stubGlobal("fetch", fetchMock);
    packageQueue.enqueue({ source: "npm:a", action: "install", scope: "global" });
    for (const source of ["npm:a", "npm:b"]) packageQueue.enqueue({ source, action: "install", scope: "global" });
    await flush();
    const bodies = fetchMock.mock.calls.map((c) => JSON.parse(String(c[1].body)));
    const aBodies = bodies.filter((b) => b.source === "npm:a");
    // Both POSTs for A carry the same dedupe key, so the server keeps one job.
    expect(aBodies).toHaveLength(2);
    expect(aBodies[1]).toEqual(aBodies[0]);
    queueState(job("op-npm:a", "npm:a"), [job("op-npm:b", "npm:b")]);
    expect(packageQueue.getStateForSource("npm:a")).toBe("running");
    expect(packageQueue.getQueueDepth()).toBe(1);
  });

  it("getSourceOp prefers install over other pending actions", () => {
    queueState(job("1", "npm:a", "update"), [job("2", "npm:a", "install")]);
    expect(packageQueue.getSourceOp("npm:a")).toEqual({ action: "install", status: "queued" });
  });
});

describe("cancel", () => {
  it("sends DELETE with the id of the queued job for (source, action) only", async () => {
    const fetchMock = vi.fn(async () => json({ success: true }));
    vi.stubGlobal("fetch", fetchMock);
    queueState(job("0", "npm:x"), [job("u1", "npm:foo", "update"), job("r1", "npm:foo", "remove")]);
    await packageQueue.cancel("npm:foo", "remove");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/packages/queue/r1");
    expect(init.method).toBe("DELETE");
    expect(packageQueue.getStateForSource("npm:foo")).toBe("queued");
  });

  it("does nothing for a source with no queued job", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    queueState(job("1", "npm:a"));
    await packageQueue.cancel("npm:a");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("reconnect resync", () => {
  it("an empty server queue settles stale queued and running rows to idle", async () => {
    queueState(job("1", "npm:b"), [job("2", "npm:a")]);
    vi.stubGlobal("fetch", vi.fn(async () => json({ success: true, data: { running: null, queued: [] } })));
    window.dispatchEvent(new Event("pi-ws-open"));
    await flush();
    expect(packageQueue.getStateForSource("npm:a")).toBe("idle");
    expect(packageQueue.getStateForSource("npm:b")).toBe("idle");
    expect(packageQueue.getQueueDepth()).toBe(0);
  });
});

const run = (over: Record<string, unknown> = {}) => ({
  id: "run-1",
  phase: "ended",
  endId: "aaaaaaaa-1",
  total: 2,
  finished: 2,
  succeeded: 2,
  succeededActions: ["install"],
  failed: [],
  failedCount: 0,
  current: null,
  ...over,
});
const offer = (endId = "aaaaaaaa-1") => ({ endId, packages: true, piCore: false });
const stateWithRun = (r: unknown, o: unknown) =>
  pkgEvent({ type: "package_queue_state", running: null, queued: [], run: r, reloadOffer: o });
const stackTexts = () => notificationStack.getSnapshot().entries.map((e) => e.text);

describe("run state and the reload answer", () => {
  beforeEach(() => notificationStack.__resetForTests());

  it("keeps run + reloadOffer from package_queue_state; a frame without them clears both", () => {
    stateWithRun(run(), offer());
    expect(packageQueue.getView().run?.id).toBe("run-1");
    expect(packageQueue.getView().reloadOffer?.endId).toBe("aaaaaaaa-1");
    queueState(null);
    expect(packageQueue.getView().run).toBeNull();
    expect(packageQueue.getView().reloadOffer).toBeNull();
  });

  it("F9: a client that loads later rebuilds run + offer from GET /api/packages/queue alone", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ success: true, data: { running: null, queued: [], run: run(), reloadOffer: offer() } })));
    window.dispatchEvent(new Event("pi-ws-open"));
    await flush();
    expect(packageQueue.getView().run?.phase).toBe("ended");
    expect(packageQueue.getView().reloadOffer?.endId).toBe("aaaaaaaa-1");
  });

  it("answerRun posts the current endId and reload flag", async () => {
    const fetchMock = vi.fn(async () => json({ success: true }));
    vi.stubGlobal("fetch", fetchMock);
    stateWithRun(run(), offer());
    await packageQueue.answerRun(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain("/api/packages/queue/reload");
    expect(JSON.parse(init.body as string)).toEqual({ endId: "aaaaaaaa-1", reload: true });
    expect(stackTexts()).toEqual([]);
  });

  it("X9a: 409 and the run is gone after the re-read → info banner 'This question is no longer open.'", async () => {
    stateWithRun(run(), offer());
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? json({ success: false }, 409)
        : json({ success: true, data: { running: null, queued: [], run: null, reloadOffer: null } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await packageQueue.answerRun(true);
    expect(packageQueue.getView().run).toBeNull();
    expect(stackTexts()).toEqual(["This question is no longer open."]);
    expect(notificationStack.getSnapshot().entries[0].variant).toBe("info");
  });

  it("X9b: 409 and the run re-opened running → no banner; the state shows the running run", async () => {
    stateWithRun(run(), offer());
    const running = run({ phase: "running", endId: null, total: 3, finished: 2, succeeded: 2, current: { label: "c", action: "install" } });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method === "POST"
          ? json({ success: false }, 409)
          : json({ success: true, data: { running: null, queued: [], run: running, reloadOffer: null } }),
      ),
    );
    await packageQueue.answerRun(true);
    expect(packageQueue.getView().run?.phase).toBe("running");
    expect(stackTexts()).toEqual([]);
  });

  it("X10: × on a failure-only ended run posts { endId, reload: false }; after the re-read it is gone", async () => {
    stateWithRun(run({ succeeded: 0, succeededActions: [], failedCount: 2, finished: 2, failed: [{ id: "1", label: "a", action: "install" }] }), null);
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? json({ success: true })
        : json({ success: true, data: { running: null, queued: [], run: null, reloadOffer: null } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    await packageQueue.answerRun(false);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ endId: "aaaaaaaa-1", reload: false });
    await packageQueue.resync();
    expect(packageQueue.getView().run).toBeNull();
  });

  it("answerRun without an ended run does nothing", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await packageQueue.answerRun(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
