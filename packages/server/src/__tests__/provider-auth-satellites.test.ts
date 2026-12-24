/**
 * Consolidated provider-auth satellite tests (merged from 7 files).
 */
import { _setRegistryRuntimeForTests, initOAuthRegistry, oauthRegistryReady, setOAuthRegistryRuntimeSource, setPackageProviderIdsSource } from "../auth/provider-auth-registry.js";
import { getAuthStatus, readAuthSnapshotLocked, withLock, writeCredentialIfAbsent } from "../auth/provider-auth-storage.js";
import { InternalRegistry } from "../model-proxy/internal-registry.js";
import type { PackageGroupSnapshot } from "../model-proxy/package-provider-contract.js";
import { createPackageProviderIds } from "../model-proxy/package-provider-ids.js";
import { getServerModelRuntime } from "../model-proxy/server-model-runtime.js";
import { _resetForTests as resetCatalogue, _resetForTests as resetCatalogueCache, invalidateCatalogue, setCatalogueForSession, setModelsForSession } from "../package/provider-catalogue-cache.js";
import { type PackageProvidersRouteLoader, registerPackageProvidersRoutes } from "../routes/package-providers-routes.js";
import { registerProviderAuthRoutes } from "../routes/provider-auth-routes.js";
import { fakeModelRuntime } from "../test-support/fake-model-runtime.js";
import { AUTH_DIR, AUTH_PATH, LOCK_PATH, piHolder, sha, storage } from "./helpers/provider-auth-lock-kit.js";
import { holdLock, makeApp } from "./helpers/provider-auth-routes-lock-kit.js";
import type { PackageProvidersResponse } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import type { ProviderInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import Fastify from "fastify";
import fs from "node:fs";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("provider-auth-first-run", () => {
/**
 * First-run provider catalogue: with no bridge catalogue the api-key rows come
 * from the server's own pi runtime (the fallback), so onboarding can offer
 * providers before any session exists.
 *
 * Test-plan #E1 #E2 #E5 #E6 #E7 #E8 #E10 #E13 #X1 #X3 #X4.
 * See change: fix-provider-catalogue-first-run.
 */

const agentDir = path.join(os.homedir(), ".pi", "agent");
const authPath = path.join(agentDir, "auth.json");
const providersPath = path.join(agentDir, "providers.json");

type Check = { source?: string; type: "api_key" | "oauth" } | undefined;

interface FakeProvider {
  id: string;
  name?: string;
  oauth?: boolean;
}

/** Fake runtime; `checks` maps provider id → checkAuth result. */
function fakeRuntime(providers: FakeProvider[], checks: Record<string, Check> = {}) {
  const checkAuth = vi.fn(async (id: string): Promise<Check> => checks[id]);
  return {
    checkAuth,
    runtime: {
      getProviders: () =>
        providers.map((p) => ({
          id: p.id,
          name: p.name,
          // Like pi's own OAuth providers, all but the sign-in-only ones also take an API key.
          auth: p.oauth ? { oauth: { name: p.id }, apiKey: { name: p.id } } : {},
        })),
      checkAuth,
    },
  };
}

async function loadFake(providers: FakeProvider[], checks: Record<string, Check> = {}) {
  const fake = fakeRuntime(providers, checks);
  setOAuthRegistryRuntimeSource(async () => ({ runtime: fake.runtime }) as never);
  await oauthRegistryReady();
  return fake;
}

const apiKeyRows = <T extends { flowType: string }>(rows: T[]): T[] => rows.filter((r) => r.flowType === "api_key");

beforeEach(() => {
  fs.mkdirSync(agentDir, { recursive: true });
  fs.rmSync(authPath, { force: true });
  fs.rmSync(providersPath, { force: true });
  resetCatalogueCache();
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  fs.rmSync(authPath, { force: true });
  fs.rmSync(providersPath, { force: true });
  resetCatalogueCache();
  setOAuthRegistryRuntimeSource(undefined);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function buildApp(sessionIds: string[] = []) {
  const sendToSession = vi.fn();
  const app = Fastify({ logger: false });
  registerProviderAuthRoutes(app, {
    piGateway: { broadcast: vi.fn(), sendToSession, getConnectedSessionIds: () => sessionIds } as never,
    browserGateway: { broadcastToAll: vi.fn() } as never,
  });
  await app.ready();
  return { app, sendToSession };
}

describe("first-run provider catalogue (runtime fallback)", () => {
  it("E1: no catalogue, no auth.json → fallback api-key rows + OAuth rows; nudges the bridge", async () => {
    await loadFake([{ id: "deepseek", name: "DeepSeek" }, { id: "anthropic", name: "Anthropic", oauth: true }]);
    const { app, sendToSession } = await buildApp(["s1"]);
    const res = await app.inject({ method: "GET", url: "/api/provider-auth/status" });
    expect(res.statusCode).toBe(200);
    const rows = res.json() as Array<{ id: string; flowType: string; authenticated: boolean; name: string }>;
    const deepseek = rows.find((r) => r.id === "deepseek");
    expect(deepseek).toMatchObject({ flowType: "api_key", authenticated: false, name: "DeepSeek" });
    expect(rows.find((r) => r.id === "anthropic-api")).toMatchObject({ flowType: "api_key" });
    expect(rows.find((r) => r.id === "anthropic" && r.flowType !== "api_key")).toBeDefined();
    expect(sendToSession).toHaveBeenCalledWith("s1", { type: "request_providers", sessionId: "s1" });
    await app.close();
  });

  it("E2: real runtime, cold HOME → deepseek and openrouter-api rows, all unauthenticated", async () => {
    // A key in the developer/CI env would legitimately authenticate a row.
    for (const k of Object.keys(process.env)) if (/_(API_KEY|TOKEN)$/.test(k)) vi.stubEnv(k, "");
    setOAuthRegistryRuntimeSource(getServerModelRuntime);
    await oauthRegistryReady();
    const rows = apiKeyRows(await getAuthStatus());
    expect(rows.find((r) => r.id === "deepseek")).toBeDefined();
    expect(rows.find((r) => r.id === "openrouter-api")).toBeDefined();
    // Ambient providers (AWS keys, gcloud ADC) may legitimately authenticate on the host.
    expect(
      rows.filter((r) => r.id === "deepseek" || r.id === "openrouter-api").every((r) => r.authenticated === false),
    ).toBe(true);
  });

  it("E5: env-var row is configured-not-authenticated; ambient-label row is authenticated", async () => {
    vi.stubEnv("OPENAI_COMPAT_API_KEY", "x");
    await loadFake(
      [{ id: "envy" }, { id: "ambient" }],
      {
        envy: { type: "api_key", source: "OPENAI_COMPAT_API_KEY" },
        ambient: { type: "api_key", source: "AWS access keys" },
      },
    );
    const rows = apiKeyRows(await getAuthStatus());
    expect(rows.find((r) => r.id === "envy")).toMatchObject({
      configured: true,
      authenticated: false,
      envVar: "OPENAI_COMPAT_API_KEY",
    });
    const ambient = rows.find((r) => r.id === "ambient")!;
    expect(ambient.authenticated).toBe(true);
    expect(ambient.authLabel).toBe("AWS access keys");
  });

  it("E6: custom providers get no api-key row", async () => {
    fs.writeFileSync(providersPath, JSON.stringify({ providers: { "my-llm": {}, deepseek: {} } }));
    await loadFake([{ id: "my-llm" }, { id: "deepseek" }, { id: "groq" }]);
    const ids = apiKeyRows(await getAuthStatus()).map((r) => r.id);
    expect(ids).not.toContain("my-llm");
    expect(ids).not.toContain("deepseek");
    expect(ids).toContain("groq");
  });

  it("E7: corrupt providers.json fails open — no id is marked custom", async () => {
    fs.writeFileSync(providersPath, "{");
    await loadFake([{ id: "my-llm" }]);
    const { app } = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/provider-auth/status" });
    expect(res.statusCode).toBe(200);
    expect(apiKeyRows<{ id: string; flowType: string }>(res.json()).map((r) => r.id)).toContain("my-llm");
    await app.close();
  });

  it("E8: a bridge push takes precedence; invalidation hands back to the fallback", async () => {
    await loadFake([{ id: "deepseek" }]);
    expect(apiKeyRows(await getAuthStatus()).map((r) => r.id)).toContain("deepseek");

    setCatalogueForSession("s1", [{ id: "custom-llm", displayName: "Custom", hasOAuth: false, configured: false }]);
    const during = apiKeyRows(await getAuthStatus()).map((r) => r.id);
    expect(during).toContain("custom-llm");
    expect(during).not.toContain("deepseek");

    invalidateCatalogue();
    const after = apiKeyRows(await getAuthStatus()).map((r) => r.id);
    expect(after).toContain("deepseek");
    expect(after).not.toContain("custom-llm");
  });

  it("E10: a key saved against a fallback row is reported as stored", async () => {
    await loadFake([{ id: "deepseek" }]);
    const { app } = await buildApp();
    const put = await app.inject({
      method: "PUT",
      url: "/api/provider-auth/api-key",
      payload: { provider: "deepseek", key: "sk-test-1234567890" },
    });
    expect(put.statusCode).toBe(200);
    const res = await app.inject({ method: "GET", url: "/api/provider-auth/status" });
    const row = res.json().find((r: { id: string }) => r.id === "deepseek");
    expect(row).toMatchObject({
      authenticated: true,
      configured: true,
      source: "stored",
      maskedKey: "sk-te...890",
    });
    await app.close();
  });

  it("E9(a): an empty push does not mask the fallback and the nudge keeps firing", async () => {
    vi.spyOn(console, "debug").mockImplementation(() => {});
    await loadFake([{ id: "deepseek" }]);
    setCatalogueForSession("s1", []);
    const { app, sendToSession } = await buildApp(["s1"]);
    const res = await app.inject({ method: "GET", url: "/api/provider-auth/status" });
    expect(apiKeyRows<{ id: string; flowType: string }>(res.json()).map((r) => r.id)).toContain("deepseek");
    expect(sendToSession).toHaveBeenCalledWith("s1", { type: "request_providers", sessionId: "s1" });
    await app.close();
  });

  it("E13: a retained runtime without checkAuth yields no api-key rows", async () => {
    setOAuthRegistryRuntimeSource(async () => ({ runtime: { getProviders: () => [{ id: "deepseek" }] } }) as never);
    await oauthRegistryReady();
    expect(apiKeyRows(await getAuthStatus())).toEqual([]);
  });

  it("X1: getProviders throws → 200, OAuth rows, zero api-key rows", async () => {
    await loadFake([{ id: "anthropic", oauth: true }]);
    // First call (registry init) succeeded; now the runtime misbehaves.
    _setRegistryRuntimeForTests({
      getProviders: () => {
        throw new Error("boom");
      },
      checkAuth: async () => undefined,
    });
    const { app } = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/provider-auth/status" });
    expect(res.statusCode).toBe(200);
    const rows = res.json() as Array<{ flowType: string }>;
    expect(apiKeyRows(rows)).toHaveLength(0);
    expect(rows.some((r) => r.flowType !== "api_key")).toBe(true);
    await app.close();
  });

  it("X3: unparseable auth.json → no api-key rows, checkAuth never called", async () => {
    fs.writeFileSync(authPath, "{");
    const fake = await loadFake([{ id: "deepseek" }]);
    expect(apiKeyRows(await getAuthStatus())).toEqual([]);
    expect(fake.checkAuth).not.toHaveBeenCalled();
  });

  it("X4: expired OAuth credential is neither refreshed nor rewritten", async () => {
    const stored = JSON.stringify({
      anthropic: { type: "oauth", access: "a", refresh: "r", expires: Date.now() - 60_000 },
    });
    fs.writeFileSync(authPath, stored);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    setOAuthRegistryRuntimeSource(getServerModelRuntime);
    await oauthRegistryReady();
    await getAuthStatus();
    expect(fs.readFileSync(authPath, "utf8")).toBe(stored);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
});

describe("provider-auth-lock-contention", () => {
/**
 * Non-blocking lock acquisition for `auth.json` (test-plan E1–E7).
 *
 * Runs against the REAL `provider-auth-storage` module in the fresh tmp $HOME
 * each test file gets (see `setup-home-perfile.ts`) — the module captures
 * `AUTH_PATH` at import time, so a test that rewrites $HOME re-imports it.
 *
 * The competing holder is a same-process `proper-lockfile` acquisition. That is
 * a faithful stand-in for "another process" here because proper-lockfile's
 * mutex is a filesystem `mkdir` on `auth.json.lock`, not process-local state:
 * a second acquisition — same process or not — is refused with ELOCKED. It is
 * also deterministic, where a worker thread only adds scheduler noise to a
 * timing assertion. The "acquired handshake" the test-plan asks for is the
 * awaited acquisition itself: the lock is provably held before the call under
 * test is issued.
 *
 * The #E2 uncontended-write 50 ms bound is timed in `provider-auth-lock-contention.budget.test.ts`.
 *
 * See change: fix-provider-auth-lock-contention.
 */


const _require = createRequire(import.meta.url);
const lockfile = _require("proper-lockfile") as typeof import("proper-lockfile");

/** pi 0.86.1's literal lock options — the holder simulates pi, so it does NOT
 *  import `LOCK_OPTIONS` (a regression would move both sides together).
 *  `realpath:false` is the spelling under test. See change:
 *  harden-auth-json-lock-coordination (D1). */
const HOLD_OPTIONS = { stale: 30_000, realpath: false } as const;


const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Mode bits only — the full `stat` mode carries the file-type bits. */
const modeOf = (p: string) => fs.statSync(p).mode & 0o777;

/**
 * Acquire the lock and release it `ms` after ACQUISITION — the "worker holds
 * the lock, releases at N ms" arm of every timing row.
 *
 * The release is scheduled at acquisition, not deferred until the returned
 * function is called: the writer under test has to find the lock released while
 * it is still retrying. Idempotent, so a test may both wait for the timer and
 * release explicitly.
 */
async function holdLock(ms: number): Promise<() => Promise<void>> {
  const release = await lockfile.lock(AUTH_PATH, HOLD_OPTIONS);
  const acquired = Date.now();
  let pending: Promise<void> | null = null;
  const releaseAt = () => {
    pending ??= sleep(Math.max(0, ms - (Date.now() - acquired))).then(() => release());
    return pending;
  };
  // Auto-release is best-effort: a second release is expected and explicitly
  // handled here rather than discarded.
  setTimeout(() => { releaseAt().catch(() => { /* already released */ }); }, ms + 10);
  return releaseAt;
}

let originalHome: string | undefined;

beforeEach(() => {
  originalHome = process.env.HOME;
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  try { fs.rmSync(AUTH_PATH, { force: true }); } catch { /* absent */ }
  try { fs.rmSync(LOCK_PATH, { recursive: true, force: true }); } catch { /* absent */ }
});

afterEach(() => {
  try { fs.chmodSync(AUTH_DIR, 0o700); } catch { /* absent */ }
  if (originalHome === undefined) delete process.env.HOME;
  else process.env.HOME = originalHome;
});

describe("auth.json lock contention — bounded, non-blocking retry", () => {
  // #E1
  it("resolves a write whose holder releases inside the window", async () => {
    const { writeCredential, readAuthJson } = await storage();
    await writeCredential("lock-contention-test", { type: "api_key", key: "k1" });

    const release = await holdLock(300);
    const started = Date.now();
    await expect(writeCredential("lock-contention-test", { type: "api_key", key: "k2" })).resolves.toBeUndefined();
    const elapsed = Date.now() - started;
    await release();

    // A first-attempt win would be sub-millisecond; ≥300 ms proves a retry ran.
    expect(elapsed).toBeGreaterThanOrEqual(300);
    expect(readAuthJson()["lock-contention-test"]).toEqual({ type: "api_key", key: "k2" });
  }, 10_000);


  // #E3
  it("resolves a write whose holder releases just inside the bound", async () => {
    const { writeCredential, removeCredential, readAuthJson } = await storage();
    await writeCredential("e3-provider", { type: "api_key", key: "k" });

    const release = await holdLock(1_500);
    await expect(removeCredential("e3-provider")).resolves.toBeUndefined();
    await release();

    expect(readAuthJson()["e3-provider"]).toBeUndefined();
  }, 10_000);

  // #E4
  it("rejects without touching auth.json once the bound is exhausted", async () => {
    const { writeCredential, removeCredential } = await storage();
    await writeCredential("e4-provider", { type: "api_key", key: "keep-me" });
    const before = fs.readFileSync(AUTH_PATH);
    const beforeHash = createHash(before);

    const release = await holdLock(3_000);
    const started = Date.now();
    let elapsed = 0;
    try {
      await expect(removeCredential("e4-provider")).rejects.toMatchObject({ code: "ELOCKED" });
      elapsed = Date.now() - started;
    } finally {
      await release();
    }

    // It consumed a real window (lower bound). It rejected ELOCKED while the 3 s hold was still in place: had the writer
    // waited the hold out it would have succeeded, so the rejection above is the bounded window ending.
    expect(elapsed).toBeGreaterThan(1_000);
    expect(createHash(fs.readFileSync(AUTH_PATH))).toBe(beforeHash);
  }, 10_000);

  // #E5
  it("propagates a non-contention lock failure immediately, unretried", async () => {
    const { writeCredential } = await storage();
    // A read-only auth dir makes the lockfile's mkdir fail EACCES.
    fs.chmodSync(AUTH_DIR, 0o500);
    try {
      const lockSpy = vi.spyOn(lockfile, "lock");
      const err = await writeCredential("e5-provider", { type: "api_key", key: "k" }).then(
        () => null,
        (e: { code?: string }) => e,
      );
      expect(err).not.toBeNull();
      // Not the lock-held condition, and unretried: one lock attempt, not a 2 s retry window.
      expect(err!.code).not.toBe("ELOCKED");
      expect(lockSpy).toHaveBeenCalledTimes(1);
    } finally {
      fs.chmodSync(AUTH_DIR, 0o700);
    }
  }, 10_000);

  // #E7
  it("keeps every locked write at mode 0600, placeholder included", async () => {
    const { writeCredential } = await storage();
    const release = await holdLock(200);

    // `withLock` creates the placeholder synchronously before its first await,
    // so the file (and its mode) is observable while the acquisition is still
    // being retried.
    const pending = writeCredential("e7-provider", { type: "api_key", key: "k" });
    expect(fs.existsSync(AUTH_PATH)).toBe(true);
    expect(modeOf(AUTH_PATH)).toBe(0o600);

    await release();
    await expect(pending).resolves.toBeUndefined();
    expect(modeOf(AUTH_PATH)).toBe(0o600);
  }, 10_000);
});

describe("auth.json lock options — realpath:false survives the sync→async switch", () => {
  // #E6 — the discriminating case: async `lock()` defaults `realpath: true`,
  // which would resolve the symlink and lock a DIFFERENT lockfile, letting the
  // dashboard and pi exclude each other on nothing. A holder at the resolved
  // spelling is therefore the test: it must NOT block the writer.
  it("locks the non-resolved spelling, not the symlink target", async () => {
    const target = path.join(os.homedir(), "auth-real");
    fs.mkdirSync(target, { recursive: true });
    const resolvedTarget = path.join(target, "auth-real.json");
    fs.writeFileSync(resolvedTarget, "{}\n", { mode: 0o600 });
    fs.rmSync(AUTH_PATH, { force: true });
    fs.symlinkSync(resolvedTarget, AUTH_PATH);

    // Held at the RESOLVED lockfile — what a `realpath:true` acquisition would use.
    const release = lockfile.lockSync(resolvedTarget, { stale: 10_000, realpath: true });
    const { writeCredential } = await storage();
    try {
      // A writer blocked by the resolved-spelling holder would retry ~2 s and reject ELOCKED, not resolve.
      await expect(writeCredential("e6-provider", { type: "api_key", key: "k" })).resolves.toBeUndefined();
    } finally {
      release();
      fs.rmSync(resolvedTarget, { force: true });
      fs.rmSync(`${resolvedTarget}.lock`, { recursive: true, force: true });
      fs.rmSync(AUTH_PATH, { force: true });
    }
  }, 10_000);

  // #E6 — mutual exclusion is by directory entry, so a home reached through a
  // symlink locks the same lockfile as the resolved spelling.
  it("refuses a second acquisition through a symlinked home", async () => {
    const realHome = fs.mkdtempSync(path.join(os.tmpdir(), "pi-e6-real-"));
    const linkHome = path.join(os.tmpdir(), `pi-e6-link-${Date.now()}`);
    fs.mkdirSync(path.join(realHome, ".pi", "agent"), { recursive: true });
    fs.symlinkSync(realHome, linkHome, "dir");

    process.env.HOME = linkHome;
    const { writeCredential, readAuthJson } = await storage();
    // Held at the RESOLVED spelling; the module locks <linkHome>/... .
    const release = lockfile.lockSync(path.join(realHome, ".pi", "agent", "auth.json"), HOLD_OPTIONS);

    try {
      const pending = writeCredential("e6-symlink", { type: "api_key", key: "k" });
      let settled = false;
      const settle = () => { settled = true; };
      const settlement = pending.then(settle, settle);
      await sleep(150);
      // Refused, so the writer is still retrying rather than through the lock.
      expect(settled).toBe(false);

      release();
      await expect(pending).resolves.toBeUndefined();
      await settlement;
      expect(readAuthJson()["e6-symlink"]).toEqual({ type: "api_key", key: "k" });
    } finally {
      try { release(); } catch { /* already released */ }
      fs.rmSync(linkHome, { force: true });
      fs.rmSync(realHome, { recursive: true, force: true });
    }
  }, 10_000);
});

describe("auth.json lock release — a failed unlock is contained", () => {
  // #X3 — `release()` is async now, so the old sync `try { release() } catch {}`
  // could not catch an unlock failure: it would surface as an unhandled
  // rejection and take the process down. Fault injection is the rmdir that
  // removes the lock directory (proper-lockfile's own removal step), patched on
  // the very `graceful-fs` object the library reads its fs methods from.
  it("a rejecting release neither fails the write nor raises an unhandled rejection", async () => {
    type RmdirLike = (p: string, cb: (err: NodeJS.ErrnoException | null) => void) => void;
    const gracefulFs = _require("graceful-fs") as unknown as { rmdir: RmdirLike };
    const realRmdir = gracefulFs.rmdir;

    const rejections: unknown[] = [];
    const onRejection = (reason: unknown) => { rejections.push(reason); };

    const { writeCredential, readAuthJson } = await storage();
    gracefulFs.rmdir = (p, cb) =>
      p === LOCK_PATH
        ? cb(Object.assign(new Error("simulated EACCES"), { code: "EACCES" }))
        : realRmdir(p, cb);
    process.on("unhandledRejection", onRejection);

    try {
      await expect(writeCredential("x3-provider", { type: "api_key", key: "k" })).resolves.toBeUndefined();
      // A rejection is delivered on a later tick than the settle it follows.
      await sleep(50);
    } finally {
      process.off("unhandledRejection", onRejection);
      gracefulFs.rmdir = realRmdir;
    }

    expect(rejections).toEqual([]);
    expect(readAuthJson()["x3-provider"]).toEqual({ type: "api_key", key: "k" });
  }, 10_000);
});

/** sha256 of the bytes as they are on disk. */
function createHash(bytes: Buffer): string {
  // Kept local: node:crypto's createHash is the only one needed here.
  const { createHash: nodeCreateHash } = _require("node:crypto") as typeof import("node:crypto");
  return nodeCreateHash("sha256").update(bytes).digest("hex");
}
});

describe("provider-auth-lock-coordination", () => {
/**
 * auth.json lock coordination with pi (test-plan E1–E5, X1, X2).
 *
 * Runs against the REAL `provider-auth-storage` module in the per-file tmp
 * $HOME (`setup-home-perfile.ts`). The competing holder simulates pi 0.86.1's
 * async refresh lock, so it uses pi's LITERAL options and deliberately does
 * NOT import `LOCK_OPTIONS`: importing the value under test would move the
 * holder and the writer together and hide a regression (design D1).
 *
 * Ageing a lock = `fs.utimesSync` on the `auth.json.lock` directory, which is
 * the mtime proper-lockfile's `isLockStale` compares against the ACQUIRER's
 * `stale`.
 *
 * See change: harden-auth-json-lock-coordination.
 */


const _require = createRequire(import.meta.url);
const lockfile = _require("proper-lockfile") as typeof import("proper-lockfile");

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Set the lockfile's mtime `ageMs` into the past. */
function ageLock(ageMs: number): Date {
  const when = new Date(Date.now() - ageMs);
  fs.utimesSync(LOCK_PATH, when, when);
  return when;
}

beforeEach(() => {
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  fs.rmSync(AUTH_PATH, { force: true });
  fs.rmSync(LOCK_PATH, { recursive: true, force: true });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("auth.json lock staleness — aligned with pi's refresh lock", () => {
  // #E1
  it("E1: LOCK_OPTIONS is exported with stale >= 30 s and realpath:false", async () => {
    const { LOCK_OPTIONS } = await storage();
    expect(LOCK_OPTIONS.stale).toBeGreaterThanOrEqual(30_000);
    expect(LOCK_OPTIONS.realpath).toBe(false);
  });

  // #E2 — inside the OLD theft band (10–15 s): stale:10_000 stole this lock.
  it("E2: a live holder whose mtime is 12 s old is not stolen", async () => {
    const { writeCredential } = await storage();
    await writeCredential("seed", { type: "api_key", key: "seed-key" });
    const before = sha(AUTH_PATH);

    const release = await piHolder();
    const aged = ageLock(12_000);
    try {
      const started = Date.now();
      await expect(writeCredential("e2", { type: "api_key", key: "k" })).rejects.toMatchObject({ code: "ELOCKED" });
      expect(Date.now() - started).toBeGreaterThanOrEqual(1_900);
      expect(fs.existsSync(LOCK_PATH)).toBe(true);
      expect(fs.statSync(LOCK_PATH).mtime.getTime()).toBe(aged.getTime());
      expect(sha(AUTH_PATH)).toBe(before);
    } finally {
      await release();
    }
  }, 10_000);

  // #E3 — just below the threshold. Aged to 27 s, not 29 s: the lock keeps
  // ageing through the 2 s retry window, and a 29 s start would cross 30 s
  // mid-window and be (correctly) reclaimed. 27 s + 2 s stays below stale.
  it("E3: a live holder just below the stale threshold is not stolen", async () => {
    const { writeCredential } = await storage();
    await writeCredential("seed", { type: "api_key", key: "seed-key" });
    const before = sha(AUTH_PATH);

    const release = await piHolder();
    const aged = ageLock(27_000);
    try {
      await expect(writeCredential("e3", { type: "api_key", key: "k" })).rejects.toMatchObject({ code: "ELOCKED" });
      expect(fs.statSync(LOCK_PATH).mtime.getTime()).toBe(aged.getTime());
      expect(sha(AUTH_PATH)).toBe(before);
    } finally {
      await release();
    }
  }, 10_000);

  // #E4
  it("E4: an orphaned lock older than the threshold is reclaimed", async () => {
    const { writeCredential, readAuthJson } = await storage();
    fs.mkdirSync(LOCK_PATH);
    ageLock(31_000);

    await expect(writeCredential("e4", { type: "api_key", key: "k4" })).resolves.toBeUndefined();
    expect(readAuthJson().e4).toEqual({ type: "api_key", key: "k4" });
  }, 10_000);

  // #E5 — the refresh path's longer window must not leak into interactive writes.
  it("E5: interactive removal still gives up after ~2 s", async () => {
    const { writeCredential, removeCredential } = await storage();
    await writeCredential("e5", { type: "api_key", key: "keep" });
    const before = sha(AUTH_PATH);

    const release = await piHolder();
    setTimeout(() => release().catch(() => { /* released by finally */ }), 5_000);
    try {
      const started = Date.now();
      await expect(removeCredential("e5")).rejects.toMatchObject({ code: "ELOCKED" });
      const elapsed = Date.now() - started;
      expect(elapsed).toBeGreaterThanOrEqual(1_900); // lower bound: it waited its own ~2 s window (the holder releases at 5 s)
      expect(sha(AUTH_PATH)).toBe(before);
    } finally {
      await release();
    }
  }, 10_000);
});

describe("auth.json lock compromise — contained, never thrown from a timer", () => {
  type LockOpts = { onCompromised?: (err: Error) => void };

  // #X1
  it("X1: a compromise reported before the write fails it with ECOMPROMISED", async () => {
    const { writeCredential } = await storage();
    await writeCredential("seed", { type: "api_key", key: "sk-SEED-SECRET-000" });
    const before = sha(AUTH_PATH);

    const realLock = lockfile.lock.bind(lockfile);
    vi.spyOn(lockfile, "lock").mockImplementation((async (file: string, opts: LockOpts) => {
      const release = await realLock(file, opts as never);
      opts.onCompromised?.(Object.assign(new Error("Unable to update lock within the stale threshold"), { code: "ECOMPROMISED" }));
      return release;
    }) as never);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    await expect(writeCredential("x1", { type: "api_key", key: "sk-X1-SECRET-111" })).rejects.toMatchObject({ code: "ECOMPROMISED" });

    expect(sha(AUTH_PATH)).toBe(before);
    const lines = warn.mock.calls.map((c) => c.map(String).join(" "));
    const compromise = lines.filter((l) => l.includes("ECOMPROMISED"));
    expect(compromise).toHaveLength(1);
    for (const l of lines) {
      expect(l).not.toContain("sk-X1-SECRET-111");
      expect(l).not.toContain("sk-SEED-SECRET-000");
    }
    // The lock was released despite the failure — a follow-up write goes through.
    vi.mocked(lockfile.lock).mockRestore();
    await expect(writeCredential("x1", { type: "api_key", key: "k" })).resolves.toBeUndefined();
  }, 10_000);

  // #X2
  it("X2: a compromise reported after release does not crash the process", async () => {
    const { writeCredential, readAuthJson } = await storage();
    const captured: Array<(err: Error) => void> = [];
    const realLock = lockfile.lock.bind(lockfile);
    vi.spyOn(lockfile, "lock").mockImplementation((async (file: string, opts: LockOpts) => {
      if (opts.onCompromised) captured.push(opts.onCompromised);
      return realLock(file, opts as never);
    }) as never);
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const faults: unknown[] = [];
    const onFault = (e: unknown) => { faults.push(e); };
    process.on("uncaughtException", onFault);
    process.on("unhandledRejection", onFault);
    try {
      await writeCredential("x2", { type: "api_key", key: "k2" });
      expect(captured).toHaveLength(1);
      setTimeout(() => {
        captured[0](Object.assign(new Error("lock compromised"), { code: "ECOMPROMISED" }));
      }, 5);
      await sleep(50);
    } finally {
      process.off("uncaughtException", onFault);
      process.off("unhandledRejection", onFault);
    }

    expect(faults).toEqual([]);
    expect(readAuthJson().x2).toEqual({ type: "api_key", key: "k2" });
  }, 10_000);
});
});

describe("provider-auth-routes-lock-contention", () => {
/**
 * Route-level proof that a lock-contended credential write (a) surfaces its
 * lock reason instead of Fastify's generic 500 and (b) never blocks the event
 * loop while it waits (test-plan X1, P1, P2; the p95 < 200 ms / wall < 2 s bounds are timed in
 * `provider-auth-routes-lock-contention.budget.test.ts`).
 *
 * Uses the REAL storage module and the REAL route — `provider-auth-routes.test.ts`
 * mocks the storage module wholesale, which would make these rows vacuous
 * (same rationale as `provider-auth-routes-corrupt.test.ts`).
 *
 * The `/api/health` handler here is a minimal stand-in for the real one: the
 * assertion under test is that the WAITING WRITE yields the event loop, not
 * what health's payload contains, so the instrument is deliberately small and
 * cannot itself be the reason a probe is slow.
 *
 * See change: fix-provider-auth-lock-contention.
 */


describe("provider-auth routes under lock contention", () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    for (const p of [AUTH_PATH, LOCK_PATH]) {
      try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* absent */ }
    }
    app = await makeApp();
  });

  afterEach(async () => {
    await app.close();
    for (const p of [AUTH_PATH, LOCK_PATH]) {
      try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* absent */ }
    }
  });

  // #X1
  it("DELETE reports the lock reason instead of the generic 500", async () => {
    fs.writeFileSync(
      AUTH_PATH,
      `${JSON.stringify({ anthropic: { type: "oauth", refresh: "r", access: "sk-SECRETLOCK", expires: 1 } })}\n`,
      { mode: 0o600 },
    );

    const release = await holdLock(3_000);
    let res: Awaited<ReturnType<typeof app.inject>>;
    try {
      res = await app.inject({ method: "DELETE", url: "/api/provider-auth/anthropic" });
    } finally {
      await release();
    }

    expect(res.statusCode).toBe(500);
    const body = res.json() as { error?: string };
    expect(body.error).toMatch(/lock/i);
    expect(body.error).not.toBe("Internal Server Error");
    expect(JSON.stringify(body)).not.toContain("sk-SECRETLOCK");
  }, 15_000);

  // #P1
  it("keeps answering /api/health while a DELETE waits for the lock", async () => {
    fs.writeFileSync(AUTH_PATH, "{}\n", { mode: 0o600 });
    const release = await holdLock(1_500);

    let deleteSettled = false;
    const started = Date.now();
    const pending = app
      .inject({ method: "DELETE", url: "/api/provider-auth/anthropic" })
      .finally(() => { deleteSettled = true; });

    for (let i = 0; i < 20; i++) {
      const health = await app.inject({ method: "GET", url: "/api/health" });
      expect(health.statusCode).toBe(200);
    }

    // Every probe above was answered while the DELETE was still waiting.
    expect(deleteSettled).toBe(false);

    await release();
    const res = await pending;
    expect(res.statusCode).toBe(200);
    // ...and the DELETE really did wait for the holder rather than winning outright.
    expect(Date.now() - started).toBeGreaterThanOrEqual(1_200);

  }, 15_000);

  // #P2
  it("does not serialize concurrent writes into a stall", async () => {
    fs.writeFileSync(AUTH_PATH, "{}\n", { mode: 0o600 });
    const release = await holdLock(500);

    const writes = Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        app.inject({
          method: "PUT",
          url: "/api/provider-auth/api-key",
          payload: { provider: `p2-${i}`, key: `sk-p2-${i}-000000000` },
        }),
      ),
    );

    for (let i = 0; i < 20; i++) {
      const health = await app.inject({ method: "GET", url: "/api/health" });
      expect(health.statusCode).toBe(200);
    }

    await release();
    const results = await writes;

    for (const r of results) expect(r.statusCode).toBe(200);
    expect(Object.keys(JSON.parse(fs.readFileSync(AUTH_PATH, "utf-8"))).sort()).toEqual([
      "p2-0", "p2-1", "p2-2", "p2-3", "p2-4",
    ]);
  }, 15_000);
});
});

describe("provider-auth-routes.packages", () => {
/**
 * Package providers (loader-owned and session-reported) produce no provider-auth row and
 * no OAuth-list entry; their stored credential is reported on the package entry
 * (test-plan #E25, #E26, #E27). Real storage on the ephemeral HOME; a real
 * `InternalRegistry` over a fake runtime classifies the catalogue ids.
 * Harness exemplar: provider-auth-routes.env.test.ts.
 *
 * See change: package-registered-provider-loading (D4.8, D6).
 */

const authDir = path.join(os.homedir(), ".pi", "agent");
const authPath = path.join(authDir, "auth.json");

const groups: PackageGroupSnapshot[] = [
  {
    groupId: "npm:@acme/pi-provider",
    label: "npm:@acme/pi-provider",
    registrations: [
      {
        name: "acme-llm",
        config: {
          baseUrl: "https://acme.test/v1",
          apiKey: "$ACME_API_KEY",
          api: "openai-completions",
          models: [{ id: "a1" }, { id: "a2" }, { id: "a3" }],
          oauth: { name: "Acme" } as never,
        },
      },
    ],
  },
];

const loader: PackageProvidersRouteLoader = {
  getGroups: () => groups,
  getStatus: () => ({ state: "ready", failures: [], skipped: [], timedOut: [] }),
  getApplyStates: async () => [],
  requestRun: vi.fn(async () => {}),
};

/** zai built in, corp-llm in models.json, local-vllm in providers.json, acme-llm loaded. */
function buildIds() {
  const runtime = fakeModelRuntime({ zai: ["glm-x"] });
  const registry = new InternalRegistry(runtime as any, {} as any, {
    readProviders: () => ({ "local-vllm": { baseUrl: "http://localhost:8001/v1", apiKey: "sk-local" } }) as any,
    readModels: () => [{ id: "c1", provider: "corp-llm", baseUrl: "https://corp.example/v1" }] as any,
    readAuth: () => ({}),
    readBlocks: () => ({}),
    discoverCustomProviders: async () => [],
    env: { ACME_API_KEY: "k" },
    packageProviders: { getGroups: () => groups },
  });
  registry.reconcilePackages();
  return createPackageProviderIds({ registry: () => registry });
}

const info = (id: string, extra: Partial<ProviderInfo> = {}): ProviderInfo => ({
  id,
  displayName: id,
  hasOAuth: false,
  configured: false,
  ...extra,
});

async function buildApps(oauth: { oauthRegistry?: []; oauthReady: Promise<void> } = { oauthRegistry: [], oauthReady: Promise.resolve() }) {
  const ids = buildIds();
  setPackageProviderIdsSource(ids);
  const app = Fastify({ logger: false });
  registerProviderAuthRoutes(app, {
    piGateway: { broadcast: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: () => [] } as any,
    browserGateway: { broadcastToAll: vi.fn() } as any,
    ...oauth,
  });
  registerPackageProvidersRoutes(app, { loader, sessionProviders: ids.sessionProviders });
  await app.ready();
  return { app, ids };
}

let original: string | null = null;

beforeEach(() => {
  fs.mkdirSync(authDir, { recursive: true });
  try { original = fs.readFileSync(authPath, "utf-8"); } catch { original = null; }
  fs.rmSync(authPath, { force: true });
  resetCatalogue();
});

afterEach(() => {
  if (original !== null) fs.writeFileSync(authPath, original);
  else fs.rmSync(authPath, { force: true });
  setPackageProviderIdsSource(undefined);
  _setRegistryRuntimeForTests(null);
  resetCatalogue();
});

describe("package providers in provider-auth status", () => {
  it("#E25 status rows only for zai and corp-llm; acme-llm listed once (package), a-llm (session, /w/a)", async () => {
    const { app } = await buildApps();
    setModelsForSession("S", [{ provider: "a-llm", id: "a-m1" }]);
    setCatalogueForSession("S", [
      info("zai", { configured: true, source: "environment", envVar: "ZAI_API_KEY" }),
      info("corp-llm"),
      info("local-vllm", { custom: true }),
      info("acme-llm", { configured: true, source: "environment", envVar: "ACME_API_KEY" }),
      info("a-llm"),
    ], { cwd: "/w/a" });

    const status = (await app.inject({ method: "GET", url: "/api/provider-auth/status" })).json();
    expect(status.map((r: { id: string }) => r.id).sort()).toEqual(["corp-llm", "zai"]);

    const pkg = (await app.inject({ method: "GET", url: "/api/package-providers" })).json() as PackageProvidersResponse;
    expect(pkg.providers.map((p) => [p.id, p.origin, p.cwd])).toEqual([
      ["acme-llm", "package", undefined],
      ["a-llm", "session", "/w/a"],
    ]);
    expect(pkg.providers[1].models).toEqual([{ id: "a-m1" }]);
    await app.close();
  });

  it("#E26 a stored acme-llm OAuth credential is no status row; the package entry reports it", async () => {
    fs.writeFileSync(authPath, JSON.stringify({ "acme-llm": { type: "oauth", access: "at", refresh: "rt", expires: 1 } }));
    const { app } = await buildApps();

    const status = (await app.inject({ method: "GET", url: "/api/provider-auth/status" })).json();
    expect(status.some((r: { id: string }) => r.id.startsWith("acme-llm"))).toBe(false);

    const pkg = (await app.inject({ method: "GET", url: "/api/package-providers" })).json() as PackageProvidersResponse;
    expect(pkg.providers.find((p) => p.id === "acme-llm")?.storedCredential).toBe(true);
    await app.close();
  });

  it("#E27 a loader-owned provider with an OAuth handler is not in the OAuth list built before it loaded", async () => {
    const oauthFlow = (name: string) => ({ name, login: async () => ({}) });
    const oauthReady = initOAuthRegistry({
      getRuntime: async () => ({
        runtime: {
          getProviders: () => [
            { id: "anthropic", auth: { oauth: oauthFlow("Anthropic") } },
            { id: "acme-llm", auth: { oauth: oauthFlow("Acme") } },
          ],
        },
      }),
      readVersion: () => "test",
      log: () => {},
    });
    await oauthReady;
    // The load registers acme-llm after the registry was built.
    const { app } = await buildApps({ oauthReady });

    const list = (await app.inject({ method: "GET", url: "/api/provider-auth/providers" })).json();
    expect(list.map((p: { id: string }) => p.id)).toEqual(["anthropic"]);
    const handlers = (await app.inject({ method: "GET", url: "/api/provider-auth/handlers" })).json();
    expect(handlers.ids).toEqual(["anthropic"]);
    await app.close();
    await initOAuthRegistry({ getRuntime: async () => { throw new Error("reset"); }, readVersion: () => "test", log: () => {} });
  });
});
});

describe("provider-auth-withlock-types", () => {
/**
 * E6 — `withLock` holds the auth.json lock only across a SYNCHRONOUS
 * read-modify-write, and its type enforces that. The real assertion is
 * compile-time: `npm run lint` (`tsc --noEmit`) fails if the
 * `@ts-expect-error` below is unused, i.e. if an async callback compiles.
 *
 * See change: harden-auth-json-lock-coordination (design D2).
 */

/** Never invoked — type-checked only, so no lock is taken. */
function _typeChecks(): unknown[] {
  return [
    // @ts-expect-error — an async callback would hold the lock across an await.
    withLock(async () => 1),
    // @ts-expect-error — a promise-returning sync callback is the same hazard.
    withLock(() => Promise.resolve(1)),
    // Synchronous callbacks are accepted, and the result type is preserved.
    withLock(() => 1) satisfies Promise<number>,
    withLock(() => {}) satisfies Promise<void>,
  ];
}

describe("withLock type contract (E6)", () => {
  it("is enforced by tsc; the type-check function exists", () => {
    expect(typeof _typeChecks).toBe("function");
  });
});
});

describe("provider-auth-write-if-absent", () => {
/**
 * `writeCredentialIfAbsent`: the absence check and the write share one lock, so
 * an existing credential is refused and left unchanged. See change:
 * pi-settings-full-coverage (task 3.2).
 */
describe("writeCredentialIfAbsent", () => {
  const authDir = path.join(os.homedir(), ".pi", "agent");
  const authPath = path.join(authDir, "auth.json");
  const read = () => JSON.parse(readFileSync(authPath, "utf-8"));

  beforeEach(() => {
    mkdirSync(authDir, { recursive: true });
    rmSync(authPath, { force: true });
  });
  afterEach(() => rmSync(authPath, { force: true }));

  it("writes when the provider holds nothing (creating auth.json at 0600)", async () => {
    expect(await writeCredentialIfAbsent("openai", { type: "api_key", key: "k1" })).toBe("written");
    expect(read()).toEqual({ openai: { type: "api_key", key: "k1" } });
  });

  it("refuses an existing credential of any type and leaves the file byte-identical", async () => {
    const seed = JSON.stringify({ openai: { type: "api_key", key: "orig" }, anthropic: { type: "oauth", refresh: "r", access: "a", expires: 1 } });
    writeFileSync(authPath, seed, { mode: 0o600 });
    expect(await writeCredentialIfAbsent("openai", { type: "api_key", key: "new" })).toBe("exists");
    expect(await writeCredentialIfAbsent("anthropic", { type: "api_key", key: "new" })).toBe("exists");
    expect(readFileSync(authPath, "utf-8")).toBe(seed);
  });

  it("readAuthSnapshotLocked reports a corrupt file and never creates an absent one", async () => {
    expect(await readAuthSnapshotLocked()).toEqual({ data: {}, corrupt: false });
    expect(() => readFileSync(authPath, "utf-8")).toThrow();
    writeFileSync(authPath, "{ not json", { mode: 0o600 });
    expect((await readAuthSnapshotLocked()).corrupt).toBe(true);
  });
});
});
