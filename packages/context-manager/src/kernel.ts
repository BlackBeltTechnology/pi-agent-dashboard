// Context manager kernel (loaded by `extension.ts` only when the kernel flag is on; tests import `createKernel` from here). Flag off at load → registers
// nothing. Flag on → the hook chassis (chassis.ts): one `pi.on` per
// `CHASSIS_HOOKS`, each first computing/advancing the per-session state
// (state.ts), then dispatching consumers only while `active`. The registry holds the
// providers; `before_agent_start` runs the injection owner (injection.ts) while `active`.
// `/context status` (status.ts); `/context <name> [args]` dispatches to the subcommand a consumer
// registered (extension-points.ts) while `active`, and prints the state otherwise.
// With `options.blackhole` (the default export) the flag-on load also imports the blackhole fork lazily
// (`./blackhole/index.js`: nothing of it is loaded while the flag is off) and registers it as chassis
// consumers, the consumer tool `recall` and `/context` subcommands; the kernel's own `session_start`
// handler attaches each session to its fork instance (blackhole/bind.ts).
// See change: context-manager-kernel (tasks 3.6, 5.6, 7.9, 8.5, 11.2, 13.11); context-manager-blackhole-fork (tasks 2.10, 5.9).
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { bindConsumers, type ChassisGate, type ChassisHook, type OwnHandlers, registerChassis } from "./chassis.js";
import { resolveEnabled } from "./config.js";
import { getSubcommand, type SubcommandContext, subcommandNames } from "./extension-points.js";
import { createInjection, injectLate } from "./injection.js";
import { installRegistry } from "./registry.js";
import { lessonsOnShutdown, lessonsOnToolResult } from "./scopes.js";
import { createSkillsBodies, SKILLS_HOOKS, type SkillsCtx, type SkillsHook } from "./skills/bodies.js";
import { type ActivationState, createKernelState, getSessionState, type KernelCtx, type KernelPi, ownsTool, resolveState } from "./state.js";
import { statusReport } from "./status.js";

const FORK_ENTRY = "./blackhole/index.js";
/** What the kernel needs from `./blackhole/index.ts`: the factory returns the handle that attaches sessions (bind.ts `ForkHandle`). */
interface ForkModule {
  default(pi: ExtensionAPI): Promise<{ attach(sessionManager: object): void }> | { attach(sessionManager: object): void };
}

export interface KernelOptions {
  /** Directory the flag is resolved for at load; default `process.cwd()`. */
  loadCwd?: string;
  /** Also load the blackhole fork when the flag is on (the shipped entry does; kernel tests do not). */
  blackhole?: boolean;
}

/** `/context <sub> [args]` for a consumer's subcommand: usage when unknown, the state line unless `active`, else the handler (a throw is reported, not rethrown). */
async function runSubcommand(sub: string, args: string, ctx: SubcommandContext, state: () => ActivationState): Promise<void> {
  const { ui } = ctx as unknown as KernelCtx; // call `ui.notify` as a method: pi's `ui` may use `this`
  const handler = getSubcommand(sub);
  if (!handler) return ui.notify(`usage: /context ${subcommandNames().join("|")}`, "warning");
  const current = state();
  if (current !== "active") return ui.notify(`[context-manager] state: ${current}; /context ${sub} does nothing`, "info");
  try {
    await handler(args, ctx);
  } catch (err) {
    ui.notify(`[context-manager] /context ${sub} failed: ${err instanceof Error ? err.message : String(err)}`, "error");
  }
}

export function createKernel(options: KernelOptions = {}): (pi: ExtensionAPI) => void | Promise<void> {
  return (pi) => {
    if (!resolveEnabled(options.loadCwd ?? process.cwd())) return;
    const kernel = createKernelState(pi as unknown as KernelPi);
    const registry = installRegistry({
      resolveState,
      bindConsumers,
      ownsTool,
      injectLate: (ctx, event, owner) => (getSessionState(ctx.sessionManager) === "active" ? injectLate(event, ctx, owner) : undefined),
    });
    const gate: ChassisGate = (hook, event, ctx) => {
      switch (hook) {
        case "session_start":
          return kernel.start(ctx) === "active";
        case "before_agent_start":
          return kernel.resolveState(ctx, event.systemPromptOptions as object) === "active";
        case "turn_start":
          return kernel.resolveState(ctx, event) === "active";
        case "session_shutdown":
          return getSessionState(ctx.sessionManager) === "active";
        default:
          return kernel.resolveState(ctx) === "active";
      }
    };
    let fork: { attach(sessionManager: object): void } | undefined;
    const own: OwnHandlers = {
      ...(options.blackhole ? { session_start: ((_event: unknown, ctx: KernelCtx) => void fork?.attach(ctx.sessionManager)) as never } : {}),
      before_agent_start: createInjection() as never,
      tool_result: lessonsOnToolResult as never, // lessons write consumer (K6.1); returns nothing
      session_shutdown: lessonsOnShutdown as never, // release + bounded close of lessons.db (K6.2)
    };
    const onShutdown = async (sm: object): Promise<void> => {
      const active = getSessionState(sm) === "active"; // an active session's own handler already ran
      registry.slots.delete(sm);
      // A session that became refused (or never was active) may still hold lessons work and a worker handle: release it too (idempotent).
      if (!active) await lessonsOnShutdown({}, { sessionManager: sm } as KernelCtx);
    };
    // Skills bodies: after the gate and the kernel's own handler, outside the gate, with the session's kernel state.
    // Always created: every body gates on the SESSION's own settings, so a load-cwd `skills.enabled: false` cannot
    // switch the feature off for sessions in other cwds whose config resolves on (the kernel is loaded here).
    const skills = createSkillsBodies(pi, options.loadCwd ?? process.cwd());
    const after = skills
      ? (hook: ChassisHook, event: Record<string, unknown>, ctx: KernelCtx) => {
          if (!(SKILLS_HOOKS as readonly string[]).includes(hook)) return undefined;
          return skills[hook as SkillsHook]?.(event, ctx as unknown as SkillsCtx, getSessionState(ctx.sessionManager) ?? "disabled");
        }
      : undefined;
    registerChassis(pi as unknown as Parameters<typeof registerChassis>[0], gate, onShutdown, own, after);
    pi.registerCommand("context", {
      description: "Context manager: `/context status`, `/context <subcommand>`",
      handler: async (args: string, ctx) => {
        const kctx = ctx as unknown as KernelCtx;
        const trimmed = args.trim();
        const sub = trimmed.split(/\s+/)[0] ?? "";
        if (sub === "" || sub === "status") return void kctx.ui.notify(await statusReport(kctx, kernel.resolveState(kctx), Object.keys(own) as ChassisHook[]), "info");
        await runSubcommand(sub, trimmed.slice(sub.length).trim(), ctx, () => kernel.resolveState(kctx));
      },
    });
    if (!options.blackhole) return;
    // Fail-open: a fork that cannot load leaves the kernel running (nothing of the fork is registered before `publish()`).
    // The specifier is a variable on purpose: `kb-extension`'s tests import this file into the root type-check
    // program, where `packages/extension/src/pi-env.d.ts` shadows pi's types and the fork (written against pi's
    // real exports) cannot be checked. The fork is type-checked by `tsconfig.check.json` (`npm run lint`).
    return import(/* @vite-ignore */ FORK_ENTRY)
      .then(async (m: ForkModule) => {
        fork = await m.default(pi);
      })
      .catch((err: unknown) => {
        console.warn(`[context-manager] blackhole fork not loaded: ${err instanceof Error ? err.message : String(err)}`);
      });
  };
}
