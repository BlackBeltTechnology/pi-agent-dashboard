/**
 * Pi-core rows of the package queue mirror. The POST waits for the server job and carries the
 * result; the `pi_core_update_complete` frame is ignored. See change: rework-addons-browse-tab.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { packageQueue, piCoreSource } from "../package/package-queue.js";

const PI = "@earendil-works/pi-coding-agent";
const DASH = "@blackbelt-technology/pi-agent-dashboard";
const PI_SRC = piCoreSource(PI);

const json = (payload: unknown, status = 200) =>
  new Response(JSON.stringify(payload), { status, headers: { "Content-Type": "application/json" } });
const flush = async () => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};
function deferred() {
  let resolve!: (r: Response) => void;
  const p = new Promise<Response>((r) => { resolve = r; });
  return { p, resolve };
}
const piCoreEvent = (detail: Record<string, unknown>) =>
  window.dispatchEvent(new CustomEvent("pi-core-event", { detail }));

beforeEach(() => packageQueue.__resetForTests());
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("pi-core POST", () => {
  it("is queued while the POST is pending and succeeds from the response", async () => {
    const d = deferred();
    const fetchMock = vi.fn(() => d.p);
    vi.stubGlobal("fetch", fetchMock);
    packageQueue.coreUpdate([PI]);
    expect(packageQueue.getStateForSource(PI_SRC)).toBe("queued");
    expect(JSON.parse((fetchMock.mock.calls[0] as any)[1].body)).toEqual({ packages: [PI] });
    d.resolve(json({ success: true, data: { results: [{ name: PI, success: true }] } }));
    await flush();
    expect(packageQueue.getStateForSource(PI_SRC)).toBe("success");
  });

  it("shows running when the server frame lists the exclusive job", () => {
    packageQueue.coreUpdate([PI]);
    window.dispatchEvent(new CustomEvent("pi-package-event", {
      detail: { type: "package_queue_state", running: { id: "j", kind: "exclusive", label: "pi-core update", source: `pi-core:${PI}`, position: 0 }, queued: [] },
    }));
    expect(packageQueue.getStateForSource(PI_SRC)).toBe("running");
  });

  it("ignores pi_core_update_complete (the POST carries the result)", async () => {
    const d = deferred();
    vi.stubGlobal("fetch", vi.fn(() => d.p));
    packageQueue.coreUpdate([PI]);
    piCoreEvent({ type: "pi_core_update_complete", results: [{ name: PI, success: true }], sessionsReloaded: 0 });
    expect(packageQueue.getStateForSource(PI_SRC)).toBe("queued");
  });

  it("one POST covers every name and each row gets its own result", async () => {
    const fetchMock = vi.fn(async () =>
      json({ success: true, data: { results: [{ name: PI, success: true }, { name: DASH, success: false, error: "EACCES" }] } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    packageQueue.coreUpdate([PI, DASH]);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(packageQueue.getStateForSource(PI_SRC)).toBe("success");
    expect(packageQueue.getStateForSource(piCoreSource(DASH))).toBe("error");
    expect(packageQueue.getMessageForSource(piCoreSource(DASH))).toBe("EACCES");
  });

  it("400 unknown shows the server text verbatim after one POST", async () => {
    const fetchMock = vi.fn(async () => json({ success: false, error: "Unknown package(s): x" }, 400));
    vi.stubGlobal("fetch", fetchMock);
    packageQueue.coreUpdate([PI]);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(packageQueue.getMessageForSource(PI_SRC)).toBe("Unknown package(s): x");
  });

  it("an empty results list is success, not an error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ success: true, data: { results: [] } })));
    packageQueue.coreUpdate([PI]);
    await flush();
    expect(packageQueue.getStateForSource(PI_SRC)).toBe("success");
    expect(packageQueue.getMessageForSource(PI_SRC)).toBe("Already up to date");
  });

  it("a per-package failure shows results[0].error verbatim after one POST", async () => {
    const fetchMock = vi.fn(async () => json({ success: true, data: { results: [{ name: PI, success: false, error: "pnpm store prune needed" }] } }));
    vi.stubGlobal("fetch", fetchMock);
    packageQueue.coreUpdate([PI]);
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(packageQueue.getStateForSource(PI_SRC)).toBe("error");
    expect(packageQueue.getMessageForSource(PI_SRC)).toBe("pnpm store prune needed");
  });

  it("a dropped request is unknown: no error text, versions are re-read", async () => {
    const seen: string[] = [];
    const h = (e: Event) => seen.push((e as CustomEvent).detail?.type);
    window.addEventListener("pi-core-event", h);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));
    packageQueue.coreUpdate([PI]);
    await flush();
    window.removeEventListener("pi-core-event", h);
    expect(packageQueue.getStateForSource(PI_SRC)).toBe("idle");
    expect(packageQueue.getMessageForSource(PI_SRC)).toBe("");
    expect(seen).toContain("pi_core_refresh_needed");
  });

  it("pi_core_update_progress sets the row's message while running", () => {
    packageQueue.coreUpdate([PI]);
    window.dispatchEvent(new CustomEvent("pi-package-event", {
      detail: { type: "package_queue_state", running: { id: "j", kind: "exclusive", label: "pi-core update", source: `pi-core:${PI}`, position: 0 }, queued: [] },
    }));
    piCoreEvent({ type: "pi_core_update_progress", name: PI, phase: "output", message: "added 12 packages" });
    expect(packageQueue.getMessageForSource(PI_SRC)).toBe("added 12 packages");
  });

  it("a server restart (empty queue) keeps a row whose POST is still pending busy", async () => {
    const d = deferred();
    vi.stubGlobal("fetch", vi.fn(() => d.p));
    packageQueue.coreUpdate([PI]);
    window.dispatchEvent(new CustomEvent("pi-package-event", { detail: { type: "package_queue_state", running: null, queued: [] } }));
    expect(packageQueue.getStateForSource(PI_SRC)).toBe("queued");
  });
});
