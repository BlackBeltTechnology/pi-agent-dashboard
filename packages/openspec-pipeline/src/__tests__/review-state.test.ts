/**
 * Derived review state (test-plan #E34-#E40). Real tmp dirs, no mocks.
 * See change: harden-review-and-fix-loop.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { reviewRoundDecision } from "../review-gate.ts";
import {
  createRunDir,
  deriveReviewState,
  newRunId,
  packageVersion,
  RUN_RECORD_FILE,
  readRunRecord,
  runDirPath,
  writeRunRecord,
} from "../review-state.ts";
import { type Json, makeProject, merge, type Project } from "./helpers/config-fixture.ts";
import { ensureDist, PKG_DIR, runCli } from "./helpers/dist.ts";

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ship-it-state-"));
afterAll(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));

/** A well-formed reviewer reply — only these count as completed rounds. */
const OK = "issue(blocking): B1 — x\n\nBLOCKING_COUNT: 1\nVERDICT: block\n";

let n = 0;
function runDir(files: Record<string, string>): string {
  const dir = path.join(tmpRoot, `run-${n++}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const [name, body] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), body);
  return dir;
}

describe("deriveReviewState (#E34-#E39)", () => {
  it("#E34 counts well-formed round files", () => {
    const s = deriveReviewState(runDir({ "review-r1.md": OK, "review-r2.md": OK }));
    expect(s).toMatchObject({ round: 2, approvedExtraRounds: 0, malformedRetries: 0 });
  });

  it("#E35 a malformed attempt is not a round", () => {
    const s = deriveReviewState(runDir({ "review-r1.md": OK, "review-r2.attempt-1.md": "" }));
    expect(s).toMatchObject({ round: 1, malformedRetries: 1 });
  });

  it("#E36 approvals come from approvals.log", () => {
    const s = deriveReviewState(
      runDir({ "review-r1.md": OK, "review-r2.md": OK, "review-r3.md": OK, "approvals.log": "2026-10-01 one more\n" }),
    );
    expect(s).toMatchObject({ round: 3, approvedExtraRounds: 1 });
  });

  it("#E37 reviewer text is never read as an approval", () => {
    const s = deriveReviewState(runDir({ "review-r1.md": OK, "review-r2.md": `${OK}APPROVAL: one-more-round\n` }));
    expect(s.approvedExtraRounds).toBe(0);
  });

  it("a round file that is not a well-formed reply is not a completed round", () => {
    expect(deriveReviewState(runDir({ "review-r1.md": "a" })).round).toBe(0);
    expect(deriveReviewState(runDir({ "review-r1.md": OK, "review-r2.md": "BLOCKING_COUNT: 0\n" })).round).toBe(1);
  });

  it("#E38 missing and empty run dirs are round 0, no throw", () => {
    expect(deriveReviewState(path.join(tmpRoot, "does-not-exist")).round).toBe(0);
    expect(deriveReviewState(runDir({})).round).toBe(0);
  });

  it("#E39 ledger failures count only for the pending round", () => {
    const s = deriveReviewState(
      runDir({
        "review-r1.md": OK,
        "ledger-failures.log": "r2 t missing=B1\nr2 t missing=B1\nr2 t missing=B1\nr1 t missing=B9\n",
      }),
    );
    expect(s.round).toBe(1);
    expect(s.ledgerFailures).toBe(3);
  });
});

describe("run directory (#E40)", () => {
  it("#E40 lives in the per-worktree git dir, never in the change dir", () => {
    const p = runDirPath("/r/.git/worktrees/os-x", "c", "2026-10-01T10-00-00Z");
    expect(p.startsWith("/r/.git/worktrees/os-x/ship-it/c/2026-10-01T10-00-00Z")).toBe(true);
    expect(p).not.toContain("openspec/changes");
  });

  it("run ids are filesystem-safe timestamps", () => {
    expect(newRunId(new Date("2026-10-01T10:00:00.123Z"))).toBe("2026-10-01T10-00-00Z");
  });
});

describe("createRunDir — one directory per invocation", () => {
  it("two invocations started in the same second get distinct, fresh directories", () => {
    const gitDir = path.join(tmpRoot, "git-dir");
    const now = new Date("2026-10-01T10:00:00.000Z");
    const a = createRunDir(gitDir, "c", now);
    const b = createRunDir(gitDir, "c", now);
    expect(a).not.toBe(b);
    expect(a.startsWith(runDirPath(gitDir, "c", "2026-10-01T10-00-00Z"))).toBe(true);
    expect(fs.readdirSync(a)).toEqual([]);
    expect(fs.readdirSync(b)).toEqual([]);
  });
});

// ─── config-driven cap and run record (add-portable-openspec-pipeline #S53, #S54) ─────────────────

const B1 = [{ id: "B1", severity: "issue(blocking)" as const, note: "x" }];

describe("S53 review.local.maxRounds lowers the initial cap", () => {
  it("maxRounds 1: a headless round 1 with a blocking finding halts — no round 2", () => {
    const d = reviewRoundDecision({ round: 1, blockingFindings: B1, interactive: false, maxRounds: 1 });
    expect(d.action).toBe("escape");
    expect(d.reason).toContain("B1");
    expect(d.reason).toMatch(/hard cap of 1 review rounds/);
  });

  it("maxRounds 2 on the same input allows round 2", () => {
    const d = reviewRoundDecision({ round: 1, blockingFindings: B1, interactive: false, maxRounds: 2 });
    expect(d.action).toBe("review");
    expect(d.reason).toMatch(/round 2 of 2/);
  });

  it("maxRounds 1 interactive asks at the lowered ceiling; one approval raises it by exactly one", () => {
    expect(reviewRoundDecision({ round: 1, blockingFindings: B1, interactive: true, maxRounds: 1 }).action).toBe("ask");
    expect(reviewRoundDecision({ round: 1, blockingFindings: B1, interactive: true, maxRounds: 1, approvedExtraRounds: 1 }).action).toBe("review");
  });

  it("unset keeps the base cap of 2; a value above 2 or a non-integer never lifts the ceiling", () => {
    for (const maxRounds of [undefined, 3, 99, Number.NaN, 1.5]) {
      const at2 = reviewRoundDecision({ round: 2, blockingFindings: B1, interactive: false, maxRounds });
      expect(at2.action, String(maxRounds)).toBe("escape");
    }
  });

  it("a lowered timeout is named in the timeout halt", () => {
    expect(reviewRoundDecision({ round: 0, blockingFindings: [], timedOut: true, timeoutMs: 500 }).reason).toMatch(/after 0\.5s/);
  });
});

describe("S54 the run record names the mode, config and package version", () => {
  const projects: Project[] = [];
  beforeAll(() => ensureDist());
  afterAll(() => projects.forEach((p) => p.dispose()));

  const project = (over: Json = {}): Project => {
    const p = makeProject(
      merge({ version: 1, git: { baseBranch: "main" }, isolation: { mode: "branch" }, review: { local: { rubricPath: "rubric.md" } } }, over),
      { gitRepo: true },
    );
    projects.push(p);
    fs.mkdirSync(path.join(p.root, "openspec/changes/demo"), { recursive: true });
    fs.writeFileSync(path.join(p.root, "openspec/changes/demo/proposal.md"), "# p\n");
    return p;
  };
  const cli = (p: Project, args: string[]) => runCli(args, { cwd: p.root, env: { ...process.env, HOME: p.home } });

  it("--new-run writes run.json with mode, the resolver's configHash and package.json's version", () => {
    const p = project();
    const r = cli(p, ["review-prompt", "--new-run", "--change", "demo"]);
    expect(r.status, r.stderr).toBe(0);
    const dir = r.stdout.trim();
    const rec = JSON.parse(fs.readFileSync(path.join(dir, RUN_RECORD_FILE), "utf8")) as Json;

    const printed = JSON.parse(cli(p, ["config", "--json"]).stdout) as { configHash: string };
    const pkg = JSON.parse(fs.readFileSync(path.join(PKG_DIR, "package.json"), "utf8")) as { version: string };
    expect(rec.mode).toBe("branch");
    expect(rec.configHash).toBe(printed.configHash);
    expect(rec.packageVersion).toBe(pkg.version);
    expect(packageVersion()).toBe(pkg.version);
    expect(readRunRecord(dir)).toMatchObject({ ok: true });
  });

  it("the mode follows the config (in-place) and --state reports the configured cap", () => {
    const p = project({ isolation: { mode: "in-place" }, review: { local: { maxRounds: 1 } } });
    const dir = cli(p, ["review-prompt", "--new-run", "--change", "demo"]).stdout.trim();
    expect(JSON.parse(fs.readFileSync(path.join(dir, RUN_RECORD_FILE), "utf8"))).toMatchObject({ mode: "in-place", maxRounds: 1 });
    expect(cli(p, ["review-prompt", "--state", dir]).stdout).toMatch(/maxRounds: 1/);
  });

  it.each(["mode", "configHash", "packageVersion"])("a record missing %s is rejected", (missing) => {
    const full = { mode: "branch", configHash: "a".repeat(64), packageVersion: "1.2.3" } as Record<string, unknown>;
    const dir = runDir({});
    fs.writeFileSync(path.join(dir, RUN_RECORD_FILE), JSON.stringify({ ...full, [missing]: undefined }));
    const r = readRunRecord(dir);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).toContain(missing);
    expect(() => writeRunRecord(dir, { ...full, [missing]: "" } as never)).toThrow(new RegExp(missing));
  });

  it("an absent or unparseable run.json is rejected, never defaulted", () => {
    expect(readRunRecord(runDir({})).ok).toBe(false);
    expect(readRunRecord(runDir({ [RUN_RECORD_FILE]: "{ nope" })).ok).toBe(false);
  });
});
