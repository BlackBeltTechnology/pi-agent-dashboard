// Git `context_get` and the missing provider (test-plan #E37, K10): `context_get {scope:"git", ref:"pr/12"}` has
// `kb_get`'s text and `details` (`untrusted: true`); with no git provider bound, `context_search {scope:"git"}`
// answers `(git unavailable)` with outcome `unavailable`, never an error.
// Exemplar: packages/kb-extension/src/__tests__/git-scope-tool.test.ts. See change: context-manager-kernel (task 9.9e).
import { afterEach, describe, expect, it, vi } from "vitest";
import { getRegistry, REGISTRY_KEY } from "../registry.js";
import { bootGit, gitProject } from "./helpers/git-rig.js";
import { useLessonsRig } from "./helpers/lessons-rig.js";
import { detailsOf, get, kbCall, search, textOf } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

describe("E37: git context_get and the missing provider", () => {
  it("context_get {scope:git, ref:pr/12} equals kb_get {scope:git, path:pr/12}: text and details, untrusted", async () => {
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
