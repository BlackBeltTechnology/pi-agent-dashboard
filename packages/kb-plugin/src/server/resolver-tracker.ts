/**
 * Single-flight reservation and live tracking of the stale-row resolver session per canonical folder
 * (change: redesign-kb-folder-page-and-stale-resolver, design D5).
 *
 *  - `reserve` is a synchronous check-and-set: the reservation `{ id, createdAt }` is the folder's lock from the
 *    POST until the spawned session resolves, and expires after {@link RESERVATION_TTL_MS} (the core's
 *    `PENDING_PLUGIN_REF_TTL_MS`).
 *  - The session is matched to its reservation through `onSessionResolved` and the token-bound ref
 *    `pluginRef.kbStaleResolver.reservation` — never through the per-cwd initial-prompt FIFO — and only then
 *    receives the constant {@link RESOLVER_PROMPT}.
 *  - A resolver counts as running while its reservation is unresolved, or while a connected session in the folder
 *    carries `pluginRefs.<pluginId>.kbStaleResolver` and either has persisted status `streaming` or has not sent
 *    `agent_settled` since the prompt. `agent_end` alone never ends a run (a retried attempt emits it before the
 *    next attempt). After a restart only the persisted status is used, until this process observes the session's
 *    `agent_settled`: from then on its run is over and later streaming (the user chatting in it) never re-locks the folder.
 *  - On `agent_settled` or session end the run is over: `onSettled(cwd)` frees the folder's caches and reindexes.
 */
import { randomUUID } from "node:crypto";
import type {
  OnEventFn,
  OnSessionEndedFn,
  OnSessionResolvedFn,
  SendToSessionFn,
} from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { canonPath } from "@blackbelt-technology/pi-dashboard-shared/cwd-guard.js";

/** The plugin-unique key of the ref the resolver spawn files (`pluginRef: { kbStaleResolver: { reservation } }`). */
export const RESOLVER_REF_KEY = "kbStaleResolver";
/** The only prompt a resolver session ever receives. */
const RESOLVER_PROMPT = "/skill:dox-resolve-stale --confirmed";
/** A reservation with no resolved session after this long is released. */
const RESERVATION_TTL_MS = 60_000;

/** A running resolver: `sessionId` is absent while its session has not registered yet. */
interface ResolverRunning {
  sessionId?: string;
}

type ReserveResult = { ok: true; reservation: string } | { ok: false; running: ResolverRunning };

export interface ResolverTracker {
  /** Atomically take the folder's reservation, or report what already runs. */
  reserve(cwd: string): ReserveResult;
  /** Drop `cwd`'s reservation `id` (a refused or failed start). A no-op once the session resolved. */
  release(cwd: string, id: string): void;
  /** What runs for `cwd` right now, or `null`. */
  runningFor(cwd: string): ResolverRunning | null;
}

export interface ResolverTrackerDeps {
  /** The owning plugin's id: the key of the core-owned `session.pluginRefs` bag. */
  pluginId: string;
  sessionManager: { listAll(): unknown[]; isConnected?(id: string): boolean };
  onSessionResolved: OnSessionResolvedFn;
  onEvent: OnEventFn;
  onSessionEnded: OnSessionEndedFn;
  sendToSession: SendToSessionFn;
  logger: { info(m: string): void; warn(m: string): void };
  /** The resolver's run is over (`agent_settled` or session end): invalidate the summary, start a reindex. */
  onSettled(cwd: string): void;
}

interface SessionLike {
  id?: unknown;
  cwd?: unknown;
  status?: unknown;
  pluginRefs?: Record<string, Record<string, unknown> | undefined>;
}

export function createResolverTracker(deps: ResolverTrackerDeps): ResolverTracker {
  const { logger } = deps;
  const reservations = new Map<string, { id: string; createdAt: number }>();
  /** Resolver sessions that were sent the prompt and have not settled, with their canonical folder. */
  const awaiting = new Map<string, string>();
  /** Resolver sessions whose run this process saw end (settled, ended or never prompted): persisted `streaming` no longer counts for them. */
  const finished = new Set<string>();

  /** The live reservation for `cwd`; an expired one is released here. */
  function liveReservation(cwd: string): { id: string; createdAt: number } | undefined {
    const r = reservations.get(cwd);
    if (r && Date.now() - r.createdAt >= RESERVATION_TTL_MS) {
      reservations.delete(cwd);
      logger.warn(`[kb-plugin] stale resolver reservation expired cwd=${cwd} id=${r.id}`);
      return undefined;
    }
    return r;
  }

  /** A connected resolver session of `cwd` whose run is not over (persisted `streaming`, or prompted and not yet settled). */
  function isRunningResolver(raw: unknown, cwd: string): raw is SessionLike & { id: string } {
    const s = raw as SessionLike;
    if (typeof s.id !== "string" || typeof s.cwd !== "string") return false;
    if (!s.pluginRefs?.[deps.pluginId]?.[RESOLVER_REF_KEY]) return false; // cheap filter before the realpath
    if (canonPath(s.cwd) !== cwd || !deps.sessionManager.isConnected?.(s.id)) return false;
    return awaiting.has(s.id) || (s.status === "streaming" && !finished.has(s.id));
  }

  function runningFor(cwd: string): ResolverRunning | null {
    if (liveReservation(cwd)) return {};
    const session = deps.sessionManager.listAll().find((raw) => isRunningResolver(raw, cwd)) as { id: string } | undefined;
    return session ? { sessionId: session.id } : null;
  }

  /** Record that `sessionId`'s run is over when it is a resolver session (prompted by us, or found by its ref after a restart). */
  function markFinished(sessionId: string): void {
    if (awaiting.has(sessionId)) {
      finished.add(sessionId);
      return;
    }
    const resolver = deps.sessionManager.listAll().some((raw) => {
      const s = raw as SessionLike;
      return s.id === sessionId && !!s.pluginRefs?.[deps.pluginId]?.[RESOLVER_REF_KEY];
    });
    if (resolver) finished.add(sessionId);
  }

  function settle(sessionId: string): void {
    markFinished(sessionId);
    const cwd = awaiting.get(sessionId);
    if (cwd === undefined) return;
    awaiting.delete(sessionId);
    logger.info(`[kb-plugin] stale resolver settled cwd=${cwd} session=${sessionId}`);
    deps.onSettled(cwd);
  }

  /** The session carrying `reservation` registered: it alone receives the constant prompt. */
  function onResolved(sessionId: string, reservation: string): void {
    const cwd = [...reservations].find(([, r]) => r.id === reservation)?.[0];
    if (cwd === undefined) {
      logger.warn(`[kb-plugin] stale resolver session ${sessionId} resolved without a live reservation (${reservation}); no prompt sent`);
      return;
    }
    reservations.delete(cwd);
    awaiting.set(sessionId, cwd);
    if (deps.sendToSession(sessionId, RESOLVER_PROMPT)) {
      logger.info(`[kb-plugin] stale resolver prompt sent cwd=${cwd} session=${sessionId}`);
    } else {
      awaiting.delete(sessionId); // not connected: a dead session must not lock the folder
      finished.add(sessionId); // nor may it lock the folder when it later streams unprompted
      logger.warn(`[kb-plugin] stale resolver prompt not delivered cwd=${cwd} session=${sessionId}`);
    }
  }

  deps.onSessionResolved((sessionId, ref) => {
    const reservation = (ref[RESOLVER_REF_KEY] as { reservation?: unknown } | undefined)?.reservation;
    if (typeof reservation === "string") onResolved(sessionId, reservation);
  });

  deps.onEvent((sessionId, event) => {
    if ((event as { eventType?: unknown } | undefined)?.eventType === "agent_settled") settle(sessionId);
  });
  deps.onSessionEnded((sessionId) => settle(sessionId));

  return {
    reserve(cwd) {
      const running = runningFor(cwd);
      if (running) return { ok: false, running };
      const id = randomUUID();
      reservations.set(cwd, { id, createdAt: Date.now() });
      return { ok: true, reservation: id };
    },
    release(cwd, id) {
      if (reservations.get(cwd)?.id !== id) return;
      reservations.delete(cwd);
      logger.info(`[kb-plugin] stale resolver reservation released cwd=${cwd} id=${id}`);
    },
    runningFor,
  };
}
