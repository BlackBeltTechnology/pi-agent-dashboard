// Read-only git fetch (change: context-manager-kernel, review r7 B4): the kernel's `context_get scope:git` reads the
// existing store only — the forge sync is reserved for the provider's search. `kb_get` (no option) keeps its refresh.
import { describe, expect, it } from "vitest";
import type { CliResult } from "../git-scope/deps.js";
import { cliHttp, fakeClock, scopeFor, useGitFixture } from "./helpers/git-fixture.js";

const fx = useGitFixture();
const gitConfig = { forge: { minSyncIntervalSeconds: 1, hintedMinSyncIntervalSeconds: 1 } };
const item = (n: number, title: string) => ({ number: n, title, body: "", state: "open", user: { login: "alice" }, labels: [], created_at: "2026-09-01T00:00:00Z", updated_at: `2026-09-01T00:00:0${n % 10}Z`, pull_request: {} });
const headers = { etag: 'W/"e1"', "x-ratelimit-limit": "5000", "x-ratelimit-remaining": "4999", "x-ratelimit-reset": String(Math.floor(Date.parse("2026-10-01T13:00:00Z") / 1000)) };

function setup() {
  const dir = fx.repo({ remote: "https://github.com/a/r.git" });
  const calls: string[][] = [];
  const runCli = async (_bin: string, args: string[]): Promise<CliResult> => {
    calls.push(args);
    return args.some((a) => a.includes("/comments")) ? cliHttp(200, headers, []) : cliHttp(200, headers, [item(5, "Add cache")]);
  };
  const clock = fakeClock();
  const scope = scopeFor(fx, { resolveBin: (n: string) => `/fake/bin/${n}`, runCli, now: clock.now, gitConfig });
  return { dir, calls, clock, scope };
}

describe("git get: read-only option", () => {
  it("a read-only fetch with a due forge refresh starts no sync and no request, and renders from the existing store", async () => {
    const { dir, calls, clock, scope } = setup();
    await scope.search({ query: "cache" }, { cwd: dir }); // primes the store: one forge sync
    await scope.idle();
    const primed = calls.length;
    expect(primed).toBeGreaterThan(0);
    clock.advance(10_000); // the forge refresh is now due
    const r = await scope.get({ path: "pr/5" }, { cwd: dir }, { readOnly: true });
    await scope.idle();
    expect(calls.length).toBe(primed); // no sync, no lease work, no comments request
    expect(r.text).toContain("Add cache");
    expect(r.text).toMatch(/comments (may be stale|unavailable)/);
  });

  it("kb_get on the same setup (no option) still refreshes", async () => {
    const { dir, calls, clock, scope } = setup();
    await scope.search({ query: "cache" }, { cwd: dir });
    await scope.idle();
    const primed = calls.length;
    clock.advance(10_000);
    const r = await scope.get({ path: "pr/5" }, { cwd: dir });
    await scope.idle();
    expect(calls.length).toBeGreaterThan(primed);
    expect(r.text).toContain("Add cache");
  });
});
