import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import pull from "../pull.ts";
import rebase from "../rebase.ts";
import { cleanup, fakeCtx, git, gitCheckout, installFacade, rebaseMergeDir, tmpDir } from "./helpers.ts";

afterEach(cleanup);

describe("#E12 cwd guard", () => {
  const cases: Array<[string, (d: string) => void]> = [
    ["other-project", (d) => fs.writeFileSync(path.join(d, "package.json"), JSON.stringify({ name: "other-project" }))],
    ["no package.json", () => {}],
  ];
  it.each(cases)("%s → throws before any write or git command", async (_name, seed) => {
    const d = tmpDir();
    seed(d);
    const calls = installFacade();
    await expect(pull({}, fakeCtx(d))).rejects.toThrow(/not a pi-agent-dashboard checkout/);
    expect(fs.existsSync(path.join(d, ".pi/flows/state"))).toBe(false);
    expect(fs.existsSync(path.join(d, ".pi/automation"))).toBe(false);
    expect(calls.filter((c) => c.startsWith("git"))).toEqual([]);
  });
});

describe("#E13 no upstream branch", () => {
  it("rebase throws 'no upstream' instead of routing to conflict", async () => {
    const repo = gitCheckout();
    installFacade(undefined, true);
    await expect(rebase({}, fakeCtx(repo))).rejects.toThrow(/no upstream/);
    expect(fs.existsSync(rebaseMergeDir(repo))).toBe(false);
  });
});

/** Clone of a dashboard upstream with an uncommitted edit that conflicts with a new upstream commit. */
function autostashConflictRepo(): string {
  const upstream = gitCheckout();
  const repo = tmpDir();
  git(repo, "clone", "-q", upstream, ".");
  fs.writeFileSync(path.join(upstream, "f.txt"), "upstream\n");
  git(upstream, "commit", "-qam", "upstream change");
  fs.writeFileSync(path.join(repo, "f.txt"), "local edit\n");
  return repo;
}

describe("autostash restore conflicts are not reported as success", () => {
  it("rebase routes unmerged paths left by autostash to conflict", async () => {
    const repo = autostashConflictRepo();
    git(repo, "fetch", "-q");
    installFacade(undefined, true);
    expect((await rebase({}, fakeCtx(repo))).branch).toBe("conflict");
  });

  it("pull throws when autostash leaves unmerged paths", async () => {
    const repo = autostashConflictRepo();
    installFacade(undefined, true);
    await expect(pull({}, fakeCtx(repo))).rejects.toThrow(/unmerged/);
  });
});
