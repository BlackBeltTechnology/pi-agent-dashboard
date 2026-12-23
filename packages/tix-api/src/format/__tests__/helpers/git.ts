/** Real temporary git repositories: branches, merges with the template's merge drivers, trees read from commits. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { type CheckTreeOptions, checkTree, type Diagnostic, type EntryType, type TreeRef } from "../../index.js";
import { adapter, type Files, template } from "./fixture.js";

const ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_SYSTEM: "/dev/null",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

export class Repo {
  readonly dir = mkdtempSync(join(tmpdir(), "tix-api-git-"));

  constructor() {
    this.git("init", "-q", "-b", "develop");
    this.git("config", "core.autocrlf", "false");
  }

  git(...args: string[]): string {
    return execFileSync("git", args, { cwd: this.dir, env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 1 << 28 });
  }

  write(files: Iterable<[string, string | Uint8Array]>): void {
    for (const [path, content] of files) {
      mkdirSync(dirname(join(this.dir, path)), { recursive: true });
      writeFileSync(join(this.dir, path), content);
    }
  }

  readWorktree(path: string): Uint8Array {
    return new Uint8Array(readFileSync(join(this.dir, path)));
  }

  /** Make the commit's tree exactly `files`, plus the template's `.gitattributes` without its LFS line. */
  commit(files: Files, message = "c"): string {
    if (spawnSync("git", ["rev-parse", "-q", "--verify", "HEAD"], { cwd: this.dir, env: ENV }).status === 0) this.git("rm", "-rqf", ".");
    this.write(files);
    this.write([[".gitattributes", `${template("gitattributes").split("\n").filter((l) => !l.includes("lfs")).join("\n")}\n`]]);
    this.git("add", "-A");
    this.git("commit", "-q", "--allow-empty", "-m", message);
    return this.git("rev-parse", "HEAD").trim();
  }

  /** Merge into the current branch. Returns the paths left in conflict; the merge is then not committed. */
  merge(branch: string): string[] {
    const { status } = spawnSync("git", ["merge", "-q", "--no-edit", branch], { cwd: this.dir, env: ENV });
    return status === 0 ? [] : this.git("diff", "--name-only", "--diff-filter=U").split("\n").filter(Boolean);
  }

  /** Files and entry types of a commit, read from its blobs. */
  read(rev: string): { files: Files; types: Record<string, EntryType> } {
    const files: Files = new Map();
    const types: Record<string, EntryType> = {};
    const entries = this.git("ls-tree", "-rz", rev).split("\0").filter(Boolean);
    const parsed = entries.map((e) => /^(\d+) \w+ (\w+)\t([\s\S]*)$/.exec(e) as RegExpExecArray).map(([, mode, sha, path]) => ({ mode, sha, path }));
    const input = parsed.filter((e) => e.mode !== "160000").map((e) => `${e.sha}\n`).join("");
    const out = execFileSync("git", ["cat-file", "--batch"], { cwd: this.dir, env: ENV, input, maxBuffer: 1 << 28 });
    let at = 0;
    for (const { mode, path } of parsed) {
      if (mode === "160000") {
        files.set(path, "");
        types[path] = "directory";
        continue;
      }
      const eol = out.indexOf(10, at);
      const size = Number(out.subarray(at, eol).toString().split(" ")[2]);
      files.set(path, new Uint8Array(out.subarray(eol + 1, eol + 1 + size)));
      if (mode === "120000") types[path] = "symlink";
      at = eol + 1 + size + 1;
    }
    return { files, types };
  }

  ref(rev: string): TreeRef {
    const { files, types } = this.read(rev);
    return { adapter: adapter(files, { types }), trackedFiles: [...files.keys()] };
  }

  check(rev: string, options: { base?: string; mergeBase?: string } & Omit<CheckTreeOptions, "base" | "mergeBase"> = {}): Diagnostic[] {
    const { base, mergeBase, ...rest } = options;
    const { adapter: a, trackedFiles } = this.ref(rev);
    return checkTree(a, trackedFiles, {
      ...rest,
      ...(base ? { base: this.ref(base) } : {}),
      ...(mergeBase ? { mergeBase: this.ref(mergeBase) } : {}),
    });
  }

  remove(): void {
    rmSync(this.dir, { recursive: true, force: true });
  }
}

export function withRepo<T>(run: (repo: Repo) => T): T {
  const repo = new Repo();
  try {
    return run(repo);
  } finally {
    repo.remove();
  }
}

/** Check `head` against `base`, both read back from commits. */
export const checkLanding = (base: Files, head: Files, options: Omit<CheckTreeOptions, "base" | "mergeBase"> = {}): Diagnostic[] =>
  withRepo((repo) => {
    const before = repo.commit(base);
    return repo.check(repo.commit(head), { ...options, base: before });
  });

/** Two branches cut from `base`: `ours` lands on develop first, `theirs` is merged on top. */
export function mergeBranches(base: Files, ours: Files, theirs: Files) {
  return withRepo((repo) => {
    const cut = repo.commit(base);
    repo.git("switch", "-qc", "ours");
    const tip = repo.commit(ours);
    repo.git("switch", "-qc", "theirs", cut);
    repo.commit(theirs);
    repo.git("switch", "-q", "ours");
    const conflicts = repo.merge("theirs");
    // Conflicting derived files are regenerated and comments unioned by the producer; keep the raw result.
    if (conflicts.length > 0) {
      repo.git("add", "-A");
      repo.git("commit", "-qm", "merge");
    }
    return { conflicts, merged: repo.read("HEAD").files, tip: repo.ref(tip), cut: repo.ref(cut) };
  });
}
