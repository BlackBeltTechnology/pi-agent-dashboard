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
