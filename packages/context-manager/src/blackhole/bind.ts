// Part of the pi-blackhole fork; not upstream code.
/**
 * Binds the forked pi-blackhole registration to the context-manager kernel (design B3).
 *
 * Upstream's `register*` functions take a `pi` and call `pi.on` / `pi.registerTool` /
 * `pi.registerCommand`. The fork hands them a shim `pi` (`Object.create(pi)`: everything
 * else, e.g. `registerFlag`, `getFlag`, `appendEntry`, `sendMessage`, `getSettings`,
 * delegates to the real one) that only COLLECTS what is registered. `publish()` then
 * hands the kernel:
 *   - every hook body as a chassis consumer (`registerConsumer`, owner `blackhole`), so a
 *     body runs only in an `active` session and never registers a `pi.on` of its own;
 *   - the `recall` tool through the kernel's tool lifecycle (`registerTool`);
 *   - every `pi.registerCommand("context <sub>", …)` as the `/context <sub>` subcommand.
 *
 * Chassis consumers, tools and subcommands are process-wide, but pi creates one factory
 * instance (one `Runtime`) per session runtime, and a process may host several (dashboard
 * subagents run in-process). The kernel therefore calls `attach(sessionManager)` from
 * its own `session_start` handler (before any consumer is dispatched), and the registered
 * routers look the instance up by `ctx.sessionManager`; a session that never attached
 * (no `session_start`) falls back to the latest published instance.
 *
 * Consumer order: registration order, except that the compaction trigger's boundary
 * hooks (`turn_end`, `agent_before_settle`) run first (`BOUNDARY_FIRST`), as design B4
 * requires of the only consumer that adds a compaction draft.
 */
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { CHASSIS_HOOKS, type ChassisHook, registerConsumer, unregisterConsumers } from "../chassis.js";
import { registerSubcommand, registerTool, type SubcommandHandler, unregisterOwner } from "../extension-points.js";

export const BLACKHOLE_OWNER = "blackhole";
/** Lowest order among the fork's consumers: the compaction trigger's boundary consumers. */
export const BOUNDARY_FIRST = -1000;
const BOUNDARY_HOOKS: readonly string[] = ["turn_end", "agent_before_settle"];
const COMMAND_PREFIX = "context ";

type Fn = (event: unknown, ctx: any) => unknown;
interface Call {
  hook: ChassisHook;
  order: number;
  fn: Fn;
}
type ToolDef = { name: string; parameters: unknown; execute: (...args: any[]) => unknown; [key: string]: unknown };
type CommandDef = { handler: (args: string, ctx: any) => unknown; [key: string]: unknown };

/** What one factory call collected. */
interface Instance {
  calls: Call[];
  tools: Map<string, ToolDef>;
  subcommands: Map<string, SubcommandHandler>;
}

/** The handle `index.ts` returns to the kernel. */
export interface ForkHandle {
  /** Bind this instance to a session (called at that session's `session_start`, before consumers run). */
  attach(sessionManager: object): void;
}

const bySession = new WeakMap<object, Instance>();
let latest: Instance | undefined;
const route = (sessionManager: unknown): Instance | undefined =>
  (sessionManager && typeof sessionManager === "object" ? bySession.get(sessionManager) : undefined) ?? latest;

/** A shim `pi` collecting into `instance`; `boundaryFirst` puts its boundary hooks first. */
function makeShim(pi: ExtensionAPI, instance: Instance, boundaryFirst: boolean): ExtensionAPI {
  const shim = Object.create(pi) as Record<string, unknown>;
  shim.on = (event: string, handler: Fn): void => {
    if (!(CHASSIS_HOOKS as readonly string[]).includes(event)) {
      throw new Error(`blackhole fork: "${event}" is not a context-manager chassis hook`);
    }
    const order = boundaryFirst && BOUNDARY_HOOKS.includes(event) ? BOUNDARY_FIRST : instance.calls.length;
    instance.calls.push({ hook: event as ChassisHook, order, fn: handler });
  };
  shim.registerTool = (def: ToolDef): void => {
    instance.tools.set(def.name, def);
  };
  shim.registerCommand = (name: string, def: CommandDef): void => {
    if (!name.startsWith(COMMAND_PREFIX)) {
      throw new Error(`blackhole fork: command "${name}" must be a /context subcommand`);
    }
    instance.subcommands.set(name.slice(COMMAND_PREFIX.length), (args, ctx) => def.handler(args, ctx) as void);
  };
  return shim as unknown as ExtensionAPI;
}

/** Collects one factory call's registrations; `publish()` hands them to the kernel. */
export function createBinder(pi: ExtensionAPI) {
  const instance: Instance = { calls: [], tools: new Map(), subcommands: new Map() };
  return {
    /** The shim `pi` for the ordinary registrations. */
    pi: (): ExtensionAPI => makeShim(pi, instance, false),
    /** The shim `pi` for the compaction trigger: its boundary hooks run before every other consumer's. */
    boundaryFirstPi: (): ExtensionAPI => makeShim(pi, instance, true),
    /** Register the collected consumers, tools and subcommands (replacing this owner's earlier ones). */
    publish(): ForkHandle {
      latest = instance;
      unregisterConsumers(BLACKHOLE_OWNER);
      unregisterOwner(BLACKHOLE_OWNER);
      instance.calls.forEach((call, index) => {
        registerConsumer({
          hook: call.hook,
          owner: BLACKHOLE_OWNER,
          order: call.order,
          handler: (event, ctx) => route(ctx.sessionManager)?.calls[index]?.fn(event, ctx),
        });
      });
      for (const def of instance.tools.values()) {
        registerTool(BLACKHOLE_OWNER, {
          ...def, // keeps `parameters` by reference: the kernel recognises its registration by it
          execute: (...args: unknown[]) => {
            const ctx = args[4] as { sessionManager?: unknown } | undefined;
            return (route(ctx?.sessionManager)?.tools.get(def.name) ?? def).execute(...args);
          },
        });
      }
      for (const name of instance.subcommands.keys()) {
        registerSubcommand(BLACKHOLE_OWNER, name, (args, ctx) =>
          route((ctx as unknown as { sessionManager?: unknown }).sessionManager)?.subcommands.get(name)?.(args, ctx),
        );
      }
      return { attach: (sessionManager) => void bySession.set(sessionManager, instance) };
    },
  };
}
