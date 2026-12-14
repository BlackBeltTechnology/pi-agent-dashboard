/**
 * Client API for /api/plugins activation endpoints.
 * See change: add-plugin-activation-ui.
 */
import type { SettingsPlacement } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/manifest-types.js";
import type {
  PluginClientStatus,
  PluginDiscoverySource,
  PluginShadowedCopy,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/plugin-status.js";
import { getApiBase } from "../api/api-context.js";

export interface PluginRequirementReport {
  piExtensions: { name: string; satisfied: boolean; warning?: string }[];
  binaries: { name: string; satisfied: boolean; resolvedPath?: string }[];
  services: { name: string; satisfied: boolean; error?: string }[];
  /** Absolute-path existence probes. See change: add-apple-tools-imcp-plugin. */
  paths: { name: string; satisfied: boolean }[];
}

export interface PluginRowStatus {
  id: string;
  displayName: string;
  enabled: boolean;
  loaded: boolean;
  error?: string;
  claims: number;
  requirements?: PluginRequirementReport;
  missingRequirements?: string[];
  /** Discovery source (absent on an older server). See change: decouple-plugins-from-core. */
  source?: PluginDiscoverySource;
  /** Losing duplicates of this id; rendered as a sub-line of the winning row. */
  shadowed?: PluginShadowedCopy[];
  /** The running copy is stale, or a re-enabled plugin's server entry is not loaded: restart to apply. */
  restartRequired?: boolean;
  /** Client delivery; `refused` + `refusedReason` explains a refusal. */
  client?: PluginClientStatus;
  /** The manifest's `platforms` omits the host OS: not loaded, no error. See change: add-platform-scoped-plugin-requirements. */
  unsupportedPlatform?: boolean;
  /** Host OS (`process.platform`), set with `unsupportedPlatform`. */
  hostPlatform?: string;
}

export interface PluginRow {
  id: string;
  /** Absolute directory the plugin was discovered from ("" when unknown). */
  packageDir?: string;
  displayName: string;
  priority: number;
  /**
   * True iff the plugin's npm package is in the `@blackbelt-technology/`
   * scope (server-computed; absent on older servers => treat as false).
   * See change: promote-model-roles-settings.
   */
  firstParty?: boolean;
  hasServer: boolean;
  hasBridge: boolean;
  hasClient: boolean;
  claims: Array<{
    slot: string;
    component?: string;
    tab?: string;
    command?: string;
    toolName?: string;
    /** settings-section nav promotion hint. See change: promote-model-roles-settings. */
    nav?: { group: string; label: string; description?: string; order?: number };
    /** settings-section placement (addons | rail | embed). See change: settings-plugin-page-placement-seam. */
    placement?: SettingsPlacement;
  }>;
  requires?: {
    piExtensions?: string[];
    binaries?: string[];
    services?: string[];
    paths?: string[];
  } | null;
  /** Plugin ids this plugin depends on (verbatim from manifest). */
  dependsOn?: string[];
  /** Plugin ids that transitively depend on this plugin (computed). */
  dependents?: string[];
  /** Validated manifest `searchEntries` (plain text; settings search). See change: settings-hotfix. */
  searchEntries?: Array<{ label: string; configKey?: string; keywords?: string[] }>;
  status: PluginRowStatus | null;
}

export interface TogglePluginResult {
  restartRequired: boolean;
  cascade?: {
    enable?: string[];
    disable?: string[];
  };
}

export interface TogglePluginBlocked {
  blockers: string[];
}

export class TogglePluginBlockedError extends Error {
  public readonly blockers: string[];

  constructor(blockers: string[]) {
    super(`Cannot enable plugin: missing deps ${blockers.join(", ")}`);
    this.blockers = blockers;
    this.name = "TogglePluginBlockedError";
  }
}

/**
 * Persist a partial plugin config via the canonical route.
 * `POST /api/config/plugins/:id` validates against the plugin's configSchema,
 * merges, applies defaults, persists, and broadcasts `plugin_config_update`.
 * Rejects on non-2xx (404 unknown / 409 disabled / 400 schema-invalid) so the
 * settings draft `commit()` can stay dirty + surface the error.
 * See change: fix-plugin-config-write-persistence.
 */
export async function writePluginConfig(
  id: string,
  config: Record<string, unknown>,
): Promise<void> {
  const res = await fetch(`${getApiBase()}/api/config/plugins/${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(config),
  });
  if (!res.ok) {
    let msg = `${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) msg = String(body.error);
    } catch {
      /* empty */
    }
    throw new Error(`POST /api/config/plugins/${id} failed: ${msg}`);
  }
}

/**
 * Route a plugin `send` message: `plugin_config_write` persists via the
 * canonical REST route (returning the awaitable POST so `commit()` can reject);
 * everything else passes through to the WebSocket transport. Generic by `id` —
 * every plugin auto-handled, no per-plugin branching.
 * See change: fix-plugin-config-write-persistence.
 */
export function dispatchPluginMessage(
  msg: unknown,
  wsSend: (message: unknown) => void,
): void | Promise<void> {
  const m = msg as { type?: string; id?: string; config?: Record<string, unknown> };
  if (m?.type === "plugin_config_write" && typeof m.id === "string") {
    return writePluginConfig(m.id, m.config ?? {});
  }
  return wsSend(msg);
}

export async function listPlugins(): Promise<PluginRow[]> {
  const res = await fetch(`${getApiBase()}/api/plugins`);
  if (!res.ok) throw new Error(`GET /api/plugins failed: ${res.status}`);
  const body = (await res.json()) as { success: boolean; plugins: PluginRow[] };
  return body.plugins ?? [];
}

export async function togglePlugin(
  id: string,
  enabled: boolean,
): Promise<TogglePluginResult> {
  const res = await fetch(`${getApiBase()}/api/plugins/${encodeURIComponent(id)}/toggle`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled }),
  });
  if (res.status === 409) {
    let body: { reason?: string; blockers?: string[] } = {};
    try {
      body = await res.json();
    } catch {
      /* empty */
    }
    if (body.reason === "blockers" && Array.isArray(body.blockers)) {
      throw new TogglePluginBlockedError(body.blockers);
    }
  }
  if (!res.ok) {
    let msg = `${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) msg = String(body.error);
    } catch {
      /* empty */
    }
    throw new Error(`POST /api/plugins/${id}/toggle failed: ${msg}`);
  }
  return (await res.json()) as TogglePluginResult;
}

/** Error from a plugin-trust call; `code` is the server's machine reason (`local_only`, `stale_hash`) when sent. */
export class PluginTrustError extends Error {
  readonly status: number;
  readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "PluginTrustError";
    this.status = status;
    this.code = code;
  }
}

async function trustCall(id: string, method: "POST" | "DELETE", body?: Record<string, unknown>): Promise<void> {
  const res = await fetch(`${getApiBase()}/api/plugins/${encodeURIComponent(id)}/trust`, {
    method,
    ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
  });
  if (res.ok) return;
  let code: string | undefined;
  let message = `${res.status}`;
  try {
    const parsed = (await res.json()) as { error?: string; message?: string };
    code = parsed.error;
    message = parsed.message ?? parsed.error ?? message;
  } catch {
    /* empty */
  }
  throw new PluginTrustError(message, res.status, code);
}

/** Pin the plugin's client bundle to `sha256` (the hash the operator was shown). 409 `stale_hash` = it changed meanwhile. */
export function trustPluginClient(id: string, sha256: string): Promise<void> {
  return trustCall(id, "POST", { sha256 });
}

/** Trust a `pi-package` plugin's server entry. */
export function trustPluginServer(id: string): Promise<void> {
  return trustCall(id, "POST", { server: true });
}

/** Drop the whole trust entry (client pin and server grant). */
export function revokePluginTrust(id: string): Promise<void> {
  return trustCall(id, "DELETE");
}
