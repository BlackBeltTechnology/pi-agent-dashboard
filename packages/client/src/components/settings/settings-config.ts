// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import type { HostGateMode } from "@blackbelt-technology/pi-dashboard-shared/host-admission.js";
import { DEFAULT_MEMORY_LIMITS } from "@blackbelt-technology/pi-dashboard-shared/memory-limits.js";
import { DEFAULT_SUDO_CREDENTIAL_PROMPT, type SudoCredentialPromptConfig } from "@blackbelt-technology/pi-dashboard-shared/sudo-credential.js";
import type { BindReachability, TrustSuggestion } from "../../lib/gateway/gateway-config-ops.js";


export interface ProviderConfig {
  clientId: string;
  clientSecret: string;
  issuerUrl?: string;
  name?: string;
}

export interface AuthConfig {
  secret: string;
  providers: Record<string, ProviderConfig>;
  allowedUsers?: string[];
  bypassUrls?: string[];
  bypassHosts?: string[];
  /**
   * Public origin OAuth providers call back to, overriding the tunnel /
   * localhost base. See change: config-override-oauth-redirect-base.
   */
  redirectBaseUrl?: string;
}

/** One entry of `GET /api/auth/diagnostics` `openEnrolment`: `refused` = public IdP, login refused. */
export interface OpenEnrolmentEntry {
  provider: string;
  mode: "refused" | "open";
}

export interface MemoryLimitsConfig {
  maxEventsPerSession: number;
  maxStringFieldSize: number;
  maxWsBufferBytes: number;
  /**
   * Per-session aggregate serialized-byte budget, in BYTES (control is MiB).
   * See change: bound-event-store-by-bytes (D5).
   */
  maxBytesPerSession: number;
  /**
   * Global aggregate serialized-byte budget across all sessions, in BYTES
   * (control is MiB). See change: bound-event-store-by-bytes (D7).
   */
  maxTotalEventBytes: number;
  /**
   * Max resident session buffers. See change: bound-event-store-by-bytes (D8).
   */
  maxCachedSessions: number;
  /** See change: lazy-load-session-history. */
  maxReplayEvents: number;
  /** See change: add-tail-only-replay-window (D10). */
  replayWindowMode: "head-tail" | "tail-only";
}

/**
 * Seed for the `!c.memoryLimits` branches below. Extracted so a new field can
 * never be added to the interface and forgotten in one of four literals —
 * which would silently drop the other three values on save.
 */
export const MEMORY_LIMITS_SEED: MemoryLimitsConfig = {
  maxEventsPerSession: 200,
  maxStringFieldSize: 4000,
  maxWsBufferBytes: 4194304,
  maxBytesPerSession: DEFAULT_MEMORY_LIMITS.maxBytesPerSession,
  maxTotalEventBytes: DEFAULT_MEMORY_LIMITS.maxTotalEventBytes,
  maxCachedSessions: DEFAULT_MEMORY_LIMITS.maxCachedSessions,
  maxReplayEvents: DEFAULT_MEMORY_LIMITS.maxReplayEvents,
  replayWindowMode: DEFAULT_MEMORY_LIMITS.replayWindowMode,
};

/** Bytes per mebibyte — the Memory Limits byte controls display in MiB. */
export const MIB = 1024 * 1024;

export interface NetworkInterfaceInfo {
  name: string;
  address: string;
  netmask: string;
  cidr: string;
  /** Human-meaningful name (`tailnet`), falling back to the device name. */
  label?: string;
  /** True for a `/32` NIC — it covers its own address only. */
  pointToPoint?: boolean;
  /** Trust offers this interface can honestly make; empty = unofferable. */
  suggestions?: TrustSuggestion[];
}

export interface Config {
  port: number;
  piPort: number;
  /** Listen interface for HTTP + pi gateway. Default "127.0.0.1". See change: configurable-bind-host. */
  bindHost?: string;
  autoStart: boolean;
  autoShutdown: boolean;
  shutdownIdleSeconds: number;
  spawnStrategy: string;
  /** Reattach placement policy. See change: reattach-move-to-front. */
  reattachPlacement?: "preserve" | "streaming-only" | "always";
  reopenSessionsAfterShutdown?: "off" | "ask" | "auto";
  /** Move completed/ended sessions to front of their tier. See change: simplify-session-card-ordering. */
  completedFirst?: boolean;
  /** Move ask_user sessions to front of active tier. See change: simplify-session-card-ordering. */
  questionFirst?: boolean;
  /** Sidebar folder list behavior; absent = classic. See change: add-focus-mode-and-card-block-toggles. */
  folderListMode?: "classic" | "accordion";
  /** Accordion: unfocused folders with attention-demanding sessions peek open. Default true. */
  folderAttentionPeek?: boolean;
  /** Timeout for ask_user prompts in seconds; -1 (or <=0) disables timeout. */
  askUserPromptTimeoutSeconds?: number;
  /** How long (ms) to wait for spawned pi to connect before a warning. Default 30000. See change: spawn-failure-diagnostics. */
  spawnRegisterTimeoutMs?: number;
  /** Editor pane tuning. See change: gate-changed-on-disk-by-content. */
  editor?: { largeFileLimitMb?: number };
  tunnel: {
    enabled: boolean;
    reservedToken?: string;
    watchdog?: {
      enabled: boolean;
      intervalMs: number;
      failureThreshold: number;
      probeTimeoutMs: number;
    };
  };
  devBuildOnReload: boolean;
  defaultModel: string;
  /** Default thinking level for brand-new sessions. "" = do not override. See change: add-default-thinking-level. */
  defaultThinkingLevel: string;
  /** Display name for the PWA app label. See change: add-dynamic-pwa-manifest-naming. */
  dashboardName?: string;
  auth?: AuthConfig;
  memoryLimits: MemoryLimitsConfig;
  /**
   * V8 heap sizing for spawned pi SESSIONS — NOT the event store (that is
   * `memoryLimits` above, a different concern with a confusingly similar name).
   * Applies to the next spawn. See change: bound-session-heap-and-gc-telemetry.
   */
  sessionHeap?: { maxOldSpaceMb?: number; initialOldSpaceMb?: number; maxSemiSpaceMb?: number };
  /** V8 heap sizing for the dashboard SERVER. Cold-start only. */
  serverHeap?: { maxOldSpaceMb?: number };
  trustedNetworks?: string[];
  /**
   * How a network match is treated (`pair` | `legacy`). An unrecognised stored
   * string is carried through untouched. See change: retire-trusted-networks-bypass.
   */
  network?: { trustMode?: string; trustModeOrigin?: string };
  /** Only `acceptLanRequests` is edited here (Security ▸ Network access). */
  pairing?: { acceptLanRequests?: boolean };
  /**
   * Bare hostnames the Host gate additionally admits (`allowedHosts`). Bound
   * to the Security ▸ Allowed hostnames editor; written whole by Save.
   * See change: add-host-allowlist-admission.
   */
  allowedHosts?: string[];
  /** Host-gate rollout mode; `PI_DASHBOARD_HOST_GATE` overrides it server-side. */
  hostGate?: { mode: HostGateMode };
  /** Agent path gate (ask before out-of-workspace read/write/edit). See change: ask-agent-file-access-in-chat. */
  agentPathGate?: { enabled: boolean; timeoutSeconds: number };
  /** Computed by GET /api/config (never persisted): `PI_DASHBOARD_AGENT_PATH_GATE` as set on the server. */
  agentPathGateEnvOverride?: "on" | "off" | null;
  /** Sudo password prompt (default on). See change: add-sudo-credential-prompt. */
  sudoCredentialPrompt?: SudoCredentialPromptConfig;
  /** Raw stored security knobs; `trustedTypes` is `off | report | enforce` when valid. See change: enforce-trusted-types-default. */
  security?: { trustedTypes?: unknown };
  /** Computed by GET /api/config (never persisted): the recognized `PI_DASHBOARD_TRUSTED_TYPES` value, or null. */
  trustedTypesEnvOverride?: "off" | "report" | "enforce" | null;
  /** Recognised `PI_DASHBOARD_HOST_GATE` (computed, never persisted). */
  hostGateEnvOverride?: "report" | "enforce" | null;
  openspec?: {
    enabled?: boolean;
    pollIntervalSeconds?: number;
    maxConcurrentSpawns?: number;
    changeDetection?: "mtime" | "always";
    jitterSeconds?: number;
    /** See change: add-pi-spec-driven-schema. */
    workflowSchema?: { defaultForNewProjects?: boolean };
  };
  /** Dashboard model proxy config. See change: add-dashboard-model-proxy. */
  modelProxy?: Record<string, any>;
  /** UI preference: show worktree spawn buttons in folder + OpenSpec rows. Default true. See change: openspec-worktree-spawn-button. */
  gitWorktreeEnabled?: boolean;
  /** Session-list archive policy (archive-sessions-lazy-load). Optional —
   * server defaults archiveAfterDays=30, archiveSweepIntervalMinutes=60. */
  sessionList?: {
    archiveAfterDays?: number;
    archiveSweepIntervalMinutes?: number;
  };
  /** Windows-only git/bash source. See change: embed-git-bash-on-windows. */
  windowsGitSource?: "auto" | "host" | "bundled";
  windowsBashSource?: "bundled" | "host";
  /** Keeper log behavior — gates capture of pi stdout/stderr into keeper-<id>.log. Default off. See change: add-keeper-output-capture-toggle. */
  keeperLog?: { capturePiOutput?: boolean };
  /**
   * COMPUTED, never persisted. The bind host this process actually bound, the
   * one the next start would bind, and the trusted entries that bind host
   * cannot serve. See change: warn-unreachable-trusted-networks.
   */
  reachability?: BindReachability | null;
}

export const DEFAULT_OPENSPEC_UI = {
  enabled: true,
  pollIntervalSeconds: 30,
  maxConcurrentSpawns: 3,
  changeDetection: "mtime" as const,
  jitterSeconds: 5,
};

export const PROVIDER_LABELS: Record<string, string> = {
  github: "GitHub",
  google: "Google",
  keycloak: "Keycloak",
  oidc: "OIDC (Generic)",
};

export const NEEDS_ISSUER = new Set(["keycloak", "oidc"]);

/** A whole number of MB in 1–256 (the server clamp is only a backstop), else null. */
export function parseEditorLimitMb(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d+$/.test(t)) return null;
  const v = Number(t);
  return v >= 1 && v <= 256 ? v : null;
}

// Maps each config-diff key to the settings page it renders on, so the nav
// rail can show a per-page dirty dot. See change: unify-settings-save-contract.
export const CONFIG_FIELD_PAGE: Record<string, string> = {
  port: "server", piPort: "server", bindHost: "server", autoShutdown: "server", shutdownIdleSeconds: "server",
  // `tunnel.*` (incl. `tunnel.watchdog.*`) is edited on Remote access; Server renders no tunnel field.
  tunnel: "remote-access", memoryLimits: "server",
  // TOP-LEVEL keys, because page attribution resolves per top-level key: one
  // shared `heapLimits` block would strand the session fields on the Server
  // page. See change: bound-session-heap-and-gc-telemetry (D7).
  serverHeap: "server", sessionHeap: "sessions",
  spawnStrategy: "sessions", reattachPlacement: "sessions", reopenSessionsAfterShutdown: "sessions", completedFirst: "sessions",
  folderListMode: "sessions", folderAttentionPeek: "sessions",
  questionFirst: "sessions", askUserPromptTimeoutSeconds: "sessions", spawnRegisterTimeoutMs: "sessions", sessionList: "sessions",
  gitWorktreeEnabled: "sessions", dashboardName: "appearance", defaultModel: "default-model", defaultThinkingLevel: "default-model",
  windowsGitSource: "sessions", windowsBashSource: "sessions", autoStart: "sessions", editor: "chat",
  trustedNetworks: "devices", network: "devices", pairing: "devices",
  // `auth` spans three pages; resolved per field by `CONFIG_AUTH_FIELD_PAGE` (this entry is the fallback).
  auth: "remote-access",
  allowedHosts: "security-overview", hostGate: "security-overview", security: "security-overview",
  agentPathGate: "folder-access", sudoCredentialPrompt: "secrets",
  modelProxy: "model-proxy",
  openspec: "openspec",
  devBuildOnReload: "developer", keeperLog: "developer",
};

/** Two-segment attribution for `auth.*`: where each field is rendered. */
export const CONFIG_AUTH_FIELD_PAGE: Record<string, string> = {
  bypassHosts: "devices",
  bypassUrls: "security-overview",
};

const normAuthValue = (v: unknown) => {
  const empty = v == null || v === "" || (Array.isArray(v) && v.length === 0) || (typeof v === "object" && !Array.isArray(v) && Object.keys(v as object).length === 0);
  return empty ? undefined : JSON.stringify(v);
};

/** Changed `auth.*` field names that render on `page`. */
function authFieldsOnPage(config: Config, original: Config, page: string): string[] {
  const a = (config.auth ?? {}) as unknown as Record<string, unknown>;
  const o = (original.auth ?? {}) as unknown as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(o)])].filter(
    (f) => normAuthValue(a[f]) !== normAuthValue(o[f]) && (CONFIG_AUTH_FIELD_PAGE[f] ?? CONFIG_FIELD_PAGE.auth) === page,
  );
}

/** Number of changed config fields (top-level keys; `auth` per field) that render on `page`. */
export function configChangeCountOnPage(config: Config, original: Config, page: string): number {
  let n = 0;
  for (const k of Object.keys(computeConfigPartial(config, original))) {
    if (k === "auth") n += authFieldsOnPage(config, original, page).length;
    else if (CONFIG_FIELD_PAGE[k] === page) n += 1;
  }
  return n;
}

/** The draft with every changed field of `page` put back to its saved value; other pages keep their edits. */
export function revertConfigPage(config: Config, original: Config, page: string): Config {
  const next = { ...config } as Record<string, unknown>;
  const saved = original as unknown as Record<string, unknown>;
  const clone = (v: unknown) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  for (const k of Object.keys(computeConfigPartial(config, original))) {
    if (k === "auth") {
      const auth = { ...((config.auth ?? {}) as unknown as Record<string, unknown>) };
      for (const f of authFieldsOnPage(config, original, page)) auth[f] = clone((original.auth as unknown as Record<string, unknown> | undefined)?.[f]);
      next.auth = auth;
    } else if (CONFIG_FIELD_PAGE[k] === page) next[k] = clone(saved[k]);
  }
  return next as unknown as Config;
}

/**
 * Pages whose fields differ between the draft and the baseline, for the rail dirty dots.
 * Top-level keys resolve through `CONFIG_FIELD_PAGE`; `auth` resolves per field so a bypass-host
 * edit lights Devices only. See change: redesign-settings-ux-and-onboarding (AE23).
 */
export function dirtyConfigPages(partial: Record<string, unknown>, config: Config, original: Config): Set<string> {
  const pages = new Set<string>();
  for (const k of Object.keys(partial)) {
    if (k === "auth") {
      const a = (config.auth ?? {}) as unknown as Record<string, unknown>;
      const o = (original.auth ?? {}) as unknown as Record<string, unknown>;
      // Creating the `auth` block seeds `secret: ""` / `providers: {}`: not an edit of those fields.
      const norm = normAuthValue;
      let any = false;
      for (const f of new Set([...Object.keys(a), ...Object.keys(o)])) {
        if (norm(a[f]) === norm(o[f])) continue;
        any = true;
        pages.add(CONFIG_AUTH_FIELD_PAGE[f] ?? CONFIG_FIELD_PAGE.auth);
      }
      if (!any) pages.add(CONFIG_FIELD_PAGE.auth);
      continue;
    }
    const p = CONFIG_FIELD_PAGE[k];
    if (p) pages.add(p);
  }
  return pages;
}

/**
 * Compute the changed-fields partial for `PUT /api/config` by diffing the
 * working draft against the loaded baseline. Pure — used both to render live
 * dirty state and to build the Save payload. See change:
 * unify-settings-save-contract.
 */
export function computeConfigPartial(config: Config, original: Config): Record<string, any> {
  const partial: Record<string, any> = {};
  if (config.port !== original.port) partial.port = config.port;
  if (config.piPort !== original.piPort) partial.piPort = config.piPort;
  if ((config.bindHost ?? "127.0.0.1") !== (original.bindHost ?? "127.0.0.1")) {
    partial.bindHost = config.bindHost ?? "127.0.0.1";
  }
  if (config.autoStart !== original.autoStart) partial.autoStart = config.autoStart;
  if (config.autoShutdown !== original.autoShutdown) partial.autoShutdown = config.autoShutdown;
  if (config.shutdownIdleSeconds !== original.shutdownIdleSeconds) partial.shutdownIdleSeconds = config.shutdownIdleSeconds;
  if (config.spawnStrategy !== original.spawnStrategy) partial.spawnStrategy = config.spawnStrategy;
  if (config.reattachPlacement !== original.reattachPlacement) {
    partial.reattachPlacement = config.reattachPlacement ?? "always";
  }
  if ((config.reopenSessionsAfterShutdown ?? "ask") !== (original.reopenSessionsAfterShutdown ?? "ask")) {
    partial.reopenSessionsAfterShutdown = config.reopenSessionsAfterShutdown ?? "ask";
  }
  if ((config.completedFirst ?? false) !== (original.completedFirst ?? false)) {
    partial.completedFirst = config.completedFirst ?? false;
  }
  if ((config.questionFirst ?? false) !== (original.questionFirst ?? false)) {
    partial.questionFirst = config.questionFirst ?? false;
  }
  if ((config.folderListMode ?? "classic") !== (original.folderListMode ?? "classic")) {
    partial.folderListMode = config.folderListMode ?? "classic";
  }
  if ((config.folderAttentionPeek ?? true) !== (original.folderAttentionPeek ?? true)) {
    partial.folderAttentionPeek = config.folderAttentionPeek ?? true;
  }
  if (config.askUserPromptTimeoutSeconds !== original.askUserPromptTimeoutSeconds) {
    partial.askUserPromptTimeoutSeconds = config.askUserPromptTimeoutSeconds ?? 300;
  }
  if (config.spawnRegisterTimeoutMs !== original.spawnRegisterTimeoutMs) {
    partial.spawnRegisterTimeoutMs = config.spawnRegisterTimeoutMs ?? 30000;
  }
  // Field-level diff: only the changed `editor` key is written (an unlisted key is never sent).
  if ((config.editor?.largeFileLimitMb ?? 10) !== (original.editor?.largeFileLimitMb ?? 10)) {
    partial.editor = { largeFileLimitMb: config.editor?.largeFileLimitMb ?? 10 };
  }
  if ((config.windowsGitSource ?? "auto") !== (original.windowsGitSource ?? "auto")) {
    partial.windowsGitSource = config.windowsGitSource ?? "auto";
  }
  if ((config.windowsBashSource ?? "bundled") !== (original.windowsBashSource ?? "bundled")) {
    partial.windowsBashSource = config.windowsBashSource ?? "bundled";
  }
  if ((config.gitWorktreeEnabled ?? true) !== (original.gitWorktreeEnabled ?? true)) {
    partial.gitWorktreeEnabled = config.gitWorktreeEnabled ?? true;
  }
  // archive-sessions-lazy-load: FIELD-level diff (same rationale as
  // memoryLimits — a whole-object write would pin defaulted sibling keys).
  {
    const sessionListPartial: Record<string, number> = {};
    if ((config.sessionList?.archiveAfterDays ?? 30) !== (original.sessionList?.archiveAfterDays ?? 30)) {
      sessionListPartial.archiveAfterDays = config.sessionList?.archiveAfterDays ?? 30;
    }
    if ((config.sessionList?.archiveSweepIntervalMinutes ?? 60) !== (original.sessionList?.archiveSweepIntervalMinutes ?? 60)) {
      sessionListPartial.archiveSweepIntervalMinutes = config.sessionList?.archiveSweepIntervalMinutes ?? 60;
    }
    if (Object.keys(sessionListPartial).length > 0) partial.sessionList = sessionListPartial;
  }
  {
    const tunnelPartial: Record<string, any> = {};
    if (config.tunnel.enabled !== original.tunnel.enabled) {
      tunnelPartial.enabled = config.tunnel.enabled;
    }
    if (JSON.stringify(config.tunnel.watchdog ?? null) !== JSON.stringify(original.tunnel.watchdog ?? null)) {
      tunnelPartial.watchdog = config.tunnel.watchdog;
    }
    if (Object.keys(tunnelPartial).length > 0) partial.tunnel = tunnelPartial;
  }
  if (config.devBuildOnReload !== original.devBuildOnReload) partial.devBuildOnReload = config.devBuildOnReload;
  if (config.defaultModel !== original.defaultModel) partial.defaultModel = config.defaultModel;
  if (config.defaultThinkingLevel !== original.defaultThinkingLevel) partial.defaultThinkingLevel = config.defaultThinkingLevel;
  if ((config.dashboardName ?? "") !== (original.dashboardName ?? "")) {
    const trimmed = (config.dashboardName ?? "").trim();
    partial.dashboardName = trimmed.length > 0 ? trimmed : "";
  }
  if (JSON.stringify(config.trustedNetworks) !== JSON.stringify(original.trustedNetworks)) {
    partial.trustedNetworks = config.trustedNetworks ?? [];
  }
  // Trust mode: written as `trustMode` only — the server stamps the origin.
  // `pairing` is FIELD-level (`acceptLanRequests` only): the draft also carries the
  // server-owned `publicBaseUrls`, which this page must not write back.
  // See change: retire-trusted-networks-bypass.
  if (config.network?.trustMode !== original.network?.trustMode && config.network?.trustMode !== undefined) {
    partial.network = { trustMode: config.network.trustMode };
  }
  if ((config.pairing?.acceptLanRequests === true) !== (original.pairing?.acceptLanRequests === true)) {
    partial.pairing = { acceptLanRequests: config.pairing?.acceptLanRequests === true };
  }
  // Host-gate fields: each written WHOLE (design D1) — `allowedHosts` is a
  // replace-list server-side, so a partial list write would merge wrong.
  // See change: add-host-allowlist-admission.
  if (JSON.stringify(config.allowedHosts ?? []) !== JSON.stringify(original.allowedHosts ?? [])) {
    partial.allowedHosts = config.allowedHosts ?? [];
  }
  if ((config.hostGate?.mode ?? "enforce") !== (original.hostGate?.mode ?? "enforce")) {
    partial.hostGate = { mode: config.hostGate?.mode ?? "enforce" };
  }
  // Trusted Types: written as `security.trustedTypes`; Default (key absent in the draft) sends `null`,
  // which removes the stored key. See change: enforce-trusted-types-default.
  if (config.security?.trustedTypes !== original.security?.trustedTypes) {
    partial.security = { trustedTypes: config.security?.trustedTypes ?? null };
  }
  // Agent path gate: two flat fields, written whole (server shallow-merges the sub-object).
  {
    const a = config.agentPathGate ?? { enabled: true, timeoutSeconds: 120 };
    const b = original.agentPathGate ?? { enabled: true, timeoutSeconds: 120 };
    if (a.enabled !== b.enabled || a.timeoutSeconds !== b.timeoutSeconds) partial.agentPathGate = { enabled: a.enabled, timeoutSeconds: a.timeoutSeconds };
  }
  // Sudo credential prompt: three flat fields, written whole (server clamp-merges).
  {
    const a = config.sudoCredentialPrompt ?? DEFAULT_SUDO_CREDENTIAL_PROMPT;
    const b = original.sudoCredentialPrompt ?? DEFAULT_SUDO_CREDENTIAL_PROMPT;
    if (a.enabled !== b.enabled || a.timeoutMs !== b.timeoutMs || a.cacheMinutes !== b.cacheMinutes) {
      partial.sudoCredentialPrompt = { enabled: a.enabled, timeoutMs: a.timeoutMs, cacheMinutes: a.cacheMinutes };
    }
  }
  /**
   * FIELD-level, not whole-object. `GET /api/config` returns the PARSED config,
   * so every memory limit is materialized client-side; writing the whole object
   * back would serialize an explicit `maxReplayEvents` the user never chose
   * whenever they edit a sibling field — converting a defaulted field into a
   * pinned one behind their back, and freezing the old default across upgrades.
   * The server deep-merges `memoryLimits` over the RAW file, so a partial
   * sub-object is safe: untouched keys stay exactly as the file has them
   * (including an explicit `0`, the documented rollback lever).
   * See change: fix-lazy-history-backfill-ux (D7).
   */
  if (JSON.stringify(config.memoryLimits) !== JSON.stringify(original.memoryLimits)) {
    const changed: Partial<MemoryLimitsConfig> = {};
    const keys = Object.keys(config.memoryLimits ?? {}) as (keyof MemoryLimitsConfig)[];
    for (const key of keys) {
      if (config.memoryLimits[key] !== original.memoryLimits?.[key]) {
        // `MemoryLimitsConfig` is no longer all-numeric (`replayWindowMode` is a
        // string union), so TS cannot correlate the indexed read with the
        // indexed write across the key union. The runtime shape is exact.
        // See change: add-tail-only-replay-window (D10).
        (changed as Record<string, unknown>)[key] = config.memoryLimits[key];
      }
    }
    if (Object.keys(changed).length > 0) partial.memoryLimits = changed;
  }
  // Heap blocks: FIELD-level for the same reason as `memoryLimits` above — the
  // server deep-merges them, so writing only what changed leaves an untouched
  // sibling exactly as the file has it instead of pinning a materialized
  // default. Without these branches Save silently drops the new keys.
  // See change: bound-session-heap-and-gc-telemetry (task 10.9).
  for (const block of ["sessionHeap", "serverHeap"] as const) {
    const next = (config[block] ?? {}) as Record<string, unknown>;
    const prev = (original[block] ?? {}) as Record<string, unknown>;
    if (JSON.stringify(next) === JSON.stringify(prev)) continue;
    const changed: Record<string, unknown> = {};
    for (const key of Object.keys(next)) {
      if (next[key] !== prev[key]) changed[key] = next[key];
    }
    if (Object.keys(changed).length > 0) partial[block] = changed;
  }
  if (JSON.stringify(config.openspec) !== JSON.stringify(original.openspec)) {
    // FIELD-level: the server shallow-merges `openspec` over the raw file, so only the changed keys are
    // sent (a switch flip must not pin the defaulted siblings). See change: redesign-settings-ux-and-onboarding (AE128).
    const next = (config.openspec ?? DEFAULT_OPENSPEC_UI) as Record<string, unknown>;
    const prev = (original.openspec ?? {}) as Record<string, unknown>;
    const changed: Record<string, unknown> = {};
    for (const key of Object.keys(next)) {
      if (JSON.stringify(next[key]) !== JSON.stringify(prev[key])) changed[key] = next[key];
    }
    if (Object.keys(changed).length > 0) partial.openspec = changed;
  }
  if (JSON.stringify(config.keeperLog) !== JSON.stringify(original.keeperLog)) {
    partial.keeperLog = config.keeperLog ?? { capturePiOutput: false };
  }
  if (JSON.stringify(config.auth) !== JSON.stringify(original.auth)) {
    partial.auth = config.auth || null;
  }
  if (JSON.stringify(config.modelProxy) !== JSON.stringify(original.modelProxy)) {
    partial.modelProxy = config.modelProxy;
  }
  return partial;
}
