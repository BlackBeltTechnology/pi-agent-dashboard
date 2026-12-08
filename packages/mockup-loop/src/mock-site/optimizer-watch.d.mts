// Types for optimizer-watch.mjs (see change: harden-mock-site-lifecycle).
export declare const OUTDATED_MSG: string;
export declare const PROCESSING_MSG: string;
export declare const CLOSED_MSG: string;
export declare function restartLimiter(): { restarts: number[] };
export declare function parseDepRequest(url: string): { path: string; v: string } | null;
export interface OptimizerSnapshot {
  outdated: number; processing: number; outdatedRequest: number; restarts: number;
  /** A stale-hash 504 was seen in the last 30 s. */
  recentOutdated: boolean;
  lastKind: string | null;
  /** Human reason the optimizer makes the site `degraded`, else null. */
  degraded: string | null;
}
export declare function createOptimizerWatch(deps?: { now?: () => number; currentHash?: (depPath: string) => string | undefined; restart?: () => unknown; cacheDir?: string }): {
  observe(url: string, status: number, statusMessage: string): void;
  snapshot(): OptimizerSnapshot;
};
