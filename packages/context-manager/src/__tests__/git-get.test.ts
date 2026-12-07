// Git `context_get` and the missing provider (test-plan #E37, K10): `context_get {scope:"git", ref:"pr/12"}` has
// `kb_get`'s text and `details` (`untrusted: true`); with no git provider bound, `context_search {scope:"git"}`
// answers `(git unavailable)` with outcome `unavailable`, never an error.
// Exemplar: packages/kb-extension/src/__tests__/git-scope-tool.test.ts. See change: context-manager-kernel (task 9.9e).
import { afterEach, describe, expect, it, vi } from "vitest";
import { getRegistry, REGISTRY_KEY } from "../registry.js";
import { bootGit, countingForge, gitProject } from "./helpers/git-rig.js";
import { useLessonsRig } from "./helpers/lessons-rig.js";
import { detailsOf, get, kbCall, search, textOf } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const pr12 = (): ReturnType<typeof countingForge> =>
  countingForge([
    { kind: "pr", number: 12, title: "token handling pr", body: "", state: "open", author: "alice", labels: [], createdAt: "2026-09-01T00:00:00Z", updatedAt: "2026-09-01T00:00:12Z" },
  ]);

describe("E37: git context_get and the missing provider", () => {
  it("Scenario: Git ref: context_get {scope:git, ref:pr/12} over the same indexed snapshot equals kb_get {scope:git, path:pr/12}: text and details, untrusted", async () => {
    gitProject(rig);
    const fake = await bootGit(rig);
    await search(fake, { query: "token", scope: "git", kind: "pr" }); // syncs the PR into the git store
    const kb = await kbCall(fake, "kb_get", { scope: "git", path: "pr/12" });
    const ctx = await get(fake, { scope: "git", ref: "pr/12" });
    expect(textOf(kb)).toContain("token handling pr");
    expect(textOf(ctx)).toBe(textOf(kb));
    expect(detailsOf(ctx)).toEqual(detailsOf(kb));
    expect(detailsOf(ctx).untrusted).toBe(true);
  });

  it("Scenario: Git ref on a cold or stale index (cold): context_get returns kb's not-indexed text and starts no forge sync; kb_get on the same setup refreshes", async () => {
    gitProject(rig);
    const forge = pr12();
    const fake = await bootGit(rig, [], { forge: forge.adapter }); // nothing was searched: the git index does not hold pr/12
    const ctx = await get(fake, { scope: "git", ref: "pr/12" });
    await new Promise((r) => setTimeout(r, 100)); // a background refresh would have reached the forge by now
    expect(textOf(ctx)).toContain("not indexed yet");
    expect(forge.calls).toEqual({ list: 0, comments: 0 });
    const kb = await kbCall(fake, "kb_get", { scope: "git", path: "pr/12" });
    expect(forge.calls.list).toBeGreaterThan(0); // kb_get keeps its refreshing behaviour
    expect(textOf(kb)).toContain("token handling pr");
  });

  it("Scenario: Git ref on a cold or stale index (stale): comments due a refresh → context_get returns the cached comments and fetches none; kb_get fetches", async () => {
    gitProject(rig);
    const forge = pr12();
    let clock = Date.now();
    const fake = await bootGit(rig, [], { forge: forge.adapter, now: () => clock });
    await search(fake, { query: "token", scope: "git", kind: "pr" }); // PR 12 enters the index
    expect(textOf(await kbCall(fake, "kb_get", { scope: "git", path: "pr/12" }))).toContain("comment 1"); // its comments are cached
    expect(forge.calls.comments).toBe(1);
    clock += 3_600_000; // the cached comments and the forge data are now due a refresh
    const before = { ...forge.calls };

    const ctx = await get(fake, { scope: "git", ref: "pr/12" });
    await new Promise((r) => setTimeout(r, 100));
    expect(textOf(ctx)).toContain("comment 1"); // the cached comments
    expect(textOf(ctx)).not.toContain("comment 2");
    expect(forge.calls).toEqual(before); // no sync, no comment fetch

    const kb = await kbCall(fake, "kb_get", { scope: "git", path: "pr/12" });
    expect(textOf(kb)).toContain("comment 2"); // kb_get refreshes the comments
    expect(forge.calls.comments).toBe(2);
  });

  it("without a git provider: (git unavailable), outcome unavailable, no error", async () => {
    gitProject(rig);
    const fake = await bootGit(rig);
    delete getRegistry()?.slots.get(fake.ctx.sessionManager)?.providers["kb-extension"].gitSearch;
    delete getRegistry()?.slots.get(fake.ctx.sessionManager)?.providers["kb-extension"].gitGet;
    const r = await search(fake, { query: "token", scope: "git" });
    expect(textOf(r)).toBe("(git unavailable)");
    expect(detailsOf(r)).toMatchObject({ outcomes: { git: "unavailable" } });
    const g = await get(fake, { scope: "git", ref: "pr/12" });
    expect(textOf(g)).toBe("(git unavailable)");
    expect(detailsOf(g).found).toBe(false);
  });
});
