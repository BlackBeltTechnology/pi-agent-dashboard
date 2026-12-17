/**
 * Tests for package management REST routes.
 */

import type { FastifyInstance } from "fastify";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMutationOriginGate } from "../auth/mutation-origin-gate.js";
import {
  PackageManagerWrapper,
  InvalidMoveRequestError,
  InvalidResetRequestError,
  UnsupportedSourceForDestinationError,
} from "../package/package-manager-wrapper.js";
import { registerPackageRoutes } from "../routes/package-routes.js";

// Bridge registry readers (dashboardManaged flag). Default: empty registry.
const registry = vi.hoisted(() => ({
  bridges: vi.fn<() => Record<string, string>>(() => ({})),
  ownership: vi.fn<() => Record<string, string>>(() => ({})),
}));
vi.mock("@blackbelt-technology/pi-dashboard-shared/plugin-bridge-register.js", () => ({
  listManagedBridges: () => registry.bridges(),
  listManagedPackageOwnership: () => registry.ownership(),
}));

// Mock pi dependency (pulled transitively by package-manager-wrapper)
vi.mock("@earendil-works/pi-coding-agent", () => ({
  DefaultPackageManager: function() { return {}; },
  SettingsManager: { create: () => ({}) },
}));

// Mock npm-search-proxy
vi.mock("../package/npm-search-proxy.js", () => ({
  searchPackages: vi.fn().mockResolvedValue({ packages: [{ name: "pi-doom", types: ["extension"] }], total: 1 }),
  fetchReadme: vi.fn().mockResolvedValue({ readme: "# Test", name: "pi-doom", version: "1.0.0" }),
  fetchPackageMeta: vi.fn().mockResolvedValue({ version: "0.5.0" }),
  PackageNotFoundError: class PackageNotFoundError extends Error {
    constructor(name: string) { super(`Package not found: ${name}`); this.name = "PackageNotFoundError"; }
  },
}));

import { fetchReadme, PackageNotFoundError, searchPackages } from "../package/npm-search-proxy.js";

function createMockWrapper() {
  return {
    run: vi.fn().mockResolvedValue({ operationId: "op-123", position: 0 }),
    move: vi.fn().mockResolvedValue({ operationId: "move-456", position: 0 }),
    reset: vi.fn().mockResolvedValue({ operationId: "reset-789", position: 0 }),
    listInstalled: vi.fn().mockReturnValue([{ source: "npm:pi-doom", scope: "user", filtered: false }]),
    checkUpdates: vi.fn().mockResolvedValue([]),
    isBusy: vi.fn().mockReturnValue(false),
    setProgressListener: vi.fn(),
    setCompleteListener: vi.fn(),
    setReloadSessions: vi.fn(),
  } as any;
}

describe("package-routes", () => {
  let app: FastifyInstance;
  let wrapper: ReturnType<typeof createMockWrapper>;

  beforeEach(async () => {
    vi.clearAllMocks();
    registry.bridges.mockReset().mockReturnValue({});
    registry.ownership.mockReset().mockReturnValue({});
    wrapper = createMockWrapper();
    app = Fastify();
    registerPackageRoutes(app, {
      packageManagerWrapper: wrapper,
      // The cwds these tests send are known folders (core-file-cwd-admission).
      routeAdmission: { knownCwds: () => ["/x", "/tmp", "/proj", "/p"] },
    });
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  describe("GET /api/packages/search", () => {
    it("returns search results", async () => {
      const res = await app.inject({ method: "GET", url: "/api/packages/search?q=doom" });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.success).toBe(true);
      expect(body.data.packages[0].name).toBe("pi-doom");
    });

    it("passes type filter", async () => {
      await app.inject({ method: "GET", url: "/api/packages/search?type=extension" });
      expect(searchPackages).toHaveBeenCalledWith({ query: undefined, type: "extension" });
    });
  });

  describe("GET /api/packages/readme", () => {
    it("returns readme", async () => {
      const res = await app.inject({ method: "GET", url: "/api/packages/readme?pkg=pi-doom" });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data.readme).toBe("# Test");
    });

    it("returns 400 without pkg param", async () => {
      const res = await app.inject({ method: "GET", url: "/api/packages/readme" });
      expect(res.statusCode).toBe(400);
    });

    it("returns 404 for missing package", async () => {
      vi.mocked(fetchReadme).mockRejectedValueOnce(new PackageNotFoundError("x"));
      const res = await app.inject({ method: "GET", url: "/api/packages/readme?pkg=x" });
      expect(res.statusCode).toBe(404);
    });
  });

  describe("GET /api/packages/installed", () => {
    it("returns installed packages with enrichment fields", async () => {
      const res = await app.inject({ method: "GET", url: "/api/packages/installed?scope=global" });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      const row = body.data[0];
      expect(row.source).toBe("npm:pi-doom");
      // Enrichment fields are present on every row.
      expect(row).toHaveProperty("displayName");
      expect(row).toHaveProperty("isRecommended");
      expect(row).toHaveProperty("isBundled");
      // pi-doom is not in RECOMMENDED_EXTENSIONS — falls back to basename.
      expect(row.displayName).toBe("pi-doom");
      expect(row.isRecommended).toBe(false);
      expect(row.isBundled).toBe(false);
    });

    it("matches a row to RECOMMENDED_EXTENSIONS by source", async () => {
      wrapper.listInstalled.mockReturnValueOnce([
        {
          source: "npm:@blackbelt-technology/pi-dashboard-subagents",
          scope: "user",
          filtered: false,
        },
      ]);
      const res = await app.inject({ method: "GET", url: "/api/packages/installed?scope=global" });
      const body = JSON.parse(res.body);
      const row = body.data[0];
      expect(row.isRecommended).toBe(true);
      // displayName comes from the recommended manifest.
      expect(row.displayName).toBe("pi-dashboard-subagents");
    });

    // See change: addons-hub-declutter (test-plan E4, X1, X2)
    it("E4: flags a user row whose path the registry records; leaves project scope alone", async () => {
      registry.bridges.mockReturnValue({ "dashboard-goal": "/r/goal/src/bridge/index.ts" });
      wrapper.listInstalled.mockReturnValueOnce([
        { source: "/r/goal/src/bridge/index.ts", scope: "user", filtered: false },
        { source: "/r/other", scope: "user", filtered: false },
      ]);
      const res = await app.inject({ method: "GET", url: "/api/packages/installed?scope=global" });
      const body = JSON.parse(res.body);
      expect(body.data[0].dashboardManaged).toBe(true);
      expect(body.data[1].dashboardManaged).toBeUndefined();
    });

    it("E4: ownership-map key alone flags the row", async () => {
      registry.ownership.mockReturnValue({ "/r/goal/src/bridge/index.ts": "goal" });
      wrapper.listInstalled.mockReturnValueOnce([{ source: "/r/goal/src/bridge/index.ts", scope: "user", filtered: false }]);
      const res = await app.inject({ method: "GET", url: "/api/packages/installed?scope=global" });
      expect(JSON.parse(res.body).data[0].dashboardManaged).toBe(true);
    });

    it("E4: absent registry flags nothing and does not throw", async () => {
      const res = await app.inject({ method: "GET", url: "/api/packages/installed?scope=global" });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body).data[0].dashboardManaged).toBeUndefined();
    });

    it("E4: scope=local never consults the registry", async () => {
      registry.bridges.mockReturnValue({ "dashboard-goal": "/r/goal/src/bridge/index.ts" });
      wrapper.listInstalled.mockReturnValueOnce([{ source: "/r/goal/src/bridge/index.ts", scope: "project", filtered: false }]);
      const res = await app.inject({ method: "GET", url: "/api/packages/installed?scope=local&cwd=/x" });
      expect(JSON.parse(res.body).data[0].dashboardManaged).toBeUndefined();
      expect(registry.bridges).not.toHaveBeenCalled();
    });

    it("X1: registry reader throws → 200, rows unflagged, one warning", async () => {
      registry.bridges.mockImplementation(() => {
        throw new Error("boom");
      });
      const warn = vi.spyOn(app.log, "warn");
      const res = await app.inject({ method: "GET", url: "/api/packages/installed?scope=global" });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.success).toBe(true);
      expect(body.data[0].dashboardManaged).toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it("X2: registry lists 9 paths, none match → rows unflagged, exactly one warning naming 9", async () => {
      registry.bridges.mockReturnValue(Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`dashboard-p${i}`, `/gone/p${i}/index.ts`])));
      const warn = vi.spyOn(app.log, "warn");
      const res = await app.inject({ method: "GET", url: "/api/packages/installed?scope=global" });
      expect(JSON.parse(res.body).data[0].dashboardManaged).toBeUndefined();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain("9 path(s)");
    });

    it("missing installedPath does not break enrichment", async () => {
      wrapper.listInstalled.mockReturnValueOnce([
        { source: "npm:weirdpkg", scope: "user", filtered: false },
      ]);
      const res = await app.inject({ method: "GET", url: "/api/packages/installed?scope=global" });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data[0].version).toBeUndefined();
      expect(body.data[0].displayName).toBe("weirdpkg");
    });
  });

  describe("POST /api/packages/install", () => {
    it("returns 202 with operationId", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/install",
        payload: { source: "npm:test", scope: "global" },
      });
      expect(res.statusCode).toBe(202);
      const body = JSON.parse(res.body);
      expect(body.data).toEqual({ operationId: "op-123", position: 0 });
    });

    it("returns 400 without source", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/install",
        payload: { scope: "global" },
      });
      expect(res.statusCode).toBe(400);
    });
  });

  describe("queued install", () => {
    it("answers 202 with the job id when another operation is running (no 409)", async () => {
      wrapper.run.mockResolvedValueOnce({ operationId: "op-q", position: 1 });
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/install",
        payload: { source: "npm:test", scope: "global" },
      });
      expect(res.statusCode).toBe(202);
      expect(JSON.parse(res.body).data.operationId).toBe("op-q");
    });
  });

  describe("queue routes", () => {
    const UUID = "3f2b8c1e-8a9d-4c5e-9d7a-1b2c3d4e5f60";
    it("GET /api/packages/queue returns the queue state", async () => {
      const state = { running: { id: "a", kind: "package", label: "install x", position: 0 }, queued: [] };
      wrapper.queueState = vi.fn().mockReturnValue(state);
      const res = await app.inject({ method: "GET", url: "/api/packages/queue" });
      expect(res.statusCode).toBe(200);
      expect(JSON.parse(res.body)).toEqual({ success: true, data: state });
    });

    it("DELETE cancels a queued job", async () => {
      wrapper.cancel = vi.fn().mockReturnValue({ ok: true });
      const res = await app.inject({ method: "DELETE", url: `/api/packages/queue/${UUID}` });
      expect(res.statusCode).toBe(200);
      expect(wrapper.cancel).toHaveBeenCalledWith(UUID);
    });

    it.each([
      ["running", 409],
      ["not_cancellable", 409],
      ["not_found", 404],
    ])("DELETE answers %s → %i", async (code, status) => {
      wrapper.cancel = vi.fn().mockReturnValue({ ok: false, code });
      const res = await app.inject({ method: "DELETE", url: `/api/packages/queue/${UUID}` });
      expect(res.statusCode).toBe(status);
      expect(JSON.parse(res.body).code).toBe(code);
    });

    it("DELETE from an untrusted origin is refused by the mutation origin gate (handler never runs)", async () => {
      const gated = Fastify({ logger: false });
      gated.addHook("onRequest", createMutationOriginGate(() => ({ configuredOrigins: [], trustedNetworks: [] })));
      wrapper.cancel = vi.fn();
      registerPackageRoutes(gated, { packageManagerWrapper: wrapper });
      await gated.ready();
      const res = await gated.inject({
        method: "DELETE",
        url: `/api/packages/queue/${UUID}`,
        headers: { origin: "http://attacker.example" },
      });
      expect(res.statusCode).toBe(403);
      expect(wrapper.cancel).not.toHaveBeenCalled();
      await gated.close();
    });

    it("DELETE rejects a malformed job id before touching the queue", async () => {
      wrapper.cancel = vi.fn();
      const res = await app.inject({ method: "DELETE", url: "/api/packages/queue/..%2F..%2Fetc" });
      expect(res.statusCode).toBe(400);
      expect(wrapper.cancel).not.toHaveBeenCalled();
    });
  });

  describe("POST /api/packages/queue/reload (real wrapper)", () => {
    let real: PackageManagerWrapper;
    let rapp: FastifyInstance;
    const post = (body: unknown) =>
      rapp.inject({ method: "POST", url: "/api/packages/queue/reload", payload: body as object });
    const countedJob = (ok: boolean) =>
      real.runExclusive(async () => ({ results: [{ name: "pi", success: ok }] }), {
        counted: "pi-core",
        outcome: (r: any) => (r.results.some((x: any) => x.success) ? "succeeded" : "failed"),
      });

    beforeEach(async () => {
      real = new PackageManagerWrapper();
      rapp = Fastify();
      registerPackageRoutes(rapp, { packageManagerWrapper: real });
      await rapp.ready();
    });

    afterEach(async () => {
      await rapp.close();
    });

    it("#E8 rejects a malformed body with 400 and leaves the offer open", async () => {
      await countedJob(true);
      await new Promise((r) => setTimeout(r, 1100)); // run-end debounce
      const offer = real.queueState().reloadOffer!;
      for (const body of [{ endId: "../x", reload: true }, { endId: offer.endId, reload: "yes" }, {}]) {
        const res = await post(body);
        expect(res.statusCode).toBe(400);
      }
      expect(real.queueState().reloadOffer).toEqual(offer);
    });

    it("#E9 reload:true on a failure-only run is 409 and the run is unchanged", async () => {
      await countedJob(false);
      await new Promise((r) => setTimeout(r, 1100)); // run-end debounce
      const before = real.queueState().run!;
      const res = await post({ endId: before.endId, reload: true });
      expect(res.statusCode).toBe(409);
      expect(real.queueState().run).toEqual(before);
    });

    it("answers 200 for the current end id, 409 for a stale or repeated one", async () => {
      await countedJob(true);
      await new Promise((r) => setTimeout(r, 1100)); // run-end debounce
      const endId = real.queueState().run!.endId!;
      expect((await post({ endId, reload: false })).statusCode).toBe(200);
      expect(real.queueState().run).toBeNull();
      expect((await post({ endId, reload: false })).statusCode).toBe(409);
    });
  });

  describe("POST /api/packages/remove", () => {
    it("returns 202", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/remove",
        payload: { source: "npm:test", scope: "local", cwd: "/tmp" },
      });
      expect(res.statusCode).toBe(202);
      expect(wrapper.run).toHaveBeenCalledWith({
        action: "remove",
        source: "npm:test",
        scope: "local",
        cwd: "/tmp",
      });
    });
  });

  describe("POST /api/packages/update", () => {
    it("returns 202", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/update",
        payload: { scope: "global" },
      });
      expect(res.statusCode).toBe(202);
    });
  });

  describe("POST /api/packages/check-updates", () => {
    it("returns updates list", async () => {
      wrapper.checkUpdates.mockResolvedValueOnce([{ source: "npm:pi-doom", displayName: "pi-doom", type: "npm" }]);
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/check-updates",
        payload: {},
      });
      expect(res.statusCode).toBe(200);
      const body = JSON.parse(res.body);
      expect(body.data[0].source).toBe("npm:pi-doom");
    });
  });

  describe("POST /api/packages/reset-to-npm", () => {
    it("returns 202 with resetId + publishedSource for a recommended override row", async () => {
      wrapper.listInstalled.mockReturnValueOnce([
        { source: "/home/dev/pi-web-access", scope: "user", filtered: false },
      ]);
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/reset-to-npm",
        payload: { source: "/home/dev/pi-web-access", scope: "global" },
      });
      expect(res.statusCode).toBe(202);
      const body = JSON.parse(res.body);
      expect(body.success).toBe(true);
      // test-plan #E11: shape kept, queue fields added
      expect(body.data).toEqual({
        resetId: "reset-789",
        publishedSource: "npm:pi-web-access",
        phases: ["install", "remove"],
        operationId: "reset-789",
        position: 0,
      });
      expect(wrapper.reset).toHaveBeenCalledWith({
        source: "/home/dev/pi-web-access",
        publishedSource: "npm:pi-web-access",
        scope: "global",
        cwd: undefined,
      });
    });

    it("returns 400 without source", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/reset-to-npm",
        payload: { scope: "global" },
      });
      expect(res.statusCode).toBe(400);
      expect(wrapper.reset).not.toHaveBeenCalled();
    });

    it("returns 400 when source is not installed", async () => {
      wrapper.listInstalled.mockReturnValueOnce([
        { source: "npm:pi-doom", scope: "user", filtered: false },
      ]);
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/reset-to-npm",
        payload: { source: "/home/dev/not-there", scope: "global" },
      });
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).error).toMatch(/not installed/);
      expect(wrapper.reset).not.toHaveBeenCalled();
    });

    it("returns 400 when the row has no resolvable published variant (plain npm)", async () => {
      wrapper.listInstalled.mockReturnValueOnce([
        { source: "npm:pi-doom", scope: "user", filtered: false },
      ]);
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/reset-to-npm",
        payload: { source: "npm:pi-doom", scope: "global" },
      });
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).error).toMatch(/no published variant/);
      expect(wrapper.reset).not.toHaveBeenCalled();
    });

    it("returns 400 invalid_request from InvalidResetRequestError", async () => {
      wrapper.listInstalled.mockReturnValueOnce([
        { source: "/home/dev/pi-web-access", scope: "user", filtered: false },
      ]);
      wrapper.reset.mockRejectedValueOnce(new InvalidResetRequestError("cwd required"));
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/reset-to-npm",
        payload: { source: "/home/dev/pi-web-access", scope: "local" },
      });
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).code).toBe("invalid_request");
    });
  });

  describe("POST /api/packages/move", () => {
    it("returns 202 with moveId + phases for npm source", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/move",
        payload: { entry: "npm:pi-doom", fromScope: "global", toScope: "local", toCwd: "/proj" },
      });
      expect(res.statusCode).toBe(202);
      const body = JSON.parse(res.body);
      expect(body.success).toBe(true);
      expect(body.data).toEqual({
        moveId: "move-456",
        phases: ["install", "remove"],
        operationId: "move-456",
        position: 0,
      });
      expect(wrapper.move).toHaveBeenCalledWith({
        entry: "npm:pi-doom",
        fromScope: "global",
        fromCwd: undefined,
        toScope: "local",
        toCwd: "/proj",
      });
    });

    it("returns settings-edit phase for relative-path source", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/move",
        payload: { entry: { source: "./vendor/x" }, fromScope: "local", fromCwd: "/proj", toScope: "global" },
      });
      expect(res.statusCode).toBe(202);
      expect(JSON.parse(res.body).data.phases).toEqual(["settings-edit"]);
    });

    it("returns 400 when entry is missing", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/move",
        payload: { fromScope: "global", toScope: "local", toCwd: "/proj" },
      });
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).error).toMatch(/entry is required/);
    });

    it("returns 400 when fromScope/toScope missing", async () => {
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/move",
        payload: { entry: "npm:foo" },
      });
      expect(res.statusCode).toBe(400);
    });

    it("returns 400 invalid_request from InvalidMoveRequestError", async () => {
      wrapper.move = vi.fn().mockRejectedValue(new InvalidMoveRequestError("same scope"));
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/move",
        payload: { entry: "npm:foo", fromScope: "global", toScope: "global" },
      });
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).code).toBe("invalid_request");
    });

    it("returns 400 unsupported_source_for_destination", async () => {
      wrapper.move = vi.fn().mockRejectedValue(new UnsupportedSourceForDestinationError("need fromCwd"));
      const res = await app.inject({
        method: "POST",
        url: "/api/packages/move",
        payload: { entry: "..", fromScope: "local", fromCwd: "/proj", toScope: "global" },
      });
      expect(res.statusCode).toBe(400);
      expect(JSON.parse(res.body).code).toBe("unsupported_source_for_destination");
    });
  });
});
