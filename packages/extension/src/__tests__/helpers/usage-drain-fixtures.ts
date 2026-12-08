/**
 * Fixtures for the bridge usage-drain suites: `usage` (a usage payload), `makeSm` (fake pi session manager;
 * `getEntries()` returns a copy, like pi's) and `usageEntry` (a `cache_warm` usage entry). Shared by
 * `usage-drain.test.ts` and its budget sibling.
 *
 * See change: migrate-budget-assertions (B-ext-18).
 */

export const usage = (u: { input?: number; output?: number; cacheRead?: number; cacheWrite?: number; totalTokens?: number; cost?: number }) => ({
  input: u.input ?? 0,
  output: u.output ?? 0,
  cacheRead: u.cacheRead ?? 0,
  cacheWrite: u.cacheWrite ?? 0,
  totalTokens: u.totalTokens ?? 0,
  cost: { total: u.cost ?? 0 },
});

/** Fake pi session manager: `getEntries()` returns a copy, like pi's. */
export function makeSm(sessionId: string, initial: any[] = []) {
  const entries = [...initial];
  let file: string | undefined;
  return {
    entries,
    getSessionId: () => sessionId,
    getEntries: () => entries.slice(),
    getBranch: () => entries.slice(),
    getSessionFile: () => file,
    getSessionDir: () => undefined,
    setFile: (f: string) => { file = f; },
    append: (e: any) => { entries.push(e); },
  };
}

export const usageEntry = (id: string, cacheRead = 50000, cost = 0.015) => ({
  type: "usage", id, kind: "cache_warm", provider: "anthropic", model: "claude-sonnet-4", usage: usage({ cacheRead, cost }),
});
