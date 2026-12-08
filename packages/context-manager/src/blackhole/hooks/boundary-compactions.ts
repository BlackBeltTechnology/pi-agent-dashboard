// Part of the pi-blackhole fork; not upstream code.
/**
 * Post-compaction work for boundary compactions (design B5, "After a boundary compaction").
 *
 * pi emits no `session_compact` for a compaction committed from a boundary draft, so the work
 * upstream ran on `session_compact` for its own compactions runs here instead, once per
 * compaction, at the session's next `turn_start` or `agent_settled`, when the entry is persisted.
 * A compaction is the fork's boundary compaction when its `details` carry the
 * `"context-manager.boundary": true` marker the compaction consumer writes; compactions pi
 * announces never carry it and keep their `session_compact` handlers.
 */
import type { CompactionEntry, ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

/** `details` key marking a compaction the fork produced through a boundary draft. */
export const BOUNDARY_MARKER = "context-manager.boundary";

/** True for a persisted compaction entry (or `session_compact` payload) carrying the boundary marker. */
export function isBoundaryCompaction(entry: unknown): entry is CompactionEntry {
  if (typeof entry !== "object" || entry === null) return false;
  const e = entry as { type?: unknown; details?: unknown };
  if (e.type !== undefined && e.type !== "compaction") return false;
  const details = e.details;
  return typeof details === "object" && details !== null && (details as Record<string, unknown>)[BOUNDARY_MARKER] === true;
}

/** Boundary compactions already handled, per session and per piece of work (`name`). */
const handled = new WeakMap<object, Map<string, Set<string>>>();

const stateFor = (sessionManager: object, name: string): { seen: Set<string>; created: boolean } => {
  let byName = handled.get(sessionManager);
  if (!byName) {
    byName = new Map();
    handled.set(sessionManager, byName);
  }
  const existing = byName.get(name);
  if (existing) return { seen: existing, created: false };
  const seen = new Set<string>();
  byName.set(name, seen);
  return { seen, created: true };
};

const boundaryCompactions = (ctx: ExtensionContext): CompactionEntry[] =>
  ctx.sessionManager.getBranch().filter((entry): entry is CompactionEntry => entry.type === "compaction" && isBoundaryCompaction(entry));

/**
 * Run `work(entry, ctx)` once for every boundary compaction persisted on the branch, at the next
 * `turn_start` or `agent_settled`. Compactions that already exist when the session is first seen
 * (at `agent_start`, e.g. a resumed session) are baselined, never replayed. `work` errors are
 * swallowed: post-compaction work is cosmetic and must never break a run.
 */
export function onBoundaryCompactions(
  pi: Pick<ExtensionAPI, "on">,
  name: string,
  work: (entry: CompactionEntry, ctx: ExtensionContext) => void | Promise<void>,
): void {
  const run = async (ctx: ExtensionContext): Promise<void> => {
    const { seen, created } = stateFor(ctx.sessionManager, name);
    const found = boundaryCompactions(ctx);
    if (created) {
      for (const entry of found) seen.add(entry.id); // first sighting: nothing of this process's own yet
      return;
    }
    for (const entry of found) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
      try {
        await work(entry, ctx);
      } catch {
        /* cosmetic only */
      }
    }
  };
  pi.on("agent_start", (_event, ctx) => {
    const { seen, created } = stateFor(ctx.sessionManager, name);
    if (!created) return;
    for (const entry of boundaryCompactions(ctx)) seen.add(entry.id);
  });
  pi.on("turn_start", (_event, ctx) => run(ctx));
  pi.on("agent_settled", (_event, ctx) => run(ctx));
}
