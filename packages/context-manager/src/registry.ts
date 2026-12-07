// The shared registry (K4): `globalThis[Symbol.for("pi-dashboard.context-manager.v1")]`.
//   - The version is part of the key: a skewed pair sees no common registry and each
//     side runs on its own (kb-extension keeps its hooks; the kernel reports `docs`
//     as unavailable).
//   - `slots` is a `WeakMap<SessionManager, Slot>`, one slot per session: a disposed
//     in-process session leaves nothing reachable, and nothing is keyed by id.
//   - A slot holds the session's providers (`providers[owner]`, replaced by its owner)
//     and `ownsTool(name)`, the kernel's own-registration check. The session's
//     consumers live in the chassis store of the same session manager (chassis.ts).
//   - The functions on the registry delegate to the kernel's modules, so a consumer of
//     the registry (kb-extension) never imports the kernel.
// This module imports nothing at run time: `installRegistry` receives the delegates.
// See change: context-manager-kernel (task 6.6).
import type { Consumer } from "./chassis.js";
import type { ActivationState, KernelCtx } from "./state.js";

export const REGISTRY_KEY: unique symbol = Symbol.for("pi-dashboard.context-manager.v1");
export const REGISTRY_VERSION = "v1";

interface Slot {
  /** Session id for logs, when the session manager reports one. */
  sessionId?: string;
  /** Per owner; an owner replaces its own record. */
  providers: Record<string, Record<string, unknown>>;
  /** True when the current registration of `name` is the kernel's own (K4). */
  ownsTool(name: string): boolean;
}

/**
 * What kb-extension's `gitCounts` provider returns (K11): the git scope's state for `/context status`, read-only (it
 * never starts a refresh, takes a lease or creates an index): `disabled` (`git.enabled` false), `unavailable` (not a
 * repository, a probe or read fault), `empty` (nothing indexed yet) or the stored chunk count.
 */
export type GitCountsResult = { state: "chunks"; chunks: number } | { state: "disabled" | "unavailable" | "empty" };

export interface Registry {
  version: typeof REGISTRY_VERSION;
  slots: WeakMap<object, Slot>;
  /** The session's slot, created on first use. */
  slot(sessionManager: object): Slot;
  /** The shared state check (`undefined` until the session's state exists). */
  resolveState(ctx: KernelCtx, epochKey?: object): ActivationState | undefined;
  /**
   * Replace all of `owner`'s consumers in the session. `during` is the event the owner
   * handles itself while binding: the kernel does not dispatch these entries for it.
   */
  bindConsumers(sessionManager: object, owner: string, consumers: readonly Consumer[], during?: object): void;
  /**
   * An owner bound its provider while handling a `before_agent_start` the kernel had already handled:
   * returns the owner's per-turn message for that run (the `context` section is pinned in place). Absent in a
   * kernel that predates it, so the owner then delivers on its own.
   */
  injectLate?(ctx: KernelCtx, event: Record<string, unknown>, owner: string): unknown;
  /**
   * An owner loaded after the kernel announces that it binds its provider lazily (in its own `before_agent_start`,
   * after the kernel's handler): until it binds in a session, the kernel does not commit a cue-only first message (the
   * owner's onboarding belongs in the same message). Returns the disposer (the owner's `session_shutdown`).
   */
  expectLate?(owner: string): () => void;
  /** True while an owner announced through `expectLate` has no provider in the session's slot. */
  lateBinderPending?(sessionManager: object): boolean;
}

export interface RegistryDelegates {
  resolveState: Registry["resolveState"];
  bindConsumers: Registry["bindConsumers"];
  injectLate?: Registry["injectLate"];
  ownsTool(sessionManager: object, name: string): boolean;
}

const root = globalThis as Record<symbol, Registry | undefined>;

/** The installed registry, if a kernel of this version is loaded. */
export const getRegistry = (): Registry | undefined => root[REGISTRY_KEY];

/** The registry, created on first use; later kernel loads (`/reload`, children) reuse it. */
export function installRegistry(delegates: RegistryDelegates): Registry {
  const existing = root[REGISTRY_KEY];
  if (existing) return existing;
  const slots = new WeakMap<object, Slot>();
  const late: { owner: string }[] = [];
  const registry: Registry = {
    version: REGISTRY_VERSION,
    slots,
    slot(sessionManager) {
      let slot = slots.get(sessionManager);
      if (!slot) {
        const id = (sessionManager as { getSessionId?: () => unknown }).getSessionId?.();
        slot = {
          ...(typeof id === "string" ? { sessionId: id } : {}),
          providers: {},
          ownsTool: (name) => delegates.ownsTool(sessionManager, name),
        };
        slots.set(sessionManager, slot);
      }
      return slot;
    },
    resolveState: delegates.resolveState,
    bindConsumers: delegates.bindConsumers,
    ...(delegates.injectLate ? { injectLate: delegates.injectLate } : {}),
    expectLate(owner) {
      const entry = { owner };
      late.push(entry);
      return () => {
        const at = late.indexOf(entry);
        if (at >= 0) late.splice(at, 1);
      };
    },
    lateBinderPending: (sessionManager) => late.some(({ owner }) => !slots.get(sessionManager)?.providers[owner]),
  };
  root[REGISTRY_KEY] = registry;
  return registry;
}

/** True when kb-extension bound a docs provider into the session's slot. */
const hasDocsProvider = (sessionManager: object): boolean =>
  typeof getRegistry()?.slots.get(sessionManager)?.providers["kb-extension"]?.docsSearch === "function";
