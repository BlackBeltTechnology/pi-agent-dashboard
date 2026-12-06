// Per-scope stubs of `searchScope` for the tool suites, installed with
//   vi.mock("../scopes.js", async (orig) => (await import("./helpers/scope-stubs.js")).mockScopes(await orig()));
// A stub-only module (no kernel imports): it is loaded while `scopes.js` itself is being mocked.
// See change: context-manager-kernel (tasks 9.4, 9.9a, 9.9g).
import { vi } from "vitest";
import type { ScopeCall, ScopeName, ScopeSearchResult } from "../../scopes.js";

/** A stub result: loosely typed (a literal outcome string, hits of any shape) so a test can write fixtures inline. */
export interface StubResult {
  outcome: string;
  hits?: unknown[];
  status?: string;
}

/** Per-scope stubs of `searchScope`, installed by `vi.mock("../scopes.js", …)` through {@link mockScopes}. */
export const scopeStubs: Partial<Record<ScopeName, (args: { query: string; limit?: number; docType?: string }, call: ScopeCall) => Promise<StubResult> | StubResult>> & { calls: { scope: string; args: unknown }[] } = { calls: [] };

/** The `vi.mock` factory body: the real module, with `searchScope` routed to a stub when one is set for the scope. */
export function mockScopes(original: Record<string, unknown>): Record<string, unknown> {
  const real = original.searchScope as (scope: ScopeName, args: unknown, call: ScopeCall) => Promise<ScopeSearchResult>;
  return {
    ...original,
    searchScope: vi.fn(async (scope: ScopeName, args: { query: string }, call: ScopeCall) => {
      scopeStubs.calls.push({ scope, args });
      const stub = scopeStubs[scope];
      return stub ? stub(args, call) : real(scope, args, call);
    }),
  };
}
export const resetScopeStubs = (): void => {
  for (const k of Object.keys(scopeStubs)) if (k !== "calls") delete (scopeStubs as Record<string, unknown>)[k];
  scopeStubs.calls = [];
};
