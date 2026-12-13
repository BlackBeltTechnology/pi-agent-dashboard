/**
 * Consolidated local tiny satellite tests (merged from 6 files).
 */
import { authorizeWsUpgrade, registerAuthPlugin, validateWsUpgrade } from "../auth/auth-plugin.js";
import { signToken } from "../auth/auth.js";
import { createLocalCredentialVerifier, hasLocalCredential } from "../auth/local-credential.js";
import { createLocalProofRefusalLogger, sanitizeForLog } from "../auth/local-proof-refusal-log.js";
import { createLocalTrustContext, hasLocalProof, LOCAL_PROOF_COOKIE, LOCAL_PROOF_MAX_AGE_S, LocalProofCodeStore, signLocalProof } from "../auth/local-proof.js";
import { readLocalTokenIfPresent } from "../auth/local-token.js";
import { createNetworkGuardHook } from "../auth/localhost-guard.js";
import { resetConfigSnapshot } from "../config-snapshot.js";
import { registerLocalProofRoutes } from "../routes/local-proof-routes.js";
import { proofFetch } from "../test-support/local-credential-stamp.js";
import { createTestServer, type TestServerHandle } from "../test-support/test-server.js";
import { type AuthConfig } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { canonicalBinding, httpPurpose, mintProof } from "@blackbelt-technology/pi-dashboard-shared/local-credential-proof.js";
import fastifyCookie from "@fastify/cookie";
import Fastify from "fastify";
import { type FastifyInstance } from "fastify";
import jwt from "jsonwebtoken";
import fs from "node:fs";
import { type AddressInfo } from "node:net";
import nodeOs from "node:os";
import path from "node:path";
import nodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("local-credential-fastify", () => {
/**
 * The edge stamp through a REAL Fastify instance on a real loopback socket:
 * method + request-target binding (E12) and stamp propagation / non-leak (E13).
 *
 * See change: loopback-credential-proof (tasks 2.12, 3.1).
 */

const TOKEN = "fastify-token-0123456789abcdefghijklmnopqrstuvwxyz";
let app: FastifyInstance | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(configure?: (f: FastifyInstance) => void): Promise<{ port: number; seen: Record<string, unknown> }> {
  const f = Fastify();
  app = f;
  const seen: Record<string, unknown> = {};
  const v = createLocalCredentialVerifier({ token: TOKEN, acceptLegacyToken: true, log: () => {} });
  const boundAt = Date.now() - 1000;
  f.addHook("onRequest", async (request) => {
    v.stamp(request.raw, { kind: "http", boundAt });
  });
  configure?.(f);
  f.all("/api/x", async (request, reply) => {
    if (!hasLocalCredential(request.headers)) {
      reply.code(401);
      return { success: false, error: "local credential required" };
    }
    return { success: true };
  });
  f.get("/probe", async (request) => {
    // Force Fastify's `Object.assign` copy of the headers.
    (request as unknown as { headers: Record<string, string> }).headers = { "x-extra": "1" };
    const copy = request.headers as Record<string, unknown>;
    seen.inCopy = hasLocalCredential(copy);
    seen.inRaw = hasLocalCredential(request.raw.headers);
    seen.json = JSON.stringify(request.raw.headers);
    seen.entries = Object.entries(copy).map(([k]) => k);
    return { ok: true };
  });
  await f.listen({ port: 0, host: "127.0.0.1" });
  return { port: (f.server.address() as AddressInfo).port, seen };
}

const proof = (port: number, method: string, target: string) =>
  mintProof({
    token: TOKEN,
    binding: canonicalBinding("127.0.0.1", port),
    purpose: httpPurpose(method, target),
  }).header;

describe("E12 HTTP purpose binds method + request target", () => {
  it("admits the exact request, refuses another method or target with an identical body", async () => {
    const { port } = await start();
    const target = new URL("http://127.0.0.1/api/x?a=1&b=%20c");
    const path = target.pathname + target.search;
    const url = `http://127.0.0.1:${port}${path}`;

    const ok = await fetch(url, { headers: { "X-Pi-Local-Proof": proof(port, "GET", path) } });
    expect(ok.status).toBe(200);

    const none = await fetch(`http://127.0.0.1:${port}/api/x`);
    const noneBody = await none.text();
    expect(none.status).toBe(401);

    const post = await fetch(url, { method: "POST", headers: { "X-Pi-Local-Proof": proof(port, "GET", path) } });
    expect(post.status).toBe(401);
    expect(await post.text()).toBe(noneBody);

    const other = await fetch(`http://127.0.0.1:${port}/api/x?a=1`, {
      headers: { "X-Pi-Local-Proof": proof(port, "GET", path) },
    });
    expect(other.status).toBe(401);
    expect(await other.text()).toBe(noneBody);
  });
});

describe("E13 stamp propagation and non-leak", () => {
  it("is visible in hooks, routes and Fastify's header copy; never serialized; unforgeable", async () => {
    let hookSaw: boolean | undefined;
    const { port, seen } = await start((f) => {
      f.addHook("onRequest", async (request) => {
        hookSaw = hasLocalCredential(request.headers);
      });
    });
    const res = await fetch(`http://127.0.0.1:${port}/probe`, {
      headers: { "X-Pi-Local-Proof": proof(port, "GET", "/probe") },
    });
    expect(res.status).toBe(200);
    expect(hookSaw).toBe(true);
    expect(seen.inRaw).toBe(true);
    expect(seen.inCopy).toBe(true);
    expect(String(seen.json)).not.toContain("local-credential");
    expect((seen.entries as string[]).some((k) => k.includes("local-credential"))).toBe(false);
  });

  it("a client header NAMED like the stamp grants nothing (a Symbol key cannot arrive over HTTP)", async () => {
    const { port } = await start();
    // `Symbol(local-credential)` is not even a legal header name, so the client
    // library refuses to send it; the closest spellings must grant nothing.
    const res = await fetch(`http://127.0.0.1:${port}/api/x`, {
      headers: { "local-credential": "proof", "x-local-credential": "proof" },
    });
    expect(res.status).toBe(401);
    await expect(
      fetch(`http://127.0.0.1:${port}/api/x`, { headers: { "Symbol(local-credential)": "proof" } }),
    ).rejects.toThrow();
  });
});
});

describe("local-credential-sites", () => {
/**
 * Every exemption site honours the stamped verdict (test-plan E14): for each
 * site × verdict {proof, legacy, absent, invalid}, proof and legacy admit,
 * absent and invalid do not, and the refusal bodies are byte-identical.
 *
 * Sites covered here: strict local proof (`hasLocalProof`), `validateWsUpgrade`,
 * `authorizeWsUpgrade`, the universal network guard, `POST /api/local-proof`,
 * and the pairing operator guard. The identity local-code / break-glass sites
 * ride the real server in `identity/__tests__/identity-break-glass.test.ts`.
 *
 * See change: loopback-credential-proof (task 3.2).
 */

const TOKEN = "sites-token-0123456789abcdefghijklmnopqrstuvwxyz";
const SECRET = "jwt-secret";
const VERDICTS = ["proof", "legacy", "absent", "invalid"] as const;
type V = (typeof VERDICTS)[number];
const admits = (v: V) => v === "proof" || v === "legacy";

let app: FastifyInstance | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** Real HTTP: the request header set carrying each kind of credential. */
function headersFor(v: V, port: number, method: string, target: string): Record<string, string> {
  switch (v) {
    case "proof":
      return {
        "X-Pi-Local-Proof": mintProof({
          token: TOKEN,
          binding: canonicalBinding("127.0.0.1", port),
          purpose: httpPurpose(method, target),
        }).header,
      };
    case "legacy":
      return { "X-Pi-Local-Token": TOKEN };
    case "invalid":
      return { "X-Pi-Local-Proof": "v1.0000000000000.AAAAAAAAAAAAAAAAAAAAAA." + "B".repeat(43) };
    default:
      return {};
  }
}

/** Non-HTTP sites: a headers object stamped by a verifier on a fake socket. */
function stampedFor(v: V): Record<string, unknown> {
  const port = 41999;
  const headers: Record<string, unknown> = { host: `127.0.0.1:${port}` };
  Object.assign(headers, Object.fromEntries(Object.entries(headersFor(v, port, "GET", "/ws")).map(([k, x]) => [k.toLowerCase(), x])));
  createLocalCredentialVerifier({ token: TOKEN, acceptLegacyToken: true, log: () => {} }).stamp(
    { headers, method: "GET", url: "/ws", socket: { localAddress: "127.0.0.1", localPort: port } },
    { kind: "http", boundAt: Date.now() - 60_000 },
  );
  return headers;
}

async function serve(configure: (f: FastifyInstance) => void | Promise<void>): Promise<number> {
  const f = Fastify();
  app = f;
  const verifier = createLocalCredentialVerifier({ token: TOKEN, acceptLegacyToken: true, log: () => {} });
  const boundAt = Date.now() - 60_000;
  f.addHook("onRequest", async (request) => {
    verifier.stamp(request.raw, { kind: "http", boundAt });
  });
  await configure(f);
  await f.listen({ port: 0, host: "127.0.0.1" });
  return (f.server.address() as AddressInfo).port;
}

describe("E14 non-HTTP sites", () => {
  it.each(VERDICTS)("hasLocalProof / validateWsUpgrade / authorizeWsUpgrade: %s", (v) => {
    const ctx = createLocalTrustContext(TOKEN, () => true);
    expect(hasLocalProof(stampedFor(v), ctx)).toBe(admits(v));
    // A tunnel-presenting peer (non-loopback address): only the credential can admit it.
    expect(
      validateWsUpgrade(undefined, "10.9.9.9", SECRET, [], { headers: stampedFor(v), localToken: TOKEN }),
    ).toBe(admits(v));
    expect(
      authorizeWsUpgrade({
        cookieHeader: undefined,
        remoteAddress: "10.9.9.9",
        secret: SECRET,
        headers: stampedFor(v),
        localToken: TOKEN,
      }).ok,
    ).toBe(admits(v));
  });
});

describe("E14 HTTP sites", () => {
  it("the universal network guard admits proof/legacy, refuses absent/invalid with one body", async () => {
    const ctx = createLocalTrustContext(TOKEN, () => false);
    const port = await serve((f) => {
      f.decorateRequest("isAuthenticated", false);
      f.addHook("onRequest", createNetworkGuardHook({ trustedNetworks: [], localToken: TOKEN, localTrust: ctx }));
      f.get("/api/sessions", async () => ({ ok: true }));
    });
    const bodies: string[] = [];
    for (const v of VERDICTS) {
      // x-forwarded-for => NOT genuinely local, so only the credential can admit.
      const res = await fetch(`http://127.0.0.1:${port}/api/sessions`, {
        headers: { ...headersFor(v, port, "GET", "/api/sessions"), "x-forwarded-for": "203.0.113.9" },
      });
      expect(res.status === 200, v).toBe(admits(v));
      if (!admits(v)) bodies.push(await res.text());
    }
    expect(new Set(bodies).size).toBe(1);
  });

  it("POST /api/local-proof admits proof/legacy, refuses absent/invalid with one body", async () => {
    const ctx = createLocalTrustContext(TOKEN, () => false);
    const port = await serve(async (f) => {
      await f.register(fastifyCookie);
      registerLocalProofRoutes(f, { codes: new LocalProofCodeStore(), ctx });
    });
    const bodies: string[] = [];
    for (const v of VERDICTS) {
      const res = await fetch(`http://127.0.0.1:${port}/api/local-proof`, {
        method: "POST",
        headers: headersFor(v, port, "POST", "/api/local-proof"),
      });
      expect(res.status === 200, v).toBe(admits(v));
      if (!admits(v)) bodies.push(await res.text());
    }
    expect(new Set(bodies).size).toBe(1);
  });
});
});

describe("local-proof-expired", () => {
/**
 * `/api/health` tells a refused local browser whether its proof EXPIRED (vs never existed), and the
 * field admits nothing; waiting never turns bare loopback into trust.
 *
 * Real listener (peer address + headers are the thing under test).
 * See change: redesign-settings-ux-and-onboarding
 * (test-plan #AE82, #AE83, #AX15, #AX16).
 */

let handle: TestServerHandle | undefined;
let dash: string;
const base = () => `http://127.0.0.1:${handle!.httpPort}`;
const HOUR = 3_600_000;

beforeEach(() => {
  dash = path.join(process.env.HOME!, ".pi", "dashboard");
  fs.mkdirSync(dash, { recursive: true });
  fs.writeFileSync(path.join(dash, "config.json"), JSON.stringify({}), { mode: 0o600 });
  resetConfigSnapshot();
});
afterEach(async () => {
  if (handle) await handle.stop();
  handle = undefined;
  fs.rmSync(path.join(dash, "config.json"), { force: true });
  resetConfigSnapshot();
});

/** A cookie correctly signed for the running server whose last use was `idleMs` ago (issued then too). */
function cookieIdle(idleMs: number): string {
  const ctx = createLocalTrustContext(readLocalTokenIfPresent()!, () => true, () => handle!.httpPort);
  return `${LOCAL_PROOF_COOKIE}=${signLocalProof(ctx, Date.now() - idleMs)}`;
}
const health = async (init: RequestInit = {}) => {
  const res = await fetch(`${base()}/api/health`, init);
  expect(res.status).toBe(200);
  return ((await res.json()) as { localProof?: string }).localProof;
};
const refusedBody = async (res: Response) => {
  expect(res.status).toBe(403);
  const body = (await res.json()) as { reason?: string };
  expect(body.reason).toBe("local_proof_required");
  return body;
};

describe("AE82 / AE83 — health reports an idle-expired proof cookie as expired", () => {
  it("AE82: required / expired / absent for every caller kind", async () => {
    handle = await createTestServer();
    expect(await health()).toBe("required");
    expect(await health({ headers: { cookie: cookieIdle(12 * HOUR + 1000) } })).toBe("expired");
    expect(await health({ headers: { cookie: cookieIdle(0) } })).toBeUndefined();
    expect(await health({ headers: { "x-forwarded-for": "203.0.113.9", cookie: cookieIdle(13 * HOUR) } })).toBeUndefined();
    // a forged / foreign-key cookie is not "expired": it is just no proof
    const foreign = createLocalTrustContext("some-other-token", () => true, () => handle!.httpPort);
    const forged = `${LOCAL_PROOF_COOKIE}=${signLocalProof(foreign, Date.now() - 13 * HOUR)}`;
    expect(await health({ headers: { cookie: forged } })).toBe("required");
    // opt-out: field absent
    fs.writeFileSync(path.join(dash, "config.json"), JSON.stringify({ requireLocalProof: false }), { mode: 0o600 });
    resetConfigSnapshot();
    expect(await health({ headers: { cookie: cookieIdle(13 * HOUR) } })).toBeUndefined();
  }, 40000);

  it("AE83: 11h59m59s idle is valid and admitted; 12h00m01s is expired and refused; past the absolute cap is required", async () => {
    handle = await createTestServer();
    const valid = cookieIdle(12 * HOUR - 1000);
    expect(await health({ headers: { cookie: valid } })).toBeUndefined();
    expect((await fetch(`${base()}/api/config`, { headers: { cookie: valid } })).status).toBe(200);

    const expired = cookieIdle(12 * HOUR + 1000);
    expect(await health({ headers: { cookie: expired } })).toBe("expired");
    await refusedBody(await fetch(`${base()}/api/config`, { headers: { cookie: expired } }));

    // browser drops the cookie at the absolute cap; a straggler presented past it reads as `required`
    const pastCap = cookieIdle(LOCAL_PROOF_MAX_AGE_S * 1000 + HOUR);
    expect(await health({ headers: { cookie: pastCap } })).toBe("required");
  }, 40000);
});

describe("AX15 / AX16 — expired admits nothing; waiting never trusts loopback", () => {
  it("AX15: expired cookie is refused on control and operate routes with the same body as no cookie", async () => {
    handle = await createTestServer();
    const expired = { cookie: cookieIdle(13 * HOUR) };
    const control = await refusedBody(await fetch(`${base()}/api/config`, { headers: expired }));
    const controlBare = await refusedBody(await fetch(`${base()}/api/config`));
    expect(control).toEqual(controlBare);
    const post = (headers: Record<string, string>) => fetch(`${base()}/api/restart`, { method: "POST", headers });
    const operate = await refusedBody(await post(expired));
    expect(operate).toEqual(await refusedBody(await post({})));
    // sanity: proof still works, so the refusals above are about the cookie
    expect((await proofFetch(`${base()}/api/config`)).status).toBe(200);
  }, 40000);

  it("AX16: 600 bare-loopback health polls all say required, then a control route is still refused", async () => {
    handle = await createTestServer();
    for (let i = 0; i < 600; i++) expect(await health()).toBe("required");
    await refusedBody(await fetch(`${base()}/api/config`));
  }, 60000);
});
});

describe("local-proof-refusal-log", () => {
/**
 * The bounded REST refusal log for `local_proof_required`.
 * See change: close-container-loopback-impersonation (D6; test-plan #P1).
 */

function harness(maxKeys?: number) {
  let t = 1_000_000;
  const lines: string[] = [];
  const logger = createLocalProofRefusalLogger({ now: () => t, log: (l) => lines.push(l), ...(maxKeys ? { maxKeys } : {}) });
  return { logger, lines, advance: (ms: number) => void (t += ms) };
}

describe("P1 — a flood of refusals stays bounded and single-line", () => {
  it("10 000 refusals, random Host, 300 route patterns, one 60 s window: keys ≤ 256, lines ≤ distinct keys, no raw newline", () => {
    const { logger, lines, advance } = harness();
    const hosts = ["127.0.0.1:8000", "evil\r\nInjected: header", "a".repeat(5000), "\u0000\u001b[31mred", "host with spaces", "ünïcode"];
    let seed = 7;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const routes = new Set<string>();
    for (let i = 0; i < 10_000; i++) {
      const route = `/api/route-${Math.floor(rnd() * 300)}/:id`;
      routes.add(route);
      logger.log({
        peer: "127.0.0.1",
        host: i % 3 === 0 ? `h${Math.floor(rnd() * 1e9)}.example:${i}` : hosts[i % hosts.length],
        method: "POST",
        route,
        reason: "local_proof_required",
      });
      if (i % 50 === 0) advance(100); // 10 000 / 50 × 100 ms = 20 s: inside one 60 s window
    }
    expect(routes.size).toBeGreaterThan(256);
    expect(logger.trackedKeys()).toBeLessThanOrEqual(256 + 1); // 256 route keys + the shared overflow bucket
    expect(lines.length).toBeLessThanOrEqual(routes.size);
    for (const line of lines) {
      expect(line).not.toMatch(/[\r\n]/);
      expect(line.startsWith("[local-proof] refused ")).toBe(true);
      expect(line.length).toBeLessThan(400);
    }
  });

  it("emits one line per key per window; the next window's line carries the suppressed count", () => {
    const { logger, lines, advance } = harness();
    const hit = () => logger.log({ peer: "127.0.0.1", host: "x", method: "POST", route: "/api/restart", reason: "local_proof_required" });
    hit();
    hit();
    hit();
    expect(lines).toHaveLength(1);
    advance(60_001);
    hit();
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("suppressed=2");
  });

  it("an unmatched route is logged as a fixed token, not the raw URL", () => {
    const { logger, lines } = harness();
    logger.log({ peer: "127.0.0.1", host: "x", method: "GET", route: undefined, reason: "local_proof_required" });
    expect(lines[0]).toContain("route=<unmatched>");
  });
});

describe("sanitizeForLog", () => {
  it("replaces control, whitespace and non-ASCII bytes and caps the length", () => {
    expect(sanitizeForLog("a\r\nb c\u0000d")).toBe("a??b?c?d");
    expect(sanitizeForLog("x".repeat(100), 10)).toBe("xxxxxxxxxx...");
    expect(sanitizeForLog(undefined)).toBe("-");
  });
});
});

describe("local-proof-remedy", () => {
/**
 * The remedy for a browser the strict default refuses: `/api/health` says
 * `localProof: "required"` only to a bare-loopback caller, a signed-in loopback
 * tab is recognised on observe routes, and `/auth/login` shows the remedy instead
 * of bouncing that tab to a provider.
 *
 * See change: close-container-loopback-impersonation (D3; test-plan #E7, #E8, #E9).
 */

const SECRET = "test-secret-32-chars-long-abcdef";
const github = { github: { clientId: "cid", clientSecret: "cs" } };
const session = () => `pi_dash_token=${signToken({ sub: "a@x", name: "A", username: "a", provider: "github" }, SECRET)}`;
const expired = () =>
  `pi_dash_token=${jwt.sign({ sub: "a@x", name: "A", username: "a", provider: "github" }, SECRET, { expiresIn: -10 })}`;

describe("E7 — /api/health localProof only for a bare-loopback caller (real server)", () => {
  let handle: TestServerHandle | undefined;
  let dash: string;
  beforeEach(() => {
    dash = path.join(process.env.HOME!, ".pi", "dashboard");
    fs.mkdirSync(dash, { recursive: true });
  });
  afterEach(async () => {
    if (handle) await handle.stop();
    handle = undefined;
    fs.rmSync(path.join(dash, "config.json"), { force: true });
    resetConfigSnapshot();
  });

  const health = async (init: RequestInit = {}, viaProof = false) => {
    const url = `http://127.0.0.1:${handle!.httpPort}/api/health`;
    const res = await (viaProof ? proofFetch(url, init) : fetch(url, init));
    expect(res.status).toBe(200);
    return (await res.json()) as { localProof?: string };
  };

  it("present for bare loopback; absent for proofed, forwarded, signed-in, device-bearer and opted-out callers", async () => {
    fs.writeFileSync(path.join(dash, "config.json"), JSON.stringify({}), { mode: 0o600 });
    resetConfigSnapshot();
    handle = await createTestServer({
      authConfig: { secret: SECRET, providers: github, allowedUsers: ["*@example.com"] } as AuthConfig,
    });

    // 1. bare loopback → told to authorize
    expect((await health()).localProof).toBe("required");
    // 2. loopback + proof → no field
    expect((await health({}, true)).localProof).toBeUndefined();
    // 3. not genuinely local (forwarding header), no session → no field (a different remedy applies)
    expect((await health({ headers: { "x-forwarded-for": "203.0.113.9" } })).localProof).toBeUndefined();
    // 4. loopback + valid session cookie → recognised, no field
    expect((await health({ headers: { cookie: session() } })).localProof).toBeUndefined();
    // 5. loopback + device bearer → authenticated, no field
    const mint = await proofFetch(`http://127.0.0.1:${handle.httpPort}/api/paired-devices`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ label: "e7" }),
    });
    const token = ((await mint.json()) as { data: { token: string } }).data.token;
    expect((await health({ headers: { authorization: `Bearer ${token}` } })).localProof).toBeUndefined();
    // 6. opt-out, bare loopback → no field (the strict default is off)
    fs.writeFileSync(path.join(dash, "config.json"), JSON.stringify({ requireLocalProof: false }), { mode: 0o600 }); // explicit opt-out
    resetConfigSnapshot();
    expect((await health()).localProof).toBeUndefined();
  }, 40000);
});

describe("E8 — a valid session is recognised on observe routes under strict; an expired one is not cleared", () => {
  let app: FastifyInstance | null = null;
  afterEach(async () => {
    await app?.close();
    app = null;
  });

  async function makeApp(): Promise<FastifyInstance> {
    const a = Fastify();
    await a.register(fastifyCookie);
    await registerAuthPlugin(a, {
      authConfig: { secret: SECRET, providers: github, allowedUsers: ["*@example.com"] } as AuthConfig,
      port: 8000,
      localToken: "tok",
      localTrust: createLocalTrustContext("tok", () => true),
    });
    const probe = async (request: { isAuthenticated?: boolean; authVia?: string }) => ({
      authenticated: request.isAuthenticated === true,
      authVia: request.authVia ?? null,
    });
    a.get("/api/sessions", probe as never);
    a.get("/api/health", probe as never);
    await a.ready();
    return a;
  }
  const get = (a: FastifyInstance, url: string, cookie?: string) =>
    a.inject({ method: "GET", url, remoteAddress: "127.0.0.1", headers: cookie ? { cookie } : {} });

  it("valid cookie: authenticated via session on /api/sessions and /api/health", async () => {
    app = await makeApp();
    for (const url of ["/api/sessions", "/api/health"]) {
      const res = await get(app, url, session());
      expect(res.statusCode, url).toBe(200);
      expect(res.json(), url).toEqual({ authenticated: true, authVia: "session" });
    }
  });

  it("expired cookie: unauthenticated, and NO clearing Set-Cookie on these observe routes", async () => {
    app = await makeApp();
    for (const url of ["/api/sessions", "/api/health"]) {
      const res = await get(app, url, expired());
      expect(res.statusCode, url).toBe(200);
      expect(res.json(), url).toEqual({ authenticated: false, authVia: null });
      expect(([] as string[]).concat((res.headers["set-cookie"] as string[] | string | undefined) ?? []).filter((c) => c.startsWith("pi_dash_token=")), url).toEqual([]);
    }
  });
});

describe("E9 — /auth/login: a bare-loopback tab sees the remedy, not a provider redirect", () => {
  let app: FastifyInstance | null = null;
  afterEach(async () => {
    await app?.close();
    app = null;
  });
  const ctx = createLocalTrustContext("tok", () => true);

  async function makeApp(): Promise<FastifyInstance> {
    const a = Fastify();
    await a.register(fastifyCookie);
    await registerAuthPlugin(a, { authConfig: { secret: SECRET, providers: github, allowedUsers: ["*@example.com"] } as AuthConfig, port: 8000, localToken: "tok", localTrust: ctx });
    await a.ready();
    return a;
  }
  const login = (a: FastifyInstance, remoteAddress: string, headers: Record<string, string> = {}) =>
    a.inject({ method: "GET", url: "/auth/login", remoteAddress, headers: { accept: "text/html", ...headers } });

  it("bare loopback → 200 picker with `pi-dashboard open`, no Location", async () => {
    app = await makeApp();
    const res = await login(app, "127.0.0.1");
    expect(res.statusCode).toBe(200);
    expect(res.headers.location).toBeUndefined();
    expect(res.body).toContain("pi-dashboard open");
  });

  it("loopback + proof cookie and a non-loopback caller → 302 to the provider", async () => {
    app = await makeApp();
    const proofed = await login(app, "127.0.0.1", { cookie: `${LOCAL_PROOF_COOKIE}=${signLocalProof(ctx)}` });
    expect(proofed.statusCode).toBe(302);
    expect(String(proofed.headers.location)).toContain("github.com");
    const remote = await login(app, "203.0.113.7");
    expect(remote.statusCode).toBe(302);
    expect(remote.body).not.toContain("pi-dashboard open");
  });
});
});

describe("local-token", () => {
/**
 * The local-IPC token shares ONE HOME root with the rendezvous record and the
 * gateway socket (task 2.0g).
 *
 * See change: add-pi-gateway-transport-identity.
 */

// ──────────────────────────────────────────────────────────────────────────
// (test-plan #E17) One HOME root for every rendezvous artefact — task 2.0g.
//
// `defaultLocalTokenDir` used `os.homedir()` while the rendezvous record and
// the gateway socket resolve through `dashboard-paths.ts`. Two roots means the
// temp-HOME isolated-verification workflow reads its token from a DIFFERENT
// home than its record — and on Windows an injected `env.homedir` and
// `USERPROFILE` disagree outright.
// ──────────────────────────────────────────────────────────────────────────
describe("local token root (task 2.0g)", () => {
  it("shares the dashboard config root with the rendezvous record", async () => {
    const { getDashboardConfigDir } = await import(
      "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js"
    );
    const { defaultLocalTokenDir } = await import("../auth/local-token.js");
    expect(defaultLocalTokenDir()).toBe(nodePath.join(getDashboardConfigDir(), "local"));
  });

  // The teeth: an INJECTED homedir. `os.homedir()` ignores it, so isolated
  // verification would read the token from the real home while writing its
  // record and socket under the temp one. On Windows the two disagree even
  // without injection (`env.homedir` vs `USERPROFILE`).
  it("honours an injected homedir, exactly as the record and socket do", async () => {
    const { getDashboardConfigDir } = await import(
      "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js"
    );
    const { defaultLocalTokenDir } = await import("../auth/local-token.js");
    const homedir = nodePath.join(nodeOs.tmpdir(), `pi-token-root-${Math.random()}`);
    expect(defaultLocalTokenDir({ homedir })).toBe(
      nodePath.join(getDashboardConfigDir({ homedir }), "local"),
    );
    expect(defaultLocalTokenDir({ homedir }).startsWith(homedir)).toBe(true);
  });
});

// ──────────────────────────────────────────────────────────────────────────
// (test-plan #X6) `readLocalTokenIfPresent` is read-only: the CLI approval verbs
// must never leave a token file behind on a host where the server never ran.
// See change: fix-pairing-approval-credential (D9).
// ──────────────────────────────────────────────────────────────────────────
describe("readLocalTokenIfPresent (X6)", () => {
  it("returns null for a missing token path and performs zero mkdir / write calls", async () => {
    const nodeFs = (await import("node:fs")).default;
    const { readLocalTokenIfPresent } = await import("../auth/local-token.js");
    const dir = nodePath.join(nodeOs.tmpdir(), `pi-token-absent-${Math.random()}`);
    const mkdir = vi.spyOn(nodeFs, "mkdirSync");
    const write = vi.spyOn(nodeFs, "writeFileSync");
    const chmod = vi.spyOn(nodeFs, "chmodSync");
    try {
      expect(readLocalTokenIfPresent(dir)).toBeNull();
      expect(mkdir).not.toHaveBeenCalled();
      expect(write).not.toHaveBeenCalled();
      expect(chmod).not.toHaveBeenCalled();
      expect(nodeFs.existsSync(dir)).toBe(false);
    } finally {
      mkdir.mockRestore();
      write.mockRestore();
      chmod.mockRestore();
    }
  });

  it("returns the trimmed token when present; null for an empty file or a directory", async () => {
    const nodeFs = (await import("node:fs")).default;
    const { readLocalTokenIfPresent } = await import("../auth/local-token.js");
    const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), "pi-token-read-"));
    try {
      nodeFs.writeFileSync(nodePath.join(dir, "token"), "  secret-token\n");
      expect(readLocalTokenIfPresent(dir)).toBe("secret-token");
      nodeFs.writeFileSync(nodePath.join(dir, "token"), "");
      expect(readLocalTokenIfPresent(dir)).toBeNull();
      nodeFs.rmSync(nodePath.join(dir, "token"));
      nodeFs.mkdirSync(nodePath.join(dir, "token"));
      expect(readLocalTokenIfPresent(dir)).toBeNull();
    } finally {
      nodeFs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
});
