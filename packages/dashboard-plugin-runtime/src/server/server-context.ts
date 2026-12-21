/**
 * Server-side plugin context factory.
 *
 * Creates a ServerPluginContext scoped to a specific plugin id,
 * with a namespaced logger and typed config accessors.
 */

import fs from "node:fs";
import os from "node:os";
import { isAbsolute, join as pathJoin } from "node:path";
import type { SpawnStrategy } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { paneTabPrefixOf } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/editor-pane-tab.js";
import type { BrowserLoginConfig, HostAccessPolicyFn, HostResource, Principal, PrincipalResolverFn } from "@blackbelt-technology/pi-dashboard-shared/identity.js";
import type { SessionFlags } from "@blackbelt-technology/pi-dashboard-shared/platform/spawn-mechanism.js";
import type { RegisterWsMessageScopeFn } from "@blackbelt-technology/pi-dashboard-shared/plugin-ws-message-scope.js";
import type { PiResourcesResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { THINKING_LEVELS } from "@blackbelt-technology/pi-dashboard-shared/model-ref.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PluginLogger } from "../plugin-context.js";
import type { ServerAliasProvider } from "./alias-provider-registry.js";
import type { ServeAppOptions } from "./app-mount.js";
import type { PluginProvidersFile } from "./providers-file.js";
import {
  type FileHandlerPluginInfo,
  type RegisterFileValidatorFn,
  registerFileValidatorFor,
} from "./file-validator-registry.js";
import type {
  AppendEventFn,
  OnSessionStatusEndedFn,
  RegisterDeliveryPolicyFn,
  RegisterReplayCarryFn,
  RegisterStorePolicyFn,
} from "./plugin-policies.js";
import type { WsRouteRegistration } from "./ws-route-registry.js";
import { getWsRouteRegistry } from "./ws-route-registry.js";

// ── Logger ───────────────────────────────────────────────────────────────────

function createServerLogger(pluginId: string): PluginLogger {
  const prefix = `[plugin:${pluginId}]`;
  return {
    info: (msg, ...args) => console.info(prefix, msg, ...args),
    warn: (msg, ...args) => console.warn(prefix, msg, ...args),
    error: (msg, ...args) => console.error(prefix, msg, ...args),
  };
}

// ── Context types ─────────────────────────────────────────────────────────────

/** Minimal session manager surface exposed to plugins. */
export interface PluginSessionManager {
  listActive(): unknown[];
  listAll(): unknown[];
  getSession(id: string): unknown;
  /**
   * `true` only while the session's bridge socket is OPEN (live connection,
   * not a status restored from `.meta.json`). Trusted plugins only: an
   * untrusted context always answers `false`. Optional so older hosts degrade
   * to "not connected". See change: polish-automation-board (design D2).
   */
  isConnected?(id: string): boolean;
}

/**
 * Build the per-plugin {@link PluginSessionManager}. `isConnected` follows the
 * gateway's open sockets for a trusted plugin and is constant `false` for an
 * untrusted one (same trust gate as `abortSpawnedRun`).
 * See change: polish-automation-board.
 */
export function createPluginSessionManager(deps: {
  listActive: () => unknown[];
  listAll: () => unknown[];
  getSession: (id: string) => unknown;
  isSessionConnected: (id: string) => boolean;
  trusted: boolean;
}): PluginSessionManager {
  return {
    listActive: deps.listActive,
    listAll: deps.listAll,
    getSession: deps.getSession,
    isConnected: (id) => deps.trusted && deps.isSessionConnected(id),
  };
}

/** Minimal event store surface exposed to plugins. */
export interface PluginEventStore {
  getEvents(sessionId: string): unknown[];
  getLatestEvent(sessionId: string): unknown;
}

/** Minimal broadcast function exposed to plugins. */
export type BroadcastFn = (msg: unknown) => void;

/**
 * Subscribe IN-PROCESS to one session's live server→browser frames — the
 * headless-client seam. Delivers the same frames a browser socket receives on
 * `subscribe` (`event`, `prompt_request`, `prompt_dismiss`,
 * `session_state_reset`), plus a replay of any already-pending PromptBus
 * request for the session. Returns an idempotent unsubscribe fn.
 *
 * Trusted-gated (same gate as `sendExtensionMessage`): an untrusted plugin gets
 * an inert unsubscribe and receives nothing.
 * See change: add-chat-gateway.
 */
export type SubscribeSessionFn = (
  sessionId: string,
  handler: (msg: unknown) => void,
) => () => void;

/**
 * Register a handler for an extension WebSocket message type.
 *
 * The handler receives `(msg, sessionId)`. `sessionId` is supplied by the pi
 * gateway from the key the sending socket is stored under — it is NOT read out
 * of `msg`, so it cannot be spoofed by a bridge. That distinction is what lets
 * a plugin attribute a message to a session as a trust decision rather than as
 * a hint. See change: add-dashboard-mcp-server.
 *
 * The parameter is additive: handlers declared as `(msg) => …` remain valid.
 */
export type RegisterPiHandlerFn = (
  type: string,
  handler: (msg: unknown, sessionId: string) => void,
) => void;

/**
 * Subscribe to every forwarded pi event for any session. The handler
 * receives `(sessionId, event)` where `event` is the raw forwarded pi
 * event (`{ eventType, timestamp, data }`). Returns an unsubscribe fn.
 */
export type OnEventFn = (handler: (sessionId: string, event: unknown) => void) => () => void;

/**
 * Subscribe to session-end (unregister) for any session. The handler receives
 * the ended `sessionId` once the host marks the session `ended` — fired on
 * every death path (explicit unregister, heartbeat-timeout / reconnect-grace
 * expiry, dead-TCP cleanup). Returns an unsubscribe fn. Distinct from the
 * forwarded-event stream (`onEvent`): this fires from the transport/liveness
 * layer even when no terminal pi event was forwarded. See change:
 * finalize-automation-run-on-session-death.
 */
export type OnSessionEndedFn = (handler: (sessionId: string) => void) => () => void;

/**
 * Subscribe to session-ownership resolution. When a session this plugin spawned
 * (with a `pluginRef`) registers and the host resolves its ref, the handler is
 * invoked with `(sessionId, pluginRef)` — the plugin's OWN ref only. A plugin
 * is never notified for another plugin's session. Fires BEFORE the host
 * forwards the session's first event and before any pending prompt is
 * dispatched, so a plugin correlating by its own ref never misses the first
 * event/prompt. Returns an unsubscribe fn. See change:
 * detach-automation-goal-from-core.
 */
export type OnSessionResolvedFn = (
  handler: (sessionId: string, pluginRef: Record<string, unknown>) => void,
) => () => void;

/**
 * Send a prompt/command into a running pi session. Text starting with `/`
 * is routed through the bridge's extension-command dispatch (Path C keeper
 * for headless sessions). Returns false when the session is not connected.
 * See change: add-goal-continuation-plugin.
 */
export type SendToSessionFn = (
  sessionId: string,
  text: string,
  opts?: { delivery?: "steer" | "followUp" },
) => boolean;

/**
 * Send a raw server→extension control message to ONE session's bridge socket
 * (the lane `credentials_updated` rides). Unlike `emitEventToSession`, the
 * bridge does NOT re-emit it on `pi.events` — the payload stays private to the
 * bridge handler. Gated to first-party / trusted plugins (same gate as
 * `emitEventToSession`): untrusted plugins get a hook returning `false`
 * without sending. Returns `true` when dispatched to a connected session.
 * See change: wire-mcp-session-token (D5).
 */
export type SendExtensionMessageFn = (sessionId: string, msg: unknown) => boolean;

/**
 * Emit a configured pi event INTO a running session's in-process event bus
 * (relayed over the bridge as a `plugin_emit_event` control message; the
 * in-session bridge does `pi.events.emit(eventType, data)`). Decoupled: the
 * host does not know which events exist — a plugin action emits whatever it
 * registered. Gated to first-party / trusted plugins (same gate as
 * `spawnSession`/`abortSession`): untrusted plugins get a hook returning
 * `false` without sending. Returns `true` when the control message was
 * dispatched to a connected session. See change: automation-emit-configured-event.
 */
export type EmitEventToSessionFn = (
  sessionId: string,
  eventType: string,
  data?: Record<string, unknown>,
) => boolean;

/** Register a handler for a browser WebSocket message type. */
export type RegisterBrowserHandlerFn = (type: string, handler: (msg: unknown, ws: unknown) => void) => void;

/**
 * Ask whether a pi extension is installed, answered from the host's package
 * registry (`packageManagerWrapper.listInstalled`, union of global and local
 * scopes) and matched with the same logic as the `piExtensions` requirement
 * probe. Boolean-only: no installed-package records are exposed. Ungated: a
 * per-name existence oracle leaks nothing. The host caches successful scans
 * for ~30 s; a registry-scan failure REJECTS the promise — it never resolves
 * `false`, which callers could not distinguish from an authoritative
 * not-installed answer. Optional so contexts constructed without it (older
 * hosts, injected test contexts) remain valid; the calling plugin owns the
 * fallback. See change: add-blackhole-session-pipeline.
 */
export type IsPiExtensionInstalledFn = (name: string) => Promise<boolean>;

/**
 * Resolved pi resources for a folder, from the same SWR cache
 * `GET /api/pi-resources` uses, WITHOUT that route's per-session provenance
 * join. Omitted `cwd` = the server's working directory (as the route does).
 * Default read: cached entry as-is (stale also triggers one background rescan),
 * cold miss awaits a scan. `fresh: true` resolves with a scan that STARTED
 * AFTER the call — an in-flight scan never satisfies it. Optional: the plugin
 * owns the fallback. See change: add-skill-atlas-screen.
 */
export type GetPiResourcesFn = (cwd?: string, opts?: { fresh?: boolean }) => Promise<PiResourcesResult>;

/**
 * Subscribe to pi-resource invalidation. The host calls `handler(cwd)` when the
 * pi-resources watcher invalidates a folder, `handler(undefined)` for the global
 * scope, and `handler(sessionCwd)` when a known session reports its command
 * list. A throwing handler is isolated. Returns an unsubscribe function.
 * Optional. See change: add-skill-atlas-screen.
 */
export type OnPiResourcesInvalidatedFn = (handler: (cwd: string | undefined) => void) => () => void;

/**
 * Closed set of write-route origins a plugin may raise the `cwd` access plane
 * with. The host refuses any other string. The registry origin is recorded as
 * `plugin:<pluginId>:<origin>`. See change: harden-plugin-cwd-admission (D6).
 */
export const CWD_HOLD_ORIGINS = [
  "mcp:save",
  "mcp:delete",
  "mcp:enable",
  "mcp:convert",
  "kb:reindex",
  "kb:config",
  "kb:trust",
  "kb:resolve",
] as const;
export type CwdHoldOrigin = (typeof CWD_HOLD_ORIGINS)[number];

/**
 * Decision after the operator answered a `cwd` access prompt. A DECISION, never
 * a token: the plugin mints its own admission token from its own `cwd-guard`
 * module instance (`issueHeldAdmission`), so duplicate shared-module instances
 * cannot split trust. `indeterminate` means the operator allowed but the guard
 * could not confirm (answer 503, not 403).
 */
export type CwdHoldDecision =
  | {
      kind: "admit";
      canonCwd: string;
      /**
       * The cwd this decision answers, as `path.resolve` of the string the plugin passed in.
       * The plugin mints a token only for a request whose own resolved cwd is exactly this
       * string, so a decision cannot be replayed for another path.
       */
      cwd: string;
    }
  | { kind: "indeterminate" }
  | { kind: "refuse" };

/**
 * Raise the `cwd` access plane for a user-initiated write whose cwd the plugin's
 * guard just REFUSED, and wait for the verdict. Gated to first-party / trusted
 * plugins; resolves `refuse` (raising nothing) for an untrusted caller, a
 * missing / `.git` / ungrantable cwd, or an origin outside {@link CWD_HOLD_ORIGINS}.
 * Never call it on `indeterminate`, from a GET route, or from a WS action.
 */
export type HoldCwdDenialFn = (
  request: FastifyRequest,
  reply: FastifyReply,
  input: { cwd: string; origin: CwdHoldOrigin },
) => Promise<CwdHoldDecision>;

/**
 * Generic lifecycle declaration a plugin attaches to a spawned session so core
 * can make lifecycle decisions without naming the plugin. See change:
 * detach-automation-goal-from-core.
 */
export interface PluginSessionLifecycle {
  /** `false` opts the owned session out of cold-start recovery (default `true`). */
  recover?: boolean;
  /** `true` finalizes the session on socket close (no reconnect grace). */
  finalizeOnSocketClose?: boolean;
  /**
   * `true` hides the owned session from the board on its FIRST register (same
   * `hidden` flag the headless auto-hide sets; revealed by "show hidden").
   * Never re-applied on reattach. See change: hide-chat-gateway-sessions.
   */
  hidden?: boolean;
  /**
   * `true` declares the owned session disposable once it ends: core archives
   * it after a short grace window (gated by
   * `sessionList.archiveServiceSessionsOnEnd`). Persisted; distinct from the
   * ephemeral `lifecyclePolicy` marker. See change: archive-service-sessions-on-end.
   */
  archiveOnEnd?: boolean;
  /**
   * Opt-in close policy. `idle.afterMs` (finite integer >= 1000) puts the
   * session under core's quiescence-gated idle reaper with that threshold,
   * independent of the global embed-lifecycle switch. `mode` decides what a
   * close does: `sleep` (default, resumable) or `archive` (also archive-on-end).
   * Invalid blocks are dropped with a warning. Trusted plugins only.
   * See change: add-session-close-plugin-hook.
   */
  close?: PluginSessionClose;
}

/** Close policy a plugin may declare on spawn. See change: add-session-close-plugin-hook. */
export interface PluginSessionClose {
  idle?: { afterMs: number };
  mode?: "sleep" | "archive";
}

/**
 * What a plugin's session closer is told when core's idle reaper wants to
 * close a session that plugin declared. Deliberately minimal: no other
 * plugin's refs, no owner identity. See change: add-session-close-plugin-hook.
 */
export interface SessionCloseRequest {
  sessionId: string;
  cwd: string;
  /** Reaper gear that fired. */
  reason: "idle" | "stop-after-turn" | "phantom";
  /** Milliseconds since the session's last activity. */
  idleMs: number;
}

/** Closer verdict; a throw, timeout (>1 s) or other value counts as `keep`. */
export type SessionCloseVerdict = "close" | "keep";
export type SessionCloser = (req: SessionCloseRequest) => SessionCloseVerdict | Promise<SessionCloseVerdict>;

/** Register this plugin's single session closer (a second call replaces it). Trusted plugins only. */
export type RegisterSessionCloserFn = (closer: SessionCloser) => void;

/**
 * Close a session this plugin declared a close policy for. `now` = graceful
 * kill at once; `idle` = at the next quiet point (every reaper veto except
 * idle age). Returns `false` (no effect, one warning) for a session the plugin
 * did not declare, an unknown/ended session, an invalid `when`, or an
 * untrusted plugin. See change: add-session-close-plugin-hook.
 */
export type RequestSessionCloseFn = (args: {
  sessionId: string;
  reason: string;
  when: "now" | "idle";
}) => Promise<boolean>;

/**
 * Options for the plugin session-spawn hook.
 * See change: add-automation-plugin.
 */
export interface PluginSpawnOptions {
  /** Working directory the new pi session runs in. */
  cwd: string;
  /**
   * Optional model passed as `--model`. A literal value is passed through
   * verbatim; an `@role` / `@role:<level>` ref is resolved ONCE at spawn time
   * against `~/.pi/agent/providers.json#roles` (unresolvable → dropped, see
   * {@link PluginSpawnResult.warning}). See change: add-spawn-model-choice.
   */
  model?: string;
  /**
   * Optional canonical thinking level passed as `--thinking`. For `@role`
   * refs it beats the ref suffix and the role level. pi-only.
   * See change: add-spawn-model-choice.
   */
  thinkingLevel?: string;
  /**
   * Configured ACP agent id (`acpAgents[].id`). When set the host starts that
   * agent instead of pi, routed exactly like a UI spawn. pi-only options
   * (`scope`, `resume`, `model`, `thinkingLevel`) are REJECTED with `agent`; an unknown id is
   * rejected. See change: add-acp-session-driver (D14).
   */
  agent?: string;
  /** Optional session name passed as `--name`. */
  name?: string;
  /**
   * Run isolation mode requested by the caller. `local` runs in `cwd`
   * directly. `worktree` runs in a git worktree ONLY together with a
   * {@link PluginSpawnOptions.worktree} block; `mode: "worktree"` WITHOUT the
   * block keeps its original documented fallback and runs in `cwd` (so existing
   * `mode: worktree` automations do not suddenly create worktrees). A host that
   * predates the block ignores it and also runs in `cwd` — callers that need a
   * worktree MUST treat a success without {@link PluginSpawnResult.worktreePath}
   * as "not in a worktree" and stop. See change: redesign-automation-editor-and-board,
   * add-plugin-spawn-worktree.
   */
  mode?: "worktree" | "local";
  /**
   * Create-or-reuse a git worktree for `branch` of the repository containing
   * `cwd` and run the session there (requires `mode: "worktree"`). Failures are
   * typed ({@link PluginSpawnResult.code}) and NEVER fall back to `cwd`.
   * An existing local branch is checked out; a branch only on `origin` is
   * continued from `origin/<branch>`; otherwise a new branch forks from `base`
   * (default: the repository's default base). `base` is ignored when the branch
   * or its worktree already exists. `ifExists` decides what an existing worktree
   * for the branch means. `attachChange` (kebab-case OpenSpec change name)
   * attaches the session to that change, as the dashboard's worktree dialog does.
   * See change: add-plugin-spawn-worktree.
   */
  worktree?: {
    branch: string;
    base?: string;
    ifExists: "reuse" | "fail";
    attachChange?: string;
  };
  /**
   * Sandbox level requested by the caller. See change:
   * redesign-automation-editor-and-board (4.2 limitation: pi exposes no
   * sandbox CLI flag, so this cannot be enforced at spawn yet).
   */
  sandbox?: "read-only" | "workspace-write" | "full-access";
  /**
   * Opaque, plugin-namespaced identity blob filed against the spawn token and
   * merged onto the session when it registers. Core carries it verbatim and
   * NEVER parses its interior; it is boundary-validated (plain-object only,
   * fail-open) and may set only keys the owner owns — never a core-reserved
   * session field or another plugin's key. `automation` files
   * `{ kind: "automation", automationRun: {...}, lifecyclePolicy: "ephemeral" }`;
   * `goal` files `{ goalId }`. Emitted `.meta.json` / wire keys stay
   * byte-identical. See change: detach-automation-goal-from-core.
   */
  pluginRef?: Record<string, unknown>;
  /**
   * Generic lifecycle declaration read by core to make lifecycle decisions
   * WITHOUT naming the plugin. See change: detach-automation-goal-from-core.
   */
  lifecycle?: PluginSessionLifecycle;
  /**
   * Optional capability-scope block constraining the spawned session's
   * tool / skill / extension surface, mapped 1:1 to pi CLI flags by
   * `pluginSpawnToSessionOptions`. Every field is optional; when the block
   * is absent the produced argv + env are byte-identical to today.
   *
   * There is deliberately NO `noExtensions` toggle: disabling extension
   * discovery would stop the dashboard bridge from loading and make the
   * spawned session uncontrollable (design D2/D6). The `extensions`
   * allowlist is additive — discovery still runs, so the bridge still loads.
   *
   * `extensionConfig[name][key]` is projected to namespaced env
   * (`PI_EXT_<NAME>_<KEY>`) rather than argv. See change:
   * add-plugin-spawn-scope.
   */
  scope?: {
    /** Allowlist → `--tools a,b,c` (comma-joined single arg). */
    tools?: string[];
    /** Denylist → `--exclude-tools a,b,c` (comma-joined single arg). */
    excludeTools?: string[];
    /** `--no-builtin-tools` (bare toggle). */
    noBuiltinTools?: boolean;
    /** `--no-tools` (bare toggle). */
    noTools?: boolean;
    /** Repeatable → `--skill <path>` per entry. */
    skills?: string[];
    /** `--no-skills` (bare toggle). */
    noSkills?: boolean;
    /** Additive allowlist → repeatable `-e <path>` per entry. */
    extensions?: string[];
    /**
     * Per-extension config → namespaced env `PI_EXT_<NAME>_<KEY>`. A scalar
     * `string` value projects verbatim; a `string[]` value projects as
     * `JSON.stringify(value)` (the consuming extension `JSON.parse`s array
     * keys). JSON — not a delimiter-join — because values are frequently
     * filesystem paths, for which every delimiter is unsafe (design D8).
     */
    extensionConfig?: Record<string, Record<string, string | string[]>>;
    /**
     * Repeatable → `--append-system-prompt <path>` per entry. ABSOLUTE paths
     * only (pi treats a non-existent path as literal prompt text). Rendered by
     * pi as base-option `addendum`, so it survives the bridge's per-turn
     * splice in any load order. See change: add-team-plugin (D12).
     */
    appendSystemPrompt?: string[];
    /** `--no-context-files` (bare toggle): skip AGENTS.md/CLAUDE.md discovery. */
    noContextFiles?: boolean;
    /** `--no-approve` (bare toggle): skip trust-gated project `.pi/` resources. */
    noProjectTrust?: boolean;
    /** `--no-mcp` (bare toggle): disable pi's built-in MCP for this run (no servers connect, no MCP tools). */
    noMcp?: boolean;
    /** `--session-dir <abs path>`; relative / empty / NUL ⇒ dropped. */
    sessionDir?: string;
  };

  /**
   * Caller-supplied spawn correlation token, used VERBATIM instead of a
   * host-minted one. The goal supervisor pre-mints the token and persists it
   * in `GoalRecord.inFlightSpawn` BEFORE the spawn so a crash mid-spawn is
   * reconcilable by token after restart — a host-minted token would only be
   * learnable after `spawnSession` resolves, too late. Trusted-only (same
   * gate as the spawn itself): the host REJECTS the spawn with
   * `{ success: false }` when the token is already pending for another
   * owner. A NUL-bearing token is REJECTED, not substituted. Format: a bare
   * `randomUUID()`. See change: relocate-goal-product-to-plugin (D1-#1).
   */
  spawnToken?: string;
  /**
   * Resume a prior pi session instead of creating a fresh one. Mapped by
   * `pluginSpawnToSessionOptions` to the SESSION-level
   * `{ sessionFile, mode: "continue" }` pair (the resume respawn path);
   * the caller-level `mode` run-isolation field above is a different `mode`
   * on a different type and is untouched. See change:
   * relocate-goal-product-to-plugin (D1-#2).
   */
  resume?: { sessionFile: string };
  /**
   * First prompt to dispatch to the spawned session on register (e.g. the
   * goal supervisor's `/goal …` reprime). Core enqueues it in the per-cwd
   * pending-initial-prompt FIFO BEFORE the spawn await and consumes it on
   * spawn failure/throw — the same path a fresh respawn uses today. See
   * change: relocate-goal-product-to-plugin (D1-#3).
   */
  initialPrompt?: string;
}

/**
 * Result of mapping a {@link PluginSpawnOptions} to the spawn chain's session
 * options. Structurally a superset of {@link SessionFlags} (the argv builder
 * layer) plus the headless-only `strategy` and `extensionConfig` (env). Kept
 * package-local so plugin authors can unit-test the mapper without depending
 * on the server package. See change: add-plugin-spawn-scope.
 */
export interface MappedSpawnOptions extends SessionFlags {
  strategy?: SpawnStrategy;
  extensionConfig?: Record<string, Record<string, string | string[]>>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * A non-empty string with no NUL byte. A NUL in any argv element crashes
 * `spawn`, so such strings are dropped rather than forwarded.
 */
function isSafeArgvString(v: unknown): v is string {
  return typeof v === "string" && v.length > 0 && !v.includes("\0");
}

/**
 * Sanitize an allowlist/denylist container. Non-arrays are treated as absent
 * (returns `undefined`); invalid entries (non-string, empty, NUL-bearing) are
 * dropped. An empty-but-present array returns `[]` — the argv builder emits
 * nothing for it, matching the "empty array emits no flag" contract.
 */
function sanitizeArgvList(v: unknown): string[] | undefined {
  if (!Array.isArray(v)) return undefined;
  return v.filter(isSafeArgvString);
}

/** Like {@link sanitizeArgvList} but keeps only ABSOLUTE paths (add-team-plugin D12). */
function sanitizeAbsolutePathList(v: unknown): string[] | undefined {
  const list = sanitizeArgvList(v);
  return list?.filter((p) => isAbsolute(p));
}

/** A NUL-free string (empty allowed — env values may legitimately be empty). */
function isSafeEnvString(v: unknown): v is string {
  return typeof v === "string" && !v.includes("\0");
}

/**
 * Keep a single `extensionConfig` value: a NUL-free string (verbatim, empty
 * allowed) OR an array of NON-EMPTY NUL-free strings (invalid or empty
 * elements dropped; the whole entry dropped when nothing valid remains).
 * Anything else ⇒ `undefined` (dropped). See issue #972.
 */
function sanitizeConfigValue(value: unknown): string | string[] | undefined {
  if (isSafeEnvString(value)) return value;
  if (Array.isArray(value)) {
    const cleaned = value.filter((e): e is string => isSafeEnvString(e) && e !== "");
    if (cleaned.length > 0) return cleaned;
  }
  return undefined;
}

/**
 * Sanitize `extensionConfig`. Non-record containers (at any level) are treated
 * as absent; values are kept per {@link sanitizeConfigValue}. Never throws
 * (design D7/D8).
 */
function sanitizeExtensionConfig(
  v: unknown,
): Record<string, Record<string, string | string[]>> | undefined {
  if (!isRecord(v)) return undefined;
  const out: Record<string, Record<string, string | string[]>> = {};
  for (const [name, config] of Object.entries(v)) {
    if (!isRecord(config)) continue;
    const inner: Record<string, string | string[]> = {};
    for (const [key, value] of Object.entries(config)) {
      const clean = sanitizeConfigValue(value);
      if (clean !== undefined) inner[key] = clean;
    }
    out[name] = inner;
  }
  return out;
}

/**
 * Total, pure mapper: {@link PluginSpawnOptions} → {@link MappedSpawnOptions}.
 *
 * Reproduces the inline `spawnSession`-hook literal (headless strategy, the
 * `--model` from `opts.model`, the `--name` from `opts.name`)
 * and additionally flattens the nested `scope` block into flat argv fields
 * plus `extensionConfig` (env).
 *
 * NEVER throws — plugin code is JavaScript, so runtime input is not
 * type-constrained. Malformed containers (`scope`/list/record fields supplied
 * as `null`, an array, or a primitive) are treated as absent, not iterated.
 * Strings bound for argv or env are dropped when not a non-empty, NUL-free
 * string. Conflicting fields (`noTools` + `tools`) are BOTH forwarded; pi
 * arbitrates precedence (design D3). See change: add-plugin-spawn-scope.
 */
export function pluginSpawnToSessionOptions(opts: PluginSpawnOptions): MappedSpawnOptions {
  const result: MappedSpawnOptions = { strategy: "headless" };
  // Plugin input is untrusted JS: a non-record top-level value (null/undefined/
  // primitive) must NOT throw — normalize to an empty record and return the
  // default headless result (design D7: total, pure mapper).
  const input: Record<string, unknown> = isRecord(opts) ? opts : {};
  if (isSafeArgvString(input.model)) result.model = input.model;
  // Canonical levels only; anything else maps to nothing. See change: add-spawn-model-choice.
  if (typeof input.thinkingLevel === "string" && (THINKING_LEVELS as readonly string[]).includes(input.thinkingLevel)) {
    result.thinking = input.thinkingLevel;
  }
  if (isSafeArgvString(input.name)) result.name = input.name;
  // Resume → SESSION-level { sessionFile, mode: "continue" } (the argv
  // builder's resume pair — SessionFlags.mode, NOT the caller's run-isolation
  // `mode` field, which lives only on PluginSpawnOptions). Sanitized like
  // every other untrusted field: a malformed container or a non-string /
  // empty / NUL-bearing sessionFile maps to nothing (design D7). See change:
  // relocate-goal-product-to-plugin (D1-#2).
  const resume: unknown = input.resume;
  if (isRecord(resume) && isSafeArgvString(resume.sessionFile)) {
    result.sessionFile = resume.sessionFile;
    result.mode = "continue";
  }

  const scope: unknown = input.scope;
  if (isRecord(scope)) {
    const tools = sanitizeArgvList(scope.tools);
    if (tools) result.tools = tools;
    const excludeTools = sanitizeArgvList(scope.excludeTools);
    if (excludeTools) result.excludeTools = excludeTools;
    if (scope.noBuiltinTools === true) result.noBuiltinTools = true;
    if (scope.noTools === true) result.noTools = true;
    const skills = sanitizeArgvList(scope.skills);
    if (skills) result.skills = skills;
    if (scope.noSkills === true) result.noSkills = true;
    const extensions = sanitizeArgvList(scope.extensions);
    if (extensions) result.extensions = extensions;
    const extensionConfig = sanitizeExtensionConfig(scope.extensionConfig);
    if (extensionConfig) result.extensionConfig = extensionConfig;
    // add-team-plugin (D12): absolute-path-only, boolean-only.
    const append = sanitizeAbsolutePathList(scope.appendSystemPrompt);
    if (append && append.length > 0) result.appendSystemPrompt = append;
    if (scope.noContextFiles === true) result.noContextFiles = true;
    if (scope.noProjectTrust === true) result.noProjectTrust = true;
    if (scope.noMcp === true) result.noMcp = true;
    if (isSafeArgvString(scope.sessionDir) && isAbsolute(scope.sessionDir)) {
      result.sessionDir = scope.sessionDir;
    }
  }
  return result;
}

/**
 * A tightening-only capability policy a plugin may pin to a cwd subtree via
 * {@link ServerPluginContext.registerCwdPolicy}. Structural mirror of the
 * server's `CwdPolicy` so the runtime package needs no dependency on the
 * server package. `extensions`/`extensionConfig` are DELIBERATELY absent: the
 * host REJECTS a registration carrying them (extension injection is not a
 * plugin-authorizable widening — design B3). See change: add-plugin-spawn-scope.
 */
export interface PluginCwdPolicy {
  tools?: string[];
  excludeTools?: string[];
  noBuiltinTools?: boolean;
  noTools?: boolean;
  skills?: string[];
  noSkills?: boolean;
}

/**
 * Pin a tightening capability floor to a cwd subtree. Any pi session spawned
 * with a cwd inside `cwd` (plugin-originated OR generic) has the policy merged
 * non-weakeningly into its argv. Gated to first-party / trusted plugins (same
 * gate as `spawnSession`); an untrusted plugin gets a no-op. THROWS when the
 * policy carries `extensions`/`extensionConfig` or the target is overly broad
 * (filesystem root, home, or outside a recognized workspace root).
 * See change: add-plugin-spawn-scope (Part B).
 */
export type RegisterCwdPolicyFn = (cwd: string, policy: PluginCwdPolicy) => void;

/**
 * Remove the calling plugin's cwd policy for `cwd`. Owner-scoped (never touches
 * another plugin's entry) and idempotent (no throw when nothing is registered).
 * No-op for untrusted plugins. See change: add-plugin-spawn-scope (Part B).
 */
export type UnregisterCwdPolicyFn = (cwd: string) => void;

/**
 * Mint a fresh spawn-correlation token (`randomUUID()`), for a trusted plugin
 * that must KNOW the token before calling {@link ServerPluginContext.spawnSession}
 * (e.g. to persist it as crash-recovery state). Gated to first-party / trusted
 * plugins (same gate as `spawnSession`): an ungated minter would hand out
 * tokens useless to an untrusted caller (its own spawns are rejected) and
 * merely widen the surface — so an untrusted plugin's hook THROWS. See
 * change: relocate-goal-product-to-plugin (D1-#1).
 */
export type MintSpawnTokenFn = () => string;

/** Guarded UTF-8 read: `null` = refused by the host's state/credential guard. See change: close-security-map-high-findings (D1). */
export type ReadFileGuardedFn = (absPath: string) => Promise<string | null>;

/**
 * Rename a live session: in-memory name update + `session_updated` broadcast
 * + `rename_session` dispatch to the pi session. Gated to first-party /
 * trusted plugins; returns `false` for an untrusted caller, an unknown
 * session, or an empty name — empty names are REJECTED rather than
 * normalized to `undefined` (an intentional stricter-than-core divergence
 * pinned by test-plan #E9). See change:
 * relocate-goal-product-to-plugin (D1-#4).
 */
export type RenameSessionFn = (sessionId: string, name: string) => boolean;

/**
 * Merge a plugin-owned identity/config ref onto a session — the post-spawn
 * sibling of the `pluginRef` merge that happens at register. The ref runs
 * through the same sanitization as the register path (core-reserved keys
 * dropped, keys owned by a DIFFERENT plugin dropped, first-writer-wins per
 * key, warn-once). `opts.persist` defaults `true`: in-memory + `.meta.json`
 * + `session_updated` broadcast; `false` = in-memory ONLY (`.meta.json` keeps
 * the old value so a restart rehydrates it). An `undefined` value clears the
 * key at each layer touched. Returns `false` for an untrusted caller or an
 * unknown session. See change: relocate-goal-product-to-plugin (D1-#5).
 *
 * Durability: persisted keys (spawn `pluginRef` and `persist !== false`) are
 * kept in the core-owned bag `session.pluginRefs[<pluginId>]`, which survives
 * the routine `.meta.json` rewrite, a dashboard restart and a bridge reattach,
 * and is re-projected onto the session top level. Key ownership
 * (first-writer-wins) is rebuilt from it on restart. Per plugin the bag must be
 * JSON-plain (no functions, cycles or class instances) and ≤ 16 KB; a write
 * breaking either is dropped for that plugin only (warn). `pluginRefs` itself
 * is a reserved key. Out-of-process readers of `.meta.json` find a plugin's
 * keys under `pluginRefs.<pluginId>`.
 *
 * Identity: `principalOwner` is deliberately NOT reserved. A trusted plugin
 * may set it (e.g. to spawn on behalf of a signed-in user), with the same
 * first-writer-wins rule across plugins; it persists and survives a restart.
 * This can replace an owner stamped by the browser spawn road, so a plugin
 * setting it takes responsibility for having authorized that user. Pinned by
 * `plugin-ref-persistence.test.ts`. See change: add-multi-user-identity-plane.
 */
export type AssignSessionRefFn = (
  sessionId: string,
  ref: Record<string, unknown | undefined>,
  opts?: { persist?: boolean },
) => boolean;

/**
 * Subscribe to server shutdown. Core dispatches every subscriber at the
 * exact point where pre-gateway teardown happens today — BEFORE the pi
 * gateway stops tearing bridges down — so a plugin's backoff timers /
 * supervisors are disposed before bridge-teardown deaths can reach them.
 * Each sub runs under try/catch (a throwing sub never blocks the rest or
 * the shutdown). Returns an unsubscribe fn. Not trust-gated. See change:
 * relocate-goal-product-to-plugin (D1-#8).
 */
export type OnShutdownFn = (fn: () => void) => () => void;

/**
 * Structural mirror of the server's `NetworkGuard` fastify `preHandler`
 * (cookie / token / loopback auth) so plugin-registered routes can mount the
 * SAME guard core mounts on its own route groups — attaching a guard only
 * tightens, so this is NOT trust-gated. See change:
 * relocate-goal-product-to-plugin (D1-#7).
 */
export type PluginNetworkGuard = (request: FastifyRequest, reply: FastifyReply) => Promise<void>;

/**
 * A capability prefix a TRUSTED plugin registers in its own namespace (`ctx.registerCapabilityRoute`).
 * `verify` is synchronous, pure and cheap (a header read plus a lookup), has no reply access, and runs once
 * per GET/HEAD under the prefix; a throw or any non-`true` result refuses. Keep credentials in headers.
 * See change: add-plugin-capability-routes (D2, D3).
 */
export interface CapabilityRouteRegistration {
  /** `/api/plugins/<pluginId>/…/`: own namespace, trailing slash, `[a-z0-9-]+` segments. */
  prefix: string;
  verify: (request: FastifyRequest) => boolean;
}

/**
 * Who is asking, as `ctx.requestPrincipal(request)` reports it. `local-operator` is the D23 local operator
 * (or, with identity inert, a genuinely local caller); `null` is "nobody the host can name" (including
 * every call from an untrusted plugin, and a remote cookie-authenticated user in single-user mode).
 */
export type PluginRequestPrincipal =
  | { kind: "principal"; iss: string; sub: string; name?: string }
  | { kind: "local-operator" }
  | null;

/**
 * Typed failure of a spawn that carried a `worktree` block. The spawn started
 * no session and queued no intent. `admission_unavailable` is retryable.
 * See change: add-plugin-spawn-worktree.
 */
export type PluginSpawnWorktreeCode =
  | "invalid_block"
  | "not_git"
  | "admission_unavailable"
  | "branch_invalid"
  | "exists"
  | "base_not_found"
  | "branch_in_use"
  | "policy_mismatch"
  | "init_failed"
  | "git_failed";

/** Result of a plugin session-spawn request. */
export interface PluginSpawnResult {
  success: boolean;
  message?: string;
  /**
   * Set when a spawn with a `worktree` block failed BEFORE a session launch was attempted (block, admission,
   * worktree or init failure). A failure of the launch itself carries `message` only.
   */
  code?: PluginSpawnWorktreeCode;
  /** Worktree the session runs in (present on success when a `worktree` block was honoured; absent = not in a worktree). */
  worktreePath?: string;
  /** Branch checked out in that worktree. */
  branch?: string;
  /** True iff this spawn created the worktree (false = reused). */
  created?: boolean;
  /** Spawn correlation token (present on success). */
  spawnToken?: string;
  /** Set when a model / role / thinking choice was dropped (the spawn still ran). See change: add-spawn-model-choice. */
  warning?: string;
}

/**
 * Spawn a new pi session from a plugin server entry. Gated to first-party /
 * trusted plugins by the host: untrusted plugins receive a hook that
 * rejects with `success: false`. See change: add-automation-plugin.
 */
export type SpawnSessionFn = (opts: PluginSpawnOptions) => Promise<PluginSpawnResult>;

/**
 * Register a spawn-env contributor (EXPERIMENTAL). A synchronous function
 * returning env vars the dashboard adds to every pi session it spawns. Trusted
 * plugins only (same test as `spawnSession`); untrusted get a no-op. The host
 * validates names/values, never overrides an inherited variable, skips the
 * contributor while the plugin is disabled, and skips throwing contributors.
 * `opts.supersede` names a provenance marker env var plus the names the host
 * may delete when the marker lists them. See change: add-context-mode-settings-plugin.
 */
export type RegisterSpawnEnvContributorFn = (
  fn: (ctx: { mechanism: "headless" | "tmux" | "wt" | "wsl-tmux" }) => Record<string, string>,
  opts?: { supersede?: { marker: string; names: readonly string[] } },
) => () => void;

/**
 * Abort a running pi session by id. Gated to first-party / trusted plugins by
 * the host (same trust gate as `spawnSession`): untrusted plugins receive a
 * hook that returns `false` without sending anything. Returns `true` when the
 * abort control message was dispatched to a connected session.
 * See change: automation-ui-mockup-parity.
 */
export type AbortSessionFn = (sessionId: string) => boolean;

/**
 * End a session exactly like the dashboard's Shutdown control (same host body:
 * process terminated for any spawn strategy, manual-close liveness written,
 * unregistered + broadcast). Gated to first-party / trusted plugins like
 * `abortSession`: untrusted plugins get a hook that resolves `false`. Resolves
 * `false` for an unknown session. See change: chat-gateway-close-command.
 */
export type ShutdownSessionFn = (sessionId: string) => Promise<boolean>;

/**
 * Terminate a plugin-spawned driver session (generic kill primitive shared by
 * automation runs AND goal-supervisor respawns). Renamed from
 * `abortAutomationRun` — the primitive is not automation-specific; goal is a
 * second caller. Gated to first-party / trusted plugins (same trust gate as
 * `spawnSession`/`abortSession`): untrusted plugins receive a hook that
 * resolves `false` without touching the process registry.
 *
 * `graceful: true` sends a clean-exit `{type:"shutdown"}` hint to a live
 * session AND escalates via the host kill ladder (the hint is dropped when
 * the bridge WS is not OPEN, so the kill is the guarantee). Otherwise it
 * hard-kills: by `sessionId` when linked, falling back to `spawnToken` for a
 * run spawned but not yet registered. Returns `true` when a live process was
 * targeted. See change: fix-automation-stop-zombie-runs (as `abortAutomationRun`),
 * add-goal-session-supervisor (rename to `abortSpawnedRun`).
 */
export type AbortSpawnedRunFn = (args: {
  sessionId?: string;
  spawnToken?: string;
  graceful?: boolean;
  /**
   * Detailed termination result, called once on every path (`no-identity` on
   * the early return, `unconfirmed` before a rethrow). Only `confirmed-dead`
   * proves the process is gone. An untrusted no-op never calls it — callers
   * treat a missing call as unconfirmed. See change: polish-automation-board.
   */
  onResult?: (r: {
    outcome: "confirmed-dead" | "unconfirmed" | "refused-identity" | "no-identity" | "not-local";
    pid?: number;
  }) => void;
}) => Promise<boolean>;

/**
 * Publish a value under `name` into the host-owned cross-plugin service
 * registry (last write wins), recording the calling plugin as its provider.
 * For `automation.action.<source>` keys the caller MUST be plugin `<source>`;
 * a violation is refused with a logged warning (returns normally, stores
 * nothing). In-process only — values never cross the bridge.
 * See change: register-plugin-automation-events; harden-git-terminal-plugin-boundaries.
 */
export type ProvideFn = (name: string, value: unknown) => void;

/**
 * Read a value previously published via `provide(name, ...)`. Returns
 * `undefined` when nothing was provided under `name` (never throws). The
 * loader's topological order (manifest.dependsOn) guarantees a provider's
 * registerPlugin runs before a dependent that declares it.
 * See change: register-plugin-automation-events.
 */
export type ConsumeFn = <T = unknown>(name: string) => T | undefined;

/**
 * Enumerate every value published via `provide(name, …)` whose `name` starts
 * with `prefix`, paired with its key and, additively, the `provider` plugin id
 * the host recorded for it (`"host"` for host-set entries). Enables publish/collect: producers
 * `provide` under a namespaced key, a consumer collects the namespace lazily,
 * independent of plugin load order. In-process only (never crosses the
 * bridge). Returns `[]` when nothing matches (never throws). Result order is
 * unspecified. See change: decouple-automation-action-registry;
 * harden-git-terminal-plugin-boundaries (provider).
 */
export type ConsumeAllFn = <T = unknown>(prefix: string) => Array<{ key: string; value: T; provider: string }>;

/**
 * OAuth/api_key-aware model resolver a plugin server entry can use through
 * {@link PluginModelRuntime}. Structural mirror of the server's model-proxy
 * registry so the runtime package needs no dependency on the server package.
 */
export interface PluginModelRegistry {
  find(provider: string, modelId: string): Promise<unknown | null>;
  getApiKeyAndHeaders(model: unknown): Promise<{ apiKey: string; headers: Record<string, string> }>;
}

/**
 * A stored provider credential as the host holds it (api_key or OAuth).
 * Structural mirror of the server's `AuthCredential` so the runtime package
 * needs no dependency on the server package — same rationale as
 * {@link PluginModelRegistry}. See change: publish-quota-plugin.
 */
export type PluginAuthCredential = { type: string; [k: string]: unknown };

/**
 * Read-only access to the host's stored provider credentials — the seam that
 * replaces deep-importing `pi-dashboard-server/src/auth/provider-auth-storage`.
 *
 * SECURITY: `getCredential` returns the RAW record, including OAuth `refresh`
 * and `access` tokens. Gated by the host to first-party plugins (package name
 * scoped `@blackbelt-technology/`); untrusted plugins receive a hook that
 * always returns `undefined`. Note this gate is scope-based, NOT the
 * `priority <= 100` gate used by `spawnSession`/`abortSession` — `priority`
 * doubles as slot render-order, so it cannot express identity.
 * See change: publish-quota-plugin.
 */
export interface PluginProviderAuth {
  getCredential(provider: string): PluginAuthCredential | undefined;
}

// ── Plugin credential store ─────────────────────────────────────────────────

/** One stored plugin credential record: a plain JSON object. */
/**
 * Read access to the vault bindings this plugin's manifest declares
 * (`vaultBindings`) and the user approved in Settings. Returns the binding's
 * default-account value, or `undefined` when undeclared, unapproved, revoked or
 * unconfigured. Server-wide, not project-scoped. Never lists other bindings.
 * See change: add-credential-vault (D4).
 */
export interface PluginVault {
  read(bindingName: string): Promise<string | undefined>;
}

export type PluginCredentialRecord = Record<string, unknown>;

/**
 * The rejection of every `PluginCredentials` operation while the store is locked.
 * Structural mirror of the server's `PluginCredentialError` with `code: "store_locked"`.
 * See change: encrypt-credentials-at-rest (D3).
 */
export interface PluginCredentialsStoreLockedError extends Error {
  readonly code: "store_locked";
  /** Non-secret lock reason, e.g. `key_mismatch`, `keychain_unavailable`, `envelope_damaged`. */
  readonly reason: string;
}

/**
 * Namespaced, locked, 0600 credential persistence for a plugin
 * (`~/.pi/agent/plugin-credentials.json`). Bound by the host to the calling
 * plugin's manifest id — a plugin only ever sees its own namespace.
 * Keys 1–200 chars (`__proto__`/`constructor`/`prototype` rejected); records
 * ≤ 64 KiB serialized; ≤ 256 keys and 2 MiB per namespace. Reads return
 * copies and never create the file. Encrypted at rest (AES-256-GCM envelope,
 * data key in the OS keychain or `PI_DASHBOARD_DATA_KEY_FILE`); encryption is
 * transparent — same API, same results. While the file is locked (wrong or
 * missing key, damaged or newer envelope) every operation, and while no data key
 * is available every write (a plaintext file stays readable), rejects with a
 * `PluginCredentialsStoreLockedError`
 * (`code: "store_locked"`, non-secret `reason`, remedy in `message`; never any
 * stored content). Treat it as a user-facing "credentials unavailable" error:
 * do not retry in a loop — the user must fix the key or reset the file.
 * Structural mirror of the server's `PluginCredentialStore`.
 * See change: expose-plugin-credential-and-oauth-seams (D2).
 * See change: encrypt-credentials-at-rest (D3).
 */
export interface PluginCredentials {
  get(key: string): Promise<PluginCredentialRecord | undefined>;
  /** Keys only — never record contents. */
  list(): Promise<string[]>;
  /** A clone of the caller's own namespace, from one read. */
  snapshot(): Promise<Record<string, PluginCredentialRecord>>;
  set(key: string, record: PluginCredentialRecord): Promise<void>;
  remove(key: string): Promise<void>;
  /**
   * Atomic read-modify-write; `fn` runs SYNCHRONOUSLY inside the file lock
   * (never held across an await). Return `undefined` to delete.
   */
  update(
    key: string,
    fn: (prev: PluginCredentialRecord | undefined) => PluginCredentialRecord | undefined,
  ): Promise<PluginCredentialRecord | undefined>;
}

// ── Plugin OAuth flows (structural mirrors of server/src/auth/pi-oauth-types.ts) ──

export interface PluginLoginSelectOption {
  id: string;
  label: string;
  description?: string;
}

export type PluginLoginPrompt = { signal?: AbortSignal } & (
  | { type: "text"; message: string; placeholder?: string }
  | { type: "secret"; message: string; placeholder?: string }
  | { type: "select"; message: string; options: readonly PluginLoginSelectOption[] }
  | { type: "manual_code"; message: string; placeholder?: string }
);

export type PluginLoginEvent =
  | { type: "info"; message: string; links?: readonly { url: string; label?: string }[] }
  | { type: "auth_url"; url: string; instructions?: string }
  | {
      type: "device_code";
      userCode: string;
      verificationUri: string;
      intervalSeconds?: number;
      expiresInSeconds?: number;
    }
  | { type: "progress"; message: string };

export interface PluginLoginInteraction {
  signal: AbortSignal;
  prompt(prompt: PluginLoginPrompt): Promise<string>;
  notify(event: PluginLoginEvent): void;
}

/** What a plugin `login()` resolves with; extra fields reach `persist` untouched. */
export type PluginOAuthCredential = {
  type: "oauth";
  refresh: string;
  access: string;
  expires: number;
  [k: string]: unknown;
};

export interface PluginOAuthLoginFlow {
  name: string;
  isSubscription?: boolean;
  loginLabel?: string;
  login(interaction: PluginLoginInteraction): Promise<PluginOAuthCredential>;
}

export interface PluginOAuthStartOptions {
  /** Flow key within the plugin; a second start with the same key supersedes the first. */
  key: string;
  loginFlow: PluginOAuthLoginFlow;
  /** Receives the credential `login()` resolved with, untouched. */
  persist: (credential: PluginOAuthCredential) => Promise<void> | void;
}

export type PluginFlowStartErrorCode = "start_timeout" | "login_failed";

/** Rejection of `ctx.oauth.startFlow`. See change: expose-plugin-credential-and-oauth-seams (D3). */
export class PluginFlowStartError extends Error {
  readonly code: PluginFlowStartErrorCode;
  constructor(code: PluginFlowStartErrorCode, message: string) {
    super(message);
    this.name = "PluginFlowStartError";
    this.code = code;
  }
}

/**
 * Start OAuth sign-in flows through the host flow store. The returned
 * `flowId` is served by `/api/provider-auth/flow/:flowId` (status / input /
 * cancel) — render it with the `ui:oauth-flow` primitive.
 */
export interface PluginOAuth {
  startFlow(opts: PluginOAuthStartOptions): Promise<{ flowId: string }>;
}

/** Host-side result shape; the context maps a failure to {@link PluginFlowStartError}. */
export type PluginFlowStartResult =
  | { ok: true; flowId: string }
  | { ok: false; code: PluginFlowStartErrorCode; message: string };

// ── Bridge request/reply lane ────────────────────────────────────────────────

/** Host-observed origin of the SENDING socket (never claimed by the bridge). */
export interface PluginRequestOrigin {
  /** True when the session's files live on the hub's own host. */
  local: boolean;
  /** Paired-device id for an attributable remote session. */
  deviceId?: string;
}

/** Host-observed admission of the SENDING socket (structurally the host's `BridgeChannel`). */
export interface PluginRequestChannel {
  admission: string;
  provenTls: boolean;
  ticketTls: boolean;
  ticketDeviceId?: string;
}

/**
 * Answers one `plugin_request` from a plugin bridge entry. `sessionId` is the
 * host's socket key, never the payload's; `origin` and `channel` are what the
 * host observed about the SENDING socket. The lane does not authenticate the
 * caller: a handler that returns a credential, secret or path-trusted value MUST
 * register with `{ hubLocalOnly: true }`, which makes the host refuse it
 * (`origin_denied`) for any session that is not hub-local and locally admitted.
 * A throw replies `{ok:false,error:message}`.
 * See change: expose-plugin-credential-and-oauth-seams (D7),
 * harden-bridge-session-claim (D3).
 */
export type PluginRequestHandler = (
  payload: unknown,
  meta: { sessionId: string; origin?: PluginRequestOrigin; channel?: PluginRequestChannel },
) => unknown | Promise<unknown>;

/** Per-handler policy declared at registration. */
export interface PluginRequestHandlerOptions {
  /** Run only for a hub-local, locally admitted session. Required for credential-bearing handlers. */
  hubLocalOnly?: boolean;
}

/** Register the single owner of `(this plugin, type)`; a duplicate throws. */
export type RegisterPiRequestHandlerFn = (
  type: string,
  handler: PluginRequestHandler,
  opts?: PluginRequestHandlerOptions,
) => void;

/** Subset of pi-ai's streamSimple (as adapted by the server) a plugin consumes. */
export type PluginStreamSimpleFn = (opts: {
  model: unknown;
  messages: unknown[];
  system?: string;
  maxTokens?: number;
  temperature?: number;
  apiKey?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}) => AsyncIterable<{ type?: string; message?: unknown; error?: { errorMessage?: string } }>;

/**
 * In-process model runtime seam. Lets a plugin `server` entry run completions
 * through the dashboard's own registry + streamSimple (credentials resolved
 * server-side via auth.json + providers.json) WITHOUT a loopback HTTP hop to
 * the model proxy — the same seam `server.ts` hands core routes. Absent when
 * the model proxy/registry is unavailable (plugin should degrade gracefully).
 * See change: make-grammar-fully-plugin-contained.
 */
export interface PluginModelRuntime {
  getModelRegistry(): Promise<PluginModelRegistry | null>;
  streamSimple: PluginStreamSimpleFn;
}

/**
 * A dashboard workspace as exposed to plugins: identifier, display name, and
 * member folder paths. Read-only view — the seam exposes no mutation.
 * See change: add-chat-gateway-team-controls.
 */
export interface PluginWorkspace {
  id: string;
  name: string;
  folders: string[];
}

/** Read the dashboard's current workspaces (defensive copy). */
export type ListWorkspacesFn = () => PluginWorkspace[];

/**
 * Subscribe to workspace mutations; returns an unsubscribe fn. The handler is a
 * coalescable hint to re-read `listWorkspaces()`, never a diff.
 */
export type OnWorkspacesChangedFn = (handler: () => void) => () => void;

/**
 * Ask every dashboard client viewing `sessionId` to open (or focus) a plugin
 * tab. Accepted only when `path`'s prefix is one of the CALLING plugin's own
 * `editor-pane-tab` claims; otherwise throws `Error` and nothing is broadcast.
 * On acceptance broadcasts `editor_tab_open {sessionId, path}`; clients act
 * only while on that session's chat/editor route.
 * See change: add-browser-editor-pane-tab (D5).
 */
export type OpenEditorTabFn = (sessionId: string, path: string) => void;

/** Full ServerPluginContext API exposed to plugin server entries. */
export interface ServerPluginContext {
  fastify: FastifyInstance;
  sessionManager: PluginSessionManager;
  eventStore: PluginEventStore;
  broadcastToSubscribers: BroadcastFn;
  /**
   * Subscribe IN-PROCESS to a session's live browser-protocol frames — lets a
   * plugin act as a headless browser-protocol client without a WebSocket.
   * Trusted-gated, and OPTIONAL: absent on hosts that do not wire it (injected
   * test contexts, older hosts), where the plugin owns the degradation.
   * See change: add-chat-gateway.
   */
  subscribeSession?: SubscribeSessionFn;
  registerPiHandler: RegisterPiHandlerFn;
  registerBrowserHandler: RegisterBrowserHandlerFn;
  /**
   * Declare the identity-plane scope and minimum tier of the browser→server
   * frame types this plugin registers with `registerBrowserHandler`. An
   * undeclared frame type fails closed (unclassified scope, `operate` tier).
   * Throws on a core frame type or one another plugin owns. No-op on hosts
   * that do not wire it. See change: decouple-browser-plugin-protocol.
   */
  registerWsMessageScope: RegisterWsMessageScopeFn;
  /** Subscribe to all forwarded pi events. See change: add-goal-continuation-plugin. */
  onEvent: OnEventFn;
  /**
   * Subscribe to session-end (unregister). See change:
   * finalize-automation-run-on-session-death.
   */
  onSessionEnded: OnSessionEndedFn;
  /**
   * Subscribe to EVERY end transition of `sessionManager.onEnded` (unregister,
   * status set to ended, end-reason re-fire; never a `movedTo` relocation).
   * Handlers must be idempotent. See change: move-subagents-to-plugin (D4).
   */
  onSessionStatusEnded: OnSessionStatusEndedFn;
  /**
   * Store + broadcast an event of a type this plugin owns (manifest
   * `eventTypes`); stored without broadcast while the session replays.
   * Refused (never thrown) for other types. See change: move-subagents-to-plugin (D4).
   */
  appendEvent: AppendEventFn;
  /**
   * Register the store policy for the event types this plugin owns and the
   * tools it claims. See change: move-subagents-to-plugin (D3).
   */
  registerStorePolicy: RegisterStorePolicyFn;
  /**
   * Register the delivery policy (defer key + bounded copy) for the event types
   * this plugin owns. See change: move-subagents-to-plugin (D10).
   */
  registerDeliveryPolicy: RegisterDeliveryPolicyFn;
  /**
   * Register this plugin's windowed-replay carry handler: stored gap events of
   * the plugin's own types sent in a `plugin_event_carry` frame.
   * See change: move-subagents-to-plugin (D2).
   */
  registerReplayCarry: RegisterReplayCarryFn;
  /**
   * Subscribe to session-ownership resolution for this plugin's own spawned
   * sessions. See change: detach-automation-goal-from-core.
   */
  onSessionResolved: OnSessionResolvedFn;
  /** Send a prompt/command into a running session. See change: add-goal-continuation-plugin. */
  sendToSession: SendToSessionFn;
  /**
   * Emit a configured pi event into a running session. See change:
   * automation-emit-configured-event.
   */
  emitEventToSession: EmitEventToSessionFn;
  /**
   * Count one REJECTED `plugin_action` / plugin-route command (unknown action,
   * invalid payload, refused session) in `/api/health`
   * (`pluginEntries.rejectedPluginActions`). Optional: absent on hosts without
   * the counter. See change: update-flows-plugin (task 2.4).
   */
  recordRejectedAction?: () => void;
  /**
   * Send a raw server→extension control message to one session's bridge
   * socket, WITHOUT the `pi.events` re-emit `plugin_emit_event` does.
   * Trusted-gated. See change: wire-mcp-session-token (D5).
   */
  sendExtensionMessage: SendExtensionMessageFn;
  /**
   * Spawn a new pi session. Gated to first-party/trusted plugins; untrusted
   * plugins get a hook that always resolves `{ success: false }`.
   * See change: add-automation-plugin.
   */
  spawnSession: SpawnSessionFn;
  /**
   * Contribute env vars to dashboard-spawned sessions. Trusted-gated and
   * OPTIONAL (absent on hosts that do not wire it). Experimental.
   * See change: add-context-mode-settings-plugin.
   */
  registerSpawnEnvContributor?: RegisterSpawnEnvContributorFn;
  /**
   * Abort a running session. Gated to first-party/trusted plugins; untrusted
   * plugins get a hook that returns `false`. See change:
   * automation-ui-mockup-parity.
   */
  abortSession: AbortSessionFn;
  /**
   * End a session like the dashboard's Shutdown control. Trusted plugins
   * only; untrusted ⇒ resolves `false`. See change: chat-gateway-close-command.
   */
  shutdownSession: ShutdownSessionFn;
  /**
   * Terminate an automation run's spawned session (Stop + completion).
   * Gated to first-party/trusted plugins; untrusted plugins get a hook that
   * resolves `false`. See change: fix-automation-stop-zombie-runs.
   */
  abortSpawnedRun: AbortSpawnedRunFn;
  /** Register this plugin's session closer. See {@link RegisterSessionCloserFn}. */
  registerSessionCloser: RegisterSessionCloserFn;
  /** Close a session this plugin declared. See {@link RequestSessionCloseFn}. */
  requestSessionClose: RequestSessionCloseFn;
  /**
   * Pin a tightening cwd capability floor. Gated to first-party/trusted
   * plugins; untrusted plugins get a no-op. See change: add-plugin-spawn-scope.
   */
  registerCwdPolicy: RegisterCwdPolicyFn;
  /**
   * Remove the caller's cwd policy for a dir (owner-scoped, idempotent).
   * See change: add-plugin-spawn-scope.
   */
  unregisterCwdPolicy: UnregisterCwdPolicyFn;
  /**
   * Publish a value other plugins can consume. See change:
   * register-plugin-automation-events.
   */
  provide: ProvideFn;
  /**
   * Consume a value published by another plugin. Returns `undefined` when
   * absent. See change: register-plugin-automation-events.
   */
  consume: ConsumeFn;
  /**
   * Collect every value published under keys starting with `prefix`.
   * See change: decouple-automation-action-registry.
   */
  consumeAll: ConsumeAllFn;
  getPluginConfig<T = Record<string, unknown>>(): T;
  updatePluginConfig<T = Record<string, unknown>>(partial: Partial<T>): Promise<void>;
  /**
   * In-process model runtime (registry + streamSimple). Optional — absent when
   * the model proxy is unavailable. See change: make-grammar-fully-plugin-contained.
   */
  modelRuntime?: PluginModelRuntime;
  /**
   * Ask whether a pi extension is installed (registry-backed, boolean-only,
   * host-cached). Optional — absent on hosts that do not wire it; the plugin
   * owns the fallback. See change: add-blackhole-session-pipeline.
   */
  isPiExtensionInstalled?: IsPiExtensionInstalledFn;
  /** Resolved pi resources from the host cache (optional). See change: add-skill-atlas-screen. */
  getPiResources?: GetPiResourcesFn;
  /** pi-resource invalidation subscription (optional). See change: add-skill-atlas-screen. */
  onPiResourcesInvalidated?: OnPiResourcesInvalidatedFn;
  /**
   * Raise the `cwd` access dialog from a user-initiated write route. Optional:
   * absent on hosts that do not wire it, where the plugin refuses an unknown cwd
   * with its existing 403. See change: harden-plugin-cwd-admission.
   */
  holdCwdDenial?: HoldCwdDenialFn;
  /**
   * Stored provider credentials. Optional — absent for untrusted plugins.
   * See change: publish-quota-plugin.
   */
  providerAuth?: PluginProviderAuth;
  /**
   * `providers.json` read-modify-write on the host's serialized write chain
   * (`update(ownedKeys, mutator)`: refuses changes outside `ownedKeys`, never
   * accepts `providers`, refuses a corrupt file, writes 0600 + fsync).
   * Optional — absent for untrusted plugins. See change: extract-roles-from-core (D6).
   */
  providersFile?: PluginProvidersFile;
  /**
   * Register this plugin as the server alias provider for `provider.prefix`
   * (one provider per prefix; the owning plugin may re-register on reload).
   * Returns false when refused (logged, naming both plugins). Consumers read it
   * through `consume("model.aliases")`. Absent on hosts without the seam.
   * See change: extract-roles-from-core (D2).
   */
  registerAliasProvider?: (provider: ServerAliasProvider) => boolean;
  /**
   * Own-namespace credential store. Optional — absent on hosts that do not
   * wire it. Not trust-gated (own namespace only).
   * See change: expose-plugin-credential-and-oauth-seams (D2).
   */
  credentials?: PluginCredentials;
  /**
   * Declared + approved vault reads. Optional — absent on hosts that do not wire it.
   * See change: add-credential-vault (D4).
   */
  vault?: PluginVault;
  /**
   * OAuth sign-in flows via the host flow store. Optional.
   * See change: expose-plugin-credential-and-oauth-seams (D3).
   */
  oauth?: PluginOAuth;
  /**
   * Answer private request/reply calls from this plugin's bridge entry.
   * Optional. See change: expose-plugin-credential-and-oauth-seams (D7).
   */
  registerPiRequestHandler?: RegisterPiRequestHandlerFn;
  /** Open a plugin tab for a session's viewers (own prefix only). See `OpenEditorTabFn`. */
  openEditorTab: OpenEditorTabFn;
  /**
   * Register a content validator for one of this plugin's OWN
   * `editor-pane-file-handler` edit claims. Throws for another plugin's claim,
   * a non-edit claim, or a module path that is absolute / contains `..` /
   * resolves outside the plugin package. Runs in a bounded worker pool before
   * the write; can only reject (422); required for a claim declaring
   * `validator: true` (503 until registered, i.e. fail closed).
   * See `RegisterFileValidatorOptions`. See change: add-editor-pane-file-handlers (D4).
   */
  registerFileValidator: RegisterFileValidatorFn;
  /**
   * Mint a fresh spawn-correlation token (trusted-gated). See change:
   * relocate-goal-product-to-plugin (D1-#1).
   */
  mintSpawnToken: MintSpawnTokenFn;
  /**
   * Rename a live session (trusted-gated). See change:
   * relocate-goal-product-to-plugin (D1-#4).
   */
  renameSession: RenameSessionFn;
  /**
   * Merge a plugin-owned ref onto a session (trusted-gated). See change:
   * relocate-goal-product-to-plugin (D1-#5).
   */
  assignSessionRef: AssignSessionRefFn;
  /**
   * The host's network-access guard for plugin-registered routes (not
   * trust-gated). See change: relocate-goal-product-to-plugin (D1-#7).
   */
  networkGuard: PluginNetworkGuard;
  /**
   * Read a UTF-8 file through the host's dashboard-state / pi-agent-credential guard (real path, both
   * tiers, post-open (dev, ino) recheck). Resolves `null` when the guard refuses the path (a credential
   * file, a symlink or hard link to one, or a trust-gated file for an unproven caller); any other
   * failure (ENOENT, EISDIR, EACCES) rejects. Not trust-gated: it only narrows what a plugin may read.
   * Optional — absent on an older host: a plugin route that returns file CONTENT must then refuse
   * (fail closed) and never fall back to plain `fs`. See change: close-security-map-high-findings (D1, H1).
   */
  readFileGuarded?: ReadFileGuardedFn;
  /**
   * The dashboard's public base URL, no trailing slash — the same resolution the dashboard login's OAuth
   * redirect uses (`auth.redirectBaseUrl` → tunnel → `http://localhost:<port>`). Optional: absent on hosts
   * that do not wire it, where a plugin that needs a redirect address must refuse rather than guess.
   * See change: add-google-connect (D2/D12).
   */
  getDashboardBaseUrl?: () => string;
  /**
   * Subscribe to server shutdown (not trust-gated). See change:
   * relocate-goal-product-to-plugin (D1-#8).
   */
  onShutdown: OnShutdownFn;
  /**
   * Read the dashboard's workspaces (defensive copy) and subscribe to their
   * mutations. Read-only and store-anchored; never trust-gated.
   * See change: add-chat-gateway-team-controls.
   */
  listWorkspaces: ListWorkspacesFn;
  onWorkspacesChanged: OnWorkspacesChangedFn;
  /**
   * Own a WebSocket route scope on the main HTTP listener. Only valid during
   * the plugin's server-entry activation (the loader opens/closes the
   * window); the core upgrade gates (host admission, origin policy,
   * genuinely-local peer) still run before `handleUpgrade` is called. See
   * change: add-browser-relay (D1).
   */
  registerWsRoute(scope: string, opts: WsRouteRegistration): void;
  /**
   * Mount a static app at `/apps/<appId>/` (`GET|HEAD /apps/<appId>` 308s to the
   * trailing slash). Effective only for TRUSTED plugins (bundled, or listed in
   * `auth.capabilityRoutePlugins`): an untrusted call mounts nothing and logs
   * once. `dir` must realpath inside the plugin package or `dataDir` (else
   * throws) and MAY be absent until provisioned (503 until it exists, no
   * re-registration; the realpath is resolved per request so a `current`
   * symlink swap takes effect). `csp` is REQUIRED and sent as an enforced
   * `Content-Security-Policy`; a function is evaluated per response. Serves
   * `.html .js .mjs .css .svg .png .jpg .jpeg .gif .webp .ico .woff .woff2 .wasm`
   * only (`.wasm` as `application/wasm`), prefers a `.gz` sibling for gzip
   * clients, falls back to `index.html`. `crossOriginFrame` adds ACAO `*` +
   * CORP `cross-origin` (never credentials). See change:
   * add-plugin-capability-routes (D5).
   */
  serveApp(opts: ServeAppOptions): void;
  /**
   * This plugin's private data directory `~/.pi/dashboard/plugin-data/<pluginId>/`,
   * created with mode `0700` on first access. A `serveApp` `dir` may live under it.
   * See change: add-plugin-capability-routes (D5).
   */
  readonly dataDir: string;
  /**
   * Admit token-bearing anonymous GET/HEAD requests under `prefix`, a path in THIS plugin's own namespace
   * (`/api/plugins/<id>/…/`). Effective only for TRUSTED plugins (bundled, `auth.trustedPlugins` or
   * `auth.capabilityRoutePlugins`): an untrusted call returns an inert handle and warns once. Throws on a
   * foreign or malformed prefix, or one nested in / containing a registered prefix. Registrations are
   * removed on disable, teardown or failed activation; a later activation may register again. Returns an
   * unregister handle. See change: add-plugin-capability-routes (D1-D3).
   */
  registerCapabilityRoute(reg: CapabilityRouteRegistration): () => void;
  /**
   * Who is asking: the resolved principal, the D23 local operator (or a genuinely local caller while
   * identity is inert), else `null`. Trusted plugins only; an untrusted plugin always gets `null`. The
   * OAuth session cookie is admission, not identity. See change: add-plugin-capability-routes (D4).
   */
  requestPrincipal(request: unknown): PluginRequestPrincipal;
  /**
   * Register a principal resolver for the identity plane. Host-trust-gated
   * (bundled `keycloak-resolver` or a plugin named in
   * `identity.trustedResolverPlugins`); an untrusted plugin receives a no-op
   * registrar that registers nothing and returns an inert unregister handle.
   * Returns an unregister handle. See openspec: add-multi-user-identity-plane
   * (D4). Optional — absent on hosts that do not wire the identity plane.
   */
  registerPrincipalResolver?: RegisterPrincipalResolverFn;
  /**
   * Register THIS plugin's host access policy (identity plane, D9). Accepted
   * only from the plugin named in `identity.trustedPolicyPlugin`; any other
   * plugin receives a no-op registrar. Governs only NON-session host roads;
   * session roads are owner-gated regardless. Optional — absent on hosts that
   * do not wire the identity plane. See openspec: add-multi-user-identity-plane.
   */
  registerHostAccessPolicy?: RegisterHostAccessPolicyFn;
  /**
   * Publish THIS plugin's browser login descriptor (identity plane, D16).
   * Accepted only from a trusted resolver plugin; any other plugin receives a
   * no-op registrar. Optional — absent when the host does not wire the identity
   * plane. See openspec: add-multi-user-identity-plane.
   */
  registerBrowserLoginConfig?: RegisterBrowserLoginConfigFn;
  /** Identity consumer seam (D24). Optional — absent when the host does not wire the identity plane. */
  identity?: PluginIdentitySeam;
  logger: PluginLogger;
}

/**
 * Host capability to register a principal resolver (identity plane, D4).
 * Injected by the server; the host owns the trust decision and the registry.
 */
export type RegisterPrincipalResolverFn = (
  resolve: PrincipalResolverFn,
  options?: { active?: boolean; clockSkewSeconds?: number },
) => () => void;

/**
 * Host capability to register the single host access policy (identity plane,
 * D9). Injected by the server; the host owns the trust decision and the
 * registry. Returns an unregister handle.
 */
export type RegisterHostAccessPolicyFn = (authorize: HostAccessPolicyFn) => () => void;

/**
 * Host capability for a TRUSTED resolver plugin to publish its browser login
 * descriptor (identity plane, D16). The server binds the plugin id + trust
 * decision and stamps `pluginId` on the descriptor; the plugin passes only
 * `{ issuer, clientId }`. Relayed by `GET /api/identity/login-config`. Optional
 * — absent when the host does not wire the identity plane.
 */
export type RegisterBrowserLoginConfigFn = (
  config: Omit<BrowserLoginConfig, "pluginId">,
) => () => void;

/**
 * Plugin CONSUMER seam for the identity plane (D24, 18.27): read the caller's
 * principal, ask the ONE host policy, store per-user data. Host-bound per
 * plugin (the id namespaces `authorize` actions as `plugin:<id>:<action>` and
 * the `userDataDir`). Optional — absent when the host does not wire identity.
 * See openspec: add-multi-user-identity-plane.
 */
export interface PluginIdentitySeam {
  /** Identity enforced (D21 latch)? */
  isEnforced(): boolean;
  /** The frozen principal the host resolved on a plugin HTTP route, else null. */
  principalOf(request: unknown): Principal | null;
  /** The principal behind a plugin WS upgrade's `Authorization` credential, else null. */
  principalOfUpgrade(request: import("node:http").IncomingMessage): Promise<Principal | null>;
  /** Ask the ONE trusted policy; the host namespaces `action` as `plugin:<id>:<action>`. No policy ⇒ true. */
  authorize(principal: Principal, action: string, resource: HostResource): Promise<boolean>;
  /** Per-user storage `<plugin data>/users/<sha256(iss,sub)>` (created 0700). */
  userDataDir(principal: Principal): string;
  /**
   * Would this plugin route request pass the host's `/api/services` mutation check
   * (operate bearer, operator session/principal, or locally trusted caller, strict-mode
   * aware)? Read-only; grants nothing. Optional: absence MUST be treated as refusal.
   * See change: add-obs-studio-plugin (D14).
   */
  hasOperateAuthority?(request: unknown): boolean;
}

/** Dependencies injected by the server to construct a ServerPluginContext. */
export interface ServerContextDeps {
  fastify: FastifyInstance;
  sessionManager: PluginSessionManager;
  eventStore: PluginEventStore;
  broadcastToSubscribers: BroadcastFn;
  /** In-process session-frame subscription seam. Optional; see the context field. */
  subscribeSession?: SubscribeSessionFn;
  registerPiHandler: RegisterPiHandlerFn;
  registerBrowserHandler: RegisterBrowserHandlerFn;
  /** Optional: hosts without it give plugins a no-op. See change: decouple-browser-plugin-protocol. */
  registerWsMessageScope?: RegisterWsMessageScopeFn;
  onEvent: OnEventFn;
  onSessionEnded: OnSessionEndedFn;
  /** Optional: hosts without it give plugins a no-op subscription. See change: move-subagents-to-plugin (D4). */
  onSessionStatusEnded?: OnSessionStatusEndedFn;
  /** Optional, host-bound to the calling plugin: hosts without it refuse every append. */
  appendEvent?: AppendEventFn;
  /** Optional, host-bound to the calling plugin: hosts without it give plugins a no-op. */
  registerStorePolicy?: RegisterStorePolicyFn;
  /** Optional, host-bound to the calling plugin: hosts without it give plugins a no-op. */
  registerDeliveryPolicy?: RegisterDeliveryPolicyFn;
  /** Optional, host-bound to the calling plugin: hosts without it give plugins a no-op. */
  registerReplayCarry?: RegisterReplayCarryFn;
  onSessionResolved: OnSessionResolvedFn;
  sendToSession: SendToSessionFn;
  emitEventToSession: EmitEventToSessionFn;
  /** Host counter for rejected plugin actions (see the context field). */
  recordRejectedPluginAction?: (pluginId: string) => void;
  sendExtensionMessage: SendExtensionMessageFn;
  spawnSession: SpawnSessionFn;
  registerSpawnEnvContributor?: RegisterSpawnEnvContributorFn;
  abortSession: AbortSessionFn;
  /** Optional: hosts without it give plugins a refusing no-op. */
  shutdownSession?: ShutdownSessionFn;
  abortSpawnedRun: AbortSpawnedRunFn;
  /** Optional: hosts without it give plugins a no-op. See change: add-session-close-plugin-hook. */
  registerSessionCloser?: RegisterSessionCloserFn;
  /** Optional: hosts without it give plugins a refusing no-op. */
  requestSessionClose?: RequestSessionCloseFn;
  registerCwdPolicy: RegisterCwdPolicyFn;
  unregisterCwdPolicy: UnregisterCwdPolicyFn;
  provide: ProvideFn;
  consume: ConsumeFn;
  consumeAll: ConsumeAllFn;
  getPluginConfig: (pluginId: string) => Record<string, unknown>;
  updatePluginConfig: (pluginId: string, partial: Record<string, unknown>) => Promise<void>;
  /** In-process model runtime seam (optional). See change: make-grammar-fully-plugin-contained. */
  modelRuntime?: PluginModelRuntime;
  /** Provider-credential seam (optional, host-gated). See change: publish-quota-plugin. */
  providerAuth?: PluginProviderAuth;
  /** providers.json write seam (optional; the host passes it to trusted plugins only). See change: extract-roles-from-core (D6). */
  providersFile?: PluginProvidersFile;
  /** Host alias-provider slot (optional); bound to the calling plugin id. See change: extract-roles-from-core (D2). */
  registerAliasProvider?: (pluginId: string, provider: ServerAliasProvider) => boolean;
  /** Per-plugin credential store factory (optional). See change: expose-plugin-credential-and-oauth-seams. */
  pluginCredentials?: (pluginId: string) => PluginCredentials;
  /** Per-plugin vault reader factory (optional). See change: add-credential-vault. */
  pluginVault?: (pluginId: string) => PluginVault;
  /** Plugin OAuth flow start (optional). See change: expose-plugin-credential-and-oauth-seams. */
  startPluginOAuthFlow?: (pluginId: string, opts: PluginOAuthStartOptions) => Promise<PluginFlowStartResult>;
  /** Plugin request-lane registration (optional). See change: expose-plugin-credential-and-oauth-seams. */
  registerPiRequestHandler?: (
    pluginId: string,
    type: string,
    handler: PluginRequestHandler,
    opts?: PluginRequestHandlerOptions,
  ) => void;
  /**
   * Host-bound `serveApp` (trust gate + package root + mount registry). Absent hosts
   * give plugins a call that throws. `env.dataDir` is the plugin's data directory.
   * See change: add-plugin-capability-routes (D5).
   */
  serveApp?: (opts: ServeAppOptions, env: { dataDir: string }) => void;
  /** Host-bound `registerCapabilityRoute` (trust gate + registry). Absent hosts give plugins a call that throws. */
  registerCapabilityRoute?: (reg: CapabilityRouteRegistration) => () => void;
  /** Host-bound `requestPrincipal` (trust gate + identity reads). Absent hosts answer `null`. */
  requestPrincipal?: (request: unknown) => PluginRequestPrincipal;
  /** Override of the per-plugin data directory root resolution (tests). Default `~/.pi/dashboard/plugin-data/<id>`. */
  pluginDataDir?: (pluginId: string) => string;
  /** Installed-extension probe (optional). See change: add-blackhole-session-pipeline. */
  isPiExtensionInstalled?: IsPiExtensionInstalledFn;
  /** Resolved pi resources (optional). See change: add-skill-atlas-screen. */
  getPiResources?: GetPiResourcesFn;
  /** pi-resource invalidation subscription (optional). See change: add-skill-atlas-screen. */
  onPiResourcesInvalidated?: OnPiResourcesInvalidatedFn;
  /** Per-plugin `cwd` access-hold seam (optional, host-gated). See change: harden-plugin-cwd-admission. */
  holdCwdDenial?: HoldCwdDenialFn;
  /** Mint a fresh spawn-correlation token (trusted-gated). See change: relocate-goal-product-to-plugin. */
  mintSpawnToken: MintSpawnTokenFn;
  /** Rename a live session (trusted-gated). See change: relocate-goal-product-to-plugin. */
  renameSession: RenameSessionFn;
  /** Merge a plugin-owned ref onto a session (trusted-gated). See change: relocate-goal-product-to-plugin. */
  assignSessionRef: AssignSessionRefFn;
  /** Network-access guard for plugin-registered routes. See change: relocate-goal-product-to-plugin. */
  networkGuard: PluginNetworkGuard;
  /** Guarded UTF-8 file read (optional). See change: close-security-map-high-findings (D1). */
  readFileGuarded?: ReadFileGuardedFn;
  /** Dashboard public base URL (optional). See change: add-google-connect. */
  getDashboardBaseUrl?: () => string;
  /** Subscribe to server shutdown. See change: relocate-goal-product-to-plugin. */
  onShutdown: OnShutdownFn;
  /**
   * Register a principal resolver for THIS plugin (identity plane, D4). The
   * server binds the plugin id + manifest priority + trust decision; the
   * plugin-facing signature is just `(resolve) => unregister`. Optional —
   * absent when the host does not wire the identity plane.
   */
  registerPrincipalResolver?: RegisterPrincipalResolverFn;
  /**
   * Register THIS plugin's host access policy (identity plane, D9). The server
   * binds the plugin id + trust decision; the plugin-facing signature is just
   * `(authorize) => unregister`. Optional — absent when the host does not wire
   * the identity plane.
   */
  registerHostAccessPolicy?: RegisterHostAccessPolicyFn;
  /**
   * Publish THIS plugin's browser login descriptor (identity plane, D16). The
   * server binds the plugin id + trust decision + stamps `pluginId`; the
   * plugin-facing signature is `({ issuer, clientId }) => unregister`. Optional
   * — absent when the host does not wire the identity plane.
   */
  registerBrowserLoginConfig?: RegisterBrowserLoginConfigFn;
  /** Identity consumer seam, bound to this plugin by the host (D24, 18.27). */
  identity?: PluginIdentitySeam;
  /** Workspace seam (optional on test hosts; the context defaults it). See change: add-chat-gateway-team-controls. */
  listWorkspaces?: ListWorkspacesFn;
  onWorkspacesChanged?: OnWorkspacesChangedFn;
}

/**
 * Create a ServerPluginContext scoped to a specific plugin.
 */
export function createServerPluginContext(
  deps: ServerContextDeps,
  pluginId: string,
  /** Prefixes of this plugin's own `editor-pane-tab` claims (from its manifest). */
  ownedPaneTabPrefixes: readonly string[] = [],
  /** This plugin's package dir + own file-handler edit claim ids (gates `registerFileValidator`). */
  fileHandler?: FileHandlerPluginInfo,
): ServerPluginContext {
  const logger = createServerLogger(pluginId);
  const ownedPrefixes = new Set(ownedPaneTabPrefixes);
  // `dataDir`: resolved + created (0700) on first access, memoized. See change: add-plugin-capability-routes (D5).
  let dataDirPath: string | undefined;
  const resolveDataDir = (): string => {
    if (dataDirPath === undefined) {
      const dir = deps.pluginDataDir ? deps.pluginDataDir(pluginId) : pathJoin(os.homedir(), ".pi", "dashboard", "plugin-data", pluginId);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      try {
        fs.chmodSync(dir, 0o700);
      } catch {
        /* best effort (non-POSIX fs) */
      }
      dataDirPath = dir;
    }
    return dataDirPath;
  };
  const openEditorTab: OpenEditorTabFn = (sessionId, path) => {
    const prefix = paneTabPrefixOf(path);
    if (typeof sessionId !== "string" || !sessionId || !prefix || !ownedPrefixes.has(prefix)) {
      throw new Error(`[plugin:${pluginId}] openEditorTab refused: "${String(path)}" is not under an own editor-pane-tab prefix`);
    }
    deps.broadcastToSubscribers({ type: "editor_tab_open", sessionId, path });
  };

  return {
    fastify: deps.fastify,
    sessionManager: deps.sessionManager,
    eventStore: deps.eventStore,
    broadcastToSubscribers: deps.broadcastToSubscribers,
    subscribeSession: deps.subscribeSession,
    registerPiHandler: deps.registerPiHandler,
    registerBrowserHandler: deps.registerBrowserHandler,
    registerWsMessageScope: deps.registerWsMessageScope ?? (() => {}),
    onEvent: deps.onEvent,
    onSessionEnded: deps.onSessionEnded,
    onSessionStatusEnded: deps.onSessionStatusEnded ?? (() => () => {}),
    appendEvent: deps.appendEvent ?? (() => ({ ok: false, reason: "unsupported" })),
    registerStorePolicy: deps.registerStorePolicy ?? (() => () => {}),
    registerDeliveryPolicy: deps.registerDeliveryPolicy ?? (() => () => {}),
    registerReplayCarry: deps.registerReplayCarry ?? (() => () => {}),
    onSessionResolved: deps.onSessionResolved,
    sendToSession: deps.sendToSession,
    emitEventToSession: deps.emitEventToSession,
    recordRejectedAction: deps.recordRejectedPluginAction
      ? () => deps.recordRejectedPluginAction!(pluginId)
      : undefined,
    sendExtensionMessage: deps.sendExtensionMessage,
    spawnSession: deps.spawnSession,
    abortSession: deps.abortSession,
    shutdownSession: deps.shutdownSession ?? (async () => false),
    registerSpawnEnvContributor: deps.registerSpawnEnvContributor,
    abortSpawnedRun: deps.abortSpawnedRun,
    registerSessionCloser: deps.registerSessionCloser ?? (() => {}),
    requestSessionClose: deps.requestSessionClose ?? (async () => false),
    registerCwdPolicy: deps.registerCwdPolicy,
    unregisterCwdPolicy: deps.unregisterCwdPolicy,
    provide: deps.provide,
    consume: deps.consume,
    consumeAll: deps.consumeAll,

    getPluginConfig<T>(): T {
      return deps.getPluginConfig(pluginId) as T;
    },

    async updatePluginConfig<T>(partial: Partial<T>): Promise<void> {
      await deps.updatePluginConfig(pluginId, partial as Record<string, unknown>);
    },

    modelRuntime: deps.modelRuntime,
    providerAuth: deps.providerAuth,
    ...(deps.providersFile ? { providersFile: deps.providersFile } : {}),
    ...(deps.registerAliasProvider
      ? { registerAliasProvider: (provider: ServerAliasProvider) => deps.registerAliasProvider!(pluginId, provider) }
      : {}),
    credentials: deps.pluginCredentials?.(pluginId),
    vault: deps.pluginVault?.(pluginId),
    oauth: deps.startPluginOAuthFlow
      ? {
          async startFlow(opts) {
            const res = await deps.startPluginOAuthFlow!(pluginId, opts);
            if (!res.ok) throw new PluginFlowStartError(res.code, res.message);
            return { flowId: res.flowId };
          },
        }
      : undefined,
    registerPiRequestHandler: deps.registerPiRequestHandler
      ? (type, handler, opts) => deps.registerPiRequestHandler!(pluginId, type, handler, opts)
      : undefined,
    isPiExtensionInstalled: deps.isPiExtensionInstalled,
    getPiResources: deps.getPiResources,
    onPiResourcesInvalidated: deps.onPiResourcesInvalidated,
    holdCwdDenial: deps.holdCwdDenial,
    openEditorTab,
    registerFileValidator: (opts) => registerFileValidatorFor(pluginId, fileHandler, opts),
    mintSpawnToken: deps.mintSpawnToken,
    renameSession: deps.renameSession,
    assignSessionRef: deps.assignSessionRef,
    networkGuard: deps.networkGuard,
    readFileGuarded: deps.readFileGuarded,
    getDashboardBaseUrl: deps.getDashboardBaseUrl,
    onShutdown: deps.onShutdown,
    // Workspace seam (add-chat-gateway-team-controls): defaulted so a host that
    // does not wire it still exposes a total accessor to plugins.
    listWorkspaces: deps.listWorkspaces ?? (() => []),
    onWorkspacesChanged: deps.onWorkspacesChanged ?? (() => () => {}),
    registerWsRoute: (scope, opts) => getWsRouteRegistry().register(pluginId, scope, opts),
    serveApp: (opts) => {
      if (!deps.serveApp) throw new Error(`[plugin:${pluginId}] serveApp is not available on this host`);
      deps.serveApp(opts, { dataDir: resolveDataDir() });
    },
    get dataDir(): string {
      return resolveDataDir();
    },
    registerCapabilityRoute: (reg) => {
      if (!deps.registerCapabilityRoute) throw new Error(`[plugin:${pluginId}] registerCapabilityRoute is not available on this host`);
      return deps.registerCapabilityRoute(reg);
    },
    requestPrincipal: (request) => deps.requestPrincipal?.(request) ?? null,
    ...(deps.registerPrincipalResolver
      ? { registerPrincipalResolver: deps.registerPrincipalResolver }
      : {}),
    ...(deps.registerHostAccessPolicy
      ? { registerHostAccessPolicy: deps.registerHostAccessPolicy }
      : {}),
    ...(deps.registerBrowserLoginConfig
      ? { registerBrowserLoginConfig: deps.registerBrowserLoginConfig }
      : {}),
    ...(deps.identity ? { identity: deps.identity } : {}),
    logger,
  };
}
