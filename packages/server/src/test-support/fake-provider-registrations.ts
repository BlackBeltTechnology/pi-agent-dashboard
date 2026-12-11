/**
 * One fake package provider registration per kind (test-plan.md "Fake registration kinds", K1–K19),
 * fed through `fake-pi-extensions.ts` into the REAL pi runtime by the L1 tests. Dead base URLs: nothing
 * is ever called. The e2e package `tests/e2e/fixtures/pi-provider-kinds/` registers the same kinds
 * (ids prefixed `kind-`).
 *
 * See change: package-provider-setup (D9).
 */
import type { FakePiApi } from "./fake-pi-extensions.js";

export type KindId =
  | "K1" | "K2" | "K3" | "K4" | "K5" | "K6" | "K7" | "K8" | "K9" | "K10"
  | "K11" | "K12" | "K13" | "K14" | "K15" | "K16" | "K17" | "K18" | "K19";

const DEAD = "http://127.0.0.1:9/v1";

const chat = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  reasoning: false,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 32000,
  maxTokens: 4096,
  ...extra,
});

const legacy = (extra: Record<string, unknown>) => ({ baseUrl: DEAD, api: "openai-completions", models: [chat("m1")], ...extra });

type Interaction = { prompt(p: Record<string, unknown>): Promise<string>; notify?(e: Record<string, unknown>): void };
type LegacyCallbacks = {
  onPrompt(p: Record<string, unknown>): Promise<string>;
  onSelect(p: Record<string, unknown>): Promise<string>;
  onProgress?(message: string): void;
};

const tokens = () => ({ access: "acc-tok", refresh: "ref-tok", expires: Date.now() + 3_600_000 });

/** Answers K8's login received, in order (tests read it; reset it per test). */
export const oauthOnlyAnswers: string[] = [];

/** K8 login: select region → optional text "Organisation" → progress "Checking…" → tokens (no network). */
async function oauthOnlyLogin(cb: LegacyCallbacks) {
  oauthOnlyAnswers.push(await cb.onSelect({ message: "Region", options: [{ id: "eu", label: "EU" }, { id: "us", label: "US" }] }));
  oauthOnlyAnswers.push(await cb.onPrompt({ message: "Organisation", allowEmpty: true }));
  cb.onProgress?.("Checking…");
  return tokens();
}

const legacyOAuth = (name: string, login: (cb: LegacyCallbacks) => Promise<unknown>) => ({
  name,
  login,
  refreshToken: async (c: unknown) => c,
  getApiKey: (c: { access: string }) => c.access,
});

/** A complete native provider (pi `Provider`) — `auth` per kind. */
const native = (id: string, name: string, apiKey: Record<string, unknown>) => ({
  id,
  name,
  baseUrl: DEAD,
  auth: { apiKey: { name: "API key", ...apiKey } },
  getModels: () => [{ ...chat(`${id}-m1`), api: "openai-completions", provider: id, baseUrl: DEAD }],
  streamSimple: () => {
    throw new Error("fake provider: no network");
  },
});

/** Registers kind `kind` under `id` (default: the test-plan fixture id). */
export const KINDS: Record<KindId, { id: string; register(api: FakePiApi, id?: string): void }> = {
  K1: { id: "lit-key", register: (api, id = "lit-key") => api.registerProvider(id, legacy({ apiKey: "sk-lit-000" })) },
  K2: { id: "env-key", register: (api, id = "env-key") => api.registerProvider(id, legacy({ apiKey: "$KIND_ENV_KEY" })) },
  K3: { id: "env-key-set", register: (api, id = "env-key-set") => api.registerProvider(id, legacy({ apiKey: "${KIND_SET_KEY}" })) },
  K4: { id: "cmd-key", register: (api, id = "cmd-key") => api.registerProvider(id, legacy({ apiKey: "!echo k" })) },
  K5: {
    id: "esc-key",
    register: (api, id = "esc-key") => api.registerProvider(id, legacy({ apiKey: "$$literal", headers: { "X-Bang": "$!x" } })),
  },
  K6: {
    id: "vars",
    register: (api, id = "vars") =>
      api.registerProvider(
        id,
        legacy({
          apiKey: "$VARS_KEY",
          headers: { "X-Team": "$VARS_TEAM", "X-Client": "pi" },
          models: [chat("m1", { headers: { "X-Tier": "${VARS_TIER}" } })],
        }),
      ),
  },
  K7: {
    id: "tmpl",
    register: (api, id = "tmpl") =>
      api.registerProvider(id, legacy({ apiKey: "$TMPL_KEY", headers: { Authorization: "Bearer sk-x-$TMPL_T" } })),
  },
  K8: {
    id: "oauth-only",
    register: (api, id = "oauth-only") =>
      api.registerProvider(id, legacy({ headers: { "X-Org": "$OAUTH_ORG" }, oauth: legacyOAuth("Oauth Only", oauthOnlyLogin) })),
  },
  K9: {
    id: "oauth-key",
    register: (api, id = "oauth-key") =>
      api.registerProvider(
        id,
        legacy({
          name: "OAuth Key",
          apiKey: "$OK_KEY",
          oauth: legacyOAuth("OAuth Key", async (cb) => {
            await cb.onPrompt({ message: "Server" });
            return tokens();
          }),
        }),
      ),
  },
  K10: {
    id: "native-prompts",
    register: (api, id = "native-prompts") =>
      api.registerProvider(
        native(id, "Native Prompts", {
          login: async (i: Interaction) => {
            const url = await i.prompt({ type: "text", message: "Server URL" });
            const key = await i.prompt({ type: "secret", message: "API key" });
            return { type: "api_key", key, env: { NP_URL: url } };
          },
          check: async (input: { credential?: { key?: string } }) =>
            input.credential?.key ? { type: "api_key", source: "stored credential" } : undefined,
          resolve: async (input: { credential?: { key?: string; env?: Record<string, string> } }) =>
            input.credential?.key ? { auth: { apiKey: input.credential.key }, env: input.credential.env, source: "stored credential" } : undefined,
        }),
      ),
  },
  K11: {
    id: "native-ambient",
    register: (api, id = "native-ambient") =>
      api.registerProvider(native(id, "Native Ambient", { check: async () => undefined, resolve: async () => undefined })),
  },
  K12: {
    id: "native-env-only",
    register: (api, id = "native-env-only") =>
      api.registerProvider(
        native(id, "Native Env Only", {
          login: async (i: Interaction) => ({ type: "api_key", env: { NE_REGION: await i.prompt({ type: "text", message: "Region" }) } }),
          check: async (input: { credential?: { env?: Record<string, string> } }) =>
            input.credential?.env?.NE_REGION ? { type: "api_key", source: "stored credential" } : undefined,
          resolve: async (input: { credential?: { env?: Record<string, string> } }) =>
            input.credential?.env?.NE_REGION ? { auth: { apiKey: "ambient" }, source: "stored credential" } : undefined,
        }),
      ),
  },
  K13: {
    id: "media",
    register: (api, id = "media") =>
      api.registerProvider(
        id,
        legacy({
          apiKey: "$MEDIA_KEY",
          models: [
            chat("media-chat"),
            { id: "media-image", name: "Media Image", type: "image", api: "openai-completions", input: ["text"], output: ["image"] },
            { id: "media-classifier", name: "Media Classifier", type: "classifier", api: "openai-completions", input: ["text"] },
          ],
          images: { "openai-completions": async () => ({}) },
          classifiers: { "openai-completions": async () => ({}) },
        }),
      ),
  },
  K14: {
    id: "refreshing",
    register: (api, id = "refreshing") =>
      api.registerProvider(
        id,
        legacy({
          apiKey: "$RF_KEY",
          models: [chat("rf-1", { headers: { "X-Tier": "$RF_TIER" } })],
          refreshModels: async () => [chat("rf-2"), chat("rf-3")],
        }),
      ),
  },
  K15: { id: "openai", register: (api, id = "openai") => api.registerProvider(id, legacy({ apiKey: "$OPENAI_KIND_KEY" })) },
  K16: {
    id: "leaky",
    register: (api, id = "leaky") =>
      api.registerProvider(id, legacy({ baseUrl: "https://u:pw@api.leaky.example/v1?key=abc", apiKey: "sk-leak-1", secretThing: "s3cr3t" })),
  },
  K17: { id: "bare", register: (api, id = "bare") => api.registerProvider(id, legacy({})) },
  K18: {
    id: "foo-api",
    register: (api, id = "foo-api") =>
      api.registerProvider(
        id,
        legacy({
          apiKey: "$FOO_API_KEY",
          oauth: legacyOAuth("Foo", async () => tokens()),
        }),
      ),
  },
  K19: {
    id: "late",
    register: (api, id = "late") => {
      setTimeout(() => api.registerProvider(id, legacy({ apiKey: "$LATE_KEY" })), 100);
    },
  },
};
