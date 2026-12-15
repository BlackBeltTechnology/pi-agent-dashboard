/**
 * `usePackageOperations.coreUpdate` — the typed pi-core entry point.
 *
 * See change: unify-pi-core-into-package-queue.
 */
import { act, cleanup, render } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { packageQueue } from "../../lib/package/package-queue.js";
import { usePackageOperations } from "../usePackageOperations.js";

const PI = "@earendil-works/pi-coding-agent";
const PI_SRC = `pi-core:${PI}`;

type Api = ReturnType<typeof usePackageOperations>;

function Harness({ onRender }: { onRender: (api: Api) => void }) {
  const ops = usePackageOperations("global");
  onRender(ops);
  return null;
}

function jsonResponse(payload: any, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** Fetch mock whose response resolution is deferred to the test body. */
function makeDeferredFetchMock(payload: any, status = 200) {
  let resolveBody!: (r: Response) => void;
  const bodyPromise = new Promise<Response>((res) => {
    resolveBody = res;
  });
  const fetchMock = vi.fn(async () => bodyPromise);
  return { fetchMock, settle: () => resolveBody(jsonResponse(payload, status)) };
}

async function flush() {
  for (let i = 0; i < 50; i++) await Promise.resolve();
}

describe("usePackageOperations — coreUpdate", () => {
  beforeEach(() => {
    packageQueue.__resetForTests();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("enqueues a pi-core op, holds runningSource until the POST resolves, then succeeds", async () => {
    const { fetchMock, settle } = makeDeferredFetchMock({
      success: true,
      data: { results: [{ name: PI, success: true }] },
    });
    vi.stubGlobal("fetch", fetchMock);

    let api!: Api;
    render(<Harness onRender={(a) => { api = a; }} />);

    await act(async () => {
      api.coreUpdate(PI);
      await flush();
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("/api/pi-core/update");
    expect(JSON.parse(init.body as string)).toEqual({ packages: [PI] });

    expect(api.statusFor(PI_SRC)).toBe("queued");

    await act(async () => {
      settle();
      await flush();
    });

    expect(api.runningSource).toBeNull();
    expect(api.statusFor(PI_SRC)).toBe("success");
  });

  it("surfaces a failed result as an error keyed by the prefixed source", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          success: true,
          data: { results: [{ name: PI, success: false, error: "boom" }] },
        }),
      ),
    );

    let api!: Api;
    render(<Harness onRender={(a) => { api = a; }} />);

    await act(async () => {
      api.coreUpdate(PI);
      await flush();
    });

    expect(api.statusFor(PI_SRC)).toBe("error");
    expect(api.messageFor(PI_SRC)).toBe("boom");
  });

  it("E16: coreUpdate with several names is ONE POST carrying every name", async () => {
    const { fetchMock } = makeDeferredFetchMock({ success: true, data: { results: [] } });
    vi.stubGlobal("fetch", fetchMock);

    let api!: Api;
    render(<Harness onRender={(a) => { api = a; }} />);

    const coreNames = [
      "@earendil-works/pi-coding-agent",
      "@blackbelt-technology/pi-agent-dashboard",
    ];
    await act(async () => {
      api.coreUpdate(coreNames);
      await flush();
    });

    for (const n of coreNames) expect(api.statusFor(`pi-core:${n}`)).toBe("queued");
    expect(api.statusFor("pi-core:@blackbelt-technology/pi-model-proxy")).toBe("idle");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toEqual({ packages: coreNames });
  });

  // test-plan #F3: the progress line is the row's message, and survives unmount/remount.
  it("F3: progress frames set the row message; a remounted component shows the same line", async () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    let api!: Api;
    const { unmount } = render(<Harness onRender={(a) => { api = a; }} />);
    await act(async () => {
      api.install("npm:a");
      await flush();
    });
    await act(async () => {
      window.dispatchEvent(new CustomEvent("pi-package-event", {
        detail: { type: "package_queue_state", running: { id: "op-a", kind: "package", action: "install", source: "npm:a", label: "install npm:a", position: 0 }, queued: [] },
      }));
      window.dispatchEvent(new CustomEvent("pi-package-event", {
        detail: { type: "package_progress", operationId: "op-a", event: { type: "progress", action: "install", source: "npm:a", message: "added 12 packages" } },
      }));
      await flush();
    });
    expect(api.messageFor("npm:a")).toBe("added 12 packages");
    unmount();
    render(<Harness onRender={(a) => { api = a; }} />);
    expect(api.messageFor("npm:a")).toBe("added 12 packages");
    expect(api.operation.message).toBe("added 12 packages");

    // pi-core: the progress frame is the core row's message too.
    await act(async () => {
      api.coreUpdate(PI);
      window.dispatchEvent(new CustomEvent("pi-package-event", {
        detail: { type: "package_queue_state", running: { id: "c", kind: "exclusive", label: "pi-core update", source: `pi-core:${PI}`, position: 0 }, queued: [] },
      }));
      window.dispatchEvent(new CustomEvent("pi-core-event", { detail: { type: "pi_core_update_progress", name: PI, phase: "output", message: "added 12 packages" } }));
      await flush();
    });
    expect(api.messageFor(PI_SRC)).toBe("added 12 packages");
  });
});
