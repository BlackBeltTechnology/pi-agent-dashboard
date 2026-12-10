// Hook chassis (K3): the kernel's one `pi.on` per hook, dispatching each event to
// the session's registered consumers in ascending `order`.
//   - `CHASSIS_HOOKS` is the whole subscription set: the six kernel hooks plus the compaction
//     and context hooks `turn_end`, `agent_before_settle`, `context`, `session_before_compact`,
//     `agent_start`, `agent_end`, `agent_settled`, `session_compact`, `session_compact_failed`.
//   - Consumers are `(owner, hook, fn, order)`; `bindConsumers` replaces ALL of an
//     owner's entries in the session at once (a `/reload` never stacks them).
//   - Exactly-once: an event is dispatched to the entries bound before it began
//     (an array snapshot, minus the entries whose owner bound while handling that very
//     event: `bindConsumers(..., during)`); an owner that binds during an event handles it itself.
//   - `tool_result` composes like pi 1.7+ (`runner.js` `emitToolResult`): a returned
//     field replaces the previous value and the next consumer sees it; `content`
//     without `structuredContent` clears `structuredContent`. The composed fields are
//     returned to pi as ONE handler result, so pi then composes against other
//     extensions' handlers. `tool_call` stops at the first `{ block }`.
//   - Boundary hooks (`turn_end`, `agent_before_settle`) compose like pi's `emitBoundary`: each
//     consumer gets the event with `entries` as returned so far (a copy) and `continue` as
//     defined so far; returned `entries` replace them, `continue` is last-defined-wins; a
//     throwing consumer changes neither. The composed `{entries?, continue?}` goes to pi as one
//     result. Consumers all see the `context` pi built for the chassis' own handler.
//   - `context`: each consumer gets the messages as returned so far; returned `messages` replace them.
//   - `session_before_compact`: the first non-null result (`{compaction}` | `{cancel}`) wins and
//     stops dispatch; a throwing consumer is skipped, the next one called.
//   - Other hooks (`session_start`, `turn_start`, `before_agent_start`, `agent_start`, `agent_end`,
//     `agent_settled`, `session_compact`, `session_compact_failed`, `session_shutdown`) are
//     dispatched for their side effects; returns are ignored.
//   - `bindConsumers` binds per session; `registerConsumer` registers process-wide, for every
//     session (load-time consumers such as the blackhole fork), under the same dispatch rules.
//   - Fail-open: a throwing consumer is skipped for that event, with one
//     `[context-manager]` warning per consumer per session.
//   - Nested events (`parentToolCallId`) are passed through unchanged; the
//     `nestedCalls` record pi persists is neither written nor stripped here.
//   - `session_shutdown` drops the session's consumers after dispatching it.
//   - The kernel's own handlers (`OwnHandlers`: the injection owner on `before_agent_start`)
//     run before the consumers of their hook while `active`; their return goes to pi.
// See change: context-manager-kernel (task 5.6); context-manager-blackhole-fork (task 2.9).
import type { KernelCtx } from "./state.js";

/** The kernel's whole pi subscription set. */
export const CHASSIS_HOOKS = [
  "session_start",
  "turn_start",
  "tool_call",
  "tool_result",
  "before_agent_start",
  "session_shutdown",
  // B4: compaction and context hooks.
  "turn_end",
  "agent_before_settle",
  "context",
  "session_before_compact",
  "agent_start",
  "agent_end",
  "agent_settled",
  "session_compact",
  "session_compact_failed",
] as const;

export type ChassisHook = (typeof CHASSIS_HOOKS)[number];
export type ChassisEvent = Record<string, unknown>;

export interface Consumer {
  hook: ChassisHook;
  /** Ascending; equal orders keep bind order (owners in bind order, then the owner's own list). */
  order: number;
  fn: (event: ChassisEvent, ctx: KernelCtx) => unknown;
}

interface Entry extends Consumer {
  owner: string;
  /** The event the owner was handling when it bound (held weakly): not dispatched for it. */
  since?: WeakRef<object>;
  /** `<owner>/<hook>#<index among the owner's entries of that hook>`: stable across a re-bind. */
  id: string;
}

interface Store {
  owners: Map<string, Entry[]>;
  /** Per-hook dispatch lists, sorted; rebuilt on bind. Arrays are never mutated, so a held one is a snapshot. */
  sorted: Map<ChassisHook, readonly Entry[]>;
}

const stores = new WeakMap<object, Store>();
/** Load-time consumers (`registerConsumer`): process-wide, per owner, bound for every session. */
const loadTime = new Map<string, Entry[]>();
let loadTimeSorted: ReadonlyMap<ChassisHook, readonly Entry[]> = new Map();
/** Faulty consumers already warned about, per session (kept across a reload of the same session). */
const warned = new WeakMap<object, Set<string>>();

/** Replace all of `owner`'s consumers in the session; an owner with no consumers is removed. */
export function bindConsumers(sessionManager: object, owner: string, consumers: readonly Consumer[], during?: object): void {
  let store = stores.get(sessionManager);
  if (!store) {
    store = { owners: new Map(), sorted: new Map() };
    stores.set(sessionManager, store);
  }
  store.owners.delete(owner); // a re-bound owner moves to the end of the bind order
  if (consumers.length > 0) {
    const seen = new Map<ChassisHook, number>();
    store.owners.set(
      owner,
      consumers.map((c) => {
        const n = seen.get(c.hook) ?? 0;
        seen.set(c.hook, n + 1);
        return { ...c, owner, id: `${owner}/${c.hook}#${n}`, ...(during ? { since: new WeakRef(during) } : {}) };
      }),
    );
  }
  const all = [...store.owners.values()].flat();
  store.sorted = new Map(
    CHASSIS_HOOKS.map((hook) => [hook, all.filter((e) => e.hook === hook).sort((a, b) => a.order - b.order)] as const),
  );
}

/**
 * A load-time consumer registration: `owner`'s `handler` runs for `hook` in every session, in
 * ascending `order` (ties: load-time before session-bound, then registration order), under the
 * same rules as a bound consumer (only while `active`, fail-open, exactly-once).
 */
export interface ConsumerRegistration {
  hook: ChassisHook;
  owner: string;
  order: number;
  handler: Consumer["fn"];
}

const rebuildLoadTime = (): void => {
  const all = [...loadTime.values()].flat();
  loadTimeSorted = new Map(CHASSIS_HOOKS.map((hook) => [hook, all.filter((e) => e.hook === hook).sort((a, b) => a.order - b.order)] as const));
};

/** Add one load-time consumer for every session; returns a disposer. An owner re-running its factory calls `unregisterConsumers(owner)` first (replace-by-owner). */
export function registerConsumer({ hook, owner, order, handler }: ConsumerRegistration): () => void {
  const list = loadTime.get(owner) ?? [];
  const index = list.filter((e) => e.hook === hook).length;
  const entry: Entry = { hook, order, fn: handler, owner, id: `${owner}/${hook}#${index}` };
  loadTime.set(owner, [...list, entry]);
  rebuildLoadTime();
  return () => {
    const rest = (loadTime.get(owner) ?? []).filter((e) => e !== entry);
    if (rest.length) loadTime.set(owner, rest);
    else loadTime.delete(owner);
    rebuildLoadTime();
  };
}

/** Drop all of `owner`'s load-time consumers. */
export function unregisterConsumers(owner: string): void {
  if (loadTime.delete(owner)) rebuildLoadTime();
}

/** The session's dispatch list for `hook`: load-time consumers merged with the session-bound ones by `order` (stable). */
function entriesFor(sessionManager: object, hook: ChassisHook): readonly Entry[] | undefined {
  const bound = stores.get(sessionManager)?.sorted.get(hook);
  const global = loadTimeSorted.get(hook);
  if (!global?.length) return bound;
  if (!bound?.length) return global;
  return [...global, ...bound].sort((a, b) => a.order - b.order);
}

/** The session's consumers (load-time owners first, then the bound owners in bind order), each owner's entries in the order given. */
export function listConsumers(sessionManager: object): { owner: string; hook: ChassisHook; order: number }[] {
  const bound = [...(stores.get(sessionManager)?.owners.values() ?? [])].flat();
  return [...[...loadTime.values()].flat(), ...bound].map(({ owner, hook, order }) => ({ owner, hook, order }));
}

function warnOnce(sessionManager: object, entry: Entry, err: unknown): void {
  let set = warned.get(sessionManager);
  if (!set) {
    set = new Set();
    warned.set(sessionManager, set);
  }
  if (set.has(entry.id)) return;
  set.add(entry.id);
  console.warn(`[context-manager] consumer ${entry.id} threw, skipped (fail-open): ${err instanceof Error ? err.message : String(err)}`);
}

const TOOL_RESULT_FIELDS = ["details", "structuredContent", "isError", "usage"] as const;

/** Run one consumer; a throw is skipped with one warning (undefined result). */
async function call(entry: Entry, event: ChassisEvent, ctx: KernelCtx): Promise<unknown> {
  try {
    return await entry.fn(event, ctx);
  } catch (err) {
    warnOnce(ctx.sessionManager, entry, err);
    return undefined;
  }
}

/** pi's `emitToolResult` composition; returns the fields consumers changed, or undefined. */
async function composeToolResult(entries: readonly Entry[], event: ChassisEvent, ctx: KernelCtx): Promise<ChassisEvent | undefined> {
  const current: ChassisEvent = { ...event };
  const patch: ChassisEvent = {};
  let modified = false;
  for (const entry of entries) {
    const r = (await call(entry, current, ctx)) as ChassisEvent | undefined;
    if (!r) continue;
    if (r.content !== undefined) {
      current.content = patch.content = r.content;
      if (r.structuredContent === undefined) {
        delete current.structuredContent;
        delete patch.structuredContent;
      }
      modified = true;
    }
    for (const key of TOOL_RESULT_FIELDS) {
      if (r[key] === undefined) continue;
      current[key] = patch[key] = r[key];
      modified = true;
    }
  }
  return modified ? patch : undefined;
}

/** pi's `emitToolCall`: the last truthy return, the first `{ block }` wins and stops. */
async function firstBlock(entries: readonly Entry[], event: ChassisEvent, ctx: KernelCtx): Promise<unknown> {
  let result: unknown;
  for (const entry of entries) {
    const r = await call(entry, event, ctx);
    if (!r) continue;
    result = r;
    if ((r as { block?: unknown }).block) return r;
  }
  return result;
}

/**
 * `turn_end` / `agent_before_settle`: pi's `emitBoundary` merge over the chassis' consumers. A consumer
 * gets a copy of the event with the `entries` / `continue` returned so far; a throw (undefined result)
 * leaves both as before it. Returns the changed fields, or undefined when no consumer defined any.
 */
async function composeBoundary(entries: readonly Entry[], event: ChassisEvent, ctx: KernelCtx): Promise<ChassisEvent | undefined> {
  let current = event.entries as unknown[] | undefined;
  let proceed = event.continue;
  const patch: ChassisEvent = {};
  for (const entry of entries) {
    const r = (await call(entry, { ...event, entries: current ? [...current] : current, continue: proceed }, ctx)) as ChassisEvent | undefined;
    if (r?.entries !== undefined) current = patch.entries = r.entries as unknown[];
    if (r?.continue !== undefined) proceed = patch.continue = r.continue;
  }
  return Object.keys(patch).length ? patch : undefined;
}

/** `context`: each consumer gets the messages returned so far; returned `messages` replace them. */
async function composeContext(entries: readonly Entry[], event: ChassisEvent, ctx: KernelCtx): Promise<ChassisEvent | undefined> {
  let messages: unknown = event.messages;
  let changed = false;
  for (const entry of entries) {
    const r = (await call(entry, { ...event, messages }, ctx)) as ChassisEvent | undefined;
    if (r?.messages === undefined) continue;
    messages = r.messages;
    changed = true;
  }
  return changed ? { messages } : undefined;
}

/** `session_before_compact`: the first non-null result decides; later consumers are not called. */
async function firstDecision(entries: readonly Entry[], event: ChassisEvent, ctx: KernelCtx): Promise<unknown> {
  for (const entry of entries) {
    const r = await call(entry, event, ctx);
    if (r !== undefined && r !== null) return r;
  }
  return undefined;
}

async function dispatch(entries: readonly Entry[], hook: ChassisHook, event: ChassisEvent, ctx: KernelCtx): Promise<unknown> {
  if (hook === "tool_result") return composeToolResult(entries, event, ctx);
  if (hook === "tool_call") return firstBlock(entries, event, ctx);
  if (hook === "turn_end" || hook === "agent_before_settle") return composeBoundary(entries, event, ctx);
  if (hook === "context") return composeContext(entries, event, ctx);
  if (hook === "session_before_compact") return firstDecision(entries, event, ctx);
  for (const entry of entries) await call(entry, event, ctx);
  return undefined;
}

/** The object identifying one event across handlers: pi builds `before_agent_start` events per handler but shares `systemPromptOptions`. */
const eventKey = (hook: ChassisHook, event: ChassisEvent): object =>
  hook === "before_agent_start" && event.systemPromptOptions && typeof event.systemPromptOptions === "object" ? (event.systemPromptOptions as object) : event;

/** The entries bound before the event began: those whose owner did not bind while handling this very event. */
const boundBefore = (entries: readonly Entry[], key: object): readonly Entry[] =>
  entries.some((e) => e.since?.deref() === key) ? entries.filter((e) => e.since?.deref() !== key) : entries;

/** `gate(hook, event, ctx)`: true while the session is `active` (it also advances the state). */
export type ChassisGate = (hook: ChassisHook, event: ChassisEvent, ctx: KernelCtx) => boolean;

/** The kernel's own handlers, one per hook at most: they run first while the session is `active`, fail-open like a consumer, and their result is the handler's return. */
export type OwnHandlers = Partial<Record<ChassisHook, Consumer["fn"]>>;

/** One event for an `active` session: the kernel's own handler first (its result is the handler's), then the consumers bound before it. */
async function run(hook: ChassisHook, mine: Entry | undefined, entries: readonly Entry[] | undefined, event: ChassisEvent, ctx: KernelCtx): Promise<unknown> {
  const result = mine ? await call(mine, event, ctx) : undefined;
  const live = entries?.length ? boundBefore(entries, eventKey(hook, event)) : entries;
  const dispatched = live?.length ? await dispatch(live, hook, event, ctx) : undefined;
  return result ?? dispatched;
}

/** Runs after the gate and the kernel's own handler, outside the gate, whatever the state (the skills bodies). `active` is the gate's verdict. */
export type AfterHook = (hook: ChassisHook, event: ChassisEvent, ctx: KernelCtx, active: boolean) => unknown | Promise<unknown>;

/** Fail-open like a consumer: a throw is warned once per session and hook, never propagated. */
async function callAfter(after: AfterHook, hook: ChassisHook, event: ChassisEvent, ctx: KernelCtx, active: boolean): Promise<unknown> {
  try {
    return await after(hook, event, ctx, active);
  } catch (err) {
    console.warn(`[context-manager] ${hook} after-hook failed: ${err instanceof Error ? err.message : String(err)}`);
    return undefined;
  }
}

/** One `pi.on` per hook of `CHASSIS_HOOKS`. `onShutdown` runs (and is awaited) after a `session_shutdown` dispatch, whatever the state. */
export function registerChassis(
  pi: { on: (event: string, handler: (event: never, ctx: never) => unknown) => void },
  gate: ChassisGate,
  onShutdown?: (sessionManager: object) => void | Promise<void>,
  own: OwnHandlers = {},
  after?: AfterHook,
): void {
  for (const hook of CHASSIS_HOOKS) {
    const fn = own[hook];
    const mine: Entry | undefined = fn && { hook, fn, order: Number.NEGATIVE_INFINITY, owner: "kernel", id: `kernel/${hook}#0` };
    pi.on(hook, (async (event: ChassisEvent, ctx: KernelCtx) => {
      const active = gate(hook, event, ctx);
      try {
        const result = active ? await run(hook, mine, entriesFor(ctx.sessionManager, hook), event, ctx) : undefined;
        const extra = after ? await callAfter(after, hook, event, ctx, active) : undefined;
        return result ?? extra;
      } finally {
        if (hook === "session_shutdown") {
          stores.delete(ctx.sessionManager);
          await onShutdown?.(ctx.sessionManager);
        }
      }
    }) as never);
  }
}
