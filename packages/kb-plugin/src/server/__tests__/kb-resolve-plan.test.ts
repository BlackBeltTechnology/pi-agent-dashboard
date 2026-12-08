// @vitest-environment node
/**
 * The skill's deterministic bookkeeping (`skills/dox-resolve-stale/kb-resolve.mjs`): the 50-row cap and batching (E20),
 * a missing judge result (X5) and malformed / foreign judge output (X6).
 * Folded from openspec/changes/redesign-kb-folder-page-and-stale-resolver/test-plan.md: #E20 #X5 #X6.
 * Exemplar: packages/kb/src/__tests__/dox-describe.test.ts (a CLI over a temp tree).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { makeStaleRepo } from "./helpers/stale-fixture.js";

const SCRIPT = fileURLToPath(new URL("../../../skills/dox-resolve-stale/kb-resolve.mjs", import.meta.url));
const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "kb-resolve-plan-")));
  roots.push(d);
  return d;
};

/** An isolated HOME so the producer settings file of the real machine never leaks in. */
function run(args: string[], opts: { cwd?: string; home?: string } = {}): unknown {
  const out = execFileSync(process.execPath, [SCRIPT, ...args, "--json"], {
    cwd: opts.cwd,
    encoding: "utf8",
    env: { ...process.env, HOME: opts.home ?? tmp() },
    stdio: ["ignore", "pipe", "pipe"],
  });
  return JSON.parse(out);
}
type Ref = { agentsFile: string; row: string };
type Plan = { dir: string; parallel: number; judged: Ref[]; deferred: Ref[]; noBaseline: Ref[]; batches: Array<{ id: string; file: string; result: string; rows: Ref[] }> };

const item = (k: number, baselineFound: boolean) => ({
  agentsFile: `pkg${k % 7}/AGENTS.md`,
  row: `f${k}.ts`,
  target: `pkg${k % 7}/f${k}.ts`,
  purpose: `Purpose ${k}.`,
  baseline: baselineFound ? `c${k}` : null,
  baselineFound,
  reason: baselineFound ? null : "no-match-in-last-60",
  diff: baselineFound ? `diff ${k}` : "",
});
/** A triage fixture: `withBaseline` checkable rows (the baseline-less row sits in the middle) and one without. */
function triageFile(dir: string, withBaseline: number): string {
  const items = Array.from({ length: withBaseline }, (_, k) => item(k, true));
  items.splice(3, 0, item(900, false));
  const file = join(dir, "triage.json");
  writeFileSync(file, JSON.stringify(items));
  return file;
}
const plan = (n: number, home?: string): Plan => {
  const dir = tmp();
  return run(["plan", "--triage", triageFile(dir, n), "--dir", dir], { home }) as Plan;
};
const writeResult = (batch: Plan["batches"][number], decisions: unknown): void => {
  mkdirSync(join(batch.result, ".."), { recursive: true });
  writeFileSync(batch.result, typeof decisions === "string" ? decisions : JSON.stringify(decisions));
};
const keep = (r: Ref) => ({ ...r, verdict: "KEEP", note: "still accurate" });

describe("E20 the 50-row cap and batching", () => {
  for (const [rows, judged, batches, deferred] of [[49, 49, 10, 0], [50, 50, 10, 0], [120, 50, 10, 70]] as const) {
    it(`${rows} rows with a baseline + 1 without → ${judged} judged in ${batches} batches, ${deferred} deferred`, () => {
      const p = plan(rows);
      expect(p.judged).toHaveLength(judged);
      expect(p.batches).toHaveLength(batches);
      expect(p.batches.map((b) => b.rows.length)).toEqual([...Array(Math.floor(judged / 5)).fill(5), ...(judged % 5 ? [judged % 5] : [])]);
      expect(p.deferred).toHaveLength(deferred);
      expect(p.noBaseline).toEqual([{ agentsFile: `pkg${900 % 7}/AGENTS.md`, row: "f900.ts" }]);
      // the baseline-less row is in no batch; every batch file holds only its own rows with their diffs
      expect(p.batches.flatMap((b) => b.rows).some((r) => r.row === "f900.ts")).toBe(false);
      const first = JSON.parse(readFileSync(p.batches[0].file, "utf8")) as { rows: Array<Ref & { diff: string }> };
      expect(first.rows.map((r) => r.row)).toEqual(p.batches[0].rows.map((r) => r.row));
      expect(first.rows[0].diff).toBe("diff 0");
    });
  }

  it("parallel is min(8, the subagents maxConcurrent), 8 when unlimited, 4 without a settings file", () => {
    const parallelFor = (maxConcurrent?: number): number => {
      const home = tmp();
      if (maxConcurrent !== undefined) {
        const dir = join(home, ".pi", "agent", "extensions", "pi-dashboard-subagents");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "config.json"), JSON.stringify({ maxConcurrent }));
      }
      return plan(5, home).parallel;
    };
    expect([undefined, 0, 2, 4, 8, 12].map(parallelFor)).toEqual([4, 8, 2, 4, 8, 8]);
  });
});

describe("X5 a judge result is missing", () => {
  it("collect merges 9 of 10 batches and lists batch 3's rows judge-failed", () => {
    const p = plan(50);
    p.batches.forEach((b, i) => {
      if (i !== 2) writeResult(b, b.rows.map(keep));
    });
    const c = run(["collect", "--dir", p.dir]) as { decisions: number; batches: { total: number; ok: number; failed: Array<{ id: string }> }; skipped: Array<Ref & { reason: string }> };
    expect(c.decisions).toBe(45);
    expect(c.batches).toMatchObject({ total: 10, ok: 9 });
    expect(c.batches.failed.map((f) => f.id)).toEqual(["batch-03"]);
    expect(c.skipped).toEqual(p.batches[2].rows.map((r) => ({ ...r, reason: "judge-failed" })));
  });

  it("end to end on a real tree: resolve acknowledges the 45 judged rows and leaves batch 3's stale", () => {
    const { cwd, targets } = makeStaleRepo(tmp(), { agentsFiles: 10, rows: 50 });
    const stalenessFile = join(cwd, ".pi", "dashboard", "kb", "dox-staleness.json");
    const before = (JSON.parse(readFileSync(stalenessFile, "utf8")) as { files: Record<string, { sha256: string }> }).files;
    const runDir = tmp();
    run(["triage", "--cwd", cwd, "--dir", runDir]);
    const p = run(["plan", "--dir", runDir]) as Plan;
    expect(p.batches).toHaveLength(10);
    p.batches.forEach((b, i) => {
      if (i !== 2) writeResult(b, b.rows.map(keep));
    });
    run(["collect", "--dir", runDir]);
    const report = run(["resolve", "--dir", runDir, "--cwd", cwd, "--write"]) as { kept: Ref[]; acked: string[]; judgeFailed: Ref[] };
    expect(report.kept).toHaveLength(45);
    expect(report.judgeFailed).toHaveLength(5);
    const after = (JSON.parse(readFileSync(stalenessFile, "utf8")) as { files: Record<string, { sha256: string }> }).files;
    const rowsOfBatch3 = new Set(p.batches[2].rows.map((r) => r.row));
    const target = (row: string) => targets.find((t) => t.endsWith(`/${row}`)) as string;
    for (const r of p.batches[2].rows) expect(after[target(r.row)].sha256, r.row).toBe(before[target(r.row)].sha256); // still stale
    for (const r of p.batches.filter((_, i) => i !== 2).flatMap((b) => b.rows)) {
      if (!rowsOfBatch3.has(r.row)) expect(after[target(r.row)].sha256, r.row).not.toBe(before[target(r.row)].sha256); // re-acknowledged
    }
  }, 60_000);
});

describe("X6 malformed or foreign judge output", () => {
  it("a non-JSON batch counts as failed; rows outside the batch are dropped as unknown-row", () => {
    const p = plan(10); // two batches of 5
    const [one, two] = p.batches;
    writeResult(one, "Sorry, I cannot produce JSON for this.");
    const foreign = { agentsFile: "evil/AGENTS.md", row: "x.ts", verdict: "REWRITE", purpose: "Injected." };
    const fromOtherBatch = keep(one.rows[0]);
    writeResult(two, ["```json", JSON.stringify([...two.rows.slice(0, 4).map(keep), foreign, fromOtherBatch]), "```"].join("\n"));
    const c = run(["collect", "--dir", p.dir]) as { decisions: number; batches: { failed: Array<{ id: string; reason: string }> }; skipped: Array<Ref & { reason: string }> };
    expect(c.decisions).toBe(4);
    expect(c.batches.failed).toHaveLength(1);
    expect(c.batches.failed[0]).toMatchObject({ id: "batch-01" });
    expect(c.batches.failed[0].reason).toMatch(/^malformed/);
    const reasons = (r: Ref) => c.skipped.filter((s) => s.agentsFile === r.agentsFile && s.row === r.row).map((s) => s.reason);
    expect(reasons(foreign)).toEqual(["unknown-row"]);
    expect(reasons(fromOtherBatch)).toContain("unknown-row"); // a decision for a row of ANOTHER batch is foreign here
    expect(reasons(two.rows[4])).toEqual(["judge-failed"]); // the judge skipped it
    for (const r of one.rows) expect(reasons(r), r.row).toContain("judge-failed");
    const decisions = JSON.parse(readFileSync(join(p.dir, "decisions.json"), "utf8")) as Ref[];
    expect(decisions.map((d) => d.row)).toEqual(two.rows.slice(0, 4).map((r) => r.row));
  });
});
