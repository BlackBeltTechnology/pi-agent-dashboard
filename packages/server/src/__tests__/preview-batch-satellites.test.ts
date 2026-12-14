/**
 * Consolidated preview tiny satellite tests (merged from 5 files).
 */
import { createNetworkGuardHook, type GuardDenialLogEntry } from "../auth/localhost-guard.js";
import { createRouteTierGate } from "../auth/route-tier-gate.js";
import { getResolvedPreviewOrigins, resetConfigSnapshot, setPreviewOriginsRuntime } from "../config-snapshot.js";
import { type CapabilityPrincipal, createLiveCapabilityHook, LiveCapabilityStore } from "../live-server/live-capability.js";
import { liveLog } from "../live-server/live-log.js";
import { createLiveServerManager, type LiveServerManager } from "../live-server/live-server-manager.js";
import { containDashboardRedirects } from "../live-server/live-server-proxy.js";
import { createPreviewObserver, MAX_TRACKED, REFUSE_WINDOW_MS } from "../live-server/preview-observe.js";
import { previewLogHash } from "../live-server/preview-origin.js";
import { PreviewPathStore } from "../live-server/preview-path-store.js";
import { createPreviewPool } from "../live-server/preview-pool.js";
import { reservePreviewPath } from "../live-server/preview-reserve.js";
import { registerLiveServerRoutes } from "../routes/live-server-routes.js";
import { createTestServer, type TestServerHandle } from "../test-support/test-server.js";
import { HOST, INVALID, makeConfigWriter, SEPARATE, SHARED, sharedWarnings } from "./helpers/preview-origins-churn-kit.js";
import { parsePreviewOrigins, resolvePreviewOrigins } from "@blackbelt-technology/pi-dashboard-shared/preview-origins.js";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("preview-dispatch-server", () => {
/**
 * The dispatch seam inside the REAL dashboard server (`server.ts` wiring of D3): a preview-shaped Host is
 * answered by `previewApp` (opaque 403), an ordinary Host by the dashboard; a preview-shaped upgrade is
 * refused before the dashboard upgrade switch.
 *
 * See change: serve-live-previews-on-capability-origin (D3; task 3.6).
 */

let handle: TestServerHandle | undefined;
afterEach(async () => {
  await handle?.stop();
  handle = undefined;
});

const LABEL = "a".repeat(26);

function get(port: number, host: string, path = "/api/health"): Promise<{ status: number; body: string; headers: http.IncomingHttpHeaders }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path, headers: { host }, setHost: false }, (res) => {
      let body = "";
      res.on("data", (c) => {
        body += c;
      });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body, headers: res.headers }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("preview dispatch inside the dashboard server", () => {
  it("an unknown label Host gets the opaque preview 403; a normal Host reaches the dashboard", async () => {
    handle = await createTestServer();
    const preview = await get(handle.httpPort, `${LABEL}.localhost:${handle.httpPort}`);
    expect(preview.status).toBe(403);
    expect(JSON.parse(preview.body)).toEqual({ error: "host_not_allowed" });
    expect(preview.headers["access-control-allow-origin"]).toBeUndefined();

    const dash = await get(handle.httpPort, `localhost:${handle.httpPort}`);
    expect(dash.status).toBe(200);
    expect(JSON.parse(dash.body).ok).toBe(true);
  });

  it("the dashboard SPA, API and auth paths are not reachable through a preview Host", async () => {
    handle = await createTestServer();
    for (const p of ["/", "/api/health", "/api/sessions", "/auth/logout"]) {
      const r = await get(handle.httpPort, `${LABEL}.localhost:${handle.httpPort}`, p);
      expect(r.status, p).toBe(403);
      expect(r.body, p).not.toContain("ok");
    }
  });

  it("a preview-shaped upgrade is refused with a bare 403 before the dashboard upgrade switch", async () => {
    handle = await createTestServer();
    const port = handle.httpPort;
    const out = await new Promise<string>((resolve) => {
      const s = net.connect(port, "127.0.0.1", () =>
        s.write(
          `GET /ws HTTP/1.1\r\nHost: ${LABEL}.localhost:${port}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Key: x\r\nSec-WebSocket-Version: 13\r\n\r\n`,
        ),
      );
      let buf = "";
      s.on("data", (c) => {
        buf += c.toString();
      });
      s.on("close", () => resolve(buf));
      s.on("error", () => resolve(buf));
    });
    expect(out).toContain("403");
  });
});
});

describe("preview-observe", () => {
/**
 * Preview observability (D13): exact redacted line grammar, refuse/admit rate limiting, drop reasons, no secret in any line.
 * See change: serve-live-previews-on-capability-origin (D13; test-plan #E156, #E157, #P18, #X41).
 */

const H = /^[0-9a-f]{8}$/;
const POLICY = { policy: { egress: "restricted", scripts: false } } as const;

describe("refuse / admit lines (E157, P18)", () => {
  it("one `refuse` per h per 60 s window (boundaries), distinct h each logged, `admit` only for the first request of an entry", () => {
    let t = 0;
    const lines: string[] = [];
    const o = createPreviewObserver({ sink: (l) => lines.push(l), now: () => t });
    for (let i = 0; i < 1000; i++) o.refused("unknown", "abcdef12");
    expect(lines).toEqual(["[live-preview] refuse h=abcdef12 reason=unknown"]);
    t = REFUSE_WINDOW_MS - 1;
    o.refused("unknown", "abcdef12");
    expect(lines).toHaveLength(1); // 59.999 s: still suppressed
    t = REFUSE_WINDOW_MS;
    o.refused("expired", "abcdef12");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toBe("[live-preview] refuse h=abcdef12 reason=expired");
    for (let i = 0; i < 100; i++) o.refused("unknown", i.toString(16).padStart(8, "0"));
    expect(lines).toHaveLength(102); // 100 distinct labels each logged once
    o.admitted("11111111", 1);
    o.admitted("11111111", 1);
    expect(lines.filter((l) => l.includes(" admit "))).toEqual(["[live-preview] admit h=11111111 tier=1"]);
    o.forget("11111111");
    o.admitted("11111111", 1);
    expect(lines.filter((l) => l.includes(" admit "))).toHaveLength(2);
  });
  it("tracked state is bounded (256 hosts / 1024 admits) however many distinct labels arrive", () => {
    const o = createPreviewObserver({ sink: () => {} });
    for (let i = 0; i < 5000; i++) {
      o.refused("unknown", i.toString(16).padStart(8, "0"));
      o.admitted(`a${i.toString(16).padStart(7, "0")}`, 2);
    }
    expect(o.size().refuse).toBeLessThanOrEqual(MAX_TRACKED);
    expect(o.size().admit).toBeLessThanOrEqual(MAX_TRACKED * 4);
  });
  it("a refusal with no label-shaped host is keyed by reason (no `h=` field)", () => {
    const lines: string[] = [];
    const o = createPreviewObserver({ sink: (l) => lines.push(l) });
    o.refused("malformed-host");
    o.refused("malformed-host");
    expect(lines).toEqual(["[live-preview] refuse reason=malformed-host"]);
  });
});

describe("liveLog formatting + redaction (X41)", () => {
  it("bare tokens print bare; anything else is JSON-encoded (no forged second line); capability-shaped paths are redacted", () => {
    const lines: string[] = [];
    liveLog((l) => lines.push(l), "mint", { tier: 1, target: "vite-5173", h: "abcdef12", via: "dash.example.com:8000", peerLocal: true, reason: "first-match" });
    expect(lines[0]).toBe("[live-preview] mint tier=1 target=vite-5173 h=abcdef12 via=dash.example.com:8000 peerLocal=true reason=first-match");
    liveLog((l) => lines.push(l), "x", { note: "a b\n[live-preview] forged", n: undefined });
    expect(lines[1]).not.toContain("\n");
    expect(lines[1]).toContain('note="a b\\n[live-preview] forged"');
    liveLog((l) => lines.push(l), "x", { path: "/live/t/~c/ABCDEFGHIJKLMNOPQRSTUV/x", pid: "/preview/AAAAAAAAAAAAAAAAAAAAAA/y" });
    expect(lines[2]).not.toContain("ABCDEFGHIJKLMNOPQRSTUV");
    expect(lines[2]).not.toContain("AAAAAAAAAAAAAAAAAAAAAA");
  });
});

describe("mint / reserve / drop lines (E156)", () => {
  const apps: FastifyInstance[] = [];
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((a) => a.close()));
  });
  async function mk() {
    const lines: string[] = [];
    const app = Fastify({ logger: false });
    apps.push(app);
    const manager = {
      get: (id: string) => (id === "vite-5173" ? { id, label: id, host: "127.0.0.1", port: 5173 } : undefined),
      getStatic: () => undefined,
      has: (id: string) => id === "vite-5173",
      use: () => {},
      list: () => [],
    } as unknown as LiveServerManager;
    app.decorateRequest("isAuthenticated", false);
    registerLiveServerRoutes(app, manager, {
      networkGuard: async () => undefined,
      capabilities: new LiveCapabilityStore({ isTargetLive: () => true }),
      previewOrigins: () => resolvePreviewOrigins(parsePreviewOrigins({ enabled: true }).value, { port: 8000, piPort: 9999, allowedHosts: [], publicBaseUrls: [], corsOrigins: [] }),
      previewPaths: new PreviewPathStore(),
      log: (l) => lines.push(l),
    });
    await app.ready();
    const mint = (accept: unknown) =>
      app.inject({ method: "POST", url: "/api/live-server/vite-5173/capability", remoteAddress: "127.0.0.1", headers: { host: "localhost:8000", origin: "http://localhost:8000" }, payload: { accept } });
    return { lines, mint };
  }
  it("mint lines carry tier, target, hash8, via, peerLocal, reason — and no raw label, pid or token", async () => {
    const { lines, mint } = await mk();
    const t1 = (await mint(["origin"])).json();
    const t5 = (await mint(["preview"])).json();
    const legacy = (await mint(undefined)).json();
    const label = new URL(t1.origin).hostname.split(".")[0];
    const pid = t5.path.split("/")[2];
    const token = legacy.path.split("/")[4];
    expect(lines).toEqual([
      `[live-preview] mint tier=1 target=vite-5173 h=${previewLogHash(label)} via=localhost:8000 peerLocal=true reason=first-match principal=local`,
      `[live-preview] mint tier=5 target=vite-5173 h=${previewLogHash(pid)} via=localhost:8000 peerLocal=true reason=first-match principal=local`,
      `[live-preview] mint tier=legacy target=vite-5173 via=localhost:8000 peerLocal=true reason=no-accept principal=local`,
    ]);
    const all = lines.join("\n");
    for (const secret of [label, pid, token, t1.origin]) expect(all).not.toContain(secret);
    for (const l of lines) expect(l).toMatch(new RegExp(`h=${H.source.slice(1, -1)}|tier=legacy`));
  });
  it("reserve and `pid dropped` lines (reasons: expired / target-removed / holder-revoked / adoption-refused)", () => {
    const lines: string[] = [];
    let now = 1_000_000;
    let allowed = true;
    const alive = new Set(["t"]);
    const live = new Set<string>(["a"]);
    const drops: string[] = [];
    const store = new PreviewPathStore({
      now: () => now,
      targetIdForPort: (p) => (p === 5299 ? "t" : undefined),
      isTargetLive: (id) => alive.has(id),
      isPortAllowed: () => allowed,
      isPrincipalLive: (p) => live.has(String(p.deviceId)),
      onDrop: (reason, pid) => drops.push(`${reason} h=${previewLogHash(pid)}`),
    });
    const dev = (id: string): CapabilityPrincipal => ({ kind: "device", tier: "control", deviceId: id });
    const deps = { store, hasTier5Viewer: () => true, portRefusal: () => null, log: (l: string) => lines.push(l) };
    const out = reservePreviewPath(deps, 5299, { key: "k1", principal: dev("a") }, "r1", "sess-1");
    expect(out.kind).toBe("ok");
    const pid = out.kind === "ok" ? out.path.split("/")[2] : "";
    expect(lines).toEqual([`[live-preview] reserve port=5299 session=sess-1 h=${previewLogHash(pid)}`]);
    expect(lines.join()).not.toContain(pid);
    // adoption refused
    allowed = false;
    store.mint("t", dev("a"), { ...POLICY, port: 5299 });
    expect(drops).toEqual([`adoption-refused h=${previewLogHash(pid)}`]);
    allowed = true;
    // minted pid: holder revoked, then target removed, then expiry
    const m1 = store.mint("t", dev("a"), POLICY);
    live.delete("a");
    store.sweep();
    expect(drops[1]).toMatch(/^holder-revoked h=/);
    live.add("a");
    const m2 = store.mint("t", dev("a"), POLICY);
    alive.delete("t");
    store.sweep();
    expect(drops[2]).toMatch(/^target-removed h=/);
    alive.add("t");
    store.mint("t", dev("a"), POLICY);
    now += 13 * 3_600_000;
    store.sweep();
    expect(drops[3]).toMatch(/^expired h=/);
    expect(m1.ok && m2.ok).toBe(true);
    // unbound reservation expiry
    store.reserve(6000, { key: "k2", principal: dev("a") });
    now += 11 * 60_000;
    store.sweep();
    expect(drops.at(-1)).toMatch(/^expired h=/);
  });
});
});

describe("preview-origins-warning-churn", () => {
/**
 * Tier-2 cookie-tossing warning under config churn.
 *
 *  T.P20  200 config writes in 10 s alternating an invalid / valid shared-parent wildcard suffix: no more than one
 *         warning per effective change (dedupe on identical state); evaluation time per write ≤ 1.2× the same
 *         churn with no warning to emit, measured in the same run (Q48).
 *
 * The warning lives in `config-snapshot.ts` (`warnParentDomainShare`, called from the change-only logging block of
 * `getResolvedPreviewOrigins`), so this sits in the server package beside `config-snapshot-preview-origins.test.ts`.
 *
 * See change: serve-live-previews-on-capability-origin (D10; task 4.3; test-plan #P20, Q21, Q48); the 10 s window and the 1.2× evaluation-time bound are in `preview-origins-warning-churn.budget.test.ts`.
 */

let tmp: string;
let origHome: string | undefined;
const writer = makeConfigWriter(() => tmp);
const write = writer.write;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "po-churn-"));
  origHome = process.env.HOME;
  process.env.HOME = tmp;
  writer.reset();
  resetConfigSnapshot();
  setPreviewOriginsRuntime({});
});
afterEach(() => {
  process.env.HOME = origHome;
  vi.restoreAllMocks();
  setPreviewOriginsRuntime({});
  resetConfigSnapshot();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("T.P20 — warning storm on config churn", () => {
  it("sanity: the three fixtures resolve as intended (shared ⇒ tier 2 + warning, separate ⇒ tier 2 only, invalid ⇒ no tier 2)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    write(SHARED);
    expect(getResolvedPreviewOrigins().tiers).toContain(2);
    expect(sharedWarnings(warn)).toHaveLength(1);
    write(SEPARATE);
    expect(getResolvedPreviewOrigins().tiers).toContain(2);
    expect(sharedWarnings(warn)).toHaveLength(1); // no new one
    write(INVALID);
    expect(getResolvedPreviewOrigins().tiers).not.toContain(2);
    expect(sharedWarnings(warn)).toHaveLength(1);
  });

  it("200 alternating invalid/valid shared-parent writes: exactly one warning per effective change into the shared state, none otherwise", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    let effectiveChanges = 0; // writes that moved the resolved state INTO "tier 2 + shared parent"
    for (let i = 0; i < 200; i++) {
      const shared = i % 2 === 1; // 0: invalid, 1: shared, 2: invalid, …
      write(shared ? SHARED : INVALID);
      const before = sharedWarnings(warn).length;
      getResolvedPreviewOrigins();
      const emitted = sharedWarnings(warn).length - before;
      if (shared) {
        effectiveChanges++;
        expect(emitted, `write ${i}`).toBe(1);
      } else expect(emitted, `write ${i}`).toBe(0);
    }
    expect(effectiveChanges).toBe(100);
    expect(sharedWarnings(warn)).toHaveLength(100); // ≤ 1 per effective change, never a storm
    // every line names the dashboard host once (one forHosts entry ⇒ one line per change)
    expect(sharedWarnings(warn).every((c) => String(c[0]).includes(HOST))).toBe(true);
  });

  it("dedupe on identical state: 200 rewrites of the same effective config (the stamp moves every time) add no warning after the first", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    for (let i = 0; i < 200; i++) {
      // an unrelated key changes, so the file really is rewritten and re-parsed; the resolved preview state is identical
      write({ ...SHARED, ui: { churn: i } });
      getResolvedPreviewOrigins();
    }
    expect(sharedWarnings(warn)).toHaveLength(1);
    // repeated reads of an unchanged file never warn either
    for (let i = 0; i < 1000; i++) getResolvedPreviewOrigins();
    expect(sharedWarnings(warn)).toHaveLength(1);
  });

  it("a read burst between two writes is one evaluation: still one warning per change", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    for (let round = 0; round < 20; round++) {
      write(round % 2 === 0 ? SHARED : INVALID);
      for (let k = 0; k < 50; k++) getResolvedPreviewOrigins();
    }
    expect(sharedWarnings(warn)).toHaveLength(10);
  });

});
});

describe("preview-redirect-containment", () => {
/**
 * D3(c) header containment on tiers 1-4: an upstream `Refresh` / `Location` aimed at a dashboard origin is dropped / rewritten onto
 * the preview origin; everything else (own origin, relative, third party, malformed) is left alone. The browser-level proof is
 * `tests/e2e/live-preview/nav-guard.spec.ts` (test-plan #F40).
 * See change: serve-live-previews-on-capability-origin (D3(c)).
 */

const PREVIEW = "http://abcdefghijklmnopqrstuvwxyz.localhost:8000";
const isDash = (u: URL) => u.origin === "http://localhost:8000" || u.origin === "http://127.0.0.1:8000";
const run = (headers: Record<string, unknown>) => {
  containDashboardRedirects(headers, PREVIEW, isDash);
  return headers;
};

describe("containDashboardRedirects (D3(c))", () => {
  it.each([
    ["0; url=http://localhost:8000/x"],
    ["5;URL='http://127.0.0.1:8000/'"],
    ['0 ; url = "http://localhost:8000/a?b=1"'],
  ])("drops a Refresh aimed at the dashboard: %s", (refresh) => {
    expect(run({ refresh }).refresh).toBeUndefined();
  });

  it.each([["0; url=/relative"], ["0; url=http://example.org/x"], ["3"], ["0; url=http://abcdefghijklmnopqrstuvwxyz.localhost:8000/self"], ["0; url=http://[bad"]])("keeps a harmless Refresh: %s", (refresh) => {
    expect(run({ refresh }).refresh).toBe(refresh);
  });

  it("rewrites a Location aimed at the dashboard onto the preview origin (path, query, hash kept)", () => {
    expect(run({ location: "http://localhost:8000/x?a=1#h" }).location).toBe(`${PREVIEW}/x?a=1#h`);
    expect(run({ location: "http://127.0.0.1:8000/" }).location).toBe(`${PREVIEW}/`);
  });

  it.each([["/login"], ["./x"], ["https://example.org/x"], ["http://localhost:9999/x"], [`${PREVIEW}/y`], ["javascript:alert(1)"]])("leaves Location %s alone", (location) => {
    expect(run({ location }).location).toBe(location);
  });

  it("ignores headers that are not strings", () => {
    expect(run({ refresh: ["0; url=http://localhost:8000/"], location: 7 })).toEqual({ refresh: ["0; url=http://localhost:8000/"], location: 7 });
  });
});
});

describe("preview-reserve-authz", () => {
/**
 * Reserve-path REST route authz + body classes (D9): `POST /api/live-server/preview-path` under the production hook order
 * (capability hook → fixture principal → tier gate → universal network guard) with a REAL manager (`ownPorts` = dashboard,
 * pi gateway and the tier-3 pool ports) and a REAL `PreviewPathStore`.
 * See change: serve-live-previews-on-capability-origin (D9; test-plan #E91).
 */

const REMOTE = "203.0.113.5";
const DASH_PORT = 8000;
const PI_PORT = 9999;
const POOL = { from: 8100, to: 8199 };

function fakePrefs() {
  let store: unknown[] = [];
  return { getLiveServers: () => store, setLiveServers: (t: unknown[]) => void (store = t) } as never;
}

interface Ctx {
  app: FastifyInstance;
  paths: PreviewPathStore;
  manager: LiveServerManager;
  staticId: string;
  denials: GuardDenialLogEntry[];
}

async function build(): Promise<Ctx> {
  let pool: ReturnType<typeof createPreviewPool> | undefined;
  const manager = createLiveServerManager(fakePrefs(), { ownPorts: () => [DASH_PORT, PI_PORT, ...(pool?.poolPorts() ?? [])] });
  pool = createPreviewPool({ range: () => POOL, bindHost: () => "127.0.0.1", findByPoolPort: () => null, revokeByPoolPort: () => {}, manager });
  const reg = manager.startStatic({ cwd: "/p", root: "/p/site" });
  if (!reg.ok) throw new Error("static target");
  const devices = new Set(["dev-A", "dev-B"]);
  const caps = new LiveCapabilityStore({ isTargetLive: () => true, isPrincipalLive: (p) => (p.kind === "device" ? devices.has(p.deviceId ?? "") : true) });
  const paths = new PreviewPathStore({
    targetIdForPort: (p) => manager.getByPort(p)?.id,
    isPortAllowed: (p) => manager.portRefusal(p) === null,
    isPrincipalLive: (p) => (p.kind === "device" ? devices.has(p.deviceId ?? "") : true),
  });
  const denials: GuardDenialLogEntry[] = [];
  const app = Fastify({ logger: false });
  app.decorateRequest("isAuthenticated", false);
  app.addHook("onRequest", createLiveCapabilityHook(caps, paths));
  app.addHook("onRequest", async (req) => {
    const tier = req.headers["x-test-principal"];
    if (typeof tier === "string") {
      const r = req as unknown as Record<string, unknown>;
      r.isAuthenticated = true;
      r.authVia = "device";
      r.principalTier = tier;
      r.principalDeviceId = (req.headers["x-test-device"] as string) ?? "dev-A";
    }
  });
  app.addHook("onRequest", createRouteTierGate({ getTrustedNetworks: () => [], logRefusal: () => {} }));
  app.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: () => [], logDenial: (e) => denials.push(e) }));
  registerLiveServerRoutes(app, manager, {
    // The route-level `networkGuard` preHandler: refuses any peer that sends `x-fail-guard` (a peer the guard rejects).
    networkGuard: async (req, reply) => {
      if (req.headers["x-fail-guard"]) return reply.code(403).send({ success: false, error: "forbidden" });
    },
    capabilities: caps,
    previewPaths: paths,
    hasTier5Viewer: () => true,
    previewOrigins: () => resolvePreviewOrigins(parsePreviewOrigins({ enabled: true, portPool: `${POOL.from}-${POOL.to}` }).value, { port: DASH_PORT, piPort: PI_PORT, allowedHosts: [], publicBaseUrls: [], corsOrigins: [] }),
    log: () => {},
  });
  await app.ready();
  return { app, paths, manager, staticId: reg.target.id, denials };
}

describe("T.E91 — reserve-path REST: authz and body classes", () => {
  let c: Ctx;
  beforeEach(async () => {
    c = await build();
  });
  afterEach(async () => {
    await c.app.close();
  });

  const post = (headers: Record<string, string>, payload: unknown) =>
    c.app.inject({ method: "POST", url: "/api/live-server/preview-path", remoteAddress: REMOTE, headers, payload: payload as object });
  const as = (tier: "observe" | "control") => ({ "x-test-principal": tier });
  const start = (port: number) => c.app.inject({ method: "POST", url: "/api/live-server/start", remoteAddress: REMOTE, headers: { "x-test-principal": "operate" }, payload: { host: "127.0.0.1", port } });

  const bodies = (): { label: string; body: unknown }[] => [
    { label: "{}", body: {} },
    { label: '{port:"5299"}', body: { port: "5299" } },
    { label: "{port:0}", body: { port: 0 } },
    { label: "{port:65536}", body: { port: 65536 } },
    { label: "{port:22}", body: { port: 22 } },
    { label: "{port:<dashboard>}", body: { port: DASH_PORT } },
    { label: "{port:<pi gateway>}", body: { port: PI_PORT } },
    { label: "{port:<pool>}", body: { port: 8150 } },
    { label: "{port:5299,targetId:x}", body: { port: 5299, targetId: "x" } },
    { label: "{targetId:missing}", body: { targetId: "missing" } },
    { label: "{targetId:<static id>}", body: { targetId: c.staticId } },
  ];

  it("an observe-tier device is refused 403 insufficient_scope for every body; nothing is reserved", async () => {
    for (const { label, body } of bodies()) {
      const r = await post(as("observe"), body);
      expect(r.statusCode, label).toBe(403);
      expect(r.json(), label).toMatchObject({ error: "insufficient_scope" });
    }
    expect(c.paths.reservationCount()).toBe(0);
  });

  it("a peer the network guard rejects, and an unauthenticated remote caller, are refused for every body; nothing is reserved", async () => {
    for (const { label, body } of bodies()) {
      const guarded = await post({ ...as("control"), "x-fail-guard": "1" }, body);
      expect(guarded.statusCode, `guard: ${label}`).toBe(403);
      const anon = await post({}, body);
      expect(anon.statusCode, `anonymous: ${label}`).toBe(403);
    }
    expect(c.denials.length).toBeGreaterThan(0); // the universal guard really ran for the credential-less peer
    expect(c.paths.reservationCount()).toBe(0);
  });

  it("a control-tier device: malformed → 400; own / pool ports → the SAME refusal as target registration; unknown / static targetId → 400; nothing reserved in any refused row", async () => {
    const refusedStatuses = new Map<string, number>();
    for (const { label, body } of bodies()) {
      const r = await post(as("control"), body);
      refusedStatuses.set(label, r.statusCode);
      if (r.statusCode !== 200) expect(r.json(), label).toMatchObject({ success: false });
    }
    // malformed
    for (const l of ["{}", '{port:"5299"}', "{port:0}", "{port:65536}"]) expect(refusedStatuses.get(l), l).toBe(400);
    // the dashboard's own ports and every pool port: exactly what `POST /api/live-server/start` answers for them
    for (const [label, port] of [["{port:<dashboard>}", DASH_PORT], ["{port:<pi gateway>}", PI_PORT], ["{port:<pool>}", 8150]] as const) {
      const reg = await start(port);
      expect(reg.statusCode, `registration of ${port}`).toBe(400);
      expect(refusedStatuses.get(label), label).toBe(reg.statusCode);
    }
    // port 22 passes the loopback SSRF gate for registration, so reserve follows it (no divergent rule)
    expect(refusedStatuses.get("{port:22}")).toBe((await start(22)).statusCode);
    // unknown and static target ids are refused
    expect(refusedStatuses.get("{targetId:missing}")).toBe(400);
    expect(refusedStatuses.get("{targetId:<static id>}")).toBe(400);
    // `port` wins over a conflicting `targetId`: the reservation is for the port, the stray id is ignored
    expect(refusedStatuses.get("{port:5299,targetId:x}")).toBe(200);
    // only the accepted rows reserved: 5299 and 22 (allowed by the SSRF gate)
    expect(c.paths.reservationCount()).toBe(1 + (refusedStatuses.get("{port:22}") === 200 ? 1 : 0));
  });

  it("a refused row reserves nothing even when it is the only call", async () => {
    for (const body of [{}, { port: DASH_PORT }, { port: 8150 }, { targetId: "missing" }, { targetId: c.staticId }]) {
      const r = await post(as("control"), body);
      expect(r.statusCode, JSON.stringify(body)).toBe(400);
      expect(c.paths.reservationCount(), JSON.stringify(body)).toBe(0);
    }
  });

  it("a control device reserves a valid port, and an observe device cannot release it", async () => {
    const ok = await post(as("control"), { port: 5299 });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ success: true, tier5Viewers: true });
    const pid = String(ok.json().path).split("/")[2];
    const del = await c.app.inject({ method: "DELETE", url: `/api/live-server/preview-path/${pid}`, remoteAddress: REMOTE, headers: as("observe") });
    expect(del.statusCode).toBe(403);
    expect(c.paths.reservationCount()).toBe(1);
  });
});
});
