// Injection owner (K5): while the session is `active`, the kernel is the only writer of
// the pinned tier and of the per-turn message.
//   - Pinned block: the providers' `pinned(input)` outputs joined by a blank line, set as
//     `systemPromptOptions.sections.context` on EVERY run kind (`user` and `custom`). It is
//     never returned as `systemPrompt` and never sets `forceSystemPrompt`; a section key is
//     overwritten, so it is idempotent, and byte-stable while the providers' inputs are.
//     Memoisation of the inputs (doctrine config, file bytes, seed verdict) lives in the
//     provider, which owns them. No provider output → the key is deleted.
//   - Forced prompt: an earlier handler already set `forceSystemPrompt` → the section is still
//     set (recorded, not sent) and one `[context-manager]` line is logged per session.
//   - Per-turn message (`customType: "context-manager"`), `user` runs only, at most one:
//     `onboarding` items whole, with `display: true`, once per session ("delivered" is read from
//     the session's entries: an earlier message whose `details.ids` holds the item id), outside
//     the cue budget; `cue` items by priority, at most 2 items / 600 characters of item text.
//     On a `custom` run no provider is asked and nothing is emitted.
//   - A provider that binds while the run's `before_agent_start` is being handled, after this handler ran
//     (SDK child without `session_start`, the kernel loaded first), is injected for that same run through
//     `injectLate`; one that binds before this handler runs is simply seen by it. Either way the kernel
//     delivers the doctrine in the run it first resolved the state, with no run left to the provider.
//     A run gets at most one message however its providers bound (`messaged`): a late provider's items are
//     dropped when the kernel's handler already returned one, and stay eligible for the next `user` run.
//   - A provider's `supersedes` lists section keys its own earlier delivery used (kb-extension's
//     `dox_doctrine`, written while the state was still unknown to it); the kernel deletes them when it
//     pins, so the doctrine reaches the prompt once.
//   - A throwing provider is skipped, with one warning per provider per session (fail-open).
// See change: context-manager-kernel (task 7.9).
import type { ChassisEvent } from "./chassis.js";
import { getRegistry } from "./registry.js";
import { HINT_ITEM_ID, hintFor } from "./skills/hint.js";
import { logForcedOnce } from "./skills/latch.js";
import type { KernelCtx } from "./state.js";

const CONTEXT_SECTION = "context";
const MESSAGE_TYPE = "context-manager";
const CUE_MAX_ITEMS = 2;
const CUE_MAX_CHARS = 600;

/** One per-turn item a provider contributes. */
interface MessageItem {
  /** Stable across sessions; `onboarding` once-per-session de-duplication keys on it. */
  id: string;
  kind: "onboarding" | "cue" | "hint";
  text: string;
  /** `cue` only: higher wins; default 0. */
  priority?: number;
}

/** What the kernel passes a provider for one run. */
interface ProviderInput {
  cwd: string;
  contextFiles?: unknown;
  /** The run's shared `systemPromptOptions`: the same object for `pinned` and `messageItems`, so a provider can compute once. */
  key: object;
}

interface InjectionProvider {
  pinned?(input: ProviderInput): string;
  messageItems?(input: ProviderInput): MessageItem[];
  /** Section keys the provider's own delivery wrote; deleted when the kernel pins (exactly-once). */
  supersedes?: string[];
}

interface OptionsLike {
  cwd?: unknown;
  contextFiles?: unknown;
  sections?: Record<string, string>;
  forceSystemPrompt?: unknown;
}

export interface InjectionMessage {
  customType: typeof MESSAGE_TYPE;
  content: string;
  display: boolean;
  details: { ids: string[] };
}

/** Ids of the items an earlier `context-manager` message of this session carried. */
function deliveredIds(sessionManager: object): Set<string> {
  const ids = new Set<string>();
  try {
    const entries = (sessionManager as { getEntries?: () => unknown[] }).getEntries?.() ?? [];
    for (const e of entries as { type?: string; customType?: string; details?: { ids?: unknown } }[]) {
      if (e?.type !== "custom_message" || e.customType !== MESSAGE_TYPE || !Array.isArray(e.details?.ids)) continue;
      for (const id of e.details.ids) if (typeof id === "string") ids.add(id);
    }
  } catch {
    /* unreadable entries: nothing is known to be delivered */
  }
  return ids;
}

/** The cue items that fit: by priority, at most `CUE_MAX_ITEMS` and `CUE_MAX_CHARS` of item text. */
function pickCues(cues: readonly MessageItem[]): MessageItem[] {
  const picked: MessageItem[] = [];
  let chars = 0;
  for (const item of [...cues].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))) {
    if (picked.length >= CUE_MAX_ITEMS || chars + item.text.length > CUE_MAX_CHARS) continue;
    picked.push(item);
    chars += item.text.length;
  }
  return picked;
}

/** One run's view for the helpers below. */
interface Run {
  ctx: KernelCtx;
  opts: OptionsLike;
  input: ProviderInput;
  providers: [string, InjectionProvider][];
  /** The event's user prompt, for the skills hint. */
  event: ChassisEvent;
}

const faulty = new WeakMap<object, Set<string>>();
/** The `systemPromptOptions` objects whose run this handler has already handled. */
const ran = new WeakSet<object>();
/** The `systemPromptOptions` objects whose run already returned a message: pi appends every handler's message, so a run gets one. */
const messaged = new WeakSet<object>();
/** The runs whose message (cue-only or with early onboarding) was held back for a late-binding provider (`injectLate` composes the run's message from every provider). */
const deferred = new WeakSet<object>();
/** Sessions whose first user run already had its one chance to defer: a late binder that never comes costs one run's cue, no more. */
const deferChance = new WeakSet<object>();

/** One provider call; a throw is skipped with one warning per provider and call per session. */
const ask = <T>(run: Run, owner: string, what: "pinned" | "messageItems", fallback: T): T => {
  const p = run.providers.find(([name]) => name === owner)?.[1];
  const fn = p?.[what] as ((input: ProviderInput) => T) | undefined;
  if (!fn) return fallback;
  try {
    return fn.call(p, run.input) ?? fallback;
  } catch (err) {
    const seen = faulty.get(run.ctx.sessionManager) ?? new Set<string>();
    faulty.set(run.ctx.sessionManager, seen);
    if (!seen.has(`${owner}/${what}`)) {
      seen.add(`${owner}/${what}`);
      console.warn(`[context-manager] provider ${owner}.${what} threw, skipped (fail-open): ${err instanceof Error ? err.message : String(err)}`);
    }
    return fallback;
  }
};

/** Set (or delete) the `context` section; log a forced prompt once per session. */
const pin = (run: Run): void => {
  const block = run.providers
    .map(([owner]) => ask(run, owner, "pinned", ""))
    .filter((text) => text !== "")
    .join("\n\n");
  const sections = (run.opts.sections ??= {});
  for (const [, p] of run.providers) for (const key of p.supersedes ?? []) delete sections[key];
  if (!block) {
    delete sections[CONTEXT_SECTION];
    return;
  }
  sections[CONTEXT_SECTION] = block;
  if (run.opts.forceSystemPrompt !== undefined) logForcedOnce(run.ctx.sessionManager, "[context-manager] prompt forced by an earlier handler; pinned section not delivered");
};

/** The run's one message: fresh `onboarding` items whole, then the cue items that fit. */
const message = (run: Run): { message: InjectionMessage } | undefined => {
  const items = run.providers.flatMap(([owner]) => ask<MessageItem[]>(run, owner, "messageItems", []));
  const onboarding = items.filter((i) => i.kind === "onboarding");
  const delivered = onboarding.length ? deliveredIds(run.ctx.sessionManager) : new Set<string>();
  const fresh = onboarding.filter((i, at) => !delivered.has(i.id) && onboarding.findIndex((o) => o.id === i.id) === at);
  const chosen = [...fresh, ...pickCues(items.filter((i) => i.kind === "cue"))];
  // Skills hint: its own item kind, outside the cue budget (<= 300 chars itself), omitted from a displayed message.
  const hint = fresh.length === 0 ? hintFor(run.ctx.sessionManager, run.ctx.cwd, run.event) : undefined;
  if (hint) chosen.push({ id: HINT_ITEM_ID, kind: "hint", text: hint });
  if (chosen.length === 0) return undefined;
  return {
    message: { customType: MESSAGE_TYPE, content: chosen.map((i) => i.text).join("\n\n"), display: fresh.length > 0, details: { ids: chosen.map((i) => i.id) } },
  };
};

/** The run of an event over the session's providers (`only`: just that owner's). */
function runOf(event: ChassisEvent, ctx: KernelCtx, only?: string): { run: Run; opts: OptionsLike } | undefined {
  const opts = event.systemPromptOptions as OptionsLike | undefined;
  if (!opts || typeof opts !== "object") return undefined;
  const slot = getRegistry()?.slots.get(ctx.sessionManager);
  const providers = Object.entries(slot?.providers ?? {}).filter(([owner]) => only === undefined || owner === only) as [string, InjectionProvider][];
  const input: ProviderInput = { cwd: typeof opts.cwd === "string" ? opts.cwd : ctx.cwd, contextFiles: opts.contextFiles, key: opts };
  return { run: { ctx, opts, input, providers, event }, opts };
}

/**
 * The message of the session's first user run is held back while a lazily-binding provider (announced through the
 * registry's `expectLate`) has not bound, early onboarding included: the late provider's onboarding is due on this
 * first eligible run, and `injectLate` composes the run's ONE message from every provider (onboarding whole, cues budgeted).
 */
function holdForLateBinder(built: { run: Run; opts: OptionsLike }, ctx: KernelCtx): boolean {
  if (deferChance.has(ctx.sessionManager)) return false; // the chance is used: a binder that never comes costs one run
  deferChance.add(ctx.sessionManager);
  if (!getRegistry()?.lateBinderPending?.(ctx.sessionManager)) return false;
  deferred.add(built.opts);
  return true;
}

/** The kernel's `before_agent_start` handler. */
export function createInjection(): (event: ChassisEvent, ctx: KernelCtx) => { message: InjectionMessage } | undefined {
  return (event, ctx) => {
    const built = runOf(event, ctx);
    if (!built) return undefined;
    ran.add(built.opts);
    pin(built.run);
    const out = event.messageType === "user" ? message(built.run) : undefined;
    if (out && holdForLateBinder(built, ctx)) return undefined;
    if (out) messaged.add(built.opts);
    return out;
  };
}

/**
 * An owner bound its provider while handling an event this kernel's handler had already handled, so the run
 * saw no provider: pin again over all providers and return the owner's message (only its items, so another
 * provider's message is not repeated). Undefined when the run was not handled yet (the handler will see the provider).
 */
export function injectLate(event: ChassisEvent, ctx: KernelCtx, owner: string): { message: InjectionMessage } | undefined {
  const opts = event.systemPromptOptions;
  if (!opts || typeof opts !== "object" || !ran.has(opts)) return undefined;
  const all = runOf(event, ctx);
  const mine = runOf(event, ctx, owner);
  if (!all || !mine) return undefined;
  pin(all.run);
  if (event.messageType !== "user" || messaged.has(opts)) return undefined; // one message per run: the late onboarding is not marked delivered, so the next user run carries it
  const out = message(deferred.has(opts) ? all.run : mine.run); // a held-back run: every provider's items, the early cue included
  if (out) messaged.add(opts);
  return out;
}
