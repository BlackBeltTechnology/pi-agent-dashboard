/**
 * Harnesses for the path-gate handler suites. `make`/`AGENT` — the agent-dir read carve-out harness (shared by
 * `handler-carveout.test.ts` and its budget sibling); `harness`/`tick` — the general handler harness with fake
 * timers; `dyn`/`denied` — `harness` plus a scripted YOLO verdict (shared by `handler.test.ts` and
 * `handler.budget.test.ts`).
 *
 * See change: migrate-budget-assertions (B-ext-20..B-ext-25).
 */
import nodePath from "node:path";
import { vi } from "vitest";
import { createPathGateHandler, type GatePrompter, type PathGateDeps } from "../../handler.js";
import type { ResolveEnv } from "../../resolve.js";
import { Suppression } from "../../suppression.js";

const CARVEOUT_DIRS = ["/", "/w", "/w/repo", "/w/other", "/h", "/h/.pi", "/h/.pi/agent", "/srv", "/srv/pi-agent"];
const carveoutEnv: ResolveEnv = {
  path: nodePath.posix,
  platform: "linux",
  homeDir: "/h",
  realpathSync: (p) => {
    if (CARVEOUT_DIRS.includes(p)) return p;
    throw new Error("ENOENT");
  },
  exists: () => false,
  isDirectory: () => false,
};
export const AGENT = "/h/.pi/agent";
const OWN = `${AGENT}/sessions/--w-repo--`;

export function make(over: Partial<PathGateDeps> = {}, answers: Array<string | undefined> = ["Allow once"], hasUI = true) {
  const t = 0;
  const selects: Array<{ options: string[]; metadata: Record<string, unknown> }> = [];
  const logs: string[] = [];
  const isUngrantable = vi.fn((s: string) => s === "/h" || s.startsWith("/h/.pi"));
  const requestGrant = vi.fn(async () => ({ ok: true }));
  const prompter: GatePrompter = {
    select: async (a) => (selects.push(a), answers.shift()),
    confirm: async () => true,
    cancel: () => {},
  };
  const deps: PathGateDeps = {
    getConfig: () => ({ enabled: true, timeoutSeconds: 120 }),
    getRoots: async (grants) => ({
      workspace: ["/w/repo"],
      readOnly: [AGENT],
      readWrite: [OWN],
      grants,
      askRead: { agentDirs: [AGENT, "/srv/pi-agent"], ownSessionDirs: [OWN] },
    }),
    getGrants: () => [],
    getSensitiveDirs: () => ["/h/.ssh", "/h/.pi"],
    isUngrantable,
    prompter,
    grantStoreMatch: () => true,
    requestGrant,
    log: (l) => logs.push(l),
    sessionId: () => "S1",
    env: carveoutEnv,
    now: () => t,
    setTimer: (fn, ms) => ({ at: t + ms, fn }),
    clearTimer: () => {},
    newId: () => "p1",
    suppression: new Suppression(() => t),
    ...over,
  };
  const handler = createPathGateHandler(deps);
  const ctx = { hasUI, cwd: "/w/repo" };
  const call = (tool: string, path: string) => handler({ toolName: tool, toolCallId: "tc", input: { path } }, ctx as never);
  return { call, selects, logs, isUngrantable, requestGrant, deps };
}

const harnessEnv: ResolveEnv = {
  path: nodePath.posix,
  platform: "linux",
  homeDir: "/h",
  realpathSync: (p) => {
    if (["/", "/w", "/w/repo", "/w/other", "/w/other/docs", "/h", "/h/.ssh", "/etc"].includes(p)) return p;
    throw new Error("ENOENT");
  },
  exists: () => false,
  isDirectory: () => false,
};

export type Answer = string | undefined | "hang";

export function harness(opts: {
  answers?: Answer[];
  confirms?: Array<boolean | "hang">;
  cfg?: { enabled: boolean; timeoutSeconds: number };
  storeMatch?: boolean;
  grant?: PathGateDeps["requestGrant"];
  hasUI?: boolean;
  cwd?: () => string;
  env?: ResolveEnv;
  roots?: string[];
} = {}) {
  let t = 0;
  const timers: Array<{ at: number; fn: () => void; done: boolean }> = [];
  const advance = (ms: number) => {
    t += ms;
    for (const x of timers) if (!x.done && x.at <= t) { x.done = true; x.fn(); }
  };
  const answers = [...(opts.answers ?? [])];
  const confirms = [...(opts.confirms ?? [])];
  const cancelled: string[] = [];
  const pendingResolvers = new Map<string, (v: undefined | boolean) => void>();
  const selects: Array<{ id: string; title?: string; options: string[]; metadata: Record<string, unknown> }> = [];
  const confirmCalls: Array<{ id: string; metadata: Record<string, unknown> }> = [];
  const prompter: GatePrompter = {
    select: (a) => {
      selects.push(a);
      const next = answers.shift();
      if (next === "hang") return new Promise((res) => pendingResolvers.set(a.id, res as never));
      return Promise.resolve(next);
    },
    confirm: (a) => {
      confirmCalls.push(a);
      const next = confirms.shift();
      if (next === "hang") return new Promise((res) => pendingResolvers.set(a.id, res as never));
      return Promise.resolve(next === true);
    },
    cancel: (id) => {
      cancelled.push(id);
      pendingResolvers.get(id)?.(undefined);
    },
  };
  const logs: string[] = [];
  const notifications: string[] = [];
  const grantCalls: unknown[] = [];
  const counters = { inRoot: 0, asked: 0, blocked: 0 };
  let n = 0;
  const deps: PathGateDeps = {
    getConfig: () => opts.cfg ?? { enabled: true, timeoutSeconds: 120 },
    getRoots: async (grants) => ({ workspace: opts.roots ?? ["/w/repo"], readOnly: [], readWrite: [], grants }),
    getGrants: () => [],
    getSensitiveDirs: () => ["/h/.ssh", "/h/.pi"],
    isUngrantable: (s) => s === "/h" || s.startsWith("/h/.ssh"),
    prompter,
    grantStoreMatch: () => opts.storeMatch ?? true,
    requestGrant: opts.grant ?? (async (r) => { grantCalls.push(r); return { ok: true }; }),
    notify: (m) => notifications.push(m),
    log: (l) => logs.push(l),
    counters,
    sessionId: () => "S1",
    env: opts.env ?? harnessEnv,
    now: () => t,
    setTimer: (fn, ms) => { const x = { at: t + ms, fn, done: false }; timers.push(x); return x; },
    clearTimer: (h) => { (h as { done: boolean }).done = true; },
    newId: () => `p${++n}`,
    suppression: new Suppression(() => t),
  };
  const handler = createPathGateHandler(deps);
  const ctx = {
    hasUI: opts.hasUI ?? true,
    get cwd() { return opts.cwd ? opts.cwd() : "/w/repo"; },
  };
  const call = (toolName: string, path: string, extra: Record<string, unknown> = {}) =>
    handler({ toolName, toolCallId: "tc1", input: { path, ...extra } }, ctx as never);
  return { call, advance, selects, confirmCalls, cancelled, logs, notifications, grantCalls, counters, deps, tick: () => t };
}

export const tick = () => new Promise((r) => setTimeout(r, 0));

type DynVerdict = "auto-allow" | "refused" | "decline" | "throw" | "never";
export function dyn(opts: Parameters<typeof harness>[0] = {}) {
  const h = harness(opts);
  const state = { verdict: "decline" as DynVerdict, supported: true };
  const asks: unknown[] = [];
  const reports: unknown[] = [];
  h.deps.yoloSupported = () => state.supported;
  h.deps.yoloDecide = (r) => {
    asks.push(r);
    if (state.verdict === "throw") return Promise.reject(new Error("link down"));
    if (state.verdict === "never") return new Promise(() => {});
    return Promise.resolve(state.verdict);
  };
  h.deps.reportRefusal = (r) => void reports.push(r);
  return { ...h, state, asks, reports };
}
export const denied = (h: ReturnType<typeof dyn>, path = "/w/other/a.txt") => h.call("read", path);
