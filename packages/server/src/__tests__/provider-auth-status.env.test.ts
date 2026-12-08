/**
 * Status rows for stored api-key credentials with `env` (masking, method,
 * missing, unregistered rows) and pi readiness (fake + real runtime).
 * Test-plan E12, E18, E19, E20, X6, X7 + task 2.4/2.5 verify lists.
 * See change: add-provider-env-config (D5).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ProviderInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AuthData } from "../auth/provider-auth-storage.js";
import { _buildAuthStatus } from "../auth/provider-auth-storage.js";
import { computeReadiness, invalidateReadiness } from "../auth/provider-readiness.js";
import { registerProviderAuthRoutes } from "../routes/provider-auth-routes.js";
import { createRealRuntime } from "./helpers/pi-models-fixture.js";

const CATALOGUE: ProviderInfo[] = [
  { id: "anthropic", displayName: "Anthropic", hasOAuth: true, configured: false },
  { id: "google-vertex", displayName: "Google Vertex AI", hasOAuth: false, configured: false },
  { id: "amazon-bedrock", displayName: "Amazon Bedrock", hasOAuth: false, configured: false },
  { id: "openai", displayName: "OpenAI", hasOAuth: false, configured: false },
  { id: "my-endpoint", displayName: "Mine", hasOAuth: false, configured: false, custom: true },
];
const OAUTH = [{ id: "anthropic", name: "Anthropic", flowType: "auth_code" as const, auth: {} as never }];
const row = (rows: ReturnType<typeof _buildAuthStatus>, id: string) => rows.find((r) => r.id === id);

describe("_buildAuthStatus with stored env (D5)", () => {
  it("key-less Vertex entry is listed as stored, no maskedKey, env values shown", () => {
    const rows = _buildAuthStatus(CATALOGUE, { "google-vertex": { type: "api_key", env: { GOOGLE_CLOUD_PROJECT: "rackinspect-prod", GOOGLE_CLOUD_LOCATION: "eu" } } }, OAUTH);
    const r = row(rows, "google-vertex")!;
    expect(r).toMatchObject({ configured: true, source: "stored", authenticated: true });
    expect(r.maskedKey).toBeUndefined();
    expect(r.env).toEqual([
      { name: "GOOGLE_CLOUD_PROJECT", value: "rackinspect-prod" },
      { name: "GOOGLE_CLOUD_LOCATION", value: "eu" },
    ]);
  });

  it("E12: secret, unknown and userinfo-proxy values are masked; plain values shown", () => {
    const auth: AuthData = {
      "amazon-bedrock": { type: "api_key", env: { AWS_SECRET_ACCESS_KEY: "SECRET1" } },
      openai: { type: "api_key", key: "sk-1234567890abc", env: { MY_TOKEN: "SECRET2", HTTPS_PROXY: "http://ops:pw@p:3128" } },
      "google-vertex": { type: "api_key", env: { GOOGLE_CLOUD_LOCATION: "eu" } },
    };
    const rows = _buildAuthStatus(CATALOGUE, auth, OAUTH);
    expect(row(rows, "amazon-bedrock")!.env).toEqual([{ name: "AWS_SECRET_ACCESS_KEY", secret: true }]);
    expect(row(rows, "openai")!.env).toEqual([
      { name: "MY_TOKEN", secret: true },
      { name: "HTTPS_PROXY", secret: true },
    ]);
    expect(row(rows, "google-vertex")!.env).toEqual([{ name: "GOOGLE_CLOUD_LOCATION", value: "eu" }]);
    const text = JSON.stringify(rows);
    for (const s of ["SECRET1", "SECRET2", "ops:pw"]) expect(text).not.toContain(s);
  });

  it("E18: method detected; missing only when piReady is false", () => {
    const auth: AuthData = { "google-vertex": { type: "api_key", env: { GOOGLE_CLOUD_PROJECT: "p", GOOGLE_APPLICATION_CREDENTIALS: "/k.json" } } };
    const notReady = row(_buildAuthStatus(CATALOGUE, auth, OAUTH, { readiness: new Map([["google-vertex", false]]) }), "google-vertex")!;
    expect(notReady).toMatchObject({ method: "service-account", missing: ["GOOGLE_CLOUD_LOCATION"], piReady: false });
    const ready = row(_buildAuthStatus(CATALOGUE, auth, OAUTH, { readiness: new Map([["google-vertex", true]]) }), "google-vertex")!;
    expect(ready.piReady).toBe(true);
    expect(ready.missing).toBeUndefined();
    const unknown = row(_buildAuthStatus(CATALOGUE, auth, OAUTH), "google-vertex")!;
    expect(unknown.piReady).toBeUndefined();
    expect(unknown.missing).toBeUndefined();
  });

  it("E19: bare Bedrock and uncatalogued acme-llm are listed as stored; custom endpoints are not", () => {
    const rows = _buildAuthStatus(
      CATALOGUE,
      { "amazon-bedrock": { type: "api_key" }, "acme-llm": { type: "api_key", key: "sk-1" }, "my-endpoint": { type: "api_key", key: "x" } },
      OAUTH,
      { customIds: ["other-custom"] },
    );
    expect(row(rows, "amazon-bedrock")).toMatchObject({ source: "stored", configured: true, method: "credential-chain" });
    expect(row(rows, "acme-llm")).toMatchObject({ source: "stored", configured: true, flowType: "api_key", maskedKey: "****" });
    expect(rows.filter((r) => r.id === "my-endpoint" && r.flowType === "api_key")).toHaveLength(0);
  });

  it("an OAuth credential still does not configure the api-key twin", () => {
    const rows = _buildAuthStatus(CATALOGUE, { anthropic: { type: "oauth", refresh: "r", access: "a", expires: 1 } }, OAUTH);
    expect(row(rows, "anthropic-api")!.configured).toBe(false);
    expect(row(rows, "anthropic")!.configured).toBe(true);
  });

  it("keyCheck is carried from the precomputed map", () => {
    const rows = _buildAuthStatus(CATALOGUE, { "google-vertex": { type: "api_key", key: "AIza-xxxxxxxxxxxx" } }, OAUTH, {
      keyChecks: new Map([["google-vertex", { state: "failed" as const, status: 401, message: "nope" }]]),
    });
    expect(row(rows, "google-vertex")!.keyCheck).toEqual({ state: "failed", status: 401, message: "nope" });
  });
});

describe("computeReadiness (fake runtime)", () => {
  beforeEach(() => invalidateReadiness());
  const runtime = (impl: (id: string) => Promise<unknown>, ids = ["anthropic", "google-vertex", "amazon-bedrock"]) => ({
    getProviders: () => ids.map((id) => ({ id })),
    checkAuth: vi.fn(impl) as never,
  });

  it("E20: the anthropic-api row's credential is checked under `anthropic`", async () => {
    const rt = runtime(async () => ({ type: "api_key" }));
    const map = await computeReadiness({ anthropic: { type: "api_key", key: "k" } }, { runtime: rt });
    expect(rt.checkAuth).toHaveBeenCalledWith("anthropic");
    expect(map.get("anthropic")).toBe(true);
  });

  it("X6: a hanging check is bounded; others still answer", async () => {
    const rt = runtime(async (id) => (id === "google-vertex" ? new Promise(() => {}) : { type: "api_key" }));
    // The hung check is dropped by the readiness' own 200 ms bound (no entry below); a hang would hit the `testTimeout`.
    const map = await computeReadiness(
      { "google-vertex": { type: "api_key", key: "k" }, "amazon-bedrock": { type: "api_key" } },
      { runtime: rt, timeoutMs: 200 },
    );
    expect(map.has("google-vertex")).toBe(false);
    expect(map.get("amazon-bedrock")).toBe(true);
  });

  it("X7: a throwing check yields no entry; undefined → false; OAuth result → false", async () => {
    const rt = runtime(async (id) => {
      if (id === "anthropic") throw new Error("boom");
      if (id === "amazon-bedrock") return undefined;
      return { type: "oauth" };
    });
    const map = await computeReadiness(
      { anthropic: { type: "api_key" }, "amazon-bedrock": { type: "api_key" }, "google-vertex": { type: "api_key" } },
      { runtime: rt },
    );
    expect(map.has("anthropic")).toBe(false);
    expect(map.get("amazon-bedrock")).toBe(false);
    expect(map.get("google-vertex")).toBe(false);
  });

  it("a provider the runtime does not know gets no entry; OAuth entries are skipped", async () => {
    const rt = runtime(async () => ({ type: "api_key" }), ["anthropic"]);
    const map = await computeReadiness(
      { "extension-only": { type: "api_key", key: "k" }, anthropic: { type: "oauth", refresh: "", access: "", expires: 0 } },
      { runtime: rt },
    );
    expect(map.size).toBe(0);
    expect(rt.checkAuth).not.toHaveBeenCalled();
  });

  it("X7 via the route: status answers 200 when checkAuth throws", async () => {
    const { _setRegistryRuntimeForTests } = await import("../auth/provider-auth-registry.js");
    const authDir = path.join(os.homedir(), ".pi", "agent");
    fs.mkdirSync(authDir, { recursive: true });
    const authPath = path.join(authDir, "auth.json");
    const before = fs.existsSync(authPath) ? fs.readFileSync(authPath, "utf-8") : null;
    fs.writeFileSync(authPath, JSON.stringify({ "google-vertex": { type: "api_key", env: { GOOGLE_CLOUD_PROJECT: "p" } } }));
    _setRegistryRuntimeForTests({ getProviders: () => [{ id: "google-vertex" }], checkAuth: async () => { throw new Error("x"); } });
    try {
      const app = Fastify({ logger: false });
      registerProviderAuthRoutes(app, {
        piGateway: { broadcast: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: () => [] } as any,
        browserGateway: {} as any,
        oauthRegistry: [],
        oauthReady: Promise.resolve(),
      });
      const res = await app.inject({ method: "GET", url: "/api/provider-auth/status" });
      expect(res.statusCode).toBe(200);
      const vertex = res.json().find((r: { id: string }) => r.id === "google-vertex");
      expect(vertex).toBeDefined();
      expect(vertex.piReady).toBeUndefined();
    } finally {
      _setRegistryRuntimeForTests(null);
      if (before === null) fs.rmSync(authPath, { force: true });
      else fs.writeFileSync(authPath, before);
    }
  });
});

describe("computeReadiness (real pi runtime, 2.5)", () => {
  const authDir = path.join(os.homedir(), ".pi", "agent");
  const authPath = path.join(authDir, "auth.json");
  let before: string | null;
  let tmp: string;
  beforeEach(() => {
    invalidateReadiness();
    fs.mkdirSync(authDir, { recursive: true });
    before = fs.existsSync(authPath) ? fs.readFileSync(authPath, "utf-8") : null;
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ready-"));
  });
  afterEach(() => {
    if (before === null) fs.rmSync(authPath, { force: true });
    else fs.writeFileSync(authPath, before);
    fs.rmSync(tmp, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });
  const check = async (data: AuthData, id: string) => {
    fs.writeFileSync(authPath, JSON.stringify(data));
    invalidateReadiness();
    const rt = await createRealRuntime();
    return (await computeReadiness(data, { runtime: rt as never })).get(id);
  };

  it("Vertex: no location → false; location + existing key file → true; missing key file → false", async () => {
    vi.stubEnv("GOOGLE_CLOUD_LOCATION", "");
    vi.stubEnv("GOOGLE_CLOUD_API_KEY", "");
    const keyFile = path.join(tmp, "sa.json");
    fs.writeFileSync(keyFile, "{}");
    expect(await check({ "google-vertex": { type: "api_key", env: { GOOGLE_CLOUD_PROJECT: "p", GOOGLE_APPLICATION_CREDENTIALS: keyFile } } }, "google-vertex")).toBe(false);
    expect(await check({ "google-vertex": { type: "api_key", env: { GOOGLE_CLOUD_PROJECT: "p", GOOGLE_CLOUD_LOCATION: "global", GOOGLE_APPLICATION_CREDENTIALS: keyFile } } }, "google-vertex")).toBe(true);
    expect(await check({ "google-vertex": { type: "api_key", env: { GOOGLE_CLOUD_PROJECT: "p", GOOGLE_CLOUD_LOCATION: "global", GOOGLE_APPLICATION_CREDENTIALS: path.join(tmp, "nope.json") } } }, "google-vertex")).toBe(false);
  });

  it("bare Bedrock with AWS_PROFILE in the environment → true", async () => {
    vi.stubEnv("AWS_PROFILE", "rackinspect");
    expect(await check({ "amazon-bedrock": { type: "api_key" } }, "amazon-bedrock")).toBe(true);
  });

  it("an extension-only provider → no piReady", async () => {
    expect(await check({ "acme-llm-ext": { type: "api_key", key: "k" } }, "acme-llm-ext")).toBeUndefined();
  });
});
