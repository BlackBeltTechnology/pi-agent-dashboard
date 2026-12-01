/**
 * Host detection for the provider settings pane: what the dashboard host
 * already has for a provider (gcloud ADC login, AWS profiles, AWS credentials
 * in the environment / a role), and the catalogue method to preselect.
 *
 * Reads the same locations pi reads, as the account the server runs as. Every
 * file is size-capped (64 KiB); unreadable or malformed → not found. Returns
 * names, regions, project ids and account emails only — never a key, token,
 * secret or file contents (the AWS credentials file contributes section names
 * only). Pure parsers + one I/O wrapper. See change: add-provider-env-config (D6).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ProviderHostDetect } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";

const HOST_FILE_MAX_BYTES = 64 * 1024;

// ── Pure parsers ─────────────────────────────────────────────────────────────

/** INI sections → key/value maps. `null` when any line is not blank, comment, section or `key = value`. */
export function parseIni(text: string): Map<string, Record<string, string>> | null {
  const out = new Map<string, Record<string, string>>();
  let current: Record<string, string> | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#") || line.startsWith(";")) continue;
    const section = /^\[([^\]]+)\]$/.exec(line);
    if (section) {
      const name = section[1].trim();
      current = out.get(name) ?? Object.create(null);
      out.set(name, current as Record<string, string>);
      continue;
    }
    const eq = line.indexOf("=");
    if (eq > 0) {
      // Indented continuation lines (AWS nested settings) land in the same section.
      if (current) current[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
      continue;
    }
    if (/^\s/.test(raw)) continue;
    return null;
  }
  return out;
}

interface AdcInfo {
  type: string;
  quotaProject?: string;
  account?: string;
}

/** Application Default Credentials JSON → type, quota project, service-account email. */
function parseAdc(text: string): AdcInfo | null {
  try {
    const j = JSON.parse(text) as Record<string, unknown>;
    if (!j || typeof j !== "object" || Array.isArray(j) || typeof j.type !== "string") return null;
    const info: AdcInfo = { type: j.type };
    if (typeof j.quota_project_id === "string" && j.quota_project_id) info.quotaProject = j.quota_project_id;
    if (typeof j.client_email === "string" && j.client_email) info.account = j.client_email;
    return info;
  } catch {
    return null;
  }
}

/** AWS profiles: config sections (`[profile x]` → x, `[default]`) with region, then credentials-only names. */
function parseAwsProfiles(configText: string | null, credentialsText: string | null): { name: string; region?: string }[] {
  const profiles: { name: string; region?: string }[] = [];
  const seen = new Set<string>();
  const config = configText === null ? null : parseIni(configText);
  for (const [section, values] of config ?? []) {
    let name: string | null = null;
    if (section === "default") name = "default";
    else if (section.startsWith("profile ")) name = section.slice("profile ".length).trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    profiles.push(values.region ? { name, region: values.region } : { name });
  }
  const credentials = credentialsText === null ? null : parseIni(credentialsText);
  for (const section of credentials?.keys() ?? []) {
    const name = section.trim();
    if (!name || seen.has(name)) continue;
    seen.add(name);
    profiles.push({ name });
  }
  return profiles;
}

// ── I/O wrapper ──────────────────────────────────────────────────────────────

export interface HostDetectDeps {
  env?: Readonly<Record<string, string | undefined>>;
  home?: string;
}

/** Read a small regular file, else `null` (missing, too large, not a file, unreadable). */
function readSmallFile(file: string): string | null {
  try {
    const st = fs.statSync(file);
    if (!st.isFile() || st.size > HOST_FILE_MAX_BYTES) return null;
    return fs.readFileSync(file, "utf-8");
  } catch {
    return null;
  }
}

function detectVertex(env: HostDetectDeps["env"] & object, home: string): ProviderHostDetect {
  const adcPath = env.GOOGLE_APPLICATION_CREDENTIALS || path.join(home, ".config", "gcloud", "application_default_credentials.json");
  const adcText = readSmallFile(adcPath);
  const adc = adcText === null ? null : parseAdc(adcText);
  if (!adc) return { suggested: "service-account" };
  let project = adc.quotaProject;
  if (!project) {
    const gcloudDir = path.join(home, ".config", "gcloud");
    const active = env.CLOUDSDK_ACTIVE_CONFIG_NAME || readSmallFile(path.join(gcloudDir, "active_config"))?.trim() || "default";
    if (/^[A-Za-z0-9_.-]+$/.test(active)) {
      const cfgText = readSmallFile(path.join(gcloudDir, "configurations", `config_${active}`));
      const cfg = cfgText === null ? null : parseIni(cfgText);
      const p = cfg?.get("core")?.project;
      if (p) project = p;
    }
  }
  const found: { project?: string; account?: string } = {};
  if (project) found.project = project;
  if (adc.account) found.account = adc.account;
  return { adc: found, suggested: "adc" };
}

function detectBedrock(env: HostDetectDeps["env"] & object, home: string): ProviderHostDetect {
  const configText = readSmallFile(env.AWS_CONFIG_FILE || path.join(home, ".aws", "config"));
  const credentialsText = readSmallFile(env.AWS_SHARED_CREDENTIALS_FILE || path.join(home, ".aws", "credentials"));
  const profiles = parseAwsProfiles(configText, credentialsText);
  let chain: ProviderHostDetect["chain"];
  if (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY) chain = "environment";
  else if (env.AWS_CONTAINER_CREDENTIALS_RELATIVE_URI || env.AWS_CONTAINER_CREDENTIALS_FULL_URI) chain = "container role";
  else if (env.AWS_WEB_IDENTITY_TOKEN_FILE) chain = "web identity";
  const out: ProviderHostDetect = { profiles };
  if (chain) out.chain = chain;
  out.suggested = profiles.length > 0 ? "aws-profile" : chain ? "credential-chain" : "bearer-token";
  return out;
}

/** What the host has for `provider` (bare catalogue id). Unknown providers → `{}`. */
export function detectHost(provider: string, deps: HostDetectDeps = {}): ProviderHostDetect {
  const env = deps.env ?? process.env;
  const home = deps.home ?? os.homedir();
  if (provider === "google-vertex") return detectVertex(env, home);
  if (provider === "amazon-bedrock") return detectBedrock(env, home);
  return {};
}
