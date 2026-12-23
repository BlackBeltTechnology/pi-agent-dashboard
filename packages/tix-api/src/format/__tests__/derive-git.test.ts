import { expect, it } from "vitest";
import { check, create, type Files, text, tree } from "./helpers/fixture.js";
import { withRepo } from "./helpers/git.js";

const PATH = "modules/sub/openspec/changes/x";
const linked = (extra: Record<string, string>): Files => tree({ tickets: { "T-1": { events: [create(), { op: "link", change: "x", path: PATH }] } }, extra });

it("warns about a change in an uninitialised submodule and derives the same (E112)", () => {
  withRepo((repo) => {
    const files = linked({});
    const sha = repo.commit(files);
    repo.git("update-index", "--add", "--cacheinfo", `160000,${sha},modules/sub`);
    repo.git("commit", "-qm", "gitlink");
    expect(repo.git("ls-tree", "HEAD", "modules/sub")).toContain("commit");
    expect(repo.check("HEAD")).toMatchObject([{ rule: "change-path-missing", severity: "warning" }]);
    const present = linked({ [`${PATH}/proposal.md`]: "x" });
    expect(check(present)).toEqual([]);
    expect(text(present, "tickets/T-1/relations.md")).toBe(text(files, "tickets/T-1/relations.md"));
  });
});

it("accepts a whole tree checked out with CRLF (X38)", () => {
  withRepo((repo) => {
    const files = tree({
      tickets: { "T-1": { events: [create(), { op: "link", pr: "https://github.com/o/r/pull/7" }], comments: "### 2026-11-05 10:00 · Jane Doe · c-1\nthemes: decision\n\nx\n", attachments: [["1", "a", "https://x.example/a", "", "text/plain", "", "Jane Doe", "2026-11-06T10:00:00Z"]] } },
    });
    repo.commit(files);
    repo.git("config", "core.autocrlf", "true");
    repo.git("rm", "-rq", "--cached", ".");
    repo.git("reset", "-q", "--hard");
    const worktree: Files = new Map([...files.keys()].map((p) => [p, repo.readWorktree(p)]));
    for (const name of ["ticket.md", "relations.md", "comments.md", "attachments.md"]) expect(text(worktree, `tickets/T-1/${name}`)).toMatch(/^---\r\n[\s\S]*\r\n$/);
    expect(check(worktree)).toEqual([]);
  });
});
