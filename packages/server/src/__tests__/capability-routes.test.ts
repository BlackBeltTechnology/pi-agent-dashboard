/**
 * add-plugin-capability-routes: the capability registry, the one-evaluation stamp hook, and every admission
 * check reading the stamp (test-plan #E1-#E5, #E7-#E10, #P1, #X1-#X5).
 */
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import {
  clearDiscoveryCache,
  clearStatusStore,
  loadServerEntries,
  type ServerPluginContext,
} from "@blackbelt-technology/dashboard-plugin-runtime/server";
import Fastify, { type FastifyInstance, type FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerAuthPlugin } from "../auth/auth-plugin.js";
import { createCapabilityRegistry, createCapabilityStamper, createHostCapabilityRoute } from "../auth/capability-routes.js";
import { capabilityStampOf } from "../auth/capability-stamp.js";
import {
  createNetworkGuard,
  createNetworkGuardHook,
  type GuardDenialLogEntry,
  setNetworkDenialObserver,
} from "../auth/localhost-guard.js";
import { createPluginTrustCheck } from "../auth/serve-app-host.js";
import { identityFloorAllows } from "../identity/identity-floor.js";
import { createIdentityRoadGate } from "../identity/identity-road-gate.js";
import { onPluginsDisabled, setPluginsEnabled } from "../routes/plugin-activation-routes.js";
import { type TrustModeHome, useTrustModeHome } from "../test-support/trust-mode-home.js";
import { blockEvents } from "../tunnel/tunnel-block-events.js";

const REMOTE = "203.0.113.5";
const LAN = "192.168.1.50";
const PREFIX = "/api/plugins/x/s/";
const TOKEN = "tok-valid";
const goodToken = (r: FastifyRequest): boolean => r.headers["x-share"] === TOKEN;

/** Send a RAW HTTP/1.1 request line, so dot segments reach the server unresolved. */
function rawGet(port: number, target: string, headers: Record<string, string>): Promise<{ status: number }> {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: "127.0.0.1", port }, () => {
      const extra = Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join("");
      socket.write(`GET ${target} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${extra}Connection: close\r\n\r\n`);
    });
    let buf = "";
    socket.on("data", (d) => {
      buf += d.toString();
    });
    socket.on("end", () => resolve({ status: Number(buf.split(" ")[1] ?? 0) }));
    socket.on("error", reject);
    socket.setTimeout(5000, () => {
      socket.destroy();
      reject(new Error("timeout"));
    });
  });
}

describe("capability registry — registration rules (#E1-#E4)", () => {
  it("E1: a prefix in a foreign namespace throws and registers nothing", () => {
    const reg = createCapabilityRegistry();
    expect(() => reg.register("voice-wall", { prefix: "/api/plugins/flows/s/", verify: () => true })).toThrow(/must start with/);
    expect(reg.list()).toEqual([]);
  });

  it("E2: a look-alike id cannot reach a sibling namespace", () => {
    const reg = createCapabilityRegistry();
    expect(() => reg.register("a", { prefix: "/api/plugins/ab/s/", verify: () => true })).toThrow();
    expect(reg.list()).toEqual([]);
  });

  it("E3: no trailing slash and upper case throw; the canonical prefix registers", () => {
    const reg = createCapabilityRegistry();
    expect(() => reg.register("x", { prefix: "/api/plugins/x/s", verify: () => true })).toThrow(/end with/);
    expect(() => reg.register("x", { prefix: "/api/plugins/x/S/", verify: () => true })).toThrow(/segments/);
    expect(() => reg.register("x", { prefix: "/api/plugins/x/s/../", verify: () => true })).toThrow(/segments/);
    reg.register("x", { prefix: PREFIX, verify: () => true });
    expect(reg.list()).toEqual([{ pluginId: "x", prefix: PREFIX }]);
  });

  it("E3: an id outside ^[a-z0-9-]+$ throws", () => {
    const reg = createCapabilityRegistry();
    expect(() => reg.register("X_1", { prefix: "/api/plugins/X_1/s/", verify: () => true })).toThrow(/\^\[a-z0-9-\]\+\$/);
  });

  it("E4: a nested prefix, a containing prefix and a duplicate are refused", () => {
    const reg = createCapabilityRegistry();
    reg.register("x", { prefix: PREFIX, verify: () => true });
    expect(() => reg.register("x", { prefix: `${PREFIX}sub/`, verify: () => true })).toThrow(/overlaps/);
    expect(() => reg.register("x", { prefix: "/api/plugins/x/", verify: () => true })).toThrow(/overlaps/);
    expect(() => reg.register("x", { prefix: PREFIX, verify: () => true })).toThrow(/overlaps/);
    expect(reg.list()).toHaveLength(1);
  });

  it("an unregister handle removes only its own entry, and is idempotent", () => {
    const reg = createCapabilityRegistry();
    const off = reg.register("x", { prefix: PREFIX, verify: () => true });
    off();
    off();
    expect(reg.list()).toEqual([]);
    reg.register("x", { prefix: PREFIX, verify: () => true });
    off(); // the old handle must not remove the new registration
    expect(reg.list()).toHaveLength(1);
  });
});

describe("capability trust (#E5)", () => {
  let tmp: string;
  beforeEach(() => {
    tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cap-trust-")));
    fs.mkdirSync(path.join(tmp, "wall-plugin"));
  });
  afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

  const registered = (opts: { dirListed: boolean; idListed: boolean }): { effective: boolean; warnings: number } => {
    const registry = createCapabilityRegistry();
    const warn = vi.fn();
    const isTrusted = createPluginTrustCheck({
      plugin: { packageDir: path.join(tmp, "wall-plugin"), manifestId: "wall", source: "bundled" },
      readConfiguredIds: () => (opts.idListed ? ["wall"] : []),
      readTrustedIds: () => [],
      bundledDirs: new Set(opts.dirListed ? ["wall-plugin"] : []),
      bundledRoots: [tmp],
    });
    const bind = createHostCapabilityRoute({ registry, pluginId: "wall", isTrusted, warn });
    bind({ prefix: "/api/plugins/wall/s/", verify: () => true });
    bind({ prefix: "/api/plugins/wall/t/", verify: () => true }); // a second call must not warn again
    return { effective: registry.list().length > 0, warnings: warn.mock.calls.length };
  };

  it("E5: effective iff the package dir is bundled OR the manifest id is listed; priority never counts", () => {
    expect(registered({ dirListed: true, idListed: false })).toEqual({ effective: true, warnings: 0 });
    expect(registered({ dirListed: false, idListed: true })).toEqual({ effective: true, warnings: 0 });
    expect(registered({ dirListed: true, idListed: true })).toEqual({ effective: true, warnings: 0 });
    // Neither list: an inert handle and exactly one warning (a manifest `priority: 1` is not an input).
    expect(registered({ dirListed: false, idListed: false })).toEqual({ effective: false, warnings: 1 });
  });

  it("an untrusted plugin cannot squat a prefix a trusted plugin registers later", () => {
    const registry = createCapabilityRegistry();
    createHostCapabilityRoute({ registry, pluginId: "wall", isTrusted: () => false, warn: () => {} })({
      prefix: "/api/plugins/wall/s/",
      verify: () => true,
    });
    expect(() =>
      createHostCapabilityRoute({ registry, pluginId: "wall", isTrusted: () => true })({ prefix: "/api/plugins/wall/s/", verify: () => true }),
    ).not.toThrow();
  });
});

describe("capability sweep (#X5)", () => {
  it("X5: releasing a plugin (disable) and releasing unloaded plugins (failed activation) both remove its prefixes; a later activation re-registers", () => {
    const reg = createCapabilityRegistry();
    reg.register("x", { prefix: PREFIX, verify: () => true });
    reg.register("y", { prefix: "/api/plugins/y/s/", verify: () => true });
    expect(reg.releasePlugin("x")).toEqual([PREFIX]);
    expect(reg.list().map((e) => e.pluginId)).toEqual(["y"]);
    expect(reg.releaseUnloaded((id) => id !== "y")).toEqual(["y"]);
    expect(reg.list()).toEqual([]);
    expect(() => reg.register("x", { prefix: PREFIX, verify: () => true })).not.toThrow();
  });
});

// ── Sweep, driven through the REAL loader and a real HTTP admission (X5; review r1 B1) ──
describe("capability prefixes are swept on a failed activation (boot or hot-load) and on a runtime disable (X5)", () => {
  let repoRoot: string;
  beforeEach(() => {
    repoRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "cap-sweep-")));
    clearDiscoveryCache();
    clearStatusStore();
  });
  afterEach(() => {
    clearDiscoveryCache();
    clearStatusStore();
    fs.rmSync(repoRoot, { recursive: true, force: true });
  });

  function writePlugin(id: string, serverBody: string): void {
    const dir = path.join(repoRoot, "packages", id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name: `@test/${id}`, version: "0.0.0", "pi-dashboard-plugin": { id, displayName: id, claims: [], server: "./server.mjs" } }),
    );
    fs.writeFileSync(path.join(dir, "server.mjs"), serverBody);
  }

  const register = (id: string) =>
    `export default async (ctx) => { ctx.registerCapabilityRoute({ prefix: "/api/plugins/${id}/s/", verify: (r) => r.headers["x-share"] === "${TOKEN}" }); };`;

  async function appFor(registry: ReturnType<typeof createCapabilityRegistry>): Promise<FastifyInstance> {
    const app = Fastify();
    app.addHook("onRequest", createCapabilityStamper(registry, { warn: () => {} }).hook);
    app.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: [], logDenial: () => {} }));
    app.get("/api/plugins/:id/s/*", async () => ({ ok: true }));
    await app.ready();
    return app;
  }

  const get = (app: FastifyInstance, id: string) =>
    app.inject({ method: "GET", url: `/api/plugins/${id}/s/ping`, remoteAddress: REMOTE, headers: { "x-forwarded-for": REMOTE, "x-share": TOKEN } });

  it("a plugin that registers then throws loses its prefix through onActivationFailed; a healthy one keeps its own", async () => {
    writePlugin("good", register("good"));
    writePlugin(
      "bad",
      `export default async (ctx) => { ctx.registerCapabilityRoute({ prefix: "/api/plugins/bad/s/", verify: () => true }); throw new Error("boom"); };`,
    );
    const registry = createCapabilityRegistry();
    await loadServerEntries({
      createContext: (plugin) =>
        ({
          registerCapabilityRoute: createHostCapabilityRoute({ registry, pluginId: plugin.manifest.id, isTrusted: () => true }),
        }) as unknown as ServerPluginContext,
      isEnabled: () => true,
      repoRoot,
      onActivationFailed: (id) => {
        registry.releasePlugin(id);
      },
    });
    const app = await appFor(registry);
    expect((await get(app, "good")).statusCode).toBe(200);
    expect((await get(app, "bad")).statusCode).toBe(403);
    expect(registry.list().map((e) => e.pluginId)).toEqual(["good"]);
    await app.close();
  });

  it("a runtime disable (setPluginsEnabled -> onPluginsDisabled) denies the next verified GET", async () => {
    const registry = createCapabilityRegistry();
    registry.register("x", { prefix: PREFIX, verify: goodToken });
    const off = onPluginsDisabled((ids) => {
      for (const id of ids) registry.releasePlugin(id);
    });
    const app = Fastify();
    app.addHook("onRequest", createCapabilityStamper(registry, { warn: () => {} }).hook);
    app.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: [], logDenial: () => {} }));
    app.get(`${PREFIX}*`, async () => ({ ok: true }));
    await app.ready();
    const hit = () => app.inject({ method: "GET", url: `${PREFIX}ping`, remoteAddress: REMOTE, headers: { "x-forwarded-for": REMOTE, "x-share": TOKEN } });
    expect((await hit()).statusCode).toBe(200);
    // Drive the real toggle against a throw-away repo root holding plugin `x`.
    const home = fs.mkdtempSync(path.join(os.tmpdir(), "cap-sweep-home-"));
    const prevHome = process.env.HOME;
    process.env.HOME = home;
    try {
      writePlugin("x", register("x"));
      const res = setPluginsEnabled("x", false, { broadcast: () => {}, repoRoot });
      expect(res.ok).toBe(true);
    } finally {
      if (prevHome !== undefined) process.env.HOME = prevHome;
      else delete process.env.HOME;
      fs.rmSync(home, { recursive: true, force: true });
      off();
    }
    expect((await hit()).statusCode).toBe(403);
    await app.close();
  });
});

// ── The whole admission chain, in the real hook order ──
interface Chain {
  app: FastifyInstance;
  verify: ReturnType<typeof vi.fn>;
  warnings: string[];
  denials: GuardDenialLogEntry[];
  flush: () => void;
}

describe("capability hook — one evaluation, every check reads the stamp", () => {
  const SECRET = "test-secret-32-chars-long-abcdef";
  let th: TrustModeHome;
  beforeEach(() => {
    th = useTrustModeHome();
    blockEvents.clear();
  });
  afterEach(() => {
    th.restore();
    setNetworkDenialObserver(null);
    blockEvents.clear();
    vi.useRealTimers();
  });

  /** host gate stand-in → capability hook → identity floor → auth plugin → road gate → universal guard. */
  async function buildChain(opts: { register?: boolean; verify?: (r: FastifyRequest) => boolean; oauth?: boolean } = {}): Promise<Chain> {
    const app = Fastify();
    const registry = createCapabilityRegistry();
    const verify = vi.fn(opts.verify ?? goodToken);
    if (opts.register !== false) registry.register("x", { prefix: PREFIX, verify });
    const warnings: string[] = [];
    const denials: GuardDenialLogEntry[] = [];
    const stamper = createCapabilityStamper(registry, { warn: (l) => warnings.push(l) });
    app.addHook("onRequest", stamper.hook);
    app.addHook("onRequest", async (request, reply) => {
      const allowed = identityFloorAllows({
        enforced: true,
        path: request.url,
        method: request.method,
        hasPrincipal: false,
        hasLocalToken: false,
        capabilityAdmitted: capabilityStampOf(request) !== null,
      });
      if (!allowed) return reply.code(401).send({ success: false, error: "sign_in_required" });
    });
    if (opts.oauth !== false) {
      await registerAuthPlugin(app, {
        authConfig: { secret: SECRET, providers: { github: { clientId: "cid", clientSecret: "csecret" } }, allowedUsers: ["*@example.com"] },
        port: 8000,
      });
    }
    app.addHook(
      "preHandler",
      createIdentityRoadGate({
        isEnforced: () => true,
        policy: { hasPolicy: () => true, authorize: async () => false },
        ownerOf: () => undefined,
      }),
    );
    app.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: [], logDenial: (e) => denials.push(e) }));
    const guard = createNetworkGuard([]);
    const handler = async () => ({ ok: true });
    app.route({ method: ["GET", "POST", "PUT"], url: `${PREFIX}*`, preHandler: guard, handler });
    app.get("/api/sessions", { preHandler: guard }, handler);
    await app.ready();
    return { app, verify, warnings, denials, flush: stamper.flush };
  }

  const fwd = { "x-forwarded-for": REMOTE };

  it("E7: a verified anonymous GET passes all five checks and the verifier runs exactly once", async () => {
    const c = await buildChain();
    const res = await c.app.inject({ method: "GET", url: `${PREFIX}events`, remoteAddress: REMOTE, headers: { ...fwd, "x-share": TOKEN } });
    await c.app.close();
    expect(res.statusCode).toBe(200);
    expect(c.verify).toHaveBeenCalledTimes(1);
  });

  it("E8: HEAD is admitted; POST and PUT are denied with the normal body and never reach the verifier", async () => {
    const c = await buildChain();
    const headers = { ...fwd, "x-share": TOKEN };
    const head = await c.app.inject({ method: "HEAD", url: `${PREFIX}events`, remoteAddress: REMOTE, headers });
    expect(head.statusCode).toBe(200);
    expect(c.verify).toHaveBeenCalledTimes(1);
    c.verify.mockClear();
    for (const method of ["POST", "PUT"] as const) {
      const res = await c.app.inject({ method, url: `${PREFIX}events`, remoteAddress: REMOTE, headers });
      // The floor answers first with enforced identity: the normal sign-in denial, not a capability shape.
      expect(res.statusCode, method).toBe(401);
      expect(res.json().error, method).toBe("sign_in_required");
    }
    expect(c.verify).not.toHaveBeenCalled();
    await c.app.close();
  });

  it("E8 (no identity floor): POST is denied by the network guard with network_not_allowed", async () => {
    const app = Fastify();
    const registry = createCapabilityRegistry();
    const verify = vi.fn(goodToken);
    registry.register("x", { prefix: PREFIX, verify });
    app.addHook("onRequest", createCapabilityStamper(registry, { warn: () => {} }).hook);
    app.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: [], logDenial: () => {} }));
    app.route({ method: ["GET", "POST"], url: `${PREFIX}*`, handler: async () => ({ ok: true }) });
    await app.ready();
    const post = await app.inject({ method: "POST", url: `${PREFIX}events`, remoteAddress: REMOTE, headers: { ...fwd, "x-share": TOKEN } });
    await app.close();
    expect(post.statusCode).toBe(403);
    expect(post.json().error).toBe("network_not_allowed");
    expect(verify).not.toHaveBeenCalled();
  });

  it("E9: dot-segment smuggling is denied; resolved-yes/raw-no is denied; both views under the prefix is admitted", async () => {
    // A RAW request line: `inject()` normalises dot segments client-side, which would hide the corpus.
    const c = await buildChain({ oauth: false });
    await c.app.listen({ port: 0, host: "127.0.0.1" });
    const port = (c.app.server.address() as net.AddressInfo).port;
    const headers = { ...fwd, "x-share": TOKEN };
    const status = async (target: string) => (await rawGet(port, target, headers)).status;
    expect(await status(`${PREFIX}../../sessions`)).toBe(401);
    expect(await status(`${PREFIX}%2e%2e/%2e%2e/sessions`)).toBe(401);
    expect(await status("/foo/../api/plugins/x/s/events")).toBe(401);
    // None of the three reached the verifier: the stamp needs BOTH views under the prefix.
    expect(c.verify).not.toHaveBeenCalled();
    expect(await status(`${PREFIX}a/./events`)).toBe(200);
    expect(c.verify).toHaveBeenCalledTimes(1);
    await c.app.close();
  });

  it("an invalid token is refused by the normal checks; a request outside the prefix is untouched", async () => {
    const c = await buildChain();
    const bad = await c.app.inject({ method: "GET", url: `${PREFIX}events`, remoteAddress: REMOTE, headers: { ...fwd, "x-share": "nope" } });
    const other = await c.app.inject({ method: "GET", url: "/api/sessions", remoteAddress: REMOTE, headers: { ...fwd, "x-share": TOKEN } });
    await c.app.close();
    expect(bad.statusCode).toBe(401);
    expect(other.statusCode).toBe(401);
    expect(c.verify).toHaveBeenCalledTimes(1);
  });

  it("E10: with no registration, decisions equal those of an app without the hook", async () => {
    const corpus: Array<{ url: string; remoteAddress: string; headers?: Record<string, string> }> = [
      { url: `${PREFIX}events`, remoteAddress: REMOTE, headers: { ...fwd, "x-share": TOKEN } },
      { url: "/api/sessions", remoteAddress: REMOTE },
      { url: "/api/sessions", remoteAddress: "127.0.0.1" },
      { url: "/api/health", remoteAddress: REMOTE },
      { url: "/api/identity/login-config", remoteAddress: REMOTE },
      { url: "/api/sessions/../health", remoteAddress: REMOTE },
    ];
    const withHook = await buildChain({ register: false });
    const baseline = Fastify();
    baseline.addHook("onRequest", async (request, reply) => {
      const allowed = identityFloorAllows({ enforced: true, path: request.url, method: request.method, hasPrincipal: false, hasLocalToken: false });
      if (!allowed) return reply.code(401).send({ success: false, error: "sign_in_required" });
    });
    await registerAuthPlugin(baseline, {
      authConfig: { secret: SECRET, providers: { github: { clientId: "cid", clientSecret: "csecret" } }, allowedUsers: ["*@example.com"] },
      port: 8000,
    });
    baseline.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: [], logDenial: () => {} }));
    const guard = createNetworkGuard([]);
    baseline.route({ method: ["GET", "POST", "PUT"], url: `${PREFIX}*`, preHandler: guard, handler: async () => ({ ok: true }) });
    baseline.get("/api/sessions", { preHandler: guard }, async () => ({ ok: true }));
    await baseline.ready();
    for (const req of corpus) {
      const a = await withHook.app.inject({ method: "GET", ...req });
      const b = await baseline.inject({ method: "GET", ...req });
      expect({ url: req.url, status: a.statusCode, body: a.body }).toEqual({ url: req.url, status: b.statusCode, body: b.body });
    }
    expect(withHook.verify).not.toHaveBeenCalled();
    await withHook.app.close();
    await baseline.close();
  });

  it("X1: a throwing verifier denies with the normal body and logs one reject line without header values", async () => {
    const c = await buildChain({
      oauth: false,
      verify: () => {
        throw new Error("boom");
      },
    });
    const res = await c.app.inject({ method: "GET", url: `${PREFIX}events`, remoteAddress: REMOTE, headers: { ...fwd, "x-share": "secret-header-value" } });
    c.flush();
    await c.app.close();
    expect(res.statusCode).toBe(401);
    expect(res.json().error).toBe("sign_in_required");
    expect(c.warnings).toHaveLength(1);
    expect(c.warnings[0]).toMatch(/^\[capability\] reject prefix=\/api\/plugins\/x\/s\/ count=1 verifier-threw=1$/);
    expect(c.warnings.join("\n")).not.toContain("secret-header-value");
  });

  it("X2: a burst of 50 invalid tokens is at most one reject line carrying the count, and no token", async () => {
    vi.useFakeTimers();
    const c = await buildChain();
    for (let i = 0; i < 50; i++) {
      await c.app.inject({ method: "GET", url: `${PREFIX}events`, remoteAddress: REMOTE, headers: { ...fwd, "x-share": `guess-${i}-abc123` } });
    }
    expect(c.warnings).toHaveLength(0); // trailing-edge: nothing until the window closes
    vi.advanceTimersByTime(61_000);
    await c.app.close();
    expect(c.warnings).toHaveLength(1);
    expect(c.warnings[0]).toContain("count=50");
    expect(c.warnings.join("\n")).not.toMatch(/guess-\d+-abc123/);
  });

  it("X3: a denial under a registered prefix logs the prefix, never the rest of the path", async () => {
    // Only the universal guard denies here (no floor in front), so the denial line is the guard's.
    const app = Fastify();
    const registry = createCapabilityRegistry();
    registry.register("x", { prefix: PREFIX, verify: goodToken });
    app.addHook("onRequest", createCapabilityStamper(registry, { warn: () => {} }).hook);
    const denials: GuardDenialLogEntry[] = [];
    app.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: [], logDenial: (e) => denials.push(e) }));
    app.get(`${PREFIX}*`, async () => ({ ok: true }));
    await app.ready();
    const res = await app.inject({ method: "GET", url: `${PREFIX}abc123secret?token=q9`, remoteAddress: REMOTE, headers: fwd });
    await app.close();
    expect(res.statusCode).toBe(403);
    expect(denials).toHaveLength(1);
    expect(denials[0].path).toBe(PREFIX);
    expect(JSON.stringify(denials)).not.toContain("abc123secret");
    expect(JSON.stringify(denials)).not.toContain("q9");
  });

  it("X4: a refused capability GET from a LAN peer neither fills the denial ring buffer nor notifies the observer", async () => {
    const observer = vi.fn();
    setNetworkDenialObserver(observer);
    const app = Fastify();
    const registry = createCapabilityRegistry();
    registry.register("x", { prefix: PREFIX, verify: goodToken });
    app.addHook("onRequest", createCapabilityStamper(registry, { warn: () => {} }).hook);
    app.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: [], logDenial: () => {} }));
    app.get(`${PREFIX}*`, async () => ({ ok: true }));
    app.get("/api/sessions", async () => ({ ok: true }));
    await app.ready();
    const before = blockEvents.list().length;
    const refused = await app.inject({ method: "GET", url: `${PREFIX}ping`, remoteAddress: LAN, headers: { "x-share": "bad" } });
    expect(refused.statusCode).toBe(403);
    expect(blockEvents.list()).toHaveLength(before);
    expect(observer).not.toHaveBeenCalled();
    // Control: an ordinary denial from the same peer still records and notifies.
    const ordinary = await app.inject({ method: "GET", url: "/api/sessions", remoteAddress: LAN });
    await app.close();
    expect(ordinary.statusCode).toBe(403);
    expect(blockEvents.list().length).toBe(before + 1);
    expect(observer).toHaveBeenCalledTimes(1);
  });

  it("a signed-in-style request without a token still reaches its normal pass condition (trusted peer)", async () => {
    const app = Fastify();
    const registry = createCapabilityRegistry();
    registry.register("x", { prefix: PREFIX, verify: goodToken });
    app.addHook("onRequest", createCapabilityStamper(registry, { warn: () => {} }).hook);
    app.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: ["192.168.1.0/24"], logDenial: () => {} }));
    app.get(`${PREFIX}*`, async () => ({ ok: true }));
    await app.ready();
    const res = await app.inject({ method: "GET", url: `${PREFIX}ping`, remoteAddress: LAN });
    await app.close();
    expect(res.statusCode).toBe(200);
  });

  it("P1: hook overhead — 10 000 injected GETs to non-matching paths, 3 prefixes vs none (measure only)", async () => {
    const run = async (prefixes: number): Promise<number> => {
      const app = Fastify();
      const registry = createCapabilityRegistry();
      for (let i = 0; i < prefixes; i++) registry.register(`p${i}`, { prefix: `/api/plugins/p${i}/s/`, verify: () => true });
      app.addHook("onRequest", createCapabilityStamper(registry, { warn: () => {} }).hook);
      app.get("/api/sessions", async () => ({ ok: true }));
      await app.ready();
      const samples: number[] = [];
      for (let i = 0; i < 10_000; i++) {
        const t0 = performance.now();
        await app.inject({ method: "GET", url: "/api/sessions", remoteAddress: "127.0.0.1" });
        samples.push(performance.now() - t0);
      }
      await app.close();
      samples.sort((a, b) => a - b);
      return samples[Math.floor(samples.length * 0.95)];
    };
    const none = await run(0);
    const three = await run(3);
    process.stdout.write(`[P1] capability hook p95 per request: none=${none.toFixed(4)}ms, 3 prefixes=${three.toFixed(4)}ms, added=${(three - none).toFixed(4)}ms\n`);
    expect(Number.isFinite(three - none)).toBe(true);
  }, 120_000);
});
