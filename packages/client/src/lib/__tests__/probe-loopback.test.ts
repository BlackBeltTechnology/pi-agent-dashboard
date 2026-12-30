/**
 * On-tap loopback probe must fetch the declared path under the capability
 * prefix. A mockup server that 404s at `/` and 200s at `/<token>/index.html`
 * is running; probing only the capability root mis-classifies it as
 * not-running. See issue #1442.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const startLiveServer = vi.fn();
const mintLiveCapability = vi.fn();

vi.mock("../api/live-server-api.js", () => ({
  startLiveServer: (...args: unknown[]) => startLiveServer(...args),
  mintLiveCapability: (...args: unknown[]) => mintLiveCapability(...args),
}));

import { probeLoopbackServer } from "../canvas/probe-loopback.js";

const TARGET_ID = "abc12345";
const CAP_TOKEN = "T".repeat(22);
const CAP_PATH = `/live/${TARGET_ID}/~c/${CAP_TOKEN}/`;
const MOCKUP_TOKEN = "a".repeat(32);
const DECLARED_PATH = `/${MOCKUP_TOKEN}/index.html`;

function jsonOk(ok: boolean, status: number): Response {
  return { ok, status } as Response;
}

beforeEach(() => {
  startLiveServer.mockReset();
  mintLiveCapability.mockReset();
  startLiveServer.mockResolvedValue({
    ok: true,
    target: { id: TARGET_ID, host: "127.0.0.1", port: 5173, path: `/live/${TARGET_ID}/` },
  });
  mintLiveCapability.mockResolvedValue({
    ok: true,
    tier: "legacy",
    path: CAP_PATH,
    expiresAt: Date.now() + 60_000,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("probeLoopbackServer declared path (#1442)", () => {
  it("treats a mockup server as running when / is 404 and the declared token path is 200", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`${CAP_PATH}${MOCKUP_TOKEN}/index.html`)) return jsonOk(true, 200);
      return jsonOk(false, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(probeLoopbackServer(5173, "s1", DECLARED_PATH)).resolves.toBe("iframe");
    expect(fetchMock).toHaveBeenCalledWith(
      `${CAP_PATH}${MOCKUP_TOKEN}/index.html`,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("still probes the capability root when no path is declared", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === CAP_PATH) return jsonOk(true, 200);
      return jsonOk(false, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(probeLoopbackServer(4321, "s1")).resolves.toBe("iframe");
    expect(fetchMock).toHaveBeenCalledWith(CAP_PATH, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("encodes spaces and non-English letters in the declared path", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`${CAP_PATH}docs/caf%C3%A9%20menu.html`)) return jsonOk(true, 200);
      return jsonOk(false, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(probeLoopbackServer(5173, "s1", "/docs/café menu.html")).resolves.toBe("iframe");
  });

  it("keeps a query string and drops the hash", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === `${CAP_PATH}app?x=1`) return jsonOk(true, 200);
      return jsonOk(false, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(probeLoopbackServer(5173, "s1", "/app?x=1#pane")).resolves.toBe("iframe");
  });

  it("accepts a declared path without a leading slash", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes(`${CAP_PATH}${MOCKUP_TOKEN}/index.html`)) return jsonOk(true, 200);
      return jsonOk(false, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(probeLoopbackServer(5173, "s1", `${MOCKUP_TOKEN}/index.html`)).resolves.toBe("iframe");
  });

  it("falls back to the capability root when the declared path is invalid", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === CAP_PATH) return jsonOk(true, 200);
      return jsonOk(false, 404);
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(probeLoopbackServer(5173, "s1", "/../secret")).resolves.toBe("iframe");
    expect(fetchMock).toHaveBeenCalledWith(CAP_PATH, expect.objectContaining({ signal: expect.any(AbortSignal) }));
  });

  it("classifies a refused fetch as not-running", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );

    await expect(probeLoopbackServer(5173, "s1", DECLARED_PATH)).resolves.toBe("not-running");
  });
});
