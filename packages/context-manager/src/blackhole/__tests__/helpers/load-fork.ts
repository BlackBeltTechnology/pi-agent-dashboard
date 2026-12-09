// Part of the pi-blackhole fork; not upstream code.
/**
 * Group-4 test rig: loads the kernel (flag on, via `useKernelEnv`) and the compaction half of the
 * fork into a real `AgentSession`, the way `src/blackhole/index.ts` binds it (design B3): every
 * `pi.on` of the fork's modules becomes a chassis consumer (`owner: "blackhole"`) through a shim
 * `pi`. The compaction consumer is registered first with the lowest order (design B4).
 *
 * Also records what the fork returned at each boundary hook and what pi emitted
 * (`probe`), so a contract test observes both sides.
 */

import { calculateContextTokens } from "@earendil-works/pi-coding-agent";
import { vi } from "vitest";
import { fauxAssistantMessage, fauxToolCall, type Harness, startHarness } from "../../../__tests__/helpers/agent-session.js";
import { type ChassisHook, registerConsumer, unregisterConsumers } from "../../../chassis.js";
import { createKernel } from "../../../extension.js";
import { REGISTRY_KEY } from "../../../registry.js";
import { registerBeforeCompactHook } from "../../hooks/before-compact.js";
import { registerCompactFailedHook } from "../../hooks/compact-failed.js";
import { registerCompactionContextHook } from "../../hooks/compaction-context.js";
import { registerPreCompactionOutput } from "../../hooks/cosmetic-output.js";
import { registerCompactionTrigger } from "../../om/compaction-trigger.js";
import { registerConsolidationTrigger } from "../../om/consolidation.js";
import { Runtime } from "../../om/runtime.js";

export const FORK_OWNER = "blackhole";

/** One boundary call the fork's compaction consumer handled. */
export interface BoundaryCall {
  hook: "turn_end" | "agent_before_settle";
  event: Record<string, any>;
  result: Record<string, any> | undefined;
  /** The branch (copy) the consumer saw, and the session model. */
  branch: any[];
  model: any;
}

/** One `context` consumer call: pi's messages in, the fork's messages out (undefined = unchanged). */
export interface ContextCall {
  messages: any[];
  result: any[] | undefined;
  branch: any[];
}

export interface Probe {
  /** The session's `ctx.sessionManager` (read-only), set at `session_start`. */
  sessionManager?: any;
  /** pi events seen by a plain (non-chassis) listener, in order. */
  events: { name: string; event: any; /** `compaction` entries on the branch when the event fired */ compactions: number }[];
  /** What the fork's compaction consumer returned at each boundary. */
  boundary: BoundaryCall[];
  /** The fork's `context` consumer calls. */
  context: ContextCall[];
  /** Entry ids at the time of each pi event (for ordering assertions). */
  notifications: { message: string; type?: string }[];
}

export interface ForkRig {
  /** Extension factories to hand to `startHarness` (kernel, fork, probe). */
  factories: ((pi: never) => void)[];
  runtime: Runtime;
  probe: Probe;
}

type PiLike = Record<string | symbol, any>;

/** `pi` whose `on` registers a chassis consumer of `FORK_OWNER` at `order`; every other member is pi's. */
function shim(pi: PiLike, order: number, wrap?: (hook: ChassisHook, handler: (e: any, c: any) => unknown) => (e: any, c: any) => unknown): PiLike {
  return new Proxy(pi, {
    get(target, prop) {
      if (prop === "on") {
        return (hook: ChassisHook, handler: (e: any, c: any) => unknown) => {
          registerConsumer({ hook, owner: FORK_OWNER, order, handler: wrap ? wrap(hook, handler) : handler });
          return () => {};
        };
      }
      const value = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

export interface ForkRigOptions {
  /** Directory the kernel resolves its flag for at load (default `process.cwd()`; the flag comes from `PI_CONTEXT_MANAGER=1`). */
  loadCwd?: string;
  /** Also register the OM consolidation trigger (observer/reflector/dropper launches, subagent detection at `session_start`). */
  consolidation?: boolean;
}

export function forkRig(options: ForkRigOptions = {}): ForkRig {
  const runtime = new Runtime();
  const probe: Probe = { events: [], boundary: [], context: [], notifications: [] };
  const kernel = createKernel({ loadCwd: options.loadCwd });

  const fork = (pi: PiLike): void => {
    unregisterConsumers(FORK_OWNER);
    const record = (hook: ChassisHook, handler: (e: any, c: any) => unknown) => async (event: any, ctx: any) => {
      const result = (await handler(event, ctx)) as Record<string, any> | undefined;
      if (hook === "turn_end" || hook === "agent_before_settle") {
        probe.boundary.push({ hook, event, result, branch: [...ctx.sessionManager.getBranch()], model: ctx.model });
      }
      return result;
    };
    // The compaction consumer first, at the lowest order (design B4).
    registerCompactionTrigger(shim(pi, -100, record) as never, runtime);
    const rest = shim(pi, 0);
    registerBeforeCompactHook(rest as never, runtime);
    registerCompactFailedHook(rest as never, runtime);
    registerCompactionContextHook(
      shim(pi, 0, (hook, handler) => async (event: any, ctx: any) => {
        const result = (await handler(event, ctx)) as { messages?: any[] } | undefined;
        if (hook === "context") probe.context.push({ messages: event.messages, result: result?.messages, branch: [...ctx.sessionManager.getBranch()] });
        return result;
      }) as never,
      runtime,
    );
    registerPreCompactionOutput(rest as never, runtime);
    if (options.consolidation) registerConsolidationTrigger(rest as never, runtime);
  };

  // A plain listener (not a chassis consumer): what pi emitted, and the session manager.
  const observe = (pi: PiLike): void => {
    for (const name of ["session_start", "agent_start", "turn_start", "turn_end", "agent_end", "agent_before_settle", "agent_settled", "session_compact", "session_before_compact", "session_compact_failed"]) {
      pi.on(name, (event: any, ctx: any) => {
        probe.sessionManager ??= ctx?.sessionManager;
        let compactions = 0;
        try {
          compactions = ctx.sessionManager.getBranch().filter((e: any) => e.type === "compaction").length;
        } catch {
          /* no session yet */
        }
        probe.events.push({ name, event, compactions });
      });
    }
  };

  return { factories: [kernel as never, fork as never, observe as never, ...(PAD_CHARS > 0 ? [padSystemPrompt as never] : [])], runtime, probe };
}

/**
 * Local-only perturbation to prove the contract tests are environment independent: with
 * `PI_CM_TEST_PAD_CHARS=<n>` set, every rig session's system prompt grows by `n` chars (~n/4 tokens), the way a
 * different CI system prompt / tool list / cwd would. Unset (the default) it is a no-op.
 */
const PAD_CHARS = Number(process.env.PI_CM_TEST_PAD_CHARS ?? 0) || 0;
const padSystemPrompt = (pi: PiLike): void => {
  pi.on("before_agent_start", (event: { systemPrompt: string }) => ({ systemPrompt: `${event.systemPrompt}\n\n${"padding ".repeat(Math.ceil(PAD_CHARS / 8))}` }));
};

/** Branch entries of the probed session (all entries of the current branch). */
export const branchOf = (probe: Probe): any[] => probe.sessionManager.getBranch();

/** `compaction` entries on the branch. */
export const compactionsOf = (probe: Probe): any[] => branchOf(probe).filter((e) => e.type === "compaction");

/** pi event names seen, in order. */
export const eventNames = (probe: Probe): string[] => probe.events.map((e) => e.name);

/** The fork's project config file (`<cwd>/.pi/pi-blackhole-config.json`) as a harness `projectFiles` entry. */
export const forkConfig = (config: Record<string, unknown>): Record<string, string> => ({
  ".pi/pi-blackhole-config.json": JSON.stringify(config),
});

/** A faux model turn that calls `bash` once (a tool turn: its results make the run continue). */
export const toolTurn = (id: string, command = "echo boundary"): unknown =>
  fauxAssistantMessage([fauxToolCall("bash", { command }, { id })], { stopReason: "toolUse" });

/** A faux model turn that ends the run with assistant text. */
export const textTurn = (text: string): unknown => fauxAssistantMessage(text);

/** A user prompt of about `tokens` tokens (4 chars each), so a run's growth crosses a small `compactAfterTokens`. */
export const bigPrompt = (label: string, tokens = 60): string => `${label}: ${"lorem ipsum dolor ".repeat(Math.ceil((tokens * 4) / 18))}`.trim();

/** A `bash` command printing ~1,000 tokens (4,000 chars): a tool turn that grows the context a lot. */
export const BIG_OUTPUT = "head -c 4000 /dev/zero | tr '\\0' x";

/** pi settings making the tiny test sessions compactable (nothing is "recent" beyond ~1 token). */
export const TINY_KEEP = { compaction: { keepRecentTokens: 1 } };

export interface StartForkOptions {
  /** `useKernelEnv().loadDir`. */
  loadCwd: string;
  /** The fork's config file content (`memory: false` and `compaction: "auto"` unless given). */
  config: Record<string, unknown>;
  script: unknown[];
  /** Default true (a persisted session). */
  persist?: boolean;
  /** pi settings; default `TINY_KEEP`. */
  settings?: Record<string, unknown>;
  consolidation?: boolean;
  /** Extra extension factories loaded after the fork (e.g. a second boundary handler). */
  extra?: ((pi: never) => void)[];
  notify?: (message: string, type?: string) => void;
  onError?: (error: { extensionPath: string; event: string; error: string }) => void;
  projectFiles?: Record<string, string>;
}

/** Kernel + the compaction half of the fork in a real `AgentSession`; `compact` spies on `session.compact` (what `ctx.compact()` calls). */
export async function startFork(opts: StartForkOptions): Promise<ForkRig & { h: Harness; compact: ReturnType<typeof vi.spyOn> }> {
  const rig = forkRig({ loadCwd: opts.loadCwd, consolidation: opts.consolidation });
  const h = await startHarness({
    extensionFactories: [...rig.factories, ...(opts.extra ?? [])],
    script: opts.script,
    persist: opts.persist ?? true,
    settings: opts.settings ?? TINY_KEEP,
    projectFiles: { ...forkConfig({ memory: false, compaction: "auto", ...opts.config }), ...(opts.projectFiles ?? {}) },
    ...(opts.notify ? { notify: opts.notify } : {}),
    ...(opts.onError ? { onError: opts.onError } : {}),
  });
  const compact = vi.spyOn(h.session as unknown as { compact: () => Promise<unknown> }, "compact");
  return { ...rig, h, compact };
}

/** `compactAfterTokens` for "`delta` tokens above this environment's empty-session baseline" (see `measureBaseline`). Call before `startFork`. */
export const baselinePlus = async (loadCwd: string, delta: number): Promise<number> => (await measureBaseline(loadCwd)) + delta;

let baselineTokens: Promise<number> | undefined;

/**
 * The faux model's reported context tokens for an (almost) empty session: system prompt + tool schemas + kernel
 * injection of THIS environment, plus one short prompt and one 1-token answer. Read the way the fork's threshold check
 * reads it (`calculateContextTokens` of the last assistant message's usage). Contract tests express every
 * `compactAfterTokens` as `baseline + delta`, because the baseline differs between machines (CI vs. local) while the
 * increments (a `BIG_OUTPUT` turn ~ +1,000, ...) do not. Call it before `startFork`: it runs a throwaway rig and
 * resets the chassis registry afterwards. Cached per file.
 */
export function measureBaseline(loadCwd: string): Promise<number> {
  baselineTokens ??= (async () => {
    const t = await startFork({ loadCwd, config: { compactAfterTokens: 10_000_000, midRunCompaction: "off" }, script: [textTurn("ok")], persist: false });
    try {
      await t.h.run("start the task");
      const assistant = branchOf(t.probe).filter((e) => e.type === "message" && e.message.role === "assistant").at(-1);
      return calculateContextTokens(assistant.message.usage);
    } finally {
      t.h.cleanup();
      delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
    }
  })();
  return baselineTokens;
}
