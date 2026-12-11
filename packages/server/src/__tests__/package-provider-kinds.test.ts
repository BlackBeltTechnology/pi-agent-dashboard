/**
 * GET /api/package-providers per registration kind (test-plan K1–K19): inputs, set-up state and the
 * API-key method form, on the REAL pi runtime (fake package loader → InternalRegistry → pi ModelRuntime).
 * Exemplar: package-providers-routes.test.ts.
 *
 * See change: package-provider-setup (test-plan #E2–#E18, #E52).
 */
import type { PackageProviderEntry, PackageProvidersResponse } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KindId } from "../test-support/fake-provider-registrations.js";
import { clearAuth, type KindsHarness, loadKinds, seedAuth } from "../test-support/package-provider-kinds.js";

/** Every variable the fake kinds reference: cleared per test so an inherited value cannot mark one set. */
const ENV_NAMES = [
  "KIND_SET_KEY", "KIND_ENV_KEY", "VARS_KEY", "VARS_TEAM", "VARS_TIER", "TMPL_KEY", "TMPL_T", "OAUTH_ORG", "OK_KEY",
  "MEDIA_KEY", "RF_KEY", "RF_TIER", "OPENAI_KIND_KEY", "FOO_API_KEY", "LATE_KEY",
];
let saved: Record<string, string | undefined>;
let h: KindsHarness | undefined;

beforeEach(() => {
  saved = Object.fromEntries(ENV_NAMES.map((n) => [n, process.env[n]]));
  for (const n of ENV_NAMES) delete process.env[n];
  clearAuth();
});
afterEach(async () => {
  await h?.close();
  h = undefined;
  for (const [n, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[n];
    else process.env[n] = v;
  }
  clearAuth();
});

async function list(kinds: KindId[]): Promise<{ body: PackageProvidersResponse; raw: string; byId: Record<string, PackageProviderEntry> }> {
  h ??= await loadKinds(kinds);
  const res = await h.app.inject({ method: "GET", url: "/api/package-providers" });
  expect(res.statusCode).toBe(200);
  const body = JSON.parse(res.body) as PackageProvidersResponse;
  return { body, raw: res.body, byId: Object.fromEntries(body.providers.map((p) => [p.id, p])) };
}

const keyForm = [{ kind: "api_key", name: "API key", form: "key" }];

describe("package provider kinds (real pi runtime)", () => {
  it("#E2 K1 literal key: set by the package, no inputs, set up, pi-built key method, key never in the body", async () => {
    const { byId, raw } = await list(["K1"]);
    expect(byId["lit-key"]).toMatchObject({ keySource: "set by the package", inputs: [], setUp: true, authMethods: keyForm });
    expect(raw).not.toContain("sk-lit-000");
  });

  it("#E3 K2 unset $NAME key: one unset key input, not set up", async () => {
    const { byId } = await list(["K2"]);
    expect(byId["env-key"]).toMatchObject({
      inputs: [{ name: "KIND_ENV_KEY", from: "key", set: false, reserved: false }],
      setUp: false,
      authMethods: keyForm,
    });
  });

  it("#E4 K3 host variable set: input set, set up", async () => {
    process.env.KIND_SET_KEY = "v";
    const { byId, raw } = await list(["K3"]);
    expect(byId["env-key-set"].inputs).toEqual([{ name: "KIND_SET_KEY", from: "key", set: true, reserved: false }]);
    expect(byId["env-key-set"].setUp).toBe(true);
    expect(raw).not.toContain('"v"');
  });

  it("#E5 K4 command key: command_value warning, no methods / inputs / set-up state", async () => {
    const { byId } = await list(["K4"]);
    const e = byId["cmd-key"];
    expect(e.warning).toMatchObject({ kind: "command_value" });
    expect(e.authMethods).toBeUndefined();
    expect(e.inputs).toBeUndefined();
    expect(e.setUp).toBeUndefined();
  });

  it("#E6 K5 escaped dollars are not variables", async () => {
    const { byId } = await list(["K5"]);
    expect(byId["esc-key"].inputs).toEqual([]);
  });

  it("#E7 K6 key + header + model header: each input with its place; literal header not an input; not set up", async () => {
    process.env.VARS_KEY = "k";
    const { byId } = await list(["K6"]);
    expect(byId.vars.inputs).toEqual([
      { name: "VARS_KEY", from: "key", set: true, reserved: false },
      { name: "VARS_TEAM", from: "header", set: false, reserved: false },
      { name: "VARS_TIER", from: "modelHeader", set: false, reserved: false },
    ]);
    expect(byId.vars.setUp).toBe(false);
  });

  it("#E8 K6 every variable stored with the key: all inputs set, set up", async () => {
    seedAuth({ vars: { type: "api_key", key: "k", env: { VARS_TEAM: "t", VARS_TIER: "r" } } });
    const { byId, raw } = await list(["K6"]);
    expect(byId.vars.inputs?.every((i) => i.set)).toBe(true);
    expect(byId.vars.setUp).toBe(true);
    expect(raw).not.toMatch(/"(t|r|k)"/);
  });

  it("#E9 K7 template: key and header variables", async () => {
    const { byId } = await list(["K7"]);
    expect(byId.tmpl.inputs?.map((i) => [i.name, i.from])).toEqual([
      ["TMPL_KEY", "key"],
      ["TMPL_T", "header"],
    ]);
  });

  it("#E10 K8 OAuth-only: oauth method only, header input, not set up", async () => {
    const { byId } = await list(["K8"]);
    expect(byId["oauth-only"].authMethods).toEqual([{ kind: "oauth", name: "Oauth Only" }]);
    expect(byId["oauth-only"].inputs).toEqual([{ name: "OAUTH_ORG", from: "header", set: false, reserved: false }]);
    expect(byId["oauth-only"].setUp).toBe(false);
  });

  it("#E11 K9 OAuth + key: oauth then the pi-built key method", async () => {
    const { byId } = await list(["K9"]);
    expect(byId["oauth-key"].authMethods).toEqual([{ kind: "oauth", name: "OAuth Key" }, ...keyForm]);
  });

  it("#E12 K10 native login asking its own questions: api_key form prompts", async () => {
    const { byId } = await list(["K10"]);
    expect(byId["native-prompts"].authMethods).toEqual([{ kind: "api_key", name: "API key", form: "prompts" }]);
  });

  it("#E13 K11 native without a login: no api_key method, not set up", async () => {
    const { byId } = await list(["K11"]);
    expect(byId["native-ambient"].authMethods).toBeUndefined();
    expect(byId["native-ambient"].setUp).toBe(false);
  });

  it("#E14 K13 media with its key set: chat, image and classifier models listed; set up", async () => {
    process.env.MEDIA_KEY = "m";
    const { byId } = await list(["K13"]);
    expect(byId.media.warning).toBeUndefined();
    expect(byId.media.models.map((m) => m.id)).toEqual(["media-chat", "media-image", "media-classifier"]);
    expect(byId.media.setUp).toBe(true);
  });

  it("#E15 K15 built-in name: name_taken, none of the built-in's methods / inputs / state", async () => {
    const { byId } = await list(["K15"]);
    const e = byId.openai;
    expect(e.warning).toMatchObject({ kind: "name_taken" });
    expect(e.authMethods).toBeUndefined();
    expect(e.inputs).toBeUndefined();
    expect(e.setUp).toBeUndefined();
  });

  it("#E23 K16 the list shows the base URL without credentials or query (same rule as the registration view)", async () => {
    const { byId, raw } = await list(["K16"]);
    expect(byId.leaky.baseUrl).toBe("https://api.leaky.example/v1");
    for (const leak of ["pw@", "key=abc", "sk-leak-1", "s3cr3t"]) expect(raw).not.toContain(leak);
  });

  it("#E16 K17 bare: pi-built key method, no inputs, not set up", async () => {
    const { byId } = await list(["K17"]);
    expect(byId.bare).toMatchObject({ authMethods: keyForm, inputs: [], setUp: false });
  });

  it("#E17 K18 id ending in -api: its own entry with oauth + key methods", async () => {
    const { byId } = await list(["K18"]);
    expect(byId["foo-api"].authMethods).toEqual([{ kind: "oauth", name: "Foo" }, ...keyForm]);
  });

  it("#E18 K14 refreshed models: inputs are those of the registration as loaded", async () => {
    process.env.RF_KEY = "rf"; // pi refreshes only a provider whose auth resolves
    const before = (await list(["K14"])).byId.refreshing;
    await h!.loader.requestRun({ trigger: "refresh", refresh: true });
    const after = (await list(["K14"])).byId.refreshing;
    expect(after.models.map((m) => m.id)).toEqual(["rf-2", "rf-3"]);
    expect(after.inputs).toEqual(before.inputs);
    expect(after.inputs?.map((i) => i.name)).toEqual(["RF_KEY", "RF_TIER"]);
  });

  it("#E52 K19 late registration appears with inputs / set-up state; a later run without it removes it", async () => {
    await list(["K19"]);
    await vi.waitFor(async () => {
      const { byId } = await list(["K19"]);
      expect(byId.late).toMatchObject({ inputs: [{ name: "LATE_KEY", from: "key", set: false }], setUp: false });
    });
    h!.world.packages[0].factory = () => {};
    await h!.loader.requestRun({ trigger: "refresh" });
    const { byId } = await list(["K19"]);
    expect(byId.late).toBeUndefined();
  });
});
