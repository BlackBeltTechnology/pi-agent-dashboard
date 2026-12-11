/**
 * GET /api/package-providers/:id/registration — allowlisted, masked view of a package registration, on
 * the real pi runtime. Exemplar: package-providers-routes.test.ts.
 *
 * See change: package-provider-setup (D5; test-plan #E21–#E27).
 */
import { ENV_MASK_MARKER as MASK } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { KindId } from "../test-support/fake-provider-registrations.js";
import { clearAuth, type KindsHarness, loadKinds } from "../test-support/package-provider-kinds.js";

let h: KindsHarness | undefined;
beforeEach(() => clearAuth());
afterEach(async () => {
  await h?.close();
  h = undefined;
});

async function registration(kinds: KindId[], id: string) {
  h ??= await loadKinds(kinds);
  const res = await h.app.inject({ method: "GET", url: `/api/package-providers/${id}/registration` });
  return { status: res.statusCode, raw: res.body, body: res.statusCode === 200 ? JSON.parse(res.body) : undefined };
}

describe("GET /api/package-providers/:id/registration", () => {
  it("#E21 K6: references shown as given, literal header masked, model header reference shown", async () => {
    const { status, body } = await registration(["K6"], "vars");
    expect(status).toBe(200);
    expect(body.apiKey).toBe("$VARS_KEY");
    expect(body.headers).toEqual({ "X-Team": "$VARS_TEAM", "X-Client": MASK });
    expect(body.models[0]).toMatchObject({ id: "m1", headers: { "X-Tier": "${VARS_TIER}" } });
  });

  it("#E22 K7: a template mixing a literal and a reference is masked", async () => {
    const { body, raw } = await registration(["K7"], "tmpl");
    expect(body.headers.Authorization).toBe(MASK);
    expect(raw).not.toContain("sk-x-");
  });

  it("#E23 K16: no URL credentials / query, no literal key, no unknown field", async () => {
    const { body, raw } = await registration(["K16"], "leaky");
    for (const leak of ["pw", "abc", "sk-leak-1", "secretThing", "s3cr3t"]) expect(raw).not.toContain(leak);
    expect(body.baseUrl).toBe("https://api.leaky.example/v1");
    expect(body.apiKey).toBe(MASK);
  });

  it("#E23 URL credentials the strip cannot delimit (raw '/', '?', '#') mask the whole URL", async () => {
    const { registerPackageProvidersRoutes } = await import("../routes/package-providers-routes.js");
    const Fastify = (await import("fastify")).default;
    const OWNER = "npm:@acme/slash";
    const app = Fastify();
    registerPackageProvidersRoutes(app, {
      loader: {
        getGroups: () => [{
          groupId: OWNER,
          label: OWNER,
          registrations: [
            { name: "slash", config: { baseUrl: "https://u:p/w@api.x.example/v1" } },
            { name: "query", config: { baseUrl: "https://user:pa?ss@host.example/v1" } },
            { name: "hash", config: { baseUrl: "https://user:pa#ss@host.example/v1" } },
          ],
        }],
        getStatus: () => ({ state: "ready", failures: [], skipped: [], timedOut: [] }),
        getApplyStates: async () => ["slash", "query", "hash"].map((name) => ({ name, groupId: OWNER, applied: true })),
        requestRun: async () => {},
      },
      readAuth: () => ({}),
      runtime: async () => undefined,
    });
    for (const [id, leak] of [["slash", "p/w"], ["query", "pa"], ["hash", "pa"]]) {
      const res = await app.inject({ method: "GET", url: `/api/package-providers/${id}/registration` });
      expect(res.body, id).not.toContain(leak);
      expect(JSON.parse(res.body).baseUrl, id).toBe(MASK);
    }
    await app.close();
  });

  it("#E24 K4 command key (not applied on the server) → 404", async () => {
    expect((await registration(["K4"], "cmd-key")).status).toBe(404);
  });

  it("#E25 K8, K13, K14: function fields are ƒ", async () => {
    const kinds: KindId[] = ["K8", "K13", "K14"];
    const oauth = await registration(kinds, "oauth-only");
    expect(oauth.body.oauth).toMatchObject({ login: "ƒ", refreshToken: "ƒ", getApiKey: "ƒ" });
    expect(oauth.raw).not.toContain("onSelect");
    const media = await registration(kinds, "media");
    expect(media.body.images).toEqual({ "openai-completions": "ƒ" });
    expect(media.body.classifiers).toEqual({ "openai-completions": "ƒ" });
    const refreshing = await registration(kinds, "refreshing");
    expect(refreshing.body.refreshModels).toBe("ƒ");
  });

  it("#E26 K10 native: id, name, base URL, api-key method with a login; no function body text", async () => {
    const { body, raw } = await registration(["K10"], "native-prompts");
    expect(body).toMatchObject({
      id: "native-prompts",
      name: "Native Prompts",
      baseUrl: "http://127.0.0.1:9/v1",
      auth: { apiKey: { name: "API key", login: true } },
      streamSimple: "ƒ",
    });
    expect(raw).not.toContain("prompt(");
    expect(raw).not.toContain("Server URL");
  });

  it("#E27 a built-in, a session-reported and a name_taken id → 404 each", async () => {
    const kinds: KindId[] = ["K15", "K1"];
    for (const id of ["anthropic", "session-llm", "openai"]) expect((await registration(kinds, id)).status, id).toBe(404);
    expect((await registration(kinds, "lit-key")).status).toBe(200);
  });
});
