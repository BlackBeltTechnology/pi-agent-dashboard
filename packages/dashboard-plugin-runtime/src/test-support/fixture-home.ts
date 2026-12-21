/**
 * `node:os` mock body for golden tests (change: extract-roles-from-core). Vitest
 * module code sees a copy of `node:os`, and worker threads share one process
 * env, so `process.env.HOME` alone cannot isolate `os.homedir()` per test file.
 * A test file opts in with:
 *
 *   vi.mock("node:os", async (orig) =>
 *     (await import("<rel>/dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()));
 *
 * then `useTmpHome()` (alias-fixture.ts) points `homedir()` at a fresh tmp dir.
 * MUST NOT import `node:os` (it is the mocked module).
 */
const KEY = "__aliasFixtureHome";

export function setFixtureHome(home: string | undefined): void {
  (globalThis as Record<string, unknown>)[KEY] = home;
}

export function mockOsHomedir<T extends { homedir: () => string; default?: unknown }>(actual: T): T {
  const homedir = () => ((globalThis as Record<string, unknown>)[KEY] as string | undefined) ?? actual.homedir();
  const base = (actual.default ?? actual) as Record<string, unknown>;
  return { ...actual, homedir, default: { ...base, homedir } };
}
