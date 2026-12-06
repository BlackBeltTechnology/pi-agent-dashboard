import {
  FieldShell,
  NumberField,
  RoleRef,
  SelectField,
  SettingsNotice,
  TextField,
  ToggleField,
  useSettingsDraftSource,
} from "@blackbelt-technology/dashboard-plugin-runtime";
import {
  type RegisteredSource,
  SettingsDraftProvider,
  type SettingsDraftRegistry,
  useDeclaredToolCallCategories,
  useSlotIntents,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { LayerPortal } from "@blackbelt-technology/pi-dashboard-client-utils/LayerPortal";
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { TrustMode } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { VALID_SETTINGS_TABS } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-types.js";
import {
  DISPLAY_PRESETS,
  type DisplayPrefs,
  mergeCustomEventGroupPrefs,
  normalizeNotifyMinLevel,
} from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
// From the BROWSER-SAFE module, never `config.js`: a value import of the latter
// pulls node:fs/os/path into the bundle and the SPA dies at boot with
// `uv.homedir is not a function`. See change: fix-lazy-history-backfill-ux (D7).
import {
  DEFAULT_SERVER_HEAP,
  DEFAULT_SESSION_HEAP,
  HEAP_WARN_ABOVE_MB,
  MIN_HEAP_MB,
  serverHeapStoreCoupling,
} from "@blackbelt-technology/pi-dashboard-shared/heap-limits.js";
// Type-only import — erased at bundle time, so the rule above holds.
import type { HostGateMode } from "@blackbelt-technology/pi-dashboard-shared/host-admission.js";
import { DEFAULT_MEMORY_LIMITS } from "@blackbelt-technology/pi-dashboard-shared/memory-limits.js";
import { mergeModelOptions } from "@blackbelt-technology/pi-dashboard-shared/model-catalogue.js";
import type { GroupByMode, GroupByPrefs } from "@blackbelt-technology/pi-dashboard-shared/session-group-by.js";
import { DEFAULT_SUDO_CREDENTIAL_PROMPT, type SudoCredentialPromptConfig } from "@blackbelt-technology/pi-dashboard-shared/sudo-credential.js";
import type { ModelInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiAlert, mdiAlertCircleOutline, mdiAlertOutline, mdiArrowLeft, mdiBookOpenPageVariant, mdiCheckCircle, mdiChevronDown, mdiChevronRight, mdiChip, mdiClipboardText, mdiCloseCircle, mdiCog, mdiContentSave, mdiCubeOutline, mdiDelete, mdiFileDocumentEditOutline, mdiKey, mdiLoading, mdiLock, mdiPackageVariant, mdiPackageVariantClosed, mdiPalette, mdiPlay, mdiPlus, mdiPuzzle, mdiPuzzleOutline, mdiRestart, mdiRobotOutline, mdiServer, mdiShieldCheck, mdiShieldKey, mdiTextBoxOutline, mdiTune, mdiTunnel, mdiUpdate, mdiViewDashboard, mdiWeb, mdiWrench } from "@mdi/js";
import { Icon } from "@mdi/react";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useRoute, useSearch } from "wouter";
import { useAddonIssues } from "../../hooks/useAddonIssues.js";
import { useAsyncAction } from "../../hooks/useAsyncAction.js";
import { useLaunchSource } from "../../hooks/useLaunchSource.js";
import { useModelCatalogue } from "../../hooks/useModelCatalogue.js";
import { usePersistedBoolean } from "../../hooks/usePersistedBoolean.js";
import { usePiCompatibility } from "../../hooks/usePiCompatibility.js";
import { usePiResources } from "../../hooks/usePiResources.js";
import { usePluginList, usePluginToggle } from "../../hooks/usePluginToggle.js";
import { usePopoverFlip } from "../../hooks/usePopoverFlip.js";
import { useResourceActivation } from "../../hooks/useResourceActivation.js";
import { useServices } from "../../hooks/useServices.js";
import { getApiBase } from "../../lib/api/api-context.js";
import { listKnownServers } from "../../lib/api/known-servers-api.js";
import { type BlockEvent, getBlockEvents } from "../../lib/gateway/gateway-api.js";
import {
  type BindReachability,
  collectTrustedEntries,
  dedupeInterfaceOffers,
  pendingEffectiveHost,
  suggestTrustEntries,
  type TrustSuggestion,
  unreachableTrustedEntries,
} from "../../lib/gateway/gateway-config-ops.js";
import { fetchAutoInitWorktreePref, fetchAutoNameSessionsPref, setAutoInitWorktreePref, setAutoNameSessionsPref } from "../../lib/git/git-api.js";
import { t as i18nT, LANGUAGE_OPTIONS, type Language, useI18n } from "../../lib/i18n/i18n.js";
import { buildPiResourceFileUrl } from "../../lib/nav/route-builders.js";
import { displayTrustMode, parseTrustPosture, resolveClientTrustMode, type TrustPosture } from "../../lib/network-trust/trust-posture.js";
import { logRejection } from "../../lib/report-error.js";
import { resolvedMirrorDefaults, roleDefaultView, useRolesSnapshot } from "../../lib/roles/useRolesSnapshot.js";
import { needsAttention } from "../../lib/services/services-model.js";
import { RESERVED_SETTINGS_LABELS, resolveSettingsPromotions } from "../../lib/settings-promotions.js";
import { useCustomEventGroups } from "../../lib/state/custom-event-groups.js";
import { useDisplayPrefsContext } from "../../lib/state/DisplayPrefsContext.js";
import { PopoverBoundaryProvider } from "../../lib/state/PopoverBoundaryContext.js";
import { useShowPluginInternals } from "../../lib/state/plugin-internals-pref.js";
import { randomUuid } from "../../lib/util/random-uuid.js";
import { callout } from "../connectivity/connectivity-ui.js";
import { KnownServersSection } from "../connectivity/KnownServersSection.js";
import { PairedDevicesSection } from "../connectivity/PairedDevicesSection.js";
import { PasskeyImpactNote } from "../connectivity/PasskeyImpactNote.js";
import { UsersSection } from "../connectivity/UsersSection.js";
import { InstructionsPage } from "../DirectorySettings/InstructionsPage.js";
import { GatewayPage } from "../Gateway/GatewayPage.js";
import { OpenSpecProfileSection } from "../openspec/OpenSpecProfileSection.js";
import { OpenSpecWorkflowSchemaSection } from "../openspec/OpenSpecWorkflowSchemaSection.js";
import { useOverlayDismissGuard } from "../overlay/overlay-dismiss-guard.js";
import { PiVersionAdvisory } from "../packages/PiVersionAdvisory.js";
import { PluginsSection } from "../packages/PluginsSection.js";
import { UnifiedPackagesSection } from "../packages/UnifiedPackagesSection.js";
import { DialogPortal } from "../primitives/DialogPortal.js";
import type { ResourceType } from "../resource/ResourceCardGrid.js";
import { RESOURCE_PAGE_TYPE, type ResourcePageId, ScopedResourceGrid } from "../resource/ScopedResourceGrid.js";
import { AccessPromptsSection } from "./AccessPromptsSection.js";
import { AccessSection } from "./AccessSection.js";
import { AgentPathGateSection } from "./AgentPathGateSection.js";
import { AllowedHostsSection } from "./AllowedHostsSection.js";
import { CanvasTypesSettingsSection } from "./CanvasTypesSettingsSection.js";
import { CardSectionsSection } from "./CardSectionsSection.js";
import { DefaultGroupingField } from "./DefaultGroupingField.js";
import { DiagnosticsSection } from "./DiagnosticsSection.js";
import { FocusSettingsSection } from "./FocusSettingsSection.js";
import { ModelProxySection } from "./ModelProxySection.js";
import { ModelSelector } from "./ModelSelector.js";
import { canRequestAccess, type NetworkTrustControls, NetworkTrustModeRadio, NetworkTrustNotices, PairRefusedPeer } from "./NetworkTrustParts.js";
import { NodeRuntimeSection } from "./NodeRuntimeSection.js";
// Curated pi-install picker; sits directly above the raw Tools escape hatch.
// See change: select-pi-runtime-install (design D12).
import { PiRuntimeSection } from "./PiRuntimeSection.js";
import { PiRuntimeStatusRow } from "./PiRuntimeStatusRow.js";
import { PiSettingsPage } from "./PiSettingsPage.js";
import { PiTrustMirrorSection } from "./PiTrustMirrorSection.js";
import { PluginNotFoundNotice, PluginSettingsPage } from "./PluginSettingsPage.js";
import { ProviderAuthSection } from "./ProviderAuthSection.js";
import { PushNotificationsSection } from "./PushNotificationsSection.js";
import { RetrySettingsSection } from "./RetrySettingsSection.js";
import { SudoCredentialSection } from "./SudoCredentialSection.js";
import { ThinkingLevelSelector } from "./ThinkingLevelSelector.js";
import { SpawnFailuresSection, ToolsSection } from "./ToolsSection.js";
import { TrustedTypesSection } from "./TrustedTypesSection.js";

// The field family lives in the runtime so plugin settings share one contract.
// Re-exported so existing `./SettingsPanel.js` imports keep working.
// See change: retro-ux-plugin-settings-forms (design D2).
export { NumberField, SelectField, TextField, ToggleField };


interface ProviderConfig {
  clientId: string;
  clientSecret: string;
  issuerUrl?: string;
  name?: string;
}

interface AuthConfig {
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
interface OpenEnrolmentEntry {
  provider: string;
  mode: "refused" | "open";
}

interface MemoryLimitsConfig {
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
const MEMORY_LIMITS_SEED: MemoryLimitsConfig = {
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
const MIB = 1024 * 1024;

interface NetworkInterfaceInfo {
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

interface Config {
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

const DEFAULT_OPENSPEC_UI = {
  enabled: true,
  pollIntervalSeconds: 30,
  maxConcurrentSpawns: 3,
  changeDetection: "mtime" as const,
  jitterSeconds: 5,
};

const PROVIDER_LABELS: Record<string, string> = {
  github: "GitHub",
  google: "Google",
  keycloak: "Keycloak",
  oidc: "OIDC (Generic)",
};

const NEEDS_ISSUER = new Set(["keycloak", "oidc"]);

/** A whole number of MB in 1–256 (the server clamp is only a backstop), else null. */
function parseEditorLimitMb(raw: string): number | null {
  const t = raw.trim();
  if (!/^\d+$/.test(t)) return null;
  const v = Number(t);
  return v >= 1 && v <= 256 ? v : null;
}

// Maps each config-diff key to the settings page it renders on, so the nav
// rail can show a per-page dirty dot. See change: unify-settings-save-contract.
export const CONFIG_FIELD_PAGE: Record<string, string> = {
  port: "server", piPort: "server", bindHost: "server", autoShutdown: "server", shutdownIdleSeconds: "server",
  tunnel: "server", memoryLimits: "server",
  // TOP-LEVEL keys, because page attribution resolves per top-level key: one
  // shared `heapLimits` block would strand the session fields on the Server
  // page. See change: bound-session-heap-and-gc-telemetry (D7).
  serverHeap: "server", sessionHeap: "sessions",
  spawnStrategy: "sessions", reattachPlacement: "sessions", reopenSessionsAfterShutdown: "sessions", completedFirst: "sessions",
  folderListMode: "sessions", folderAttentionPeek: "sessions",
  questionFirst: "sessions", askUserPromptTimeoutSeconds: "sessions", spawnRegisterTimeoutMs: "sessions", sessionList: "sessions",
  gitWorktreeEnabled: "sessions", dashboardName: "general", defaultModel: "sessions", defaultThinkingLevel: "sessions",
  windowsGitSource: "sessions", windowsBashSource: "sessions", autoStart: "sessions", editor: "general",
  trustedNetworks: "security", network: "security", pairing: "security", auth: "security", allowedHosts: "security", hostGate: "security", agentPathGate: "security", sudoCredentialPrompt: "security", security: "security",
  modelProxy: "providers",
  openspec: "openspec",
  devBuildOnReload: "developer", keeperLog: "developer",
};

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
    partial.openspec = config.openspec ?? DEFAULT_OPENSPEC_UI;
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

// Legacy page-id aliases applied before validation so old links/bookmarks land
// on the new page homes. See change: reorganize-settings-into-pages.
const SETTINGS_PAGE_ALIASES: Record<string, string> = {
  advanced: "developer",
  servers: "remote",
  // Settings ▸ Packages became Add-ons. See change: addons-hub-declutter.
  packages: "add-ons",
};
// `instructions` is a built-in global Instructions page, so it is added to the
// client-side route whitelist only, NOT to the shared VALID_SETTINGS_TABS.
// (Since plugin-settings-pages, VALID_SETTINGS_TABS no longer gates the plugin
// slot contract at all — `claim.tab` is inert and every `settings-section`
// claim renders on `/settings/plugins/<id>`. It remains the built-in page-id
// enumeration consumed by the route whitelist and the registry lint.)
// See change: directory-settings-page-and-scoped-md-editing.
// `gateway` is a built-in Network-group page (tunnel providers UI), added to
// the client route whitelist only (not a plugin-claimable slot).
// See change: add-tunnel-providers.
// `access` is a built-in Network-group page (the grant review/revoke surface),
// added to the client route whitelist only (not a plugin-claimable slot), like
// `gateway` above. See change: add-access-grants-and-review.
// `vault` is a built-in Network-group page (the credential vault), client route
// whitelist only. See change: add-credential-vault.
// `pi-settings` is the built-in pi group's page (pi's global settings.json editor),
// client route whitelist only. See change: pi-settings-full-coverage.
const VALID_PAGES = new Set<string>([...VALID_SETTINGS_TABS, "instructions", "gateway", "access", "vault", "pi-settings"]);

// Global-scope resource card pages. Page id → the singular `PiResource.type` its
// grid renders. See change: resources-card-tabs.
/** Retired in favour of the single map in `ScopedResourceGrid` (D7): two
 *  byte-identical copies could drift and render the wrong type under a
 *  correct-looking URL. See change: add-route-backed-overlay-dialogs. */
const RESOURCE_TAB_TYPE = RESOURCE_PAGE_TYPE;

/** Resolve a raw id (route param or ?tab=) to a canonical page id, or null if invalid. */
/**
 * Health dot for a plugin nav entry (Plugins child or promoted entry) — one
 * mapping so both render identically. See change: promote-model-roles-settings.
 */
/**
 * Settings rail recipe (`settings-panel` "Settings rail meets contrast and marks state
 * without colour alone"): 36 px items (44 px below `sm`), secondary text when idle, and
 * for the current item a tertiary fill, semibold primary text and an accent bar — on the
 * bottom edge in the strip below `md`, on the leading edge from `md`.
 * See change: align-ui-contract-recipes (design D7).
 */
const RAIL_ITEM = "relative min-h-[36px] max-sm:min-h-[44px] whitespace-nowrap transition-colors cursor-pointer";
const RAIL_BAR =
  "before:absolute before:content-[''] before:rounded-full before:bg-[var(--accent-primary)] before:inset-x-2 before:bottom-0 before:h-[3px] md:before:inset-x-auto md:before:left-0 md:before:top-1.5 md:before:bottom-1.5 md:before:h-auto md:before:w-[3px]";
const RAIL_ACTIVE = `bg-[var(--bg-tertiary)] text-[var(--text-primary)] font-semibold ${RAIL_BAR}`;
const RAIL_IDLE = "text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]";
const RAIL_DIRTY_DOT = "ml-auto w-1.5 h-1.5 rounded-full bg-[var(--severity-warning-fg)] shrink-0";

function pluginNavHealth(st: { error?: string; loaded?: boolean } | null | undefined): {
  cls: string;
  label: string;
} {
  if (st?.error) return { cls: "bg-[var(--severity-error-fg)]", label: "error" };
  if (st?.loaded === false) return { cls: "bg-[var(--severity-warning-fg)]", label: "not loaded" };
  return { cls: "bg-[var(--severity-success-fg)]", label: "loaded" };
}

function resolveSettingsPage(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const aliased = SETTINGS_PAGE_ALIASES[raw] ?? raw;
  return VALID_PAGES.has(aliased) ? aliased : null;
}

/**
 * Pending-nav sentinel meaning "resolve via the depth-aware back action"
 * (not a literal route). Routes never start with "@@".
 * See change: fix-settings-back-to-launching-route.
 */
const BACK_SENTINEL = "@@back";
/** Allowlist for the external `?scroll=` value (card-sections-global-pointer D4). */
const SCROLL_TARGET_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function SettingsPanel({ availableModels, onMessage, ws, onBack, selectedCwd, groupByPrefs, onSetDefaultGroupBy }: {
  /**
   * Per-session `models_list` union pushed by live bridges. Merged with the
   * session-independent `GET /api/models` catalogue this panel fetches itself;
   * session rows win on collision (they carry `name` / `metadataSource`).
   * See change: settings-default-model-without-session.
   */
  availableModels?: ModelInfo[];
  /** Currently-selected session's cwd — backs the canvas-types project scope. */
  selectedCwd?: string;
  /** WS bus subscribe (from App) used to correlate the confirm:"ws" restart. */
  onMessage?: (handler: (msg: ServerToBrowserMessage) => void) => () => void;
  /** The live socket (`null` while disconnected): a reconnect refetches the Services list. */
  ws?: WebSocket | null;
  /**
   * Depth-aware back action (App's `goBack`) — returns to the launching route
   * instead of the card list. Falls back to `navigate("/")` when omitted.
   * See change: fix-settings-back-to-launching-route.
   */
  onBack?: () => void;
  /** Server-owned grouping prefs + default setter (session-list-group-by). */
  groupByPrefs?: GroupByPrefs;
  onSetDefaultGroupBy?: (mode: GroupByMode) => void;
}) {
  const { language, setLanguage, t } = useI18n();
  const [, navigate] = useLocation();
  /** Settings pages scroll pane — the popover clipping boundary for this surface. */
  const settingsPaneRef = useRef<HTMLDivElement>(null);
  const [config, setConfig] = useState<Config | null>(null);
  const [original, setOriginal] = useState<Config | null>(null);
  /**
   * Bind-vs-trust reachability, held OUTSIDE the editable config draft: it is
   * computed server-side, must never enter `configPartial`, and is pushed over
   * the WS independently of a config reload. Seeded from `GET /api/config`.
   * See change: warn-unreachable-trusted-networks.
   */
  const [reachability, setReachability] = useState<BindReachability | null>(null);
  const [loading, setLoading] = useState(true);
  // Per-browser view aid (localStorage, instant, never a config write). See change: retro-ux-plugin-settings-wave-2.
  const [showPluginInternals, setShowPluginInternals] = useShowPluginInternals();
  const [saving, setSaving] = useState(false);
  // Result of mirroring the Default model into pi's settings.json on the last
  // config save, and a counter that makes the pi settings section re-read its
  // mirrored keys afterwards. See change: edit-pi-agent-settings.
  const [piMirror, setPiMirror] = useState<{ ok: boolean; error?: string; skipped?: string } | null>(null);
  const [piSettingsRefreshKey, setPiSettingsRefreshKey] = useState(0);
  const [spawnTimeoutInvalid, setSpawnTimeoutInvalid] = useState(false);
  // Typed text of the editor large-file limit, kept so an invalid entry stays
  // visible (and flagged) instead of snapping back. null = show the config value.
  const [editorLimitText, setEditorLimitText] = useState<string | null>(null);
  const editorLimitInvalid = editorLimitText !== null && parseEditorLimitMb(editorLimitText) === null;
  // Heap-field validity, reported up by `HeapMbField`. A refused value never
  // reaches the draft, so without these Save would persist the last VALID value
  // while the field displays an error on a different one.
  // See change: bound-session-heap-and-gc-telemetry (CodeRabbit review).
  const [sessionHeapInvalid, setSessionHeapInvalid] = useState(false);
  const [serverHeapInvalid, setServerHeapInvalid] = useState(false);
  // archive-sessions-lazy-load field validation: days ≥ 0 (0 disables),
  // sweep interval ≥ 1 min. Invalid → field error + Save disabled.
  const [archiveDaysInvalid, setArchiveDaysInvalid] = useState(false);
  const [archiveSweepInvalid, setArchiveSweepInvalid] = useState(false);
  // Every field-level validation flag. Guards BOTH Save paths (the Save Bar button and the
  // unsaved-changes dialog's Save), so an invalid typed value never persists the last valid one.
  const fieldsInvalid =
    editorLimitInvalid ||
    spawnTimeoutInvalid ||
    archiveDaysInvalid ||
    archiveSweepInvalid ||
    sessionHeapInvalid ||
    serverHeapInvalid;
  const [message, setMessage] = useState<{ type: "success" | "error" | "warn"; text: string } | null>(null);
  // Security ▸ open-enrolment posture, server-derived (live auth state). Fetched on mount and after
  // a successful save; a refused fetch (caller below `operate`) or a failure keeps the prior
  // state and renders no error. See change: close-security-map-high-findings (D3).
  const [openEnrolment, setOpenEnrolment] = useState<OpenEnrolmentEntry[]>([]);
  const refreshOpenEnrolment = useCallback(async () => {
    try {
      const res = await fetch(`${getApiBase()}/api/auth/diagnostics`);
      if (!res?.ok) return;
      const body = await res.json();
      const list = body?.data?.openEnrolment;
      if (Array.isArray(list)) {
        setOpenEnrolment(
          list.filter(
            (e: unknown): e is OpenEnrolmentEntry =>
              typeof e === "object" && e !== null && typeof (e as OpenEnrolmentEntry).provider === "string" &&
              ((e as OpenEnrolmentEntry).mode === "refused" || (e as OpenEnrolmentEntry).mode === "open"),
          ),
        );
      }
    } catch {
      // keep the prior state
    }
  }, []);
  useEffect(() => {
    void refreshOpenEnrolment();
  }, [refreshOpenEnrolment]);
  // Restart is a slow op: the HTTP ack returns immediately but the effect lands
  // when the server re-broadcasts `server_restarting` with our requestId. Hold
  // pending until that correlated event (confirm:"ws"), with a timeout fallback.
  // See change: add-async-action-feedback.
  const restartReqIdRef = useRef<string>("");
  const restart = useAsyncAction(
    async () => {
      const requestId = randomUuid();
      restartReqIdRef.current = requestId;
      // The server returns {ok:true} then exits ~200ms later; a rejected fetch
      // (socket closed mid-response on exit) is also a success signal, so swallow
      // it. Only an explicit ok:false from a completed response is an error.
      let res: Response;
      try {
        res = await fetch(`${getApiBase()}/api/restart`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ requestId }),
        });
      } catch {
        return; // socket closed on exit → restart underway
      }
      const data = await res.json().catch(() => ({ ok: true }));
      if (data && data.ok === false) throw new Error(data.error || i18nT("settings.restartFailed", undefined, "Restart failed"));
    },
    {
      confirm: "ws",
      onMessage,
      confirmEvent: (msg) =>
        msg.type === "server_restarting" && msg.requestId === restartReqIdRef.current,
      onSuccess: () => {
        setMessage({ type: "success", text: "Server restarting…" });
        setTimeout(() => navigate("/"), 1500);
      },
      // Route the hook's outcome toasts into the existing settings banner.
      showToast: (text, variant) =>
        setMessage({ type: variant === "info" ? "warn" : variant === "success" ? "success" : "error", text }),
    },
  );
  const restarting = restart.pending;
  // Dual-URL routing: canonical `/settings/:page?/:sub?`, legacy
  // `/settings?tab=<id>`. A single mounted panel resolves the active page from
  // the URL so the shared unsaved draft survives page changes.
  //
  // `:sub` is interpreted ONLY when `:page === "plugins"` (design D2) — every
  // other page ignores a trailing segment rather than growing an accidental
  // sub-route. `activeTab` stays the flat page-id union; `activePluginId`
  // carries `:sub`. See change: reorganize-settings-into-pages,
  // plugin-settings-pages.
  const [, routeParams] = useRoute("/settings/:page?/:sub?");
  const routePage = routeParams?.page;
  const resolvedRoutePage = resolveSettingsPage(routePage);
  const activeTab = resolvedRoutePage ?? "general";
  const activePluginId = resolvedRoutePage === "plugins" ? (routeParams?.sub ?? null) : null;
  // `:sub` is also interpreted for `services` (a service id); every other page, `runtimes`
  // included, ignores it. See change: add-services-settings-ui (D1).
  const activeServiceId = resolvedRoutePage === "services" ? (routeParams?.sub ?? null) : null;
  // The preserved `:sub` of a redirect (plugin id or service id), as a path suffix.
  const activeSubSegment = activePluginId ?? activeServiceId ? `/${activePluginId ?? activeServiceId}` : "";
  // Live list for the nav attention indicator and the Services pages (list refetch on
  // `services_changed` / reconnect only — never the probing detail GET).
  const services = useServices({ onMessage, ws });
  const servicesNeedingAttention = (services.list?.services ?? []).filter(needsAttention).length;
  // Add-ons rail badge: the same count the Issues tab shows. See change: addons-hub-folder-view.
  const addonIssueCount = useAddonIssues().count;

  // Plugin rows back the nav children, the plugin page, and the Save Bar's
  // `Plugins › <name>` labels. See change: plugin-settings-pages (task 4.2).
  const pluginList = usePluginList();
  const pluginToggle = usePluginToggle(pluginList);
  const pluginRows = pluginList.rows;
  const activePluginRow = activePluginId
    ? pluginRows.find((r) => r.id === activePluginId) ?? null
    : null;
  // "Contributes settings" must cover BOTH contribution forms, or an
  // intent-only plugin (no refs claim in its manifest — e.g. a JSON-Schema
  // descriptor broadcast) would be gated out of the nav AND bounced to the
  // not-found notice, so its intent would never reach the slot that renders it.
  // `PluginRow.claims` is built from the manifest alone
  // (`plugin-activation-routes.ts`), so intents are invisible to it.
  // See change: plugin-settings-pages (design D7).
  const settingsIntents = useSlotIntents("settings-section", null);
  const contributesSettings = useCallback(
    (r: (typeof pluginRows)[number]) =>
      r.claims.some((c) => c.slot === "settings-section") || settingsIntents.has(r.id),
    [settingsIntents],
  );
  // A page exists only for a plugin that actually contributes settings; an
  // unknown id or a settings-less plugin falls back to the activation index
  // plus a notice (design D2).
  const activePluginHasSettings = !!activePluginRow && contributesSettings(activePluginRow);
  // Plugin pages promoted into another nav group (today: Models). Keyed on the
  // MANIFEST claims on the row, so a disabled promoted plugin stays listed.
  // See change: promote-model-roles-settings (design D2/D6).
  const promotions = useMemo(
    () => resolveSettingsPromotions(pluginRows, RESERVED_SETTINGS_LABELS),
    [pluginRows],
  );
  // Nav children: enabled AND contributing settings AND not promoted,
  // alphabetical by display name. Keys on `enabled`, NOT `loaded` — a plugin
  // that failed to load is exactly when the user needs to reach its page
  // (design D4). An ENABLED promoted plugin appears here as a never-active
  // pointer row instead, sorted together with the children
  // (promote-model-roles-settings D4).
  const pluginNavChildren = useMemo(
    () =>
      pluginRows
        .filter((r) => r.status?.enabled !== false && contributesSettings(r))
        .map((r) => ({ row: r, pointer: promotions.has(r.id) }))
        .sort((a, b) => a.row.displayName.localeCompare(b.row.displayName)),
    [pluginRows, contributesSettings, promotions],
  );

  // Plugins subtree is collapsed by default. A child page being active forces it
  // open (derived at render, never written); only an explicit toggle persists.
  // See change: addons-hub-declutter (D7).
  const [pluginsExpandedPref, setPluginsExpandedPref] = usePersistedBoolean("dashboard:settings-plugins-expanded");
  const pluginsForcedOpen = !!activePluginId;
  const pluginsExpanded = pluginsForcedOpen || pluginsExpandedPref === true;

  // Global-scope resource card pages (Resources nav group). One fetch backs the
  // nav count pills + the active page grid. See change: resources-card-tabs.
  const piResources = usePiResources(null, { globalOnly: true });
  const resourceActivation = useResourceActivation();
  const resourceCounts = useMemo(() => {
    const empty: Record<string, number> = { skills: 0, agents: 0, extensions: 0, prompts: 0, themes: 0 };
    const scope = piResources.data?.global;
    if (scope) {
      empty.skills = scope.skills.length;
      empty.agents = scope.agents.length;
      empty.extensions = scope.extensions.length;
      empty.prompts = scope.prompts.length;
      // themes are not scanned into PiResourceScope yet.
    }
    for (const pkg of piResources.data?.packages ?? []) {
      if ((pkg.scope ?? "local") !== "global") continue;
      empty.skills += pkg.resources.skills.length;
      empty.agents += pkg.resources.agents.length;
      empty.extensions += pkg.resources.extensions.length;
      empty.prompts += pkg.resources.prompts.length;
    }
    return empty;
  }, [piResources.data]);

  useEffect(() => {
    // 1) valid route param → nothing to do (already canonical). An alias is
    //    rewritten, preserving the plugin sub-segment so a deep link to
    //    `/settings/plugins/<id>` never bounces to General.
    if (resolvedRoutePage) {
      if (resolvedRoutePage !== routePage) {
        navigate(`/settings/${resolvedRoutePage}${activeSubSegment}`, { replace: true });
      }
      return;
    }
    // 2) a route param was given but invalid → fall back to general.
    if (routePage) {
      navigate("/settings/general", { replace: true });
      return;
    }
    // 3) no route param → upgrade legacy ?tab=<id> or default to general.
    const legacy = new URLSearchParams(window.location.search).get("tab");
    const resolvedLegacy = resolveSettingsPage(legacy);
    navigate(`/settings/${resolvedLegacy ?? "general"}`, { replace: true });
  }, [routePage, resolvedRoutePage, activeSubSegment, navigate]);

  // Windows-only live git/sh source readout from /api/health. null on
  // macOS/Linux (section hidden). See change: embed-git-bash-on-windows.
  const [gitSourceReadout, setGitSourceReadout] = useState<{
    setting: string; source: string; gitPath: string | null;
    gitVersion: string | null; shellPath: string | null;
    bashSetting?: string; shellIsWslLauncher?: boolean;
  } | null>(null);
  // Session-independent model catalogue (GET /api/models). The panel owns the
  // refetch triggers (credential writes) and the unavailable callout; the state
  // itself lives in `useModelCatalogue` (shared with the sessionless composers).
  // `loading` is the COLD state only (see the hook). See changes:
  // settings-default-model-without-session, redesign-directory-home-split.
  const {
    models: catalogueModels,
    unavailable: catalogueUnavailable,
    loading: catalogueLoading,
    refetch: refetchCatalogue,
  } = useModelCatalogue();
  /** Default Model options: catalogue ∪ every session list, session row wins. */
  const defaultModelOptions = useMemo(
    () => mergeModelOptions(catalogueModels, availableModels ?? []),
    [catalogueModels, availableModels],
  );
  // Live role map + active preset for an `@role` Default model (follow hint,
  // role-derived level, resolved drift baseline). See change: default-model-follows-role (D3).
  const rolesSnapshot = useRolesSnapshot();
  const piDashboardDefaults = useMemo(
    () => resolvedMirrorDefaults(original ?? undefined, rolesSnapshot.liveRows),
    [original, rolesSnapshot.liveRows],
  );
  // LIVE gateway endpoint. The Pi Gateway Port field below is the CONFIGURED
  // value, and since the gateway became socket-by-default that number names a
  // port nothing is bound to — the field advertised a listener that did not
  // exist. `/api/health.piGatewayPort` carries what is actually bound: a number
  // for TCP, the socket PATH for a unix listener, null for neither.
  // See change: add-pi-gateway-transport-identity (task 2.9).
  const [gatewayEndpoint, setGatewayEndpoint] = useState<number | string | null | undefined>(undefined);

  // The ceiling the RUNNING server process was started with. `serverHeap` is
  // cold-start-only, so a saved value can legitimately differ from this one;
  // rides the same health read rather than adding a second poller.
  // See change: bound-session-heap-and-gc-telemetry (D13, task 13.6).
  const [effectiveServerHeapMb, setEffectiveServerHeapMb] = useState<number | null | undefined>(undefined);

  // Network-trust posture from the same health read (null when undisclosed to this caller).
  // See change: retire-trusted-networks-bypass.
  const [trustPosture, setTrustPosture] = useState<TrustPosture | null>(null);

  const refreshGitSourceReadout = useCallback(() => {
    return fetch(`${getApiBase()}/api/health`)
      .then((res) => (res.ok ? res.json() : null))
      .then((h) => {
        setTrustPosture(parseTrustPosture(h));
        setGitSourceReadout(h?.gitSource ?? null);
        setGatewayEndpoint(h ? (h.piGatewayPort ?? null) : null);
        setEffectiveServerHeapMb(h ? (h.server?.effectiveMaxOldSpaceMb ?? null) : undefined);
      })
      .catch(() => {});
  }, []);
  useEffect(() => {
    void refreshGitSourceReadout();
  }, [refreshGitSourceReadout]);

  useEffect(() => {
    const configPromise = fetch(`${getApiBase()}/api/config`).then((res) => res.json());

    configPromise
      .then((configData) => {
        if (configData.success) {
          setConfig(configData.data);
          setOriginal(JSON.parse(JSON.stringify(configData.data)));
          setReachability(configData.data.reachability ?? null);
        }
      })
      .catch(() => setMessage({ type: "error", text: t("settings.failedLoad", undefined, "Failed to load settings") }))
      .finally(() => setLoading(false));
  }, [t]);

  // ── Unified-Save draft registry ──────────────────────────────────────────────
  // Built-in + plugin settings sources register here so a single Save commits
  // every dirty store. See change: unify-settings-save-contract.
  const [draftSources, setDraftSources] = useState<Map<string, RegisteredSource>>(new Map());
  const draftRegistry = useMemo<SettingsDraftRegistry>(() => ({
    upsert: (id, source) => setDraftSources((prev) => {
      const existing = prev.get(id);
      if (existing && existing.page === source.page && existing.isDirty === source.isDirty
        && existing.commit === source.commit && existing.reset === source.reset) return prev;
      const next = new Map(prev);
      next.set(id, source);
      return next;
    }),
    remove: (id) => setDraftSources((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Map(prev);
      next.delete(id);
      return next;
    }),
  }), []);

  // Live diff for the config + providers sources (the rest register via context).
  const configPartial = useMemo(
    () => (config && original ? computeConfigPartial(config, original) : {}),
    [config, original],
  );
  const configDirty = Object.keys(configPartial).length > 0;
  const dirtyDraftCount = useMemo(
    () => Array.from(draftSources.values()).filter((s) => s.isDirty).length,
    [draftSources],
  );
  const unsavedCount = (configDirty ? 1 : 0) + dirtyDraftCount;
  const isDirty = unsavedCount > 0;
  // Pages with unsaved edits → nav-rail dirty dots.
  const dirtyPages = useMemo(() => {
    const pages = new Set<string>();
    for (const k of Object.keys(configPartial)) {
      const p = CONFIG_FIELD_PAGE[k];
      if (p) pages.add(p);
    }
    for (const s of draftSources.values()) if (s.isDirty) pages.add(s.page);
    return pages;
  }, [configPartial, draftSources]);

  // ── Bind-vs-trust reachability ───────────────────────────────────────
  // The predicate's input is the RESOLVED bind host, never `config.bindHost`:
  // a container seeds no `bindHost` key, so the saved value reads `127.0.0.1`
  // while the server actually binds `0.0.0.0` from `PI_DASHBOARD_HOST` — the
  // advisory would then fire in every container that has a trusted network.
  // An UNSAVED listen-interface edit outranks even the server's pending value,
  // because that draft is what the next restart applies.
  // See change: warn-unreachable-trusted-networks.
  useEffect(() => {
    if (!onMessage) return;
    return onMessage((msg) => {
      if (msg.type === "reachability_updated") setReachability(msg.reachability);
    });
  }, [onMessage]);

  const pendingBindHost = useMemo(
    () =>
      pendingEffectiveHost({
        draftBindHost:
          config && original && config.bindHost !== original.bindHost ? config.bindHost : null,
        pendingBindHost: reachability?.pendingBindHost,
        resolvedBindHost: reachability?.resolvedBindHost,
      }),
    [config, original, reachability],
  );

  // Recomputed CLIENT-SIDE from the draft, so adding an entry or flipping the
  // listen interface converges the advisory without a save or a reload.
  const unreachableEntries = useMemo(
    () => (config ? unreachableTrustedEntries(pendingBindHost, collectTrustedEntries(config)) : []),
    [config, pendingBindHost],
  );

  // `--host` / `PI_DASHBOARD_HOST` outrank `config.bindHost`, so under either
  // the inline remediation (which writes config.bindHost) cannot take effect.
  const bindHostShadowedBy =
    reachability?.bindHostSource === "flag" || reachability?.bindHostSource === "env"
      ? reachability.bindHostSource
      : null;

  // A saved-but-unapplied bind host. Surfaced through the header's EXISTING
  // Restart affordance rather than a new notice component.
  const restartPendingForBindHost =
    !!reachability && reachability.resolvedBindHost !== reachability.pendingBindHost;

  // Security ▸ Network access: the radio edits the DRAFT; the saved mode and the
  // saved LAN-requests switch are read from the loaded baseline, never the draft.
  const networkTrust = useMemo(() => {
    if (!config) return null;
    const draft = resolveClientTrustMode(config);
    return {
      draftMode: displayTrustMode(config, trustPosture),
      savedMode: displayTrustMode(original, trustPosture),
      unrecognised: draft.unrecognised,
      posture: trustPosture,
      lanSaved: original?.pairing?.acceptLanRequests === true,
      lanDraft: config.pairing?.acceptLanRequests === true,
    };
  }, [config, original, trustPosture]);

  // Plugin draft state lives in the plugin component and dies on unmount, so
  // leaving a dirty plugin page must guard. Scoped to THIS page's sources —
  // keying off the panel-level `isDirty` would block a user with unsaved Server
  // edits from opening any other page (design D5a).
  const activePluginPageDirty = useMemo(() => {
    if (!activePluginId) return false;
    return dirtyPages.has(`plugins/${activePluginId}`);
  }, [activePluginId, dirtyPages]);

  const handleDiscard = useCallback(() => {
    if (original) setConfig(JSON.parse(JSON.stringify(original)));
    for (const s of draftSources.values()) s.reset();
    setEditorLimitText(null);
    setMessage(null);
  }, [original, draftSources]);

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!config || !original) return false;
    if (fieldsInvalid) return false;
    if (!isDirty) {
      setMessage({ type: "warn", text: t("settings.noChanges", undefined, "No changes to save") });
      return true;
    }
    setSaving(true);
    setMessage(null);

    // One commit task per dirty source. Each is independent — Save does NOT
    // claim cross-store atomicity; failed sources stay dirty for Retry.
    type Task = {
      label: string;
      run: () => Promise<{ restartRequired?: boolean }>;
    };
    const tasks: Task[] = [];

    if (configDirty) {
      tasks.push({
        label: t("settings.sourceConfig", undefined, "Settings"),
        run: async () => {
          const res = await fetch(`${getApiBase()}/api/config`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(configPartial),
          });
          const data = await res.json();
          if (!data.success) throw new Error(data.error || "config");
          setOriginal(JSON.parse(JSON.stringify(config)));
          if (configPartial.windowsGitSource !== undefined || configPartial.windowsBashSource !== undefined || configPartial.network !== undefined) void refreshGitSourceReadout();
          setPiMirror(data.piMirror ?? null);
          return { restartRequired: !!data.restartRequired };
        },
      });
    }

    for (const [id, src] of draftSources) {
      if (!src.isDirty) continue;
      tasks.push({ label: id, run: async () => { await src.commit(); return {}; } });
    }

    const results = await Promise.allSettled(tasks.map((tk) => tk.run()));
    // The config save may have mirrored the Default model into pi's file.
    // (The config task is queued first, so it is `results[0]` when present.)
    if (configDirty && results[0]?.status === "fulfilled") {
      setPiSettingsRefreshKey((k) => k + 1);
      void refreshOpenEnrolment();
    }
    const failed: string[] = [];
    let restartRequired = false;
    results.forEach((r, i) => {
      if (r.status === "fulfilled") {
        restartRequired ||= !!r.value.restartRequired;
      }
      else {
        const reason = r.reason instanceof Error ? r.reason.message : "";
        failed.push(reason ? `${tasks[i].label}: ${reason}` : tasks[i].label);
      }
    });

    if (failed.length > 0) {
      setMessage({
        type: "error",
        text: t("settings.savePartialFail", undefined, "Couldn't save: ") + failed.join(", "),
      });
    } else if (restartRequired) {
      setMessage({ type: "warn", text: t("settings.restartRequired", undefined, "Saved. Some changes require a server restart to take effect.") });
    } else {
      setMessage({ type: "success", text: t("settings.saved", undefined, "Settings saved") });
    }
    setSaving(false);
    return failed.length === 0;
  }, [config, original, isDirty, configDirty, configPartial, draftSources, refreshGitSourceReadout, refreshOpenEnrolment, fieldsInvalid, t]);

  // ── Unsaved-changes navigation guards ─────────────────────────────────────
  const [pendingNav, setPendingNav] = useState<string | null>(null);
  // Resolver for a pending "disable this plugin while its page is dirty" prompt.
  const [disableGuard, setDisableGuard] = useState<((ok: boolean) => void) | null>(null);
  const isDirtyRef = useRef(isDirty);
  isDirtyRef.current = isDirty;

  // In-app navigation away from Settings: prompt when dirty, else go.
  const requestNavigate = useCallback((to: string) => {
    if (isDirtyRef.current) setPendingNav(to);
    else navigate(to);
  }, [navigate]);

  // Rail navigation between settings pages. Guards ONLY when leaving a plugin
  // page with unsaved edits of its own — built-in draft state lives in this
  // panel's `useState` and survives the switch. See design D5a.
  const pluginPageDirtyRef = useRef(activePluginPageDirty);
  pluginPageDirtyRef.current = activePluginPageDirty;
  // Transient scroll intent for navigate-then-scroll (e.g. the General runtime
  // row's `Change…` → the picker on Developer). Carried through the
  // deferred-navigation round trip in its own ref — deliberately NOT a
  // `pendingNav` type change, leaving the BACK_SENTINEL string comparisons
  // untouched — and consumed once the destination page has rendered. Never
  // encoded in the route. See change: surface-pi-runtime-on-general (D4).
  const pendingScrollTargetRef = useRef<string | null>(null);
  const requestRailNavigate = useCallback((to: string, scrollTarget?: string) => {
    pendingScrollTargetRef.current = scrollTarget ?? null;
    if (pluginPageDirtyRef.current) setPendingNav(to);
    else navigate(to);
  }, [navigate]);
  // Consume the scroll intent after the destination renders. `activeTab` is
  // the dependency: the effect fires on the commit that paints the target
  // page, whose section root (e.g. data-testid="pi-runtime-section") is
  // rendered synchronously with it.
  useEffect(() => {
    const target = pendingScrollTargetRef.current;
    if (!target) return;
    pendingScrollTargetRef.current = null;
    document.querySelector(`[data-testid="${target}"]`)?.scrollIntoView({ block: "start" });
  }, [activeTab]);
  // External one-shot `?scroll=<data-testid>` (canonical `/settings/:page?/:sub?`
  // URLs only), for navigation from OUTSIDE the panel; the in-panel helper
  // above stays route-free. Read via the reactive `useSearch()` so a param that
  // arrives while Settings is already open is consumed too. Waits for the
  // loaded panel (a rejected `/api/config` leaves param + URL untouched). The
  // value is untrusted URL input: only `^[A-Za-z0-9_-]{1,64}$` reaches the
  // selector (selector-safe by construction). The param is then replaced away
  // whether or not the target exists, keeping any `:sub`. The consumed-ref
  // blocks a StrictMode double scroll and resets once `scroll` is gone, so a
  // repeat trip scrolls again. See change: card-sections-global-pointer (D4).
  const externalScroll = new URLSearchParams(useSearch()).get("scroll");
  const externalScrollConsumedRef = useRef(false);
  useEffect(() => {
    if (externalScroll === null) {
      externalScrollConsumedRef.current = false;
      return;
    }
    // Wait until the route is canonical: the alias / invalid-page / legacy
    // `?tab=` rewrite above owns that replace, and this render's fallback
    // `activeTab` would otherwise clobber its destination.
    if (!resolvedRoutePage || resolvedRoutePage !== routePage) return;
    if (loading || !config || externalScrollConsumedRef.current) return;
    externalScrollConsumedRef.current = true;
    if (SCROLL_TARGET_RE.test(externalScroll)) {
      document.querySelector(`[data-testid="${externalScroll}"]`)?.scrollIntoView({ block: "start" });
    }
    navigate(`/settings/${activeTab}${activeSubSegment}`, { replace: true });
  }, [loading, config, activeTab, activeSubSegment, externalScroll, resolvedRoutePage, routePage, navigate]);
  // The runtime row + advisory share one navigate-then-scroll affordance.
  const navigateToRuntimePicker = useCallback(() => {
    requestRailNavigate("/settings/developer", "pi-runtime-section");
  }, [requestRailNavigate]);
  // One `/api/health` poller per panel (the hook is instance-scoped): its
  // `compatibility` feeds the advisory, its `piRuntime` the status row.
  // Invoked EXACTLY here — the row and the advisory poll nothing themselves.
  // See change: surface-pi-runtime-on-general (D2 wiring rule).
  const { compatibility, piRuntime } = usePiCompatibility();

  // Disabling the plugin whose page is open must resolve unsaved edits BEFORE
  // the rail drops the nav child, or a dirty source ends up filed under a page
  // with no entry (design Open Question 3). Resolves `false` when the user
  // cancels, leaving the toggle untouched.
  const pluginDisableGuard = useCallback(async () => {
    if (!pluginPageDirtyRef.current) return true;
    return await new Promise<boolean>((resolve) => {
      setDisableGuard(() => resolve);
    });
  }, []);

  // Back arrow: resolve through the depth-aware `onBack` (launching route) when
  // provided, else fall back to the card list. Routed through the same dirty
  // guard via the BACK_SENTINEL pending value so unsaved edits still prompt.
  // See change: fix-settings-back-to-launching-route.
  const performBack = useCallback(() => {
    if (onBack) onBack();
    else navigate("/");
  }, [onBack, navigate]);
  const requestBack = useCallback(() => {
    if (isDirtyRef.current) setPendingNav(BACK_SENTINEL);
    else performBack();
  }, [performBack]);

  // Overlay dismissal (backdrop / Escape / ✕) — gestures the full page never
  // had. Route them through the SAME prompt as the back arrow rather than
  // letting the container navigate out from under unsaved edits (R1). Opt-in,
  // so this arms only while dirty.
  // See change: add-route-backed-overlay-dialogs (task 6.2).
  useOverlayDismissGuard(isDirty, requestBack);

  // Hard exits (tab close / reload / Electron window close): native prompt,
  // registered only while dirty.
  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [isDirty]);

  // Browser back/forward: while dirty, re-push state and prompt instead of
  // losing edits. See change: unify-settings-save-contract.
  useEffect(() => {
    if (!isDirty) return;
    window.history.pushState(null, "", window.location.href);
    const onPop = () => {
      if (isDirtyRef.current) {
        window.history.pushState(null, "", window.location.href);
        // Discarding must return to the LAUNCHING route, not the card list.
        // The old hardcoded "/" evicted the user to the cards — exactly the
        // defect this change exists to fix (D1b).
        // See change: add-route-backed-overlay-dialogs (task 6.3).
        setPendingNav(BACK_SENTINEL);
      }
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [isDirty]);

  const confirmDiscardLeave = useCallback(() => {
    const to = pendingNav;
    handleDiscard();
    setPendingNav(null);
    if (to === BACK_SENTINEL) performBack();
    else if (to) navigate(to);
  }, [pendingNav, handleDiscard, navigate, performBack]);

  const confirmSaveLeave = useCallback(async () => {
    const to = pendingNav;
    const ok = await handleSave();
    setPendingNav(null);
    if (!ok) {
      // Save failed: the navigation never happens, so the carried scroll
      // intent must not survive for a later page switch to inherit.
      pendingScrollTargetRef.current = null;
      return;
    }
    if (to === BACK_SENTINEL) performBack();
    else if (to) navigate(to);
  }, [pendingNav, handleSave, navigate, performBack]);

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center text-[var(--text-tertiary)]">
        {t("settings.loading", undefined, "Loading settings...")}
      </div>
    );
  }

  if (!config) {
    return (
      <div className="flex-1 flex items-center justify-center text-red-400">
        {t("settings.failedLoad", undefined, "Failed to load settings")}
      </div>
    );
  }

  const update = (fn: (c: Config) => void) => {
    setConfig((prev) => {
      if (!prev) return prev;
      const next = JSON.parse(JSON.stringify(prev));
      fn(next);
      return next;
    });
  };

  const ensureAuth = (): AuthConfig => {
    if (!config.auth) {
      const auth: AuthConfig = { secret: "", providers: {}, allowedUsers: [] };
      update((c) => { c.auth = auth; });
      return auth;
    }
    return config.auth;
  };

  // Left-nav page groups. See change: reorganize-settings-into-pages.
  // Models is FIRST: it decides which model every session, agent and flow runs
  // on. Promoted plugin pages render after its built-in items.
  // See change: promote-model-roles-settings.
  const navGroups: { id: string; label: string; items: { id: string; label: string; icon: string }[] }[] = [
    {
      id: "models",
      label: t("settings.groupModels", undefined, "Models"),
      items: [
        { id: "providers", label: t("settings.providers", undefined, "Providers"), icon: mdiKey },
      ],
    },
    {
      id: "pi",
      label: t("settings.groupPi", undefined, "pi"),
      items: [
        { id: "pi-settings", label: t("settings.piSettingsPage", undefined, "pi settings"), icon: mdiTune },
      ],
    },
    {
      id: "dashboard",
      label: t("settings.groupDashboard", undefined, "Dashboard"),
      items: [
        { id: "general", label: t("settings.general", undefined, "General"), icon: mdiCog },
        { id: "server", label: i18nT("common.server", undefined, "Server"), icon: mdiServer },
        { id: "sessions", label: t("settings.sessions", undefined, "Sessions"), icon: mdiViewDashboard },
      ],
    },
    {
      id: "network",
      label: t("settings.groupNetwork", undefined, "Network"),
      items: [
        { id: "remote", label: t("settings.remoteServers", undefined, "Remote Servers"), icon: mdiWeb },
        { id: "gateway", label: t("settings.gateway", undefined, "Gateway"), icon: mdiTunnel },
        { id: "security", label: t("settings.security", undefined, "Security"), icon: mdiLock },
        { id: "access", label: t("settings.access", undefined, "Access"), icon: mdiShieldCheck },
        { id: "vault", label: t("settings.vault", undefined, "Vault"), icon: mdiShieldKey },
      ],
    },
    {
      id: "services",
      label: t("settings.groupServices", undefined, "Services"),
      items: [
        { id: "services", label: t("settings.services", undefined, "All services"), icon: mdiCubeOutline },
        { id: "runtimes", label: t("settings.runtimes", undefined, "Runtimes"), icon: mdiChip },
      ],
    },
    {
      id: "add-ons",
      label: t("settings.groupAddons", undefined, "Add-ons"),
      items: [
        { id: "add-ons", label: t("settings.addons", undefined, "Add-ons"), icon: mdiPackageVariant },
        { id: "plugins", label: t("settings.plugins", undefined, "Plugins"), icon: mdiPuzzle },
        { id: "openspec", label: t("settings.openspec", undefined, "OpenSpec"), icon: mdiClipboardText },
      ],
    },
    {
      id: "resources",
      label: t("settings.groupResources", undefined, "Resources"),
      items: [
        { id: "skills", label: i18nT("common.skills", undefined, "Skills"), icon: mdiBookOpenPageVariant },
        { id: "agents", label: i18nT("common.agents", undefined, "Agents"), icon: mdiRobotOutline },
        { id: "extensions", label: i18nT("packages.extensions", undefined, "Extensions"), icon: mdiPuzzleOutline },
        { id: "prompts", label: i18nT("session.prompts", undefined, "Prompts"), icon: mdiTextBoxOutline },
        { id: "themes", label: i18nT("common.themes", undefined, "Themes"), icon: mdiPalette },
      ],
    },
    {
      id: "advanced",
      label: t("settings.groupAdvanced", undefined, "Advanced"),
      items: [
        { id: "developer", label: t("settings.developer", undefined, "Developer"), icon: mdiWrench },
        { id: "instructions", label: i18nT("common.instructions", undefined, "Instructions"), icon: mdiFileDocumentEditOutline },
      ],
    },
  ];

  // Save Bar attribution: every dirty page, named and navigable. Plugin pages
  // read `Plugins › <Display Name>`. No cap — wrapping is accepted (Non-Goals).
  // See change: plugin-settings-pages (design D5).
  const dirtyPageEntries = Array.from(dirtyPages).map((page) => {
    if (page.startsWith("plugins/")) {
      const id = page.slice("plugins/".length);
      // A promoted page is named by its placement: `<Group> › <nav.label>`.
      // See change: promote-model-roles-settings (design D4).
      const promo = promotions.get(id);
      if (promo) {
        const groupLabel = navGroups.find((g) => g.id === promo.group)?.label ?? promo.group;
        return { page, label: `${groupLabel} › ${promo.label}`, to: `/settings/${page}` };
      }
      const name = pluginRows.find((r) => r.id === id)?.displayName ?? id;
      return { page, label: `${t("settings.plugins", undefined, "Plugins")} › ${name}`, to: `/settings/${page}` };
    }
    const item = navGroups.flatMap((g) => g.items).find((i) => i.id === page);
    return { page, label: item?.label ?? page, to: `/settings/${page}` };
  });

  return (
    <SettingsDraftProvider registry={draftRegistry}>
    {/* `min-h-0`, not `h-full`: the flush Dialog panel is a max-h-capped flex
        column with no definite height, so `h-full` resolves to `auto` and this
        root grows to content (clipping, no scroller). `min-h-0` releases the
        flex item's content floor so the body below can scroll. Shared with the
        MobileShell detail panel, which is also a definite-height flex column.
        See change: fix-flush-dialog-scroll-and-close-collision. */}
    <div className="flex-1 flex flex-col min-w-0 min-h-0">
      {/* Header */}
      <div data-testid="settings-header" className="flex items-center gap-3 p-4 border-b border-[var(--border-primary)] shrink-0">
        <button
          onClick={() => requestBack()}
          className="text-[var(--text-muted)] hover:text-[var(--text-secondary)]"
          title={t("common.back", undefined, "Back")}
        >
          <Icon path={mdiArrowLeft} size={0.8} />
        </button>
        <h1 className="text-lg font-bold text-[var(--text-primary)]">{t("common.settings", undefined, "Settings")}</h1>
        {dirtyPageEntries.length > 0 && (
          <span
            data-testid="settings-dirty-page-count"
            title={t(
              "settings.unsavedPageCount",
              undefined,
              `${dirtyPageEntries.length} page(s) with unsaved changes`,
            )}
            className="px-1.5 py-0.5 rounded text-[11px] font-medium bg-amber-400/20 text-amber-400 border border-amber-400/40"
          >
            {dirtyPageEntries.length}
          </span>
        )}
        <div className="flex-1" />
        <button
          onClick={() => { setMessage(null); restart.run(); }}
          disabled={restarting || saving}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--bg-tertiary)] hover:bg-[var(--bg-secondary)] text-[var(--text-secondary)] text-sm font-medium disabled:opacity-50 border border-[var(--border-secondary)]"
          title={
            restartPendingForBindHost
              ? t("settings.restartPendingBindHost", undefined, "Restart required — the saved listen interface is not the one this server bound")
              : t("settings.restartServer", undefined, "Restart server")
          }
          data-testid="settings-restart-button"
          data-restart-pending={restartPendingForBindHost ? "true" : "false"}
        >
          <Icon path={mdiRestart} size={0.6} />
          {restarting ? t("common.restarting", undefined, "Restarting...") : t("common.restart", undefined, "Restart")}
          {restartPendingForBindHost && (
            <span
              data-testid="settings-restart-pending-dot"
              aria-label={t("settings.restartPending", undefined, "Restart pending")}
              className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-[var(--warn-fg,#e2b24a)]"
            />
          )}
        </button>
      </div>

      {/* Message */}
      {message && (
        <div className={`px-4 py-2 text-sm shrink-0 ${
          message.type === "success" ? "bg-green-600/20 text-green-400" :
          message.type === "warn" ? "bg-amber-600/20 text-amber-400" :
          "bg-red-600/20 text-red-400"
        }`}>
          {message.type === "warn" && <Icon path={mdiAlert} size={0.5} className="inline mr-1" />}
          {message.text}
        </div>
      )}

      {/* Body: left nav rail + page content */}
      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        <nav
          data-testid="settings-nav-rail"
          aria-label={t("common.settings", undefined, "Settings")}
          className="shrink-0 w-full md:w-56 flex md:flex-col gap-0.5 overflow-x-auto md:overflow-y-auto border-b md:border-b-0 md:border-r border-[var(--border-primary)] p-2"
        >
          {navGroups.map((group) => (
            <div key={group.id} className="contents md:block" data-testid={`settings-nav-group-${group.id}`}>
              <div
                className="hidden md:block px-3 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]"
                data-testid={`settings-nav-group-label-${group.id}`}
              >
                {group.label}
              </div>
              {group.items.map((item) => {
                // Top-level entries compare against `activeTab`; the `plugins`
                // parent is active only on the activation index, never when a
                // child page is open (design D8a).
                const active =
                  item.id === "plugins"
                    ? activeTab === "plugins" && !activePluginId
                    : activeTab === item.id;
                return (
                  <div key={item.id} className="contents md:block">
                  <div className={item.id === "plugins" ? "flex items-center gap-1 md:w-full" : "contents"}>
                  <button
                    onClick={() => requestRailNavigate("/settings/" + item.id)}
                    aria-current={active ? "page" : undefined}
                    aria-describedby={item.id === "add-ons" && addonIssueCount > 0 ? "nav-addons-issues-desc" : undefined}
                    className={`${item.id === "plugins" ? "flex-1 min-w-0" : "w-full"} flex items-center gap-2.5 px-3 py-2 rounded-md text-sm ${RAIL_ITEM} ${
                      active ? RAIL_ACTIVE : RAIL_IDLE
                    }`}
                  >
                    <Icon path={item.icon} size={0.65} />
                    {item.label}
                    {item.id === "services" && servicesNeedingAttention > 0 && (
                      <span data-testid="nav-services-attention" className="ml-auto flex items-center">
                        <Icon path={mdiAlertCircleOutline} size={0.7} className="shrink-0 text-[var(--severity-error-fg)]" aria-hidden="true" />
                        <span className="sr-only">
                          {t("settings.servicesAttention", { count: servicesNeedingAttention }, `${servicesNeedingAttention} services need attention`)}
                        </span>
                      </span>
                    )}
                    {item.id === "add-ons" && addonIssueCount > 0 && (
                      <>
                        {/* Excluded from the button's accessible name (it stays "Add-ons"); announced as its description. */}
                        <span
                          data-testid="nav-addons-issues"
                          aria-hidden="true"
                          className="ml-auto text-[11px] leading-none px-1.5 py-0.5 rounded-full bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)] border border-[var(--severity-warning-border)]"
                        >
                          {addonIssueCount}
                        </span>
                        <span id="nav-addons-issues-desc" aria-hidden="true" className="sr-only">
                          {t("settings.addonsIssues", { count: addonIssueCount }, `${addonIssueCount} add-on issues`)}
                        </span>
                      </>
                    )}
                    {dirtyPages.has(item.id) && (
                      <span
                        data-testid={`nav-dirty-${item.id}`}
                        title={t("settings.unsavedOnPage", undefined, "Unsaved changes on this page")}
                        className={RAIL_DIRTY_DOT}
                      />
                    )}
                  </button>
                  {item.id === "plugins" && pluginNavChildren.length > 0 && (
                    <button
                      type="button"
                      data-testid="nav-plugins-toggle"
                      aria-expanded={pluginsExpanded}
                      aria-controls="settings-nav-plugins-children"
                      disabled={pluginsForcedOpen}
                      aria-label={
                        pluginsExpanded
                          ? t("settings.pluginsHide", undefined, "Hide plugin pages")
                          : t("settings.pluginsShow", { count: pluginNavChildren.length }, `Show plugin pages (${pluginNavChildren.length})`)
                      }
                      onClick={() => setPluginsExpandedPref(!pluginsExpanded)}
                      className={`shrink-0 flex items-center gap-0.5 px-1.5 py-1 rounded-md text-xs ${RAIL_ITEM} ${RAIL_IDLE} disabled:cursor-default`}
                    >
                      {!pluginsExpanded && <span>{pluginNavChildren.length}</span>}
                      <Icon path={pluginsExpanded ? mdiChevronDown : mdiChevronRight} size={0.6} />
                    </button>
                  )}
                  </div>
                  <div id={item.id === "plugins" ? "settings-nav-plugins-children" : undefined} className="contents md:block">
                  {item.id === "plugins" && pluginsExpanded &&
                    pluginNavChildren.map(({ row: p, pointer }) => {
                      if (pointer) {
                        // Promoted plugin: a pointer to the same URL. A
                        // separate branch that NEVER sets `aria-current`, so the
                        // promoted entry stays the single active one (D4).
                        const promo = promotions.get(p.id);
                        const groupLabel =
                          navGroups.find((g) => g.id === promo?.group)?.label ?? promo?.group ?? "";
                        return (
                          <button
                            key={`plugins/${p.id}`}
                            onClick={() => requestRailNavigate(`/settings/plugins/${p.id}`)}
                            type="button"
                            data-testid={`nav-plugin-pointer-${p.id}`}
                            className={`w-full flex items-center gap-2 pl-9 pr-3 py-1.5 rounded-md text-[13px] ${RAIL_ITEM} ${RAIL_IDLE}`}
                          >
                            <span className="truncate">{p.displayName}</span>
                            <span className="ml-auto text-xs text-[var(--text-secondary)]">↗ {groupLabel}</span>
                          </button>
                        );
                      }
                      const childActive = activePluginId === p.id;
                      const health = pluginNavHealth(p.status);
                      return (
                        <button
                          key={`plugins/${p.id}`}
                          onClick={() => requestRailNavigate(`/settings/plugins/${p.id}`)}
                          aria-current={childActive ? "page" : undefined}
                          data-testid={`nav-plugin-${p.id}`}
                          className={`w-full flex items-center gap-2 pl-9 pr-3 py-1.5 rounded-md text-[13px] ${RAIL_ITEM} ${
                            childActive ? RAIL_ACTIVE : RAIL_IDLE
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${health.cls}`}
                            data-testid={`nav-plugin-status-${p.id}`}
                            role="img"
                            aria-label={health.label}
                            title={health.label}
                          />
                          <span className="truncate">{p.displayName}</span>
                          {dirtyPages.has(`plugins/${p.id}`) && (
                            <span
                              data-testid={`nav-dirty-plugins/${p.id}`}
                              title={t("settings.unsavedOnPage", undefined, "Unsaved changes on this page")}
                              className={RAIL_DIRTY_DOT}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                  </div>
                );
              })}
              {Array.from(promotions.values())
                .filter((promo) => promo.group === group.id)
                .map((promo) => {
                  // Promoted plugin page: placement only, URL unchanged. Keyed
                  // by the plugin page key so the dirty dot works unchanged; a
                  // disabled plugin stays listed, dimmed, with an "off" marker
                  // (design D4/D6). See change: promote-model-roles-settings.
                  const row = pluginRows.find((r) => r.id === promo.pluginId);
                  const enabled = row?.status?.enabled !== false;
                  const promoActive = activeTab === "plugins" && activePluginId === promo.pluginId;
                  const health = pluginNavHealth(row?.status ?? null);
                  return (
                    <button
                      key={`plugins/${promo.pluginId}`}
                      onClick={() => requestRailNavigate(`/settings/plugins/${promo.pluginId}`)}
                      aria-current={promoActive ? "page" : undefined}
                      type="button"
                      data-testid={`nav-promoted-${promo.pluginId}`}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-md text-sm ${RAIL_ITEM} ${
                        promoActive ? RAIL_ACTIVE : RAIL_IDLE
                      }`}
                    >
                      <Icon path={mdiPackageVariantClosed} size={0.65} />
                      <span className="truncate">{promo.label}</span>
                      {enabled ? (
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${health.cls}`}
                          data-testid={`nav-plugin-status-${promo.pluginId}`}
                          role="img"
                          aria-label={health.label}
                          title={health.label}
                        />
                      ) : (
                        <span
                          className="text-xs text-[var(--text-secondary)]"
                          data-testid={`nav-promoted-off-${promo.pluginId}`}
                        >
                          {t("settings.promotedOff", undefined, "off")}
                        </span>
                      )}
                      {dirtyPages.has(`plugins/${promo.pluginId}`) && (
                        <span
                          data-testid={`nav-dirty-plugins/${promo.pluginId}`}
                          title={t("settings.unsavedOnPage", undefined, "Unsaved changes on this page")}
                          className={RAIL_DIRTY_DOT}
                        />
                      )}
                    </button>
                  );
                })}
            </div>
          ))}
        </nav>

        {/* Page content. The Instructions page is a full-bleed split editor, so
            it renders directly in the content area (no padded/max-width/scroll
            wrapper that would collapse its height). See change:
            directory-settings-page-and-scoped-md-editing. */}
        <div data-testid="settings-content" className="flex-1 min-h-0 min-w-0 flex flex-col">
          {/* The settings pages scroll in `settingsPaneRef` below — that pane is
              what clips a popover opened inside it (e.g. the Default Model
              selector), so it provides itself as the popover boundary.

              The provider sits ABOVE the branch, but the ref is attached only
              inside the third branch. On the `instructions` and resource-grid
              branches `.current` is null and the hook falls back to the
              viewport — correct today because neither hosts a popover consumer.
              A popover added to either branch must attach the ref to that
              branch's own scroll pane, or it will silently measure against the
              viewport again. See change: fix-popover-pane-bounded-height. */}
          <PopoverBoundaryProvider value={settingsPaneRef}>
          {activeTab === "instructions" ? (
            <InstructionsPage />
          ) : activeTab in RESOURCE_TAB_TYPE ? (
            <div className="flex-1 overflow-y-auto min-w-0">
              <ScopedResourceGrid
                page={activeTab as ResourcePageId}
                data={piResources.data}
                isLoading={piResources.isLoading}
                error={piResources.error}
                refresh={piResources.refresh}
                activation={resourceActivation}
              />
            </div>
          ) : (
          <div ref={settingsPaneRef} className="p-4 space-y-6 max-w-3xl overflow-y-auto">

            {activeTab === "general" && (
              <>
                <PiVersionAdvisory compatibility={compatibility} onChangeRuntime={navigateToRuntimePicker} />
                {/* Always-visible read-only summary — NOT gated on the advisory's
                    visibility condition (it renders from `piRuntime`, the
                    advisory from `compatibility`). See change:
                    surface-pi-runtime-on-general. */}
                <PiRuntimeStatusRow piRuntime={piRuntime} onChangeRuntime={navigateToRuntimePicker} />
                <Section title={t("settings.interface", undefined, "Interface")}>
                  <p className="text-xs text-[var(--text-tertiary)] mb-2">
                    {t("settings.interfaceDescription", undefined, "Choose the dashboard interface language. The selection is saved in this browser.")}
                  </p>
                  <SelectField
                    hint={i18nT("settings.hint.uiLanguage", undefined, "UI language for the dashboard. Session content is never translated.")}
                    label={t("settings.language", undefined, "Language")}
                    value={language}
                    options={LANGUAGE_OPTIONS}
                    onChange={(v) => setLanguage(v as Language)}
                  />
                  {/* Moved here from Sessions: it names the installed PWA, which
                      is an interface concern, not a session one. Its
                      CONFIG_FIELD_PAGE entry moved to "general" in the same
                      change so the Save Bar chip follows it.
                      See change: reorganize-settings-pages-and-descriptions. */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-sm text-[var(--text-secondary)]">{i18nT("landing.pwaDisplayName", undefined, "PWA Display Name")}</label>
                      <input
                        type="text"
                        className="w-56 bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded px-2 py-1 text-sm text-[var(--text-primary)]"
                        placeholder={i18nT("common.autoFromHostname", undefined, "(auto from hostname)")}
                        value={config.dashboardName ?? ""}
                        onChange={(e) => update((c) => { c.dashboardName = e.target.value; })}
                      />
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("landing.shownOnTheHomeScreenApp", undefined, "Shown on the home screen / app drawer when the dashboard is installed as a PWA. Leave blank to auto-derive from the request")} <code>{i18nT("common.host", undefined, "Host")}</code> {i18nT("common.headerOrTheServerHostnameDistinguishe", undefined, "header (or the server hostname). Distinguishes installs from multiple machines or tunnels.")}
                    </p>
                  </div>
                  {/* Rich-viewer too-large gate for the editor pane (live, no
                      restart). Bespoke bounded control — the shared NumberField
                      has no bounds; follows the spawn-register timeout precedent.
                      See change: gate-changed-on-disk-by-content. */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-sm text-[var(--text-secondary)]" htmlFor="editor-large-file-limit">
                        {i18nT("settings.editorLargeFileLimit", undefined, "Editor large-file limit")}
                        <span className="ml-1.5 px-1 py-0.5 rounded text-[10px] align-middle bg-[var(--bg-tertiary)] text-[var(--text-tertiary)]">MB</span>
                      </label>
                      <input
                        id="editor-large-file-limit"
                        data-testid="editor-large-file-limit-input"
                        type="text"
                        inputMode="numeric"
                        className={`w-28 bg-[var(--bg-secondary)] border rounded px-2 py-1 text-sm text-[var(--text-primary)] text-right ${
                          editorLimitInvalid ? "border-red-500 text-red-400" : "border-[var(--border-secondary)]"
                        }`}
                        value={editorLimitText ?? String(config.editor?.largeFileLimitMb ?? 10)}
                        onChange={(e) => {
                          const raw = e.target.value;
                          setEditorLimitText(raw);
                          const v = parseEditorLimitMb(raw);
                          if (v !== null) update((c) => { c.editor = { ...c.editor, largeFileLimitMb: v }; });
                        }}
                      />
                    </div>
                    {editorLimitInvalid && (
                      <p data-testid="editor-large-file-limit-error" className="mt-1 text-xs text-red-400">
                        {i18nT("settings.editorLargeFileLimitInvalid", undefined, "Must be a whole number between 1 and 256.")}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("settings.editorLargeFileLimitHint", undefined, "Files above this size open as a download-only notice instead of a rich preview (Markdown, spreadsheets, PDF, images). Larger values let big files render but can freeze the tab while they do. Text files in the code editor are never limited. Default 10, range 1–256. Applies without a restart.")}
                    </p>
                  </div>
                </Section>
                <DisplayPrefsSection />
                <CardSectionsSection />
              </>
            )}

            {activeTab === "server" && (
              <>
                <Section title={t("settings.ports", undefined, "Ports")}>
                  <NumberField label={t("settings.httpPort", undefined, "HTTP Port")} value={config.port} onChange={(v) => update((c) => { c.port = v; })} hint={i18nT("settings.hint.httpPort", undefined, "Port the dashboard web UI and REST API listen on. Changing it needs a restart and breaks bookmarked URLs. Default 8000.")} />
                  <NumberField label={t("settings.piGatewayPort", undefined, "Pi Gateway Port")} value={config.piPort} onChange={(v) => update((c) => { c.piPort = v; })} hint={i18nT("settings.hint.piGatewayPort", undefined, "Port pi sessions connect their bridge WebSocket to. Must be free and reachable from every machine running pi. Default 8001.")} />
                  {gatewayEndpoint !== undefined && (
                    <p
                      className="text-xs text-[var(--text-tertiary)] -mt-2 mb-3"
                      data-testid="gateway-transport-live"
                      data-transport={typeof gatewayEndpoint === "string" ? "unix" : gatewayEndpoint === null ? "none" : "tcp"}
                    >
                      {typeof gatewayEndpoint === "string"
                        ? i18nT("settings.gatewayLiveSocket", undefined, "Currently serving bridges on a local socket:")
                        : gatewayEndpoint === null
                          ? i18nT("settings.gatewayLiveNone", undefined, "No bridge listener is currently bound.")
                          : i18nT("settings.gatewayLiveTcp", undefined, "Currently listening on port:")}
                      {gatewayEndpoint !== null && (
                        <span className="ml-1 font-mono break-all">{String(gatewayEndpoint)}</span>
                      )}
                    </p>
                  )}
                  <ListenInterfaceField
                    bindHost={config.bindHost ?? "127.0.0.1"}
                    hasGuardConfig={hasGuardConfig(config)}
                    onChange={(v) => update((c) => { c.bindHost = v; })}
                  />
                </Section>
                <Section title={t("settings.idleShutdown", undefined, "Idle shutdown")}>
                  <ToggleField label={t("settings.autoShutdown", undefined, "Auto Shutdown")} value={config.autoShutdown} onChange={(v) => update((c) => { c.autoShutdown = v; })} hint={i18nT("settings.hint.autoShutdown", undefined, "Stop the server once no session has been active for the window below. Off keeps it running forever.")} />
                  {config.autoShutdown && (
                    <GatedGroup>
                      <NumberField label={i18nT("status.idleSecondsBeforeShutdown", undefined, "Idle before shutdown")} unit="s" value={config.shutdownIdleSeconds} onChange={(v) => update((c) => { c.shutdownIdleSeconds = v; })} hint={i18nT("settings.hint.idleBeforeShutdown", undefined, "Idle time before shutting down. Counts from the last session event, not the last page view.")} />
                    </GatedGroup>
                  )}
                </Section>
                <Section title={t("settings.tunnel", undefined, "Gateway")}>
                  <ToggleField label={t("settings.enableZrokTunnel", undefined, "Enable Gateway")} value={config.tunnel.enabled} onChange={(v) => update((c) => { c.tunnel.enabled = v; })} hint={i18nT("settings.hint.enableGateway", undefined, "Expose the dashboard through a public tunnel.")} />
                  <div className="mt-3 pt-3 border-t border-[var(--border-secondary)] space-y-2">
                    <p className="text-xs text-[var(--text-tertiary)]">
                      {i18nT("tunnel.watchdogProbesThePublicTunnelUrl", undefined, "Watchdog probes the public Gateway URL periodically and recycles it after consecutive failures (e.g. a zrok edge returning 502).")}
                    </p>
                    <ToggleField
                      hint={i18nT("settings.hint.enableWatchdog", undefined, "Probe the tunnel on a timer and restart it when it stops answering. Off leaves a dead tunnel dead until you notice.")}
                      label={t("settings.enableWatchdog", undefined, "Enable Watchdog")}
                      value={config.tunnel.watchdog?.enabled ?? true}
                      onChange={(v) => update((c) => {
                        c.tunnel.watchdog = {
                          enabled: v,
                          intervalMs: c.tunnel.watchdog?.intervalMs ?? 60000,
                          failureThreshold: c.tunnel.watchdog?.failureThreshold ?? 2,
                          probeTimeoutMs: c.tunnel.watchdog?.probeTimeoutMs ?? 10000,
                        };
                      })}
                    />
                    <NumberField
                      hint={i18nT("settings.hint.probeInterval", undefined, "Time between tunnel health probes. Lower detects a dead tunnel sooner and costs more requests.")}
                      label={t("settings.probeInterval", undefined, "Probe interval")}
                      unit="s"
                      value={Math.round((config.tunnel.watchdog?.intervalMs ?? 60000) / 1000)}
                      onChange={(v) => update((c) => {
                        c.tunnel.watchdog = {
                          enabled: c.tunnel.watchdog?.enabled ?? true,
                          intervalMs: Math.max(5, v) * 1000,
                          failureThreshold: c.tunnel.watchdog?.failureThreshold ?? 2,
                          probeTimeoutMs: c.tunnel.watchdog?.probeTimeoutMs ?? 10000,
                        };
                      })}
                    />
                    <NumberField
                      hint={i18nT("settings.hint.failureThreshold", undefined, "Consecutive failed probes before the watchdog restarts the tunnel. Raise it on a flaky network to avoid needless restarts.")}
                      label={i18nT("settings.failureThreshold", undefined, "Failure Threshold")}
                      value={config.tunnel.watchdog?.failureThreshold ?? 2}
                      onChange={(v) => update((c) => {
                        c.tunnel.watchdog = {
                          enabled: c.tunnel.watchdog?.enabled ?? true,
                          intervalMs: c.tunnel.watchdog?.intervalMs ?? 60000,
                          failureThreshold: Math.max(1, v),
                          probeTimeoutMs: c.tunnel.watchdog?.probeTimeoutMs ?? 10000,
                        };
                      })}
                    />
                    <NumberField
                      hint={i18nT("settings.hint.probeTimeout", undefined, "How long a single probe waits for an answer before counting as a failure.")}
                      label={t("settings.probeTimeout", undefined, "Probe timeout")}
                      unit="s"
                      value={Math.round((config.tunnel.watchdog?.probeTimeoutMs ?? 10000) / 1000)}
                      onChange={(v) => update((c) => {
                        c.tunnel.watchdog = {
                          enabled: c.tunnel.watchdog?.enabled ?? true,
                          intervalMs: c.tunnel.watchdog?.intervalMs ?? 60000,
                          failureThreshold: c.tunnel.watchdog?.failureThreshold ?? 2,
                          probeTimeoutMs: Math.max(1, v) * 1000,
                        };
                      })}
                    />
                  </div>
                </Section>
                {/* Server V8 heap. Separate from Memory Limits below: this
                    bounds the PROCESS, that bounds the event store the process
                    holds. See change: bound-session-heap-and-gc-telemetry. */}
                <Section title={t("settings.serverHeap", undefined, "Server memory (V8 heap)")}>
                  <p
                    data-testid="server-heap-effect-boundary"
                    className="text-xs text-[var(--text-tertiary)] mb-2"
                  >
                    {t(
                      "settings.serverHeapDescription",
                      undefined,
                      "Takes effect on the next restart of the dashboard server, including the in-place restart button. Bounds the V8 heap only — the process also holds memory outside it.",
                    )}
                  </p>
                  <HeapMbField
                    testId="server-heap-max-old-space"
                    onValidityChange={setServerHeapInvalid}
                    label={t("settings.serverHeapMaxOldSpace", undefined, "Server heap ceiling")}
                    value={config.serverHeap?.maxOldSpaceMb ?? DEFAULT_SERVER_HEAP.maxOldSpaceMb}
                    hint={t(
                      "settings.hint.serverHeapMaxOldSpace",
                      undefined,
                      `Old-space ceiling for the dashboard server. Default ${DEFAULT_SERVER_HEAP.maxOldSpaceMb} MB, sized to the event-store byte budget. Raise it if health shows sustained heap use or a climbing major-GC count.`,
                    )}
                    onChange={(v) => update((c) => {
                      c.serverHeap = { ...(c.serverHeap ?? {}), maxOldSpaceMb: v };
                    })}
                  />
                  {typeof effectiveServerHeapMb === "number" &&
                    (config.serverHeap?.maxOldSpaceMb ?? DEFAULT_SERVER_HEAP.maxOldSpaceMb) !==
                      effectiveServerHeapMb && (
                      <p
                        data-testid="server-heap-divergence"
                        className="mt-1 text-xs text-amber-400"
                      >
                        {t(
                          "settings.heap.serverDivergence",
                          { mb: String(effectiveServerHeapMb) },
                          `The running server was started with ${effectiveServerHeapMb} MB. The configured value takes effect on the next restart.`,
                        )}
                      </p>
                    )}
                  <StoreHeapCouplingWarning config={config} testId="server-heap-store-heap-warning" />
                </Section>
                <Section title={t("settings.memoryLimits", undefined, "Memory Limits")}>
                  <p className="text-xs text-[var(--text-tertiary)] mb-2">
                    {t("settings.memoryLimitsDescription", undefined, "Controls for bounding server memory usage. Set to 0 to disable a limit. Requires server restart.")}
                  </p>
                  <NumberField
                    hint={i18nT("settings.hint.maxEventsPerSession", undefined, "Ring-buffer size per session. Older events are trimmed from the middle so the chat head survives. 0 = unlimited (grows without bound).")}
                    label={i18nT("session.maxEventsPerSession", undefined, "Max Events Per Session")}
                    value={config.memoryLimits?.maxEventsPerSession ?? 200}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxEventsPerSession = v;
                    })}
                  />
                  {/* Aggregate serialized-byte budget for ONE session. Stored
                      in bytes, shown in MiB (the operator unit). The hint
                      states the floor (the store clamps up to 4x the per-event
                      ceiling) and that the effective value is visible in
                      /api/health, because a configured value below the floor
                      is accepted as typed but not enforced verbatim.
                      See change: bound-event-store-by-bytes (D5, F1/F3/F7). */}
                  <NumberField
                    hint={i18nT("settings.hint.maxBytesPerSession", undefined, "Byte budget for events retained per session, in MiB. Oldest tool and subagent noise is dropped first so the chat head survives. A floor applies (the server clamps it up to 4x the per-event ceiling) and the effective value is shown in health. 0 = unlimited.")}
                    label={i18nT("session.maxBytesPerSession", undefined, "Max Bytes Per Session")}
                    unit="MiB"
                    value={Math.round((config.memoryLimits?.maxBytesPerSession ?? DEFAULT_MEMORY_LIMITS.maxBytesPerSession) / MIB)}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxBytesPerSession = v * MIB;
                    })}
                  />
                  <NumberField
                    hint={i18nT("settings.hint.maxStringTruncation", undefined, "Cut long strings inside stored events to this length. 0 = never truncate. Relieve memory pressure here before lowering the event cap.")}
                    label={i18nT("settings.maxStringTruncationChars", undefined, "Max string truncation")}
                    unit="chars"
                    value={config.memoryLimits?.maxStringFieldSize ?? 4000}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxStringFieldSize = v;
                    })}
                  />
                  <NumberField
                    hint={i18nT("settings.hint.maxWsBuffer", undefined, "Once a browser's outgoing buffer exceeds this, messages are dropped rather than queued — protects the server from one slow client. 0 = no limit.")}
                    label={i18nT("settings.maxWebsocketBufferBytes", undefined, "Max WebSocket buffer")}
                    unit="bytes"
                    value={config.memoryLimits?.maxWsBufferBytes ?? 4194304}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxWsBufferBytes = v;
                    })}
                  />
                  {/* Global aggregate byte budget — the binding constraint.
                      The per-session budget multiplies by the resident count,
                      so this bounds the SUM directly. Whole idle sessions are
                      evicted first; an evicted session is re-read from its
                      transcript when reopened. See change:
                      bound-event-store-by-bytes (D7, F1/F2/F3/F4). */}
                  <NumberField
                    hint={i18nT("settings.hint.maxTotalEventBytes", undefined, "Total byte budget for events retained across ALL sessions, in MiB. Whole idle sessions are evicted first and re-read from their transcript when reopened. 0 = unlimited.")}
                    label={i18nT("session.maxTotalEventBytes", undefined, "Max Total Event Bytes")}
                    unit="MiB"
                    value={Math.round((config.memoryLimits?.maxTotalEventBytes ?? DEFAULT_MEMORY_LIMITS.maxTotalEventBytes) / MIB)}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxTotalEventBytes = v * MIB;
                    })}
                  />
                  <StoreHeapCouplingWarning config={config} testId="memory-limits-store-heap-warning" />
                  {/* Resident session count — the multiplier on every
                      per-session bound, previously hardcoded at 100 with no
                      operator control. See change: bound-event-store-by-bytes
                      (D8, F2/F4). */}
                  <NumberField
                    hint={i18nT("settings.hint.maxCachedSessions", undefined, "How many sessions the server keeps in memory. Beyond this the least-recently-used idle session is evicted and re-read from its transcript when reopened.")}
                    label={i18nT("session.maxCachedSessions", undefined, "Max Cached Sessions")}
                    value={config.memoryLimits?.maxCachedSessions ?? DEFAULT_MEMORY_LIMITS.maxCachedSessions}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxCachedSessions = v;
                    })}
                  />
                  {/* The hint names the OUTCOME ("keeps the start and the most
                      recent"), not the mechanism ("head/tail window"), mirroring
                      the sibling maxEventsPerSession hint. The section's shared
                      "Requires server restart" line covers this control too.
                      See change: lazy-load-session-history. */}
                  <NumberField
                    hint={i18nT("settings.hint.maxReplayEvents", undefined, "Cap events sent to the browser when reopening a session. Keeps the start and the most recent messages; earlier ones load on demand. 0 = unlimited.")}
                    label={i18nT("session.maxReplayEvents", undefined, "Max Replay Events")}
                    value={config.memoryLimits?.maxReplayEvents ?? DEFAULT_MEMORY_LIMITS.maxReplayEvents}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.maxReplayEvents = v;
                    })}
                  />
                  {/* The mode is INERT at `maxReplayEvents: 0` — no window
                      forms, so there is no shape to choose. Disabled with an
                      explanation rather than hidden: hiding it would make the
                      dependency invisible.

                      The hint carries BOTH the tradeoff (opening messages are
                      omitted) and the SCOPE. Scope is not a detail:
                      `memoryLimits` is server config consulted before any
                      per-client preference, so flipping this changes the
                      transcript shape for every client of this server.
                      See change: add-tail-only-replay-window (D1, D10). */}
                  <SelectField
                    label={i18nT("settings.replayWindowMode", undefined, "Replay window shape")}
                    hint={
                      (config.memoryLimits?.maxReplayEvents ?? DEFAULT_MEMORY_LIMITS.maxReplayEvents) === 0
                        ? i18nT(
                            "settings.hint.replayWindowModeInert",
                            undefined,
                            "Has no effect until Max Replay Events is set to a positive value.",
                          )
                        : i18nT(
                            "settings.hint.replayWindowMode",
                            undefined,
                            "Keep start and recent: the session's opening messages stay pinned above the gap. Recent only: the transcript opens on the latest messages and loads earlier ones as you scroll up, omitting the opening messages. Affects every client of this server.",
                          )
                    }
                    disabled={(config.memoryLimits?.maxReplayEvents ?? DEFAULT_MEMORY_LIMITS.maxReplayEvents) === 0}
                    value={config.memoryLimits?.replayWindowMode ?? DEFAULT_MEMORY_LIMITS.replayWindowMode}
                    options={[
                      { value: "head-tail", label: i18nT("settings.replayWindowMode.headTail", undefined, "Keep start and recent") },
                      { value: "tail-only", label: i18nT("settings.replayWindowMode.tailOnly", undefined, "Recent only") },
                    ]}
                    onChange={(v) => update((c) => {
                      if (!c.memoryLimits) c.memoryLimits = { ...MEMORY_LIMITS_SEED };
                      c.memoryLimits.replayWindowMode = v as "head-tail" | "tail-only";
                    })}
                  />
                  {/* UNCONDITIONAL. A conditional warning comparing the two
                      values is both backwards and undecidable: when
                      `maxEventsPerSession <= maxReplayEvents` no window forms at
                      all, so the warned-about pairing is inert; the genuinely
                      harmful case depends on session size, unknowable at
                      settings time. State the interaction instead.
                      See change: fix-lazy-history-backfill-ux (D8). */}
                  <p
                    data-testid="memory-limits-replay-help"
                    className="text-xs text-[var(--text-secondary)]"
                  >
                    {i18nT(
                      "settings.help.replayWindowRetention",
                      undefined,
                      "Max Replay Events and Max Events Per Session work together: the replay window decides how much of a session the browser receives up front, while the event cap decides how much the server still holds. Earlier messages can only be loaded on demand while the server still holds them.",
                    )}
                  </p>
                </Section>
              </>
            )}

            {activeTab === "sessions" && (
              <>
                <Section title={t("settings.newSessionDefaults", undefined, "New session defaults")}>
                  {/* defaultModel is the setting that decides what every new session IS,
                      so it leads the page in an info callout instead of sitting near the
                      bottom. The caveat is the one the bridge already enforces.
                      See change: reorganize-settings-pages-and-descriptions. */}
                  <div className="rounded border px-3 py-2.5 bg-[var(--severity-info-bg)] border-[var(--severity-info-border)]">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-medium text-[var(--severity-info-fg)]">{t("settings.defaultModel", undefined, "Default model")}</label>
                      <div className="flex items-center gap-2">
                        <ModelSelector
                          current={config.defaultModel || undefined}
                          models={defaultModelOptions}
                          allowRoles
                          onSelect={(v) => {
                            // A role pick adopts the role's level ("" = no explicit override).
                            // See change: default-model-follows-role (D2).
                            update((c) => { c.defaultModel = v; if (v.startsWith("@")) c.defaultThinkingLevel = ""; });
                            rolesSnapshot.refetch();
                          }}
                        />
                        {(() => {
                          // Thinking-level control paired with the Default Model. Levels
                          // derive from the selected model's supportedThinkingLevels (same
                          // source the composer uses). No model selected → locked to `off`:
                          // only `off` renders and selection is a persistence no-op (the
                          // field stays "", never a spurious `off`). See change:
                          // add-default-thinking-level.
                          // A role default is never locked: while the field is empty it shows
                          // the role-derived level tagged `role` (or a `role` placeholder when
                          // unknown). See change: default-model-follows-role (D3).
                          const roleView = roleDefaultView(config.defaultModel, rolesSnapshot.liveRows);
                          const effectiveModel = roleView ? roleView.model : config.defaultModel;
                          const selected = effectiveModel
                            ? defaultModelOptions.find((m) => `${m.provider}/${m.id}` === effectiveModel)
                            : undefined;
                          const locked = !config.defaultModel;
                          if (roleView) {
                            const roleLabel = i18nT("settings.defaultModelRoleTag", undefined, "role");
                            const fromRole = !config.defaultThinkingLevel;
                            return (
                              <ThinkingLevelSelector
                                current={config.defaultThinkingLevel || roleView.level}
                                placeholder={roleLabel}
                                tag={fromRole && roleView.level ? roleLabel : undefined}
                                supportedLevels={selected?.supportedThinkingLevels}
                                onSelect={(v) => update((c) => { c.defaultThinkingLevel = v; })}
                              />
                            );
                          }
                          return (
                            <ThinkingLevelSelector
                              current={config.defaultThinkingLevel || "off"}
                              supportedLevels={locked ? ["off"] : selected?.supportedThinkingLevels}
                              onSelect={(v) => { if (!locked) update((c) => { c.defaultThinkingLevel = v; }); }}
                            />
                          );
                        })()}
                      </div>
                    </div>
                    {/* Catalogue states render HERE, beside the control: the
                        selector trigger is disabled while its list is empty, so
                        an in-picker state would be unreachable.
                        See change: settings-default-model-without-session. */}
                    {catalogueLoading && (
                      <p className="mt-1 text-xs text-[var(--text-tertiary)]" data-testid="default-model-catalogue-loading">
                        {i18nT("settings.modelCatalogueLoading", undefined, "Loading model catalogue…")}
                      </p>
                    )}
                    {catalogueUnavailable && (
                      <p className="mt-1 text-xs text-[var(--severity-warning-fg)]" data-testid="default-model-catalogue-unavailable">
                        {i18nT("settings.modelCatalogueUnavailable", undefined, "The model catalogue could not be loaded. Only models reported by connected sessions are listed.")}
                      </p>
                    )}
                    {piMirror && !piMirror.ok && (
                      <p className="mt-1 text-xs text-[var(--severity-warning-fg)]" data-testid="default-model-pi-mirror-warning">
                        {i18nT("settings.piMirrorFailed", { error: piMirror.error ?? "error" }, `Saved, but pi's own default model could not be updated (${piMirror.error ?? "error"}). Use "Apply dashboard default to pi" on Settings → pi → pi settings.`)}
                      </p>
                    )}
                    {(() => {
                      // Follow hint / dangling notice for an `@role` default: model from the
                      // live group, preset name from the active named group. Roles API absent
                      // → nothing. See change: default-model-follows-role (D3).
                      const view = rolesSnapshot.liveRows ? roleDefaultView(config.defaultModel, rolesSnapshot.liveRows) : null;
                      if (!view) return null;
                      const preset = rolesSnapshot.activePreset;
                      const presetName = preset ? <span className="font-medium text-[var(--text-primary)]">{preset}</span> : null;
                      const refLabels = {
                        noModel: i18nT("common.noModelAssigned", undefined, "No model assigned"),
                        thinking: i18nT("common.roleRefThinking", undefined, "thinking"),
                      };
                      if (view.model) {
                        return (
                          <p className="mt-1 text-xs text-[var(--text-secondary)] flex flex-wrap items-center gap-1" data-testid="default-model-follows">
                            <span>{i18nT("settings.defaultModelFollows", undefined, "Follows")}</span>
                            <RoleRef role={`@${view.role}`} model={view.model} labels={refLabels} />
                            {presetName && <span>{i18nT("settings.defaultModelInPreset", undefined, "in preset")} {presetName}.</span>}
                            <span>{i18nT("settings.defaultModelFollowsTail", undefined, "Switching preset changes the model for the next new session.")}</span>
                          </p>
                        );
                      }
                      return (
                        <p className="mt-1 text-xs text-[var(--severity-warning-fg)] flex flex-wrap items-center gap-1" data-testid="default-model-dangling">
                          <RoleRef role={`@${view.role}`} labels={refLabels} />
                          <span>
                            {presetName
                              ? <>{i18nT("settings.defaultModelDanglingInPreset", undefined, "has no model in preset")} {presetName}.</>
                              : i18nT("settings.defaultModelDanglingLive", undefined, "has no model assigned.")}
                          </span>
                          <span>{i18nT("settings.defaultModelDanglingTail", undefined, "New sessions use pi's own default model until it is assigned.")}</span>
                        </p>
                      );
                    })()}
                    {/* `unresolved-role` is covered by the dangling notice (one notice per condition). */}
                    {piMirror?.ok && piMirror.skipped === "no-provider-separator" && (
                      <p className="mt-1 text-xs text-[var(--text-tertiary)]" data-testid="default-model-pi-mirror-skipped">
                        {i18nT("settings.piMirrorSkipped", undefined, "Saved. pi's own default model was not updated because the model id has no provider prefix.")}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("settings.hint.defaultModel", undefined, "Applied only to brand-new sessions. A resumed session keeps the model it was started with. Leave empty to use pi's own default.")}
                    </p>
                  </div>
                  <SelectField
                    hint={i18nT("settings.hint.sessionStrategy", undefined, "How +Session launches pi. Tmux keeps an attachable terminal you can join from a shell; headless runs detached and is lighter.")}
                    label={t("settings.spawnStrategy", undefined, "+Session Strategy")}
                    value={config.spawnStrategy}
                    options={[{ value: "headless", label: "Headless" }, { value: "tmux", label: "Tmux" }]}
                    onChange={(v) => update((c) => { c.spawnStrategy = v; })}
                  />
                  <AutoNameSessionsToggle
                    hint={<>
                      {i18nT("settings.autoNameSessionsDesc", undefined, "Let pi automatically name new sessions by their topic.")}
                      {" "}
                      {/* The naming model is the `naming` role, so it is configured in
                          the Roles panel rather than here — one source of truth, no
                          second preference. This pointer exists so it is still
                          discoverable at the point of use.
                          See change: fix-auto-naming-reasoning-model (design D1). */}
                      <span data-testid="auto-name-model-pointer">
                        {i18nT("settings.autoNameModelPointer", undefined, "The model is the @naming role (Settings → Roles); when it is unassigned, @fast is used.")}
                      </span>
                    </>}
                  />
                </Section>
                <Section title={t("settings.sessionList", undefined, "Session list")}>
                  {/* Instant-apply over WS, outside the Save-bar draft: the
                      value is server-owned and shared across browsers.
                      See change: session-list-group-by. */}
                  {onSetDefaultGroupBy && (
                    <DefaultGroupingField
                      value={groupByPrefs?.defaultGroupBy ?? "none"}
                      onChange={onSetDefaultGroupBy}
                      disabled={!groupByPrefs}
                    />
                  )}
                  <SelectField
                    label={i18nT("common.reattachPlacement", undefined, "Reattach Placement")}
                    value={config.reattachPlacement ?? "always"}
                    options={[
                      { value: "always", label: "Always move to top (default)" },
                      { value: "streaming-only", label: "Only when streaming" },
                      { value: "preserve", label: "Preserve drag order" },
                    ]}
                    onChange={(v) => update((c) => { c.reattachPlacement = v as "preserve" | "streaming-only" | "always"; })}
                    hint={i18nT("common.whenTheDashboardRestartsAndA", undefined, "When the dashboard restarts and a still-alive pi session reconnects, choose where its card goes in the folder list.")}
                  />
                  <ToggleField
                    label={i18nT("session.putCompletedSessionFirst", undefined, "Put completed session first")}
                    value={config.completedFirst ?? false}
                    onChange={(v) => update((c) => { c.completedFirst = v; })}
                    hint={i18nT("session.whenASessionFinishesATurn", undefined, "When a session finishes a turn or ends, move its card to the top of its tier (active, resp. ended). Off keeps the card in place.")}
                  />
                  <SelectField
                    label={i18nT("settings.folderListMode", undefined, "Folder list")}
                    value={config.folderListMode ?? "classic"}
                    options={[
                      { value: "classic", label: i18nT("settings.folderListModeClassic", undefined, "Classic — all folders expanded as you left them") },
                      { value: "accordion", label: i18nT("settings.folderListModeAccordion", undefined, "Accordion — focused folder open, others compact") },
                    ]}
                    onChange={(v) => update((c) => { c.folderListMode = v === "accordion" ? "accordion" : "classic"; })}
                    hint={i18nT("settings.folderListModeHint", undefined, "Accordion keeps the folder you are working in fully open and condenses the rest. Focus mode can switch this on temporarily.")}
                  />
                  {(config.folderListMode ?? "classic") === "accordion" && (
                    <ToggleField
                      label={i18nT("settings.folderAttentionPeek", undefined, "Peek folders that need you")}
                      value={config.folderAttentionPeek ?? true}
                      onChange={(v) => update((c) => { c.folderAttentionPeek = v; })}
                      hint={i18nT("settings.folderAttentionPeekHint", undefined, "In accordion mode, a compact folder shows the sessions that are streaming, asking a question or unread.")}
                    />
                  )}
                  <ToggleField
                    label={i18nT("session.putQuestionSessionFirst", undefined, "Put question session first")}
                    value={config.questionFirst ?? false}
                    onChange={(v) => update((c) => { c.questionFirst = v; })}
                    hint={i18nT("session.whenASessionAsksAQuestion", undefined, "When a session asks a question (ask_user), move its card to the top of the active tier. Off keeps the card in place.")}
                  />
                  {/* archive-sessions-lazy-load: auto-archive policy. Buffered
                      into the draft, saved with the shared Save bar. */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-sm text-[var(--text-secondary)]">
                        {t("settings.archiveAfterDays", undefined, "Archive after")}
                        <span className="ml-1.5 px-1 py-0.5 rounded text-[10px] align-middle bg-[var(--bg-tertiary)] text-[var(--text-tertiary)]">{t("settings.daysUnit", undefined, "days")}</span>
                      </label>
                      <input
                        type="number"
                        aria-label={t("settings.archiveAfterDays", undefined, "Archive after")}
                        className={`w-24 bg-[var(--bg-secondary)] border rounded px-2 py-1 text-sm text-[var(--text-primary)] text-right ${
                          archiveDaysInvalid
                            ? "border-red-500 text-red-400"
                            : "border-[var(--border-secondary)]"
                        }`}
                        value={config.sessionList?.archiveAfterDays ?? 30}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          const invalid = isNaN(v) || v < 0;
                          setArchiveDaysInvalid(invalid);
                          if (!invalid) update((c) => { c.sessionList = { ...c.sessionList, archiveAfterDays: v }; });
                        }}
                      />
                    </div>
                    {archiveDaysInvalid && (
                      <p className="mt-1 text-xs text-red-400" data-testid="archive-after-days-error">
                        {i18nT("settings.archiveDaysInvalid", undefined, "Must be 0 or greater (0 disables age-based auto-archive).")}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("settings.archiveAfterDaysHint", undefined, "Ended sessions older than this are archived automatically out of the live list. 0 disables age-based auto-archive; sessions a plugin declares disposable are still archived when they end.")}
                    </p>
                  </div>
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-sm text-[var(--text-secondary)]">
                        {t("settings.archiveSweepInterval", undefined, "Archive sweep interval")}
                        <span className="ml-1.5 px-1 py-0.5 rounded text-[10px] align-middle bg-[var(--bg-tertiary)] text-[var(--text-tertiary)]">{t("settings.minUnit", undefined, "min")}</span>
                      </label>
                      <input
                        type="number"
                        aria-label={t("settings.archiveSweepInterval", undefined, "Archive sweep interval")}
                        className={`w-24 bg-[var(--bg-secondary)] border rounded px-2 py-1 text-sm text-[var(--text-primary)] text-right ${
                          archiveSweepInvalid
                            ? "border-red-500 text-red-400"
                            : "border-[var(--border-secondary)]"
                        }`}
                        value={config.sessionList?.archiveSweepIntervalMinutes ?? 60}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          const invalid = isNaN(v) || v < 1;
                          setArchiveSweepInvalid(invalid);
                          if (!invalid) update((c) => { c.sessionList = { ...c.sessionList, archiveSweepIntervalMinutes: v }; });
                        }}
                      />
                    </div>
                    {archiveSweepInvalid && (
                      <p className="mt-1 text-xs text-red-400" data-testid="archive-sweep-interval-error">
                        {i18nT("settings.archiveSweepInvalid", undefined, "Must be 1 or greater.")}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("settings.archiveSweepIntervalHint", undefined, "How often the server checks for ended sessions past the archive age.")}
                    </p>
                  </div>
                </Section>
                <Section title={t("settings.lifecycleRecovery", undefined, "Lifecycle & recovery")}>
                  <SelectField
                    label={i18nT("session.reopenSessionsAfterShutdown", undefined, "Reopen sessions after shutdown")}
                    value={config.reopenSessionsAfterShutdown ?? "ask"}
                    options={[
                      { value: "ask", label: "Ask (default)" },
                      { value: "auto", label: "Reopen automatically" },
                      { value: "off", label: "Never" },
                    ]}
                    onChange={(v) => update((c) => { c.reopenSessionsAfterShutdown = v as "off" | "ask" | "auto"; })}
                    hint={i18nT("session.whenSessionsWereRunningAtShutdown", undefined, "When sessions were running when the machine shut down or crashed, offer to reopen them on next launch. Ask shows a prompt; Auto reopens them silently; Never ignores them.")}
                  />
                  <NumberField
                    label={i18nT("session.askUserPromptTimeoutSeconds", undefined, "ask_user prompt timeout")}
                    unit="s"
                    value={config.askUserPromptTimeoutSeconds ?? 300}
                    onChange={(v) => update((c) => { c.askUserPromptTimeoutSeconds = v; })}
                    hint={<>{i18nT("session.howLongAnInteractiveAskUser", undefined, "How long an interactive ask_user prompt waits for an answer before auto-cancelling. Use")} <code>-1</code> (or <code>0</code>{i18nT("common.toWaitForeverDefault3005", undefined, ") to wait forever. Default: 300 (5 min).")}</>}
                  />
                  <div>
                    <div className="flex items-center justify-between">
                      {/* Bespoke control: label/unit cleanup only, never a swap
                          for the shared NumberField (D3). The unit chip mirrors
                          FieldShell's so it reads the same, and the "+Session"
                          prefix stays because it names the spawn button (D10). */}
                      <label className="text-sm text-[var(--text-secondary)]">
                        {i18nT("session.sessionRegisterTimeoutMs", undefined, "+Session register timeout")}
                        <span className="ml-1.5 px-1 py-0.5 rounded text-[10px] align-middle bg-[var(--bg-tertiary)] text-[var(--text-tertiary)]">ms</span>
                      </label>
                      <input
                        type="number"
                        className={`w-28 bg-[var(--bg-secondary)] border rounded px-2 py-1 text-sm text-[var(--text-primary)] text-right ${
                          spawnTimeoutInvalid
                            ? "border-red-500 text-red-400"
                            : "border-[var(--border-secondary)]"
                        }`}
                        value={config.spawnRegisterTimeoutMs ?? 30000}
                        onChange={(e) => {
                          const v = parseInt(e.target.value, 10);
                          const invalid = isNaN(v) || v < 5000 || v > 120000;
                          setSpawnTimeoutInvalid(invalid);
                          if (!invalid) update((c) => { c.spawnRegisterTimeoutMs = v; });
                        }}
                      />
                    </div>
                    {spawnTimeoutInvalid && (
                      <p className="mt-1 text-xs text-red-400">{i18nT("common.mustBeAnIntegerBetween5000", undefined, "Must be an integer between 5000 and 120000.")}</p>
                    )}
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("common.howLongToWaitForA", undefined, "How long to wait for a new pi session to connect before reporting a failure and terminating the new pi process. Default 30000 (30s). Range 5000–120000.")}
                    </p>
                  </div>
                </Section>
                {/* Session V8 heap. DISTINCT from Server ▸ Memory Limits, which
                    bounds the EVENT STORE — the names are close and the
                    concerns are unrelated, so both sections say which is which.
                    See change: bound-session-heap-and-gc-telemetry (D7). */}
                <Section title={t("settings.sessionHeap", undefined, "Session memory (V8 heap)")}>
                  <p
                    data-testid="session-heap-effect-boundary"
                    className="text-xs text-[var(--text-tertiary)] mb-2"
                  >
                    {t(
                      "settings.sessionHeapDescription",
                      undefined,
                      "Applies to newly started sessions — reloading a session counts. No running session is resized. Bounds the V8 heap of the pi process only, not the tools it starts. Unrelated to Server ▸ Memory Limits, which bounds the event store.",
                    )}
                  </p>
                  <HeapMbField
                    testId="session-heap-max-old-space"
                    onValidityChange={setSessionHeapInvalid}
                    label={t("settings.sessionHeapMaxOldSpace", undefined, "Session heap ceiling")}
                    value={config.sessionHeap?.maxOldSpaceMb ?? DEFAULT_SESSION_HEAP.maxOldSpaceMb}
                    hint={t(
                      "settings.hint.sessionHeapMaxOldSpace",
                      undefined,
                      `Old-space ceiling requested for each new pi session. Default ${DEFAULT_SESSION_HEAP.maxOldSpaceMb} MB. V8 adds a fixed overhead, so the reported limit is higher than the request.`,
                    )}
                    onChange={(v) => update((c) => {
                      c.sessionHeap = { ...(c.sessionHeap ?? {}), maxOldSpaceMb: v };
                    })}
                  />
                </Section>
                <Section title={t("settings.worktrees", undefined, "Worktrees")}>
                  <ToggleField
                    label={i18nT("worktree.showWorktreeSpawnButtonsInFolders", undefined, "Show New Worktree buttons in folders and OpenSpec rows")}
                    value={config.gitWorktreeEnabled ?? true}
                    onChange={(v) => update((c) => { c.gitWorktreeEnabled = v; })}

                    hint={<>
                      {i18nT("folders.uiPreferenceOnlyHidesTheFolder", undefined, "UI preference only. Hides the folder")} <code>+Worktree</code> {i18nT("common.buttonAndThePerChange", undefined, "button and the per-change")} <code>⥂2+</code> {i18nT("openspec.buttonOnOpenspecRowsThe", undefined, "button on OpenSpec rows. The")} <code>/api/git/worktree*</code> {i18nT("common.restEndpointsStayReachableForTooling", undefined, "REST endpoints stay reachable for tooling. Default on.")}
                    </>}
                  />
                  <WorktreeAutoInitToggle
                    hint={<>
                      {i18nT("worktree.afterSpawningAWorktreeAutoRun", undefined, "After creating a worktree session, automatically run its declared")} <code>worktreeInit</code> {i18nT("common.hookOnlyWhenAlreadyTrusted", undefined, "hook — only when the hook is already trusted. Untrusted hooks still require a manual Initialize click to grant trust. Default off.")}
                    </>}
                  />
                  {/* Windows-only: bundled-vs-host git & bash. Hidden on
                      macOS/Linux (gitSourceReadout null). See change:
                      embed-git-bash-on-windows. */}
                  {gitSourceReadout && (
                    <SelectField
                      label={i18nT("git.gitBashSource", undefined, "Git & Bash source (Windows)")}
                      value={config.windowsGitSource ?? "auto"}
                      options={[
                        { value: "auto", label: "Auto — host when installed, else bundled (default)" },
                        { value: "host", label: "Host only — use the installed Git for Windows" },
                        { value: "bundled", label: "Bundled only — always use the shipped git" },
                      ]}
                      onChange={(v) => update((c) => { c.windowsGitSource = v as "auto" | "host" | "bundled"; })}

                      hint={<>
                        {i18nT("common.currentlyActive", undefined, "Currently active:")}{" "}
                        <strong>{gitSourceReadout.source}</strong>
                        {gitSourceReadout.gitPath ? <> — <code>{gitSourceReadout.gitPath}</code></> : null}
                        {gitSourceReadout.gitVersion ? <> ({gitSourceReadout.gitVersion})</> : null}
                        . {i18nT("git.gitSourceTakesEffect", undefined, "Takes effect for new sessions. macOS/Linux ignore this setting.")}
                      </>}
                    />
                  )}
                  {/* Which bash.exe the agent resolves while the git source is
                      bundled. Same Windows-only gate. See change:
                      fix-windows-bundled-bash-exe. */}
                  {gitSourceReadout && (
                    <SelectField
                      label={i18nT("git.bashSource", undefined, "Bash for agent commands")}
                      value={config.windowsBashSource ?? "bundled"}
                      options={[
                        { value: "bundled", label: i18nT("git.bashSourceBundled", undefined, "Bundled — shipped bash (default)") },
                        { value: "host", label: i18nT("git.bashSourceHost", undefined, "Host — first bash.exe on PATH, e.g. WSL") },
                      ]}
                      onChange={(v) => update((c) => { c.windowsBashSource = v as "bundled" | "host"; })}
                      hint={<>
                        {i18nT("common.currentlyActive", undefined, "Currently active:")}{" "}
                        {gitSourceReadout.shellPath ? <code>{gitSourceReadout.shellPath}</code> : <strong>—</strong>}
                        . {i18nT("git.bashSourceHint", undefined, "Changes the PATH order only while the git source is bundled. Host also acknowledges a WSL shell in Doctor. Takes effect for new sessions.")}
                      </>}
                    />
                  )}
                </Section>
                {/* "Retry", not "Provider Retry": four of the seven fields
                    (`enabled`, `maxRetries`, `baseDelayMs`, `maxAgentDelayMs`) are turn-level, not
                    provider-scoped. The provider trio keeps its own subhead.
                    Filed under Sessions, not Providers: the observable effect is
                    on a session (waiting / attempt n / countdown / Stop), and the
                    sibling turn-lifecycle timeouts already live here. */}
                <Section title={t("settings.retry", undefined, "Retry")}>
                  <RetrySettingsSection />
                </Section>
                <Section title={t("settings.push.title", undefined, "Push notifications")}>
                  <PushNotificationsSection />
                </Section>
                <FocusSettingsSection />
              </>
            )}

            {/* pi's own global settings.json (typed form + scope editor + raw JSON). The
                three default-model keys are mirrored from the Default model control on the
                Sessions page; `original` is the SAVED dashboard default, the drift baseline.
                See change: pi-settings-full-coverage (design D8). */}
            {activeTab === "pi-settings" && (
              <PiSettingsPage
                dashboardDefaults={piDashboardDefaults}
                refreshKey={piSettingsRefreshKey}
                onNavigate={(page) => requestRailNavigate(`/settings/${page}`)}
              />
            )}

            {activeTab === "gateway" && <GatewayPage />}

            {activeTab === "remote" && (
              <>
                <ServersTab />
              </>
            )}

            {(activeTab === "services" || activeTab === "runtimes") && (
              <React.Suspense fallback={null}>
                <ServicesPages page={activeTab} serviceId={activeServiceId} services={services} navigate={navigate} />
              </React.Suspense>
            )}

            {activeTab === "vault" && (
              <React.Suspense fallback={null}>
                <VaultSection />
              </React.Suspense>
            )}

            {activeTab === "access" && (
              <>
                <AccessPromptsSection selectedCwd={selectedCwd} />
                <AccessSection configTrustMode={resolveClientTrustMode(original).mode} />
                <PiTrustMirrorSection />
              </>
            )}

            {activeTab === "security" && (
              <>
                <Section title={t("settings.auth", undefined, "Authentication")}>
                  <p className="text-xs text-[var(--text-tertiary)] mb-3">
                    {t("settings.authDescription", undefined, "Configure OAuth providers to protect external (Gateway) access. Localhost is always open.")}
                  </p>
                  {openEnrolment.length > 0 && (
                    <div
                      role="status"
                      data-testid="open-enrolment-banner"
                      className="mb-3 rounded border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
                    >
                      <p className="font-medium">{t("settings.openEnrolmentTitle", undefined, "Sign-in is not restricted")}</p>
                      <ul className="mt-1 list-disc pl-4">
                        {openEnrolment.map((e) => (
                          <li key={e.provider} data-testid={`open-enrolment-${e.provider}`}>
                            {e.mode === "refused"
                              ? t("settings.openEnrolmentRefused", { provider: e.provider }, "Sign-in via {provider} is refused: it is a public identity provider and neither Allowed Users nor auth.groupTiers is set. Add allowed users below to enable sign-in.")
                              : t("settings.openEnrolmentOpen", { provider: e.provider }, "{provider} is open to every issuer account: neither Allowed Users nor auth.groupTiers is set. Add allowed users below to restrict it.")}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {["github", "google", "keycloak", "oidc"].map((key) => (
                    <ProviderSection
                      key={key}
                      providerKey={key}
                      provider={config.auth?.providers[key]}
                      onChange={(p) => update((c) => {
                        if (!c.auth) c.auth = { secret: "", providers: {}, allowedUsers: [] };
                        if (p) {
                          c.auth.providers[key] = p;
                        } else {
                          delete c.auth.providers[key];
                        }
                      })}
                    />
                  ))}
                  <div className="mt-3">
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      {t("settings.allowedUsers", undefined, "Allowed Users")} <span className="text-[var(--text-tertiary)]">({t("settings.allowedUsersHint", undefined, "one per line: username, email, or *@domain")})</span>
                    </label>
                    <textarea
                      className="w-full bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded px-2 py-1.5 text-sm text-[var(--text-primary)] font-mono resize-y"
                      rows={3}
                      placeholder={"octocat\nuser@example.com\n*@company.com"}
                      value={(config.auth?.allowedUsers || []).join("\n")}
                      onChange={(e) => {
                        const users = e.target.value.split("\n").map((s) => s.trim()).filter(Boolean);
                        update((c) => {
                          if (!c.auth) c.auth = { secret: "", providers: {}, allowedUsers: [] };
                          c.auth.allowedUsers = users;
                        });
                      }}
                    />
                  </div>
                  {/* OAuth redirect base — the operator's disambiguator when the
                      dashboard answers on several addresses. `publicBaseUrls` is a
                      list; an OAuth redirect_uri must be ONE pre-registered origin,
                      so it is stated here rather than inferred (D7).
                      See change: config-override-oauth-redirect-base. */}
                  <div className="mt-3">
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      {t("settings.redirectBaseUrl", undefined, "OAuth Redirect Base URL")}{" "}
                      <span className="text-[var(--text-tertiary)]">
                        ({t(
                          "settings.redirectBaseUrlHint",
                          undefined,
                          "public origin the provider calls back to, e.g. https://pi.example.com — register the same URL with the provider too",
                        )})
                      </span>
                    </label>
                    <input
                      type="url"
                      inputMode="url"
                      data-testid="redirect-base-url-input"
                      className="w-full bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded px-2 py-1.5 text-sm text-[var(--text-primary)] font-mono"
                      placeholder="https://pi.example.com"
                      value={config.auth?.redirectBaseUrl ?? ""}
                      onChange={(e) => {
                        const value = e.target.value;
                        update((c) => {
                          if (!c.auth) c.auth = { secret: "", providers: {} };
                          // Empty string clears it (`||` semantics, D1) — omitting
                          // the key would PRESERVE the old value instead.
                          c.auth.redirectBaseUrl = value;
                        });
                      }}
                    />
                    {/* Passkeys are bound to this origin's hostname (D3). See
                        change: add-passkey-user-auth. */}
                    <PasskeyImpactNote
                      query={{ redirectBaseUrl: config.auth?.redirectBaseUrl ?? "" }}
                      testId="redirect-base-url-passkey-impact"
                      debounceMs={400}
                    />
                  </div>
                  <div className="mt-3">
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      {t("settings.bypassUrls", undefined, "Bypass URL Prefixes")} <span className="text-[var(--text-tertiary)]">({t("settings.bypassUrlsHint", undefined, "one per line — requests to these paths skip auth")})</span>
                    </label>
                    <textarea
                      className="w-full bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded px-2 py-1.5 text-sm text-[var(--text-primary)] font-mono resize-y"
                      rows={2}
                      data-testid="bypass-urls-textarea"
                      placeholder={"/webhooks/\n/metrics"}
                      value={(config.auth?.bypassUrls || []).join("\n")}
                      onChange={(e) => {
                        const urls = e.target.value.split("\n").map((s) => s.trim()).filter(Boolean);
                        update((c) => {
                          if (!c.auth) c.auth = { secret: "", providers: {} };
                          c.auth.bypassUrls = urls;
                        });
                      }}
                    />
                  </div>
                </Section>
                {networkTrust && (
                <TrustedNetworksSection
                  trust={{
                    ...networkTrust,
                    onModeChange: (mode) => update((c) => {
                      c.network = { ...c.network, trustMode: mode };
                      // Leaving Pair drops a drafted LAN-requests switch: that checkbox lives in the Pair callouts.
                      if (mode !== "pair") c.pairing = { ...c.pairing, acceptLanRequests: original?.pairing?.acceptLanRequests === true };
                    }),
                    onLanChange: (on) => update((c) => { c.pairing = { ...c.pairing, acceptLanRequests: on }; }),
                  }}
                  bypassHosts={config.auth?.bypassHosts ?? []}
                  legacyTrustedNetworks={config.trustedNetworks ?? []}
                  pendingBindHost={pendingBindHost}
                  unreachable={unreachableEntries}
                  bindHostShadowedBy={bindHostShadowedBy}
                  onListenOnAllInterfaces={() => update((c) => { c.bindHost = "0.0.0.0"; })}
                  onGoToServerPage={() => navigate("/settings/server")}
                  onChange={(nets) => update((c) => {
                    if (!c.auth) c.auth = { secret: "", providers: {} };
                    c.auth.bypassHosts = nets;
                  })}
                />
                )}
                {/* Allowed hostnames — the Host gate's operator surface, between
                    the two network-trust neighbours. Mode + hostnames edit the
                    panel draft; the section itself never writes.
                    See change: add-host-allowlist-admission. */}
                <AllowedHostsSection
                  mode={config.hostGate?.mode ?? "enforce"}
                  allowedHosts={config.allowedHosts ?? []}
                  onModeChange={(mode) => update((c) => { c.hostGate = { mode }; })}
                  onAllowedHostsChange={(hosts) => update((c) => { c.allowedHosts = hosts; })}
                  onNavigate={navigate}
                />
                <TrustedTypesSection
                  value={config.security?.trustedTypes}
                  envOverride={config.trustedTypesEnvOverride ?? null}
                  onChange={(mode) => update((c) => {
                    const { trustedTypes: _drop, ...rest } = c.security ?? {};
                    c.security = mode === undefined ? rest : { ...rest, trustedTypes: mode };
                  })}
                />
                <AgentPathGateSection
                  value={config.agentPathGate ?? { enabled: true, timeoutSeconds: 120 }}
                  envOverride={config.agentPathGateEnvOverride ?? null}
                  onChange={(next) => update((c) => { c.agentPathGate = next; })}
                />
                <SudoCredentialSection
                  value={config.sudoCredentialPrompt ?? DEFAULT_SUDO_CREDENTIAL_PROMPT}
                  onChange={(next) => update((c) => { c.sudoCredentialPrompt = next; })}
                />
                <Section title={t("settings.pairDevice", undefined, "Pair a device")}>
                  {/* A route, not a duplicate (D2): Security keeps the words an
                      operator expects and one click to the act, which lives on
                      the Gateway "Connect a device" surface. Body names the
                      destination and what happens there (NN/g link writing);
                      button mirrors the Gateway page's `Open Security →` shape.
                      See mockups/security-pair.html variant A1. */}
                  <p className="mb-3 max-w-[56ch] text-xs text-[var(--text-secondary)]">
                    {t(
                      "settings.pairDeviceBody",
                      undefined,
                      "Pairing happens on the Gateway page, where you pick which endpoint the device connects over, scan the QR, and approve it with the code shown on the device.",
                    )}
                  </p>
                  <button
                    type="button"
                    data-testid="security-pair-link"
                    className="rounded border border-[var(--border-secondary)] px-3 py-1.5 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]"
                    onClick={() => {
                      navigate("/settings/gateway");
                      // The section renders after the route swap — scroll once
                      // it exists, so the link LANDS + SCROLLS (test-plan F3).
                      requestAnimationFrame(() => {
                        document.getElementById("connect-a-device")?.scrollIntoView({ block: "start" });
                      });
                    }}
                  >
                    {t("settings.pairDeviceLink", undefined, "Open Gateway ▸ Connect a device →")}
                  </button>
                </Section>
                <Section title={t("settings.pairedDevices", undefined, "Paired Devices")}>
                  <PairedDevicesSection />
                </Section>
                <Section title={t("settings.users", undefined, "Users")}>
                  <UsersSection />
                </Section>
              </>
            )}

            {activeTab === "providers" && (
              <>
                <Section title={t("settings.providerAuth", undefined, "Provider Authentication")}>
                  <ProviderAuthSection onCredentialsChanged={refetchCatalogue} />
                </Section>
                <Section title={t("settings.apiProxy", undefined, "API Proxy")}>
                  <ModelProxySection
                    config={config.modelProxy ?? {}}
                    onChange={(patch) => update((c) => { c.modelProxy = { ...c.modelProxy, ...patch }; })}
                    availableModels={catalogueModels}
                  />
                </Section>
              </>
            )}

            {activeTab === "add-ons" && (
              <>
                <ElectronRuntimeUpdates />
                <UnifiedPackagesSection />
              </>
            )}

            {activeTab === "plugins" && (
              activePluginRow && activePluginHasSettings ? (
                <PluginSettingsPage
                  row={activePluginRow}
                  toggle={pluginToggle}
                  onLeaveGuard={pluginDisableGuard}
                  onNavigate={requestRailNavigate}
                  promotion={promotions.get(activePluginRow.id)}
                />
              ) : (
                <>
                  {/* Unknown id, or an installed plugin with no settings → the
                      activation index plus a notice, never a blank page or an
                      empty-bodied plugin page (design D2). Held until the list
                      loads so a notice never flashes for a real plugin. */}
                  {activePluginId && !pluginList.loading && !activePluginHasSettings && (
                    <PluginNotFoundNotice pluginId={activePluginId} />
                  )}
                  <PluginsSection list={pluginList} toggle={pluginToggle} contributesSettings={contributesSettings} promotions={promotions} />
                </>
              )
            )}

            {activeTab === "openspec" && (
              <>
                <Section title={t("settings.backgroundPolling", undefined, "Background polling (OpenSpec)")}>
                  <p className="text-xs text-[var(--text-tertiary)] mb-2">
                    {i18nT("settings.controlsHowAggressivelyTheServerPolls", undefined, "Controls how aggressively the server polls")} <code>{i18nT("openspec.openspecList", undefined, "openspec list")}</code> and <code>{i18nT("openspec.openspecStatus", undefined, "openspec status")}</code> {i18nT("folders.forEachKnownDirectoryLongerInterval", undefined, "for each known directory. Longer interval → less CPU, slightly staler UI. Lower concurrency → smoother curve. Change detection")} <code>mtime</code> {i18nT("openspec.skipsRePollingUnchangedProposalsRecom", undefined, "skips re-polling unchanged proposals (recommended).")}
                  </p>
                  <ToggleField
                    hint={i18nT("settings.hint.enableOpenspecPolling", undefined, "Watch registered folders for OpenSpec changes and start new sessions for them. Off disables every setting below.")}
                    label={t("settings.enableOpenSpec", undefined, "Enable OpenSpec")}
                    value={config.openspec?.enabled ?? DEFAULT_OPENSPEC_UI.enabled}
                    onChange={(v) => update((c) => {
                      if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                      c.openspec.enabled = v;
                    })}
                  />
                  <p className="text-xs text-[var(--text-tertiary)] mb-2">
                    {i18nT("openspec.whenOffOpenspecIsFullyDisabled", undefined, "When off, OpenSpec is fully disabled: no polling, no OPENSPEC subcards on session cards. Tuning values below remain but are ignored.")}
                  </p>
                  {(() => {
                    const openspecOff = (config.openspec?.enabled ?? DEFAULT_OPENSPEC_UI.enabled) === false;
                    return (
                      <GatedGroup>
                        <NumberField
                          hint={i18nT("settings.hint.pollInterval", undefined, "Time between scans of every watched folder. Lower reacts faster and costs more filesystem I/O. Range 5–3600.")}
                          label={i18nT("settings.pollIntervalSeconds53600", undefined, "Poll interval")}
                          unit="s"
                          disabled={openspecOff}
                          value={config.openspec?.pollIntervalSeconds ?? DEFAULT_OPENSPEC_UI.pollIntervalSeconds}
                          onChange={(v) => update((c) => {
                            if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                            c.openspec.pollIntervalSeconds = v;
                          })}
                        />
                        <NumberField
                          hint={i18nT("settings.hint.maxConcurrentSpawns", undefined, "Maximum new sessions OpenSpec polling starts at once. Each one is a full pi process — raise only if your machine has the RAM. Range 1–16.")}
                          label={i18nT("session.maxConcurrentSessions116", undefined, "Max concurrent +Sessions")}
                          disabled={openspecOff}
                          value={config.openspec?.maxConcurrentSpawns ?? DEFAULT_OPENSPEC_UI.maxConcurrentSpawns}
                          onChange={(v) => update((c) => {
                            if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                            c.openspec.maxConcurrentSpawns = v;
                          })}
                        />
                        <SelectField
                          hint={i18nT("settings.hint.changeDetection", undefined, "mtime re-reads a proposal only when its file timestamp moved — cheap, but misses same-second edits. always re-reads every tick.")}
                          label={i18nT("common.changeDetection", undefined, "Change Detection")}
                          disabled={openspecOff}
                          value={config.openspec?.changeDetection ?? DEFAULT_OPENSPEC_UI.changeDetection}
                          options={[
                            { value: "mtime", label: "mtime (skip unchanged proposals)" },
                            { value: "always", label: "always (re-poll every tick)" },
                          ]}
                          onChange={(v) => update((c) => {
                            if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                            c.openspec.changeDetection = v as "mtime" | "always";
                          })}
                        />
                        <NumberField
                          hint={i18nT("settings.hint.jitter", undefined, "Random offset added to each interval so many folders don't all scan on the same tick. 0 disables. Range 0–60.")}
                          label={i18nT("settings.jitterSeconds060", undefined, "Jitter")}
                          unit="s"
                          disabled={openspecOff}
                          value={config.openspec?.jitterSeconds ?? DEFAULT_OPENSPEC_UI.jitterSeconds}
                          onChange={(v) => update((c) => {
                            if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                            c.openspec.jitterSeconds = v;
                          })}
                        />
                      </GatedGroup>
                    );
                  })()}
                </Section>
                {/* See change: add-openspec-profile-settings. */}
                <OpenSpecProfileSection />
                {/* Default switch = config draft (Save Bar); the per-cwd actions
                    write immediately and are NOT a Save Bar source.
                    See change: add-pi-spec-driven-schema. */}
                <OpenSpecWorkflowSchemaSection
                  defaultForNewProjects={config.openspec?.workflowSchema?.defaultForNewProjects ?? false}
                  onDefaultChange={(v) => update((c) => {
                    if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                    c.openspec.workflowSchema = { defaultForNewProjects: v };
                  })}
                />
              </>
            )}

            {activeTab === "developer" && (
              <>
                {/* The Developer "Chat Display" section is gone: its only control
                    was a second toggle for displayPrefs.debugTools, which
                    DisplayPrefsSection already owns through the buffered
                    display-prefs draft source. The two desynced until reload
                    because this one PATCHed immediately. Chat-display
                    preferences now live only on General.
                    See change: reorganize-settings-pages-and-descriptions (D7). */}
                <Section title={t("settings.developer", undefined, "Developer")}>
                  <ToggleField label={t("settings.devBuildOnReload", undefined, "Dev Build on Reload")} value={config.devBuildOnReload} onChange={(v) => update((c) => { c.devBuildOnReload = v; })} hint={i18nT("settings.hint.devBuildOnReload", undefined, "Rebuild the web client each time you reload sessions. Slower reloads, but you see client edits without a manual build.")} />
                  <ToggleField
                    label={t("settings.capturePiOutput", undefined, "Capture pi session output (debug)")}
                    value={config.keeperLog?.capturePiOutput ?? false}
                    onChange={(v) => update((c) => { c.keeperLog = { ...c.keeperLog, capturePiOutput: v }; })}
                    hint={t("settings.capturePiOutputHint", undefined, "Writes keeper logs for new sessions: lifecycle lines and the session's full pi stdout/stderr go to keeper-<id>.log, startup errors to keeper-launch-<id>.log. Consumes significant disk on long sessions — leave off unless diagnosing a session. When off, new sessions write no keeper log files.")}
                  />
                  <ToggleField
                    label={t("settings.showPluginInternals", undefined, "Show plugin internals")}
                    value={showPluginInternals}
                    onChange={setShowPluginInternals}
                    hint={t("settings.showPluginInternalsHint", undefined, "Show which UI slots each plugin contributes to, on its settings page. Applies instantly, only in this browser.")}
                  />
                </Section>
                <DiagnosticsSection />
                <PiRuntimeSection />
                {/* Node family picker — same pattern as the pi picker above:
                    one curated selection surface per family. See change:
                    add-node-runtime-family-selection. */}
                <NodeRuntimeSection />
                <ToolsSection />
                <SpawnFailuresSection />
                {/* See change: auto-canvas (task 5.2). */}
                <CanvasTypesSettingsSection selectedCwd={selectedCwd} />
              </>
            )}

          </div>
          )}
          </PopoverBoundaryProvider>
        </div>
      </div>

      {/* Save Bar — present only while dirty (dirty-gated friction) or a
          numeric field is invalid (so the disabled Save explains why). */}
      {(isDirty || editorLimitInvalid || spawnTimeoutInvalid || archiveDaysInvalid || archiveSweepInvalid || sessionHeapInvalid || serverHeapInvalid) && (
        <div
          data-testid="settings-save-bar"
          className="shrink-0 flex items-center gap-3 px-4 py-3 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)]"
        >
          <span className="flex items-center gap-1.5 text-sm text-[var(--text-secondary)]">
            <span data-testid="unsaved-count" className="w-1.5 h-1.5 rounded-full bg-amber-400" />
            {unsavedCount}{" "}
            {unsavedCount === 1
              ? t("settings.unsavedOne", undefined, "unsaved change")
              : t("settings.unsavedMany", undefined, "unsaved changes")}
          </span>
          <div className="flex flex-wrap items-center gap-1.5" data-testid="save-bar-pages">
            {dirtyPageEntries.map((e) => (
              <button
                key={e.page}
                type="button"
                onClick={() => requestRailNavigate(e.to)}
                data-testid={`save-bar-page-${e.page}`}
                className="px-2 py-0.5 rounded text-[11px] text-[var(--text-secondary)] bg-[var(--bg-tertiary)] border border-[var(--border-secondary)] hover:bg-[var(--bg-surface)]"
              >
                {e.label}
              </button>
            ))}
          </div>
          <div className="flex-1" />
          <button
            onClick={handleDiscard}
            disabled={saving}
            data-testid="discard-btn"
            className="px-3 py-1.5 rounded text-sm font-medium text-[var(--text-secondary)] border border-[var(--border-secondary)] hover:bg-[var(--bg-tertiary)] disabled:opacity-50"
          >
            {t("settings.discard", undefined, "Discard")}
          </button>
          <button
            onClick={handleSave}
            disabled={saving || restarting || fieldsInvalid}
            data-testid="save-btn"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50"
          >
            <Icon path={mdiContentSave} size={0.6} />
            {saving ? t("common.saving", undefined, "Saving...") : t("common.save", undefined, "Save changes")}
          </button>
        </div>
      )}
    </div>

    {pendingNav !== null && (
      <UnsavedChangesDialog
        saving={saving}
        onSave={confirmSaveLeave}
        onDiscard={confirmDiscardLeave}
        onCancel={() => {
          // Cancelled navigation: drop the carried scroll intent with the
          // pending destination, so a later chip navigation can't inherit it.
          pendingScrollTargetRef.current = null;
          setPendingNav(null);
        }}
      />
    )}

    {/* Disable-while-dirty: resolves BEFORE the toggle fires, so the rail never
        drops the nav child out from under a dirty source (design OQ3). */}
    {disableGuard !== null && (
      <UnsavedChangesDialog
        saving={saving}
        onSave={async () => {
          const ok = await handleSave();
          setDisableGuard(null);
          disableGuard(ok);
        }}
        onDiscard={() => {
          handleDiscard();
          setDisableGuard(null);
          disableGuard(true);
        }}
        onCancel={() => {
          setDisableGuard(null);
          disableGuard(false);
        }}
      />
    )}
    </SettingsDraftProvider>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

// Unsaved-changes confirm dialog shown when navigating away from a dirty
// panel. Offers Save / Discard / Cancel. See change: unify-settings-save-contract.
function UnsavedChangesDialog({ saving, onSave, onDiscard, onCancel }: {
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  return (
    <DialogPortal>
      <div
        className="fixed inset-0 z-dialog flex items-center justify-center bg-black/50 p-4"
        onClick={onCancel}
      >
        <div
          data-testid="unsaved-changes-dialog"
          className="w-full max-w-sm rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-5 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <h2 className="text-base font-semibold text-[var(--text-primary)] mb-1">
            {t("settings.unsavedTitle", undefined, "Unsaved changes")}
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mb-4">
            {t("settings.unsavedBody", undefined, "You have unsaved settings changes. Save them before leaving?")}
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              data-testid="unsaved-cancel"
              onClick={onCancel}
              disabled={saving}
              className="px-3 py-1.5 rounded text-sm font-medium text-[var(--text-secondary)] border border-[var(--border-secondary)] hover:bg-[var(--bg-tertiary)] disabled:opacity-50"
            >
              {t("settings.keepEditing", undefined, "Cancel")}
            </button>
            <button
              data-testid="unsaved-discard"
              onClick={onDiscard}
              disabled={saving}
              className="px-3 py-1.5 rounded text-sm font-medium text-red-400 border border-red-500/40 hover:bg-red-500/10 disabled:opacity-50"
            >
              {t("settings.discard", undefined, "Discard")}
            </button>
            <button
              data-testid="unsaved-save"
              onClick={onSave}
              disabled={saving}
              className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium disabled:opacity-50"
            >
              {saving ? t("common.saving", undefined, "Saving...") : t("settings.saveChanges", undefined, "Save changes")}
            </button>
          </div>
        </div>
      </div>
    </DialogPortal>
  );
}

// ── Worktree auto-init toggle (auto-init-worktree-on-spawn) ───────────────
// Self-contained: reads the preference on mount, PATCHes immediately on
// toggle (decoupled from the config Save button). Fail-safe to OFF.
function WorktreeAutoInitToggle({ hint }: { hint: React.ReactNode }) {
  // Buffered source: the toggle edits a local draft; the preference persists
  // only on the unified Save. See change: unify-settings-save-contract.
  const [baseline, setBaseline] = useState<boolean | null>(null);
  const [draft, setDraft] = useState(false);
  useEffect(() => {
    let alive = true;
    void fetchAutoInitWorktreePref().then((v) => { if (alive) { setBaseline(v); setDraft(v); } });
    return () => { alive = false; };
  }, []);
  const isDirty = baseline !== null && draft !== baseline;
  const draftRef = useRef(draft); draftRef.current = draft;
  const baseRef = useRef(baseline); baseRef.current = baseline;
  const commit = useCallback(async () => {
    const persisted = await setAutoInitWorktreePref(draftRef.current);
    setBaseline(persisted);
    setDraft(persisted);
  }, []);
  const reset = useCallback(() => { if (baseRef.current !== null) setDraft(baseRef.current); }, []);
  useSettingsDraftSource({ id: "worktree-auto-init", page: "sessions", isDirty, commit, reset });
  return (
    <ToggleField
      hint={hint}
      label={i18nT("worktree.initializeOnWorktree", undefined, "Initialize on worktree")}
      value={draft}
      onChange={setDraft}
    />
  );
}

// ── Auto-name sessions toggle (add-auto-session-naming) ───────────────────
// Self-contained, mirrors WorktreeAutoInitToggle: reads the preference on
// mount, persists on the unified Save. Fail-safe to ON (the default).
function AutoNameSessionsToggle({ hint }: { hint: React.ReactNode }) {
  const [baseline, setBaseline] = useState<boolean | null>(null);
  const [draft, setDraft] = useState(true);
  useEffect(() => {
    let alive = true;
    void fetchAutoNameSessionsPref().then((v) => { if (alive) { setBaseline(v); setDraft(v); } });
    return () => { alive = false; };
  }, []);
  const isDirty = baseline !== null && draft !== baseline;
  const draftRef = useRef(draft); draftRef.current = draft;
  const baseRef = useRef(baseline); baseRef.current = baseline;
  const commit = useCallback(async () => {
    const persisted = await setAutoNameSessionsPref(draftRef.current);
    setBaseline(persisted);
    setDraft(persisted);
  }, []);
  const reset = useCallback(() => { if (baseRef.current !== null) setDraft(baseRef.current); }, []);
  useSettingsDraftSource({ id: "auto-name-sessions", page: "sessions", isDirty, commit, reset });
  return (
    <ToggleField
      hint={hint}
      label={i18nT("settings.autoNameSessions", undefined, "Auto-name sessions")}
      value={draft}
      onChange={setDraft}
    />
  );
}

// ── Display preferences (configurable-chat-display) ───────────────────────────────
function DisplayPrefsSection() {
  const { t } = useI18n();
  const { global } = useDisplayPrefsContext();
  // Buffered source: toggles edit a local draft and persist on the unified
  // Save (the per-session View popover keeps instant apply). See change:
  // unify-settings-save-contract.
  const baselineKey = JSON.stringify(global ?? DISPLAY_PRESETS.standard);
  const [draft, setDraft] = useState<DisplayPrefs>(() => JSON.parse(baselineKey));
  const isDirty = JSON.stringify(draft) !== baselineKey;
  const baselineRef = useRef(baselineKey); baselineRef.current = baselineKey;
  const draftRef = useRef(draft); draftRef.current = draft;
  // Adopt a new baseline (e.g. cross-tab broadcast) only while clean.
  //
  // The MOUNT pass must be a no-op: `useState` already seeded the draft from
  // this very baseline, and re-applying it here reverts a toggle flipped
  // between the commit that painted it and the scheduler's passive-effect
  // flush -- a real first-click-does-nothing bug, and the CI flake
  // "Token stats bar did not flip". Dirtiness is therefore decided against the
  // PREVIOUS baseline inside the updater, where the current draft is readable,
  // instead of a ref written during render (still `false` for that edit).
  const adoptedBaselineRef = useRef(baselineKey);
  useEffect(() => {
    const previous = adoptedBaselineRef.current;
    if (previous === baselineKey) return;
    adoptedBaselineRef.current = baselineKey;
    setDraft((prev) => (JSON.stringify(prev) === previous ? JSON.parse(baselineKey) : prev));
  }, [baselineKey]);

  type ToolCallPatch = Partial<DisplayPrefs["toolCalls"]>;
  type CustomEventGroupsPatch = Partial<DisplayPrefs["customEventGroups"]>;
  type DisplayPrefsPatch =
    Partial<Omit<DisplayPrefs, "toolCalls" | "customEventGroups">> & {
      toolCalls?: ToolCallPatch;
      customEventGroups?: CustomEventGroupsPatch;
    };
  const customGroups = useCustomEventGroups();
  // Tool-call categories loaded plugins declare (manifest `toolCallCategories`): one toggle each.
  const toolCategories = useDeclaredToolCallCategories();
  const patch = useCallback((partial: DisplayPrefsPatch) => {
    setDraft((prev) => ({
      ...prev,
      ...partial,
      toolCalls: { ...prev.toolCalls, ...(partial.toolCalls ?? {}) },
      customEventGroups: mergeCustomEventGroupPrefs(prev.customEventGroups, partial.customEventGroups),
    }));
  }, []);
  const commit = useCallback(async () => {
    const res = await fetch("/api/preferences/display", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draftRef.current),
      credentials: "include",
    });
    if (!res.ok) throw new Error("display prefs");
  }, []);
  const reset = useCallback(() => setDraft(JSON.parse(baselineRef.current)), []);
  useSettingsDraftSource({ id: "display-prefs", page: "general", isDirty, commit, reset });

  const resetToDefaults = useCallback(() => {
    // The preset only carries SHIPPED group ids — a user-configured group
    // absent from it would retain its old value through "reset to defaults".
    // Build the group arm from the FETCHED definitions so every configured id
    // resets to its configured default.
    const groupReset: Record<string, boolean> = {};
    for (const g of customGroups ?? []) groupReset[g.id] = g.default;
    patch({ ...DISPLAY_PRESETS.standard, customEventGroups: groupReset });
  }, [patch, customGroups]);
  const prefs = draft;

  return (
    <Section title={t("settings.chatDisplay", undefined, "Chat display")}>
      <p className="text-xs text-[var(--text-tertiary)] mb-2">
        {t("settings.chatDisplayDescription", undefined, "Hide chat elements you don't need. Per-session overrides live in the chat view's View popover.")}
      </p>
      {/* Three visual sub-sections, ONE draft source. Registering three would
          triple the dirty-chip noise for a single preference blob (D8). */}
      <h3 className="text-xs font-semibold text-[var(--text-primary)] mt-3 mb-2">{t("settings.chatDisplayMessageElements", undefined, "Message elements")}</h3>
      <ToggleField label={t("settings.tokenStatsBar", undefined, "Token stats bar")} value={prefs.tokenStatsBar} onChange={(v) => patch({ tokenStatsBar: v })} hint={i18nT("settings.hint.tokenStatsBar", undefined, "Per-turn token counts and cost under each assistant message.")} />
      <ToggleField label={t("settings.contextUsageBar", undefined, "Context usage bar")} value={prefs.contextUsageBar} onChange={(v) => patch({ contextUsageBar: v })} hint={i18nT("settings.hint.contextUsageBar", undefined, "Bar showing how full the model's context window is. Hide it if you never hit the limit.")} />
      <ToggleField label={t("settings.turnMetadata", undefined, "Turn metadata separators")} value={prefs.turnMetadata} onChange={(v) => patch({ turnMetadata: v })} hint={i18nT("settings.hint.turnMetadataSeparators", undefined, "Thin rule between turns carrying model, duration, and timestamp.")} />
      <ToggleField label={t("settings.changeSummaryTable", undefined, "Per-turn change summary")} value={prefs.changeSummaryTable} onChange={(v) => patch({ changeSummaryTable: v })} hint={i18nT("settings.hint.perTurnChangeSummary", undefined, "Table of files added/changed/deleted by each turn.")} />
      <ToggleField label={t("settings.reserveProcessLineAtIdle", undefined, "Reserve process line at idle")} value={prefs.reserveProcessLineAtIdle} onChange={(v) => patch({ reserveProcessLineAtIdle: v })} hint={i18nT("settings.hint.reserveProcessLine", undefined, "Keep the status line's height reserved while idle so the composer does not jump when a turn starts.")} />
      {/* A floor, not a switch: `errors` is the strictest stop, so a failing
          extension can always report. See change: gate-notify-rows-by-level. */}
      <SelectField
        label={t("settings.notifyMinLevel", undefined, "Extension notifications")}
        value={normalizeNotifyMinLevel(prefs.notifyMinLevel)}
        options={[
          { value: "all", label: t("settings.notifyMinLevel.all", undefined, "All") },
          { value: "success", label: t("settings.notifyMinLevel.success", undefined, "Outcomes and problems") },
          { value: "warnings", label: t("settings.notifyMinLevel.warnings", undefined, "Problems only") },
          { value: "errors", label: t("settings.notifyMinLevel.errors", undefined, "Failures only") },
        ]}
        onChange={(v) => patch({ notifyMinLevel: v as DisplayPrefs["notifyMinLevel"] })}
        hint={i18nT("settings.hint.notifyMinLevel", undefined, "Minimum level of extension notification shown in chat. Errors are never hidden, and questions that need an answer always appear.")}
      />
      {/* One toggle per configured custom event group (including the
          catch-all `other`), in configured order, replacing the removed
          single "Custom entries in chat" switch. Labels come from the
          groups file; an id absent from prefs resolves to the group's
          configured default. See change: add-custom-event-group-filters. */}
      <div className="text-xs font-semibold text-[var(--text-primary)] mt-3 mb-2">{i18nT("settings.customEventGroups", undefined, "Custom event groups")}</div>
      {(customGroups ?? []).map((g) => (
        <ToggleField
          key={g.id}
          label={g.label}
          value={prefs.customEventGroups[g.id] ?? g.default}
          onChange={(v) => patch({ customEventGroups: { [g.id]: v } })}
          hint={i18nT("settings.hint.customEventGroups", undefined, "One toggle per group defined in ~/.pi/dashboard/custom-event-groups.json (restart to apply edits to that file). om.* memory telemetry ships hidden.")}
        />
      ))}
      <h3 className="text-xs font-semibold text-[var(--text-primary)] mt-3 mb-2">{t("settings.chatDisplayReasoning", undefined, "Reasoning")}</h3>
      <ToggleField label={t("settings.reasoningBlocks", undefined, "Reasoning blocks")} value={prefs.reasoning} onChange={(v) => patch({ reasoning: v })} hint={i18nT("settings.hint.reasoningBlocks", undefined, "Show the model's thinking. Off hides it entirely and disables the two settings below.")} />
      <GatedGroup>
        <NumberField
          hint={i18nT("settings.hint.reasoningAutoCollapse", undefined, "Collapse a finished reasoning block after this many seconds. 0 = never collapse.")}
          label={t("settings.reasoningAutoCollapse", undefined, "Reasoning auto-collapse")}
          unit="s"
          value={Math.round(prefs.reasoningAutoCollapseMs / 1000)}
          onChange={(v) => patch({ reasoningAutoCollapseMs: Math.max(0, v) * 1000 })}
          disabled={!prefs.reasoning}
        />
        <ToggleField
          hint={i18nT("settings.hint.keepReasoningOpen", undefined, "Ignore auto-collapse while the turn is still running.")}
          label={t("settings.keepReasoningOpenUntilTurnEnds", undefined, "Keep reasoning open until turn ends")}
          value={prefs.keepReasoningOpenUntilTurnEnds}
          onChange={(v) => patch({ keepReasoningOpenUntilTurnEnds: v })}
          disabled={!prefs.reasoning}
        />
        <ToggleField
          hint={i18nT("settings.hint.reasoningInlineFlow", undefined, "Let reasoning flow down the chat with no height cap instead of scrolling inside its own box. Changes height only — collapse behavior is unchanged.")}
          label={t("settings.reasoningInlineFlow", undefined, "Inline reasoning flow")}
          value={prefs.reasoningInlineFlow}
          onChange={(v) => patch({ reasoningInlineFlow: v })}
          disabled={!prefs.reasoning}
        />
      </GatedGroup>
      <h3 className="text-xs font-semibold text-[var(--text-primary)] mt-3 mb-2">{t("settings.chatDisplayToolCalls", undefined, "Tool calls")}</h3>
      <ToggleField
        hint={i18nT("settings.hint.toolGroupsCollapsed", undefined, "Consecutive tool calls open collapsed; click to expand.")}
        label={t("settings.toolGroupDefaultCollapsed", undefined, "Keep tool groups collapsed by default")}
        value={prefs.toolGroupDefaultCollapsed}
        onChange={(v) => patch({ toolGroupDefaultCollapsed: v })}
      />
      <ToggleField
        hint={i18nT("settings.hint.chatMotion", undefined, "Animate new chat rows, pace streamed text and glide to the newest content. Turns off with your system's reduced-motion setting.")}
        label={t("settings.chatMotion", undefined, "Fluid chat motion")}
        value={prefs.chatMotion}
        onChange={(v) => patch({ chatMotion: v })}
      />
      <ToggleField label={t("settings.toolResultBodies", undefined, "Tool result bodies")} value={prefs.toolResults} onChange={(v) => patch({ toolResults: v })} hint={i18nT("settings.hint.toolResultBodies", undefined, "Show what a tool returned, not just that it ran.")} />
      <ToggleField label={t("settings.debugEvents", undefined, "Debug events")} value={prefs.debugTools} onChange={(v) => patch({ debugTools: v })} hint={i18nT("settings.hint.debugEvents", undefined, "Raw protocol traffic (flow:list-flows, resources_discover, …). Noisy — for diagnosing the bridge.")} />
      <div className="pt-2">
        <h3 className="text-xs font-semibold text-[var(--text-primary)] mb-2">{t("settings.toolCallsHeader", undefined, "Tool calls - show these types")}</h3>
        <ToggleField label={t("settings.toolRead", undefined, "Read")} value={prefs.toolCalls.read} onChange={(v) => patch({ toolCalls: { read: v } })} hint={i18nT("settings.hint.toolRead", undefined, "File reads.")} />
        <ToggleField label={t("settings.toolBash", undefined, "Bash")} value={prefs.toolCalls.bash} onChange={(v) => patch({ toolCalls: { bash: v } })} hint={i18nT("settings.hint.toolBash", undefined, "Shell commands.")} />
        <ToggleField label={t("settings.toolEdit", undefined, "Edit / Write")} value={prefs.toolCalls.edit} onChange={(v) => patch({ toolCalls: { edit: v } })} hint={i18nT("settings.hint.toolEditWrite", undefined, "File mutations.")} />
        {toolCategories.map((c) => (
          <ToggleField key={`${c.pluginId}:${c.id}`} label={c.label} value={prefs.toolCalls[c.id] ?? c.default} onChange={(v) => patch({ toolCalls: { [c.id]: v } })} hint={i18nT("settings.hint.toolPluginCategory", { category: c.label }, "Tool calls in the {category} category.")} />
        ))}
        <ToggleField label={t("settings.toolOther", undefined, "Other")} value={prefs.toolCalls.generic} onChange={(v) => patch({ toolCalls: { generic: v } })} hint={i18nT("settings.hint.toolOther", undefined, "Every remaining tool, incl. MCP tools.")} />
      </div>
      <div className="pt-2">
        <button
          type="button"
          onClick={resetToDefaults}
          className="text-xs text-blue-400 hover:text-blue-300 underline"
        >
          {t("settings.resetDefaults", undefined, "Reset to defaults")}
        </button>
      </div>
    </Section>
  );
}

/** Pure: append a trimmed entry to the list if non-empty and not a duplicate. Exported for tests. */
export function addTrustedEntry(current: string[], entry: string): string[] {
  const trimmed = entry.trim();
  if (!trimmed) return current;
  if (current.includes(trimmed)) return current;
  return [...current, trimmed];
}

/** Pure: remove an entry (exact match). Exported for tests. */
export function removeTrustedEntry(current: string[], entry: string): string[] {
  return current.filter((n) => n !== entry);
}

/**
 * "This device was refused — Trust this network?" banner (task 7.2). Surfaces
 * recent guard denials from the anti-poisoning ring buffer; only `trustable`
 * (non-loopback, non-proxied socket-peer) IPs get a Trust action. A one-click
 * add appends the exact host (default) or a wider subnet to the trusted list;
 * the blast-radius warning is stated inline (one entry bypasses auth for every
 * host it covers). Advisory only — never auto-adds. See change: add-tunnel-providers.
 */
function BlockEventTrustBanner({
  trusted,
  onTrust,
  mode = "legacy",
}: {
  trusted: string[];
  onTrust: (entry: string) => void;
  /** In `pair` mode a refusal is information only: no Trust action, just the way to request access. */
  mode?: TrustMode;
}) {
  const [events, setEvents] = useState<BlockEvent[]>([]);
  // IPs the operator has acted on this session. A wide-subnet trust (e.g.
  // 10.0.0.0/8) does not contain the exact IP string, so `trusted.includes`
  // alone would leave the banner up — track the dismissal explicitly.
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let alive = true;
    getBlockEvents()
      .then((evs) => { if (alive) setEvents(evs); })
      .catch(() => { /* ignore */ });
    return () => { alive = false; };
  }, []);

  const trust = (ip: string, entry: string) => {
    setDismissed((prev) => new Set(prev).add(ip));
    onTrust(entry);
  };

  if (mode === "pair") {
    // Refused peers stay listed (the operator's cue) — once an address is allowed the row
    // flips from the allow action to the "have the device request access" note.
    const refused = events.filter((e) => e.trustable);
    if (refused.length === 0) return null;
    return (
      <div className="space-y-1.5 mb-2" data-testid="block-event-banner">
        {refused.map((ev) => (
          <PairRefusedPeer
            key={ev.ip}
            ip={ev.ip}
            count={ev.count}
            eligible={canRequestAccess(ev.ip, trusted)}
            onAllow={() => onTrust(ev.ip)}
          />
        ))}
      </div>
    );
  }

  const pending = events.filter((e) => e.trustable && !trusted.includes(e.ip) && !dismissed.has(e.ip));
  if (pending.length === 0) return null;

  return (
    <div className="space-y-1.5 mb-2" data-testid="block-event-banner">
      {pending.map((ev) => {
        const suggestions = suggestTrustEntries(ev.ip);
        return (
          <div
            key={ev.ip}
            className="flex flex-wrap items-center gap-2 rounded border border-[#4a3c14] bg-[var(--amber-soft,#3a2e10)] px-2.5 py-1.5"
            data-testid={`block-event-${ev.ip}`}
          >
            <span className="flex-1 text-xs text-[var(--text-secondary)]">
              <b className="font-mono text-[var(--amber,#e2b24a)]">{ev.ip}</b> {i18nT("settings.ipRefusedNotTrusted", undefined, "refused — not trusted")}
              {ev.count > 1 ? ` (${ev.count}×)` : ""}.
            </span>
            {suggestions.map((s) => (
              <button
                key={s.value}
                type="button"
                data-testid={`block-event-trust-${s.value}`}
                title={
                  s.wide
                    ? i18nT("settings.trustWholeRangeTitle", { range: s.value }, "Grants unauthenticated access to the whole {range} range")
                    : i18nT("settings.trustExactHostTitle", undefined, "Grants unauthenticated access to this exact host")
                }
                onClick={() => trust(ev.ip, s.value)}
                className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                  s.wide
                    ? "border-[#4a3c14] text-[var(--amber,#e2b24a)] hover:bg-[var(--amber-soft,#3a2e10)]"
                    : "border-[#23502f] bg-[var(--green-soft,#132d1c)] text-[#5dd67f]"
                }`}
              >
                + Trust {s.wide ? s.value : "host"}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** Pure: should the legacy-hint be visible? Exported for tests. */
export function shouldShowLegacyHint(legacyTrustedNetworks: string[]): boolean {
  return legacyTrustedNetworks.length > 0;
}

/**
 * "These trusted networks cannot reach this dashboard" advisory.
 *
 * Fills the silent quadrant: with a loopback or specific-NIC bind, a peer in an
 * unreachable range is refused at the TCP layer, so no request handler runs, no
 * block event is recorded, and `BlockEventTrustBanner` stays permanently blank.
 *
 * INDEPENDENT of that banner, not mutually exclusive with it — with
 * `bindHost=10.0.0.5` and a trusted `192.168.1.0/24`, a peer at `10.0.0.9` IS
 * accepted by the NIC, denied by the guard, and recorded. Both render; this one
 * goes first, because it explains why block events may be MISSING for the
 * unreachable range.
 *
 * A live region: the condition can arise while the section is already on screen
 * (the user adds an entry, or a WS push moves `pendingBindHost`), so its
 * appearance must be announced rather than silently painted.
 *
 * See change: warn-unreachable-trusted-networks.
 */
function UnreachableTrustedNetworksAdvisory({
  pendingBindHost,
  unreachable,
  bindHostShadowedBy,
  onListenOnAllInterfaces,
  onGoToServerPage,
}: {
  pendingBindHost: string;
  unreachable: string[];
  /**
   * `"flag"` / `"env"` when `--host` or `PI_DASHBOARD_HOST` decides the bind
   * host. Both remediations write `config.bindHost`, which those two shadow —
   * offering them there would hand the user a fix that silently does nothing.
   */
  bindHostShadowedBy?: "flag" | "env" | null;
  onListenOnAllInterfaces?: () => void;
  onGoToServerPage?: () => void;
}) {
  const { t } = useI18n();
  if (unreachable.length === 0) return null;
  const shadowed = bindHostShadowedBy === "flag" || bindHostShadowedBy === "env";
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="unreachable-trusted-networks-advisory"
      className="mb-2 rounded border border-[var(--warn-border,#4a3c14)] bg-[var(--warn-bg,#3a2e10)] px-2.5 py-2"
    >
      <p className="text-xs text-[var(--warn-body,var(--text-secondary))]">
        {t(
          "settings.unreachableTrustedNetworks",
          { host: pendingBindHost, entries: unreachable.join(", ") },
          `This dashboard listens on {host}, so devices in {entries} cannot reach it — these entries have no effect.`,
        )}
      </p>
      {shadowed && (
        <p className="mt-1.5 text-[11px] text-[var(--warn-body,var(--text-secondary))]" data-testid="unreachable-advisory-shadowed">
          {bindHostShadowedBy === "flag"
            ? t("settings.bindHostShadowedByFlag", undefined, "The listen interface comes from the --host flag, which overrides this setting. Restart the server with --host 0.0.0.0.")
            : t("settings.bindHostShadowedByEnv", undefined, "The listen interface comes from PI_DASHBOARD_HOST, which overrides this setting. Set PI_DASHBOARD_HOST=0.0.0.0 and restart.")}
        </p>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {!shadowed && onListenOnAllInterfaces && (
          <button
            type="button"
            onClick={onListenOnAllInterfaces}
            data-testid="unreachable-advisory-listen-all"
            className="rounded border border-[var(--warn-border,#4a3c14)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warn-fg,#e2b24a)] hover:bg-[var(--warn-bg,#3a2e10)] cursor-pointer"
          >
            {t("settings.listenOnAllInterfacesAction", undefined, "Listen on all interfaces (0.0.0.0)")}
          </button>
        )}
        {!shadowed && onGoToServerPage && (
          <button
            type="button"
            onClick={onGoToServerPage}
            data-testid="unreachable-advisory-server-link"
            className="text-[11px] underline text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {t("settings.chooseListenInterfaceOnServer", undefined, "Choose a listen interface on the Server page")}
          </button>
        )}
      </div>
      <p className="mt-1.5 text-[11px] text-[var(--text-tertiary)]">
        {t(
          "settings.bindHostRestartNote",
          undefined,
          "Changing the listen interface is a Server setting and takes effect after a restart.",
        )}
      </p>
    </div>
  );
}

function TrustedNetworksSection({
  trust,
  bypassHosts,
  legacyTrustedNetworks,
  pendingBindHost,
  unreachable = [],
  bindHostShadowedBy,
  onListenOnAllInterfaces,
  onGoToServerPage,
  onChange,
}: {
  /** Mode radio + callout inputs, derived by the panel from its draft. See change: retire-trusted-networks-bypass. */
  trust: NetworkTrustControls;
  bypassHosts: string[];
  legacyTrustedNetworks: string[];
  /** Effective bind host of the NEXT start, draft included. */
  pendingBindHost?: string;
  /** Trusted entries that bind host cannot serve. */
  unreachable?: string[];
  /** `--host` / `PI_DASHBOARD_HOST` shadowing, when either governs. */
  bindHostShadowedBy?: "flag" | "env" | null;
  onListenOnAllInterfaces?: () => void;
  onGoToServerPage?: () => void;
  onChange: (nets: string[]) => void;
}) {
  const { t } = useI18n();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [manualEntry, setManualEntry] = useState("");
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const { flipUp, maxHeight, anchorRight, maxWidth, triggerRect } = usePopoverFlip(triggerRef, {
    open: dropdownOpen,
    estimatedWidth: 280,
    minPopoverHeight: 0,
    preferredAnchor: "left",
  });

  // Close dropdown on outside click
  React.useEffect(() => {
    if (!dropdownOpen) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setDropdownOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [dropdownOpen]);

  const fetchInterfaces = async () => {
    if (dropdownOpen) { setDropdownOpen(false); return; }
    setLoading(true);
    try {
      const res = await fetch(`${getApiBase()}/api/network-interfaces`);
      const data = res.ok ? await res.json() : null;
      // A failed enumeration degrades the dropdown to empty; the section and
      // the manual-entry field stay usable (#X5).
      setInterfaces(data?.success ? data.data : []);
    } catch { setInterfaces([]); }
    setLoading(false);
    setDropdownOpen(true);
  };

  // One row per OFFER, not per interface. Dedupe lives here rather than in the
  // endpoint: the listen-interface picker consumes the same payload one option
  // per ADDRESS, so collapsing server-side would make a real bind address
  // unselectable (Decision 12). Keyed on the suggestion value, so two tunnels
  // that both resolve to `100.64.0.0/10` produce one row.
  const offerRows = React.useMemo(() => dedupeInterfaceOffers(interfaces), [interfaces]);
  const unofferable = React.useMemo(
    () => interfaces.filter((i) => i.pointToPoint && (i.suggestions?.length ?? 0) === 0),
    [interfaces],
  );

  const addNetwork = (entry: string) => {
    const next = addTrustedEntry(bypassHosts, entry);
    if (next !== bypassHosts) onChange(next);
    setDropdownOpen(false);
  };

  const removeNetwork = (entry: string) => {
    onChange(removeTrustedEntry(bypassHosts, entry));
  };

  const handleManualAdd = () => {
    const value = manualEntry.trim();
    if (!value) return;
    addNetwork(value);
    setManualEntry("");
  };

  const pair = trust.draftMode === "pair";
  // Migration callout stands in for the legacy full-access warning (the count already says it).
  const migrationShown = trust.draftMode === "legacy" && trust.savedMode === "legacy" && (trust.posture?.networkOnly.distinctPeers ?? 0) > 0;

  return (
    <Section id="network-access" title={t("settings.networkAccess.title", undefined, "Network access")}>
      <NetworkTrustModeRadio draftMode={trust.draftMode} onModeChange={trust.onModeChange} />
      <NetworkTrustNotices {...trust} />

      <div>
        <p data-testid="trusted-networks-heading" className="mb-1 text-xs font-semibold text-[var(--text-secondary)]">
          {pair
            ? t("settings.networkAccess.pairListTitle", undefined, "Networks that may request access")
            : t("settings.networkAccess.legacyListTitle", undefined, "Trusted networks — admitted without sign-in")}
        </p>
        <p data-testid="trusted-networks-description" className="text-xs text-[var(--text-tertiary)] mb-2">
          {pair
            ? t(
                "settings.networkAccess.pairListHint",
                undefined,
                "Devices on private networks (192.168.x.x, 10.x.x.x, 172.16–31.x.x, Tailscale 100.64.0.0/10) can always request access. Add other ranges here; every device in an added range may request access. Listing a network never grants access by itself.",
              )
            : t("settings.trustedNetworksDescription", undefined, "Devices matching these networks or hosts can access the dashboard without authentication. Accepts exact IP, wildcard, or CIDR.")}
        </p>
      </div>

      {/* Reachability advisory FIRST — it explains why block events may be
          missing for the unreachable range. The two are independent and may
          coexist. See change: warn-unreachable-trusted-networks. */}
      <UnreachableTrustedNetworksAdvisory
        pendingBindHost={pendingBindHost ?? "127.0.0.1"}
        unreachable={unreachable}
        bindHostShadowedBy={bindHostShadowedBy}
        onListenOnAllInterfaces={onListenOnAllInterfaces}
        onGoToServerPage={onGoToServerPage}
      />

      {/* Block-event "Trust this network?" banner (task 7.2); information-only in pair mode. */}
      <BlockEventTrustBanner trusted={bypassHosts} onTrust={addNetwork} mode={trust.draftMode} />

      {bypassHosts.length > 0 && (
        <div className="space-y-1 mb-2" data-testid="trusted-networks-list">
          {bypassHosts.map((net) => (
            <div key={net} className="flex items-center justify-between bg-[var(--bg-secondary)] rounded px-2 py-1">
              <span className="text-sm text-[var(--text-primary)] font-mono">{net}</span>
              <button
                onClick={() => removeNetwork(net)}
                className="text-red-400 hover:text-red-300 text-xs px-1 cursor-pointer"
                title={t("common.remove", undefined, "Remove")}
                data-testid={`trusted-networks-remove-${net}`}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <button
            ref={triggerRef}
            onClick={fetchInterfaces}
            className="text-xs px-2 py-1 rounded bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            data-testid="trusted-networks-add-local"
          >
            {loading ? t("settings.detecting", undefined, "Detecting...") : t("settings.addLocalNetwork", undefined, "+ Add Local Network")}
          </button>
          {dropdownOpen && (offerRows.length > 0 || unofferable.length > 0) && (
            <LayerPortal>
            <div
              ref={panelRef}
              style={{
                minWidth: 280,
                maxHeight,
                maxWidth,
                visibility: triggerRect ? "visible" : "hidden",
                ...(triggerRect
                  ? flipUp
                    ? { bottom: Math.round(window.innerHeight - triggerRect.top + 4) }
                    : { top: Math.round(triggerRect.bottom + 4) }
                  : {}),
                ...(triggerRect
                  ? anchorRight
                    ? { right: Math.max(0, Math.round(window.innerWidth - triggerRect.right)) }
                    : { left: Math.round(triggerRect.left) }
                  : {}),
              }}
              className="fixed overflow-y-auto z-popover bg-[var(--bg-surface)] border border-[var(--border-primary)] rounded-lg shadow-xl py-1"
              data-testid="trusted-networks-dropdown"
            >
              {offerRows.map((row) => (
                <button
                  key={row.value}
                  onClick={() => addNetwork(row.value)}
                  disabled={bypassHosts.includes(row.value)}
                  data-testid={`trusted-networks-offer-${row.value}`}
                  data-wide={row.wide ? "true" : "false"}
                  title={
                    row.wide
                      ? pair
                        ? i18nT("settings.networkAccess.wideRangePair", { range: row.value }, "Every device in the {range} range may request access")
                        : i18nT("settings.trustWholeRangeTitle", { range: row.value }, "Grants unauthenticated access to the whole {range} range")
                      : undefined
                  }
                  className={`w-full flex items-center justify-between px-3 py-1.5 text-xs text-left hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer ${
                    bypassHosts.includes(row.value) ? "opacity-40" : ""
                  } ${row.wide ? "text-[var(--warn-fg,#e2b24a)]" : ""}`}
                >
                  <span className={`font-mono ${row.wide ? "text-[var(--warn-fg,#e2b24a)]" : "text-[var(--text-primary)]"}`}>
                    {row.value}
                  </span>
                  <span className="text-[var(--text-tertiary)] ml-2">
                    {row.label}
                    {row.wide ? ` · ${i18nT("settings.wideRange", undefined, "whole range")}` : ""}
                  </span>
                </button>
              ))}
              {/* A /32 in no recognised range is SHOWN, not omitted: the user has
                  the device and legitimately wants it trusted, so the absence of
                  an offer has to be legible rather than a silent hole.
                  See change: warn-unreachable-trusted-networks. */}
              {unofferable.map((iface) => (
                <div
                  key={`unofferable-${iface.address}`}
                  data-testid={`trusted-networks-unofferable-${iface.name}`}
                  className="w-full px-3 py-1.5 text-xs text-left opacity-60"
                >
                  <span className="text-[var(--text-tertiary)]">{iface.label ?? iface.name}</span>
                  <span className="block text-[10px] text-[var(--text-tertiary)]">
                    {i18nT(
                      "settings.noTrustRangeForInterface",
                      { address: iface.address },
                      "No range can be derived for {address} — add an entry manually below.",
                    )}
                  </span>
                </div>
              ))}
            </div>
            </LayerPortal>
          )}
        </div>

        <input
          type="text"
          value={manualEntry}
          onChange={(e) => setManualEntry(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleManualAdd(); } }}
          placeholder={i18nT("common.ipWildcardOrCidr", undefined, "IP, wildcard, or CIDR")}
          className="flex-1 min-w-[160px] bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded px-2 py-1 text-xs font-mono text-[var(--text-primary)]"
          data-testid="trusted-networks-manual-input"
        />
        <button
          onClick={handleManualAdd}
          disabled={!manualEntry.trim()}
          className="text-xs px-2 py-1 rounded bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          data-testid="trusted-networks-manual-add"
        >
          {t("common.add", undefined, "Add")}
        </button>
      </div>

      {shouldShowLegacyHint(legacyTrustedNetworks) && (
        <p
          className="text-xs text-[var(--text-tertiary)] mt-2"
          data-testid="trusted-networks-legacy-hint"
        >
          {legacyTrustedNetworks.length} {legacyTrustedNetworks.length === 1 ? "entry" : "entries"} from <code>config.json</code> → <code>{i18nT("common.trustednetworks", undefined, "trustedNetworks")}</code>
          {" "}{i18nT("common.areAlsoActiveEditThemDirectly", undefined, "are also active. Edit them directly in that file.")}
        </p>
      )}

      {!pair && !migrationShown && (
        <div role="status" data-testid="trusted-networks-warning" className={callout("warning")}>
          <Icon path={mdiAlertOutline} size={0.7} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            {t("settings.trustedNetworksWarning", undefined, "Anyone on a trusted network has full access to the dashboard without authentication. Only use on private networks you control.")}
          </p>
        </div>
      )}
    </Section>
  );
}

/** One merged "Servers" section: saved + discovered servers by identity (see change: group-servers-by-identity). */
function ServersTab() {
  const { t } = useI18n();
  return (
    <Section title={t("settings.servers", undefined, "Servers")}>
      <KnownServersSection />
    </Section>
  );
}

/**
 * True when the request guard has at least one line of defense configured:
 * an OAuth provider, or a trusted network / bypass host. Drives the
 * all-interfaces exposure warning. See change: configurable-bind-host.
 */
function hasGuardConfig(config: Config): boolean {
  const hasProviders = Object.keys(config.auth?.providers ?? {}).length > 0;
  const hasTrusted = (config.trustedNetworks ?? []).length > 0;
  const hasBypassHosts = (config.auth?.bypassHosts ?? []).length > 0;
  return hasProviders || hasTrusted || hasBypassHosts;
}

type ListenMode = "local" | "all" | "specific";

function bindHostToMode(host: string): ListenMode {
  if (host === "127.0.0.1") return "local";
  if (host === "0.0.0.0") return "all";
  return "specific";
}

/**
 * 3-way listen-interface picker bound to `bindHost`: Local only (127.0.0.1),
 * All interfaces (0.0.0.0), or a specific detected NIC. Options for the
 * specific mode come from GET /api/network-interfaces. Shows an advisory
 * exposure warning when All interfaces is selected without guard config.
 * See change: configurable-bind-host.
 */
function ListenInterfaceField({
  bindHost,
  hasGuardConfig: guarded,
  onChange,
}: {
  bindHost: string;
  hasGuardConfig: boolean;
  onChange: (host: string) => void;
}) {
  const { t } = useI18n();
  const mode = bindHostToMode(bindHost);
  const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetch(`${getApiBase()}/api/network-interfaces`)
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data?.success) setInterfaces(data.data as NetworkInterfaceInfo[]);
      })
      .catch(() => { /* ignore — picker still offers local/all */ });
    return () => { cancelled = true; };
  }, []);

  const selectMode = (next: ListenMode) => {
    if (next === "local") onChange("127.0.0.1");
    else if (next === "all") onChange("0.0.0.0");
    else onChange(interfaces[0]?.address ?? bindHost);
  };

  const radioId = (m: ListenMode) => `listen-mode-${m}`;

  return (
    <div className="space-y-2" data-testid="listen-interface-field">
      <label className="text-sm text-[var(--text-secondary)]">
        {t("settings.listenInterface", undefined, "Listen Interface")}
      </label>
      <div className="space-y-1">
        <label htmlFor={radioId("local")} className="flex items-center gap-2 text-sm text-[var(--text-primary)] cursor-pointer">
          <input id={radioId("local")} type="radio" name="listen-interface" checked={mode === "local"} onChange={() => selectMode("local")} />
          {t("settings.listenLocalOnly", undefined, "Local only")} <code className="text-xs text-[var(--text-tertiary)]">127.0.0.1</code>
        </label>
        <label htmlFor={radioId("all")} className="flex items-center gap-2 text-sm text-[var(--text-primary)] cursor-pointer">
          <input id={radioId("all")} type="radio" name="listen-interface" checked={mode === "all"} onChange={() => selectMode("all")} />
          {t("settings.listenAllInterfaces", undefined, "All interfaces")} <code className="text-xs text-[var(--text-tertiary)]">0.0.0.0</code>
        </label>
        <label htmlFor={radioId("specific")} className="flex items-center gap-2 text-sm text-[var(--text-primary)] cursor-pointer">
          <input id={radioId("specific")} type="radio" name="listen-interface" checked={mode === "specific"} onChange={() => selectMode("specific")} disabled={interfaces.length === 0} />
          {t("settings.listenSpecificInterface", undefined, "Specific interface")}
          {mode === "specific" && (
            <select
              data-testid="listen-interface-select"
              className="bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded px-2 py-1 text-sm text-[var(--text-primary)]"
              value={bindHost}
              onChange={(e) => onChange(e.target.value)}
            >
              {interfaces.map((iface) => (
                <option key={iface.address} value={iface.address}>{iface.name} — {iface.address}</option>
              ))}
            </select>
          )}
        </label>
      </div>
      {mode === "all" && !guarded && (
        <div data-testid="listen-exposure-warning" className="flex items-start gap-2 text-xs text-yellow-500 bg-yellow-500/10 rounded px-2 py-1.5">
          <Icon path={mdiAlert} size={0.7} className="mt-0.5 shrink-0" />
          <span>{t("settings.listenExposureWarning", undefined, "All interfaces exposes the dashboard on your LAN. No authentication or trusted networks are configured — anyone who can reach this host can access it.")}</span>
        </div>
      )}
    </div>
  );
}

// Vault page: its own chunk, off the entry gzip cap. See change: retro-ux-credential-vault.
const ServicesPages = React.lazy(() => import("./services/ServicesPages.js").then((m) => ({ default: m.ServicesPages })));
const VaultSection = React.lazy(() => import("./vault/VaultSection.js").then((m) => ({ default: m.VaultSection })));

// Electron-only: its own chunk, off the entry gzip cap (Settings is eager).
const RuntimeUpdatesSection = React.lazy(() =>
  import("../packages/RuntimeUpdatesSection.js").then((m) => ({ default: m.RuntimeUpdatesSection })),
);

/** Runtime overlay updates are desktop-app only. See change: electron-runtime-overlay-updates. */
function ElectronRuntimeUpdates() {
  return useLaunchSource() === "electron" ? (
    <React.Suspense fallback={null}>
      <RuntimeUpdatesSection />
    </React.Suspense>
  ) : null;
}

function Section({ title, id, children }: { title: string; id?: string; children: React.ReactNode }) {
  return (
    <div id={id}>
      <h2 className="text-sm font-semibold text-[var(--text-primary)] mb-3 pb-1 border-b border-[var(--border-secondary)]">
        {title}
      </h2>
      <div className="space-y-3">
        {children}
      </div>
    </div>
  );
}

/**
 * Indents controls beneath the control that gates them, so the dependency is
 * visible instead of being implied by a `disabled` prop or a conditional
 * render. Presentational only — it changes no gating logic (design D9).
 */
function GatedGroup({ children }: { children: React.ReactNode }) {
  return (
    <div data-testid="gated-group" className="ml-3 pl-3 border-l border-[var(--border-secondary)] space-y-2">
      {children}
    </div>
  );
}

/**
 * Server-heap × store-budget coupling warning. Rendered beside BOTH fields
 * (server heap ceiling, Max Total Event Bytes): they multiply into the heap
 * the store will occupy, which neither field shows. Non-blocking — the values
 * stay saveable. One shared guard formula, so the warned figure cannot drift
 * from the tested one. See change: guard-server-heap-and-store-coupling (D1).
 */
function StoreHeapCouplingWarning({ config, testId }: { config: Config; testId: string }) {
  const { t } = useI18n();
  const ceilingMb = config.serverHeap?.maxOldSpaceMb ?? DEFAULT_SERVER_HEAP.maxOldSpaceMb;
  const r = serverHeapStoreCoupling(
    config.memoryLimits?.maxTotalEventBytes ?? DEFAULT_MEMORY_LIMITS.maxTotalEventBytes,
    ceilingMb,
  );
  if (!r.warn) return null;
  const vars = { ceiling: String(ceilingMb), heap: String(r.projectedHeapMb), crash: String(r.crashPointMb) };
  return (
    <SettingsNotice tone="warning" role="status" testId={testId} className="mt-1">
      {r.unbounded
        ? t(
            "settings.heap.storeUnbounded",
            vars,
            `The event store is unbounded (Max Total Event Bytes = 0) under a ${ceilingMb} MB server heap ceiling, so the server will eventually run out of memory. Set a byte budget, or accept this only for a short diagnostic run.`,
          )
        : t(
            "settings.heap.storeCoupling",
            vars,
            `This event budget needs about ${r.projectedHeapMb} MB of heap, above the ~${r.crashPointMb} MB crash point of a ${ceilingMb} MB server heap ceiling. Raise the ceiling or lower Max Total Event Bytes.`,
          )}
    </SettingsNotice>
  );
}

/**
 * A V8 old-space ceiling in MB.
 *
 * Bespoke rather than a `NumberField` because the two bounds behave
 * DIFFERENTLY and that asymmetry is the requirement, not a detail:
 * below `MIN_HEAP_MB` the value is REFUSED (V8's ~192 MB fixed overhead
 * dominates, so the number stops meaning anything), while above
 * `HEAP_WARN_ABOVE_MB` it is WARNED and still saved (an operator with a big
 * host may legitimately want more). A shared NumberField would flatten both
 * into advisory hint text.
 *
 * Refusal here is not the only protection — `loadConfig` falls back to the
 * default for anything that reaches the file by another route.
 * See change: bound-session-heap-and-gc-telemetry (task 10.3 / test-plan #E21).
 */
function HeapMbField({
  label,
  value,
  onChange,
  onValidityChange,
  hint,
  testId,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  /**
   * Reported UP so Save can be blocked. A refused value never reaches the
   * draft, so without this the panel would happily persist the LAST VALID
   * value while the field shows an error on a different one.
   */
  onValidityChange?: (invalid: boolean) => void;
  hint?: React.ReactNode;
  testId?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value);
  // NOT bare `parseInt`: it reads "64abc" as 64, so a typo would be accepted as
  // a ceiling the operator never typed.
  const parsed = /^\d+$/.test(shown.trim()) ? Number.parseInt(shown, 10) : Number.NaN;
  const belowFloor = !Number.isFinite(parsed) || parsed < MIN_HEAP_MB;
  const aboveGuidance = Number.isFinite(parsed) && parsed > HEAP_WARN_ABOVE_MB;
  useEffect(() => {
    onValidityChange?.(belowFloor);
    return () => onValidityChange?.(false);
  }, [belowFloor, onValidityChange]);
  return (
    <div>
      <FieldShell
        label={label}
        unit="MB"
        hint={hint ?? null}
        error={
          belowFloor
            ? i18nT(
                "settings.heap.belowFloor",
                { min: String(MIN_HEAP_MB) },
                `Must be at least ${MIN_HEAP_MB} MB — below that V8's fixed overhead dominates the request.`,
              )
            : null
        }
        testIds={{ error: testId ? `${testId}-error` : undefined }}
        control={({ id, describedBy, invalid }) => (
          <input
            id={id}
            data-testid={testId}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            type="number"
            className="focus-ring w-24 rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 py-1 text-right text-sm text-[var(--text-primary)] aria-[invalid=true]:border-[var(--severity-error-border)]"
            value={shown}
            onChange={(e) => {
              setDraft(e.target.value);
              const raw = e.target.value.trim();
              const v = /^\d+$/.test(raw) ? Number.parseInt(raw, 10) : Number.NaN;
              // A refused value is never written to the draft config, so it can
              // neither be saved nor mark the page dirty.
              if (Number.isFinite(v) && v >= MIN_HEAP_MB) onChange(v);
            }}
            onBlur={() => setDraft(null)}
          />
        )}
      />
      {aboveGuidance && (
        <SettingsNotice tone="warning" role="status" testId={testId ? `${testId}-warn` : undefined} className="mt-1">
          {i18nT(
            "settings.heap.aboveGuidance",
            { max: String(HEAP_WARN_ABOVE_MB) },
            `Above ${HEAP_WARN_ABOVE_MB} MB is unusually large. The value is still saved.`,
          )}
        </SettingsNotice>
      )}
    </div>
  );
}

function ProviderSection({ providerKey, provider, onChange }: {
  providerKey: string;
  provider?: ProviderConfig;
  onChange: (p: ProviderConfig | null) => void;
}) {
  const { t } = useI18n();
  const enabled = !!provider;
  const label = PROVIDER_LABELS[providerKey] || providerKey;
  const needsIssuer = NEEDS_ISSUER.has(providerKey);

  return (
    <div className="border border-[var(--border-secondary)] rounded p-3 mb-2">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-medium text-[var(--text-primary)]">{label}</span>
        <button
          onClick={() => {
            if (enabled) {
              onChange(null);
            } else {
              onChange({ clientId: "", clientSecret: "", ...(needsIssuer ? { issuerUrl: "" } : {}) });
            }
          }}
          className={`text-xs px-2 py-0.5 rounded ${enabled ? "bg-red-600/20 text-red-400 hover:bg-red-600/30" : "bg-green-600/20 text-green-400 hover:bg-green-600/30"}`}
        >
          {enabled ? t("common.remove", undefined, "Remove") : t("common.enable", undefined, "Enable")}
        </button>
      </div>
      {enabled && (
        <div className="space-y-2">
          <TextField
            hint={null}
            label={i18nT("gateway.clientId", undefined, "Client ID")}
            value={provider!.clientId}
            onChange={(v) => onChange({ ...provider!, clientId: v })}
          />
          <TextField
            hint={null}
            label={i18nT("gateway.clientSecret", undefined, "Client Secret")}
            value={provider!.clientSecret}
            onChange={(v) => onChange({ ...provider!, clientSecret: v })}
            type="password"
          />
          {needsIssuer && (
            <TextField
              hint={null}
              label={i18nT("gateway.issuerUrl", undefined, "Issuer URL")}
              value={provider!.issuerUrl || ""}
              onChange={(v) => onChange({ ...provider!, issuerUrl: v })}
              placeholder="https://keycloak.example.com/realms/myrealm"
            />
          )}
        </div>
      )}
    </div>
  );
}

type TestState =
  | { kind: "idle" }
  | { kind: "testing" }
  | { kind: "ok"; modelCount: number; sample: string[] }
  | { kind: "err"; status?: number; message: string };

