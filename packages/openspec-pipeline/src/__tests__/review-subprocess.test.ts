/**
 * `openspec-pipeline review --subprocess` (add-portable-openspec-pipeline #S56-#S64): a stub `pi`
 * executable on PATH records argv / stdin / cwd; the CLI runs as a child process against real git
 * repos (SEAM-C). Exemplar: `review-cli.test.ts`.
 *
 * @structural-pin the subprocess reviewer must reuse the shared parser; asserted on module source
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseReviewReply } from "../review-gate.ts";
import { RUN_RECORD_FILE } from "../review-state.ts";
import { git, type Json, makeProject, merge, type Project, tmpDir } from "./helpers/config-fixture.ts";
import { ensureDist, PKG_DIR, runCli } from "./helpers/dist.ts";

beforeAll(() => ensureDist());

const cleanup: Array<() => void> = [];
afterAll(() => cleanup.forEach((f) => f()));

const PASS = [
  "No findings.",
  "",
  "## Spec conformance",
  "",
  "none",
  "",
  "| Defect class | What you checked | Result |",
  "|---|---|---|",
  "| Spec and task conformance | read the diff | ok |",
  "",
  "BLOCKING_COUNT: 0",
  "VERDICT: pass",
  "",
].join("\n");
const BLOCK = ["issue(blocking): B1 — leak", "  a.ts:1 — x", "", "## Spec conformance", "", "none", "", "BLOCKING_COUNT: 1", "VERDICT: block", ""].join("\n");
const CONTRADICTORY = "issue(blocking): B1 — a\nissue(blocking): B2 — b\n\nBLOCKING_COUNT: 2\nVERDICT: pass\n";

interface Fx {
  /** The repo the config lives in. */
  project: Project;
  /** Directory the CLI runs in (the repo, or a linked worktree of it). */
  root: string;
  /** Directory holding the stub `pi` and its recordings. */
  stub: string;
  env: NodeJS.ProcessEnv;
  run(args?: string[], timeout?: number): ReturnType<typeof runCli>;
  recorded(name: string): string;
  spawned(): boolean;
}

interface FxOpts {
  config?: Json;
  /** Shell body of the stub `pi`, run after it recorded argv / cwd / stdin. `null` = no `pi` on PATH at all. */
  body?: string | null;
  /** Shell run FIRST (before the stub records anything) — for processes that must exist before a short deadline fires. */
  early?: string;
  /** `providers.json` content written under the temp HOME (string = raw file, object = JSON). */
  providers?: unknown;
  worktree?: boolean;
}

/** A committed git repo with config + change `demo` + rubric, and a stub `pi` first on PATH. */
function fixture(o: FxOpts = {}): Fx {
  const p = makeProject(
    merge(
      {
        version: 1,
        git: { baseBranch: "main" },
        isolation: { mode: "branch" },
        review: { local: { model: "anthropic/claude-x", rubricPath: "rubric.md" } },
      },
      o.config ?? {},
    ),
    { gitRepo: true },
  );
  const stub = tmpDir("osp-stub-");
  cleanup.push(() => {
    p.dispose();
    fs.rmSync(stub, { recursive: true, force: true });
  });
  fs.mkdirSync(path.join(p.root, "openspec/changes/demo"), { recursive: true });
  fs.writeFileSync(path.join(p.root, "openspec/changes/demo/proposal.md"), "# p\n");
  fs.writeFileSync(path.join(p.root, "rubric.md"), "## Review Dimensions\nbody\n");
  git(p.root, "add", "-A");
  git(p.root, "commit", "-q", "-m", "fixture");

  let root = p.root;
  if (o.worktree) {
    const wt = path.join(tmpDir("osp-wt-"), "wt");
    git(p.root, "worktree", "add", "-q", "-b", "os/demo", wt);
    root = fs.realpathSync(wt);
    cleanup.push(() => fs.rmSync(path.dirname(wt), { recursive: true, force: true }));
  }

  if (o.providers !== undefined) {
    fs.mkdirSync(path.join(p.home, ".pi/agent"), { recursive: true });
    fs.writeFileSync(path.join(p.home, ".pi/agent/providers.json"), typeof o.providers === "string" ? o.providers : JSON.stringify(o.providers));
  }

  let pathVar: string;
  if (o.body === null) {
    // PATH holds git only — no `pi` anywhere, wherever the dev machine installed it.
    const bin = path.join(stub, "bin");
    fs.mkdirSync(bin);
    const gitBin = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
    fs.symlinkSync(gitBin, path.join(bin, "git"));
    pathVar = `${bin}:/usr/bin:/bin`; // no `pi` there
  } else {
    fs.writeFileSync(
      path.join(stub, "pi"),
      [
        "#!/bin/sh",
        `D=${JSON.stringify(stub)}`,
        o.early ?? "",
        'touch "$D/spawned"',
        ': > "$D/argv"; for a in "$@"; do printf \'%s\\n\' "$a" >> "$D/argv"; done',
        'pwd -P > "$D/cwd"',
        'cat > "$D/stdin"',
        o.body ?? 'cat "$D/reply.md"',
        "",
      ].join("\n"),
      { mode: 0o755 },
    );
    fs.writeFileSync(path.join(stub, "reply.md"), PASS);
    const bin = path.join(stub, "bin");
    fs.mkdirSync(bin);
    const gitBin = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
    fs.symlinkSync(gitBin, path.join(bin, "git"));
    pathVar = `${stub}:${bin}:/usr/bin:/bin`;
  }

  const env = { ...process.env, HOME: p.home, PATH: pathVar };
  return {
    project: p,
    root,
    stub,
    env,
    run: (args = ["--subprocess", "--change", "demo", "--round", "1"], timeout = 20_000) => runCli(["review", ...args], { cwd: root, env, timeout }),
    recorded: (name) => fs.readFileSync(path.join(stub, name), "utf8"),
    spawned: () => fs.existsSync(path.join(stub, "spawned")),
  };
}

const ARGV = ["-p", "--no-session", "--model", "anthropic/claude-x", "--tools", "read,grep,find,ls,bash"];

describe("S56 subprocess argv, stdin and cwd", () => {
  it("starts `pi` with the fixed argv, the generated prompt on stdin, cwd = the isolation root", () => {
    const fx = fixture({ worktree: true });
    const r = fx.run();
    expect(r.status, r.stderr).toBe(0);
    expect(fx.recorded("argv").trimEnd().split("\n")).toEqual(ARGV);

    const prompt = runCli(["review-prompt", "--change", "demo", "--round", "1"], { cwd: fx.root, env: fx.env });
    expect(prompt.status, prompt.stderr).toBe(0);
    expect(fx.recorded("stdin")).toBe(prompt.stdout);
    expect(fx.recorded("cwd").trim()).toBe(fx.root);
    expect(fx.root).not.toBe(fs.realpathSync(fx.project.root)); // a linked worktree, not the main checkout
  });

  it("does not use the session's own model: a literal config model is passed as-is", () => {
    const fx = fixture({ config: { review: { local: { model: "openai/gpt-y:high" } } } });
    expect(fx.run().status).toBe(0);
    expect(fx.recorded("argv").trimEnd().split("\n").slice(0, 4)).toEqual(["-p", "--no-session", "--model", "openai/gpt-y:high"]);
  });
});

describe("S57 role alias on the subprocess path", () => {
  const roles = { roles: { review: "anthropic/claude-x" } };

  it("resolves @review from providers.json#roles; no argument starts with @", () => {
    const fx = fixture({ config: { review: { local: { model: "@review" } } }, providers: roles });
    const r = fx.run();
    expect(r.status, r.stderr).toBe(0);
    const argv = fx.recorded("argv").trimEnd().split("\n");
    expect(argv).toContain("anthropic/claude-x");
    expect(argv[argv.indexOf("--model") + 1]).toBe("anthropic/claude-x");
    expect(argv.some((a) => a.startsWith("@"))).toBe(false);
  });

  it("passes a level through: @review:high → anthropic/claude-x:high", () => {
    const fx = fixture({ config: { review: { local: { model: "@review:high" } } }, providers: roles });
    expect(fx.run().status).toBe(0);
    expect(fx.recorded("argv").trimEnd().split("\n")).toContain("anthropic/claude-x:high");
  });

  it("the role's own level is kept; an explicit ref level wins over it", () => {
    const own = fixture({ config: { review: { local: { model: "@review" } } }, providers: { roles: { review: "anthropic/claude-x:low" } } });
    expect(own.run().status).toBe(0);
    expect(own.recorded("argv")).toContain("anthropic/claude-x:low\n");
    const over = fixture({ config: { review: { local: { model: "@review:max" } } }, providers: { roles: { review: "anthropic/claude-x:low" } } });
    expect(over.run().status).toBe(0);
    expect(over.recorded("argv")).toContain("anthropic/claude-x:max\n");
  });
});

describe("S58 an unresolvable role alias never spawns", () => {
  const cases: Array<[string, unknown]> = [
    ["providers.json without the role", { roles: { other: "a/b" } }],
    ["providers.json absent", undefined],
    ["providers.json malformed JSON", "{ not json"],
    ["the role maps to a value that is not provider/id", { roles: { review: "justanid" } }],
  ];
  it.each(cases)("%s → non-zero, stderr names review.local.model, no spawn, no fallback --model", (_n, providers) => {
    const fx = fixture({ config: { review: { local: { model: "@review" } } }, providers });
    const r = fx.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("review.local.model");
    expect(fx.spawned()).toBe(false);
    expect(r.stdout).not.toContain("VERDICT");
  });
});

describe("S59 review.local.model unset", () => {
  it("non-zero error naming review.local.model and how to set it; pi not spawned", () => {
    const cfg: Json = { version: 1, git: { baseBranch: "main" }, isolation: { mode: "branch" }, review: { local: { rubricPath: "rubric.md" } } };
    const fx = fixture();
    fs.writeFileSync(path.join(fx.project.root, ".pi/openspec-pipeline.json"), JSON.stringify(cfg)); // no `model`
    const r = fx.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("review.local.model");
    expect(r.stderr).toMatch(/provider\/model-id/); // how to set it
    expect(fx.spawned()).toBe(false);
  });

  it("review.local.enabled:false is not run and not a pass", () => {
    const fx = fixture({ config: { review: { local: { enabled: false } } } });
    const r = fx.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/disabled/);
    expect(fx.spawned()).toBe(false);
  });

  it("requires --subprocess (the subagent path is the skill's, not this command's)", () => {
    const fx = fixture();
    const r = fx.run(["--change", "demo", "--round", "1"]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("--subprocess");
    expect(fx.spawned()).toBe(false);
  });
});

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const pidOf = (fx: Fx, f: string) => Number(fx.recorded(f).trim());

describe("S60 the deadline is enforced in the CLI", () => {
  // Pids are recorded first, so a deadline that fires early under load cannot beat them.
  const sleeper = (ignoreTerm: boolean) =>
    [ignoreTerm ? "trap '' TERM" : "", 'echo $$ > "$D/stub.pid"', "sleep 60 &", 'echo $! > "$D/gc.pid"'].join("\n");

  it("SIGTERM to the process group at the deadline: non-zero within the bound, stderr names timeout, no survivors", () => {
    const fx = fixture({ config: { review: { local: { timeoutMs: 500 } } }, early: sleeper(false), body: "wait" });
    const t0 = Date.now();
    const r = fx.run();
    const took = Date.now() - t0;
    expect(r.status).not.toBe(0);
    expect(took).toBeLessThan(500 + 2500);
    expect(r.stderr).toMatch(/timeout/i);
    expect(alive(pidOf(fx, "stub.pid"))).toBe(false);
    expect(alive(pidOf(fx, "gc.pid"))).toBe(false);
  });

  it("a stub that ignores SIGTERM is SIGKILLed 2000 ms later — still within 500 + 2500 ms, nobody survives", () => {
    const fx = fixture({ config: { review: { local: { timeoutMs: 500 } } }, early: sleeper(true), body: "wait" });
    const t0 = Date.now();
    const r = fx.run();
    const took = Date.now() - t0;
    expect(r.status).not.toBe(0);
    expect(took).toBeGreaterThanOrEqual(2000); // it really waited for the escalation
    expect(took).toBeLessThan(500 + 2500);
    expect(r.stderr).toMatch(/timeout/i);
    expect(alive(pidOf(fx, "stub.pid"))).toBe(false);
    expect(alive(pidOf(fx, "gc.pid"))).toBe(false);
  });

  it("a grandchild left behind by a stub that exits normally is reaped too", () => {
    const fx = fixture({ body: ['(trap "" TERM; exec sleep 60) &', 'echo $! > "$D/gc.pid"', 'cat "$D/reply.md"'].join("\n") });
    const r = fx.run();
    expect(r.status, r.stderr).toBe(0);
    expect(alive(pidOf(fx, "gc.pid"))).toBe(false);
  });
});

describe("a reviewer that delivers its reply but does not exit", () => {
  it("the reply is accepted once the settle grace passes, and nobody survives", () => {
    const fx = fixture({ body: ['echo $$ > "$D/stub.pid"', 'cat "$D/reply.md"', "sleep 60"].join("\n") });
    fx.env.OPENSPEC_PIPELINE_REVIEW_SETTLE_MS = "300";
    const t0 = Date.now();
    const r = fx.run();
    expect(r.status, r.stderr).toBe(0);
    expect(Date.now() - t0).toBeLessThan(15_000);
    expect(r.stdout).toContain("VERDICT: pass");
    expect(alive(pidOf(fx, "stub.pid"))).toBe(false);
  });

  it("a lingering process with NO verdict is still a timeout", () => {
    const fx = fixture({ config: { review: { local: { timeoutMs: 500 } } }, body: "echo partial output\nsleep 60" });
    fx.env.OPENSPEC_PIPELINE_REVIEW_SETTLE_MS = "300";
    const r = fx.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/timeout/i);
  });
});

describe("S61 a reviewer that mutates the tree fails the round", () => {
  it("names leak.txt and does not parse the (perfect) reply", () => {
    const fx = fixture({ body: 'echo leaked > leak.txt\ncat "$D/reply.md"' });
    const r = fx.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("leak.txt");
    expect(r.stdout).not.toContain("VERDICT");
    expect(r.stdout).not.toContain("BLOCKING_COUNT");
  });

  it("an edit to a tracked file is named too", () => {
    const fx = fixture({ body: 'echo more >> rubric.md\ncat "$D/reply.md"' });
    const r = fx.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("rubric.md");
  });

  it("does not record the reply as a round when --run is given", () => {
    const fx = fixture({ body: 'echo leaked > leak.txt\ncat "$D/reply.md"' });
    const run = newRun(fx);
    expect(fx.run(["--subprocess", "--change", "demo", "--round", "1", "--run", run]).status).not.toBe(0);
    expect(fs.readdirSync(run).filter((f) => f.startsWith("review-r"))).toEqual([]);
  });
});

describe("S62 a reviewer that changes HEAD fails the round; a pre-existing dirty tree does not", () => {
  it("git commit --allow-empty → round fails naming HEAD", () => {
    const fx = fixture({
      body: 'git -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m x\ncat "$D/reply.md"',
    });
    const before = git(fx.root, "rev-parse", "HEAD");
    const r = fx.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/HEAD/);
    expect(r.stdout).not.toContain("VERDICT");
    expect(git(fx.root, "rev-parse", "HEAD")).not.toBe(before); // the CLI reports; it never resets
  });

  it("a pre-existing dirty file left untouched → the round proceeds (before/after, not absolute clean)", () => {
    const fx = fixture();
    fs.writeFileSync(path.join(fx.root, "dirty.txt"), "wip\n");
    fs.appendFileSync(path.join(fx.root, "rubric.md"), "wip\n");
    const r = fx.run();
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("VERDICT: pass");
  });

  it("a pre-existing dirty file edited further by the reviewer is still a mutation", () => {
    const fx = fixture({ body: 'echo changed >> dirty.txt\ncat "$D/reply.md"' });
    fs.writeFileSync(path.join(fx.root, "dirty.txt"), "wip\n");
    const r = fx.run();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("dirty.txt");
  });
});

describe("S63 happy path", () => {
  it("pass → exit 0, reply on stdout, parsed by the gate's own parseReviewReply", () => {
    const fx = fixture();
    const r = fx.run();
    expect(r.status, r.stderr).toBe(0);
    const parsed = parseReviewReply(r.stdout);
    expect(parsed).toMatchObject({ malformed: false, count: 0, verdict: "pass" });
    expect(fs.readFileSync(path.join(PKG_DIR, "src/review.ts"), "utf8")).toMatch(/import \{[^}]*\bparseReviewReply\b[^}]*\} from "\.\/review-gate\.ts"/);
  });

  it("a well-formed block verdict is exit 1 (not a pass), reply on stdout", () => {
    const fx = fixture();
    fs.writeFileSync(path.join(fx.stub, "reply.md"), BLOCK);
    const r = fx.run();
    expect(r.status).toBe(1);
    expect(parseReviewReply(r.stdout)).toMatchObject({ malformed: false, verdict: "block", blockingIds: ["B1"] });
  });

  it("--run records the round as review-r<N>.md, which --state then counts", () => {
    const fx = fixture();
    const run = newRun(fx);
    const r = fx.run(["--subprocess", "--change", "demo", "--round", "1", "--run", run]);
    expect(r.status, r.stderr).toBe(0);
    expect(fs.readFileSync(path.join(run, "review-r1.md"), "utf8")).toBe(PASS);
    expect(runCli(["review-prompt", "--state", run], { cwd: fx.root, env: fx.env }).stdout).toMatch(/^round: 1$/m);
  });

  it("--run without a complete run record is rejected before any spawn (S54)", () => {
    const fx = fixture();
    const run = path.join(fx.root, ".git", "ship-it", "demo", "bare");
    fs.mkdirSync(run, { recursive: true });
    const r = fx.run(["--subprocess", "--change", "demo", "--round", "1", "--run", run]);
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain(RUN_RECORD_FILE);
    expect(fx.spawned()).toBe(false);
  });
});

describe("S64 reviewer faults are never a pass", () => {
  const faults: Array<[string, string | null, RegExp]> = [
    ["pi exits 1 with no output", "exit 1", /\bpi\b.*(exit|fail)/is],
    ["pi exits 0 with empty stdout", "exit 0", /reply|malformed|empty/i],
    ["a truncated reply", "printf 'issue(blocking): B1 — half a repl'", /reply|malformed/i],
    ["a contradictory reply (VERDICT: pass + BLOCKING_COUNT: 2)", `printf '%s' ${JSON.stringify(CONTRADICTORY)}`, /reply|malformed/i],
    ["pi missing from PATH", null, /\bpi\b.*(not found|ENOENT|PATH)/is],
  ];
  it.each(faults)("%s → non-zero, reason names pi/reply, stdout carries no verdict", (_n, body, reason) => {
    const fx = fixture({ body });
    const r = fx.run();
    expect(r.status).not.toBe(0);
    expect(r.status).not.toBe(1); // 1 is the well-formed block verdict; a fault is distinct
    expect(r.stderr).toMatch(reason);
    expect(r.stdout).not.toMatch(/VERDICT: pass/);
  });

  it("a malformed reply is kept as a separate attempt record, never as a round", () => {
    const fx = fixture({ body: "exit 0" });
    const run = newRun(fx);
    const args = ["--subprocess", "--change", "demo", "--round", "1", "--run", run];
    expect(fx.run(args).status).not.toBe(0);
    expect(fx.run(args).status).not.toBe(0);
    expect(fs.readdirSync(run).filter((f) => f.startsWith("review-")).sort()).toEqual(["review-r1.attempt-1.md", "review-r1.attempt-2.md"]);
    const state = runCli(["review-prompt", "--state", run], { cwd: fx.root, env: fx.env }).stdout;
    expect(state).toMatch(/^round: 0$/m);
    expect(state).toMatch(/^malformedRetries: 2$/m);
  });

  it("a timeout is exit 3 and records nothing as a round", () => {
    const fx = fixture({ config: { review: { local: { timeoutMs: 300 } } }, body: "sleep 30" });
    const run = newRun(fx);
    const r = fx.run(["--subprocess", "--change", "demo", "--round", "1", "--run", run]);
    expect(r.status).toBe(3);
    expect(fs.readdirSync(run).filter((f) => f.startsWith("review-"))).toEqual([]);
  });
});

function newRun(fx: Fx): string {
  const r = runCli(["review-prompt", "--new-run", "--change", "demo"], { cwd: fx.root, env: fx.env });
  expect(r.status, r.stderr).toBe(0);
  return r.stdout.trim();
}
