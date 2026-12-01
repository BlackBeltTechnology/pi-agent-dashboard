/**
 * Host detection over fixture HOME dirs (test-plan E21–E25 + task 2.6 list).
 * See change: add-provider-env-config (D6).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detectHost, parseIni } from "../auth/provider-host-detect.js";
import { registerProviderAuthRoutes } from "../routes/provider-auth-routes.js";

let home: string;
beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "detect-home-"));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

const put = (rel: string, content: string) => {
  const p = path.join(home, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
  return p;
};
const ADC = ".config/gcloud/application_default_credentials.json";

describe("google-vertex", () => {
  it("E21: authorized_user ADC with quota project → project, no account, suggests adc", () => {
    put(ADC, JSON.stringify({ type: "authorized_user", quota_project_id: "rackinspect-prod", refresh_token: "RT" }));
    put(".config/gcloud/active_config", "default");
    put(".config/gcloud/configurations/config_default", "[core]\naccount = me@x.io\nproject = other\n");
    const found = detectHost("google-vertex", { home, env: {} });
    expect(found).toEqual({ adc: { project: "rackinspect-prod" }, suggested: "adc" });
    expect(JSON.stringify(found)).not.toContain("RT");
  });

  it("E22: no quota project → the active configuration's core/project", () => {
    put(ADC, JSON.stringify({ type: "authorized_user" }));
    put(".config/gcloud/active_config", "default");
    put(".config/gcloud/configurations/config_work", "[core]\nproject = p2\n");
    expect(detectHost("google-vertex", { home, env: { CLOUDSDK_ACTIVE_CONFIG_NAME: "work" } }).adc).toEqual({ project: "p2" });
  });

  it("service-account ADC (via GOOGLE_APPLICATION_CREDENTIALS) → client_email as account", () => {
    const p = put("sa.json", JSON.stringify({ type: "service_account", client_email: "sa@p.iam", private_key: "PK" }));
    const found = detectHost("google-vertex", { home, env: { GOOGLE_APPLICATION_CREDENTIALS: p } });
    expect(found.adc).toEqual({ account: "sa@p.iam" });
    expect(JSON.stringify(found)).not.toContain("PK");
  });

  it("nothing on the host → suggests the key file", () => {
    expect(detectHost("google-vertex", { home, env: {} })).toEqual({ suggested: "service-account" });
  });

  it("malformed ADC → not found", () => {
    put(ADC, "{oops");
    expect(detectHost("google-vertex", { home, env: {} })).toEqual({ suggested: "service-account" });
  });
});

describe("amazon-bedrock", () => {
  it("E23: config profiles with regions + credentials-only names; no credentials values", () => {
    put(".aws/config", "[profile rackinspect]\nregion = eu-central-1\n\n[default]\noutput = json\n");
    put(".aws/credentials", "[ci]\naws_access_key_id = AKIA\naws_secret_access_key = PLANTED\n[rackinspect]\naws_secret_access_key = PLANTED\n");
    const found = detectHost("amazon-bedrock", { home, env: {} });
    expect(found.profiles).toEqual([{ name: "rackinspect", region: "eu-central-1" }, { name: "default" }, { name: "ci" }]);
    expect(found.suggested).toBe("aws-profile");
    expect(JSON.stringify(found)).not.toContain("PLANTED");
    expect(JSON.stringify(found)).not.toContain("AKIA");
  });

  it("E24: no files, no env → no profiles, suggests the API key", () => {
    expect(detectHost("amazon-bedrock", { home, env: {} })).toEqual({ profiles: [], suggested: "bearer-token" });
  });

  it("credentials in the environment / a role → chain, suggested when no profiles", () => {
    expect(detectHost("amazon-bedrock", { home, env: { AWS_ACCESS_KEY_ID: "a", AWS_SECRET_ACCESS_KEY: "s" } })).toEqual({ profiles: [], chain: "environment", suggested: "credential-chain" });
    expect(detectHost("amazon-bedrock", { home, env: { AWS_CONTAINER_CREDENTIALS_RELATIVE_URI: "/x" } }).chain).toBe("container role");
    expect(detectHost("amazon-bedrock", { home, env: { AWS_WEB_IDENTITY_TOKEN_FILE: "/t" } }).chain).toBe("web identity");
  });

  it("AWS_CONFIG_FILE / AWS_SHARED_CREDENTIALS_FILE are honoured", () => {
    const cfg = put("alt/config", "[profile alt]\nregion = us-west-2\n");
    expect(detectHost("amazon-bedrock", { home, env: { AWS_CONFIG_FILE: cfg } }).profiles).toEqual([{ name: "alt", region: "us-west-2" }]);
  });

  it("E25: 64 KiB parsed; larger and malformed → no profiles, no error", () => {
    const head = "[profile big]\nregion = eu-west-1\n";
    put(".aws/config", head + "#".repeat(64 * 1024 - head.length));
    expect(detectHost("amazon-bedrock", { home, env: {} }).profiles).toEqual([{ name: "big", region: "eu-west-1" }]);
    put(".aws/config", head + "#".repeat(64 * 1024 - head.length + 1));
    expect(detectHost("amazon-bedrock", { home, env: {} }).profiles).toEqual([]);
    put(".aws/config", "[profile x]\nthis is not ini\n");
    expect(detectHost("amazon-bedrock", { home, env: {} }).profiles).toEqual([]);
  });
});

describe("parseIni / other providers / route", () => {
  it("parseIni rejects junk lines", () => {
    expect(parseIni("garbage")).toBeNull();
    expect(parseIni("; c\n[a]\nk = v")?.get("a")?.k).toBe("v");
  });

  it("an uncatalogued provider has no findings", () => {
    expect(detectHost("openai", { home, env: {} })).toEqual({});
  });

  it("GET /api/provider-auth/detect answers the findings (twin id mapped)", async () => {
    put(".aws/config", "[default]\nregion = us-east-1\n");
    const app = Fastify({ logger: false });
    vi.spyOn(console, "log").mockImplementation(() => {});
    registerProviderAuthRoutes(app, {
      piGateway: { broadcast: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: () => [] } as any,
      browserGateway: {} as any,
      oauthRegistry: [],
      oauthReady: Promise.resolve(),
      hostDetect: { home, env: {} },
    });
    const res = await app.inject({ method: "GET", url: "/api/provider-auth/detect?provider=amazon-bedrock" });
    expect(res.json()).toEqual({ profiles: [{ name: "default", region: "us-east-1" }], suggested: "aws-profile" });
    vi.restoreAllMocks();
  });
});
