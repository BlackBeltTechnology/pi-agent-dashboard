import { describe, expect, it } from "vitest";
import {
  catalogEntry,
  catalogIdFor,
  COMMON_ENV_FIELDS,
  detectMethod,
  isSecretEnv,
  missingFields,
  PROVIDER_ENV_CATALOG,
  providerMethods,
  validateEnvName,
} from "../provider-env-catalog.js";

const method = (provider: string, id: string) => {
  const m = PROVIDER_ENV_CATALOG[provider].methods.find((x) => x.id === id);
  if (!m) throw new Error(`no method ${provider}/${id}`);
  return m;
};
const names = (fields: { name: string }[]) => fields.map((f) => f.name);

describe("provider-env-catalog: shape", () => {
  it("Vertex offers pi's three methods; api-key lists no project/location variable (endpoint fields only)", () => {
    expect(PROVIDER_ENV_CATALOG["google-vertex"].methods.map((m) => m.id).sort()).toEqual(["adc", "api-key", "service-account"]);
    // Project/Region set the baseUrl, not an env variable (add-provider-advanced-settings D5).
    expect(method("google-vertex", "api-key").fields.every((f) => f.endpoint === true)).toBe(true);
    expect(method("google-vertex", "api-key").fields.map((f) => f.name)).toEqual(["vertexProject", "vertexRegion"]);
    expect(method("google-vertex", "api-key").envPassthrough).toBe(false);
    const adc = method("google-vertex", "adc");
    expect(adc.fields.find((f) => f.name === "GOOGLE_CLOUD_PROJECT")).toMatchObject({ required: true, source: "adc" });
    const sa = method("google-vertex", "service-account");
    expect(sa.fields.find((f) => f.name === "GOOGLE_APPLICATION_CREDENTIALS")).toMatchObject({ kind: "file", required: true });
    expect(sa.fields.find((f) => f.name === "GOOGLE_CLOUD_PROJECT")).toMatchObject({ source: "keyFile" });
  });

  it("E17: Vertex location is a select defaulting to global; Anthropic federation 3 required + 2 optional", () => {
    for (const id of ["adc", "service-account"]) {
      expect(method("google-vertex", id).fields.find((f) => f.name === "GOOGLE_CLOUD_LOCATION")).toMatchObject({ kind: "select", default: "global", required: true });
    }
    const fed = method("anthropic", "federation");
    expect(names(fed.fields.filter((f) => f.required)).sort()).toEqual([
      "ANTHROPIC_FEDERATION_RULE_ID",
      "ANTHROPIC_IDENTITY_TOKEN_FILE",
      "ANTHROPIC_ORGANIZATION_ID",
    ]);
    expect(names(fed.fields.filter((f) => !f.required)).sort()).toEqual(["ANTHROPIC_SERVICE_ACCOUNT_ID", "ANTHROPIC_WORKSPACE_ID"]);
  });

  it("Azure endpoint is one-of", () => {
    const m = method("azure", "api-key");
    expect(missingFields(m, { AZURE_OPENAI_RESOURCE_NAME: "r" })).toEqual([]);
    expect(missingFields(m, { AZURE_OPENAI_BASE_URL: "https://x" })).toEqual([]);
    expect(missingFields(m, {})).toEqual(["AZURE_OPENAI_BASE_URL"]);
  });

  it("Anthropic federation is all-required", () => {
    const m = method("anthropic", "federation");
    expect(missingFields(m, { ANTHROPIC_FEDERATION_RULE_ID: "r", ANTHROPIC_ORGANIZATION_ID: "o" })).toEqual(["ANTHROPIC_IDENTITY_TOKEN_FILE"]);
  });

  it("common variables are the four pi reads per provider", () => {
    expect(names([...COMMON_ENV_FIELDS])).toEqual(["PI_CACHE_RETENTION", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY"]);
  });

  it("an uncatalogued provider gets one key method that passes env", () => {
    expect(catalogEntry("acme-llm")).toBeUndefined();
    expect(providerMethods("acme-llm")).toEqual([expect.objectContaining({ id: "api-key", key: "required", envPassthrough: true })]);
  });

  it("an -api twin maps to its bare id", () => {
    expect(catalogIdFor("anthropic-api")).toBe("anthropic");
    expect(catalogIdFor("google-vertex")).toBe("google-vertex");
    expect(catalogIdFor("acme-api")).toBe("acme-api");
  });
});

describe("provider-env-catalog: detectMethod", () => {
  it("key stored → the key-required method", () => {
    expect(detectMethod("google-vertex", { hasKey: true, env: {} })?.id).toBe("api-key");
  });
  it("first complete key-less method", () => {
    expect(detectMethod("google-vertex", { hasKey: false, env: { GOOGLE_CLOUD_PROJECT: "p", GOOGLE_CLOUD_LOCATION: "global" } })?.id).toBe("adc");
    expect(detectMethod("amazon-bedrock", { hasKey: false, env: { AWS_PROFILE: "x" } })?.id).toBe("aws-profile");
  });
  it("E18: most shared names when none is complete", () => {
    const env = { GOOGLE_CLOUD_PROJECT: "p", GOOGLE_APPLICATION_CREDENTIALS: "/k.json" };
    const m = detectMethod("google-vertex", { hasKey: false, env });
    expect(m?.id).toBe("service-account");
    expect(missingFields(m!, env)).toEqual(["GOOGLE_CLOUD_LOCATION"]);
  });
  it("no shared name → no method", () => {
    expect(detectMethod("anthropic", { hasKey: false, env: { FOO: "1" } })).toBeUndefined();
    expect(detectMethod("acme-llm", { hasKey: true, env: {} })).toBeUndefined();
  });
});

describe("provider-env-catalog: masking", () => {
  it("unknown names are secret", () => {
    expect(isSecretEnv("openai", "MY_TOKEN", "x")).toBe(true);
  });
  it("catalogue secret fields are secret, incl. AWS_BEARER_TOKEN_BEDROCK", () => {
    expect(isSecretEnv("amazon-bedrock", "AWS_SECRET_ACCESS_KEY", "x")).toBe(true);
    expect(isSecretEnv("amazon-bedrock", "AWS_BEARER_TOKEN_BEDROCK", "x")).toBe(true);
    expect(isSecretEnv("openai", "OPENAI_API_KEY", "x")).toBe(true);
  });
  it("a proxy URL with userinfo is secret, without it is not", () => {
    expect(isSecretEnv("openai", "HTTPS_PROXY", "http://ops:pw@proxy.internal:3128")).toBe(true);
    expect(isSecretEnv("openai", "HTTPS_PROXY", "http://proxy.internal:3128")).toBe(false);
  });
  it("plain catalogued values are shown", () => {
    expect(isSecretEnv("google-vertex", "GOOGLE_CLOUD_LOCATION", "eu")).toBe(false);
    expect(isSecretEnv("google-vertex", "GOOGLE_APPLICATION_CREDENTIALS", "/k.json")).toBe(false);
  });
});

describe("provider-env-catalog: validateEnvName", () => {
  it("refuses reserved names in any case", () => {
    expect(validateEnvName("google-vertex", "node_options")).toBe("provider_auth.env_name_reserved");
    expect(validateEnvName("google-vertex", "LD_PRELOAD")).toBe("provider_auth.env_name_reserved");
  });
  it("refuses invalid and prototype names", () => {
    expect(validateEnvName("openai", "__proto__")).toBe("provider_auth.env_name_invalid");
    expect(validateEnvName("openai", "constructor")).toBe("provider_auth.env_name_invalid");
    expect(validateEnvName("openai", "1BAD")).toBe("provider_auth.env_name_invalid");
    expect(validateEnvName("openai", "A-B")).toBe("provider_auth.env_name_invalid");
  });
  it("allows catalogued names despite the reserved rule", () => {
    expect(validateEnvName("openai", "PI_CACHE_RETENTION")).toBeNull();
    expect(validateEnvName("openai", "https_proxy")).toBeNull();
    expect(validateEnvName("openai", "MY_SETTING")).toBeNull();
  });
});
