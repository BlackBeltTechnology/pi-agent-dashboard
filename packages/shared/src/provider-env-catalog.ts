/**
 * Provider settings catalogue: the variables pi reads from an api-key
 * credential's `env` object in `auth.json`, grouped by sign-in method.
 *
 * Plain data plus pure helpers, shared by server (validation, masking,
 * method detection) and client (the settings pane). UX metadata only: pi stays
 * the judge of whether a stored setup works (`piReady`). A drift test in
 * `packages/server/src/__tests__/provider-env-catalog.drift.test.ts` keeps it
 * in step with the installed pi-ai.
 *
 * See change: add-provider-env-config (D2, D4, D5).
 */

import { isReservedEnvName } from "./vault-delivery.js";
import { VERTEX_REGIONS } from "./vertex-regions.js";

export type EnvFieldKind = "text" | "secret" | "file" | "select" | "flag";
/** Where the pane fills a value from instead of asking for it. */
export type EnvFieldSource = "keyFile" | "adc" | "awsProfile";

export interface EnvField {
  name: string;
  /** English label; the client translates `providerEnv.field.<name>`. */
  label: string;
  kind: EnvFieldKind;
  required?: boolean;
  /** Fields sharing a group satisfy one requirement together (any one set). */
  oneOfGroup?: string;
  /** `select` only. */
  options?: string[];
  /** `select` only. */
  default?: string;
  source?: EnvFieldSource;
  /**
   * Endpoint-targeting field: sets the provider's `baseUrl` (models.json
   * block), never an `env` variable, so `name` is not a variable name and the
   * pi-login drift check skips it. See change: add-provider-advanced-settings (D5).
   */
  endpoint?: boolean;
}

export interface EnvKeyCheck {
  kind: "vertex-count-tokens";
  model: string;
}

export interface EnvMethod {
  id: string;
  /** English label; the client translates `providerEnv.method.<id>`. */
  label: string;
  key: "required" | "optional" | "none";
  /** Option id of pi's api-key login `select` this method mirrors. Absent: pi's login has no select. */
  piLoginOption?: string;
  /** Whether pi applies the stored credential's `env` on this method (drift-tested). */
  envPassthrough: boolean;
  fields: EnvField[];
  check?: EnvKeyCheck;
}

export interface ProviderEnvEntry {
  methods: EnvMethod[];
  /** Variables pi reads for this provider that the pane never asks for (Advanced only). */
  extraFields?: EnvField[];
}

const VERTEX_LOCATIONS = ["global", "us", "eu", "us-central1", "us-east4", "europe-west1", "europe-west4", "asia-northeast1"];
const AWS_REGIONS = ["us-east-1", "us-east-2", "us-west-2", "eu-central-1", "eu-west-1", "eu-west-3", "ap-northeast-1", "ap-southeast-2"];

const vertexLocation: EnvField = {
  name: "GOOGLE_CLOUD_LOCATION",
  label: "Region",
  kind: "select",
  required: true,
  options: VERTEX_LOCATIONS,
  default: "global",
};

export const PROVIDER_ENV_CATALOG: Readonly<Record<string, ProviderEnvEntry>> = {
  "google-vertex": {
    methods: [
      {
        id: "service-account",
        label: "Key file",
        key: "none",
        piLoginOption: "service-account",
        envPassthrough: true,
        fields: [
          { name: "GOOGLE_APPLICATION_CREDENTIALS", label: "Key file", kind: "file", required: true },
          { name: "GOOGLE_CLOUD_PROJECT", label: "Project", kind: "text", required: true, source: "keyFile" },
          vertexLocation,
        ],
      },
      {
        id: "adc",
        label: "gcloud login",
        key: "none",
        piLoginOption: "adc",
        envPassthrough: true,
        fields: [
          { name: "GOOGLE_CLOUD_PROJECT", label: "Project", kind: "text", required: true, source: "adc" },
          vertexLocation,
        ],
      },
      {
        id: "api-key",
        label: "API key",
        key: "required",
        piLoginOption: "api-key",
        envPassthrough: false,
        fields: [
          { name: "vertexProject", label: "Project", kind: "text", endpoint: true },
          { name: "vertexRegion", label: "Region", kind: "select", endpoint: true, options: ["global", ...VERTEX_REGIONS], default: "global" },
        ],
        check: { kind: "vertex-count-tokens", model: "gemini-2.5-flash" },
      },
    ],
    extraFields: [{ name: "GCLOUD_PROJECT", label: "Project (legacy name)", kind: "text" }],
  },
  "amazon-bedrock": {
    methods: [
      {
        id: "aws-profile",
        label: "AWS profile",
        key: "none",
        piLoginOption: "aws-profile",
        envPassthrough: true,
        fields: [
          { name: "AWS_PROFILE", label: "Profile", kind: "text", required: true, source: "awsProfile" },
          { name: "AWS_REGION", label: "Region", kind: "text", source: "awsProfile" },
        ],
      },
      {
        id: "bearer-token",
        label: "API key",
        key: "required",
        piLoginOption: "bearer-token",
        envPassthrough: true,
        fields: [{ name: "AWS_REGION", label: "Region", kind: "select", options: AWS_REGIONS, default: "us-east-1" }],
      },
      {
        id: "credential-chain",
        label: "Host login",
        key: "none",
        piLoginOption: "credential-chain",
        envPassthrough: false,
        fields: [],
      },
    ],
    extraFields: [
      { name: "AWS_ACCESS_KEY_ID", label: "Access key ID", kind: "secret" },
      { name: "AWS_SECRET_ACCESS_KEY", label: "Secret access key", kind: "secret" },
      { name: "AWS_SESSION_TOKEN", label: "Session token", kind: "secret" },
      { name: "AWS_BEARER_TOKEN_BEDROCK", label: "Bearer token", kind: "secret" },
      { name: "AWS_DEFAULT_REGION", label: "Default region", kind: "text" },
      { name: "AWS_BEDROCK_FORCE_CACHE", label: "Force prompt cache", kind: "flag" },
      { name: "AWS_BEDROCK_FORCE_HTTP1", label: "Force HTTP/1.1", kind: "flag" },
      { name: "AWS_BEDROCK_SKIP_AUTH", label: "Skip authentication", kind: "flag" },
      { name: "AWS_CONTAINER_CREDENTIALS_RELATIVE_URI", label: "Container credentials path", kind: "text" },
      { name: "AWS_CONTAINER_CREDENTIALS_FULL_URI", label: "Container credentials URL", kind: "text" },
      { name: "AWS_WEB_IDENTITY_TOKEN_FILE", label: "Web identity token file", kind: "file" },
    ],
  },
  azure: {
    methods: [
      {
        id: "api-key",
        label: "API key",
        key: "required",
        envPassthrough: true,
        fields: [
          { name: "AZURE_OPENAI_BASE_URL", label: "Endpoint URL", kind: "text", required: true, oneOfGroup: "endpoint" },
          { name: "AZURE_OPENAI_RESOURCE_NAME", label: "Resource name", kind: "text", required: true, oneOfGroup: "endpoint" },
          { name: "AZURE_OPENAI_API_VERSION", label: "API version", kind: "text" },
          { name: "AZURE_OPENAI_DEPLOYMENT_NAME_MAP", label: "Deployment map", kind: "text" },
        ],
      },
    ],
  },
  "cloudflare-workers-ai": {
    methods: [
      {
        id: "api-key",
        label: "API key",
        key: "required",
        envPassthrough: false,
        fields: [{ name: "CLOUDFLARE_ACCOUNT_ID", label: "Account ID", kind: "text", required: true }],
      },
    ],
  },
  "cloudflare-ai-gateway": {
    methods: [
      {
        id: "api-key",
        label: "API key",
        key: "required",
        envPassthrough: false,
        fields: [
          { name: "CLOUDFLARE_ACCOUNT_ID", label: "Account ID", kind: "text", required: true },
          { name: "CLOUDFLARE_GATEWAY_ID", label: "Gateway ID", kind: "text", required: true },
        ],
      },
    ],
  },
  anthropic: {
    methods: [
      { id: "api-key", label: "API key", key: "required", envPassthrough: true, fields: [] },
      {
        id: "federation",
        label: "Workload identity federation",
        key: "none",
        envPassthrough: false,
        fields: [
          { name: "ANTHROPIC_FEDERATION_RULE_ID", label: "Federation rule ID", kind: "text", required: true },
          { name: "ANTHROPIC_ORGANIZATION_ID", label: "Organization ID", kind: "text", required: true },
          { name: "ANTHROPIC_IDENTITY_TOKEN_FILE", label: "Identity token file", kind: "file", required: true },
          { name: "ANTHROPIC_WORKSPACE_ID", label: "Workspace ID", kind: "text" },
          { name: "ANTHROPIC_SERVICE_ACCOUNT_ID", label: "Service account ID", kind: "text" },
        ],
      },
    ],
  },
};

/**
 * The API-key variables pi-ai consults per provider (`env-api-keys.js`).
 * Always secret. Listed so they are catalogued (allowed despite the reserved
 * rule, masked as secrets) and drift-checked.
 */
export const PROVIDER_KEY_ENV: Readonly<Record<string, readonly string[]>> = {
  "ant-ling": ["ANT_LING_API_KEY"],
  anthropic: ["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_OAUTH_TOKEN", "ANTHROPIC_API_KEY"],
  azure: ["AZURE_OPENAI_API_KEY"],
  baseten: ["BASETEN_API_KEY"],
  cerebras: ["CEREBRAS_API_KEY"],
  "cloudflare-ai-gateway": ["CLOUDFLARE_API_KEY"],
  "cloudflare-workers-ai": ["CLOUDFLARE_API_KEY"],
  deepseek: ["DEEPSEEK_API_KEY"],
  fireworks: ["FIREWORKS_API_KEY"],
  "github-copilot": ["COPILOT_GITHUB_TOKEN"],
  google: ["GEMINI_API_KEY"],
  "google-vertex": ["GOOGLE_CLOUD_API_KEY"],
  groq: ["GROQ_API_KEY"],
  huggingface: ["HF_TOKEN"],
  "kimi-coding": ["KIMI_API_KEY"],
  meta: ["META_API_KEY"],
  minimax: ["MINIMAX_API_KEY"],
  "minimax-cn": ["MINIMAX_CN_API_KEY"],
  mistral: ["MISTRAL_API_KEY"],
  moonshotai: ["MOONSHOT_API_KEY"],
  "moonshotai-cn": ["MOONSHOT_API_KEY"],
  nvidia: ["NVIDIA_API_KEY"],
  openai: ["OPENAI_API_KEY"],
  opencode: ["OPENCODE_API_KEY"],
  "opencode-go": ["OPENCODE_API_KEY"],
  openrouter: ["OPENROUTER_API_KEY"],
  "qwen-token-plan": ["QWEN_TOKEN_PLAN_TEAM_API_KEY", "QWEN_TOKEN_PLAN_API_KEY"],
  "qwen-token-plan-cn": ["QWEN_TOKEN_PLAN_TEAM_CN_API_KEY", "QWEN_TOKEN_PLAN_CN_API_KEY"],
  "qwen-token-plan-individual": ["QWEN_TOKEN_PLAN_INDIVIDUAL_API_KEY", "QWEN_TOKEN_PLAN_API_KEY"],
  "qwen-token-plan-individual-cn": ["QWEN_TOKEN_PLAN_INDIVIDUAL_CN_API_KEY", "QWEN_TOKEN_PLAN_CN_API_KEY"],
  radius: ["RADIUS_API_KEY"],
  together: ["TOGETHER_API_KEY"],
  typesafe: ["TYPESAFE_API_KEY"],
  "vercel-ai-gateway": ["AI_GATEWAY_API_KEY"],
  xai: ["XAI_API_KEY"],
  xiaomi: ["XIAOMI_API_KEY"],
  "xiaomi-token-plan-ams": ["XIAOMI_TOKEN_PLAN_AMS_API_KEY"],
  "xiaomi-token-plan-cn": ["XIAOMI_TOKEN_PLAN_CN_API_KEY"],
  "xiaomi-token-plan-sgp": ["XIAOMI_TOKEN_PLAN_SGP_API_KEY"],
  zai: ["ZAI_API_KEY"],
  "zai-coding-cn": ["ZAI_CODING_CN_API_KEY"],
};

/** Variables pi reads for every provider that passes `env` (Advanced only). */
export const COMMON_ENV_FIELDS: readonly EnvField[] = [
  { name: "PI_CACHE_RETENTION", label: "Prompt cache retention", kind: "text" },
  { name: "HTTP_PROXY", label: "HTTP proxy", kind: "text" },
  { name: "HTTPS_PROXY", label: "HTTPS proxy", kind: "text" },
  { name: "NO_PROXY", label: "No proxy", kind: "text" },
];

/** The method every uncatalogued api-key provider has: a key, `env` passed (pi's `envApiKeyAuth`). */
const DEFAULT_METHOD: EnvMethod = { id: "api-key", label: "API key", key: "required", envPassthrough: true, fields: [] };

// ── Lookup ───────────────────────────────────────────────────────────────────

/** Catalogue id for a status-row id: the row id, else the `<id>-api` twin's bare id. */
const known = (id: string): boolean => Object.hasOwn(PROVIDER_ENV_CATALOG, id) || Object.hasOwn(PROVIDER_KEY_ENV, id);

export function catalogIdFor(rowId: string): string {
  if (known(rowId)) return rowId;
  if (rowId.endsWith("-api")) {
    const bare = rowId.slice(0, -"-api".length);
    if (known(bare)) return bare;
  }
  return rowId;
}

/** The catalogue entry for a provider (row id or bare id); `undefined` = uncatalogued. */
export function catalogEntry(providerId: string): ProviderEnvEntry | undefined {
  const id = catalogIdFor(providerId);
  return Object.hasOwn(PROVIDER_ENV_CATALOG, id) ? PROVIDER_ENV_CATALOG[id] : undefined;
}

/** The provider's methods: catalogued ones, else the single default API-key method. */
export function providerMethods(providerId: string): readonly EnvMethod[] {
  return catalogEntry(providerId)?.methods ?? [DEFAULT_METHOD];
}

/** Every catalogued field of a provider (methods, extras, common), by upper-cased name. */
function knownFields(providerId: string): Map<string, EnvField> {
  const id = catalogIdFor(providerId);
  const out = new Map<string, EnvField>();
  for (const f of COMMON_ENV_FIELDS) out.set(f.name.toUpperCase(), f);
  for (const name of Object.hasOwn(PROVIDER_KEY_ENV, id) ? PROVIDER_KEY_ENV[id] : []) out.set(name, { name, label: name, kind: "secret" });
  const entry = catalogEntry(id);
  for (const m of entry?.methods ?? []) for (const f of m.fields) if (!f.endpoint) out.set(f.name.toUpperCase(), f);
  for (const f of entry?.extraFields ?? []) out.set(f.name.toUpperCase(), f);
  return out;
}

/** The catalogued field for `name` (case-insensitive), if any. */
export function catalogField(providerId: string, name: string): EnvField | undefined {
  return knownFields(providerId).get(name.toUpperCase());
}

// ── Validation (D4) ──────────────────────────────────────────────────────────

const ENV_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const PROTOTYPE_NAMES = new Set(["__proto__", "constructor", "prototype"]);

export const ENV_MAX_VARS = 64;
export const ENV_MAX_NAME_LENGTH = 128;
export const ENV_MAX_VALUE_LENGTH = 8192;

export type EnvNameError = "provider_auth.env_name_invalid" | "provider_auth.env_name_reserved";

/**
 * `null` when `name` may be set on `providerId`'s credential. The reserved
 * rule is the vault's (`isReservedEnvName`, case-insensitive); a name the
 * catalogue lists for that provider, or a common variable, is allowed anyway.
 */
export function validateEnvName(providerId: string, name: string): EnvNameError | null {
  if (!ENV_NAME_PATTERN.test(name) || PROTOTYPE_NAMES.has(name)) return "provider_auth.env_name_invalid";
  if (isReservedEnvName(name) && !catalogField(providerId, name)) return "provider_auth.env_name_reserved";
  return null;
}

// ── Masking (D5) ─────────────────────────────────────────────────────────────

/** A URL carrying user information (`scheme://user[:pass]@host`). */
function hasUrlUserinfo(value: string): boolean {
  return /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[^/@\s]*@/.test(value.trim());
}

/** Whether a stored value must never leave the server. */
export function isSecretEnv(providerId: string, name: string, value: string): boolean {
  const field = catalogField(providerId, name);
  if (!field || field.kind === "secret") return true;
  return hasUrlUserinfo(value);
}

// ── Method detection / completeness (D5) ─────────────────────────────────────

function isSet(env: Readonly<Record<string, string>>, name: string): boolean {
  return typeof env[name] === "string" && env[name] !== "";
}

/** Required names of `method` not set in `env`; a one-of group counts once (reported by its first name). */
export function missingFields(method: EnvMethod, env: Readonly<Record<string, string>>): string[] {
  const missing: string[] = [];
  const groups = new Map<string, EnvField[]>();
  for (const f of method.fields) {
    if (!f.required) continue;
    if (f.oneOfGroup) {
      const g = groups.get(f.oneOfGroup);
      if (g) g.push(f);
      else groups.set(f.oneOfGroup, [f]);
    } else if (!isSet(env, f.name)) {
      missing.push(f.name);
    }
  }
  for (const g of groups.values()) {
    if (!g.some((f) => isSet(env, f.name))) missing.push(g[0].name);
  }
  return missing;
}

/**
 * The sign-in method a stored credential uses: the key-required method when a
 * key is stored; else the first key-less method whose required fields are all
 * set; else the method sharing the most names with `env`; else none.
 */
export function detectMethod(
  providerId: string,
  stored: { hasKey: boolean; env: Readonly<Record<string, string>> },
): EnvMethod | undefined {
  const methods = catalogEntry(providerId)?.methods;
  if (!methods) return undefined;
  if (stored.hasKey) return methods.find((m) => m.key === "required") ?? methods.find((m) => m.key !== "none");
  const keyless = methods.filter((m) => m.key !== "required");
  const complete = keyless.find((m) => missingFields(m, stored.env).length === 0);
  if (complete) return complete;
  let best: EnvMethod | undefined;
  let bestScore = 0;
  for (const m of methods) {
    const score = m.fields.filter((f) => isSet(stored.env, f.name)).length;
    if (score > bestScore) {
      best = m;
      bestScore = score;
    }
  }
  return best;
}
