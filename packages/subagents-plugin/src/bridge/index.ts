/**
 * subagents-plugin · bridge entry (runs inside every pi session as a pi extension).
 *
 * Declares the producer's channels to the main dashboard bridge through the
 * plugin event-forward registry, so core never names them:
 *   - `subagents:created|started|completed|failed` → `subagent_created|started|
 *     completed|failed` (`latest`, key `id`, group `lifecycle`): one slot per agent
 *     across the four channels, so a terminal frame supersedes created/started
 *     while the bridge cannot forward. `maxKeys: 256` (≈128 agents: lifecycle +
 *     stream key each), above the 64-key default.
 *   - `subagents:entry` → `subagent_entry` (one finished timeline step)
 *   - `subagents:delta` → `subagent_delta` (append-only piece of the open block)
 *   - `subagents:question|answer` → `subagent_question|answer` (asking state)
 * Both `stream` (every message kept in order while the bridge cannot forward),
 * keyed by `agentId` so one agent's deltas and entries keep their interleaving.
 *
 * Registry reconcile (change: move-subagents-to-plugin, D7):
 *   - `subagents:registry_snapshot` → `subagent_registry_snapshot` (`latest`,
 *     key `scope`): on every `dashboard:bridge-ready`, AFTER the declare, emit
 *     `subagents:list { out: undefined }`. A defined `out` (possibly `[]`) is
 *     forwarded as a snapshot (`background: true`, producer `idle` kept); `out`
 *     still unset = no answer, no snapshot. With no answer the query is retried
 *     once, on the first `subagents:*` lifecycle emission observed (a producer
 *     that loads late proves itself active that way). The producer fills `out`
 *     from its first activation only, so the list may be partial (accepted; the
 *     client's live-frame-after-`takenAt` guard covers it).
 *
 * Declares on activation AND on every `dashboard:bridge-ready` (load-order /
 * reload handshake). Every `on` / `emit` is wrapped: a stale runtime's `on`
 * throws, and a bridge entry must never break session start. Producer contract:
 * `pi-dashboard-subagents` ≥ 0.4.0 (`SubagentEntryEvent`, `SubagentDeltaEvent`);
 * ≥ 0.7.0 for the `subagents:list` query.
 * See change: add-plugin-bridge-contributions.
 */
import {
  DELEGATION_GUIDANCE_CHANNEL,
  type DelegationGuidanceProbe,
} from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/bridge-seams.js";
import {
  BACKGROUND_WORK_CHANGED,
  BACKGROUND_WORK_PROBE,
  type BackgroundWorkEntry,
} from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import {
  BRIDGE_READY_CHANNEL,
  type EventForwardDeclaration,
  REGISTER_EVENT_FORWARD_CHANNEL,
  REGISTER_TOOL_UPDATE_FILTER_CHANNEL,
  type ToolUpdateFilterDeclaration,
} from "@blackbelt-technology/pi-dashboard-shared/event-forward-declaration.js";

import { parseAskLine } from "../ask-line.js";

export { parseAskLine };

export const LIST_CHANNEL = "subagents:list";
export const REGISTRY_SNAPSHOT_CHANNEL = "subagents:registry_snapshot";

/** Producer channel → forwarded lifecycle type (one `latest` slot per `id` across the group). */
const LIFECYCLE = { delivery: "latest", key: "id", group: "lifecycle" } as const;

export const SUBAGENTS_FORWARD_DECLARATION: EventForwardDeclaration = {
  pluginId: "subagents",
  maxKeys: 256,
  channels: {
    "subagents:created": { as: "subagent_created", ...LIFECYCLE },
    "subagents:started": { as: "subagent_started", ...LIFECYCLE },
    "subagents:completed": { as: "subagent_completed", ...LIFECYCLE },
    "subagents:failed": { as: "subagent_failed", ...LIFECYCLE },
    "subagents:entry": { as: "subagent_entry", delivery: "stream", key: "agentId" },
    "subagents:delta": { as: "subagent_delta", delivery: "stream", key: "agentId" },
    // Asking state: ordered streams so a quick question → answer pair never collapses (background-subagent-ux D2).
    "subagents:question": { as: "subagent_question", delivery: "stream", key: "agentId" },
    "subagents:answer": { as: "subagent_answer", delivery: "stream", key: "agentId" },
    [REGISTRY_SNAPSHOT_CHANNEL]: { as: "subagent_registry_snapshot", delivery: "latest", key: "scope" },
  },
};

/**
 * `tool_execution_update` filter for the claimed `Agent` tool: drop the cumulative
 * `details.entries` timeline of a queued/running agent (bytes per tick stay flat);
 * terminal updates keep it. See change: move-subagents-to-plugin (D5).
 */
export const AGENT_TOOL_UPDATE_FILTER: ToolUpdateFilterDeclaration = {
  pluginId: "subagents",
  toolName: "Agent",
  dropPaths: ["partialResult.details.entries", "details.entries"],
  when: { path: "partialResult.details.status", in: ["queued", "running"] },
};

/** Dashboard-side subagent status vocabulary (`idle`: run ended, session alive). */
export type DashboardSubagentStatus = "created" | "running" | "idle" | "completed" | "failed" | "stopped";

/** One snapshot entry: the agent, its `bg-…` id, its status and its parsed ask line. */
export interface RegistrySnapshotEntry {
  agentId: string;
  /** Producer `bg-…` id (background-subagent-ux D3). */
  id?: string;
  status: DashboardSubagentStatus;
  /** Set when the agent waits for an answer; id/text absent when the ask line did not parse. */
  asking?: { questionId?: string; question?: string };
}

/** The producer's `subagents:list` answer, forwarded as `subagent_registry_snapshot`. */
export interface RegistrySnapshotPayload {
  scope: "registry";
  /** `init`: bridge-ready (absence ends background rows); `quiet`: periodic reconcile (listed statuses only). */
  kind: "init" | "quiet";
  entries: RegistrySnapshotEntry[];
  takenAt: number;
  background: true;
}

/**
 * Producer → dashboard status (D2): `queued` → `created`; `error`/`aborted` →
 * `failed`; `running`/`completed`/`stopped` unchanged. Unknown → `undefined`.
 */
export function mapProducerStatus(status: unknown): DashboardSubagentStatus | undefined {
  switch (status) {
    case "queued":
    case "created":
      return "created";
    case "running":
      return "running";
    case "idle":
      return "idle";
    case "completed":
      return "completed";
    case "error":
    case "aborted":
    case "failed":
      return "failed";
    case "stopped":
      return "stopped";
    default:
      return undefined;
  }
}

interface EventsLike {
  emit: (channel: string, data: unknown) => void;
  on?: (channel: string, handler: (data: unknown) => void) => unknown;
}

/** A silent live background agent older than this triggers a quiet reconcile (D3). */
export const QUIET_AFTER_MS = 30_000;
/** Cadence of the quiet-row check; the interval runs only while a live agent is tracked. */
export const QUIET_CHECK_MS = 15_000;
/**
 * Process-global registry of quiet-row timer slots, one per event bus. An extension reload
 * re-activates on the SAME bus (pi's resource loader keeps it), so it supersedes the previous
 * instance; a subagent's in-process child session has its OWN bus and must not.
 */
const QUIET_TIMER_KEY = Symbol.for("pi-dashboard.subagents.quietTimers");
type QuietTimerSlot = { generation: number; handle?: ReturnType<typeof setInterval> };

/** Debug sink for the quiet reconcile line; defaults to stderr when `PI_DASHBOARD_DEBUG` is set. */
export type BridgeDebugLog = (message: string, fields: Record<string, unknown>) => void;
const defaultDebugLog: BridgeDebugLog = (message, fields) => {
  if (process.env.PI_DASHBOARD_DEBUG) console.debug(`[subagents-plugin] ${message}`, fields);
};

const LIVE_STATUSES: ReadonlySet<string> = new Set(["created", "running"]);
const STEER_GHOST_RESULTS: ReadonlySet<unknown> = new Set(["not_alive", "not_started"]);

export default function activate(ctx: unknown): void {
  const c = ctx as
    | {
        pi?: { events?: EventsLike; on?: EventsLike["on"] };
        events?: EventsLike;
        on?: (event: string, handler: (e: unknown, ectx: unknown) => void) => unknown;
        sessionId?: string;
        debugLog?: BridgeDebugLog;
      }
    | undefined;
  const events = c?.pi?.events ?? c?.events;
  if (!events || typeof events.emit !== "function") return;
  const debugLog = c?.debugLog ?? defaultDebugLog;
  let sessionId = typeof c?.sessionId === "string" ? c.sessionId : undefined;
  try {
    c?.on?.("session_start", (_e, ectx) => {
      const id = (ectx as { sessionManager?: { getSessionId?: () => string } } | undefined)?.sessionManager?.getSessionId?.();
      if (typeof id === "string") sessionId = id;
    });
  } catch {
    /* no session lifecycle hook — the log line carries no session id */
  }
  const safeEmit = (channel: string, data: unknown): boolean => {
    try {
      events.emit(channel, data);
      return true;
    } catch {
      /* never break session start */
      return false;
    }
  };
  const safeOn = (channel: string, handler: (data: unknown) => void): void => {
    try {
      events.on?.(channel, handler);
    } catch {
      /* a stale runtime's `on` throws — nothing to wire */
    }
  };
  const declare = () => {
    safeEmit(REGISTER_TOOL_UPDATE_FILTER_CHANNEL, AGENT_TOOL_UPDATE_FILTER);
    return safeEmit(REGISTER_EVENT_FORWARD_CHANNEL, SUBAGENTS_FORWARD_DECLARATION);
  };

  // ── Quiet-row tracking (change: background-subagent-ux, D3) ──────────────────────
  // `lastSeen`: live, non-asking background agents → time of their newest bus frame.
  // `asking`: live agents waiting for an answer (silent by design, never quiet).
  const slots = ((globalThis as Record<symbol, unknown>)[QUIET_TIMER_KEY] ??= new WeakMap()) as WeakMap<object, QuietTimerSlot>;
  const slot = slots.get(events) ?? { generation: 0 };
  slots.set(events, slot);
  const generation = ++slot.generation;
  if (slot.handle) clearInterval(slot.handle);
  slot.handle = undefined;
  const current = () => slot.generation === generation;
  const lastSeen = new Map<string, number>();
  const asking = new Set<string>();
  /** `bg-…` id → agentId, from snapshot entries and question/answer frames. */
  const agentOfBg = new Map<string, string>();

  /**
   * Exact set of running background agents (change: fix-reload-during-run, D3). Unlike `lastSeen`
   * it drops an agent the moment its terminal frame arrives and counts `asking` agents. It answers
   * the neutral `dashboard:background-work` probe so the core heartbeat reports running subagents.
   */
  const running = new Set<string>();
  let reportedCount = 0;
  const syncCount = () => {
    if (!current() || running.size === reportedCount) return;
    reportedCount = running.size;
    safeEmit(BACKGROUND_WORK_CHANGED, {});
  };
  safeOn(BACKGROUND_WORK_PROBE, (payload) => {
    const entries = (payload as { entries?: BackgroundWorkEntry[] } | null | undefined)?.entries;
    if (!current() || !Array.isArray(entries) || running.size === 0) return;
    entries.push({ kind: "subagent", count: running.size });
  });

  const syncTimer = () => {
    if (!current()) return;
    if (lastSeen.size > 0 && !slot.handle) {
      const handle = setInterval(checkQuiet, QUIET_CHECK_MS);
      (handle as { unref?: () => void }).unref?.();
      slot.handle = handle;
    } else if (lastSeen.size === 0 && slot.handle) {
      clearInterval(slot.handle);
      slot.handle = undefined;
    }
  };

  /** Ask the producer for its list; forward a snapshot only when it answered (D7). Returns whether it did. */
  const publishRegistry = (kind: RegistrySnapshotPayload["kind"]): boolean => {
    const query: { out?: unknown } = { out: undefined };
    if (!safeEmit(LIST_CHANNEL, query)) return false;
    if (!Array.isArray(query.out)) return false;
    const entries: RegistrySnapshotEntry[] = [];
    const seen = new Set<string>();
    for (const e of query.out) {
      if (!e || typeof e !== "object") continue;
      const rec = e as { agentId?: unknown; id?: unknown; status?: unknown; asking?: unknown };
      const agentId = typeof rec.agentId === "string" ? rec.agentId : rec.id;
      const status = mapProducerStatus(rec.status);
      if (typeof agentId !== "string" || !agentId || !status || seen.has(agentId)) continue;
      seen.add(agentId);
      const bgId = typeof rec.id === "string" && rec.id !== agentId ? rec.id : undefined;
      entries.push({
        agentId,
        ...(bgId ? { id: bgId } : {}),
        status,
        ...(rec.asking ? { asking: parseAskLine(rec.asking) } : {}),
      });
    }
    const takenAt = Date.now();
    // Each answer re-seeds tracking: listed live agents restart their clock, the rest drop.
    lastSeen.clear();
    asking.clear();
    running.clear();
    for (const e of entries) {
      if (e.id) agentOfBg.set(e.id, e.agentId);
      if (!LIVE_STATUSES.has(e.status)) continue;
      running.add(e.agentId);
      if (e.asking) asking.add(e.agentId);
      else lastSeen.set(e.agentId, takenAt);
    }
    syncTimer();
    syncCount();
    const snapshot: RegistrySnapshotPayload = { scope: "registry", kind, entries, takenAt, background: true };
    safeEmit(REGISTRY_SNAPSHOT_CHANNEL, snapshot);
    return true;
  };

  const quietReconcile = (quietAgents: number) => {
    const answered = publishRegistry("quiet");
    debugLog("quiet reconcile", { sessionId, quietAgents, answered });
  };

  function checkQuiet() {
    if (!current()) return;
    const now = Date.now();
    let quietAgents = 0;
    for (const at of lastSeen.values()) if (now - at >= QUIET_AFTER_MS) quietAgents++;
    if (quietAgents > 0) quietReconcile(quietAgents);
  }

  const rec = (d: unknown): Record<string, unknown> => (d && typeof d === "object" ? (d as Record<string, unknown>) : {});
  const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
  /** Resolve a frame's agent: `agentId`, else a known `bg-…` id, else `id`. */
  const agentOf = (d: Record<string, unknown>): string | undefined =>
    str(d.agentId) ?? (str(d.id) ? (agentOfBg.get(d.id as string) ?? (d.id as string)) : undefined);
  const track = (channel: string, handler: (d: Record<string, unknown>) => void) =>
    safeOn(channel, (data) => {
      if (!current()) return;
      handler(rec(data));
      syncTimer();
      syncCount();
    });
  const touch = (agentId: string | undefined) => {
    if (agentId && lastSeen.has(agentId)) lastSeen.set(agentId, Date.now());
  };
  const isBackgroundFrame = (d: Record<string, unknown>) => rec(d.details).background === true;
  for (const channel of ["subagents:created", "subagents:started"]) {
    track(channel, (d) => {
      const id = str(d.id);
      if (id && isBackgroundFrame(d)) running.add(id);
      if (id && isBackgroundFrame(d) && !asking.has(id)) lastSeen.set(id, Date.now());
    });
  }
  // Spawn identity snapshot (change: fix-background-subagent-ux-regressions, D1): link the
  // agent's `bg-…` id at spawn. Decided at frame time (once per agent); published one macrotask
  // later so the created frame reaches the client first. The timer never re-checks `agentOfBg`:
  // a bridge-ready retry may fill it during this same emit, ahead of the created frame.
  const linkQueried = new Set<string>();
  const linkTimers = new Set<ReturnType<typeof setTimeout>>();
  const isLinked = (agentId: string) => {
    for (const a of agentOfBg.values()) if (a === agentId) return true;
    return false;
  };
  track("subagents:created", (d) => {
    const id = str(d.id);
    if (!id || !isBackgroundFrame(d) || linkQueried.has(id) || isLinked(id)) return;
    linkQueried.add(id);
    const handle = setTimeout(() => {
      linkTimers.delete(handle);
      if (current()) publishRegistry("quiet");
    }, 0);
    linkTimers.add(handle);
    (handle as { unref?: () => void }).unref?.();
  });
  // An end frame restarts the clock instead of untracking: the frame may be lost on its
  // way to the dashboard, so the agent is confirmed once by the next quiet snapshot (which
  // lists it finished, carrying the end to the client) and dropped from tracking there.
  for (const channel of ["subagents:completed", "subagents:failed"]) {
    track(channel, (d) => {
      const id = str(d.id);
      if (id) running.delete(id);
      const agentId = agentOf(d);
      if (agentId) running.delete(agentId);
      if (!id || (!lastSeen.has(id) && !asking.has(id))) return;
      asking.delete(id);
      lastSeen.set(id, Date.now());
    });
  }
  for (const channel of ["subagents:entry", "subagents:delta"]) track(channel, (d) => touch(str(d.agentId)));
  track("subagents:question", (d) => {
    const agentId = str(d.agentId);
    if (!agentId) return;
    if (str(d.id)) agentOfBg.set(d.id as string, agentId);
    if (!lastSeen.has(agentId) && !asking.has(agentId)) return;
    running.add(agentId);
    lastSeen.delete(agentId);
    asking.add(agentId);
    // The frame carries only the question id: one registry refresh brings the question text
    // (the producer sets the ask line before it emits the frame).
    publishRegistry("quiet");
  });
  track("subagents:answer", (d) => {
    const agentId = str(d.agentId);
    if (!agentId) return;
    if (str(d.id)) agentOfBg.set(d.id as string, agentId);
    if (!asking.delete(agentId) && !lastSeen.has(agentId)) return;
    lastSeen.set(agentId, Date.now());
  });
  // Steer ghost signal: the producer says a tracked live agent is gone — reconcile now.
  track("subagents:steer", (d) => {
    if (!STEER_GHOST_RESULTS.has(d.result)) return;
    const agentId = agentOf(d);
    if (agentId && (lastSeen.has(agentId) || asking.has(agentId))) quietReconcile(1);
  });

  // Session end: stop tracking and the interval (a superseded instance is already inert).
  try {
    c?.on?.("session_shutdown", () => {
      if (!current()) return;
      lastSeen.clear();
      asking.clear();
      running.clear();
      syncCount();
      for (const handle of linkTimers) clearTimeout(handle);
      linkTimers.clear();
      syncTimer();
    });
  } catch {
    /* no session lifecycle hook */
  }

  // Attach delegation guidance other bridges publish (roles: `list_roles` pointer) to
  // `Agent` before each run; the publisher names no tool. Deduped (a stale and a
  // current bridge generation can both fire after `/reload`). Best-effort.
  // See change: externalize-flows-and-subagents (C7).
  try {
    const onStart = c?.on ?? c?.pi?.on;
    onStart?.call(c?.on ? c : c?.pi, "before_agent_start", (event: unknown) => {
      try {
        const opts = (event as { systemPromptOptions?: { selectedTools?: string[]; toolGuidelines?: Record<string, string[]> } } | undefined)
          ?.systemPromptOptions;
        if (!opts || !Array.isArray(opts.selectedTools) || !opts.selectedTools.includes("Agent")) return;
        const probe: DelegationGuidanceProbe = { guidelines: [] };
        events.emit(DELEGATION_GUIDANCE_CHANNEL, probe);
        const fresh = (probe.guidelines ?? []).filter((g) => typeof g === "string" && g.length > 0);
        if (fresh.length === 0) return;
        opts.toolGuidelines ??= {};
        const existing = opts.toolGuidelines.Agent ?? [];
        const add = fresh.filter((g) => !existing.includes(g));
        if (add.length > 0) opts.toolGuidelines.Agent = [...existing, ...add];
      } catch {
        /* guidance is best-effort; never block a run */
      }
    });
  } catch {
    /* no before_agent_start hook */
  }

  // One retry when bridge-ready got no answer: the first lifecycle emission proves a producer is active.
  let retryArmed = false;
  declare();
  safeOn(BRIDGE_READY_CHANNEL, () => {
    if (!current()) return;
    // Declare FIRST so the snapshot channel is subscribed when it is emitted.
    declare();
    retryArmed = !publishRegistry("init");
  });
  for (const channel of ["subagents:created", "subagents:started", "subagents:completed", "subagents:failed"]) {
    safeOn(channel, () => {
      if (!retryArmed || !current()) return;
      retryArmed = false;
      publishRegistry("init");
    });
  }
}
