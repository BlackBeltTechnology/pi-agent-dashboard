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
//   - A provider is skipped for the run in which it bound itself (`since`): it handled that run.
//   - A throwing provider is skipped, with one warning per provider per session (fail-open).
// See change: context-manager-kernel (task 7.9).
import type { ChassisEvent } from "./chassis.js";
import { getRegistry } from "./registry.js";
import type { KernelCtx } from "./state.js";

export const CONTEXT_SECTION = "context";
export const MESSAGE_TYPE = "context-manager";
export const CUE_MAX_ITEMS = 2;
export const CUE_MAX_CHARS = 600;

/** One per-turn item a provider contributes. */
export interface MessageItem {
  /** Stable across sessions; `onboarding` once-per-session de-duplication keys on it. */
  id: string;
  kind: "onboarding" | "cue";
  text: string;
  /** `cue` only: higher wins; default 0. */
  priority?: number;
}

/** What the kernel passes a provider for one run. */
export interface ProviderInput {
  cwd: string;
  contextFiles?: unknown;
  /** The run's shared `systemPromptOptions`: the same object for `pinned` and `messageItems`, so a provider can compute once. */
  key: object;
}

interface InjectionProvider {
  pinned?(input: ProviderInput): string;
  messageItems?(input: ProviderInput): MessageItem[];
  /** Set when the provider bound itself while handling this run's `systemPromptOptions`. */
  since?: WeakRef<object>;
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
}

/** The kernel's `before_agent_start` handler. */
export function createInjection(): (event: ChassisEvent, ctx: KernelCtx) => { message: InjectionMessage } | undefined {
  const forcedLogged = new WeakSet<object>();
  const faulty = new WeakMap<object, Set<string>>();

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
    if (!block) {
      delete sections[CONTEXT_SECTION];
      return;
    }
    sections[CONTEXT_SECTION] = block;
    if (run.opts.forceSystemPrompt !== undefined && !forcedLogged.has(run.ctx.sessionManager)) {
      forcedLogged.add(run.ctx.sessionManager);
      console.warn("[context-manager] prompt forced by an earlier handler; pinned section not delivered");
    }
  };

  /** The run's one message: fresh `onboarding` items whole, then the cue items that fit. */
  const message = (run: Run): { message: InjectionMessage } | undefined => {
    const items = run.providers.flatMap(([owner]) => ask<MessageItem[]>(run, owner, "messageItems", []));
    const onboarding = items.filter((i) => i.kind === "onboarding");
    const delivered = onboarding.length ? deliveredIds(run.ctx.sessionManager) : new Set<string>();
    const fresh = onboarding.filter((i, at) => !delivered.has(i.id) && onboarding.findIndex((o) => o.id === i.id) === at);
    const chosen = [...fresh, ...pickCues(items.filter((i) => i.kind === "cue"))];
    if (chosen.length === 0) return undefined;
    return {
      message: { customType: MESSAGE_TYPE, content: chosen.map((i) => i.text).join("\n\n"), display: fresh.length > 0, details: { ids: chosen.map((i) => i.id) } },
    };
  };

  return (event, ctx) => {
    const opts = event.systemPromptOptions as OptionsLike | undefined;
    if (!opts || typeof opts !== "object") return undefined;
    const slot = getRegistry()?.slots.get(ctx.sessionManager);
    const providers = Object.entries(slot?.providers ?? {}).filter(([, p]) => (p as InjectionProvider).since?.deref() !== opts) as [string, InjectionProvider][];
    const input: ProviderInput = { cwd: typeof opts.cwd === "string" ? opts.cwd : ctx.cwd, contextFiles: opts.contextFiles, key: opts };
    const run: Run = { ctx, opts, input, providers };
    pin(run);
    return event.messageType === "user" ? message(run) : undefined;
  };
}
