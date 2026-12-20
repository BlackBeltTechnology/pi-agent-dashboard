/**
 * Builds the `status` snapshot pushed to a FIRST-PARTY home frame. Every output field is
 * constructed from scratch from a tolerant `unknown` source — nothing is copied by
 * spreading — so an extra field on a source object (token, URL, path, header) cannot reach
 * the frame. String values that could carry a URL or a path are dropped, not redacted.
 *
 * The field set is `HOME_STATUS_FIELDS` (shared). Adding a field needs a spec change.
 *
 * See change: add-welcome-tutorial (home-frame-bridge spec, design D4).
 */
import type { HomeStatusModelRow, HomeStatusSnapshot } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";

const MAX_MODELS = 500;
const MAX_PLUGINS = 200;
const MAX_ROLES = 64;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Non-negative finite number, else 0. */
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : 0);
const int = (v: unknown): number => Math.floor(num(v));

const PLUGIN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,99}$/;
const ROLE_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
const MODALITY_RE = /^[a-z][a-z0-9_-]{0,19}$/;
const TOKEN_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
/** `provider/id[:level]`: no whitespace, no leading slash, no `//` (URL or path), no `..`. */
const REF_RE = /^[A-Za-z0-9][A-Za-z0-9._:@+/-]{0,199}$/;

function isSafeRef(s: unknown): s is string {
  return typeof s === "string" && REF_RE.test(s) && !s.includes("//") && !s.includes("..") && !s.includes("://") && s.includes("/");
}

/** Vendor family used by "review family ≠ coding family". Falls back to the provider id. */
export function modelFamily(provider: string, id: string): string {
  const lower = id.toLowerCase();
  const rest = lower.startsWith(`${provider.toLowerCase()}/`) ? lower.slice(provider.length + 1) : lower;
  if (/claude/.test(rest)) return "anthropic";
  if (/(^|\/)(gpt|chatgpt|codex|o[1-9](\b|-))/.test(rest)) return "openai";
  if (/gemini|gemma/.test(rest)) return "google";
  if (/llama/.test(rest)) return "meta";
  if (/mistral|mixtral|codestral|devstral|magistral/.test(rest)) return "mistral";
  if (/deepseek/.test(rest)) return "deepseek";
  if (/qwen/.test(rest)) return "qwen";
  if (/grok/.test(rest)) return "xai";
  if (/glm/.test(rest)) return "zhipu";
  if (/kimi|moonshot/.test(rest)) return "moonshot";
  if (/minimax/.test(rest)) return "minimax";
  const p = provider.toLowerCase();
  return TOKEN_RE.test(p) ? p : "unknown";
}

function buildModels(raw: unknown): HomeStatusModelRow[] {
  if (!Array.isArray(raw)) return [];
  const out: HomeStatusModelRow[] = [];
  for (const m of raw) {
    if (out.length >= MAX_MODELS) break;
    if (!isRecord(m) || !isSafeRef(m.id)) continue;
    const provider = typeof m.provider === "string" && TOKEN_RE.test(m.provider) ? m.provider : (m.id.split("/")[0] ?? "");
    const cost = isRecord(m.cost) ? m.cost : {};
    out.push({
      id: m.id,
      family: modelFamily(provider, m.id),
      input: Array.isArray(m.input) ? m.input.filter((x): x is string => typeof x === "string" && MODALITY_RE.test(x)).slice(0, 8) : [],
      reasoning: m.reasoning === true,
      contextWindow: int(m.contextWindow),
      maxOutput: int(m.maxTokens),
      costIn: num(cost.input),
      costOut: num(cost.output),
    });
  }
  return out;
}

function buildPlugins(raw: unknown): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!Array.isArray(raw)) return out;
  for (const p of raw.slice(0, MAX_PLUGINS)) {
    if (!isRecord(p) || typeof p.id !== "string" || !PLUGIN_ID_RE.test(p.id)) continue;
    out[p.id] = p.enabled !== false;
  }
  return out;
}

function buildRoles(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(raw)) return out;
  for (const [name, ref] of Object.entries(raw).slice(0, MAX_ROLES)) {
    if (ROLE_NAME_RE.test(name) && isSafeRef(ref)) out[name] = ref;
  }
  return out;
}

const TUNNEL_STATUSES = new Set(["active", "inactive", "unavailable"]);

function buildTunnel(raw: unknown): HomeStatusSnapshot["tunnel"] {
  const t = isRecord(raw) ? raw : {};
  return {
    status: typeof t.status === "string" && TUNNEL_STATUSES.has(t.status) ? t.status : "inactive",
    provider: typeof t.provider === "string" && TOKEN_RE.test(t.provider) ? t.provider : "none",
  };
}

/** Raw inputs, deliberately untyped: the builder is the trust boundary, not the callers. */
export interface HomeStatusSource {
  providersConnected?: unknown;
  pinnedCount?: unknown;
  sessionCount?: unknown;
  /** Array of `{id, enabled?}` (the `/api/health` plugin status rows). */
  plugins?: unknown;
  /** `{status, provider}`. Any other key (URL, token) is ignored. */
  tunnel?: unknown;
  /** A count, or the device list (its length is used). */
  pairedDevices?: unknown;
  authConfigured?: unknown;
  /** `/api/health` → `trustPosture`; `null`/absent = not disclosed. Presence means the server ships the loopback-inert fix. */
  trustPosture?: unknown;
  /** `/api/models` rows. */
  models?: unknown;
  /** Role → `provider/id[:level]`. */
  roles?: unknown;
}

export function buildHomeStatus(src: HomeStatusSource): HomeStatusSnapshot {
  const posture = isRecord(src.trustPosture) ? src.trustPosture : null;
  return {
    providersConnected: int(src.providersConnected),
    pinnedCount: int(src.pinnedCount),
    sessionCount: int(src.sessionCount),
    plugins: buildPlugins(src.plugins),
    tunnel: buildTunnel(src.tunnel),
    pairedDevices: Array.isArray(src.pairedDevices) ? src.pairedDevices.length : int(src.pairedDevices),
    authConfigured: src.authConfigured === true,
    trustedHasLoopback: posture?.trustedHasLoopback === true,
    features: { remoteAccessSafe: posture !== null },
    models: buildModels(src.models),
    roles: buildRoles(src.roles),
  };
}

/** `GET /api/roles` live rows → role → ref map (assigned rows only; level appended as `:level`). */
export function rolesFromRows(
  rows: ReadonlyArray<{ role: string; assigned: boolean; model?: string; thinkingLevel?: string }> | null,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows ?? []) {
    if (!r.assigned || !r.model) continue;
    out[r.role] = r.thinkingLevel ? `${r.model}:${r.thinkingLevel}` : r.model;
  }
  return out;
}

/**
 * Browser alias registry entries → alias → ref map (assigned aliases only; the
 * provider's literal verbatim, level included). Same map `rolesFromRows` built
 * from `GET /api/roles`. See change: extract-roles-from-core (D3, D10).
 */
export function rolesFromAliases(entries: ReadonlyArray<{ name: string; literal?: string }>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of entries) if (e.literal) out[e.name] = e.literal;
  return out;
}
