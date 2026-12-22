import fs from "node:fs";
import path from "node:path";
import type { BootRecord } from "./boot-state.js";
import type { DisplayPrefs, PartialDisplayPrefs } from "./display-prefs.js";
import type { AutoNamerPersistedState, ClosedReason, NotifyLogEntry, SessionClosePolicy, SessionDriver } from "./types.js";

/**
 * Session metadata stored as a sidecar `.meta.json` file
 * next to the session's `.jsonl` file.
 *
 * Contains dashboard-owned per-session state and cached stats.
 * All fields are optional — a minimal `{ source: "dashboard" }` is valid.
 */
export interface SessionMeta {
  // Dashboard-owned (user-set via UI)
  source?: string;
  name?: string;
  /**
   * Provenance of the current session name. `"auto"` = set by the bridge's
   * automatic topic-naming; `"user"` = set by a dashboard rename or an in-pi
   * rename. Absent = no name has been set by either path. Dashboard-owned;
   * drives the auto-naming lockout — once `"user"`, auto-naming never runs
   * again for that session. See change: add-auto-session-naming.
   */
  nameSource?: "auto" | "user" | "system";
  /** Witness name the `auto`/`system` provenance was recorded for. */
  nameSourceFor?: string;
  /**
   * The auto-namer's durable stop state. Persisted — a narrowly-scoped
   * exception to "no new persisted field" — because a process restart would
   * otherwise re-spend a full attempt budget and re-emit the error, so a
   * "permanent" stop would not in fact be permanent. Same lifecycle as
   * `nameSource`, already dashboard-owned.
   * See change: fix-auto-naming-reasoning-model (design D7).
   */
  autoNamerState?: AutoNamerPersistedState;
  attachedProposal?: string | null;
  hidden?: boolean;

  /**
   * Archive state (ended-only), orthogonal to `hidden`. An archived session
   * is evicted from the live set and served from the in-memory archive index
   * on demand. `archivedAt` records the transition instant; `restoredAt`
   * restarts the sweeper's age clock on restore. All optional — a sidecar
   * without them reads as not archived.
   * See change: archive-sessions-lazy-load.
   */
  archived?: boolean;
  archivedAt?: number;
  restoredAt?: number;

  /**
   * User-owned, free-form tags for classifying a session. Normalized on write
   * (trim/lowercase/dedupe/cap — see `normalizeTags`). Absent field reads as
   * untagged. Bridges SHALL NOT send this — it is dashboard-owned.
   * See change: add-session-tags.
   */
  tags?: string[];

  /**
   * Paired-device id of the host the session RAN on. Absent means local — the
   * same encoding `DashboardSession.originDeviceId` uses, so every pre-existing
   * sidecar keeps reading as local.
   *
   * Persisted because origin gates FILESYSTEM READS, and a fact that governs a
   * read must outlive the process that derived it. Without it a restart (or an
   * unarchive) resurrects a remote session as local, and hydration then opens
   * its recorded `sessionFile` — a path on the ORIGIN host that a same-username
   * machine also has (#E15). Derived from the bridge's credential, never from
   * anything the bridge claims.
   * See change: serve-retained-remote-transcripts.
   */
  originDeviceId?: string;

  /** Agent driver (`"acp"`); absent ≡ pi. See change: add-acp-session-driver (D12). */
  driver?: SessionDriver;
  /** Configured ACP agent id when `driver === "acp"`. */
  acpAgentId?: string;

  // Cached identity & state (from .jsonl header / bridge)
  cwd?: string;
  status?: string;
  /**
   * Per-session unread bit; mirrors `DashboardSession.unread`. Persists across
   * server restarts so an unread session stays unread until viewed.
   * See change: session-card-unread-stripes.
   */
  unread?: boolean;
  /** Mirrors `DashboardSession.unreadReason` (server-managed; ignored while not unread). See change: add-review-rows-to-question-stack. */
  unreadReason?: "turn_end" | "crash" | "input";
  /** Mirrors `DashboardSession.unreadAt` (server-managed; ignored while not unread). */
  unreadAt?: number;
  startedAt?: number;
  endedAt?: number;
  firstMessage?: string;

  // Cached stats (extracted from .jsonl, avoids re-parsing)
  model?: string;
  thinkingLevel?: string;
  tokensIn?: number;
  tokensOut?: number;
  cacheRead?: number;
  cacheWrite?: number;
  cost?: number;
  contextTokens?: number;
  contextWindow?: number;
  /** Tier that produced `contextWindow`. Absent on legacy meta (ranks as registry). */
  contextWindowSource?: "bridge" | "registry" | "heuristic";
  /** Model `contextWindow` applies to. Absent on legacy meta (bound to `model` on load). */
  contextWindowModel?: string;

  /**
   * Base ref used to create this session's git worktree. Set ONLY when
   * the session was spawned via the dashboard's worktree dialog (the
   * only call site that knows the base ref). Sessions spawned by other
   * means (CLI `pi`, manual `git worktree add`, etc.) SHALL NOT have
   * this field.
   *
   * Composed into `DashboardSession.gitWorktree.base` at broadcast time
   * when the bridge reports `gitWorktree` for the same session.
   *
   * See change: add-worktree-spawn-dialog.
   */
  gitWorktreeBase?: string;

  /**
   * Worktree parentage persisted for cold-start session grouping. Mirrors
   * the grouping-relevant subset of `DashboardSession.gitWorktree`
   * (`mainPath` collapses the session under its parent repo via
   * `resolveSessionGroupPath`; `name` drives the worktree cluster key).
   * `base` is intentionally omitted here — it persists separately as
   * `gitWorktreeBase`. Absent for plain checkouts. Without this, a
   * rebooted worktree session falls back to its own cwd group, becomes an
   * all-ended unpinned group, and is hidden.
   * See change: fix-cold-start-worktree-session-grouping.
   */
  gitWorktree?: { mainPath?: string; name?: string };

  /**
   * Persisted mirror of `DashboardSession.isGitRepo` tri-state. `true` =
   * confirmed git repo, `false` = confirmed non-git, `undefined` (field
   * absent) = unknown. Restored by `sessionFromMeta` on cold start so an
   * ended/cold git-repo session keeps a truthy signal across restarts
   * without a live bridge. Gates the `+Worktree` button (hide only on
   * `=== false`).
   * See change: gate-session-worktree-button-on-git.
   */
  isGitRepo?: boolean;

  /**
   * Sparse per-session override for chat-view display preferences.
   * Deep-merged onto the global `DisplayPrefs` from `preferences.json`.
   * `undefined` (field absent) means "no override — use global".
   * See change: configurable-chat-display.
   */
  displayPrefsOverride?: PartialDisplayPrefs;

  /**
   * Per-session collapse state for the PROCESS subcard's background-
   * processes drawer. `undefined` (field absent) means "no stored
   * choice" — the drawer renders collapsed by default.
   * See change: persist-process-drawer-collapse.
   */
  processDrawerCollapsed?: boolean;

  /**
   * Session classification mirror of `DashboardSession.kind` (plugin-defined,
   * opaque to core). See change: add-automation-plugin, decouple-automation-plugin-core-hooks.
   */
  kind?: string;

  /**
   * Background-run marker mirror of `DashboardSession.backgroundRun`. Absent on
   * files written before it existed; `sessionFromMeta` derives it from the
   * legacy `kind` + `automationRun.visibility` pair.
   * See change: decouple-automation-plugin-core-hooks.
   */
  backgroundRun?: { visibility?: "hidden" | "shown" };

  /** Mirror of `DashboardSession.foldedUnder`. See change: agent-teams-docked-panel. */
  foldedUnder?: { sessionId: string; sectionId: string } | null;

  /**
   * Disposability marker mirror of `DashboardSession.lifecyclePolicy`.
   * Persisted so a server restart never reclassifies an `"ephemeral"` session
   * as `"durable"` (absent ⇒ durable) and lets it escape reaping forever.
   * Restored by `sessionFromMeta` on cold start.
   * See change: add-embed-session-lifecycle.
   */
  lifecyclePolicy?: "ephemeral" | "durable";

  /**
   * Retained notification history mirror of `DashboardSession.notifyLog`
   * (bounded, oldest evicted). Persisted so notifications are not the one
   * transcript row type that disappears on `/api/restart`.
   * See change: split-notify-from-prompt-request.
   */
  notifyLog?: NotifyLogEntry[];

  /**
   * Automation-run identity mirror of `DashboardSession.automationRun`.
   * Persisted so a run session restored on cold start keeps its automation
   * grouping + effective board visibility.
   * See change: add-automation-plugin.
   */
  automationRun?: { name: string; runId: string; visibility?: "hidden" | "shown" };

  /**
   * Owning goal id when this session was spawned under / linked to a
   * folder-scoped `GoalRecord`. Cleared on unlink / goal delete.
   * See change: add-goals-folder-page.
   */
  goalId?: string;

  /**
   * Human principal that owns this session, as the identity join key
   * `(iss, sub)` only (never `email`). Stamped ONLY through a trusted spawn
   * road while the resolver is active (design D11); scheduler/automation and
   * inert-era sessions stay ownerless. When the resolver is active every
   * session read/write requires exact owner equality, so an ownerless session
   * is invisible and immutable to human principals. Persisted to `.meta.json`.
   * See change: add-multi-user-identity-plane.
   */
  principalOwner?: { iss: string; sub: string };
  /**
   * Plugin-owned session refs, namespaced by owning plugin id. Written and
   * restored VERBATIM by core (it never parses the interior); every key is
   * also projected onto the session top level. See session/plugin-refs.ts.
   */
  pluginRefs?: Record<string, Record<string, unknown>>;

  /**
   * Liveness marker — stamped eagerly (atomic, NOT debounced) while a
   * session runs. `live: true` + `liveEpoch` (server boot id) persist on
   * disk before an unclean host shutdown so cold start can tell an
   * interrupted session from an intentionally-closed one. A clean close
   * sets `live: false`; manual close / force-kill also set
   * `closedReason: "manual"`. Absent on pre-feature sidecars (treated as
   * not-live, not a recovery candidate).
   * See change: reopen-sessions-after-shutdown.
   */
  live?: boolean;
  liveEpoch?: number;
  closedReason?: ClosedReason;

  /**
   * Core-owned cold-start recovery opt-out. Defaults to `true` when absent
   * (⇒ recoverable). A plugin that owns a session and does not want it
   * replayed after a host crash declares `recover: false` through the generic
   * session-ownership seam; core persists the resolved boolean here. Core
   * reads ONLY this flag in `isRecoveryCandidate` — never a plugin name, the
   * owner `pluginRef`, or owner-key presence. User sessions never carry it and
   * stay byte-identical; only an owned session that opts out gains this single
   * additive byte. Both first-party features (`automation`, `goal`) opt out
   * through this same field, symmetrically.
   * See change: detach-automation-goal-from-core.
   */
  recover?: boolean;
  /**
   * Core-owned "disposable once ended" declaration, resolved from an owning
   * plugin's lifecycle declaration `{ archiveOnEnd }`. While
   * `sessionList.archiveServiceSessionsOnEnd` is on, core archives the session
   * after a short grace window once it ends (and the boot scan reclaims it).
   * Distinct from `lifecyclePolicy` ("ephemeral" ≠ disposable). Persisted only
   * when declared. See change: archive-service-sessions-on-end.
   */
  archiveOnEnd?: boolean;
  /**
   * Core-owned close policy, resolved from an owning plugin's lifecycle
   * declaration `{ close }`. `owner` = declaring plugin id (routes its closer
   * and authorizes its close requests only). `idleAfterMs` present ⇒ governed
   * by the idle reaper regardless of `lifecyclePolicy` / the global switch.
   * Persisted only when declared. See change: add-session-close-plugin-hook.
   */
  closePolicy?: SessionClosePolicy;
  /**
   * Core-owned "hidden by its owning plugin" intent, set when a spawn's
   * `lifecycle.hidden` is applied. Persisted (like `recover`) so a NON-reattach
   * re-register after a restart (respawn: `registerReason:"spawn"`, no token)
   * keeps the session hidden instead of re-deciding from the headless
   * heuristic. Absent on user sessions (byte-identical sidecars). See change: fix-plugin-hidden-across-restart.
   */
  pluginHidden?: boolean;

  // Cache freshness — compared against .jsonl mtime
  cachedAt?: number;
  /**
   * Version of the stats extractor that produced the cached totals. Absent or
   * older than `STATS_EXTRACTOR_VERSION` ⇒ a non-archived sidecar re-extracts
   * on discovery even when the JSONL is not newer than `cachedAt`.
   * See change: count-non-message-usage.
   */
  statsExtractorVersion?: number;
}

/**
 * Classify a session as an interrupted-session recovery candidate.
 *
 * A candidate was RUNNING when the host died. Detection uses BOTH durable
 * signals, because neither alone is sufficient:
 *   - `status !== "ended"` — the persisted lifecycle status. A clean close
 *     runs `unregister()` which sets + persists `status: "ended"` (dashboard
 *     ✕ AND a pi TUI quit both go through this). A crash never reaches
 *     `unregister()`, so the sidecar keeps its last running status
 *     (`idle`/`streaming`/`active`). This half excludes every clean
 *     unregister, including a TUI quit.
 *   - `live === true` — the eager (atomic, crash-durable) liveness bit. A
 *     clean server `stop()` (idle timer / app quit) clears it to `false`
 *     WITHOUT unregistering each session, so its persisted status stays
 *     non-`ended`. This half excludes the idle/app-quit stop that the status
 *     half would otherwise wrongly grab.
 *
 * Together they recover EXACTLY the crash case: persisted non-`ended` status
 * AND a still-set `live` marker. Pre-feature sidecars (no `live`) are never
 * candidates. Reads ONLY per-session meta — never the home-lock.
 * See change: reopen-sessions-after-shutdown.
 *
 * Plugin-owned sessions opt out of recovery through the core-owned `recover`
 * flag (default `true`), never a plugin name. `recover: false` only governs
 * the crash window where an owned session is still `live && !ended`; a normally
 * closed owned session is excluded by the liveness/status halves regardless.
 * See change: detach-automation-goal-from-core.
 */
export function isRecoveryCandidate(meta: SessionMeta | undefined): boolean {
  return (
    meta?.live === true &&
    meta.status !== "ended" &&
    meta.closedReason !== "manual" &&
    meta.recover !== false
  );
}

/** Fields the shutdown-window classifier reads (satisfied by `SessionMeta` and `DashboardSession`). */
export interface ShutdownWindowInput {
  live?: boolean;
  liveEpoch?: number;
  endedAt?: number;
  closedReason?: ClosedReason;
  recover?: boolean;
}

/**
 * Second cold-start recovery path: on a host shutdown pi exits gracefully and
 * its bridge unregisters BEFORE the server is signalled, so the session is on
 * disk as `live:false` + `liveEpoch` (the boot it ended in) + `endedAt`. It is
 * a candidate when that boot exited via `signal` / `user-quit` within
 * `windowMs` of the end (absolute: a `user-quit` exit can precede the last
 * unregister). Only `closedReason:"unknown"` (the explicit-unregister reason)
 * qualifies — an allowlist, so a future reason is excluded until reviewed.
 * No `status` check: the debounced `status:"ended"` write can be lost.
 * See change: fix-recovery-pi-signal-unregister (D3).
 */
export function isShutdownWindowCandidate(
  s: ShutdownWindowInput,
  ownerBoot: BootRecord | undefined,
  windowMs: number,
): boolean {
  if (s.live === true || s.liveEpoch === undefined || s.endedAt === undefined) return false;
  if (s.closedReason !== "unknown" || s.recover === false) return false;
  if (!ownerBoot || ownerBoot.bootId !== s.liveEpoch) return false;
  if (ownerBoot.exitIntent !== "signal" && ownerBoot.exitIntent !== "user-quit") return false;
  return Math.abs(s.endedAt - ownerBoot.at) <= windowMs;
}

/**
 * Derive the `.meta.json` path from a `.jsonl` session file path.
 */
export function metaPath(sessionFile: string): string {
  const dir = path.dirname(sessionFile);
  const base = path.basename(sessionFile, ".jsonl");
  return path.join(dir, `${base}.meta.json`);
}

/**
 * Read session metadata from the sidecar file.
 * Returns undefined if the file doesn't exist or is invalid.
 */
/** Closed-reason vocabulary guard for values read off disk. */
function isClosedReason(value: unknown): boolean {
  return value === "manual" || value === "process_gone" || value === "spawn_failed" || value === "unknown";
}

export function readSessionMeta(sessionFile: string): SessionMeta | undefined {
  try {
    const content = fs.readFileSync(metaPath(sessionFile), "utf-8");
    const parsed = JSON.parse(content) as SessionMeta;
    // An unsupported persisted value (legacy/hand-edited) must not reach the
    // renderer, where an unknown map key crashes the card. Normalize to the
    // explicit `unknown` member — only when a value is PRESENT: a missing reason
    // stays missing, so cold-start reconstruction still never synthesizes one.
    // See change: stop-discarding-known-session-state.
    if (parsed.closedReason !== undefined && !isClosedReason(parsed.closedReason)) {
      parsed.closedReason = "unknown";
    }
    return parsed;
  } catch {
    return undefined;
  }
}

/**
 * Write session metadata to the sidecar file.
 * Creates parent directories if needed.
 * Uses atomic write (write-to-tmp + rename) to prevent corruption.
 */
export function writeSessionMeta(sessionFile: string, meta: SessionMeta): void {
  const p = metaPath(sessionFile);
  const dir = path.dirname(p);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = p + ".tmp";
  fs.writeFileSync(tmpPath, JSON.stringify(meta, null, 2) + "\n");
  fs.renameSync(tmpPath, p);
}

/**
 * Merge new fields into an existing `.meta.json` sidecar.
 * Reads the existing file, merges with the provided partial,
 * and writes atomically. Fields in `partial` overwrite existing ones.
 * Preserves any unknown fields already in the file.
 */
export function mergeSessionMeta(sessionFile: string, partial: Partial<SessionMeta>): void {
  const existing = readSessionMeta(sessionFile) ?? {};
  const merged = { ...existing, ...partial };
  writeSessionMeta(sessionFile, merged);
}
