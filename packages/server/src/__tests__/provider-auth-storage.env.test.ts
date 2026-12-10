/**
 * `mergeApiKeyCredential` — the D3 write contract (env patch, key replace /
 * remove, key-less entries) under the shared auth.json lock body.
 * See change: add-provider-env-config (D3).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mergeApiKeyCredential, readAuthJson, writeCredentialMergingEnv } from "../auth/provider-auth-storage.js";

const authDir = path.join(os.homedir(), ".pi", "agent");
const authPath = path.join(authDir, "auth.json");

let original: string | null = null;
beforeEach(() => {
  fs.mkdirSync(authDir, { recursive: true });
  try { original = fs.readFileSync(authPath, "utf-8"); } catch { original = null; }
  fs.rmSync(authPath, { force: true });
});
afterEach(() => {
  if (original !== null) fs.writeFileSync(authPath, original);
  else fs.rmSync(authPath, { force: true });
  for (const f of fs.readdirSync(authDir)) if (f.startsWith("auth.json.corrupt")) fs.rmSync(path.join(authDir, f), { force: true });
});

const seed = (data: unknown): string => {
  const bytes = `${JSON.stringify(data, null, 2)}\n`;
  fs.writeFileSync(authPath, bytes);
  return bytes;
};
const stored = (id: string) => readAuthJson()[id];
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

describe("mergeApiKeyCredential (D3)", () => {
  it("key replaced, stored env kept", async () => {
    seed({ "cloudflare-workers-ai": { type: "api_key", key: "old", env: { CLOUDFLARE_ACCOUNT_ID: "abc" } } });
    await mergeApiKeyCredential("cloudflare-workers-ai", { key: "new" });
    expect(plain(stored("cloudflare-workers-ai"))).toEqual({ type: "api_key", key: "new", env: { CLOUDFLARE_ACCOUNT_ID: "abc" } });
  });

  it("key: null removes the key, keeps env", async () => {
    seed({ "google-vertex": { type: "api_key", key: "k1", env: { A: "1" } } });
    await mergeApiKeyCredential("google-vertex", { key: null });
    expect(plain(stored("google-vertex"))).toEqual({ type: "api_key", env: { A: "1" } });
  });

  it("key: null with no stored entry and no set → nothing_to_save, file untouched", async () => {
    const before = seed({ openai: { type: "api_key", key: "x" } });
    await expect(mergeApiKeyCredential("google-vertex", { key: null })).rejects.toMatchObject({ code: "provider_auth.nothing_to_save" });
    expect(fs.readFileSync(authPath, "utf-8")).toBe(before);
  });

  it("env patch on a new entry writes no key field", async () => {
    await mergeApiKeyCredential("google-vertex", { env: { set: { GOOGLE_CLOUD_PROJECT: "p", GOOGLE_CLOUD_LOCATION: "eu" } } });
    const c = plain(stored("google-vertex"));
    expect(c).toEqual({ type: "api_key", env: { GOOGLE_CLOUD_PROJECT: "p", GOOGLE_CLOUD_LOCATION: "eu" } });
    expect("key" in c).toBe(false);
  });

  it("env patch keeps the stored key and unnamed variables", async () => {
    seed({ "amazon-bedrock": { type: "api_key", key: "k", env: { AWS_PROFILE: "x", AWS_SECRET_ACCESS_KEY: "s" } } });
    await mergeApiKeyCredential("amazon-bedrock", { env: { set: { AWS_REGION: "eu-central-1" } } });
    expect(plain(stored("amazon-bedrock"))).toEqual({
      type: "api_key",
      key: "k",
      env: { AWS_PROFILE: "x", AWS_SECRET_ACCESS_KEY: "s", AWS_REGION: "eu-central-1" },
    });
  });

  it("two sequential patches on different names are both kept", async () => {
    seed({ "amazon-bedrock": { type: "api_key", env: { A: "1" } } });
    await mergeApiKeyCredential("amazon-bedrock", { env: { set: { B: "2" } } });
    await mergeApiKeyCredential("amazon-bedrock", { env: { set: { C: "3" } } });
    expect(plain(stored("amazon-bedrock")).env).toEqual({ A: "1", B: "2", C: "3" });
  });

  it("remove of an unstored name is a no-op", async () => {
    seed({ x: { type: "api_key", env: { A: "1" } } });
    await mergeApiKeyCredential("x", { env: { remove: ["Z"], set: { B: "2" } } });
    expect(plain(stored("x")).env).toEqual({ A: "1", B: "2" });
  });

  it("empty patch with a stored entry → nothing_to_save; with none → bare entry", async () => {
    seed({ "amazon-bedrock": { type: "api_key", env: { A: "1" } } });
    await expect(mergeApiKeyCredential("amazon-bedrock", { env: {} })).rejects.toMatchObject({ code: "provider_auth.nothing_to_save" });
    await mergeApiKeyCredential("fresh", { env: {} });
    expect(plain(stored("fresh"))).toEqual({ type: "api_key" });
  });

  it("neither key nor env → nothing_to_save", async () => {
    await expect(mergeApiKeyCredential("openai", {})).rejects.toMatchObject({ code: "provider_auth.nothing_to_save" });
  });

  it("removing a variable the post-request key references is refused", async () => {
    const before = seed({ x: { type: "api_key", key: "$TOKEN", env: { TOKEN: "t" } } });
    await expect(mergeApiKeyCredential("x", { env: { remove: ["TOKEN"] } })).rejects.toMatchObject({
      code: "provider_auth.env_key_reference",
      vars: { name: "TOKEN" },
    });
    seed({ y: { type: "api_key", key: "pre-${TOKEN}-post", env: { TOKEN: "t" } } });
    await expect(mergeApiKeyCredential("y", { env: { remove: ["TOKEN"] } })).rejects.toMatchObject({ code: "provider_auth.env_key_reference" });
    seed(JSON.parse(before));
    // checked against the post-request key
    await mergeApiKeyCredential("x", { key: "plain", env: { remove: ["TOKEN"] } });
    expect(plain(stored("x"))).toEqual({ type: "api_key", key: "plain" });
  });

  it("a longer name sharing the prefix is not a reference", async () => {
    seed({ x: { type: "api_key", key: "$TOKEN_2", env: { TOKEN: "t" } } });
    await mergeApiKeyCredential("x", { env: { remove: ["TOKEN"] } });
    expect(plain(stored("x"))).toEqual({ type: "api_key", key: "$TOKEN_2" });
  });

  it("more than 64 variables after the patch → env_too_many", async () => {
    const env: Record<string, string> = {};
    for (let i = 0; i < 63; i++) env[`V${i}`] = "1";
    seed({ x: { type: "api_key", env } });
    await mergeApiKeyCredential("x", { env: { set: { V63: "1" } } });
    await expect(mergeApiKeyCredential("x", { env: { set: { V64: "1" } } })).rejects.toMatchObject({ code: "provider_auth.env_too_many" });
  });

  it("cross-type refusal fires on the merge path (409 code)", async () => {
    const before = seed({ anthropic: { type: "oauth", refresh: "r", access: "a", expires: 1 } });
    await expect(mergeApiKeyCredential("anthropic", { env: { set: { A: "1" } } })).rejects.toMatchObject({
      code: "provider_auth.credential_type_conflict",
    });
    expect(fs.readFileSync(authPath, "utf-8")).toBe(before);
  });
});

describe("writeCredentialMergingEnv validation (settings-fixes-r2)", () => {
  const cred = (env: Record<string, string>) => ({ type: "api_key", key: "k", env }) as never;

  it("refuses an invalid env name; nothing written", async () => {
    const before = seed({ openai: { type: "api_key", key: "x" } });
    await expect(writeCredentialMergingEnv("pkg-prov", cred({ "bad-name": "v" }))).rejects.toMatchObject({ code: "provider_auth.env_name_invalid" });
    expect(fs.readFileSync(authPath, "utf-8")).toBe(before);
  });

  it("refuses an over-long value; nothing written", async () => {
    const before = seed({ openai: { type: "api_key", key: "x" } });
    await expect(writeCredentialMergingEnv("pkg-prov", cred({ A_B: "x".repeat(9000) }))).rejects.toMatchObject({ code: "provider_auth.env_value_too_long" });
    expect(fs.readFileSync(authPath, "utf-8")).toBe(before);
  });

  it("refuses a merged env over the stored-vars cap; nothing written", async () => {
    const many = Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`V_${i}`, "1"]));
    const before = seed({ openai: { type: "api_key", key: "x" } });
    await expect(writeCredentialMergingEnv("pkg-prov", cred(many))).rejects.toMatchObject({ code: "provider_auth.env_too_many" });
    expect(fs.readFileSync(authPath, "utf-8")).toBe(before);
  });

  it("accepts a valid env", async () => {
    await writeCredentialMergingEnv("pkg-prov", cred({ GOOD_NAME: "v" }));
    expect(plain(stored("pkg-prov"))).toMatchObject({ type: "api_key", env: { GOOD_NAME: "v" } });
  });
});
