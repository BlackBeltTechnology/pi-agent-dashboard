// E2E fixture extension: one provider per registration kind (package-provider-setup test plan, K1-K18 except
// K3 / K19, which need server env / timing control and stay L1-only). Ids carry a `kind-` prefix; K15 uses the
// built-in name `openai` so it is refused as name_taken. Dead base URL: nothing is ever called; logins never
// touch the network. Mirrors packages/server/src/test-support/fake-provider-registrations.ts.
// See change: package-provider-setup (D9).
const DEAD = "http://127.0.0.1:9/v1";

const chat = (id, extra = {}) => ({
  id,
  name: id,
  reasoning: false,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 32000,
  maxTokens: 4096,
  ...extra,
});

const legacy = (extra) => ({ baseUrl: DEAD, api: "openai-completions", models: [chat("m1")], ...extra });
const tokens = () => ({ access: "acc-tok", refresh: "ref-tok", expires: Date.now() + 3_600_000 });
const legacyOAuth = (name, login) => ({ name, login, refreshToken: async (c) => c, getApiKey: (c) => c.access });

const native = (id, name, apiKey) => ({
  id,
  name,
  baseUrl: DEAD,
  auth: { apiKey: { name: "API key", ...apiKey } },
  getModels: () => [{ ...chat(`${id}-m1`), api: "openai-completions", provider: id, baseUrl: DEAD }],
  streamSimple: () => {
    throw new Error("fake provider: no network");
  },
});

export default function (pi) {
  // K1 literal key
  pi.registerProvider("kind-lit-key", legacy({ apiKey: "sk-lit-000" }));
  // K2 unset $NAME key
  pi.registerProvider("kind-env-key", legacy({ apiKey: "$KIND_ENV_KEY" }));
  // K4 command key (sessions only)
  pi.registerProvider("kind-cmd-key", legacy({ apiKey: "!echo k" }));
  // K5 escapes
  pi.registerProvider("kind-esc-key", legacy({ apiKey: "$$literal", headers: { "X-Bang": "$!x" } }));
  // K6 key + header + model header
  pi.registerProvider(
    "kind-vars",
    legacy({
      apiKey: "$VARS_KEY",
      headers: { "X-Team": "$VARS_TEAM", "X-Client": "pi" },
      models: [chat("m1", { headers: { "X-Tier": "${VARS_TIER}" } })],
    }),
  );
  // K7 template
  pi.registerProvider("kind-tmpl", legacy({ apiKey: "$TMPL_KEY", headers: { Authorization: "Bearer sk-x-$TMPL_T" } }));
  // K8 OAuth-only: select region -> optional text -> progress -> tokens
  pi.registerProvider(
    "kind-oauth-only",
    legacy({
      headers: { "X-Org": "$OAUTH_ORG" },
      oauth: legacyOAuth("Oauth Only", async (cb) => {
        await cb.onSelect({ message: "Region", options: [{ id: "eu", label: "EU" }, { id: "us", label: "US" }] });
        await cb.onPrompt({ message: "Organisation", allowEmpty: true });
        cb.onProgress?.("Checking…");
        await new Promise((r) => setTimeout(r, 6000)); // longer than the client flow poll (2 s)
        return tokens();
      }),
    }),
  );
  // K9 OAuth + key
  pi.registerProvider(
    "kind-oauth-key",
    legacy({
      name: "OAuth Key",
      apiKey: "$OK_KEY",
      oauth: legacyOAuth("OAuth Key", async (cb) => {
        await cb.onPrompt({ message: "Server" });
        return tokens();
      }),
    }),
  );
  // K10 native login asking its own questions
  pi.registerProvider(
    native("kind-native-prompts", "Native Prompts", {
      login: async (i) => {
        const url = await i.prompt({ type: "text", message: "Server URL" });
        const key = await i.prompt({ type: "secret", message: "API key" });
        return { type: "api_key", key, env: { NP_URL: url } };
      },
      check: async (input) => (input.credential?.key ? { type: "api_key", source: "stored credential" } : undefined),
      resolve: async (input) =>
        input.credential?.key ? { auth: { apiKey: input.credential.key }, env: input.credential.env, source: "stored credential" } : undefined,
    }),
  );
  // K11 native without a login
  pi.registerProvider(native("kind-native-ambient", "Native Ambient", { check: async () => undefined, resolve: async () => undefined }));
  // K12 native env-only
  pi.registerProvider(
    native("kind-native-env-only", "Native Env Only", {
      login: async (i) => ({ type: "api_key", env: { NE_REGION: await i.prompt({ type: "text", message: "Region" }) } }),
      check: async (input) => (input.credential?.env?.NE_REGION ? { type: "api_key", source: "stored credential" } : undefined),
      resolve: async (input) => (input.credential?.env?.NE_REGION ? { auth: { apiKey: "ambient" }, source: "stored credential" } : undefined),
    }),
  );
  // K13 media
  pi.registerProvider(
    "kind-media",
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
  );
  // K14 refreshing
  pi.registerProvider(
    "kind-refreshing",
    legacy({ apiKey: "$RF_KEY", models: [chat("rf-1", { headers: { "X-Tier": "$RF_TIER" } })], refreshModels: async () => [chat("rf-2"), chat("rf-3")] }),
  );
  // K15 a built-in name -> name_taken
  pi.registerProvider("openai", legacy({ apiKey: "$OPENAI_KIND_KEY" }));
  // K16 leaky
  pi.registerProvider("kind-leaky", legacy({ baseUrl: "https://u:pw@api.leaky.example/v1?key=abc", apiKey: "sk-leak-1", secretThing: "s3cr3t" }));
  // K17 bare
  pi.registerProvider("kind-bare", legacy({}));
  // K18 id ending in -api
  pi.registerProvider("kind-foo-api", legacy({ apiKey: "$FOO_API_KEY", oauth: legacyOAuth("Foo", async () => tokens()) }));
}
