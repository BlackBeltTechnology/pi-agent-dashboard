/**
 * `PUT /api/provider-auth/api-key` env patch contract + validation codes,
 * `GET /api/provider-auth/key-file`, route tiers for detect / key-file
 * (test-plan E1–E11, E26, X8, X9, X10). Real storage on the ephemeral HOME.
 * See change: add-provider-env-config (D3, D4, D7).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { routeTier } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { abortAllFlows } from "../auth/provider-auth-adapter.js";
import { setOAuthRegistryRuntimeSource } from "../auth/provider-auth-registry.js";
import { _resetKeyChecksForTests } from "../auth/vertex-key-check.js";
import { getServerModelRuntime } from "../model-proxy/server-model-runtime.js";
import { registerProviderAuthRoutes } from "../routes/provider-auth-routes.js";

setOAuthRegistryRuntimeSource(getServerModelRuntime);

const authDir = path.join(os.homedir(), ".pi", "agent");
const authPath = path.join(authDir, "auth.json");

let original: string | null = null;
let tmp: string;
const broadcast = vi.fn();
let auditSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  fs.mkdirSync(authDir, { recursive: true });
  try { original = fs.readFileSync(authPath, "utf-8"); } catch { original = null; }
  fs.rmSync(authPath, { force: true });
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "keyfile-"));
  broadcast.mockClear();
  _resetKeyChecksForTests();
  auditSpy = vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  if (original !== null) fs.writeFileSync(authPath, original);
  else fs.rmSync(authPath, { force: true });
  for (const f of fs.readdirSync(authDir)) if (f.startsWith("auth.json.corrupt")) fs.rmSync(path.join(authDir, f), { force: true });
  fs.rmSync(tmp, { recursive: true, force: true });
  auditSpy.mockRestore();
  abortAllFlows();
});

const seed = (data: unknown): string => {
  const bytes = `${JSON.stringify(data, null, 2)}\n`;
  fs.writeFileSync(authPath, bytes);
  return bytes;
};
const bytes = () => (fs.existsSync(authPath) ? fs.readFileSync(authPath, "utf-8") : null);
const stored = (id: string) => JSON.parse(fs.readFileSync(authPath, "utf-8"))[id];

async function buildApp(extra: Partial<Parameters<typeof registerProviderAuthRoutes>[1]> = {}) {
  const app = Fastify({ logger: false });
  registerProviderAuthRoutes(app, {
    piGateway: { broadcast, sendToSession: vi.fn(), getConnectedSessionIds: () => [] } as any,
    browserGateway: { broadcastToAll: vi.fn() } as any,
    oauthRegistry: [],
    oauthReady: Promise.resolve(),
    keyCheck: { fetch: (async () => new Response("{}", { status: 200 })) as typeof fetch },
    ...extra,
  });
  await app.ready();
  return app;
}
const put = async (app: Awaited<ReturnType<typeof buildApp>>, payload: unknown) => {
  const res = await app.inject({ method: "PUT", url: "/api/provider-auth/api-key", payload: payload as object });
  return { status: res.statusCode, body: JSON.parse(res.payload) };
};

describe("PUT api-key env patch (E1–E8)", () => {
  it("E1: key replaced, stored env kept", async () => {
    seed({ "google-vertex": { type: "api_key", key: "k1", env: { GOOGLE_CLOUD_PROJECT: "p" } } });
    const app = await buildApp();
    const r = await put(app, { provider: "google-vertex", key: "k2" });
    expect(r.status).toBe(200);
    expect(stored("google-vertex")).toEqual({ type: "api_key", key: "k2", env: { GOOGLE_CLOUD_PROJECT: "p" } });
  });

  it("E2: key: null removes the key, keeps env", async () => {
    seed({ "google-vertex": { type: "api_key", key: "k1", env: { A: "1" } } });
    const app = await buildApp();
    expect((await put(app, { provider: "google-vertex", key: null })).status).toBe(200);
    expect(stored("google-vertex")).toEqual({ type: "api_key", env: { A: "1" } });
  });

  it("E3: key: null with nothing stored → 400 nothing_to_save, file byte-identical", async () => {
    const before = seed({ openai: { type: "api_key", key: "x" } });
    const app = await buildApp();
    const r = await put(app, { provider: "google-vertex", key: null });
    expect(r).toMatchObject({ status: 400, body: { code: "provider_auth.nothing_to_save" } });
    expect(bytes()).toBe(before);
  });

  it("E4: two patches on different names both persist", async () => {
    seed({ "amazon-bedrock": { type: "api_key", env: { A: "1" } } });
    const app = await buildApp();
    await put(app, { provider: "amazon-bedrock", env: { set: { B: "2" } } });
    await put(app, { provider: "amazon-bedrock", env: { set: { C: "3" } } });
    expect(stored("amazon-bedrock").env).toEqual({ A: "1", B: "2", C: "3" });
  });

  it("E5: remove of an unstored name is a no-op", async () => {
    seed({ "amazon-bedrock": { type: "api_key", env: { A: "1" } } });
    const app = await buildApp();
    expect((await put(app, { provider: "amazon-bedrock", env: { remove: ["Z"], set: { B: "2" } } })).status).toBe(200);
    expect(stored("amazon-bedrock").env).toEqual({ A: "1", B: "2" });
  });

  it("E6: a name in set and remove → 400 env_patch_conflict", async () => {
    const app = await buildApp();
    const r = await put(app, { provider: "amazon-bedrock", env: { set: { A: "1" }, remove: ["A"] } });
    expect(r).toMatchObject({ status: 400, body: { code: "provider_auth.env_patch_conflict" } });
    expect(bytes()).toBeNull();
  });

  it("E7: removing a variable the key references → 400 env_key_reference", async () => {
    const before = seed({ x: { type: "api_key", key: "$TOKEN", env: { TOKEN: "x" } } });
    const app = await buildApp();
    const r = await put(app, { provider: "x", env: { remove: ["TOKEN"] } });
    expect(r).toMatchObject({ status: 400, body: { code: "provider_auth.env_key_reference", vars: { name: "TOKEN" } } });
    expect(bytes()).toBe(before);
  });

  it("E8: checked against the post-request key", async () => {
    seed({ x: { type: "api_key", key: "$TOKEN", env: { TOKEN: "x" } } });
    const app = await buildApp();
    expect((await put(app, { provider: "x", key: "plain", env: { remove: ["TOKEN"] } })).status).toBe(200);
    expect(stored("x")).toEqual({ type: "api_key", key: "plain" });
  });

  it("nothing at all → nothing_to_save; empty key → key_empty", async () => {
    const app = await buildApp();
    expect((await put(app, { provider: "openai" })).body.code).toBe("provider_auth.nothing_to_save");
    expect((await put(app, { provider: "openai", key: "" })).body.code).toBe("provider_auth.key_empty");
    expect(bytes()).toBeNull();
  });

  it("empty env object with nothing stored writes a bare entry (Bedrock Host login)", async () => {
    const app = await buildApp();
    expect((await put(app, { provider: "amazon-bedrock", env: {} })).status).toBe(200);
    expect(stored("amazon-bedrock")).toEqual({ type: "api_key" });
    expect((await put(app, { provider: "amazon-bedrock", env: {} })).body.code).toBe("provider_auth.nothing_to_save");
  });

  it("env-only write notifies bridges and answers with the fresh row; audit has names, no values", async () => {
    const app = await buildApp();
    const r = await put(app, { provider: "google-vertex", env: { set: { GOOGLE_CLOUD_PROJECT: "secret-project-value", GOOGLE_CLOUD_LOCATION: "eu" } } });
    expect(r.status).toBe(200);
    expect(broadcast).toHaveBeenCalledWith({ type: "credentials_updated" });
    expect(r.body.ok).toBe(true);
    expect(r.body.row).toMatchObject({ id: "google-vertex", configured: true, source: "stored" });
    const logged = auditSpy.mock.calls.map((c: unknown[]) => String(c[0])).join("");
    expect(logged).toContain("GOOGLE_CLOUD_PROJECT");
    expect(logged).not.toContain("secret-project-value");
  });
});

describe("validation (E9–E11)", () => {
  it("E9: reserved / invalid names and non-string values refused; auth.json unchanged", async () => {
    const before = seed({ "google-vertex": { type: "api_key", env: { A: "1" } } });
    const app = await buildApp();
    const cases: [string, string][] = [
      ['{"node_options":"x"}', "provider_auth.env_name_reserved"],
      ['{"constructor":"x"}', "provider_auth.env_name_invalid"],
      ['{"1BAD":"x"}', "provider_auth.env_name_invalid"],
      ['{"GOOGLE_CLOUD_LOCATION":1}', "provider_auth.env_value_invalid"],
    ];
    for (const [set, code] of cases) {
      const res = await app.inject({
        method: "PUT",
        url: "/api/provider-auth/api-key",
        headers: { "content-type": "application/json" },
        payload: `{"provider":"google-vertex","env":{"set":${set}}}`,
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().code).toBe(code);
      expect(res.json().vars?.name).toBeTruthy();
    }
    // `__proto__` never reaches the route: the body parser refuses prototype poisoning (400).
    const proto = await app.inject({
      method: "PUT",
      url: "/api/provider-auth/api-key",
      headers: { "content-type": "application/json" },
      payload: '{"provider":"google-vertex","env":{"set":{"__proto__":"x"}}}',
    });
    expect(proto.statusCode).toBe(400);
    expect(bytes()).toBe(before);
  });

  it("E10: catalogued names allowed despite the reserved rule", async () => {
    const app = await buildApp();
    expect((await put(app, { provider: "openai", env: { set: { PI_CACHE_RETENTION: "long" } } })).status).toBe(200);
    expect((await put(app, { provider: "openai", env: { set: { https_proxy: "http://p:3128" } } })).status).toBe(200);
  });

  it("E11: 64 vars accepted, 65th refused; 129-char name / 8193-char value refused", async () => {
    const env: Record<string, string> = {};
    for (let i = 0; i < 63; i++) env[`V${i}`] = "1";
    seed({ openai: { type: "api_key", env } });
    const app = await buildApp();
    expect((await put(app, { provider: "openai", env: { set: { V63: "1" } } })).status).toBe(200);
    expect((await put(app, { provider: "openai", env: { set: { V64: "1" } } })).body.code).toBe("provider_auth.env_too_many");
    expect((await put(app, { provider: "acme", env: { set: { [`A${"x".repeat(127)}`]: "1" } } })).status).toBe(200);
    expect((await put(app, { provider: "acme", env: { set: { [`A${"x".repeat(128)}`]: "1" } } })).body.code).toBe("provider_auth.env_value_too_long");
    expect((await put(app, { provider: "acme", env: { set: { B: "y".repeat(8192) } } })).status).toBe(200);
    expect((await put(app, { provider: "acme", env: { set: { B: "y".repeat(8193) } } })).body.code).toBe("provider_auth.env_value_too_long");
  });
});

describe("audit hardening", () => {
  it("prototype names as provider ids are refused; oversized patches refused before the lock", async () => {
    const app = await buildApp();
    for (const provider of ["__proto__", "constructor", "prototype"]) {
      const r = await put(app, { provider, key: "k" });
      expect(r.status).toBe(400);
    }
    const remove = Array.from({ length: 65 }, (_, i) => `R${i}`);
    expect((await put(app, { provider: "openai", env: { remove } })).body.code).toBe("provider_auth.env_too_many");
    expect(bytes()).toBeNull();
  });
});

describe("refusals on the merge path (X8)", () => {
  it("corrupt un-backed-up auth.json refuses an env-only write exactly like a key write", async () => {
    const corrupt = '{"openai":{"type":"api_key","key":"sk-X"';
    fs.writeFileSync(authPath, corrupt);
    const app = await buildApp();
    const realWrite = fs.writeFileSync;
    const spy = vi.spyOn(fs, "writeFileSync").mockImplementation(() => {
      throw Object.assign(new Error("simulated EACCES"), { code: "EACCES" });
    });
    const keyWrite = await app.inject({ method: "PUT", url: "/api/provider-auth/api-key", payload: { provider: "openai", key: "k" } });
    const envWrite = await app.inject({ method: "PUT", url: "/api/provider-auth/api-key", payload: { provider: "openai", env: { set: { A: "1" } } } });
    spy.mockRestore();
    expect(realWrite).toBeDefined();
    expect(envWrite.statusCode).toBe(keyWrite.statusCode);
    expect(envWrite.statusCode).toBe(500);
    expect(envWrite.json().error).toMatch(/corrupt|backed up/i);
    expect(fs.readFileSync(authPath, "utf-8")).toBe(corrupt);
  });

  it("stored OAuth under the same key → 409 credential_type_conflict on an env-only write", async () => {
    const before = seed({ anthropic: { type: "oauth", refresh: "r", access: "a", expires: Date.now() + 1e6 } });
    const app = await buildApp();
    const r = await put(app, { provider: "anthropic", env: { set: { ANTHROPIC_ORGANIZATION_ID: "o" } } });
    expect(r).toMatchObject({ status: 409, body: { code: "provider_auth.credential_type_conflict" } });
    expect(bytes()).toBe(before);
  });
});

describe("key-file inspection (E26, X9)", () => {
  const write = (name: string, content: string) => {
    const p = path.join(tmp, name);
    fs.writeFileSync(p, content);
    return p;
  };
  const get = async (app: Awaited<ReturnType<typeof buildApp>>, p: string) =>
    JSON.parse((await app.inject({ method: "GET", url: `/api/provider-auth/key-file?path=${encodeURIComponent(p)}` })).payload);

  it("E26: each outcome", async () => {
    const app = await buildApp();
    const sa = write("sa.json", JSON.stringify({ type: "service_account", project_id: "rackinspect-prod", client_email: "sa@x.iam", private_key: "PRIVATE" }));
    const ok = await get(app, sa);
    expect(ok).toEqual({ ok: true, project: "rackinspect-prod", account: "sa@x.iam" });
    expect(JSON.stringify(ok)).not.toContain("PRIVATE");
    expect(await get(app, write("user.json", JSON.stringify({ type: "authorized_user" })))).toEqual({ ok: false, error: "provider_auth.key_file_not_service_account" });
    expect(await get(app, write("bad.json", "not json"))).toEqual({ ok: false, error: "provider_auth.key_file_not_service_account" });
    expect(await get(app, write("big.json", "x".repeat(64 * 1024 + 1)))).toEqual({ ok: false, error: "provider_auth.key_file_too_large" });
    expect(await get(app, path.join(tmp, "missing.json"))).toEqual({ ok: false, error: "provider_auth.key_file_not_found" });
    expect(await get(app, tmp)).toEqual({ ok: false, error: "provider_auth.key_file_unreadable" });
  });

  it("X9: remote path outside roots never opened; symlink pointing outside refused", async () => {
    const inside = fs.mkdtempSync(path.join(tmp, "root-"));
    const outsideDir = fs.mkdtempSync(path.join(os.tmpdir(), "outside-"));
    const outside = path.join(outsideDir, "sa.json");
    fs.writeFileSync(outside, JSON.stringify({ type: "service_account", project_id: "p", client_email: "e" }));
    fs.symlinkSync(outside, path.join(inside, "link.json"));
    const realInside = fs.realpathSync(inside);
    const app = await buildApp({ browseConfine: async () => ({ roots: [realInside], sensitive: [] }) as any });
    const readSpy = vi.spyOn(fs.promises, "open");
    expect(await get(app, outside)).toEqual({ ok: false, error: "provider_auth.key_file_outside_roots" });
    expect(await get(app, path.join(inside, "link.json"))).toEqual({ ok: false, error: "provider_auth.key_file_outside_roots" });
    expect(readSpy).not.toHaveBeenCalled();
    readSpy.mockRestore();
    fs.rmSync(outsideDir, { recursive: true, force: true });
  });
});

describe("route tiers (X10)", () => {
  it("detect and key-file sit at the credential-write tier", () => {
    const putTier = routeTier("PUT", "/api/provider-auth/api-key");
    expect(routeTier("GET", "/api/provider-auth/detect")).toBe(putTier);
    expect(routeTier("GET", "/api/provider-auth/key-file")).toBe(putTier);
  });
});
