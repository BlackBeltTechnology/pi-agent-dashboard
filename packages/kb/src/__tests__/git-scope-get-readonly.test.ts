// Read-only git fetch (change: context-manager-kernel, review r7 B4): the kernel's `context_get scope:git` reads the
// existing store only — the forge sync is reserved for the provider's search. `kb_get` (no option) keeps its refresh.
import { existsSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { CliResult } from "../git-scope/deps.js";
import { SqliteFtsStore } from "../sqlite-store.js";
import { cliHttp, FakeForge, fakeClock, fakeItem, git, scopeFor, useGitFixture } from "./helpers/git-fixture.js";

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

// review r9 B4: the read-only fetch never creates the Git database and never reconciles a changed remote identity.
const GH = "https://github.com/a/r.git";
const filesUnder = (d: string): string[] => (existsSync(d) ? readdirSync(d, { recursive: true, withFileTypes: false }).map(String) : []);
const dbOf = (fx2: { baseDir: string }): string => {
  const [key] = readdirSync(fx2.baseDir);
  return join(fx2.baseDir, key, "index.db");
};
/** Row counts + the recorded forge identity of the Git database (read through a plain connection, never mutating). */
const snapshotOf = (db: string) => {
  const s = new SqliteFtsStore(db);
  try {
    return s.read((raw) => ({
      chunks: Number((raw.prepare("SELECT COUNT(*) AS n FROM chunks").get() as { n: number }).n),
      items: Number((raw.prepare("SELECT COUNT(*) AS n FROM item_rows WHERE path LIKE 'pr/%' OR path LIKE 'issue/%'").get() as { n: number }).n),
      comments: Number((raw.prepare("SELECT COUNT(*) AS n FROM git_comments").get() as { n: number }).n),
      identity: (raw.prepare("SELECT value FROM git_meta WHERE key='forge.identity'").get() as { value: string } | undefined)?.value ?? null,
    }));
  } finally {
    s.close();
  }
};

describe("git get: read-only fetch is a non-creating, non-mutating snapshot (review r9 B4)", () => {
  it("a cold fetch (no Git database yet) creates no database and no directory, and says the item is not indexed", async () => {
    const dir = fx.repo({ remote: GH });
    const scope = scopeFor(fx, { adapterFor: () => new FakeForge(), gitConfig });
    const pr = await scope.get({ path: "pr/5" }, { cwd: dir }, { readOnly: true });
    expect(pr.text).toMatch(/not indexed yet: pr\/5/);
    expect(pr.details).toMatchObject({ found: false });
    const commit = await scope.get({ path: "commit/abcdef1" }, { cwd: dir }, { readOnly: true });
    expect(commit.text).toMatch(/not (found|indexed yet): commit\/abcdef1/);
    await scope.idle();
    expect(filesUnder(fx.baseDir)).toEqual([]); // nothing created: no db, no WAL sidecars, no repo dir
  });

  it("after a remote switch the old remote's PR is not served and nothing is reconciled (rows, comments, identity unchanged); commits are still served", async () => {
    const dir = fx.repo({ remote: GH });
    const forge = new FakeForge();
    forge.items = [fakeItem("pr", 1, "item quokka")];
    const primer = scopeFor(fx, { adapterFor: () => forge, gitConfig });
    await primer.search({ query: "quokka" }, { cwd: dir });
    await primer.get({ path: "pr/1" }, { cwd: dir }); // caches the comments row (kb_get path)
    await primer.shutdown();
    const sha = git(dir, "rev-parse", "HEAD").trim().slice(0, 8);
    const db = dbOf(fx);
    const before = snapshotOf(db);
    expect(before.items).toBeGreaterThan(0);
    expect(before.comments).toBeGreaterThan(0);
    expect(before.identity).toContain("a/r");
    git(dir, "remote", "set-url", "origin", "https://github.com/b/r.git");
    const stat = statSync(db);

    const scope = scopeFor(fx, { adapterFor: () => new FakeForge(), gitConfig });
    const pr = await scope.get({ path: "pr/1" }, { cwd: dir }, { readOnly: true });
    expect(pr.text).not.toContain("quokka");
    expect(pr.details).toMatchObject({ found: false });
    const commit = await scope.get({ path: `commit/${sha}` }, { cwd: dir }, { readOnly: true });
    expect(commit.details).toMatchObject({ found: true });
    expect(commit.text).toContain("initial commit");
    await scope.idle();

    expect(snapshotOf(db)).toEqual(before); // no reconcile: the old rows, comments and recorded identity are intact
    expect(statSync(db).size).toBe(stat.size);
  });

  it("an unchanged remote still serves the cached PR with its cached comments from the snapshot", async () => {
    const dir = fx.repo({ remote: GH });
    const forge = new FakeForge();
    forge.items = [fakeItem("pr", 1, "item quokka")];
    const primer = scopeFor(fx, { adapterFor: () => forge, gitConfig });
    await primer.search({ query: "quokka" }, { cwd: dir });
    const viaKb = await primer.get({ path: "pr/1" }, { cwd: dir });
    await primer.shutdown();
    const scope = scopeFor(fx, { adapterFor: () => new FakeForge(), gitConfig });
    const ro = await scope.get({ path: "pr/1" }, { cwd: dir }, { readOnly: true });
    expect(ro.text).toContain("item quokka");
    expect(ro.text).toContain("looks good"); // the cached comment
    expect(ro.details).toMatchObject({ found: true });
    expect(viaKb.text).toContain("item quokka");
  });
});
