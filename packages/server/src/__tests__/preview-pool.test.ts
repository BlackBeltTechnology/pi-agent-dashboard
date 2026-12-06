/**
 * Tier 3 — port-pool listeners (D5): allocation, the three admission checks + Host binding, the `?k=` hop, release on every
 * deletion path, failure modes, and the mint route's eligibility / fall-through.
 * See change: serve-live-previews-on-capability-origin (D5; test-plan #E55-#E72, #P7, #P8, #X11-#X14, #X28, #X29 server halves).
 */
import http from "node:http";
import net, { type AddressInfo } from "node:net";
import { parsePreviewOrigins, resolvePreviewOrigins } from "@blackbelt-technology/pi-dashboard-shared/preview-origins.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type CapabilityPrincipal, LiveCapabilityStore, principalKeyOf, sessionKeyOf } from "../live-server/live-capability.js";
import type { LiveServerManager } from "../live-server/live-server-manager.js";
import type { LiveProxyDeps } from "../live-server/live-server-proxy.js";
import { createPreviewPool, POOL_PRINCIPAL_CAP, type PreviewPool, type PreviewPoolDeps, poolCookieMaxAge, safeTo } from "../live-server/preview-pool.js";
import { registerLiveServerRoutes } from "../routes/live-server-routes.js";

const COOKIE = "session-cookie-value";
const session = (v = COOKIE): CapabilityPrincipal => ({ kind: "session", tier: "control", sessionKey: sessionKeyOf(v) });

/** A free run of `n` consecutive ports. */
async function freeRange(n: number): Promise<{ from: number; to: number }> {
  for (let base = 21000 + Math.floor(Math.random() * 10000); ; base += n + 1) {
    const servers: net.Server[] = [];
    try {
      for (let i = 0; i < n; i++) {
        const s = net.createServer();
        await new Promise<void>((res, rej) => {
          s.once("error", rej);
          s.listen(base + i, "127.0.0.1", () => res());
        });
        servers.push(s);
      }
      await Promise.all(servers.map((s) => new Promise<void>((r) => s.close(() => r()))));
      return { from: base, to: base + n - 1 };
    } catch {
      await Promise.all(servers.map((s) => new Promise<void>((r) => s.close(() => r()))));
    }
  }
}

const seen: { url: string; cookie?: string; authorization?: string }[] = [];
let upstream: http.Server;
let upstreamPort = 0;
const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});
beforeEach(async () => {
  seen.length = 0;
  upstream = http.createServer((req, res) => {
    seen.push({ url: req.url ?? "", cookie: req.headers.cookie, authorization: req.headers.authorization });
    res.end("upstream-body");
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  upstreamPort = (upstream.address() as AddressInfo).port;
  cleanups.push(() => new Promise<void>((r) => { upstream.closeAllConnections?.(); upstream.close(() => r()); }));
});

async function setup(n = 4, over: { now?: () => number; sweepIntervalMs?: number } = {}, poolOver: Partial<PreviewPoolDeps> = {}) {
  const range = await freeRange(n);
  const manager = {
    get: (id: string) => (id === "t1" || id === "t2" ? { id, label: id, host: "127.0.0.1", port: upstreamPort } : undefined),
    getStatic: () => undefined,
    has: (id: string) => id === "t1" || id === "t2",
    use: () => {},
    list: () => [],
  } as unknown as LiveServerManager;
  let pool!: PreviewPool;
  const store = new LiveCapabilityStore({ isTargetLive: () => true, onDelete: (e, r) => pool.onDelete(e, r), ...over });
  pool = createPreviewPool({
    range: () => range,
    bindHost: () => "127.0.0.1",
    findByPoolPort: (p) => store.findByPoolPort(p),
    revokeByPoolPort: (p, r) => store.revokeByPoolPort(p, r),
    touch: (g) => void store.touch(g.tokenId, g.minterKey),
    manager,
    log: () => {},
    ...(over.now ? { now: over.now } : {}),
    ...poolOver,
  });
  cleanups.push(async () => {
    store.close();
    await pool.close();
  });
  /** The route's mint, minus HTTP: allocate, store, issue `k`. */
  async function mint(principal: CapabilityPrincipal = session(), targetId = "t1") {
    const a = await pool.allocate(principalKeyOf(principal), "127.0.0.1");
    if (!a.ok) return a;
    const m = store.mint(targetId, principal, { preview: { tier: 3, ancestors: ["http://127.0.0.1:8000"], fixed: { origin: a.origin, originHost: a.originHost, poolPort: a.port } } });
    return { ok: true as const, port: a.port, origin: a.origin, k: pool.issueK(a.port) as string, tokenId: m.tokenId };
  }
  return { range, pool, store, mint, manager };
}

type Res = { status: number; body: string; headers: http.IncomingHttpHeaders };
const req = (port: number, path: string, o: { host?: string | null; cookie?: string; origin?: string } = {}): Promise<Res> =>
  new Promise((resolve, reject) => {
    const headers: Record<string, string> = {};
    if (o.host !== null) headers.host = o.host ?? `127.0.0.1:${port}`;
    if (o.cookie) headers.cookie = o.cookie;
    if (o.origin) headers.origin = o.origin;
    const r = http.request({ host: "127.0.0.1", port, path, headers, setHost: false, agent: false }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
    });
    r.on("error", reject);
    r.end();
  });
/** Run the first-navigation hop; returns the pool cookie to present afterwards. */
async function hop(port: number, k: string, to?: string): Promise<{ res: Res; cookie: string }> {
  const res = await req(port, `/?k=${k}${to ? `&to=${encodeURIComponent(to)}` : ""}`, { cookie: `pi_dash_token=${COOKIE}` });
  const sc = ([] as string[]).concat(res.headers["set-cookie"] ?? [])[0] ?? "";
  return { res, cookie: `pi_dash_token=${COOKIE}; ${sc.split(";")[0]}` };
}
const refused = (port: number) => new Promise<boolean>((r) => { const s = net.connect(port, "127.0.0.1"); s.on("connect", () => { s.destroy(); r(false); }); s.on("error", () => r(true)); });

describe("allocation (E55, E56, E57, E60, E72, X11, X12, P8)", () => {
  it("E55: the lowest free port, bound on the bind host, origin = http://<ip>:<port>", async () => {
    const { range, mint } = await setup(3);
    const a = await mint();
    expect(a.ok && a.port).toBe(range.from);
    expect(a.ok && a.origin).toBe(`http://127.0.0.1:${range.from}`);
    const b = await mint(session("other"), "t2");
    expect(b.ok && b.port).toBe(range.from + 1);
  });
  it("E56/E57: the last port is used; beyond it nothing binds and the allocation says exhausted", async () => {
    const { range, mint, pool } = await setup(2);
    await mint(session("a"));
    const last = await mint(session("b"));
    expect(last.ok && last.port).toBe(range.to);
    const over = await mint(session("c"));
    expect(over).toEqual({ ok: false, reason: "exhausted" });
    expect(pool.heldPorts()).toHaveLength(2);
    expect(await refused(range.to + 1)).toBe(true);
  });
  it("E60: one principal holds at most 8; a second principal still gets one", async () => {
    const { mint } = await setup(12);
    for (let i = 0; i < POOL_PRINCIPAL_CAP; i++) expect((await mint(session(), "t1")).ok, String(i)).toBe(true);
    expect(await mint(session())).toEqual({ ok: false, reason: "principal-cap" });
    expect((await mint(session("someone-else"))).ok).toBe(true);
  });
  it("E72/X12: a foreign holder is skipped (and untouched); when every port is foreign the allocation is exhausted, then recovers", async () => {
    const { range, mint } = await setup(2);
    const foreign: net.Server[] = [];
    for (const p of [range.from, range.to]) {
      const s = net.createServer();
      await new Promise<void>((r) => s.listen(p, "127.0.0.1", r));
      foreign.push(s);
    }
    cleanups.push(() => Promise.all(foreign.map((s) => new Promise<void>((r) => s.close(() => r())))).then(() => undefined));
    expect(await mint()).toEqual({ ok: false, reason: "exhausted" });
    await new Promise<void>((r) => foreign[0].close(() => r()));
    const later = await mint();
    expect(later.ok && later.port).toBe(range.from); // no negative caching
  });
  it("P8: 20 concurrent allocations on a 6-port pool never bind a port twice; the rest are exhausted", async () => {
    const { mint, pool } = await setup(6);
    const out = await Promise.all(Array.from({ length: 20 }, (_, i) => mint(session(`p${i % 5}`))));
    const ok = out.filter((o) => o.ok);
    expect(ok).toHaveLength(6);
    expect(new Set(ok.map((o) => (o.ok ? o.port : 0))).size).toBe(6);
    expect(out.filter((o) => !o.ok).every((o) => !o.ok && o.reason === "exhausted")).toBe(true);
    expect(pool.heldPorts()).toHaveLength(6);
  });
  it("an unconfigured pool is `disabled`", async () => {
    const pool = createPreviewPool({ range: () => undefined, bindHost: () => "127.0.0.1", findByPoolPort: () => null, revokeByPoolPort: () => {}, manager: {} as LiveServerManager });
    expect(await pool.allocate("k", "127.0.0.1")).toEqual({ ok: false, reason: "disabled" });
    expect(pool.poolPorts()).toEqual([]);
  });
});

describe("admission: Host binding, session, pool cookie, Origin (E62, E63, E64, E65, E66, E67, E71)", () => {
  it("E63: `?k=` is one-shot: 302 to `to` with a host-only HttpOnly cookie; replay with cookie → clean redirect; replay without cookie, garbage → 404", async () => {
    const { mint } = await setup();
    const m = await mint();
    if (!m.ok) throw new Error("mint");
    const { res, cookie } = await hop(m.port, m.k, "/deep");
    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("/deep");
    const sc = String(res.headers["set-cookie"]);
    expect(sc).toMatch(new RegExp(`^pi_dash_pool_${m.port}=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=/; Max-Age=\\d+$`));
    expect(sc).not.toContain("Domain");
    const again = await req(m.port, `/?k=${m.k}`, { cookie });
    expect(again.status).toBe(302);
    expect(again.headers.location).toBe("/");
    expect((await req(m.port, `/?k=${m.k}`, { cookie: `pi_dash_token=${COOKIE}` })).status).toBe(404);
    expect((await req(m.port, "/?k=garbage", { cookie: `pi_dash_token=${COOKIE}` })).status).toBe(404);
    expect((await req(m.port, "/anything", { cookie })).body).toBe("upstream-body");
  });
  it("E62: only (right session, right pool cookie, no/equal Origin) is forwarded; the upstream sees no pi_dash_* cookie", async () => {
    const { mint } = await setup();
    const m = await mint();
    if (!m.ok) throw new Error("mint");
    const { cookie } = await hop(m.port, m.k);
    const wrongSession = cookie.replace(COOKIE, "someone-elses-valid-session");
    const noPool = `pi_dash_token=${COOKIE}`;
    const wrongPool = cookie.replace(/pi_dash_pool_(\d+)=[^;]+/, "pi_dash_pool_$1=forged");
    const cases: [string, { cookie?: string; origin?: string }, number][] = [
      ["ok", { cookie }, 200],
      ["ok + equal Origin", { cookie, origin: m.origin }, 200],
      ["other valid session", { cookie: wrongSession }, 404],
      ["no pool cookie", { cookie: noPool }, 404],
      ["forged pool cookie", { cookie: wrongPool }, 404],
      ["no cookie", {}, 404],
      ["Origin other port", { cookie, origin: `http://127.0.0.1:${m.port + 1}` }, 404],
      ["Origin null", { cookie, origin: "null" }, 404],
    ];
    for (const [label, o, status] of cases) expect((await req(m.port, "/x", o)).status, label).toBe(status);
    expect(seen.length).toBe(2);
    expect(seen.every((s) => !s.cookie || !/pi_dash_/.test(s.cookie))).toBe(true);
  });
  it("E64: a re-mint gives a fresh `k` on the SAME listener; the old unconsumed `k` is dead", async () => {
    const { mint, pool } = await setup();
    const m = await mint();
    if (!m.ok) throw new Error("mint");
    const k2 = pool.issueK(m.port) as string;
    expect((await req(m.port, `/?k=${m.k}`, { cookie: `pi_dash_token=${COOKIE}` })).status).toBe(404);
    expect((await req(m.port, `/?k=${k2}`, { cookie: `pi_dash_token=${COOKIE}` })).status).toBe(302);
    expect(pool.heldPorts()).toHaveLength(1);
  });
  it("E65: `to` must be a single-slash root-relative path; every other class redirects to `/`", () => {
    for (const [to, want] of [["/deep", "/deep"], ["//evil.example/", "/"], ["https://evil.example/", "/"], ["/\\evil", "/"], ["%2F%2Fevil", "/"], ["", "/"], ["/a\nb", "/"], ["/" + "a".repeat(4000), "/"], [null, "/"], ["/ok?x=1#h", "/ok?x=1#h"]] as const) {
      expect(safeTo(to), String(to).slice(0, 20)).toBe(want);
    }
  });
  it("E66: a repeated pi_dash_token or pool cookie → 404 nothing forwarded; two DIFFERENT pool cookies are fine and both stripped", async () => {
    const { mint } = await setup();
    const m = await mint();
    if (!m.ok) throw new Error("mint");
    const { cookie } = await hop(m.port, m.k);
    expect((await req(m.port, "/x", { cookie: `${cookie}; pi_dash_token=${COOKIE}` })).status).toBe(404);
    expect((await req(m.port, "/x", { cookie: `${cookie}; ${cookie.split("; ")[1]}` })).status).toBe(404);
    expect(seen).toHaveLength(0);
    expect((await req(m.port, "/x", { cookie: `${cookie}; pi_dash_pool_9999=zzz` })).status).toBe(200);
    expect(seen[0].cookie ?? "").not.toContain("pi_dash_");
  });
  it("E67: only the exact origin host is served; everything else is 403 (distinct from the 404 credential refusal)", async () => {
    const { mint } = await setup();
    const m = await mint();
    if (!m.ok) throw new Error("mint");
    const { cookie } = await hop(m.port, m.k);
    for (const host of [`127.0.0.1:${m.port + 1}`, "127.0.0.1", `evil.example:${m.port}`, `LOCALHOST:${m.port}`, `127.0.0.1.:${m.port}`]) {
      const r = await req(m.port, "/x", { cookie, host });
      expect(r.status, String(host)).toBe(403);
      expect(JSON.parse(r.body)).toEqual({ error: "host_not_allowed" });
    }
    expect((await req(m.port, "/x", { cookie })).status).toBe(200);
  });
  it("E71: dashboard paths are forwarded to the upstream as plain paths, never handled by the listener", async () => {
    const { mint } = await setup();
    const m = await mint();
    if (!m.ok) throw new Error("mint");
    const { cookie } = await hop(m.port, m.k);
    for (const p of ["/api/sessions", "/ws", "/auth/login", "/preview/AAAAAAAAAAAAAAAAAAAAAA/", "/live/t1/"]) {
      const r = await req(m.port, p, { cookie });
      expect(r.body, p).toBe("upstream-body");
      expect(r.headers["set-cookie"], p).toBeUndefined();
    }
    expect(seen.map((s) => s.url)).toEqual(["/api/sessions", "/ws", "/auth/login", "/preview/AAAAAAAAAAAAAAAAAAAAAA/", "/live/t1/"]);
  });
  it("X14: a dead upstream is a 502 and the listener stays up", async () => {
    const { mint } = await setup();
    const m = await mint();
    if (!m.ok) throw new Error("mint");
    const { cookie } = await hop(m.port, m.k);
    upstream.closeAllConnections?.();
    await new Promise<void>((r) => upstream.close(() => r()));
    const r = await req(m.port, "/x", { cookie });
    expect(r.status).toBe(502);
    expect(r.body).not.toContain(String(upstreamPort));
    expect((await req(m.port, "/x", {})).status).toBe(404); // still answering
  });
});

describe("release on every deletion path (E68, E69, X13, X28, X29, P7)", () => {
  it("E68: revoke by device / session, target removal, eviction-by-close: the listener closes, the port refuses, and is reusable", async () => {
    const { mint, store, pool, range } = await setup(3);
    const a = await mint(session("s1"));
    if (!a.ok) throw new Error("mint");
    store.revokeBySessionKey(sessionKeyOf("s1"));
    expect(await refused(a.port)).toBe(true);
    expect(pool.heldPorts()).toEqual([]);
    const dev: CapabilityPrincipal = { kind: "device", tier: "control", deviceId: "d1" };
    const b = await mint(dev);
    if (!b.ok) throw new Error("mint");
    expect(b.port).toBe(range.from); // reused
    store.revokeByDevice("d1");
    expect(await refused(b.port)).toBe(true);
    const c = await mint(session("s2"));
    if (!c.ok) throw new Error("mint");
    store.revokeByTarget("t1");
    expect(await refused(c.port)).toBe(true);
    store.revokeByTarget("t1"); // a second delete is a no-op
    store.close();
    expect(pool.heldPorts()).toEqual([]);
  });
  it("E68: open sockets are destroyed at release", async () => {
    const { mint, store } = await setup();
    const m = await mint(session("s1"));
    if (!m.ok) throw new Error("mint");
    const sock = net.connect(m.port, "127.0.0.1");
    sock.on("error", () => {});
    await new Promise<void>((r) => sock.once("connect", () => r()));
    const closed = new Promise<void>((r) => sock.once("close", () => r()));
    store.revokeBySessionKey(sessionKeyOf("s1"));
    await closed;
  });
  it("E69: an idle capability releases its port at the sweep tick without any mint; the sweep timer is unref'd", async () => {
    let now = 1_000_000;
    const { mint, pool, store } = await setup(2, { now: () => now, sweepIntervalMs: 40 });
    const m = await mint();
    if (!m.ok) throw new Error("mint");
    expect(pool.heldPorts()).toHaveLength(1);
    now += 30 * 60_000 + 1;
    await new Promise((r) => setTimeout(r, 150));
    expect(pool.heldPorts()).toEqual([]);
    expect(await refused(m.port)).toBe(true);
    const timer = (store as unknown as { sweeper?: { hasRef?: () => boolean } }).sweeper;
    expect(timer === undefined || timer.hasRef?.() === false).toBe(true);
  });
  it("X13: a listener that closes outside the store's control deletes its entry (listener-error); the next mint reallocates", async () => {
    const { mint, store, pool } = await setup(2);
    const m = await mint(session("s1"));
    if (!m.ok) throw new Error("mint");
    // Closing every connection and the listening socket from outside: emulate with the store seeing the entry gone.
    store.revokeByPoolPort(m.port, "listener-error");
    expect(pool.heldPorts()).toEqual([]);
    expect(store.findByPoolPort(m.port)).toBeNull();
    expect((await mint(session("s1"))).ok).toBe(true);
  });
  it("X28: the session ends between mint and the `?k=` hop: the listener is gone (refused) and the port is reusable", async () => {
    const { mint, store } = await setup(2);
    const m = await mint(session("s1"));
    if (!m.ok) throw new Error("mint");
    store.revokeBySessionKey(sessionKeyOf("s1"));
    await expect(req(m.port, `/?k=${m.k}`, { cookie: `pi_dash_token=${COOKIE}` })).rejects.toThrow();
    expect((await mint(session("s3"))).ok).toBe(true);
  });
  it("X29: close() releases every listener and open keep-alive sockets; the pool can be re-bound at once", async () => {
    const { mint, pool, range } = await setup(3);
    const ports: number[] = [];
    for (const s of ["a", "b", "c"]) {
      const m = await mint(session(s));
      if (m.ok) ports.push(m.port);
    }
    const socks = await Promise.all(ports.map((p) => new Promise<net.Socket>((r) => { const s = net.connect(p, "127.0.0.1", () => r(s)); })));
    await pool.close();
    expect(pool.heldPorts()).toEqual([]);
    for (const p of ports) expect(await refused(p)).toBe(true);
    expect(socks.every((s) => s.destroyed || s.readyState !== "open")).toBe(true);
    const again = createPreviewPool({ range: () => range, bindHost: () => "127.0.0.1", findByPoolPort: () => null, revokeByPoolPort: () => {}, manager: {} as LiveServerManager });
    expect((await again.allocate("k", "127.0.0.1")).ok).toBe(true);
    await again.close();
  });
  it("P7: 40 mint → hop → revoke cycles leave no listening pool port and no held listener", async () => {
    const { mint, store, pool, range } = await setup(3);
    for (let i = 0; i < 40; i++) {
      const m = await mint(session(`s${i}`));
      if (!m.ok) throw new Error(`mint ${i}`);
      await hop(m.port, m.k);
      store.revokeBySessionKey(sessionKeyOf(`s${i}`));
    }
    expect(pool.heldPorts()).toEqual([]);
    for (let p = range.from; p <= range.to; p++) expect(await refused(p)).toBe(true);
  });
});

describe("the mint route (E57, E61)", () => {
  const apps: FastifyInstance[] = [];
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()));
  });
  async function mk(opts: { principal: "session" | "local" | "device"; poolSize?: number; ipDnsSuffix?: string; bind?: string; interfaces?: string[] }) {
    const { range, store, manager } = await setup(opts.poolSize ?? 3);
    const logs: string[] = [];
    const bindPool = createPreviewPool({
      range: () => range,
      bindHost: () => opts.bind ?? "127.0.0.1",
      findByPoolPort: (p) => store.findByPoolPort(p),
      revokeByPoolPort: (p, r) => store.revokeByPoolPort(p, r),
      manager,
      interfaceAddresses: () => opts.interfaces ?? [],
      log: (l) => logs.push(l),
    });
    cleanups.push(() => bindPool.close());
    // Re-point the store's onDelete at the pool this route uses.
    (store as unknown as { onDelete?: unknown }).onDelete = (e: never, r: never) => bindPool.onDelete(e, r);
    const app = Fastify({ logger: false });
    apps.push(app);
    app.decorateRequest("isAuthenticated", false);
    app.addHook("onRequest", async (r) => {
      const x = r as unknown as Record<string, unknown>;
      if (opts.principal === "session") {
        x.authVia = "session";
        x.principalTier = "control";
        x.cookies = { pi_dash_token: COOKIE };
      } else if (opts.principal === "device") {
        x.authVia = "device";
        x.principalTier = "control";
        x.principalDeviceId = "d1";
      }
    });
    const resolved = resolvePreviewOrigins(
      parsePreviewOrigins({ enabled: true, portPool: `${range.from}-${range.to}`, ...(opts.ipDnsSuffix ? { ipDnsSuffix: opts.ipDnsSuffix } : {}) }).value,
      { port: 8000, piPort: 9999, allowedHosts: [], publicBaseUrls: [], corsOrigins: [] },
    );
    registerLiveServerRoutes(app, manager, { networkGuard: async () => undefined, capabilities: store, pool: bindPool, previewOrigins: () => resolved, log: (l) => logs.push(l) });
    await app.ready();
    const mint = (host = "192.168.1.5:8000", id = "t1") =>
      app.inject({ method: "POST", url: `/api/live-server/${id}/capability`, remoteAddress: "192.168.1.9", headers: { host, origin: `http://${host}` }, payload: { accept: ["origin", "preview"] } });
    return { mint, bindPool, logs, store, range };
  }
  it("E61: tier 3 only for a session / device principal on a Host IP the bind address answers; everything else falls through", async () => {
    const wildcard = { bind: "0.0.0.0", interfaces: ["192.168.1.5"] };
    const ok = await mk({ principal: "session", ...wildcard });
    const r = (await ok.mint()).json();
    expect(r.tier).toBe(3);
    expect(r.origin).toBe(`http://192.168.1.5:${ok.range.from}`);
    expect(r.path).toMatch(/^\/\?k=[A-Za-z0-9_-]{43}$/);
    expect((await ok.mint("192.168.1.77:8000")).json().tier).not.toBe(3); // not a local interface IP
    // A local principal never gets tier 3 (tier 1 owns it); a paired device does (R3'; the full table is test-plan #RE3).
    const other = await mk({ principal: "local", ...wildcard });
    expect((await other.mint()).json().tier).not.toBe(3);
    expect(other.bindPool.heldPorts()).toEqual([]);
    expect((await (await mk({ principal: "device", ...wildcard })).mint()).json().tier).toBe(3);
    // A specific bind answers only that IP (no real bind to a LAN address in CI: the predicate is what the route consults).
    const bound = createPreviewPool({ range: () => undefined, bindHost: () => "192.168.1.5", findByPoolPort: () => null, revokeByPoolPort: () => {}, manager: {} as LiveServerManager, interfaceAddresses: () => ["10.0.0.5"] });
    expect(bound.canServeHost("192.168.1.5")).toBe(true);
    expect(bound.canServeHost("10.0.0.5")).toBe(false); // an interface IP is not enough when bound to one address
    const wild = createPreviewPool({ range: () => undefined, bindHost: () => "0.0.0.0", findByPoolPort: () => null, revokeByPoolPort: () => {}, manager: {} as LiveServerManager, interfaceAddresses: () => ["10.0.0.5"] });
    expect(wild.canServeHost("10.0.0.5")).toBe(true);
    expect(wild.canServeHost("10.0.0.6")).toBe(false);
  });
  it("E57: an exhausted pool falls through (tier 4 with ipDnsSuffix, else 5), HTTP 200, with the `pool exhausted` line", async () => {
    const withDns = await mk({ principal: "session", bind: "0.0.0.0", interfaces: ["192.168.1.5"], poolSize: 1, ipDnsSuffix: "sslip.io" });
    expect((await withDns.mint()).json().tier).toBe(3);
    // a second principal: the one-port pool is held
    const second = await withDns.mint("192.168.1.5:8000", "t2");
    expect(second.statusCode).toBe(200);
    expect(second.json().tier).toBe(4);
    expect(withDns.logs.some((l) => l.includes("pool exhausted"))).toBe(true);
    const noDns = await mk({ principal: "session", bind: "0.0.0.0", interfaces: ["192.168.1.5"], poolSize: 1 });
    await noDns.mint();
    const fall = await noDns.mint("192.168.1.5:8000", "t2");
    expect(fall.statusCode).toBe(200);
    expect(fall.json().tier).toBe("legacy");
  });
  it("a re-mint of the same capability reuses the listener and issues a fresh `k`", async () => {
    const { mint, bindPool } = await mk({ principal: "session", bind: "0.0.0.0", interfaces: ["192.168.1.5"] });
    const a = (await mint()).json();
    const b = (await mint()).json();
    expect(b.origin).toBe(a.origin);
    expect(b.path).not.toBe(a.path);
    expect(bindPool.heldPorts()).toHaveLength(1);
  });
});

// ---- R3' (enable-remote-preview-origins-by-default, D9): device / network-trust principals on pool ports ----

/** The test client always connects from loopback, so a principal "minted from the peer" records `127.0.0.1`. */
const LOOPBACK_PEER = "127.0.0.1";
/** `peerIp: null` = no recorded peer. */
const device = (peerIp: string | null = LOOPBACK_PEER, id = "d1"): CapabilityPrincipal => ({ kind: "device", tier: "control", deviceId: id, ...(peerIp ? { peerIp } : {}) });
const network = (peerIp: string | null = LOOPBACK_PEER): CapabilityPrincipal => ({ kind: "network", ...(peerIp ? { peerIp } : {}) });
/** The first-navigation hop of a principal that presents NO dashboard credential: returns the pool cookie alone. */
async function hopBare(port: number, k: string, to?: string): Promise<{ res: Res; cookie: string }> {
  const res = await req(port, `/?k=${k}${to ? `&to=${encodeURIComponent(to)}` : ""}`);
  const sc = ([] as string[]).concat(res.headers["set-cookie"] ?? [])[0] ?? "";
  return { res, cookie: sc.split(";")[0] };
}

describe("device / network peer binding (test-plan #RE5)", () => {
  it("RE5: the minting peer is admitted (also as an IPv4-mapped address on a `::` bind); another peer → 404 and `k` is NOT consumed", async () => {
    const { mint } = await setup(4, {}, { networkTrust: () => true });
    const other = device("192.168.1.21");
    const m = await mint(other);
    if (!m.ok) throw new Error("mint");
    expect((await req(m.port, `/?k=${m.k}`)).status).toBe(404); // loopback is not `.21`
    expect((await req(m.port, `/?k=${m.k}`)).status).toBe(404); // and the failed attempts did not burn the one-shot secret
    other.peerIp = "::ffff:127.0.0.1"; // the same minting peer, written the way an IPv4-mapped socket reports it
    const { res, cookie } = await hopBare(m.port, m.k);
    expect(res.status).toBe(302);
    expect((await req(m.port, "/x", { cookie })).body).toBe("upstream-body");
    // a network principal obeys the same binding
    const net1 = network("192.168.1.21");
    const n = await mint(net1, "t2");
    if (!n.ok) throw new Error("mint");
    expect((await req(n.port, `/?k=${n.k}`)).status).toBe(404);
    net1.peerIp = LOOPBACK_PEER;
    expect((await hopBare(n.port, n.k)).res.status).toBe(302);
  });
  it("RE5: a dual-stack `::` bind reports a loopback peer as `::ffff:127.0.0.1`; the normalised comparison still admits it", async () => {
    const { mint } = await setup(4, {}, { bindHost: () => "::" });
    const m = await mint(device(LOOPBACK_PEER));
    if (!m.ok) throw new Error("mint");
    const { res, cookie } = await hopBare(m.port, m.k);
    expect(res.status).toBe(302);
    expect((await req(m.port, "/x", { cookie })).status).toBe(200);
  });
  it("RE5: after the exchange another peer holding the cookie → 404; an entry WITHOUT peerIp refuses every request", async () => {
    const logs: string[] = [];
    const { mint } = await setup(4, {}, { log: (l) => logs.push(l) });
    const p = device();
    const m = await mint(p);
    if (!m.ok) throw new Error("mint");
    const { cookie } = await hopBare(m.port, m.k);
    expect((await req(m.port, "/x", { cookie })).status).toBe(200);
    p.peerIp = "192.168.1.21";
    expect((await req(m.port, "/x", { cookie })).status).toBe(404);
    delete p.peerIp;
    expect((await req(m.port, "/x", { cookie })).status).toBe(404);
    expect((await req(m.port, "/", { cookie })).status).toBe(404);
    // an entry minted with no peer at all never admits the hop either
    const bare = await mint(device(null, "d2"), "t2");
    if (!bare.ok) throw new Error("mint");
    expect((await req(bare.port, `/?k=${bare.k}`)).status).toBe(404);
    // the refusal is named, once per listener, with no address and no secret
    const refusals = logs.filter((l) => l.includes("pool refuse"));
    expect(refusals.length).toBeGreaterThan(0);
    expect(refusals.every((l) => /^\[live-preview\] pool refuse port=\d+ reason=peer-mismatch$/.test(l))).toBe(true);
    expect(refusals.filter((l) => l.includes(`port=${m.port} `))).toHaveLength(1);
    expect(refusals.join("\n")).not.toMatch(/192\.168\.1\.21|127\.0\.0\.1|pi_dash_pool/);
  });
  it("RE5: a network principal that stops passing the trust predicate is refused and its listener closed; a different peer is not able to close it", async () => {
    let trusted = true;
    const { mint, pool } = await setup(4, {}, { networkTrust: () => trusted });
    const p = network();
    const m = await mint(p);
    if (!m.ok) throw new Error("mint");
    const { cookie } = await hopBare(m.port, m.k);
    expect((await req(m.port, "/x", { cookie })).status).toBe(200);
    p.peerIp = "192.168.1.21"; // a request from a different peer fails on the peer term first and never reaches the trust check
    trusted = false;
    expect((await req(m.port, "/x", { cookie })).status).toBe(404);
    expect(pool.heldPorts()).toEqual([m.port]);
    p.peerIp = LOOPBACK_PEER; // the minting peer itself no longer passes
    expect((await req(m.port, "/x", { cookie })).status).toBe(404);
    for (let i = 0; i < 50 && !(await refused(m.port)); i++) await new Promise((r) => setTimeout(r, 20));
    expect(await refused(m.port)).toBe(true);
  });
  it("RE5: without a `networkTrust` dependency a network principal is never admitted", async () => {
    const { mint } = await setup();
    const m = await mint(network());
    if (!m.ok) throw new Error("mint");
    expect((await req(m.port, `/?k=${m.k}`)).status).toBe(404);
  });
});

describe("pool cookie lifecycle incl. Max-Age (test-plan #RE6)", () => {
  const T0 = 5_000_000;
  /** Mint a STATIC entry (2 h absolute / 10 min idle) at T0 on a fake clock, then advance (keeping it alive) until `remainingMs` of absolute life are left. */
  async function entryWithRemaining(principal: CapabilityPrincipal, remainingMs: number) {
    let now = T0;
    const { pool, store } = await setup(3, { now: () => now }, {});
    const a = await pool.allocate(principalKeyOf(principal), "127.0.0.1");
    if (!a.ok) throw new Error("allocate");
    const m = store.mint("t1", principal, { kind: "static", preview: { tier: 3, ancestors: ["http://127.0.0.1:8000"], fixed: { origin: a.origin, originHost: a.originHost, poolPort: a.port } } });
    const k = pool.issueK(a.port) as string;
    const target = T0 + 7_200_000 - remainingMs;
    while (now < target) {
      now = Math.min(now + 300_000, target);
      expect(store.touch(m.tokenId, principalKeyOf(principal)), "kept alive").toBe(true);
    }
    return { port: a.port, k, pool };
  }
  it("RE6: Max-Age = max(1, ceil(remaining/1000)) for session AND device principals: 7200 / 61 / 2 / 1", async () => {
    for (const mk of [() => session(), () => device()] as const) {
      for (const [remaining, want] of [[7_200_000, 7200], [61_000, 61], [1_200, 2], [200, 1]] as const) {
        const p = mk();
        const e = await entryWithRemaining(p, remaining);
        const res = await req(e.port, `/?k=${e.k}`, p.kind === "session" ? { cookie: `pi_dash_token=${COOKIE}` } : {});
        expect(res.status, `${p.kind} ${remaining}`).toBe(302);
        const sc = String(res.headers["set-cookie"]);
        expect(sc, `${p.kind} ${remaining}`).toMatch(new RegExp(`^pi_dash_pool_${e.port}=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${want}$`));
        expect(sc).not.toContain("Domain");
      }
    }
  });
  it("RE6: the formula floors at 1 second at and past the expiry", () => {
    expect(poolCookieMaxAge(10_000, 10_000)).toBe(1);
    expect(poolCookieMaxAge(10_000, 10_000 + 5)).toBe(1);
    expect(poolCookieMaxAge(10_000, 10_000 - 1)).toBe(1);
    expect(poolCookieMaxAge(10_000, 10_000 - 1001)).toBe(2);
    expect(poolCookieMaxAge(10_000 + 7_200_000, 10_000)).toBe(7200);
  });
  it("RE6: replay without the cookie 404; with it → the clean URL; a re-mint voids the earlier `k`; another port's cookie is refused", async () => {
    const { mint, pool } = await setup(4);
    const a = await mint(device("127.0.0.1", "dA"));
    const b = await mint(device("127.0.0.1", "dB"), "t2");
    if (!a.ok || !b.ok) throw new Error("mint");
    const { cookie } = await hopBare(a.port, a.k, "/deep");
    expect((await req(a.port, `/?k=${a.k}`)).status).toBe(404);
    const again = await req(a.port, `/?k=${a.k}`, { cookie });
    expect(again.status).toBe(302);
    expect(again.headers.location).toBe("/");
    const k2 = pool.issueK(b.port) as string;
    expect((await req(b.port, `/?k=${b.k}`)).status).toBe(404); // superseded by the re-mint
    expect((await req(b.port, "/x", { cookie })).status).toBe(404); // A's pool cookie on B's port
    expect((await hopBare(b.port, k2)).res.status).toBe(302);
  });
  it("RE6: an unusable `to` redirects to `/` with `k` consumed; a 2048-character `to` is honoured, 2049 is not", async () => {
    const { mint } = await setup(8);
    for (const [to, want] of [["//evil.example/", "/"], ["/a\\b", "/"], ["/a%0Ab", "/a%0Ab"], ["no-slash", "/"], [`/${"a".repeat(2047)}`, `/${"a".repeat(2047)}`], [`/${"a".repeat(2048)}`, "/"]] as const) {
      const m = await mint(device("127.0.0.1", `d-${to.length}`));
      if (!m.ok) throw new Error("mint");
      const { res } = await hopBare(m.port, m.k, to);
      expect(res.status, to.slice(0, 12)).toBe(302);
      expect(res.headers.location, to.slice(0, 12)).toBe(want);
      expect((await req(m.port, `/?k=${m.k}`)).status).toBe(404); // consumed regardless
    }
    expect(safeTo("/a\nb")).toBe("/");
  });
});

describe("the listener never uses the device credential (test-plan #RX2)", () => {
  const BEARER = "pi_dev_SECRETBEARERVALUE0123456789";
  const proxyDeps: LiveProxyDeps = { isDeviceBearer: (t) => t === BEARER, isKnownBearer: (t) => t === BEARER };
  it("RX2: `pi_dash_device` alone / `Authorization` alone → 404 (nothing forwarded, nothing logged); pool cookie + device cookie → admitted with no pi_dash_* cookie or bearer upstream; device cookie + a foreign session cookie → 404", async () => {
    const logs: string[] = [];
    const { mint } = await setup(3, {}, { log: (l) => logs.push(l), proxyDeps: () => proxyDeps });
    const m = await mint(device());
    if (!m.ok) throw new Error("mint");
    const deviceCookie = `pi_dash_device=${BEARER}`;
    const hopRes = await req(m.port, `/?k=${m.k}`, { cookie: deviceCookie }); // the cookie is simply not a credential: admission is peer + `k`
    const poolCookie = String(hopRes.headers["set-cookie"]).split(";")[0];
    expect(hopRes.status).toBe(302);
    // (1) device cookie only, on an API path of the pool origin
    expect((await req(m.port, "/api/x", { cookie: deviceCookie })).status).toBe(404);
    // (2) bearer only
    const withBearer = await new Promise<Res>((resolve, reject) => {
      const r = http.request({ host: "127.0.0.1", port: m.port, path: "/api/x", headers: { host: `127.0.0.1:${m.port}`, authorization: `Bearer ${BEARER}` }, setHost: false, agent: false }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
      });
      r.on("error", reject);
      r.end();
    });
    expect(withBearer.status).toBe(404);
    expect(seen).toHaveLength(0);
    // (3) pool cookie + device cookie + bearer: admitted, and none of it reaches the upstream
    const ok = await new Promise<Res>((resolve, reject) => {
      const r = http.request(
        { host: "127.0.0.1", port: m.port, path: "/api/x", headers: { host: `127.0.0.1:${m.port}`, cookie: `${poolCookie}; ${deviceCookie}; theme=dark`, authorization: `Bearer ${BEARER}` }, setHost: false, agent: false },
        (res) => {
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
        },
      );
      r.on("error", reject);
      r.end();
    });
    expect(ok.status).toBe(200);
    expect(seen).toHaveLength(1);
    expect(seen[0].cookie ?? "").not.toMatch(/pi_dash_/);
    expect(seen[0].cookie).toContain("theme=dark"); // the app's own cookie survives
    expect(seen[0].authorization).toBeUndefined();
    // (4) device cookie + someone else's valid session cookie, no pool cookie
    expect((await req(m.port, "/api/x", { cookie: `${deviceCookie}; pi_dash_token=${COOKIE}` })).status).toBe(404);
    expect(seen).toHaveLength(1);
    expect(logs.join("\n")).not.toContain(BEARER);
  });
});
