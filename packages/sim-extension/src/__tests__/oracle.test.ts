// Oracle run classification (test-plan E23). See change: add-self-improvement-memory.
import { describe, expect, it } from "vitest";
import { classifyOracleRun } from "../core/observe/oracle.js";

const ROOT = "/work/p";
const inside = (d: string) => d === ROOT || d.startsWith(`${ROOT}/`);
const verdict = (cmd: string, ok: boolean, pattern = "npm test") => {
  const v = classifyOracleRun(cmd, ok, pattern, ROOT, inside);
  return v.kind === "run" ? (v.ok ? "fixed" : "missed") : v.kind === "no-match" ? "no match" : "ignored";
};

describe("E23 oracle decision table", () => {
  it.each([
    ["set -o pipefail; npm test 2>&1 | tee /tmp/x", true, "npm test", "fixed"],
    ["npm test | tee log", true, "npm test", "ignored"],
    ["npm test || true", true, "npm test", "ignored"],
    ["npm test; echo done", true, "npm test", "ignored"],
    ["npm run build && npm test", true, "npm test", "ignored"],
    ["npm test:e2e", true, "npm test", "no match"],
    ["npm test -- x", true, "npm test", "no match"],
    ["cd /tmp && npm test", true, "npm test", "ignored"],
    ["cd pkg && npm test", false, "npm test", "ignored"],
    ["cd pkg && npm test", true, "npm test", "fixed"],
    ["FOO=1 npm test", true, "npm test", "fixed"],
    ["npm test -- x", true, "npm test *", "fixed"],
  ])("%s (ok=%s, pattern %s) → %s", (cmd, ok, pattern, want) => {
    expect(verdict(cmd, ok, pattern)).toBe(want);
  });

  it("a failing plain run is missed; redirections and quotes are ignored", () => {
    expect(verdict("npm test > /tmp/log 2>&1", false)).toBe("missed");
    expect(verdict('npm "test"', true)).toBe("fixed");
    expect(verdict("echo 'npm test; x'", true)).toBe("no match");
  });
});

// Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #E1 #E2 #E3 #E4.
describe("checks joined with &&", () => {
  const run = (cmd: string, ok: boolean, pattern: string) => classifyOracleRun(cmd, ok, pattern, ROOT, inside);

  it("E1 matches the same commands in the same order only", () => {
    const joined = "npm run build && npm test";
    expect(run(joined, true, joined)).toEqual({ kind: "run", ok: true });
    expect(run("set -o pipefail; npm run build && npm test 2>&1 | tee /tmp/x", true, joined)).toEqual({ kind: "run", ok: true });
    for (const other of ["npm test", "npm run build", "npm test && npm run build", "npm run build; npm test", "npm run build && npm run lint && npm test"])
      expect(run(other, true, joined).kind, other).toBe("no-match");
    expect(run(`${joined}; echo done`, true, joined).kind).toBe("ignored");
  });

  it.each([
    `node packages/context-budget/bin/context-budget.mjs measure -o /tmp/cb.json && node -e "const n=require('/tmp/cb.json').breakdown.skills.map(s=>s.name);process.exit(n.includes('Nano Banana Image Generation')||n.includes('craft-studio')||n.length>160?1:0)"`,
    "python3 packages/video-transcription/.pi/skills/youtube-srt/scripts/enrich-hardware.py docs/models/models.jsonl /tmp/hwp-oracle && test $(wc -l < /tmp/hwp-oracle/hardware-perf.jsonl) -ge 15",
  ])("E2 a stored check run verbatim matches: %s", (cmd) => {
    expect(run(cmd, true, cmd)).toEqual({ kind: "run", ok: true });
  });

  it("E2 a redirection inside $(…) is part of the command; a top-level one is not", () => {
    const check = "test $(wc -l < a.txt) -ge 15";
    expect(run("test $(wc -l < b.txt) -ge 15", true, check).kind).toBe("no-match");
    expect(run(`${check} > /tmp/log 2>&1`, true, check)).toEqual({ kind: "run", ok: true });
    expect(run("test $(a; b | c && d) = 1", true, "test $(a; b | c && d) = 1")).toEqual({ kind: "run", ok: true });
    expect(run("grep '>' b.txt", true, "grep '>' a.txt").kind).toBe("no-match");
  });

  it("E3 an environment assignment of the pattern is required", () => {
    expect(run("npm test", true, "RUN_E2E=1 npm test").kind).toBe("no-match");
    expect(run("RUN_E2E=0 npm test", true, "RUN_E2E=1 npm test").kind).toBe("no-match");
    expect(run("RUN_E2E=1 npm test", true, "RUN_E2E=1 npm test")).toEqual({ kind: "run", ok: true });
    expect(run("CI=1 RUN_E2E=1 npm test", false, "RUN_E2E=1 npm test")).toEqual({ kind: "run", ok: false });
  });

  it("E4 a failure is ignored when another command follows with &&", () => {
    expect(run("npm test && npm run deploy", false, "npm test").kind).toBe("ignored");
    expect(run("npm test && npm run deploy", true, "npm test")).toEqual({ kind: "run", ok: true });
  });

  it("patterns with ; || | or cd stay unmatched", () => {
    for (const p of ["npm test; echo x", "npm test || true", "npm test | cat", "cd pkg && npm test"]) expect(run(p, true, p).kind, p).toBe("no-match");
  });
});
