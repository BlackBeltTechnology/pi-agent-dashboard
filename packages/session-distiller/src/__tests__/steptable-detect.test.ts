// Detector behaviour for the step table (add-session-step-table): test-invocation position (#E8-#E11),
// verdict channels, kb-equivalence (#E29/#E30), pathKey (#E19), detector accuracy (#R3).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  analyzeTestCommand,
  argKindOf,
  contaminatedIsTest,
  isGrepInvocation,
  isKbEquivalent,
  pathKeyOf,
  shellCommandOf,
  splitShell,
  summaryVerdict,
} from "../steptable-detect.js";
import { scoreDetector } from "../steptable-report.js";
import type { ToolCall } from "../types.js";

const call = (name: string, args: Record<string, unknown>): ToolCall => ({ id: "x", name, arguments: args });
const bashCall = (command: string): ToolCall => call("bash", { command });
const isTest = (c: ToolCall): boolean => {
  const cmd = shellCommandOf(c);
  return cmd !== undefined && analyzeTestCommand(cmd) !== null;
};

describe("#E8 test invocation is detected at the command position only", () => {
  it("a write whose content mentions npm test, an echo, and a real run: only the run counts", () => {
    const write = call("write", { path: "a.md", content: "run `npm test` then vitest run" });
    const echo = bashCall("echo npm test");
    const real = bashCall("npm test");
    expect([isTest(write), isTest(echo), isTest(real)]).toEqual([false, false, true]);
    // the contaminated planning detector would have counted all three
    expect([contaminatedIsTest(write), contaminatedIsTest(echo), contaminatedIsTest(real)]).toEqual([true, true, true]);
  });

  it("a runner word inside a heredoc body or a quoted string is not a command", () => {
    expect(isTest(bashCall("cat > /tmp/x.sh <<'EOF'\nnpm test\nEOF"))).toBe(false);
    expect(isTest(bashCall('python3 -c "print(1)" && echo "vitest run"'))).toBe(false);
  });
});

describe("#E9 env prefixes and chaining", () => {
  it.each(["CI=1 npm test -- --run", "cd pkg && npx vitest run", "HOME=$(mktemp -d) npx vitest run 2>&1 | tail -5", "(cd p && npm test)", "time npm test"])("%s", (cmd) => {
    expect(isTest(bashCall(cmd))).toBe(true);
  });
});

describe("#E10 npm-script indirection: the LITERAL invoked command is matched", () => {
  it("npm run quality:changed is not a test run even though its body ends in `npm test`", () => {
    expect(isTest(bashCall("npm run quality:changed"))).toBe(false);
    expect(isTest(bashCall("npm run test:e2e"))).toBe(true);
    expect(isTest(bashCall("npm run testing"))).toBe(false);
  });
});

describe("#E11 interpreters are not wrappers", () => {
  it.each(["node scripts/split-large-agents.mjs", "pnpm dlx vitest", "node --test x.test.ts", "bun test", "tsx scripts/a.ts vitest"])("%s", (cmd) => {
    expect(isTest(bashCall(cmd))).toBe(false);
  });
});

describe("shell analysis: pipe shape and exit reliability", () => {
  it("piped without pipefail severs the exit status; pipefail restores it", () => {
    expect(analyzeTestCommand("npm test 2>&1 | tee /tmp/l.log")).toMatchObject({ pipeShape: "tee", exitReliable: false, pipefail: false, logPath: "/tmp/l.log" });
    expect(analyzeTestCommand("set -o pipefail; npm test 2>&1 | tee /tmp/l.log")).toMatchObject({ pipeShape: "tee", exitReliable: true, pipefail: true });
    expect(analyzeTestCommand("npm test | grep FAIL")?.pipeShape).toBe("grep");
    expect(analyzeTestCommand("npm test | tail -5")?.pipeShape).toBe("tail");
    expect(analyzeTestCommand("npm test")).toMatchObject({ pipeShape: "none", exitReliable: true });
  });
  it("a masking `; echo` / `|| true` / trailing & makes the exit unreliable; `&&` does not", () => {
    expect(analyzeTestCommand("npm test; echo done")?.exitReliable).toBe(false);
    expect(analyzeTestCommand("npm test || true")?.exitReliable).toBe(false);
    expect(analyzeTestCommand("npm test &")?.exitReliable).toBe(false);
    expect(analyzeTestCommand("npm test && echo ok")?.exitReliable).toBe(true);
  });
  it("captures a redirect log path", () => {
    expect(analyzeTestCommand("npm test > /tmp/o.log 2>&1")?.logPath).toBe("/tmp/o.log");
    expect(analyzeTestCommand("npm test 2>&1 >/dev/null")?.logPath).toBeUndefined();
  });
  it("splitShell keeps $(…) and quotes whole and does not split on 2>&1", () => {
    const segs = splitShell('HOME=$(mktemp -d; echo x) npm test 2>&1 | tee "a b.log"; echo done');
    expect(segs.map((s) => s.opAfter)).toEqual(["|", ";", ""]);
  });
});

describe("summaryVerdict reads runner summaries only", () => {
  it("red/green from vitest and playwright summary lines", () => {
    expect(summaryVerdict(" Tests  1 failed | 3 passed (4)")).toBe("red");
    expect(summaryVerdict(" Test Files  2 passed (2)\n Tests  9 passed (9)")).toBe("green");
    expect(summaryVerdict("  2 failed\n  5 passed (3s)")).toBe("red");
    expect(summaryVerdict("")).toBeNull();
    expect(summaryVerdict("all tests pass")).toBeNull(); // prose is not a verdict
  });
  it("a grep-filtered green needs the vitest Tests line (a hidden `failed` line may have been dropped)", () => {
    expect(summaryVerdict("  5 passed (3s)", { requireVitestLine: true })).toBeNull();
    expect(summaryVerdict(" Tests  5 passed (5)", { requireVitestLine: true })).toBe("green");
  });
});

describe("#E29 / #E30 kb-equivalence and grep detection", () => {
  it.each([
    [call("context_search", { query: "x" }), true],
    [call("context_get", { scope: "docs", id: "a" }), true],
    [call("context_search", { scope: "git", query: "x" }), false],
    [call("context_search", { scope: "lessons", query: "x" }), false],
    [call("context_search", { scope: ["docs", "lessons"], query: "x" }), true],
    [call("kb_search", { query: "x" }), true],
    [call("context_get", { scope: "git", id: "a" }), false],
    [call("bash", { command: "rg foo" }), false],
  ])("%j", (c, want) => {
    expect(isKbEquivalent(c)).toBe(want);
  });
  it("grep detection: a search counts, a filter of another command's output does not", () => {
    expect(isGrepInvocation(bashCall("rg foo packages"))).toBe(true);
    expect(isGrepInvocation(bashCall("cd x && grep -rn foo ."))).toBe(true);
    expect(isGrepInvocation(bashCall("git grep foo"))).toBe(true);
    expect(isGrepInvocation(bashCall("npm test 2>&1 | grep FAIL"))).toBe(false);
    expect(isGrepInvocation(call("read", { path: "a" }))).toBe(false);
  });
});

describe("#E19 pathKey", () => {
  const R = "/work/repo";
  it("same path twice is stable; different paths sharing a basename differ; normalisation is pinned", () => {
    const a = pathKeyOf("/work/repo/packages/a/index.ts", "/work/repo", R);
    const b = pathKeyOf("/work/repo/packages/b/index.ts", "/work/repo", R);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).toBe(pathKeyOf("/work/repo/packages/a/index.ts", "/work/repo", R));
    expect(a).not.toBe(b);
    // relative to the session cwd, and a worktree checkout folds into the same repo path
    expect(pathKeyOf("packages/a/index.ts", "/work/repo", R)).toBe(a);
    expect(pathKeyOf("/work/repo/.worktrees/os-x/packages/a/index.ts", "/work/repo/.worktrees/os-x", R)).toBe(a);
    expect(pathKeyOf(undefined, "/", R)).toBeNull();
  });
});

describe("argKind is enumerated, never free text", () => {
  it("shell head verb / file target kind / tool families", () => {
    expect(argKindOf(bashCall("cd x && rg foo"), false)).toBe("bash:rg");
    expect(argKindOf(bashCall("some-weird-binary --flag"), false)).toBe("bash:other");
    expect(argKindOf(bashCall("npm test"), true)).toBe("bash:test");
    expect(argKindOf(call("read", { path: "a/__tests__/x.test.ts" }), false)).toBe("read:test");
    expect(argKindOf(call("edit", { path: "README.md" }), false)).toBe("edit:doc");
    expect(argKindOf(call("kb_search", {}), false)).toBe("kb");
  });
});

describe("#R3 detector accuracy on the committed hand-labelled sample", () => {
  const sample = JSON.parse(readFileSync(new URL("../steptable-detector-sample.json", import.meta.url), "utf8")) as { command: string; isTest: boolean }[];
  it("scores precision and recall (and beats the contaminated planning detector)", () => {
    const corrected = scoreDetector(sample, (c) => analyzeTestCommand(c) !== null);
    const contaminated = scoreDetector(sample, (c) => contaminatedIsTest(bashCall(c)));
    expect(sample.length).toBeGreaterThanOrEqual(50);
    expect(corrected.precision).toBe(1);
    expect(corrected.recall).toBe(1);
    expect(contaminated.precision!).toBeLessThan(corrected.precision!);
  });
});

describe("remote-review hardening of the shell analysis", () => {
  it("an unquoted shell comment executes nothing (`# deferred; npm test`), a quoted # does", () => {
    expect(analyzeTestCommand("# deferred; npm test")).toBeNull();
    expect(analyzeTestCommand("ls # then; npm test\nnpm test")).not.toBeNull();
    expect(analyzeTestCommand('echo "#x" && npm test')).not.toBeNull();
    expect(analyzeTestCommand("echo a#b; npm test")).not.toBeNull(); // `#` not at a word start is literal
  });

  it("the EFFECTIVE pipefail setting wins: `set +o pipefail` undoes it", () => {
    expect(analyzeTestCommand("set -o pipefail; set +o pipefail; npm test | tee /tmp/r.log")).toMatchObject({ pipefail: false, exitReliable: false });
    expect(analyzeTestCommand("set +o pipefail; set -o pipefail; npm test | tee /tmp/r.log")).toMatchObject({ pipefail: true, exitReliable: true });
  });

  it("filtering ANYWHERE downstream is tracked, not just the first stage", () => {
    expect(analyzeTestCommand("npx playwright test | tee /tmp/t.log | grep passed")).toMatchObject({ pipeShape: "tee", filtered: true, logPath: "/tmp/t.log" });
    expect(analyzeTestCommand("npm test 2>&1 | tee /tmp/t.log")).toMatchObject({ filtered: false });
    expect(analyzeTestCommand("npm test | tail -3")?.filtered).toBe(true);
    expect(analyzeTestCommand("npm test")?.filtered).toBe(false);
  });

  it("a foreign command in the && chain owns its own exit status", () => {
    expect(analyzeTestCommand("npm test && false")?.exitReliable).toBe(false);
    expect(analyzeTestCommand("false && npm test")?.exitReliable).toBe(false);
    expect(analyzeTestCommand("npm run build && npm test")?.exitReliable).toBe(false);
    expect(analyzeTestCommand("cd pkg && npm test")?.exitReliable).toBe(true);
    expect(analyzeTestCommand("sleep 1; npm test")?.exitReliable).toBe(true); // `;` — the test is the last command
    expect(analyzeTestCommand("npm test && echo ok")?.exitReliable).toBe(true);
  });
});
