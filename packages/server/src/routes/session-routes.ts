/**
 * Session-related REST API routes.
 */
import { isAbsolute, resolve } from "node:path";
import { containmentAllows } from "@blackbelt-technology/pi-dashboard-shared/containment-guard.js";
import type { SessionListItem } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { sessionUiPath } from "@blackbelt-technology/pi-dashboard-shared/session-ui-path.js";
import type { ApiResponse } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { FastifyInstance } from "fastify";
import { evaluateContainment } from "../access/containment-gate.js";
import { readFileVerifiedUtf8, VerifiedReadRefused } from "../access/verified-read.js";
import { canDiscloseAccessPosture } from "../auth/localhost-guard.js";
import { canAccessSession, gateHttpSession, sessionPrincipalOf } from "../identity/session-access.js";
import { DashboardStateRefused, dashboardStateRefuses, readFileStateChecked } from "../lib/dashboard-state-guard.js";
import type { EventStore } from "../persistence/memory-event-store.js";
import type { SessionManager } from "../session/memory-session-manager.js";
import type { RemoteTranscriptStore } from "../session/remote-transcript-store.js";
import { decideRetainedRead, readRetainedState } from "../session/retained-transcript.js";
import { decodeCursor, type SessionArchive } from "../session/session-archive.js";
import { buildSessionDiffCached, type SessionDiffResult, sessionDiffResultSize } from "../session/session-diff.js";
import { SessionDiffCache } from "../session/session-diff-cache.js";
import { resolveDiffSource } from "../session/session-diff-source.js";
import type { findSessionCustomEntry, findSessionToolCallPayload } from "../session/session-file-reader.js";
import { loadAndReplay, type SessionLoadRequest } from "../session/session-load-worker.js";
import type { SessionLoadWorkerPool } from "../session/session-load-worker-pool.js";
import { originOf } from "../session/session-origin.js";
import type { NetworkGuard } from "./route-deps.js";
import { resolveRequestUiBase } from "./ui-link-base.js";

/**
 * Cumulative answers of the tool-result route that distinguished a still-running
 * call (`202`) from a recorded eviction (`410`). Surfaced as `toolResult` in
 * `/api/health`. See change: distinguish-tool-result-pending-vs-gone (D6).
 */
export interface ToolResultStats {
  pending: number;
  gone: number;
}

const headerString = (v: string | string[] | undefined): string | undefined =>
  Array.isArray(v) ? v[0] : v;

export function registerSessionRoutes(
  fastify: FastifyInstance,
  deps: {
    sessionManager: SessionManager;
    eventStore: EventStore;
    networkGuard: NetworkGuard;
    /** Live-only in-flight hint: picks `202` over `404` for `?pending=1`.
     *  See change: distinguish-tool-result-pending-vs-gone (D2). */
    isToolInFlight?: (sessionId: string, toolCallId: string) => boolean;
    /** Counter sink read by `/api/health` (`toolResult`). */
    toolResultStats?: ToolResultStats;
    /** Archive index backing the on-demand listing/search/delete endpoints.
     *  See change: archive-sessions-lazy-load. */
    sessionArchive?: SessionArchive;
    /** Retention store backing `GET /api/sessions/:id/retained-transcript`.
     *  See change: serve-retained-remote-transcripts. */
    remoteTranscriptStore?: RemoteTranscriptStore;
    /** §8.1/D11: is a trusted+configured principal resolver active? Gates every
     *  session read/mutation road by owner equality when true. */
    isResolverActive?: () => boolean;
    /**
     * Lazy accessor for the session-load worker pool. Absent/`null` (unit
     * tests, or after `stopPolling` disposed it) makes `/api/session-diff` run
     * the transcript projection in-process instead of off-thread.
     * See change: fix-session-diff-durable-source.
     */
    loadWorkerPool?: () => SessionLoadWorkerPool | null;
    /** Store's `maxStringFieldSize` — the projection caps tool `args` with the
     *  SAME value so transcript- and store-sourced payloads match.
     *  See change: fix-session-diff-durable-source. */
    maxStringSize?: number;
    /** Inputs for `uiUrl` / `diffUrl` (D1). Read per request so tunnel / config
     *  changes are seen live. Absent (unit tests) → localhost fallback on `port` 8000.
     *  See change: add-session-ui-deep-links-for-agents. */
    uiLinks?: {
      configuredOrigins: () => string[];
      isAdmitted: (hostHeader: string | undefined) => boolean;
      port: () => number;
    };
  },
) {
  const {
    sessionManager,
    eventStore,
    networkGuard,
    sessionArchive,
    remoteTranscriptStore,
    loadWorkerPool,
    maxStringSize,
    isToolInFlight,
    toolResultStats,
  } = deps;
  const active = () => deps.isResolverActive?.() ?? false;
  /** Owner of a live-or-archived session, for the HTTP owner gate. */
  const ownerOf = (sessionId: string) =>
    sessionManager.get(sessionId)?.principalOwner ?? sessionArchive?.getById(sessionId)?.principalOwner;
  /** Read the request principal the resolver hook (§4) stamped, the D23
   *  local operator for a verified local-token request, or null. */
  const principalOf = (request: unknown) => sessionPrincipalOf(request as object);
  /** Per-item owner filter for a session-list road (§8.1/§8.2). */
  const filterOwned = <T extends { principalOwner?: { iss: string; sub: string } }>(
    request: unknown,
    items: T[],
  ): T[] => {
    const isActive = active();
    const principal = principalOf(request);
    return items.filter((it) => canAccessSession({ active: isActive, principal, owner: it.principalOwner }));
  };

  // Transcript payload lookups parse a whole `.jsonl`, so they run in the
  // session-load worker, ONE AT A TIME: concurrent clicks queue instead of
  // holding one parsed transcript per pool slot. No pool → same function
  // in-process. A failed lookup throws (500) and does not stall the queue.
  // See change: reduce-server-main-thread-work.
  let lookupQueue: Promise<unknown> = Promise.resolve();
  function lookupInTranscript(sessionId: string, sessionFile: string, lookup: NonNullable<SessionLoadRequest["lookup"]>) {
    const run = lookupQueue.then(async () => {
      const req = { sessionId, sessionFile, lookup };
      const pool = loadWorkerPool?.() ?? null;
      const out = pool ? await pool.load(req).result : loadAndReplay({ jobId: 0, ...req });
      if (!out.success) {
        // Keep `code`: Fastify copies it into the 500 body.
        const error = new Error(out.error ?? "transcript lookup failed");
        throw out.errorCode ? Object.assign(error, { code: out.errorCode }) : error;
      }
      return out.lookup;
    });
    lookupQueue = run.catch(() => {});
    return run;
  }

  // Per-server session-diff result cache + single-flight coordinator. Short TTL
  // so repeated UI polls of an unchanged session skip recompute, and concurrent
  // identical requests coalesce onto one git computation. See change:
  // fix-session-diff-eventloop-block.
  // Byte-budgeted (64 MiB, estimated) so cached diffs cannot grow the heap
  // unbounded. See change: fix-session-diff-heap-retention (D2).
  const sessionDiffCache = new SessionDiffCache<SessionDiffResult>(2000, 100, {
    maxBytes: 64 * 1024 * 1024,
    sizeOf: sessionDiffResultSize,
  });

  // `?id=` (single string): case-insensitive exact id, or a prefix of >= 8
  // characters — the same floor as the client's `resolveSessionRouteId`.
  // Applied after `filterOwned`. See change: add-session-ui-deep-links-for-agents.
  fastify.get<{ Querystring: { id?: string | string[] } }>("/api/sessions", async (request, reply) => {
    const rawId = request.query.id;
    if (rawId !== undefined && typeof rawId !== "string") {
      reply.code(400);
      return { success: false, error: "id must be a single string" } satisfies ApiResponse;
    }
    const idQuery = rawId?.toLowerCase();
    // §8.1/§8.2: per-item owner filter — never disclose the full registry.
    let owned = filterOwned(request, sessionManager.listAll());
    if (idQuery !== undefined) {
      owned = owned.filter((s) => {
        const id = s.id.toLowerCase();
        return id === idQuery || (idQuery.length >= 8 && id.startsWith(idQuery));
      });
    }
    // The links depend on the request's Host / X-Forwarded-Host: never cacheable.
    reply.header("Cache-Control", "no-store");
    const links = deps.uiLinks;
    const base = resolveRequestUiBase({
      host: headerString(request.headers.host),
      forwardedHost: headerString(request.headers["x-forwarded-host"]),
      protocol: request.protocol,
      configuredOrigins: links?.configuredOrigins() ?? [],
      isAdmitted: links?.isAdmitted ?? (() => false),
      port: links?.port() ?? 8000,
    });
    const data: SessionListItem[] = owned.map((s) => ({
      ...s,
      uiUrl: base + sessionUiPath(s.id),
      diffUrl: base + sessionUiPath(s.id, "diff"),
    }));
    return { success: true, data } satisfies ApiResponse;
  });

  // On-demand listing of archived sessions, served from the in-memory index
  // (no disk IO). Query: cwd (absolute group path), limit (1-200, default 50),
  // cursor (opaque), q (substring, >= 3 chars). See change:
  // archive-sessions-lazy-load.
  fastify.get<{ Querystring: { cwd?: string; limit?: string; cursor?: string; q?: string } }>(
    "/api/sessions/archived",
    async (request, reply) => {
      const startedMs = Date.now();
      const { cwd, limit, cursor, q } = request.query;
      if (cwd !== undefined && (cwd === "" || !isAbsolute(cwd))) {
        reply.code(400);
        return { success: false, error: "cwd must be an absolute path" } satisfies ApiResponse;
      }
      if (cursor !== undefined && cursor !== "" && decodeCursor(cursor) === null) {
        reply.code(400);
        return { success: false, error: "invalid cursor" } satisfies ApiResponse;
      }
      const parsedLimit = typeof limit === "string" ? Number.parseInt(limit, 10) : Number.NaN;
      const effectiveLimit = Number.isFinite(parsedLimit)
        ? Math.min(200, Math.max(1, parsedLimit))
        : 50;
      const result = sessionArchive?.list({
        ...(cwd !== undefined ? { cwd } : {}),
        limit: effectiveLimit,
        ...(cursor !== undefined && cursor !== "" ? { cursor } : {}),
        ...(q !== undefined ? { q } : {}),
      }) ?? { items: [] };
      // §8.1/§8.2: per-item owner filter on the archived listing.
      result.items = filterOwned(request, result.items);
      // P2: request-timing log for the listing endpoint (no threshold).
      console.debug(
        `[archive] GET /api/sessions/archived cwd=${cwd ?? "*"} limit=${effectiveLimit} ` +
          `q=${q ?? ""} → ${result.items.length} items in ${Date.now() - startedMs} ms`,
      );
      return { success: true, data: result } satisfies ApiResponse;
    },
  );

  fastify.get<{ Params: { id: string } }>(
    "/api/sessions/archived/:id",
    async (request, reply) => {
      const item = sessionArchive?.getById(request.params.id);
      if (!item) {
        reply.code(404);
        return { success: false, error: "session is not archived" } satisfies ApiResponse;
      }
      // §8.1: owner gate (404 on deny — no owned-vs-not-found oracle).
      if (!gateHttpSession(reply, active(), principalOf(request), item.principalOwner)) {
        return { success: false, error: "session is not archived" } satisfies ApiResponse;
      }
      // Read-only open of an ARCHIVED REMOTE session. Its completeness cannot
      // arrive the usual way: hydration broadcasts `session_updated`, and the
      // client drops that for a session absent from its live map — which an
      // archived one is by construction. Stamped here instead, on the
      // single-row reseed the read-only open already performs, so an
      // incomplete transfer still cannot render as the whole conversation.
      // Deliberately NOT on the LISTING route: that would cost a store read per
      // row per page for a state only the opened session displays.
      // See change: serve-retained-remote-transcripts (task 2.2).
      const enriched =
        remoteTranscriptStore && !originOf(item).local
          ? { ...item, retainedTranscript: await remoteTranscriptStore.completenessOf(item.id) }
          : item;
      return { success: true, data: { item: enriched } } satisfies ApiResponse;
    },
  );

  fastify.delete<{ Params: { id: string } }>(
    "/api/sessions/archived/:id",
    { preHandler: networkGuard },
    async (request, reply) => {
      // §8.1: owner gate the mutation before touching the archive.
      if (!gateHttpSession(reply, active(), principalOf(request), ownerOf(request.params.id))) {
        return { success: false, error: "session is not archived" } satisfies ApiResponse;
      }
      const result = sessionArchive?.deleteArchived(request.params.id);
      if (!result?.ok) {
        reply.code(result?.notFound ? 404 : 500);
        return { success: false, error: result?.error ?? "archive unavailable" } satisfies ApiResponse;
      }
      return { success: true } satisfies ApiResponse;
    },
  );

  fastify.get<{ Params: { sessionId: string; seq: string } }>(
    "/api/events/:sessionId/:seq",
    async (request, reply) => {
      const { sessionId, seq } = request.params;
      if (!gateHttpSession(reply, active(), principalOf(request), ownerOf(sessionId))) {
        return { success: false, error: "Event not found" } satisfies ApiResponse;
      }
      const event = eventStore.getEvent(sessionId, parseInt(seq, 10));
      if (!event) {
        return { success: false, error: "Event not found" } satisfies ApiResponse;
      }
      return { success: true, data: event } satisfies ApiResponse;
    },
  );

  // Full tool result lookup (localhost-only). The client renders only the
  // last N lines of large tool output; this returns the full stored result
  // for the "Show full output" affordance. Order (design D5): owner gate →
  // stored end `200` → recorded eviction `410` → in-flight hint with the exact
  // opt-in `?pending=1` `202` → `404`. See change:
  // adopt-pi-071-072-073-features, distinguish-tool-result-pending-vs-gone.
  fastify.get<{
    Params: { sessionId: string; toolCallId: string };
    Querystring: { pending?: string | string[] };
  }>(
    "/api/sessions/:sessionId/tool-result/:toolCallId",
    { preHandler: networkGuard },
    async (request, reply) => {
      const { sessionId, toolCallId } = request.params;
      if (!gateHttpSession(reply, active(), principalOf(request), ownerOf(sessionId))) {
        return { error: "tool call still in flight or unknown" };
      }
      // A `session_ended` placeholder is a death claim; for a resident session
      // that is not ended it may describe a call a live bridge replay left
      // running, so it is not served as the result there. See change:
      // fix-replay-fabricates-orphan-end-for-live-calls (D7).
      const resident = sessionManager.get(sessionId);
      const live = resident !== undefined && resident.status !== "ended";
      const event = eventStore.findToolEndEvent(
        sessionId,
        toolCallId,
        live ? { skipHealedBy: "session_ended" } : undefined,
      );
      if (!event) {
        // `410` is non-2xx, so an old client needs no opt-in. It is vouched by
        // the store's record of a trimmed REAL end, never by "not in flight".
        if (eventStore.wasToolEndEvicted(sessionId, toolCallId)) {
          if (toolResultStats) toolResultStats.gone++;
          reply.code(410);
          return { error: "result no longer available" };
        }
        // `202` is opt-in: an old client treats any 2xx as a finished result.
        if (request.query.pending === "1" && isToolInFlight?.(sessionId, toolCallId)) {
          if (toolResultStats) toolResultStats.pending++;
          reply.code(202);
          return { pending: true };
        }
        reply.code(404);
        return { error: "tool call still in flight or unknown" };
      }
      const data = (event.data ?? {}) as Record<string, unknown>;
      return { result: data.result ?? "", isError: data.isError === true };
    },
  );

  // Full session-authored Write/Edit payload from the on-disk JSONL, addressed
  // by (sessionId, toolCallId) — NEVER by filesystem path. Upgrades an
  // out-of-cwd (or any truncated) diff to full fidelity: the in-memory event
  // store caps strings at ~4 KB and collapses `edits` arrays >20, so this is
  // REQUIRED for correctness on large Writes / Edits, not merely an optimization.
  // The sessionFile is resolved via sessionManager (set at session creation),
  // never constructed from the sessionId string. Miss → 404, reads nothing else.
  // See change: opt-in-out-of-cwd-session-diffs.
  fastify.get<{ Params: { sessionId: string; toolCallId: string } }>(
    "/api/session-change/:sessionId/:toolCallId",
    { preHandler: networkGuard },
    async (request, reply) => {
      const { sessionId, toolCallId } = request.params;
      const session = sessionManager.get(sessionId);
      if (!session?.sessionFile) {
        reply.code(404);
        return { success: false, error: "session not found" } satisfies ApiResponse;
      }
      if (!gateHttpSession(reply, active(), principalOf(request), session.principalOwner)) {
        return { success: false, error: "session not found" } satisfies ApiResponse;
      }
      const payload = (await lookupInTranscript(sessionId, session.sessionFile, {
        kind: "tool-call",
        id: toolCallId,
      })) as ReturnType<typeof findSessionToolCallPayload>;
      if (!payload) {
        reply.code(404);
        return { success: false, error: "tool call not found" } satisfies ApiResponse;
      }
      return { success: true, data: payload } satisfies ApiResponse;
    },
  );

  // Full custom-entry payload from the on-disk JSONL, addressed by
  // (sessionId, entryId) — NEVER by filesystem path. Mirrors
  // `/api/session-change`: the in-memory store truncates strings and collapses
  // arrays at INGEST, so an untruncated payload must come from the durable
  // transcript. The sessionFile is resolved via sessionManager, never built
  // from `sessionId`. A not-yet-flushed entry (or one outside the active
  // leaf→root branch) is a NORMAL 404 miss, not an error — a later request
  // succeeds once the flush occurs.
  // See change: add-custom-entry-renderer-slot (design D5).
  fastify.get<{ Params: { sessionId: string; entryId: string } }>(
    "/api/sessions/:sessionId/entry/:entryId",
    { preHandler: networkGuard },
    async (request, reply) => {
      const { sessionId, entryId } = request.params;
      const session = sessionManager.get(sessionId);
      if (!session?.sessionFile) {
        reply.code(404);
        return { success: false, error: "session not found" } satisfies ApiResponse;
      }
      // Owner gate, same as `/api/session-change`: before any id check or file
      // read. See change: add-designed-subagent-cards (design D9).
      if (!gateHttpSession(reply, active(), principalOf(request), session.principalOwner)) {
        return { success: false, error: "session not found" } satisfies ApiResponse;
      }
      // Reject traversal-shaped ids up front (defense-in-depth, spec X8): the
      // lookup is equality-only, but the contract forbids separators/parent
      // segments outright, so no persisted id can lease a traversal-shaped
      // request — and no file is read for one.
      if (entryId.includes("/") || entryId.includes("\\") || entryId.includes("..")) {
        reply.code(404);
        return { success: false, error: "entry not found" } satisfies ApiResponse;
      }
      const entry = (await lookupInTranscript(sessionId, session.sessionFile, {
        kind: "custom-entry",
        id: entryId,
      })) as ReturnType<typeof findSessionCustomEntry>;
      if (!entry) {
        // Debug, never error: an unflushed/evicted/off-branch entry is expected.
        request.log.debug(
          { sessionId, entryId },
          "custom entry not found (unflushed, evicted, or off-branch)",
        );
        reply.code(404);
        return { success: false, error: "entry not found" } satisfies ApiResponse;
      }
      return {
        success: true,
        data: { customType: entry.customType, payload: entry.data },
      } satisfies ApiResponse;
    },
  );

  // Session file diff endpoint (localhost-only)
  fastify.get<{ Querystring: { sessionId?: string } }>(
    "/api/session-diff",
    { preHandler: networkGuard },
    async (request, reply) => {
      const { sessionId } = request.query;
      if (!sessionId) {
        return { success: false, error: "sessionId required" } satisfies ApiResponse;
      }
      const session = sessionManager.get(sessionId);
      if (!session) {
        return { success: false, error: "session not found" } satisfies ApiResponse;
      }
      if (!gateHttpSession(reply, active(), principalOf(request), session.principalOwner)) {
        return { success: false, error: "session not found" } satisfies ApiResponse;
      }
      // Source the tool-call events from the durable transcript for local
      // sessions (store fallback when it is missing/empty; remote sessions
      // stay store-sourced). `sourceKey` is the event-source cache signature;
      // `load()` runs INSIDE the cache compute, so a cache hit never parses a
      // transcript. See change: fix-session-diff-durable-source.
      const { sourceKey, load } = await resolveDiffSource(session, eventStore, {
        pool: loadWorkerPool?.() ?? null,
        maxStringSize,
      });
      const result = await buildSessionDiffCached(sessionId, load, session.cwd, sessionDiffCache, {
        sourceKey,
        ended: session.status === "ended",
      });
      return {
        success: true,
        data: {
          files: result.files,
          otherChanges: result.otherChanges,
          isGitRepo: result.isGitRepo,
          vcsKind: result.vcsKind,
          diffBase: result.diffBase,
          baseLabel: result.baseLabel,
          totalAdditions: result.totalAdditions,
          totalDeletions: result.totalDeletions,
        },
      } satisfies ApiResponse;
    },
  );

  // The retained transcript of a REMOTE-origin session (D12 read half).
  //
  // Addressed by the route parameter alone. Any path-bearing query field is a
  // refusal, not a sanitisation target — the same rule, from the same module,
  // that the bridge applies to an inbound `transcript_request`.
  // See change: serve-retained-remote-transcripts (tasks 1.1, 1.2, 1.3).
  // `networkGuard`d like every other content-bearing session read in this file
  // (`session-file`, `session-change`, `session-diff`, `tool-result`). The
  // browser does not need this route — it gets retained history through
  // subscribe-time hydration over the authenticated WebSocket — so the route's
  // consumers are local, and a full-fidelity transcript is not a thing to hand
  // to any client that can merely reach the port.
  fastify.get<{ Params: { sessionId: string }; Querystring: Record<string, unknown> }>(
    "/api/sessions/:sessionId/retained-transcript",
    { preHandler: networkGuard },
    async (request, reply) => {
      const { sessionId } = request.params;
      // SHAPE first, and BEFORE the session lookup. Answering a path-bearing
      // probe 404 for an unknown id and 400 for a known one would difference
      // two refusals into exactly the oracle the guard's ordering exists to
      // deny — the check has to run before anything observes the subject.
      const shape = decideRetainedRead({
        sessionId,
        query: request.query ?? {},
        // Not yet resolved; the origin arm is re-decided below once it is. This
        // call is here for its shape half only, and `remote` is the value that
        // lets the shape half be the only thing that can refuse.
        origin: { local: false },
      });
      if (!shape.allow) {
        reply.code(400);
        return { success: false, error: shape.reason } satisfies ApiResponse;
      }
      // Archived sessions are non-resident, so `sessionManager.get` misses —
      // and an archived remote session is exactly the case where the retained
      // copy is the ONLY copy, its origin host being long gone. Resolve origin
      // the same way cold hydration does. See change:
      // serve-retained-remote-transcripts.
      const session = sessionManager.get(sessionId);
      const archived = sessionArchive?.getById(sessionId);
      if (!session && !archived) {
        reply.code(404);
        return { success: false, error: "session not found" } satisfies ApiResponse;
      }
      // §8.1: owner gate (live or archived owner).
      if (!gateHttpSession(reply, active(), principalOf(request), session?.principalOwner ?? archived?.principalOwner)) {
        return { success: false, error: "session not found" } satisfies ApiResponse;
      }
      const verdict = decideRetainedRead({
        sessionId,
        query: request.query ?? {},
        origin: originOf(session ?? { originDeviceId: archived?.originDeviceId }),
      });
      if (!verdict.allow) {
        // A legitimate shape aimed at a subject this route does not serve.
        reply.code(403);
        return { success: false, error: verdict.reason } satisfies ApiResponse;
      }
      if (!remoteTranscriptStore) {
        reply.code(503);
        return { success: false, error: "remote transcript retention is not enabled" } satisfies ApiResponse;
      }
      // `readRetainedState`, not the replaying read: this route returns the
      // verbatim entries, so synthesizing dashboard events here would parse a
      // transcript (up to a 44.1 MB observed maximum) to produce output that is
      // then discarded. See CodeRabbit #663, thread 5.
      const retained = await readRetainedState(remoteTranscriptStore, sessionId);
      // `state` rides alongside the entries rather than being inferred from
      // their emptiness: an empty COMPLETE transfer and a never-started one are
      // both zero entries and are not the same fact (task 1.2).
      return {
        success: true,
        data: { entries: retained.entries, state: retained.state },
      } satisfies ApiResponse;
    },
  );

  // Read a file within a session's cwd (localhost-only)
  fastify.get<{ Querystring: { sessionId?: string; path?: string } }>(
    "/api/session-file",
    { preHandler: networkGuard },
    async (request, reply) => {
      const { sessionId, path: filePath } = request.query;
      if (!sessionId || !filePath) {
        reply.code(400);
        return { success: false, error: "sessionId and path required" } satisfies ApiResponse;
      }
      const session = sessionManager.get(sessionId);
      if (!session) {
        reply.code(404);
        return { success: false, error: "session not found" } satisfies ApiResponse;
      }
      if (!gateHttpSession(reply, active(), principalOf(request), session.principalOwner)) {
        return { success: false, error: "session not found" } satisfies ApiResponse;
      }
      // A REMOTE session's `cwd` is a path on ANOTHER host. Confining to it
      // here is a check that does not travel: two machines with the same
      // username produce the same path, so this would happily serve an
      // unrelated local file as if it were the remote workspace's. Correctness
      // first, security second — and the origin comes from the credential the
      // bridge registered with, never from anything it claimed.
      // See change: add-pi-gateway-transport-identity (#E15, task 11.8).
      const origin = originOf(session);
      if (!origin.local) {
        reply.code(403);
        return {
          success: false,
          error: `session ${sessionId} was registered by remote device ${origin.deviceId ?? "unknown"}; its files are not on this host`,
        } satisfies ApiResponse;
      }
      // Resolve and ensure path is within cwd
      const absPath = isAbsolute(filePath) ? filePath : resolve(session.cwd, filePath);
      // Dashboard-state + pi-agent credential refusal (real path, both tiers) BEFORE the in-cwd shortcut:
      // a session cwd of `$HOME` contains `.pi/agent/auth.json` and `.pi/dashboard/local/token`.
      // See change: close-security-map-high-findings (D1, F1).
      if (await dashboardStateRefuses(absPath)) {
        reply.code(403);
        return { success: false, error: "path outside session directory" } satisfies ApiResponse;
      }
      // Always decided by the gate (no lexical in-cwd shortcut: an in-cwd link to an outside file must not
      // be served). A path grant admits here exactly as at the file-routes sites; the refusal string is
      // unchanged when no grant covers it. See change: close-local-listener-and-egress-gaps (D1).
      const sessionDecision = await evaluateContainment(absPath, [session.cwd], {
        site: "session-routes:session-file",
        hold: { request, reply },
        disclosure: canDiscloseAccessPosture(request),
        session: sessionId,
      });
      if (!containmentAllows(sessionDecision, absPath)) {
        reply.code(403);
        return { success: false, error: "path outside session directory", ...sessionDecision.remedy } as ApiResponse;
      }
      const viaGrant = sessionDecision.viaGrant;
      try {
        // A grant-admitted read is verified against the open handle (design D14,
        // task 2.8): without it a granted FIFO would block this read, and a path
        // swapped after the containment check would be served.
        const content = viaGrant
          ? await readFileVerifiedUtf8(sessionDecision.real, { decidedReal: sessionDecision.real })
          : await readFileStateChecked(sessionDecision.real, "utf-8", { decidedReal: sessionDecision.real });
        return { success: true, data: { content } } satisfies ApiResponse;
      } catch (err) {
        if (err instanceof VerifiedReadRefused || err instanceof DashboardStateRefused) {
          reply.code(403);
          return { success: false, error: "path outside session directory" } as ApiResponse;
        }
        reply.code(404);
        return { success: false, error: "file not found" } satisfies ApiResponse;
      }
    },
  );
}
