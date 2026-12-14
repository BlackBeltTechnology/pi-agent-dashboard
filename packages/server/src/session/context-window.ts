/**
 * How the dashboard decides a session's context-window size.
 *
 * Tiers (highest first): `bridge` (pi's own value, or a live `turn_end`) →
 * `registry` (the server's settled model registry) → `heuristic` (name guess).
 * A window is bound to the model it applies to (`contextWindowModel`): a value
 * bound to a different model than the session's current one is stale and is
 * re-resolved, whichever handler wrote `model` first.
 *
 * Pure decision helpers; the runtime wiring lives in `event-wiring.ts`.
 *
 * See change: authoritative-context-window (design D3, D4, D6).
 */
import { inferContextWindow } from "@blackbelt-technology/pi-dashboard-shared/context-window-heuristic.js";
import { getSettledModelWindows } from "../model-proxy/settled-model-windows.js";

export type ContextWindowSource = "bridge" | "registry" | "heuristic";

/** The three persisted/session fields that describe a window. */
export interface WindowFields {
  contextWindow?: number;
  contextWindowSource?: ContextWindowSource;
  contextWindowModel?: string;
}

/** A proposed window with the tier that produced it. */
export interface WindowCandidate {
  contextWindow: number;
  contextWindowSource: ContextWindowSource;
}

/** Largest window accepted from the wire: 100M tokens. */
const MAX_CONTEXT_WINDOW = 100_000_000;

/**
 * Validate an untrusted window: a positive safe integer ≤ 100_000_000, else `undefined`.
 * Strings, NaN, Infinity, fractions, zero and negatives are all rejected.
 */
export function normalizeWindow(x: unknown): number | undefined {
  return typeof x === "number" && Number.isSafeInteger(x) && x >= 1 && x <= MAX_CONTEXT_WINDOW ? x : undefined;
}

/**
 * The settled registry's window for `provider/id`, or `undefined` while the registry has not settled,
 * when the model is unknown, or when its window was synthesized (a floor is a guess, not a fact).
 */
export function registryWindow(model: string | undefined): number | undefined {
  if (!model) return undefined;
  const entry = getSettledModelWindows()?.get(model);
  if (!entry || entry.defaulted) return undefined;
  return normalizeWindow(entry.contextWindow);
}

/** Registry, else heuristic, with its tier. Nothing when `model` is unknown (nothing is stored). */
export function resolveFallback(model: string | undefined): WindowCandidate | undefined {
  if (!model) return undefined;
  const fromRegistry = registryWindow(model);
  if (fromRegistry !== undefined) return { contextWindow: fromRegistry, contextWindowSource: "registry" };
  return { contextWindow: inferContextWindow(model), contextWindowSource: "heuristic" };
}

const RANK: Record<ContextWindowSource, number> = { bridge: 3, registry: 2, heuristic: 1 };

/** Rank of a stored value's tier; an untagged or unsupported (hand-edited sidecar) source ranks as registry. */
function sourceRank(source: ContextWindowSource | undefined): number {
  return (source && RANK[source]) || RANK.registry;
}

/**
 * Decide whether `candidate` replaces the stored window for `model`.
 * Returns the new fields to apply, or `null` for a no-op. The candidate wins when:
 *   - nothing is stored, or
 *   - the stored value is bound to another model (stale), or
 *   - it has a different value and its rank is ≥ the stored rank.
 * An identical value for the same model is a no-op.
 */
export function decideContextWindow(
  stored: WindowFields | undefined,
  candidate: WindowCandidate,
  model: string | undefined,
): Required<WindowFields> | null {
  const next = {
    contextWindow: candidate.contextWindow,
    contextWindowSource: candidate.contextWindowSource,
    contextWindowModel: model as string,
  };
  if (stored?.contextWindow === undefined) return next;
  if (stored.contextWindowModel !== model) return next;
  if (stored.contextWindow === candidate.contextWindow) return null;
  return sourceRank(candidate.contextWindowSource) >= sourceRank(stored.contextWindowSource) ? next : null;
}

/**
 * Fix up the window of a value loaded from disk (a `.meta.json` or a persisted session):
 *   1. bind a legacy value to the model it was written for (`contextWindowModel = model`);
 *      an untagged value ranks as registry, so it stays upgradeable;
 *   2. when the registry has already settled, apply its window through `decideContextWindow`.
 * Returns the fields to merge in, or `null` when nothing changes. Never invents a heuristic
 * value and never replaces a bridge value of the same model.
 */
function loadedWindowFixup(loaded: WindowFields & { model?: string }): WindowFields | null {
  const { model } = loaded;
  let current: WindowFields = loaded;
  let patch: WindowFields | null = null;
  if (loaded.contextWindow !== undefined && loaded.contextWindowModel === undefined && model) {
    patch = { contextWindowModel: model };
    current = { ...loaded, ...patch };
  }
  const fromRegistry = registryWindow(model);
  if (fromRegistry !== undefined) {
    const next = decideContextWindow(current, { contextWindow: fromRegistry, contextWindowSource: "registry" }, model);
    if (next) patch = { ...patch, ...next };
  }
  return patch;
}

/** In-place {@link loadedWindowFixup}: merges the fixup into `loaded` and returns it. */
export function normalizeLoadedWindow<T extends WindowFields & { model?: string }>(loaded: T): T {
  const patch = loadedWindowFixup(loaded);
  return patch ? Object.assign(loaded, patch) : loaded;
}

/**
 * Window fields for a first extract (no meta yet): the registry when it knows `model`, else
 * the heuristic. `null` when the model is unknown.
 */
export function firstExtractWindow(model: string | undefined): Required<WindowFields> | null {
  const candidate = resolveFallback(model);
  return candidate ? { ...candidate, contextWindowModel: model as string } : null;
}

/**
 * The window a transcript replay should use, derived from the session — never a fact the replay
 * may write back. In order: the stored window when it is bound to the session's CURRENT model and
 * is not a heuristic; else the settled registry's window for that model; else the same-model
 * heuristic value; else `undefined` (the replay falls back to its own heuristic).
 * A window bound to another model is never forwarded.
 */
export function knownContextWindow(session: (WindowFields & { model?: string }) | undefined): number | undefined {
  if (!session) return undefined;
  const bound = session.contextWindow !== undefined && session.contextWindowModel === session.model;
  if (bound && session.contextWindowSource !== "heuristic") return session.contextWindow;
  const fromRegistry = registryWindow(session.model);
  if (fromRegistry !== undefined) return fromRegistry;
  return bound ? session.contextWindow : undefined;
}

/** The three window fields of a session or meta, omitting absent ones. */
export function windowFieldsOf(s: WindowFields | undefined): WindowFields {
  return {
    ...(s?.contextWindow !== undefined ? { contextWindow: s.contextWindow } : {}),
    ...(s?.contextWindowSource ? { contextWindowSource: s.contextWindowSource } : {}),
    ...(s?.contextWindowModel ? { contextWindowModel: s.contextWindowModel } : {}),
  };
}

/**
 * The one decision behind `reconcileSessionWindow`: what window fields (if any) should the session
 * now hold, given its CURRENT `model`. A valid bridge/live window is a bridge-tier candidate;
 * otherwise a stale or empty binding is re-resolved from the registry, then the heuristic.
 * `null` = nothing to change.
 */
export function reconcileWindow(
  stored: WindowFields,
  model: string | undefined,
  liveWindow?: unknown,
): Required<WindowFields> | null {
  const bridge = normalizeWindow(liveWindow);
  if (bridge !== undefined) {
    return decideContextWindow(stored, { contextWindow: bridge, contextWindowSource: "bridge" }, model);
  }
  const unbound = stored.contextWindow === undefined || stored.contextWindowModel !== model;
  const fallback = model && unbound ? resolveFallback(model) : undefined;
  return fallback ? decideContextWindow(stored, fallback, model) : null;
}
