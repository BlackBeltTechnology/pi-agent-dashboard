/**
 * Consolidated vault tiny satellite tests (merged from 4 files).
 */
import { encodeEnvelope } from "../auth/credential-envelope.js";
import { _resetCredentialKeyForTests, getCredentialCodec, getCredentialKeyState, initCredentialKey } from "../auth/credential-key.js";
import { createLocalTrustContext } from "../auth/local-proof.js";
import { createNetworkGuard } from "../auth/localhost-guard.js";
import { _resetQuarantineDedupForTests } from "../auth/locked-json-file.js";
import { createBinding, isDeliverableEnvName, isReservedEnvName } from "../vault/vault-bindings.js";
import { buildDeliverySnapshot } from "../vault/vault-grants.js";
import { createVaultImport } from "../vault/vault-import.js";
import { approvePluginBinding, createPluginVaultReader, listPluginApprovals, revokePluginBinding } from "../vault/vault-plugin-read.js";
import { registerVaultRoutes } from "../vault/vault-routes.js";
import { createVaultStore, type VaultStore } from "../vault/vault-store.js";
import { filePath, KEY_1, KEY_2, logSink, resetCredentialFiles, sha256, stubKeychain, writePlain } from "./helpers/credential-key-kit.js";
import { keylessVaultCodec, testVaultCodec } from "./helpers/vault-test-codec.js";
import { normalizeOrigin, resolveSessionProject } from "@blackbelt-technology/pi-dashboard-shared/vault-project-key.js";
import Fastify from "fastify";
import { type FastifyInstance } from "fastify";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("vault-bindings", () => {
/**
 * Env bindings: name validation (regex + case-insensitive deny list) at creation
 * AND at delivery.
 * See change: add-credential-vault (test-plan E6, E7).
 */


let dir: string;
let file: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-bind-"));
  file = path.join(dir, "vault.json");
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("env binding names", () => {
  it("E6: only GEMINI_API_KEY is accepted; every other candidate is a validation error", async () => {
    const store = createVaultStore({ codec: testVaultCodec(), path: file });
    const names = [
      "GEMINI_API_KEY", "gemini_key", "PATH", "Path", "LD_PRELOAD", "GIT_SSH_COMMAND",
      "PI_CODING_AGENT_DIR", "HTTPS_PROXY", "XDG_CONFIG_HOME", "JAVA_TOOL_OPTIONS",
    ];
    const accepted: string[] = [];
    for (const name of names) {
      try {
        await createBinding(store, { name });
        accepted.push(name);
      } catch (err) {
        expect(err).toMatchObject({ name: "VaultError", code: "invalid_binding_name" });
      }
    }
    expect(accepted).toEqual(["GEMINI_API_KEY"]);
  });

  it("matches reserved names regardless of letter case, and by prefix", () => {
    expect(isReservedEnvName("Path")).toBe(true);
    expect(isReservedEnvName("https_proxy")).toBe(true);
    expect(isReservedEnvName("PYTHONPATH")).toBe(true);
    expect(isReservedEnvName("CONTEXT_MODE_X")).toBe(true);
    expect(isReservedEnvName("GEMINI_API_KEY")).toBe(false);
    expect(isDeliverableEnvName("gemini_key")).toBe(false);
    expect(isDeliverableEnvName("SONIOX_API_KEY")).toBe(true);
  });

  it("rejects a duplicate binding name", async () => {
    const store = createVaultStore({ codec: testVaultCodec(), path: file });
    await createBinding(store, { name: "GEMINI_API_KEY" });
    await expect(createBinding(store, { name: "GEMINI_API_KEY" })).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("E7: a hand-edited reserved binding is not in the delivery snapshot", async () => {
    fs.writeFileSync(file, JSON.stringify({
      accounts: [{ id: "a1", provider: "x", kind: "key", namespace: "user", label: "l", value: "abcdefgh12" }],
      bindings: [{ name: "PATH", target: "env", defaultAccountId: "a1" }],
      grants: [{ subject: "dir:hub:/work/p", bindingName: "PATH" }],
    }));
    const store = createVaultStore({ codec: testVaultCodec(), path: file });
    const snap = buildDeliverySnapshot(store.readDocument().doc, { deviceId: "hub", dir: "/work/p" });
    expect(snap.entries.find((e) => e.name.toUpperCase() === "PATH")).toBeUndefined();
    expect(snap.entries).toEqual([]);
  });
});
});

describe("vault-plugin-read", () => {
/**
 * Plugin read access through declared + user-approved bindings.
 * See change: add-credential-vault (test-plan E19).
 */


let dir: string;
let store: VaultStore;
beforeEach(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-plug-"));
  store = createVaultStore({ codec: testVaultCodec(), path: path.join(dir, "vault.json") });
  const poly = await store.addAccount({ provider: "polypizza", label: "p", value: "poly-key-0001" });
  const gem = await store.addAccount({ provider: "gemini", label: "g", value: "gemini-key-001" });
  await createBinding(store, { name: "POLY_PIZZA_KEY", defaultAccountId: poly.id });
  await createBinding(store, { name: "GEMINI_API_KEY", defaultAccountId: gem.id });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("plugin vault reads (E19)", () => {
  it("returns a value only for a declared AND approved binding; revocation and new declarations are honoured", async () => {
    // undeclared
    expect(await createPluginVaultReader(store, "deck3d", ["POLY_PIZZA_KEY"]).read("GEMINI_API_KEY")).toBeUndefined();
    // declared, unapproved
    const reader = createPluginVaultReader(store, "deck3d", ["POLY_PIZZA_KEY"]);
    expect(await reader.read("POLY_PIZZA_KEY")).toBeUndefined();
    // approved
    await approvePluginBinding(store, "deck3d", "POLY_PIZZA_KEY");
    expect(await reader.read("POLY_PIZZA_KEY")).toBe("poly-key-0001");
    // an update that adds GEMINI_API_KEY needs its own approval; the old one stays
    const updated = createPluginVaultReader(store, "deck3d", ["POLY_PIZZA_KEY", "GEMINI_API_KEY"]);
    expect(await updated.read("GEMINI_API_KEY")).toBeUndefined();
    expect(await updated.read("POLY_PIZZA_KEY")).toBe("poly-key-0001");
    // revoked
    await revokePluginBinding(store, "deck3d", "POLY_PIZZA_KEY");
    expect(await updated.read("POLY_PIZZA_KEY")).toBeUndefined();
  });

  it("approvals belong to one plugin", async () => {
    await approvePluginBinding(store, "deck3d", "POLY_PIZZA_KEY");
    expect(await createPluginVaultReader(store, "other", ["POLY_PIZZA_KEY"]).read("POLY_PIZZA_KEY")).toBeUndefined();
  });

  it("returns nothing when the binding has no default account", async () => {
    await approvePluginBinding(store, "deck3d", "POLY_PIZZA_KEY");
    const acc = (await store.listAccounts()).find((a) => a.provider === "polypizza");
    const { revokeAccount } = await import("../vault/vault-grants.js");
    await revokeAccount(store, acc!.id);
    expect(await createPluginVaultReader(store, "deck3d", ["POLY_PIZZA_KEY"]).read("POLY_PIZZA_KEY")).toBeUndefined();
  });

  it("lists approvals without values", async () => {
    await approvePluginBinding(store, "deck3d", "POLY_PIZZA_KEY");
    expect(listPluginApprovals(store.readDocument().doc)).toEqual([{ pluginId: "deck3d", bindingName: "POLY_PIZZA_KEY" }]);
  });
});

describe("E38: locked vault: plugin read", () => {
  it("returns undefined for an approved binding while the vault is locked, and its value again once readable", async () => {
    await approvePluginBinding(store, "deck3d", "POLY_PIZZA_KEY");
    const reader = createPluginVaultReader(store, "deck3d", ["POLY_PIZZA_KEY"]);
    expect(await reader.read("POLY_PIZZA_KEY")).toBe("poly-key-0001");
    // The same file read with another key: a locked vault (key_mismatch).
    const locked = createVaultStore({ codec: testVaultCodec(KEY_2), path: path.join(dir, "vault.json") });
    expect(await locked.status()).toEqual({ state: "locked", reason: "key_mismatch" });
    expect(await createPluginVaultReader(locked, "deck3d", ["POLY_PIZZA_KEY"]).read("POLY_PIZZA_KEY")).toBeUndefined();
    expect(await reader.read("POLY_PIZZA_KEY")).toBe("poly-key-0001");
  });
});
});

describe("vault-project-key", () => {
/**
 * Project key: origin normalisation and the directory-key fallback.
 * See change: add-credential-vault (test-plan E8, E9, E12).
 */


let dir: string;
beforeEach(() => { dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "vault-pk-"))); });
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

describe("normalizeOrigin", () => {
  it("E8: ssh, scp and https forms of one repository are equal", () => {
    for (const url of [
      "https://github.com/acme/app.git",
      "git@github.com:acme/app",
      "ssh://git@github.com:22/acme/app",
      "https://user:tok@GitHub.com/acme/app/",
    ]) expect(normalizeOrigin(url)).toBe("github.com/acme/app");
  });

  it("E9: non-default ports and path case are kept; local origins give no key", () => {
    expect(normalizeOrigin("https://host:8443/a/b")).toBe("host:8443/a/b");
    expect(normalizeOrigin("http://host:80/a/b")).toBe("host/a/b");
    expect(normalizeOrigin("https://github.com/Acme/App")).toBe("github.com/Acme/App");
    expect(normalizeOrigin("https://github.com/Acme/App")).not.toBe(normalizeOrigin("https://github.com/acme/app"));
    expect(normalizeOrigin("file:///srv/repo")).toBeUndefined();
    expect(normalizeOrigin("/srv/repo")).toBeUndefined();
    expect(normalizeOrigin("C:\\srv\\repo")).toBeUndefined();
    expect(normalizeOrigin("")).toBeUndefined();
  });

  it("drops the trailing slash before .git", () => {
    expect(normalizeOrigin("https://github.com/acme/app.git/")).toBe("github.com/acme/app");
  });
});

describe("resolveSessionProject", () => {
  it("E12: a failing git read falls back to the directory key", async () => {
    const project = await resolveSessionProject({ deviceId: "hub", cwd: dir }, { readOrigin: async () => undefined });
    expect(project).toEqual({ deviceId: "hub", dir, repoKey: undefined });
  });

  it("uses the repository key when an origin is readable", async () => {
    const project = await resolveSessionProject(
      { deviceId: "dev-1", cwd: dir },
      { readOrigin: async () => "git@github.com:acme/app.git" },
    );
    expect(project).toEqual({ deviceId: "dev-1", dir, repoKey: "github.com/acme/app" });
  });

  it("returns undefined when the directory cannot be resolved", async () => {
    expect(await resolveSessionProject({ deviceId: "hub", cwd: path.join(dir, "nope") }, { readOrigin: async () => undefined })).toBeUndefined();
  });
});
});

describe("vault-routes-locked", () => {
/**
 * Vault routes × credential encryption: every write route answers HTTP 409
 * `vault_locked` (with a non-secret reason + the shared remedy, never file
 * content) for a locked vault and for a plaintext vault without a key; status
 * reporting; lazy key creation through the route. Stub keychain / test codec only.
 * See change: encrypt-credentials-at-rest (test-plan E17, E21, E35, E40, X12).
 */


const MARKER = "val-P8gN4vY6rM3a";
const ACCOUNT = { id: "a1", provider: "gemini", kind: "key", namespace: "user", label: "lbl-K5dF9sJ2qW7e", value: MARKER };
const apps: FastifyInstance[] = [];
let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "vault-routes-locked-"));
  _resetCredentialKeyForTests();
  _resetQuarantineDedupForTests();
  resetCredentialFiles();
});
afterEach(async () => {
  for (const a of apps.splice(0)) await a.close();
  _resetCredentialKeyForTests();
  fs.rmSync(dir, { recursive: true, force: true });
});

async function mkApp(store: VaultStore): Promise<FastifyInstance> {
  const localTrust = createLocalTrustContext("local-token-xyz", () => false);
  const app = Fastify();
  apps.push(app);
  app.decorateRequest("isAuthenticated", false);
  registerVaultRoutes(app, {
    store,
    importer: createVaultImport({ store, candidates: () => [] }),
    networkGuard: createNetworkGuard(["198.51.100.0/24"], { localTrust }),
    localTrust,
    loginAvailable: () => false,
    listOpenProjects: () => [],
    projects: { list: () => [] },
    getSessionBindingState: () => undefined,
  });
  await app.ready();
  return app;
}

const call = (app: FastifyInstance, method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: unknown) =>
  app.inject({ method, url, remoteAddress: "127.0.0.1", payload: payload as object | undefined });

/** The write routes of the vault (task 6.2), each with a valid body so only the lock can refuse it. */
const WRITES: Array<[string, "POST" | "PUT" | "DELETE", string, unknown]> = [
  ["add", "POST", "/api/vault/accounts", { provider: "gemini", label: "personal", value: "abcdefgh12" }],
  ["rotate", "PUT", "/api/vault/accounts/a1/value", { value: "rotated-value-1" }],
  ["revoke", "DELETE", "/api/vault/accounts/a1", undefined],
  ["binding", "POST", "/api/vault/bindings", { name: "GEMINI_API_KEY" }],
  ["binding default", "PUT", "/api/vault/bindings/GEMINI_API_KEY/default", { accountId: "a1" }],
  ["binding delete", "DELETE", "/api/vault/bindings/GEMINI_API_KEY", undefined],
  ["grant", "POST", "/api/vault/grants", { subject: "dir:hub:/p", bindingName: "GEMINI_API_KEY" }],
  ["grant delete", "DELETE", "/api/vault/grants", { subject: "dir:hub:/p", bindingName: "GEMINI_API_KEY" }],
  ["confirmation", "POST", "/api/vault/confirmations", { deviceId: "d", dir: "/p", repoKey: "r" }],
  ["plugin approval", "PUT", "/api/vault/plugin-approvals/p1/GEMINI_API_KEY", undefined],
];

describe("E35: locked vault write → 409", () => {
  it("every write route (and import confirm) answers 409 vault_locked / key_mismatch; no content; bytes unchanged; no .corrupt-*", async () => {
    const file = path.join(dir, "vault.json");
    fs.writeFileSync(file, encodeEnvelope({ accounts: [ACCOUNT] }, KEY_1, "vault"), { mode: 0o600 });
    const before = sha256(file);
    const store = createVaultStore({ codec: testVaultCodec(KEY_2), path: file });
    const app = await mkApp(store);

    for (const [label, method, url, payload] of WRITES) {
      const res = await call(app, method, url, payload);
      expect(res.statusCode, `${label}: ${res.body}`).toBe(409);
      const body = res.json() as Record<string, unknown>;
      expect(body).toMatchObject({ success: false, error: "vault_locked", reason: "key_mismatch" });
      expect(String(body.remedy)).toContain("pi-dashboard credentials reset --vault");
      expect(res.body).not.toContain(MARKER);
      expect(res.body).not.toContain(ACCOUNT.label);
    }
    const proposal = (await call(app, "POST", "/api/vault/import/propose", { content: "GEMINI_API_KEY=abcdefgh12" })).json().data as { id: string };
    const imp = await call(app, "POST", "/api/vault/import/confirm", { proposalId: proposal.id, names: ["GEMINI_API_KEY"] });
    expect(imp.statusCode, imp.body).toBe(409);
    expect(imp.json()).toMatchObject({ error: "vault_locked", reason: "key_mismatch" });

    expect(sha256(file)).toBe(before);
    expect(fs.readdirSync(dir).filter((f) => f.includes(".corrupt-"))).toEqual([]);
  });

  it("GET /api/vault reports status locked with the reason and no accounts", async () => {
    const file = path.join(dir, "vault.json");
    fs.writeFileSync(file, encodeEnvelope({ accounts: [ACCOUNT] }, KEY_1, "vault"), { mode: 0o600 });
    const app = await mkApp(createVaultStore({ codec: testVaultCodec(KEY_2), path: file }));
    const res = await call(app, "GET", "/api/vault");
    expect(res.statusCode).toBe(200);
    expect(res.json().data).toMatchObject({ status: { state: "locked", reason: "key_mismatch" }, accounts: [] });
    expect(res.body).not.toContain(MARKER);
  });
});

describe("E40: plaintext vault, no key", () => {
  it("POST → 409 vault_locked with keychain_unavailable and a remedy naming the key file env; status ok/writable:false; the account is still listed; bytes unchanged", async () => {
    const file = path.join(dir, "vault.json");
    fs.writeFileSync(file, `${JSON.stringify({ accounts: [ACCOUNT] }, null, 2)}\n`, { mode: 0o600 });
    const before = sha256(file);
    const app = await mkApp(createVaultStore({ codec: keylessVaultCodec("keychain_unavailable"), path: file }));
    const post = await call(app, "POST", "/api/vault/accounts", { provider: "gemini", label: "second", value: "abcdefgh12" });
    expect(post.statusCode, post.body).toBe(409);
    expect(post.json()).toMatchObject({ error: "vault_locked", reason: "keychain_unavailable" });
    expect(post.json().remedy).toContain("PI_DASHBOARD_DATA_KEY_FILE");
    expect(post.json().message).toContain("PI_DASHBOARD_DATA_KEY_FILE");
    const get = (await call(app, "GET", "/api/vault")).json().data as { status: unknown; accounts: Array<{ id: string }> };
    expect(get.status).toEqual({ state: "ok", writable: false, reason: "keychain_unavailable" });
    expect(get.accounts.map((a) => a.id)).toEqual(["a1"]);
    expect(sha256(file)).toBe(before);
  });
});

describe("X12: headless Linux, no keyring (route)", () => {
  it("the provider throws 'no session bus': POST → 409 keychain_unavailable naming PI_DASHBOARD_DATA_KEY_FILE; vault.json unchanged", async () => {
    const f = writePlain("vault", { accounts: [ACCOUNT] });
    const before = sha256(f);
    const noBus = () => { throw new Error("Couldn't access platform storage: NoStorageAccess (no session bus)"); };
    await initCredentialKey({ entryFactory: () => ({ getPassword: noBus, setPassword: noBus }), log: logSink().log });
    const app = await mkApp(createVaultStore({ codec: getCredentialCodec("vault") }));
    const post = await call(app, "POST", "/api/vault/accounts", { provider: "gemini", label: "second", value: "abcdefgh12" });
    expect(post.statusCode).toBe(409);
    expect(post.json()).toMatchObject({ error: "vault_locked", reason: "keychain_unavailable" });
    expect(post.json().message).toContain("PI_DASHBOARD_DATA_KEY_FILE");
    expect(sha256(f)).toBe(before);
  });
});

describe("E17 (route): lazy, no files → no keychain", () => {
  it("init then GET /api/vault: absent, key state deferred, 0 keychain calls, no credential file created", async () => {
    const kc = stubKeychain(null);
    const sink = logSink();
    await initCredentialKey({ entryFactory: kc.factory, log: sink.log });
    const app = await mkApp(createVaultStore({ codec: getCredentialCodec("vault") }));
    const res = await call(app, "GET", "/api/vault");
    expect(res.json().data.status).toEqual({ state: "absent" });
    expect(getCredentialKeyState().state).toBe("deferred");
    expect(sink.lines.join("\n")).toContain("state=deferred");
    expect(kc.calls.get + kc.calls.set + kc.calls.ctor.length).toBe(0);
    expect(fs.existsSync(filePath("vault"))).toBe(false);
    expect(fs.existsSync(filePath("plugin-credentials"))).toBe(false);
  });
});

describe("E21 (route): first write creates the key", () => {
  it("POST ×3: setPassword ×1 on the first write (the file is an envelope); writes 2–3 make no further keychain call", async () => {
    const kc = stubKeychain(null);
    await initCredentialKey({ entryFactory: kc.factory, log: logSink().log });
    const app = await mkApp(createVaultStore({ codec: getCredentialCodec("vault") }));
    const post = (label: string) => call(app, "POST", "/api/vault/accounts", { provider: "gemini", label, value: "abcdefgh12" });
    expect((await post("one")).statusCode).toBe(200);
    expect(kc.calls.set).toBe(1);
    expect(fs.readFileSync(filePath("vault"), "utf8").split("\n")[0]).toBe("pi-dashboard-encrypted:v1");
    const calls = kc.calls.get + kc.calls.set;
    expect((await post("two")).statusCode).toBe(200);
    expect((await post("three")).statusCode).toBe(200);
    expect(kc.calls.get + kc.calls.set).toBe(calls);
  });
});
});
