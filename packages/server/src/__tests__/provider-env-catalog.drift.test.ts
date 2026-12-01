/**
 * The provider settings catalogue matches the installed pi-ai: variable names
 * by call site, login methods, env pass-through per method, secret
 * classification (test-plan E13–E16 + task 1.2).
 * See change: add-provider-env-config (D2).
 */
import {
  COMMON_ENV_FIELDS,
  PROVIDER_ENV_CATALOG,
  PROVIDER_KEY_ENV,
  type ProviderEnvEntry,
} from "@blackbelt-technology/pi-dashboard-shared/provider-env-catalog.js";
import {
  VERTEX_REGIONS,
  VERTEX_REGIONS_SOURCE_URL,
} from "@blackbelt-technology/pi-dashboard-shared/vertex-regions.js";
import { describe, expect, it } from "vitest";
import {
  type CatalogueData,
  checkMethods,
  checkNames,
  checkPassthrough,
  checkSecrets,
  locatePiAi,
  scanPiAiNames,
} from "./helpers/provider-env-drift.js";

const piAi = locatePiAi();
const scanned = scanPiAiNames(piAi);
const real = (): CatalogueData => ({
  catalog: structuredClone(PROVIDER_ENV_CATALOG) as Record<string, ProviderEnvEntry>,
  keyEnv: structuredClone(PROVIDER_KEY_ENV) as Record<string, string[]>,
  common: structuredClone(COMMON_ENV_FIELDS) as typeof COMMON_ENV_FIELDS,
});
const method = (d: CatalogueData, provider: string, id: string) => {
  const m = (d.catalog as Record<string, ProviderEnvEntry>)[provider].methods.find((x) => x.id === id);
  if (!m) throw new Error(`${provider}/${id}`);
  return m;
};

describe("catalogue vs installed pi-ai", () => {
  it("names: every variable pi-ai reads is catalogued or excluded, and vice versa", () => {
    expect(checkNames(real(), scanned)).toEqual([]);
  });

  it("methods: piLoginOption matches pi's login selects", async () => {
    expect(await checkMethods(real(), piAi)).toEqual([]);
  });

  it("pass-through: envPassthrough matches pi's resolve with an empty ambient env", async () => {
    expect(await checkPassthrough(real(), piAi)).toEqual([]);
  });

  it("secrets: secret-looking names are secret; file fields exempt", () => {
    expect(checkSecrets(real())).toEqual([]);
  });
});

describe("the checks fail on drift", () => {
  it("E14: a dropped CLOUDFLARE_GATEWAY_ID names its pi-ai file; a bogus FOO_GONE is named", () => {
    const d = real();
    const gw = method(d, "cloudflare-ai-gateway", "api-key");
    gw.fields = gw.fields.filter((f) => f.name !== "CLOUDFLARE_GATEWAY_ID");
    method(d, "azure", "api-key").fields.push({ name: "FOO_GONE", label: "x", kind: "text" });
    const failures = checkNames(d, scanned).join("\n");
    expect(failures).toMatch(/CLOUDFLARE_GATEWAY_ID.*providers\/cloudflare-auth\.js/);
    expect(failures).toContain("FOO_GONE");
  });

  it("E15: Vertex api-key envPassthrough flipped to true fails naming google-vertex / api-key", async () => {
    const d = real();
    method(d, "google-vertex", "api-key").envPassthrough = true;
    const failures = await checkPassthrough(d, piAi);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain("google-vertex / api-key");
  });

  it("E16: Bedrock missing the credential-chain mapping fails naming the option", async () => {
    const d = real();
    delete method(d, "amazon-bedrock", "credential-chain").piLoginOption;
    const failures = (await checkMethods(d, piAi)).join("\n");
    expect(failures).toContain("amazon-bedrock");
    expect(failures).toContain("credential-chain");
  });

  it("E13: AWS_BEARER_TOKEN_BEDROCK / AWS_SECRET_ACCESS_KEY as text fail; a file field is not flagged", () => {
    const d = real();
    const extras = (d.catalog as Record<string, ProviderEnvEntry>)["amazon-bedrock"].extraFields!;
    for (const f of extras) if (f.name === "AWS_BEARER_TOKEN_BEDROCK" || f.name === "AWS_SECRET_ACCESS_KEY") f.kind = "text";
    const failures = checkSecrets(d).join("\n");
    expect(failures).toContain("AWS_BEARER_TOKEN_BEDROCK");
    expect(failures).toContain("AWS_SECRET_ACCESS_KEY");
    expect(failures).not.toContain("ANTHROPIC_IDENTITY_TOKEN_FILE");
  });
});

describe("endpoint-targeting fields and the Vertex region list (E51)", () => {
  it("Vertex API-key Project + Region are endpoint fields the drift check passes over", () => {
    const d = real();
    const fields = method(d, "google-vertex", "api-key").fields;
    expect(fields.map((f) => [f.name, f.endpoint])).toEqual([["vertexProject", true], ["vertexRegion", true]]);
    // Neither is a variable name pi-ai reads: the names check stays clean.
    expect(checkNames(d, scanned)).toEqual([]);
  });

  it("the region list holds no us or eu and names its source URL", () => {
    expect(VERTEX_REGIONS).not.toContain("us");
    expect(VERTEX_REGIONS).not.toContain("eu");
    expect(VERTEX_REGIONS_SOURCE_URL).toMatch(/^https:\/\/cloud\.google\.com\//);
    const region = method(real(), "google-vertex", "api-key").fields.find((f) => f.name === "vertexRegion");
    expect(region?.options).toEqual(["global", ...VERTEX_REGIONS]);
  });
});
