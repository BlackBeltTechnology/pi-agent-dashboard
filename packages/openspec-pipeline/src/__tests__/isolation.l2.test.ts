/**
 * Isolation e2e (SEAM-I): S67–S93. `openspec-pipeline isolate <enter|integrate|finish>` runs as a real
 * `node dist/cli.js` subprocess against temp git repos with a bare `origin`; a `git` shim first on `PATH`
 * records every argv (and injects faults), `gh` / `glab` are stub executables, `HOME` is a temp dir so the
 * trust store is isolated. Registered in the L2 project (`vitest.l2.config.ts`, `*.l2.test.ts`).
 * See change: add-portable-openspec-pipeline (test-plan #S67–#S93).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { parseBranch } from "../isolate.ts";
import { type Json, git as gitOut, resolved, tmpDir } from "./helpers/config-fixture.ts";
import { ensureDist, runCli } from "./helpers/dist.ts";
import { type GitShim, gitSubcommand } from "./helpers/git-shim.ts";

const SHA = /\b[0-9a-f]{40}\b/g;
const hex = (c: string): string => c.repeat(40);

interface Opts {
  mode?: "worktree" | "branch" | "in-place";
  forgeKind?: "github" | "gitlab" | "none";
  deleteBranch?: boolean;
  pushInPlace?: boolean;
  remote?: boolean;
  branchTemplate?: string;
  harnessDown?: string;
  /** `git rebase --onto` starts a real stopped rebase, then exits 1. */
  rebaseStop?: boolean;
}

interface Ctx {
  root: string;
  work: string;
  origin: string;
  home: string;
  stubs: string;
  shim: GitShim;
  /** tmp dirs to delete besides `root`. */
  extra: string[];
}

const ctxs: Ctx[] = [];
const sh = (cwd: string, ...a: string[]) => gitOut(cwd, ...a);
const sha = (cwd: string, ref: string) => sh(cwd, "rev-parse", ref);
const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};

beforeAll(() => {
  ensureDist();
  for (const [k, v] of Object.entries({ GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" })) {
    process.env[k] = v;
  }
});

/** S93 invariants hold for every isolation run: no `reset` / `clean`, `entry.json` never in the work tree. */
afterEach(() => {
  for (const c of ctxs.splice(0)) {
    try {
      const subs = c.shim.subcommands();
      expect(subs).not.toContain("reset");
      expect(subs).not.toContain("clean");
      for (const dir of [c.work, ...worktreeDirs(c)]) {
        if (!fs.existsSync(dir)) continue;
        expect(sh(dir, "status", "--porcelain")).not.toContain("entry.json");
        const gd = sh(dir, "rev-parse", "--absolute-git-dir");
        for (const f of listFiles(path.join(gd, "ship-it"))) expect(f.startsWith(gd + path.sep)).toBe(true);
      }
    } finally {
      c.shim.dispose();
      for (const d of [c.root, c.home, ...c.extra]) fs.rmSync(d, { recursive: true, force: true });
    }
  }
});
afterAll(() => {
  for (const c of ctxs.splice(0)) c.shim.dispose();
});

function worktreeDirs(c: Ctx): string[] {
  return fs.existsSync(c.work) ? sh(c.work, "worktree", "list", "--porcelain").split("\n").filter((l) => l.startsWith("worktree ")).map((l) => l.slice(9)) : [];
}
function listFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listFiles(path.join(dir, e.name)) : [path.join(dir, e.name)]));
}


/**
 * A POSIX-`sh` git wrapper (the node-based `helpers/git-shim.ts` costs ~50 ms per call, which made the
 * suite exceed its time budget): logs argv (unit-separator joined) and delegates. With `rebaseStop`, a
 * `git rebase --onto …` starts a real interactive rebase that stops at a `break`, then exits 1.
 */
function makeFastShim(root: string, realGit: string, rebaseStop: boolean): GitShim {
  const dir = path.join(root, "shimbin");
  const log = path.join(dir, "calls.log");
  const editor = path.join(dir, "seq-editor.sh");
  write(editor, `#!/bin/sh\nprintf 'break\\n' | cat - "$1" > "$1.n" && mv "$1.n" "$1"\n`);
  fs.chmodSync(editor, 0o755);
  const stop = rebaseStop
    ? `if [ "$1" = rebase ]; then for a in "$@"; do if [ "$a" = --onto ]; then\n  GIT_SEQUENCE_EDITOR='${editor}' ${JSON.stringify(realGit)} rebase -i "\${@:2}" >/dev/null 2>&1\n  echo "git-wrapper: rebase stopped" >&2; exit 1\nfi; done; fi\n`
    : "";
  write(
    path.join(dir, "git"),
    `#!/bin/bash\n{ for a in "$@"; do printf '%s\\037' "$a"; done; printf '\\n'; } >> ${JSON.stringify(log)}\n${stop}exec ${JSON.stringify(realGit)} "$@"\n`,
  );
  fs.chmodSync(path.join(dir, "git"), 0o755);
  const calls = (): string[][] =>
    fs.existsSync(log)
      ? fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => l.split("\u001f").slice(0, -1))
      : [];
  return {
    binDir: dir,
    env: (base = process.env) => ({ ...base, PATH: `${dir}${path.delimiter}${base.PATH ?? ""}` }),
    calls,
    subcommands: () => calls().map((a) => gitSubcommand(a) ?? ""),
    dispose: () => undefined,
  };
}

function makeCtx(o: Opts = {}): Ctx {
  const mode = o.mode ?? "branch";
  const root = tmpDir("iso-");
  const home = tmpDir("iso-home-");
  const stubs = path.join(root, "stubs");
  fs.mkdirSync(stubs);
  for (const bin of ["gh", "glab"]) {
    write(
      path.join(stubs, bin),
      `#!/bin/sh\necho "$@" >> "$STUBS/${bin}.log"\nif [ -f "$STUBS/${bin}.exit" ]; then cat "$STUBS/${bin}.err" >&2; exit "$(cat "$STUBS/${bin}.exit")"; fi\ncat "$STUBS/${bin}.json"\n`,
    );
    fs.chmodSync(path.join(stubs, bin), 0o755);
  }
  const origin = path.join(root, "origin.git");
  const work = path.join(root, "work");
  const config: Json = {
    version: 1,
    git: { baseBranch: "main", pushInPlace: o.pushInPlace ?? false, ...(o.branchTemplate ? { branchTemplate: o.branchTemplate } : {}) },
    isolation: { mode },
    forge: { kind: o.forgeKind ?? (mode === "in-place" ? "none" : "github"), ...(o.deleteBranch === undefined ? {} : { deleteBranch: o.deleteBranch }) },
    ...(o.harnessDown ? { harness: { enabled: true, up: "true", down: o.harnessDown } } : {}),
  };
  fs.mkdirSync(work);
  sh(work, "init", "-q", "-b", "main");
  write(path.join(work, ".pi", "openspec-pipeline.json"), JSON.stringify(config, null, 2));
  for (const f of ["a.txt", "b.txt", "c.txt"]) write(path.join(work, f), "base\n");
  write(path.join(work, "conflict.txt"), "line1\nline2\n");
  write(path.join(work, ".git", "info", "exclude"), ".worktrees\n");
  sh(work, "add", "-A");
  sh(work, "commit", "-q", "-m", "init");
  if (o.remote !== false) {
    sh(root, "init", "-q", "--bare", "-b", "main", origin);
    sh(work, "remote", "add", "origin", origin);
    sh(work, "push", "-q", "-u", "origin", "main");
  }

  const realGit = execFileSync("which", ["git"], { encoding: "utf8" }).trim();
  const shim = makeFastShim(root, realGit, o.rebaseStop === true);
  const c: Ctx = { root, work, origin, home, stubs, shim, extra: [] };
  ctxs.push(c);
  if (o.harnessDown) grant(c);
  return c;
}

/** Trust the config's `commandsHash` for the main worktree root (keyed like `trust --grant`). */
function grant(c: Ctx): void {
  const { commandsHash } = resolved({ root: c.work, home: c.home }, ["--json"], c.work);
  const file = path.join(c.home, ".pi", "openspec-pipeline-trust.json");
  write(file, JSON.stringify({ [`${c.work}\u0000${commandsHash}`]: true }));
}

function run(c: Ctx, args: string[], cwd = c.work) {
  const env = { ...process.env, HOME: c.home, STUBS: c.stubs, PATH: `${c.shim.binDir}${path.delimiter}${c.stubs}${path.delimiter}${process.env.PATH}` };
  const r = runCli(["isolate", ...args], { cwd, env, timeout: 60000 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, all: `${r.stdout}\n${r.stderr}` };
}

const forge = (c: Ctx, bin: "gh" | "glab", reply: unknown) => {
  write(path.join(c.stubs, `${bin}.json`), typeof reply === "string" ? reply : JSON.stringify(reply));
};
const stubCalls = (c: Ctx, bin: "gh" | "glab"): string[] => {
  const f = path.join(c.stubs, `${bin}.log`);
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean) : [];
};
const entryFile = (c: Ctx, change = "add-x", cwd = c.work) => path.join(sh(cwd, "rev-parse", "--absolute-git-dir"), "ship-it", change, "entry.json");
const entry = (c: Ctx, change = "add-x", cwd = c.work) => JSON.parse(fs.readFileSync(entryFile(c, change, cwd), "utf8")) as Record<string, unknown>;
const snap = (c: Ctx, cwd = c.work) => ({
  head: sha(cwd, "HEAD"),
  branches: sh(cwd, "branch", "--list"),
  entryDir: fs.existsSync(path.join(sh(cwd, "rev-parse", "--absolute-git-dir"), "ship-it")) ? listFiles(path.join(sh(cwd, "rev-parse", "--absolute-git-dir"), "ship-it")) : [],
});

/** Commit the planning artifacts of `change` on the current branch (unpushed). */
function planning(c: Ctx, change: string, cwd = c.work): string {
  const dir = path.join(cwd, "openspec", "changes", change);
  for (const f of ["proposal", "design", "tasks", "test-plan"]) write(path.join(dir, `${f}.md`), `# ${f} ${change}\n`);
  write(path.join(dir, "specs", "a", "spec.md"), "## ADDED Requirements\n");
  sh(cwd, "add", "-A");
  sh(cwd, "commit", "-q", "-m", `plan ${change}`);
  return sha(cwd, "HEAD");
}

/** Commit `files` on origin's main from a throw-away clone (a squash merge / someone else's push). */
function remoteCommit(c: Ctx, files: Record<string, string>, msg = "remote"): string {
  const clone = tmpDir("iso-clone-");
  c.extra.push(clone);
  sh(clone, "clone", "-q", c.origin, "w");
  const w = path.join(clone, "w");
  for (const [f, t] of Object.entries(files)) write(path.join(w, f), t);
  sh(w, "add", "-A");
  sh(w, "commit", "-q", "-m", msg);
  sh(w, "push", "-q", "origin", "main");
  return sha(w, "HEAD");
}

const archived = (change: string) => ({
  [`openspec/changes/archive/2026-01-02-${change}/proposal.md`]: "archived\n",
  "impl.txt": "impl\n",
});

/** Branch-mode run up to the point where `finish` is due: planning commit, enter, one impl commit. */
function shipReady(c: Ctx, change = "add-x") {
  const planningRef = planning(c, change);
  expect(run(c, ["enter", "--change", change]).status).toBe(0);
  write(path.join(c.work, "impl.txt"), "impl\n");
  sh(c.work, "add", "-A");
  sh(c.work, "commit", "-q", "-m", "impl");
  return { planningRef, tip: sha(c.work, `os/${change}`) };
}

const subs = (c: Ctx) => c.shim.subcommands();
const argvOf = (c: Ctx, sub: string) => c.shim.calls().filter((a) => a.includes(sub));

// =================================================================== enter

describe("S67 branch mode carries the planning commit", () => {
  it("creates os/add-x from local main and writes the entry record", () => {
    const c = makeCtx();
    const planningRef = planning(c, "add-x");
    const r = run(c, ["enter", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(sh(c.work, "branch", "--show-current")).toBe("os/add-x");
    const tree = sh(c.work, "ls-tree", "-r", "--name-only", "os/add-x").split("\n");
    for (const f of ["proposal", "design", "tasks", "test-plan"]) expect(tree).toContain(`openspec/changes/add-x/${f}.md`);
    expect(tree).toContain("openspec/changes/add-x/specs/a/spec.md");
    expect(planningRef).toBe(sha(c.work, "main"));
    const e = entry(c);
    expect(e).toMatchObject({ mode: "branch", branch: "os/add-x", planningRef, startRef: planningRef });
    expect(entryFile(c)).toBe(path.join(sh(c.work, "rev-parse", "--absolute-git-dir"), "ship-it", "add-x", "entry.json"));
  });
});

describe("S68 dirty tree refused on first entry", () => {
  it.each([
    ["modified tracked", "a.txt", (w: string) => write(path.join(w, "a.txt"), "changed\n")],
    ["untracked", "b-new.txt", (w: string) => write(path.join(w, "b-new.txt"), "x\n")],
    ["staged", "c.txt", (w: string) => { write(path.join(w, "c.txt"), "staged\n"); sh(w, "add", "c.txt"); }],
  ])("%s", (_n, file, dirty) => {
    const c = makeCtx();
    planning(c, "add-x");
    dirty(c.work);
    const before = snap(c);
    const r = run(c, ["enter", "--change", "add-x"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(file);
    expect(snap(c)).toEqual(before);
    expect(fs.existsSync(entryFile(c))).toBe(false);
    expect(subs(c)).not.toContain("switch");
  });
});

describe("S69 resume on the change branch with a dirty tree", () => {
  it("does not refuse and leaves HEAD and the record unchanged", () => {
    const c = makeCtx();
    planning(c, "add-x");
    expect(run(c, ["enter", "--change", "add-x"]).status).toBe(0);
    const recorded = fs.readFileSync(entryFile(c), "utf8");
    write(path.join(c.work, "SHIP_IT_BLOCKED.md"), "blocked\n");
    write(path.join(c.work, "a.txt"), "wip\n");
    const head = sha(c.work, "HEAD");
    const r = run(c, ["enter", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(sha(c.work, "HEAD")).toBe(head);
    expect(fs.readFileSync(entryFile(c), "utf8")).toBe(recorded);
  });
});

describe("S70 an entry record without a matching branch is not a resume", () => {
  it("refuses a dirty tree on main", () => {
    const c = makeCtx();
    planning(c, "add-x");
    expect(run(c, ["enter", "--change", "add-x"]).status).toBe(0);
    sh(c.work, "switch", "-q", "main");
    write(path.join(c.work, "a.txt"), "dirty\n");
    const before = snap(c);
    const r = run(c, ["enter", "--change", "add-x"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("a.txt");
    expect(snap(c)).toEqual(before);
  });
});

describe("S71 detached HEAD", () => {
  it.each(["branch", "in-place"] as const)("%s mode refuses", (mode) => {
    const c = makeCtx({ mode });
    sh(c.work, "checkout", "-q", "--detach");
    const before = snap(c);
    const r = run(c, ["enter", "--change", "add-x"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("detached HEAD");
    expect(snap(c)).toEqual(before);
  });
  it("worktree mode is not refused by this rule", () => {
    const c = makeCtx({ mode: "worktree" });
    const wt = path.join(c.work, ".worktrees", "os-add-x");
    sh(c.work, "worktree", "add", "-q", "--detach", wt);
    const r = run(c, ["enter", "--change", "add-x"], wt);
    expect(r.status, r.all).toBe(0);
    expect(r.stderr).not.toContain("detached");
  });
});

describe("S72 branch mode derives the change from branchTemplate", () => {
  it.each([
    ["os/{change}", "os/add-x"],
    ["feat/{change}", "feat/add-x"],
  ])("template %s on %s", (branchTemplate, branch) => {
    const c = makeCtx({ branchTemplate });
    planning(c, "add-x");
    sh(c.work, "switch", "-q", "-c", branch);
    const r = run(c, ["enter"]);
    expect(r.status, r.all).toBe(0);
    expect(entry(c)).toMatchObject({ change: "add-x", branch });
  });
  it.each(["main", "random", "os/Bad_Name"])("on %s without --change", (branch) => {
    const c = makeCtx();
    if (branch !== "main") sh(c.work, "switch", "-q", "-c", branch);
    const before = snap(c);
    const r = run(c, ["enter"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("--change");
    expect(r.stderr).toContain("os/{change}");
    expect(snap(c)).toEqual(before);
  });
  it("parseBranch: empty and invalid change slots do not match", () => {
    expect(parseBranch("os/{change}", "os/")).toBeNull();
    expect(parseBranch("os/{change}", "os/Bad_Name")).toBeNull();
    expect(parseBranch("os/{change}", "os/add-x")).toBe("add-x");
    expect(parseBranch("feat/{change}-wip", "feat/add-x-wip")).toBe("add-x");
  });
});

describe("S73 in-place needs a change name", () => {
  it("requires --change; records startRef; no branch, no remote", () => {
    const c = makeCtx({ mode: "in-place", remote: false });
    const before = snap(c);
    const no = run(c, ["enter"]);
    expect(no.status).not.toBe(0);
    expect(no.stderr).toContain("--change");
    expect(snap(c)).toEqual(before);
    const r = run(c, ["enter", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(entry(c)).toMatchObject({ mode: "in-place", startRef: before.head });
    expect(sh(c.work, "branch", "--list")).toBe(before.branches);
  });
});

describe("S74 --mode transition matrix", () => {
  const modes = ["worktree", "branch", "in-place"] as const;
  for (const configured of modes) {
    for (const requested of modes) {
      it(`${configured} → ${requested}`, () => {
        const c = makeCtx({ mode: configured });
        planning(c, "add-x");
        const before = snap(c);
        const r = run(c, ["enter", "--change", "add-x", "--mode", requested]);
        const ok = configured === requested || (configured === "worktree" && requested === "branch");
        if (ok) {
          expect(r.status, r.all).toBe(0);
          expect(entry(c).mode).toBe(configured === "worktree" && requested === "branch" ? "branch" : configured);
        } else {
          expect(r.status).not.toBe(0);
          expect(r.stderr).toContain(requested);
          expect(r.stderr).toContain(configured);
          expect(snap(c)).toEqual(before);
        }
      });
    }
  }
});

describe("S75 hostile CLI values are rejected before any git call", () => {
  it.each([
    [["enter", "--change", "x;touch PWN"]],
    [["enter", "--change", "-rf"]],
    [["enter", "--change", "add-x", "--mode", "--upload-pack=x"]],
    [["finish", "--change", "$(touch PWN)"]],
  ])("%j", (args) => {
    const c = makeCtx();
    const pwn = path.join(c.root, "PWN");
    const r = run(c, args.map((a) => a.replace("PWN", pwn)));
    expect(r.status).toBe(2);
    expect(c.shim.calls()).toEqual([]);
    expect(fs.existsSync(pwn)).toBe(false);
  });
});

describe("S76 one change per checkout", () => {
  it("branch mode refuses a second change while another has uncommitted work", () => {
    const c = makeCtx();
    planning(c, "a-one");
    planning(c, "b-two");
    expect(run(c, ["enter", "--change", "a-one"]).status).toBe(0);
    write(path.join(c.work, "a.txt"), "wip\n");
    const before = snap(c);
    const r = run(c, ["enter", "--change", "b-two"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("a-one");
    expect(snap(c)).toEqual(before);
  });
  it("worktree mode allows parallel changes", () => {
    const c = makeCtx({ mode: "worktree" });
    planning(c, "a-one");
    planning(c, "b-two");
    const wa = path.join(c.work, ".worktrees", "os-a-one");
    const wb = path.join(c.work, ".worktrees", "os-b-two");
    sh(c.work, "worktree", "add", "-q", "-b", "os/a-one", wa);
    sh(c.work, "worktree", "add", "-q", "-b", "os/b-two", wb);
    write(path.join(wa, "a.txt"), "wip\n");
    expect(run(c, ["enter"], wa).status).toBe(0);
    expect(run(c, ["enter"], wb).status).toBe(0);
    expect(entry(c, "a-one", wa).mode).toBe("worktree");
  });
});

// =================================================================== integrate

describe("S77 integrate merges baseRef", () => {
  it.each(["branch", "worktree"] as const)("%s mode", (mode) => {
    const c = makeCtx({ mode });
    planning(c, "add-x");
    let cwd = c.work;
    if (mode === "worktree") {
      cwd = path.join(c.work, ".worktrees", "os-add-x");
      sh(c.work, "worktree", "add", "-q", "-b", "os/add-x", cwd);
    }
    expect(run(c, ["enter", "--change", "add-x"], cwd).status).toBe(0);
    write(path.join(cwd, "impl.txt"), "impl\n");
    sh(cwd, "add", "-A");
    sh(cwd, "commit", "-q", "-m", "impl");
    remoteCommit(c, { "base.txt": "from base\n" });
    const r = run(c, ["integrate", "--change", "add-x"], cwd);
    expect(r.status, r.all).toBe(0);
    expect(sh(cwd, "ls-tree", "-r", "--name-only", "HEAD").split("\n")).toContain("base.txt");
    expect(sh(cwd, "rev-list", "--merges", "--count", "HEAD", "^main")).toBe("1");
    expect(subs(c)).not.toContain("rebase");
    const head = sha(cwd, "HEAD");
    expect(run(c, ["integrate", "--change", "add-x"], cwd).status).toBe(0);
    expect(sha(cwd, "HEAD")).toBe(head);
  });
  it("in-place is a no-op without any merge", () => {
    const c = makeCtx({ mode: "in-place" });
    expect(run(c, ["enter", "--change", "add-x"]).status).toBe(0);
    const n = c.shim.calls().length;
    const r = run(c, ["integrate", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(subs(c).slice(n)).not.toContain("merge");
    expect(subs(c).slice(n)).not.toContain("fetch");
  });
});

describe("S78 an unresolved conflict aborts before any gate", () => {
  it("aborts the merge and leaves a clean tree", () => {
    const c = makeCtx();
    expect(run(c, ["enter", "--change", "add-x"]).status).toBe(0);
    write(path.join(c.work, "conflict.txt"), "mine\nline2\n");
    sh(c.work, "commit", "-q", "-am", "mine");
    remoteCommit(c, { "conflict.txt": "theirs\nline2\n" });
    const r = run(c, ["integrate", "--change", "add-x"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr.toLowerCase()).toContain("conflict");
    expect(r.stderr).toContain("conflict.txt");
    expect(spawnQuiet(c.work, "rev-parse", "-q", "--verify", "MERGE_HEAD")).not.toBe(0);
    expect(sh(c.work, "status", "--porcelain")).toBe("");
    expect(stubCalls(c, "gh")).toEqual([]);
  });
  it("a configured recipe resolves the conflict", () => {
    const c = makeCtx();
    const cfgFile = path.join(c.work, ".pi", "openspec-pipeline.json");
    const cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8")) as Json;
    (cfg.git as Json).conflictRecipes = [{ glob: "conflict.txt", strategy: "theirs" }];
    write(cfgFile, JSON.stringify(cfg));
    sh(c.work, "commit", "-q", "-am", "recipe");
    sh(c.work, "push", "-q", "origin", "main");
    expect(run(c, ["enter", "--change", "add-x"]).status).toBe(0);
    write(path.join(c.work, "conflict.txt"), "mine\nline2\n");
    sh(c.work, "commit", "-q", "-am", "mine");
    remoteCommit(c, { "conflict.txt": "theirs\nline2\n" });
    const r = run(c, ["integrate", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(fs.readFileSync(path.join(c.work, "conflict.txt"), "utf8")).toBe("theirs\nline2\n");
    expect(sh(c.work, "status", "--porcelain")).toBe("");
  });
});

function spawnQuiet(cwd: string, ...args: string[]): number {
  try {
    execFileSync("git", args, { cwd, stdio: "ignore" });
    return 0;
  } catch (e) {
    return (e as { status?: number }).status ?? 1;
  }
}

// =================================================================== finish: worktree

describe("S79 worktree removed after finish, harness torn down first", () => {
  it.each([true, false])("forge.deleteBranch %s", (deleteBranch) => {
    const root0 = tmpDir("iso-down-");
    const log = path.join(root0, "down.log");
    const down = path.join(root0, "down.sh");
    write(down, `#!/bin/sh\necho "down present=$([ -d "$PWD/.git" -o -f "$PWD/.git" ] && echo y || echo n) $(date +%s)" >> "${log}"\n`);
    fs.chmodSync(down, 0o755);
    const c = makeCtx({ mode: "worktree", deleteBranch, harnessDown: down });
    c.extra.push(root0);
    planning(c, "add-x");
    const wt = path.join(c.work, ".worktrees", "os-add-x");
    sh(c.work, "worktree", "add", "-q", "-b", "os/add-x", wt);
    expect(run(c, ["enter"], wt).status).toBe(0);
    forge(c, "gh", { state: "MERGED", headRefOid: sha(wt, "HEAD") });
    const r = run(c, ["finish", "--change", "add-x"], wt);
    expect(r.status, r.all).toBe(0);
    const lines = fs.readFileSync(log, "utf8").trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^down present=y /);
    expect(fs.existsSync(wt)).toBe(false);
    expect(sh(c.work, "worktree", "list")).not.toContain("os-add-x");
    expect(sh(c.work, "branch", "--list", "os/add-x")).toBe(deleteBranch ? "" : "os/add-x");
  });
});

// =================================================================== finish: branch

describe("S80 back on base after a squash merge", () => {
  it("repairs the local base without reset", () => {
    const c = makeCtx();
    const { planningRef, tip } = shipReady(c);
    remoteCommit(c, archived("add-x"), "squash");
    forge(c, "gh", { state: "MERGED", headRefOid: tip });
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(sh(c.work, "branch", "--show-current")).toBe("main");
    expect(sh(c.work, "branch", "--list", "os/add-x")).toBe("");
    expect(sha(c.work, "main")).toBe(sha(c.work, "origin/main"));
    expect(r.all).toContain(planningRef);
    expect(spawnQuiet(c.work, "merge-base", "--is-ancestor", planningRef, "main")).toBe(1);
    expect(stubCalls(c, "gh")).toEqual([`pr view os/add-x --json state,headRefOid`]);
    expect(subs(c)).toContain("rebase");
    expect(subs(c)).not.toContain("reset");
    expect(subs(c)).not.toContain("clean");
  });
});

describe("S81 second change after a squash-merged first one", () => {
  it("does not carry the archived change's planning commit", () => {
    const c = makeCtx();
    const { tip } = shipReady(c);
    remoteCommit(c, archived("add-x"), "squash");
    forge(c, "gh", { state: "MERGED", headRefOid: tip });
    expect(run(c, ["finish", "--change", "add-x"]).status).toBe(0);
    planning(c, "add-y");
    const r = run(c, ["enter", "--change", "add-y"]);
    expect(r.status, r.all).toBe(0);
    expect(sh(c.work, "ls-tree", "-r", "os/add-y", "--name-only").split("\n").filter((p) => p.startsWith("openspec/changes/add-x/"))).toEqual([]);
    const diff = sh(c.work, "diff", "--name-only", "origin/main...os/add-y").split("\n");
    expect(diff.length).toBeGreaterThan(0);
    for (const f of diff) expect(f.startsWith("openspec/changes/add-y/")).toBe(true);
  });
});

describe("S82 an unverified branch is kept", () => {
  it("keeps the branch when the local tip differs from the PR head", () => {
    const c = makeCtx();
    const { tip } = shipReady(c);
    remoteCommit(c, archived("add-x"), "squash");
    forge(c, "gh", { state: "MERGED", headRefOid: hex("a") });
    const before = sha(c.work, "main");
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(sh(c.work, "branch", "--list", "os/add-x")).not.toBe("");
    expect(r.all).toContain(tip);
    expect(r.all).toContain(hex("a"));
    expect(c.shim.calls().filter((a) => a[0] === "branch" && (a.includes("-D") || a.includes("-d")))).toEqual([]);
    expect(sha(c.work, "main")).toBe(before);
  });
});

describe("S83 PR state not MERGED", () => {
  it.each(["OPEN", "CLOSED"])("%s", (state) => {
    const c = makeCtx();
    const { tip } = shipReady(c);
    forge(c, "gh", { state, headRefOid: tip });
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(sh(c.work, "branch", "--list", "os/add-x")).not.toBe("");
    expect(r.all).toContain(state);
    expect(c.shim.calls().filter((a) => a[0] === "branch" && a.includes("-D"))).toEqual([]);
  });
});

describe("S84 divergent base", () => {
  it("leaves base untouched and names planningRef", () => {
    const c = makeCtx();
    const { planningRef, tip } = shipReady(c);
    sh(c.work, "switch", "-q", "main");
    write(path.join(c.work, "local.txt"), "local\n");
    sh(c.work, "add", "-A");
    sh(c.work, "commit", "-q", "-m", "extra local commit");
    const mainBefore = sha(c.work, "main");
    sh(c.work, "switch", "-q", "os/add-x");
    remoteCommit(c, archived("add-x"), "squash");
    forge(c, "gh", { state: "MERGED", headRefOid: tip });
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(sha(c.work, "main")).toBe(mainBefore);
    expect(r.all).toContain(planningRef);
    expect(fs.existsSync(path.join(c.work, ".git", "rebase-merge"))).toBe(false);
    expect(subs(c)).not.toContain("rebase");
    expect(subs(c)).not.toContain("reset");
  });
});

describe("S85 a stopped rebase is aborted", () => {
  it("aborts, leaves base unchanged and still counts as shipped", () => {
    const c = makeCtx({ rebaseStop: true });
    const { planningRef, tip } = shipReady(c);
    remoteCommit(c, archived("add-x"), "squash");
    forge(c, "gh", { state: "MERGED", headRefOid: tip });
    const mainBefore = sha(c.work, "main");
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(c.shim.calls().some((a) => a[0] === "rebase" && a.includes("--onto"))).toBe(true);
    expect(c.shim.calls().some((a) => a[0] === "rebase" && a.includes("--abort"))).toBe(true);
    expect(fs.existsSync(path.join(c.work, ".git", "rebase-merge"))).toBe(false);
    expect(sha(c.work, "main")).toBe(mainBefore);
    expect(r.all).toContain(planningRef);
  });
});

describe("S86 archive absent at baseRef", () => {
  it("runs no rebase and reports", () => {
    const c = makeCtx();
    const { planningRef, tip } = shipReady(c);
    remoteCommit(c, { "impl.txt": "impl\n" }, "squash without archive");
    forge(c, "gh", { state: "MERGED", headRefOid: tip });
    const mainBefore = sha(c.work, "main");
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(subs(c)).not.toContain("rebase");
    expect(sha(c.work, "main")).toBe(mainBefore);
    expect(r.all).toContain(planningRef);
  });
});

describe("S87 plain fast-forward", () => {
  it("pulls --ff-only and never rebases when the planning commit was pushed", () => {
    const c = makeCtx();
    planning(c, "add-x");
    sh(c.work, "push", "-q", "origin", "main");
    expect(run(c, ["enter", "--change", "add-x"]).status).toBe(0);
    write(path.join(c.work, "impl.txt"), "impl\n");
    sh(c.work, "add", "-A");
    sh(c.work, "commit", "-q", "-m", "impl");
    const tip = sha(c.work, "HEAD");
    remoteCommit(c, archived("add-x"), "squash");
    forge(c, "gh", { state: "MERGED", headRefOid: tip });
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(c.shim.calls().some((a) => a[0] === "pull" && a.includes("--ff-only"))).toBe(true);
    expect(subs(c)).not.toContain("rebase");
    expect(sha(c.work, "main")).toBe(sha(c.work, "origin/main"));
    expect(sh(c.work, "branch", "--list", "os/add-x")).toBe("");
  });
});

describe("S88 forge CLI fault in finish", () => {
  it.each([
    ["exit 1", (c: Ctx) => { write(path.join(c.stubs, "gh.exit"), "1"); write(path.join(c.stubs, "gh.err"), "network down"); }],
    ["non-JSON", (c: Ctx) => forge(c, "gh", "<html>oops</html>")],
  ])("gh %s", (_n, fault) => {
    const c = makeCtx();
    shipReady(c);
    remoteCommit(c, archived("add-x"), "squash");
    fault(c);
    const mainBefore = sha(c.work, "main");
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(r.all).toMatch(/gh pr view/);
    expect(r.all).toMatch(/kept/);
    expect(sh(c.work, "branch", "--list", "os/add-x")).not.toBe("");
    expect(sha(c.work, "main")).toBe(mainBefore);
    expect(c.shim.calls().filter((a) => a[0] === "branch" && a.includes("-D"))).toEqual([]);
  });
});

describe("S89 forge kind selects the CLI", () => {
  it("gitlab: glab mr view, branch deleted, gh never run", () => {
    const c = makeCtx({ forgeKind: "gitlab" });
    const { tip } = shipReady(c);
    remoteCommit(c, archived("add-x"), "squash");
    forge(c, "glab", { state: "merged", sha: tip });
    forge(c, "gh", { state: "OPEN", headRefOid: hex("f") });
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(stubCalls(c, "glab")).toEqual(["mr view os/add-x --output json"]);
    expect(stubCalls(c, "gh")).toEqual([]);
    expect(sh(c.work, "branch", "--list", "os/add-x")).toBe("");
    expect(c.shim.calls().some((a) => a[0] === "branch" && a.includes("-D"))).toBe(true);
  });
  it("none: branch kept, no -D, no rebase, no forge CLI, reported unverified", () => {
    const c = makeCtx({ forgeKind: "none" });
    shipReady(c);
    remoteCommit(c, archived("add-x"), "squash");
    const mainBefore = sha(c.work, "main");
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(r.all).toContain("unverified");
    expect(sh(c.work, "branch", "--list", "os/add-x")).not.toBe("");
    expect(sha(c.work, "main")).toBe(mainBefore);
    expect(subs(c)).not.toContain("rebase");
    expect(c.shim.calls().some((a) => a[0] === "branch" && a.includes("-D"))).toBe(false);
    expect(stubCalls(c, "gh")).toEqual([]);
    expect(stubCalls(c, "glab")).toEqual([]);
  });
});

// =================================================================== finish: in-place

/** In-place run with `rounds` per-round commits and the archive moved but not committed. */
function inPlaceReady(c: Ctx, rounds = 2) {
  expect(run(c, ["enter", "--change", "add-x"]).status).toBe(0);
  const head0 = sha(c.work, "HEAD");
  write(path.join(c.work, "openspec", "changes", "add-x", "proposal.md"), "p\n");
  sh(c.work, "add", "-A");
  sh(c.work, "commit", "-q", "-m", "round 1");
  for (let i = 2; i <= rounds; i++) {
    write(path.join(c.work, `r${i}.txt`), `${i}\n`);
    sh(c.work, "add", "-A");
    sh(c.work, "commit", "-q", "-m", `round ${i}`);
  }
  fs.mkdirSync(path.join(c.work, "openspec", "changes", "archive"), { recursive: true });
  sh(c.work, "mv", "openspec/changes/add-x", "openspec/changes/archive/2026-01-02-add-x");
  write(path.join(c.work, "unrelated.txt"), "not part of the archive\n");
  return head0;
}

describe("S90 in-place: no forge, one commit", () => {
  it("makes exactly one archive commit on top of the per-round commits", () => {
    const c = makeCtx({ mode: "in-place", remote: false });
    const head0 = inPlaceReady(c);
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(sh(c.work, "rev-list", "--count", `${head0}..HEAD`)).toBe("3");
    expect(sh(c.work, "show", "--no-renames", "--name-status", "--format=", "HEAD")).toContain("openspec/changes/archive/2026-01-02-add-x/");
    expect(sh(c.work, "status", "--porcelain")).toBe("?? unrelated.txt");
    expect(stubCalls(c, "gh")).toEqual([]);
    expect(stubCalls(c, "glab")).toEqual([]);
    expect(subs(c)).not.toContain("push");
  });
});

describe("S91 in-place pushInPlace", () => {
  it.each([false, true])("pushInPlace %s", (pushInPlace) => {
    const c = makeCtx({ mode: "in-place", pushInPlace });
    const remoteBefore = sha(c.origin, "main");
    inPlaceReady(c, 1);
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status, r.all).toBe(0);
    expect(sha(c.origin, "main")).toBe(pushInPlace ? sha(c.work, "HEAD") : remoteBefore);
  });
  it("refuses to commit when the change is not archived", () => {
    const c = makeCtx({ mode: "in-place", remote: false });
    expect(run(c, ["enter", "--change", "add-x"]).status).toBe(0);
    const head = sha(c.work, "HEAD");
    const r = run(c, ["finish", "--change", "add-x"]);
    expect(r.status).not.toBe(0);
    expect(sha(c.work, "HEAD")).toBe(head);
  });
});

// =================================================================== cross-cutting

describe("S92 git argv safety", () => {
  const KNOWN_FLAGS = new Set([
    "--", "-c", "-C", "-D", "-z", "-A", "-m", "-q", "-r", "--show-toplevel", "--absolute-git-dir", "--git-common-dir", "--path-format=absolute",
    "--git-path", "--quiet", "--short", "--verify", "--branch", "--porcelain=v1", "--untracked-files=all", "--no-edit", "--ff-only", "--onto",
    "--abort", "--name-only", "--diff-filter=U", "--is-ancestor",
    // trust.ts mainRoot probe (fixed literals): rev-parse --git-dir --git-common-dir; config --file <common>/config --get core.worktree.
    "--git-dir", "--file", "--get",
  ]);
  it("passes config values as discrete elements and never builds a shell string", () => {
    const c = makeCtx();
    const { tip } = shipReady(c);
    remoteCommit(c, { "base.txt": "b\n", ...archived("add-x") }, "squash");
    expect(run(c, ["integrate", "--change", "add-x"]).status).toBe(0);
    forge(c, "gh", { state: "MERGED", headRefOid: sha(c.work, "HEAD") });
    expect(run(c, ["finish", "--change", "add-x"]).status).toBe(0);
    void tip;
    const calls = c.shim.calls();
    expect(calls.length).toBeGreaterThan(10);
    const flat = calls.flat();
    for (const v of ["origin", "main", "os/add-x"]) expect(flat).toContain(v);
    for (const a of flat) {
      if (a.startsWith("-")) expect(KNOWN_FLAGS.has(a), `unexpected flag-like argv element ${JSON.stringify(a)}`).toBe(true);
      expect(a).not.toMatch(/[;&|`$]|\borigin main\b|\bsh -c\b/);
    }
    for (const argv of calls.filter((a) => ["fetch", "pull", "merge", "switch", "branch"].includes(a[0] ?? ""))) {
      if (argv[0] !== "branch" || argv.includes("-D")) expect(argv).toContain("--");
    }
  });
});

describe("S93 unchanged-ness invariants", () => {
  it("entry.json lives in the git dir and is never an untracked file", () => {
    const c = makeCtx();
    planning(c, "add-x");
    expect(run(c, ["enter", "--change", "add-x"]).status).toBe(0);
    const f = entryFile(c);
    expect(fs.existsSync(f)).toBe(true);
    expect(path.relative(c.work, f).startsWith(`.git${path.sep}`)).toBe(true);
    expect(sh(c.work, "status", "--porcelain")).toBe("");
    expect(c.shim.calls().length).toBeGreaterThan(0);
    // the global afterEach re-checks reset / clean absence and entry.json for every run above
  });
});
