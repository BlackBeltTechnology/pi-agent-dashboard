/**
 * Shared fixtures for the stale-resolver route tests (`stale-summary`, `resolve-stale`, `resolver-tracking`,
 * `stats-resolver`): a Fastify app with the kb + stale routes mounted over a fake triage runner, a fake host
 * (spawn / send / event hooks / session list) and a recording logger.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import Fastify, { type FastifyInstance, type LightMyRequestResponse } from "fastify";
import { vi } from "vitest";
import { KbJobRegistry } from "../../job-registry.js";
import { mountKbRoutes } from "../../kb-routes.js";
import { createResolverTracker, type ResolverTracker } from "../../resolver-tracker.js";
import { mountStaleRoutes, type StaleRouteDeps } from "../../stale-routes.js";
import { createStaleSummaryService, type StaleSummaryService } from "../../stale-summary.js";
import type { TriageCounts } from "../../triage-core.js";
import type { TriageRunner } from "../../triage-runner.js";

const COUNTS_36: TriageCounts = { stale: 37, withDiff: 36, noBaseline: 1, agentsFiles: 14 };

function fakeRunner(counts: TriageCounts | (() => Promise<TriageCounts>) = COUNTS_36) {
  const run = vi.fn(async (_cwd: string) => (typeof counts === "function" ? counts() : counts));
  const runner: TriageRunner = { run, shutdown: async () => {}, liveCount: () => 0 };
  return { runner, run };
}

interface FakeSession {
  id: string;
  cwd: string;
  status: "active" | "idle" | "streaming" | "ended";
  pluginRefs?: Record<string, Record<string, unknown>>;
}

type ResolvedHandler = (sessionId: string, ref: Record<string, unknown>) => void;

export interface StaleAppOptions {
  known: string[];
  counts?: TriageCounts;
  runner?: TriageRunner;
  /** The `@fast` resolution: a `provider/id` string, `null` (unresolved) or `"absent"` (no roles service). */
  fast?: string | null | "absent";
  /** `true` / `false` / `null` (no probe) / `"reject"`. */
  subagents?: boolean | null | "reject";
  subagentLimit?: number;
  spawn?: StaleRouteDeps["spawnSession"];
  holdCwdDenial?: StaleRouteDeps["holdCwdDenial"];
}

export interface StaleApp {
  app: FastifyInstance;
  summary: StaleSummaryService;
  tracker: ResolverTracker;
  run: ReturnType<typeof fakeRunner>["run"];
  spawn: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
  onSettled: ReturnType<typeof vi.fn>;
  sessions: FakeSession[];
  connected: Set<string>;
  lines: string[];
  /** Fire the host's `onSessionResolved` for a session with this reservation. */
  resolve(sessionId: string, reservation: string): void;
  /** Fire a forwarded pi event (`agent_end`, `agent_settled`, …). */
  emit(sessionId: string, eventType: string): void;
  end(sessionId: string): void;
  /** A resolver session carrying `pluginRefs.kb.kbStaleResolver`, as the host would persist it. */
  addResolverSession(s: { id: string; cwd: string; status: FakeSession["status"]; connected?: boolean }): void;
  post(cwd: string): Promise<LightMyRequestResponse>;
  getSummary(cwd: string): Promise<LightMyRequestResponse>;
  getStats(cwd: string): Promise<LightMyRequestResponse>;
}

export function buildStaleApp(o: StaleAppOptions): StaleApp {
  const app = Fastify();
  const lines: string[] = [];
  const logger = {
    info: (m: string) => void lines.push(`info ${m}`),
    warn: (m: string) => void lines.push(`warn ${m}`),
    error: (m: string) => void lines.push(`error ${m}`),
  };
  const handlers = { resolved: [] as ResolvedHandler[], events: [] as Array<(id: string, ev: unknown) => void>, ended: [] as Array<(id: string) => void> };
  const sessions: FakeSession[] = [];
  const connected = new Set<string>();
  const { runner: fake, run } = fakeRunner(o.counts ?? COUNTS_36);
  const summary = createStaleSummaryService({ runner: o.runner ?? fake, logger });
  const send = vi.fn((_id: string, _text: string) => true);
  const onSettled = vi.fn((_cwd: string) => {});
  const tracker = createResolverTracker({
    pluginId: "kb",
    sessionManager: { listAll: () => sessions, isConnected: (id) => connected.has(id) },
    onSessionResolved: (h) => {
      handlers.resolved.push(h);
      return () => {};
    },
    onEvent: (h) => {
      handlers.events.push(h);
      return () => {};
    },
    onSessionEnded: (h) => {
      handlers.ended.push(h);
      return () => {};
    },
    sendToSession: send,
    logger,
    onSettled,
  });
  const spawn = vi.fn(o.spawn ?? (async () => ({ success: true })));
  const known = () => o.known;
  const fast = o.fast === undefined ? "anthropic/claude-haiku-5-5" : o.fast;
  mountKbRoutes(app, { knownCwds: known, registry: new KbJobRegistry(), staleSummary: summary, resolverTracker: tracker, logger });
  mountStaleRoutes(app, {
    knownCwds: known,
    holdCwdDenial: o.holdCwdDenial,
    summary,
    tracker,
    spawnSession: spawn as StaleRouteDeps["spawnSession"],
    getRoles: () =>
      fast === "absent"
        ? undefined
        : { resolve: () => (fast === null ? { unresolved: "@fast is not assigned" } : { provider: fast.split("/")[0], id: fast.split("/")[1] }) },
    isPiExtensionInstalled:
      o.subagents === null
        ? undefined
        : async () => {
            if (o.subagents === "reject") throw new Error("registry scan failed");
            return o.subagents ?? true;
          },
    readSubagentLimit: () => o.subagentLimit ?? 8,
    logger,
    skillDir: "/abs/skills/dox-resolve-stale",
  });
  const q = (cwd: string) => encodeURIComponent(cwd);
  return {
    app,
    summary,
    tracker,
    run,
    spawn,
    send,
    onSettled,
    sessions,
    connected,
    lines,
    resolve: (sessionId, reservation) => {
      for (const h of handlers.resolved) h(sessionId, { kbStaleResolver: { reservation } });
    },
    emit: (sessionId, eventType) => {
      for (const h of handlers.events) h(sessionId, { eventType, timestamp: Date.now(), data: {} });
    },
    end: (sessionId) => {
      for (const h of handlers.ended) h(sessionId);
    },
    addResolverSession: ({ id, cwd, status, connected: isConnected = true }) => {
      sessions.push({ id, cwd, status, pluginRefs: { kb: { kbStaleResolver: { reservation: "r-persisted" } } } });
      if (isConnected) connected.add(id);
    },
    post: (cwd) => app.inject({ method: "POST", url: `/api/kb/resolve-stale?cwd=${q(cwd)}` }),
    getSummary: (cwd) => app.inject({ method: "GET", url: `/api/kb/stale-summary?cwd=${q(cwd)}` }),
    getStats: (cwd) => app.inject({ method: "GET", url: `/api/kb/stats?cwd=${q(cwd)}` }),
  };
}
