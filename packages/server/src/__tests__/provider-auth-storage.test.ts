import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ProviderInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardCredentialStore } from "../auth/dashboard-credential-store.js";
import { applyLegacyCredentialActions } from "../auth/pi-legacy-credentials.js";
import {
  _setRegistryRuntimeForTests,
  oauthRegistryReady,
  setOAuthRegistryRuntimeSource,
} from "../auth/provider-auth-registry.js";
import { getServerModelRuntime } from "../model-proxy/server-model-runtime.js";
import {
  _resetForTests as resetCatalogueCache,
  setCatalogueForSession,
} from "../package/provider-catalogue-cache.js";
import { readPiSettings } from "../pi-agent-settings.js";
import { createRealRuntime, registerCapturingProvider } from "./helpers/pi-models-fixture.js";

/**
 * The OAuth rows now come from the pi runtime's provider registry, so the
 * expectations are the RUNTIME's bundled OAuth providers — not a dashboard-maintained list.
 * See change: delegate-provider-oauth-to-pi-ai (D1), update-pi-core-1-0-adopt-apis
 * (pi 1.0.0 adds `openai`), update-pi-core-1-11-adopt-apis (`google-ai-ultra`).
 */
const REGISTRY_OAUTH_IDS = [
  "anthropic",
  "github-copilot",
  "google-ai-ultra",
  "kimi-coding",
  "meta",
  "openai",
  "openai-codex",
  "openrouter",
  "radius",
  "xai",
];

// API-key rows are derived from the bridge-pushed catalogue cache.
// See change: replace-hardcoded-provider-lists.
const FIXTURE_CATALOGUE: ProviderInfo[] = [
  { id: "anthropic", displayName: "Anthropic", hasOAuth: true, configured: false },
  // pi 1.0.0: `openai` also has an OAuth login (ChatGPT), so its API-key row
  // is the `openai-api` twin. See change: update-pi-core-1-0-adopt-apis.
  { id: "openai", displayName: "OpenAI", hasOAuth: true, configured: false },
  { id: "deepseek", displayName: "DeepSeek", hasOAuth: false, configured: false },
  { id: "groq", displayName: "Groq", hasOAuth: false, configured: false },
  { id: "zai", displayName: "Z.ai", hasOAuth: false, configured: false },
];

describe("provider-auth-storage", () => {
  const authDir = path.join(os.homedir(), ".pi", "agent");
  const authPath = path.join(authDir, "auth.json");
  let originalContent: string | null = null;

  beforeEach(async () => {
    // The registry reads the server's single runtime, wired at boot by server.ts.
    // See change: collapse-model-proxy-onto-modelruntime (D6).
    setOAuthRegistryRuntimeSource(getServerModelRuntime);
    await oauthRegistryReady();
    try {
      originalContent = fs.readFileSync(authPath, "utf-8");
    } catch {
      originalContent = null;
    }
    setCatalogueForSession("test-session", FIXTURE_CATALOGUE);
  });

  afterEach(() => {
    if (originalContent !== null) {
      fs.writeFileSync(authPath, originalContent);
    }
    resetCatalogueCache();
  });

  it("readAuthJson returns empty object when file does not exist", async () => {
    const { readAuthJson } = await import("../auth/provider-auth-storage.js");
    const result = readAuthJson();
    expect(typeof result).toBe("object");
  });

  it("writeCredential and readAuthJson roundtrip", async () => {
    const { writeCredential, readAuthJson } = await import("../auth/provider-auth-storage.js");
    const cred = { type: "api_key" as const, key: "test-key-123" };
    await writeCredential("test-provider", cred);
    const data = readAuthJson();
    expect(data["test-provider"]).toEqual(cred);
    const { removeCredential } = await import("../auth/provider-auth-storage.js");
    await removeCredential("test-provider");
  });

  it("removeCredential removes the entry", async () => {
    const { writeCredential, removeCredential, readAuthJson } = await import("../auth/provider-auth-storage.js");
    await writeCredential("test-remove", { type: "api_key" as const, key: "x" });
    await removeCredential("test-remove");
    const data = readAuthJson();
    expect(data["test-remove"]).toBeUndefined();
  });

  it("removeCredential calls onRemoved exactly once, and only when a stored credential was deleted (B18)", async () => {
    const { writeCredential, removeCredential } = await import("../auth/provider-auth-storage.js");
    await writeCredential("test-on-removed", { type: "api_key" as const, key: "x" });
    const hits: string[] = [];
    await removeCredential("test-on-removed", undefined, { onRemoved: () => hits.push("first") });
    await removeCredential("test-on-removed", undefined, { onRemoved: () => hits.push("second") });
    expect(hits).toEqual(["first"]);
  });

  // pi removed google-gemini-cli + google-antigravity as built-in providers.
  // See change: adopt-pi-071-072-073-features. The SET is now whatever the
  // resolved pi runtime bundles (change: delegate-provider-oauth-to-pi-ai).
  it("getAuthStatus includes every OAuth provider the runtime bundles", async () => {
    const { getAuthStatus } = await import("../auth/provider-auth-storage.js");
    const statuses = await getAuthStatus();
    const oauthIds = statuses.filter((s) => s.flowType !== "api_key").map((s) => s.id);
    expect([...oauthIds].sort()).toEqual([...REGISTRY_OAUTH_IDS]);
    expect(oauthIds).toContain("radius");
    expect(oauthIds).not.toContain("google-gemini-cli");
    expect(oauthIds).not.toContain("google-antigravity");
  });

  it("getAuthStatus includes zai from the bridge-pushed catalogue with flowType api_key", async () => {
    const { getAuthStatus } = await import("../auth/provider-auth-storage.js");
    const statuses = await getAuthStatus();
    const zai = statuses.find((s) => s.id === "zai");
    expect(zai).toBeDefined();
    expect(zai!.name).toBe("Z.ai");
    expect(zai!.flowType).toBe("api_key");
  });

  it("OAuth/api-key collision uses '<id>-api' suffix for API-key row", async () => {
    const { getAuthStatus } = await import("../auth/provider-auth-storage.js");
    const statuses = await getAuthStatus();
    expect(statuses.find((s) => s.id === "anthropic" && s.flowType === "auth_code")).toBeDefined();
    expect(statuses.find((s) => s.id === "anthropic-api" && s.flowType === "api_key")).toBeDefined();
  });

  it("masking shows first 5 + ... + last 3 for keys >= 12 chars", async () => {
    const { writeCredential, getAuthStatus, removeCredential } = await import("../auth/provider-auth-storage.js");
    await writeCredential("openai", { type: "api_key", key: "sk-abc123xyz789" });
    try {
      const statuses = await getAuthStatus();
      const openai = statuses.find((s) => s.id === "openai-api");
      expect(openai!.maskedKey).toBe("sk-ab...789");
    } finally {
      await removeCredential("openai");
    }
  });

  it("masking returns **** for keys < 12 chars", async () => {
    const { writeCredential, getAuthStatus, removeCredential } = await import("../auth/provider-auth-storage.js");
    await writeCredential("openai", { type: "api_key", key: "shortkey" });
    try {
      const statuses = await getAuthStatus();
      const openai = statuses.find((s) => s.id === "openai-api");
      expect(openai!.maskedKey).toBe("****");
    } finally {
      await removeCredential("openai");
    }
  });

  // A stored api-key credential counts whatever it holds (key, env, both or
  // neither); an empty key still shows no maskedKey. See change: add-provider-env-config (D5).
  it("empty key string is a stored credential with no maskedKey", async () => {
    const { writeCredential, getAuthStatus, removeCredential } = await import("../auth/provider-auth-storage.js");
    await writeCredential("openai", { type: "api_key", key: "" });
    try {
      const statuses = await getAuthStatus();
      const openai = statuses.find((s) => s.id === "openai-api");
      expect(openai!.authenticated).toBe(true);
      expect(openai!.source).toBe("stored");
      expect(openai!.maskedKey).toBeUndefined();
    } finally {
      await removeCredential("openai");
    }
  });

  it("empty catalogue + no runtime fallback + no OAuth credentials → only OAuth handler rows present", async () => {
    resetCatalogueCache();
    // No bridge catalogue AND no retained runtime: nothing derives api-key rows.
    // (With the runtime retained, the fallback supplies them — see
    // provider-auth-first-run.test.ts.) See change: fix-provider-catalogue-first-run.
    _setRegistryRuntimeForTests(null);
    const { getAuthStatus } = await import("../auth/provider-auth-storage.js");
    const statuses = await getAuthStatus();
    expect(statuses.filter((s) => s.flowType === "api_key")).toHaveLength(0);
    expect(statuses.filter((s) => s.flowType !== "api_key")).toHaveLength(
      REGISTRY_OAUTH_IDS.length,
    );
  });

  it("resolveAuthJsonKey strips '-api' suffix for OAuth-collision ids", async () => {
    const { resolveAuthJsonKey } = await import("../auth/provider-auth-storage.js");
    expect(resolveAuthJsonKey("anthropic-api")).toBe("anthropic");
    expect(resolveAuthJsonKey("anthropic")).toBe("anthropic");
    expect(resolveAuthJsonKey("openai")).toBe("openai");
    expect(resolveAuthJsonKey("openai-api")).toBe("openai"); // 1.0.0 OAuth twin
    expect(resolveAuthJsonKey("unknown-api")).toBe("unknown-api"); // bare passthrough; "unknown" not in OAuth set
  });
});

/**
 * The model runtime's credential store over auth.json (test-plan #E11, #X11).
 * See change: collapse-model-proxy-onto-modelruntime (D1).
 */
describe("DashboardCredentialStore over auth.json", () => {
  const authDir = path.join(os.homedir(), ".pi", "agent");
  const authPath = path.join(authDir, "auth.json");

  beforeEach(() => {
    fs.mkdirSync(authDir, { recursive: true });
    fs.rmSync(authPath, { force: true });
  });

  afterEach(() => {
    delete process.env.E11_ACME_KEY;
  });

  it("E11: read returns a stored api_key credential and the upstream request carries it, not the env key", async () => {
    fs.writeFileSync(authPath, JSON.stringify({ acme: { type: "api_key", key: "sk-stored" } }), { mode: 0o600 });
    process.env.E11_ACME_KEY = "sk-env";

    const store = new DashboardCredentialStore();
    await expect(store.read("acme")).resolves.toEqual({ type: "api_key", key: "sk-stored" });

    const runtime = await createRealRuntime();
    // The configured key names an env var; the STORED credential owns the provider.
    const captured = registerCapturingProvider(runtime, "acme", { apiKey: "E11_ACME_KEY" });
    const model = runtime.getModels("acme")[0];
    for await (const _event of runtime.streamSimple(model, { messages: [{ role: "user", content: "hi", timestamp: 0 }] })) {
      // drain
    }
    expect(captured).toHaveLength(1);
    expect(captured[0].options.apiKey).toBe("sk-stored");
  });

  it("X11: delete never creates an absent auth.json", async () => {
    const store = new DashboardCredentialStore();
    await store.delete("anthropic");
    expect(fs.existsSync(authPath)).toBe(false);
  });

  it("X11: delete removes the stored credential and keeps the others", async () => {
    fs.writeFileSync(
      authPath,
      JSON.stringify({ anthropic: { type: "api_key", key: "a" }, openai: { type: "api_key", key: "o" } }),
      { mode: 0o600 },
    );
    const store = new DashboardCredentialStore();
    await store.delete("anthropic");
    expect(JSON.parse(fs.readFileSync(authPath, "utf-8"))).toEqual({ openai: { type: "api_key", key: "o" } });
  });
});

/**
 * B18 — system writers are attributed (test-plan AE32). No request exists, so
 * the audit line carries `actor=system` and no `ip=`.
 * See change: harden-auth-credentials (D2).
 */
describe("AE32 — system credential writers are attributed", () => {
  const authDir = path.join(os.homedir(), ".pi", "agent");
  const authPath = path.join(authDir, "auth.json");
  let agentDir: string;
  let captured: string[];

  beforeEach(() => {
    fs.mkdirSync(authDir, { recursive: true });
    fs.rmSync(authPath, { force: true });
    agentDir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-ae32-"));
    captured = [];
    for (const m of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
        captured.push(args.map(String).join(" "));
      });
    }
  });

  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(agentDir, { recursive: true, force: true });
    fs.rmSync(authPath, { force: true });
  });

  it("AE32: legacy migration and an OAuth refresh write each emit one `actor=system` line without ip= or secrets", async () => {
    const LEGACY_KEY = "sk-ant-LEGACY-CANARY-0123456789abcdef";
    fs.writeFileSync(path.join(agentDir, "settings.json"), JSON.stringify({ anthropicApiKey: LEGACY_KEY }));
    const deps = { agentDirEnv: agentDir };
    const moved = await applyLegacyCredentialActions(
      [{ key: "anthropicApiKey", action: "move" }],
      readPiSettings(deps).etag,
      deps,
    );
    expect(moved.ok).toBe(true);
    const migrated = captured.filter((l) => l.startsWith("[provider-auth]") && l.includes("actor=system"));
    expect(migrated).toEqual(["[provider-auth] legacy_migrated provider=anthropic actor=system"]);

    captured.length = 0;
    const REFRESH = "refresh-CANARY-REFRESH";
    const ACCESS = "access-CANARY-NEW";
    fs.writeFileSync(
      authPath,
      JSON.stringify({ openrouter: { type: "oauth", access: "old", refresh: "r0", expires: Date.now() - 1000 } }),
      { mode: 0o600 },
    );
    const store = new DashboardCredentialStore();
    await store.modify("openrouter", async (cur) => ({
      ...(cur as object),
      type: "oauth",
      access: ACCESS,
      refresh: REFRESH,
      expires: Date.now() + 3_600_000,
    }) as never);
    const refreshed = captured.filter((l) => l.startsWith("[provider-auth]") && l.includes("actor=system"));
    expect(refreshed).toEqual(["[provider-auth] oauth_refreshed provider=openrouter actor=system"]);

    for (const line of [...migrated, ...refreshed]) expect(line).not.toContain("ip=");
    const all = captured.join("\n");
    for (const secret of [LEGACY_KEY, REFRESH, ACCESS]) expect(all).not.toContain(secret);

    captured.length = 0;
    await store.delete("openrouter");
    expect(captured.filter((l) => l.includes("actor=system"))).toEqual([
      "[provider-auth] removed provider=openrouter actor=system",
    ]);
  });
});
