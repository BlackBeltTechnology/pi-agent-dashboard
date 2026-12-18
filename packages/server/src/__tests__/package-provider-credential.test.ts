/**
 * GET / PUT / DELETE /api/package-providers/:id/credential — key and variables saved together, mask
 * keep, OAuth variables, precedence, gating, bounded availability refresh, refusal bodies and audit,
 * on the real pi runtime. Exemplar: package-providers-routes.test.ts.
 *
 * See change: package-provider-setup (D2; test-plan #E28–#E44, #X1–#X4).
 */
import fs from "node:fs";
import path from "node:path";
import type { PackageProvidersResponse } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { ENV_MASK_MARKER as MASK } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PackageProviderApplyState } from "../model-proxy/package-provider-contract.js";
import type { PackageProvidersRouteDeps } from "../routes/package-providers-routes.js";
import type { KindId } from "../test-support/fake-provider-registrations.js";
import {
  authPath,
  clearAuth,
  type KindsHarness,
  loadKinds,
  readAuthFile,
  seedAuth,
} from "../test-support/package-provider-kinds.js";

let h: KindsHarness | undefined;
/** Variables these kinds reference: cleared per test so an inherited value cannot change readiness. */
const ENV_NAMES = ["VARS_KEY", "VARS_TEAM", "VARS_TIER", "OAUTH_ORG", "OK_KEY", "FOO_API_KEY", "NE_REGION"];
let savedEnv: Record<string, string | undefined> = {};
beforeEach(() => {
  clearAuth();
  savedEnv = Object.fromEntries(ENV_NAMES.map((n) => [n, process.env[n]]));
  for (const n of ENV_NAMES) delete process.env[n];
});
afterEach(async () => {
  await h?.close();
  h = undefined;
  for (const [n, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[n];
    else process.env[n] = v;
  }
  fs.chmodSync(path.dirname(authPath()), 0o700);
  clearAuth();
  vi.restoreAllMocks();
});

async function setup(kinds: KindId[], seed?: Record<string, unknown>, extra: Partial<PackageProvidersRouteDeps> = {}) {
  if (seed) seedAuth(seed);
  h = await loadKinds(kinds, extra);
  return h;
}
const put = (id: string, payload: unknown) => h!.app.inject({ method: "PUT", url: `/api/package-providers/${id}/credential`, payload: payload as object });
const del = (id: string) => h!.app.inject({ method: "DELETE", url: `/api/package-providers/${id}/credential` });
const get = (id: string) => h!.app.inject({ method: "GET", url: `/api/package-providers/${id}/credential` });
const stored = () => JSON.parse(readAuthFile() || "{}");
const entry = async (id: string) =>
  (JSON.parse((await h!.app.inject({ method: "GET", url: "/api/package-providers" })).body) as PackageProvidersResponse).providers.find(
    (p) => p.id === id,
  );
const codeOf = (res: { body: string }) => JSON.parse(res.body).code;
const oauthCred = { type: "oauth", access: "acc-1", refresh: "ref-1", expires: 4_102_444_800_000 };

describe("PUT /api/package-providers/:id/credential", () => {
  it("#E28 K6 key + variable stored together; the next list reflects them without a load run", async () => {
    await setup(["K6"]);
    const res = await put("vars", { key: "k1", env: { set: { VARS_TEAM: "a" } } });
    expect(res.statusCode).toBe(200);
    expect(stored().vars).toEqual({ type: "api_key", key: "k1", env: { VARS_TEAM: "a" } });
    const first = await entry("vars");
    expect(first?.inputs?.find((i) => i.name === "VARS_TEAM")?.set).toBe(true);
    expect(first?.setUp).toBe(false); // VARS_TIER still unset (E8 rule)
    await put("vars", { env: { set: { VARS_TIER: "r" } } });
    expect((await entry("vars"))?.setUp).toBe(true);
  });

  it("#E29 K6 variables without a key → package_key_required; auth.json byte-identical", async () => {
    await setup(["K6"], { other: { type: "api_key", key: "o" } });
    const before = readAuthFile();
    const res = await put("vars", { env: { set: { VARS_TEAM: "a" } } });
    expect(res.statusCode).toBe(400);
    expect(codeOf(res)).toBe("provider_auth.package_key_required");
    expect(readAuthFile()).toBe(before);
  });

  it("#E30 K6 removing the key with variables kept → package_key_required; unchanged", async () => {
    await setup(["K6"], { vars: { type: "api_key", key: "k1", env: { VARS_TEAM: "a" } } });
    const before = readAuthFile();
    const res = await put("vars", { key: null });
    expect(codeOf(res)).toBe("provider_auth.package_key_required");
    expect(readAuthFile()).toBe(before);
  });

  it("#E31 K6 a variable added to a stored key", async () => {
    await setup(["K6"], { vars: { type: "api_key", key: "k1" } });
    expect((await put("vars", { env: { set: { VARS_TIER: "r" } } })).statusCode).toBe(200);
    expect(stored().vars).toEqual({ type: "api_key", key: "k1", env: { VARS_TIER: "r" } });
  });

  it("#E32 K6 the mask marker keeps the stored key and variable", async () => {
    await setup(["K6"], { vars: { type: "api_key", key: "k1", env: { VARS_TEAM: "a" } } });
    expect((await put("vars", { key: MASK, env: { set: { VARS_TEAM: MASK, VARS_TIER: "r" } } })).statusCode).toBe(200);
    expect(stored().vars).toEqual({ type: "api_key", key: "k1", env: { VARS_TEAM: "a", VARS_TIER: "r" } });
  });

  it("#E33 K6 env.remove deletes a variable", async () => {
    await setup(["K6"], { vars: { type: "api_key", key: "k1", env: { VARS_TEAM: "a", VARS_TIER: "r" } } });
    expect((await put("vars", { env: { remove: ["VARS_TIER"] } })).statusCode).toBe(200);
    expect(stored().vars.env).toEqual({ VARS_TEAM: "a" });
  });

  it("#E34 K6 the key's own variable as a variable is refused naming it; unchanged", async () => {
    await setup(["K6"]);
    const before = readAuthFile();
    const res = await put("vars", { key: "k1", env: { set: { VARS_KEY: "x" } } });
    expect(res.statusCode).toBe(400);
    expect(JSON.parse(res.body)).toMatchObject({ code: "provider_auth.package_key_variable", vars: { name: "VARS_KEY" } });
    expect(readAuthFile()).toBe(before);
  });

  it("#E35 K6 a reserved variable name is refused; unchanged", async () => {
    await setup(["K6"]);
    const before = readAuthFile();
    const res = await put("vars", { key: "k1", env: { set: { PI_CODING_AGENT_DIR: "/x" } } });
    expect(JSON.parse(res.body)).toMatchObject({ code: "provider_auth.env_name_reserved", vars: { name: "PI_CODING_AGENT_DIR" } });
    expect(readAuthFile()).toBe(before);
  });

  it("#E36 K8 variables merge into a stored OAuth credential; tokens untouched", async () => {
    await setup(["K8"], { "oauth-only": oauthCred });
    expect((await put("oauth-only", { env: { set: { OAUTH_ORG: "o" } } })).statusCode).toBe(200);
    expect(stored()["oauth-only"]).toEqual({ ...oauthCred, env: { OAUTH_ORG: "o" } });
  });

  it("#E37 K8 OAuth-only with nothing stored → package_no_credential; unchanged", async () => {
    // An unrelated entry: the auth.json lock creates an absent file (shared writer behaviour).
    await setup(["K8"], { other: { type: "api_key", key: "o" } });
    const before = readAuthFile();
    const res = await put("oauth-only", { env: { set: { OAUTH_ORG: "o" } } });
    expect(codeOf(res)).toBe("provider_auth.package_no_credential");
    expect(readAuthFile()).toBe(before);
  });

  it("#E38 K9 OAuth + key, nothing stored: package_key_required takes precedence", async () => {
    await setup(["K9"]);
    expect(codeOf(await put("oauth-key", { env: { set: { X: "y" } } }))).toBe("provider_auth.package_key_required");
  });

  it("#E39 K9 a key (or null) over a stored OAuth credential → 409 naming oauth; unchanged", async () => {
    await setup(["K9"], { "oauth-key": oauthCred });
    const before = readAuthFile();
    for (const key of ["k1", null]) {
      const res = await put("oauth-key", { key });
      expect(res.statusCode).toBe(409);
      expect(JSON.parse(res.body)).toMatchObject({ code: "provider_auth.credential_type_conflict", vars: { storedType: "oauth" } });
    }
    expect(readAuthFile()).toBe(before);
  });

  it("#E40 K12 native env-only: variables stored without a key", async () => {
    await setup(["K12"]);
    expect((await put("native-env-only", { env: { set: { NE_REGION: "eu" } } })).statusCode).toBe(200);
    expect(stored()["native-env-only"]).toEqual({ type: "api_key", env: { NE_REGION: "eu" } });
  });

  it("#E41 a built-in, a session id, a name_taken and a command_value id → 400; auth.json unchanged", async () => {
    await setup(["K15", "K4"], { anthropic: { type: "api_key", key: "a" } });
    const before = readAuthFile();
    for (const id of ["anthropic", "session-llm", "openai", "cmd-key"]) {
      expect((await put(id, { key: "k" })).statusCode, id).toBe(400);
      expect((await del(id)).statusCode, id).toBe(400);
    }
    expect(readAuthFile()).toBe(before);
  });

  it("#E42 K18 an id ending in -api is stored under its own id", async () => {
    await setup(["K18"]);
    expect((await put("foo-api", { key: "k" })).statusCode).toBe(200);
    expect(stored()).toEqual({ "foo-api": { type: "api_key", key: "k" } });
  });
});

describe("GET / DELETE /api/package-providers/:id/credential", () => {
  it("#E43 the read is masked: no key / variable value, no token", async () => {
    await setup(["K6", "K8"], { vars: { type: "api_key", key: "k1", env: { VARS_TEAM: "a" } }, "oauth-only": oauthCred });
    const vars = await get("vars");
    expect(vars.statusCode).toBe(200);
    expect(vars.body).not.toContain("k1");
    expect(vars.body).not.toContain('"a"');
    expect(JSON.parse(vars.body)).toEqual({ type: "api_key", key: MASK, env: { VARS_TEAM: MASK } });
    const oauth = await get("oauth-only");
    expect(JSON.parse(oauth.body)).toEqual({ type: "oauth" });
    for (const t of ["acc-1", "ref-1"]) expect(oauth.body).not.toContain(t);
  });

  it("#E44 DELETE removes the entry; the next list reports not set up", async () => {
    await setup(["K6"], { vars: { type: "api_key", key: "k1", env: { VARS_TEAM: "a", VARS_TIER: "r" } } });
    expect((await entry("vars"))?.setUp).toBe(true);
    expect((await del("vars")).statusCode).toBe(200);
    expect(stored().vars).toBeUndefined();
    expect((await entry("vars"))?.setUp).toBe(false);
  });
});

describe("setup sync (#E14)", () => {
  it("PUT and DELETE run the coordinator for the id, then a follow-up notify even when nothing changed", async () => {
    const notifyBridges = vi.fn();
    const refreshProvider = vi.fn(async () => ({ changed: false, errors: new Map(), retried: [] }));
    await setup(["K6"], undefined, { notifyBridges, refreshProvider });
    expect((await put("vars", { key: "k1" })).statusCode).toBe(200);
    expect(refreshProvider).toHaveBeenLastCalledWith("vars", "credential");
    await vi.waitFor(() => expect(notifyBridges).toHaveBeenCalledTimes(2));
    expect((await del("vars")).statusCode).toBe(200);
    expect(refreshProvider).toHaveBeenCalledTimes(2);
    expect(refreshProvider).toHaveBeenLastCalledWith("vars", "credential");
    await vi.waitFor(() => expect(notifyBridges).toHaveBeenCalledTimes(4));
  });
});

describe("credential write faults", () => {
  it("#X1 a refresh that never settles: the answer is bounded (availabilityWaitMs), stored, refresh without network", async () => {
    // The bound is injected (production default 5 s); the refresh never settles, so an unbounded wait
    // would hang this request until the test times out.
    let real!: KindsHarness["runtime"];
    const refresh = vi.fn(() => new Promise<never>(() => {}));
    await setup(["K6"], undefined, {
      availabilityWaitMs: 50,
      runtime: async () => ({ ...real, getProvider: (id: string) => real.getProvider(id), refresh }) as never,
    });
    real = h!.runtime;
    const res = await put("vars", { key: "k1" });
    expect(res.statusCode).toBe(200);
    expect(stored().vars).toEqual({ type: "api_key", key: "k1" });
    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({ allowNetwork: false, providers: ["vars"] }));
  });

  it("#X2 the owner changes after the gate, before the write → error; auth.json unchanged", async () => {
    await setup(["K6"]);
    const loader = h!.loader;
    let calls = 0;
    const flipped = {
      getGroups: () => loader.getGroups(),
      getStatus: () => loader.getStatus(),
      requestRun: (o: never) => loader.requestRun(o),
      getApplyStates: async (): Promise<PackageProviderApplyState[]> => {
        const states = await loader.getApplyStates();
        return ++calls === 1 ? [...states] : states.map((s) => ({ ...s, groupId: "npm:@other/pkg" }));
      },
    };
    await h!.close();
    h = await loadKinds(["K6"], { loader: flipped as never });
    const before = readAuthFile();
    const res = await put("vars", { key: "k1" });
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(readAuthFile()).toBe(before);
  });

  it("#X3 a storage failure answers a refusal body (not a generic 500 body); audit outcome write_failed", async () => {
    await setup(["K6"], { vars: { type: "api_key", key: "k1" } });
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    fs.chmodSync(path.dirname(authPath()), 0o500); // lock + atomic write both need the directory
    for (const res of [await put("vars", { key: "k2" }), await del("vars")]) {
      const body = JSON.parse(res.body);
      expect(body).toMatchObject({ code: expect.stringMatching(/^provider_auth\./), message: expect.any(String) });
      expect(res.body).not.toContain("Internal Server Error");
      expect(res.body).not.toContain("k1");
    }
    expect(lines.some((l) => /package_credential_write .*outcome=write_failed/.test(l))).toBe(true);
    expect(lines.some((l) => /package_credential_remove .*outcome=write_failed/.test(l))).toBe(true);
  });

  it("#X4 one audit line per call with event, provider, outcome and actor fields; never a value", async () => {
    await setup(["K6"]);
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    await put("vars", { key: "sk-never-log", env: { set: { VARS_TEAM: "team-never-log" } } });
    await put("vars", { env: { set: { PI_CODING_AGENT_DIR: "/never-log" } } });
    const audit = lines.filter((l) => l.startsWith("[provider-auth] package_credential_write"));
    expect(audit).toHaveLength(2);
    expect(audit[0]).toMatch(/provider=vars .*outcome=written .*actor=.* ip=/);
    expect(audit[1]).toMatch(/provider=vars .*outcome=invalid .*actor=.* ip=/);
    const all = lines.join("\n");
    for (const v of ["sk-never-log", "team-never-log", "/never-log"]) expect(all).not.toContain(v);
  });
});
