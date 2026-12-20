/**
 * GET /api/packages/meta — real npm-search-proxy, stubbed global fetch.
 * Test-plan rows E12, E13, X1, X2, X3. See change: addons-package-details-dialog.
 */

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearCaches } from "../package/npm-search-proxy.js";
import { registerPackageRoutes } from "../routes/package-routes.js";

vi.mock("@blackbelt-technology/pi-dashboard-shared/plugin-bridge-register.js", () => ({
  listManagedBridges: () => ({}),
  listManagedPackageOwnership: () => ({}),
}));
vi.mock("@earendil-works/pi-coding-agent", () => ({
  DefaultPackageManager: function () {
    return {};
  },
  SettingsManager: { create: () => ({}) },
}));

const mockFetch = vi.fn();

function ok(data: unknown) {
  return { ok: true, status: 200, json: async () => data };
}

describe("GET /api/packages/meta", () => {
  let app: FastifyInstance;
  let warn: { mock: { calls: unknown[][] }; mockRestore: () => void };

  beforeEach(async () => {
    clearCaches();
    mockFetch.mockReset();
    vi.stubGlobal("fetch", mockFetch);
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    app = Fastify();
    registerPackageRoutes(app, { packageManagerWrapper: {} as any, routeAdmission: {} });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    warn.mockRestore();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const get = (pkg?: string) =>
    app.inject({
      method: "GET",
      url: pkg === undefined ? "/api/packages/meta" : `/api/packages/meta?pkg=${encodeURIComponent(pkg)}`,
    });

  it("E12: rejects invalid names with 400 before any fetch; accepts valid ones", async () => {
    mockFetch.mockImplementation(async () => ok({ name: "x", version: "1.0.0" }));
    const bad = [undefined, "", "../../etc", ".foo", "_foo", "a b", "a".repeat(215)];
    for (const name of bad) {
      const res = await get(name);
      expect(res.statusCode, String(name)).toBe(400);
      expect(JSON.parse(res.body).success).toBe(false);
    }
    expect(mockFetch).not.toHaveBeenCalled();

    const good = ["a".repeat(214), "@scope/name", "Legacy-Name", "it's(ok)*", "pi-flows"];
    for (const name of good) {
      mockFetch.mockClear();
      const res = await get(name);
      expect(res.statusCode, name).toBe(200);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    }
  });

  it("E13: returns the parsed metadata in the ApiResponse envelope", async () => {
    mockFetch.mockResolvedValue(
      ok({
        name: "pi-obs",
        version: "1.2.0",
        repository: "github:o/r",
        bugs: { url: "https://github.com/o/r/issues" },
        keywords: ["pi-package", "pi-dashboard-plugin"],
        pi: { skills: [".pi/skills/obs-studio"] },
      }),
    );
    const res = await get("pi-obs");
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(true);
    expect(body.data.repository).toEqual({ url: "github:o/r" });
    expect(body.data.bugs).toBe("https://github.com/o/r/issues");
    expect([...body.data.parts].sort()).toEqual(["dashboard-ui", "skills"]);
    expect(body.data.skills).toEqual(["obs-studio"]);
  });

  it("X1: unknown package → 404, not logged", async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 404, json: async () => ({}) });
    const res = await get("pi-nope");
    expect(res.statusCode).toBe(404);
    const body = JSON.parse(res.body);
    expect(body.success).toBe(false);
    expect(typeof body.error).toBe("string");
    expect(warn).not.toHaveBeenCalled();
  });

  it("X2: registry down → 502 twice, logged twice, fetched once", async () => {
    mockFetch.mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:443"));
    const a = await get("pi-flows");
    const b = await get("pi-flows");
    expect(a.statusCode).toBe(502);
    expect(b.statusCode).toBe(502);
    expect(JSON.parse(b.body).error).toBeTruthy();
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const lines: string[] = warn.mock.calls.map((c: unknown[]) => String(c[0]));
    expect(lines.filter((l) => l.startsWith("[packages] npm metadata pi-flows: 502"))).toHaveLength(2);
  });

  it("X3: registry stalls → 502 with a timeout reason after 10 s", async () => {
    vi.useFakeTimers();
    mockFetch.mockImplementation(() => new Promise(() => {}));
    const pending = get("pi-flows");
    await vi.advanceTimersByTimeAsync(10_000);
    const res = await pending;
    expect(res.statusCode).toBe(502);
    expect(JSON.parse(res.body).error).toMatch(/timeout/i);
  });
});
