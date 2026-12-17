// GENERIC held-pane cap (pure policy, framework-free). A started scripted pane that leaves the screen is HELD (same
// document, no CPU); at most `cap` panes held out of view stay loaded per page. Only `view` holds count: a tab-hidden
// hold never counts and is never evicted, and nothing is evicted while a pane is fullscreen. The caller holds,
// releases and asks `evict()` for the pane to unload. The page's instance lives on `window.__mkHeld` (see
// `pageHeldRegistry`), so a module re-execution keeps its count. See change: fix-mock-site-stability (design D2).

export type HoldKind = "view" | "tab";

export interface HeldRegistry {
  /** Pane `id` became held (`at` orders the longest held). A new kind replaces the old hold. */
  hold(id: string, kind: HoldKind, at: number): void;
  /** Pane `id` is visible again, unloaded or gone. */
  release(id: string): void;
  /** While on, nothing is evicted. */
  setFullscreen(on: boolean): void;
  /** Over the cap (and not fullscreen): forget and return the longest-held `view` pane; else null. */
  evict(): string | null;
  /** Held `view` panes, longest held first. */
  held(): string[];
  readonly viewHeldCount: number;
}

const HELD_CAP = 3;

export function createHeldRegistry(cap = HELD_CAP): HeldRegistry {
  const holds = new Map<string, { kind: HoldKind; at: number }>();
  let fullscreen = false;
  const viewHeld = () => [...holds].filter(([, h]) => h.kind === "view").sort((a, b) => a[1].at - b[1].at).map(([id]) => id);
  return {
    hold(id, kind, at) { holds.set(id, { kind, at }); },
    release(id) { holds.delete(id); },
    setFullscreen(on) { fullscreen = on; },
    evict() {
      const v = viewHeld();
      if (fullscreen || v.length <= cap) return null;
      holds.delete(v[0]);
      return v[0];
    },
    held: viewHeld,
    get viewHeldCount() { return viewHeld().length; },
  };
}

/** The page's registry, kept on `window` across module re-executions (hot updates). */
export function pageHeldRegistry(): HeldRegistry {
  const w = globalThis as { __mkHeld?: HeldRegistry };
  return (w.__mkHeld ??= createHeldRegistry());
}
