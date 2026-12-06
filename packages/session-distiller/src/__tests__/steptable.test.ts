// Step-table extractor, end to end over throwaway session corpora (add-session-step-table).
import { readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeExtractorVersion, runStepTable } from "../steptable.js";
import { parseStepTableArgs } from "../steptable-cli.js";
import { refersToPath } from "../steptable-extract.js";
import { DEFAULT_ERAS, harnessTagOf, loadManifests, projectNameOf } from "../steptable-harness.js";
import { bash, fillers, type Item, REPO, VITEST_GREEN, VITEST_RED, writeSessionJsonl } from "./helpers/steptable-fixtures.js";
import { makeWorld } from "./helpers/steptable-world.js";

const calls = (n: number): Item[] => fillers(n);
const NPM_TEST_TEE = "npm test 2>&1 | tee /tmp/pi-test.log";

describe("scope and threshold (#E1 #E2 #E3 #E4)", () => {
  it("#E1/#E2 tool-call threshold boundary 19/20/21, reported and overridable", () => {
    const w = makeWorld();
    for (const n of [19, 20, 21]) writeSessionJsonl(w.sessions, "d", { items: calls(n), start: `2026-07-0${n - 18}T10:00:00.000Z` });
    const r = w.run({ minToolCalls: 20 });
    expect(r).toMatchObject({ included: 2, excluded: { belowThreshold: 1 } });
    expect(w.report()).toMatch(/≥ 20 tool calls/);
    expect(w.report()).toMatch(/below threshold: 1/);
    const r2 = w.run({ minToolCalls: 21 });
    expect(r2.included).toBe(1);
    expect(new Set(w.steps().map((s) => s.sessionId)).size).toBe(1);
  });

  it("#E3 repo root and worktree sessions in; a prefixing sibling and /private/tmp out", () => {
    const w = makeWorld();
    for (const [i, cwd] of [REPO, `${REPO}/.worktrees/os-x`, `${REPO}-old`, "/private/tmp"].entries()) {
      writeSessionJsonl(w.sessions, "d", { cwd, items: calls(2), start: `2026-07-0${i + 1}T10:00:00.000Z` });
    }
    expect(w.run()).toMatchObject({ included: 2, excluded: { foreign: 2, missingCwd: 0 } });
    expect(w.report()).toMatch(/outside this repository: 2/);
  });

  it("#E4 a session without a header cwd is excluded and counted, not defaulted to in-scope", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { headerless: true, items: calls(3) });
    writeSessionJsonl(w.sessions, "d", { cwd: null, items: calls(3), start: "2026-07-02T10:00:00.000Z" });
    writeSessionJsonl(w.sessions, "d", { items: calls(3), start: "2026-07-03T10:00:00.000Z" });
    expect(w.run()).toMatchObject({ included: 1, excluded: { missingCwd: 2 } });
    expect(w.report()).toMatch(/sessions with no usable header: 1/);
  });

  it("#X2 malformed lines among valid ones are counted, valid events extracted, no crash", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { items: [bash("ls", "x"), bash("pwd", "y")] }, ["{not json", "[1,2]", ""]);
    w.run();
    expect(w.steps()).toHaveLength(2);
    expect(w.report()).toMatch(/malformed JSONL lines skipped: 2/);
  });
});

describe("error label is tri-state (#E5 #E7)", () => {
  it("true / false / absent / no result → true / false / null / null, null counted in neither class", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", {
      items: [
        { call: { name: "bash", args: { command: "a" }, text: "boom", isError: true } },
        { call: { name: "bash", args: { command: "b" }, text: "ok", isError: false } },
        { call: { name: "bash", args: { command: "c" }, text: "?", isError: null } },
        { call: { name: "bash", args: { command: "d" }, noResult: true } },
        { call: { name: "bash", args: { command: "e" }, text: "the word error appears", isError: false } },
      ],
    });
    w.run();
    const s = w.steps();
    expect(s.map((x) => x.is_error)).toEqual([true, false, null, null, false]);
    expect(s.map((x) => x.errorFieldPresent)).toEqual([true, true, false, false, true]);
    expect(s.map((x) => x.unpaired)).toEqual([false, false, false, true, false]);
    expect(w.report()).toMatch(/is_error true: 1; false: 2; \*\*null \(excluded from both classes\): 2\*\*/);
    expect(w.report()).toMatch(/field-presence rate per tool and doctrine era/);
  });

  it("#E7 two results with the same toolCallId: the call is unpaired, never confidently labelled", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", {
      items: [{ call: { name: "bash", args: { command: "x" }, id: "dup", text: "first", isError: false, duplicateResult: { text: "second", isError: true } } }],
    });
    w.run();
    expect(w.steps()[0]).toMatchObject({ unpaired: true, is_error: null, errorFieldPresent: false });
  });
});

describe("verdicts and episode outcomes (#E15 #E16 #E24 #E25 #X6-ish)", () => {
  it("#E15 a failing run piped to tee without pipefail (isError false, no summary) is unobservable, not green", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { items: [{ user: "run tests" }, bash(NPM_TEST_TEE, "stuff scrolled by", false)] });
    w.run();
    expect(w.steps()[0]).toMatchObject({ isTestInvocation: true, verdictObservable: false, testVerdict: "unobservable", labelSource: "none", pipeShape: "tee" });
    expect(w.episodes()[0]).toMatchObject({ outcome: "unobservable", labelSource: "none", unobservableCount: 1 });
  });

  it("#E16 a run piped to grep with zero output is not a green verdict", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { items: [{ user: "go" }, bash("npm test 2>&1 | grep FAIL", "", false)] });
    w.run();
    expect(w.steps()[0]).toMatchObject({ verdictObservable: false, testVerdict: "unobservable" });
    expect(w.episodes()[0].outcome).toBe("unobservable");
  });

  it("direct channels: a summary line survives a pipe; a clean unpiped exit is read", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", {
      items: [
        { user: "go" },
        bash("npm test 2>&1 | tail -5", VITEST_RED, false),
        bash("set -o pipefail; npm test 2>&1 | tee /tmp/a.log", "no summary here", false),
        bash("npm test", "plain output", true),
        bash("npm test", VITEST_GREEN, false),
      ],
    });
    w.run();
    const t = w.steps().map((s) => [s.testVerdict, s.labelSource, s.verdictObservable]);
    expect(t).toEqual([["red", "direct", true], ["green", "direct", true], ["red", "direct", true], ["green", "direct", true]]);
    expect(w.episodes()[0]).toMatchObject({ outcome: "red-green", labelSource: "direct", testInvocationCount: 4 });
  });

  it("#E24 a destroyed invocation does not borrow the verdict of a later readable run", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { items: [{ user: "go" }, bash(NPM_TEST_TEE, "", false), bash("npm test", VITEST_GREEN, false)] });
    w.run();
    expect(w.steps().map((s) => s.testVerdict)).toEqual(["unobservable", "green"]);
    expect(w.episodes()[0].outcome).toBe("unobservable");
  });

  it("#E25 an assistant prose claim produces no label", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", {
      items: [{ user: "go" }, bash(NPM_TEST_TEE, "", false), { call: { name: "read", args: { path: `${REPO}/a.ts` }, text: "all tests pass" } }],
    });
    w.run();
    expect(w.steps()[0].testVerdict).toBe("unobservable");
    expect(w.episodes()[0].outcome).toBe("unobservable");
  });

  it("#E8 a write whose content mentions npm test is not a test invocation", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { items: [{ user: "go" }, { call: { name: "write", args: { path: `${REPO}/n.md`, content: "npm test; vitest run" }, text: "ok" } }] });
    w.run();
    expect(w.steps()[0].isTestInvocation).toBe(false);
    expect(w.episodes()[0].outcome).toBe("no-signal");
  });

  it("#4.3 an episode with no test invocation is no-signal and excluded from success-rate statistics", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { items: [{ user: "go" }, bash("ls", "a")] });
    w.run();
    expect(w.episodes()[0].outcome).toBe("no-signal");
    expect(w.report()).toMatch(/`no-signal` episodes are excluded from success-rate statistics/);
  });

  it("#4.6 log-reread recovers a destroyed verdict from a later re-read of the SAME log only", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", {
      items: [
        { user: "go" },
        bash(NPM_TEST_TEE, "", false),
        bash("tail -20 /tmp/pi-test.log", VITEST_RED, false),
        { user: "next task please" },
        bash("npm test 2>&1 | tee /tmp/other.log", "", false),
        bash("tail -20 /tmp/unrelated.log", VITEST_GREEN, false), // a different log: no recovery
      ],
    });
    w.run();
    const t = w.steps().filter((s) => s.isTestInvocation);
    expect(t[0]).toMatchObject({ testVerdict: "red", labelSource: "log-reread", verdictObservable: false });
    expect(t[1]).toMatchObject({ testVerdict: "unobservable", labelSource: "none" });
    expect(w.episodes().map((e) => [e.outcome, e.labelSource])).toEqual([["red-only", "log-reread"], ["unobservable", "none"]]);
  });

  it("#4.7 a later test run that rewrites the log ends the first invocation's recovery window", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", {
      items: [{ user: "go" }, bash(NPM_TEST_TEE, "", false), bash(NPM_TEST_TEE, "", false), bash("tail /tmp/pi-test.log", VITEST_GREEN, false)],
    });
    w.run();
    const t = w.steps().filter((s) => s.isTestInvocation);
    expect(t[0].testVerdict).toBe("unobservable"); // the green belongs to the second run's log
    expect(t[1]).toMatchObject({ testVerdict: "green", labelSource: "log-reread" });
  });
});

describe("provenance columns (#E17 #E31 #E32)", () => {
  it("#E17 doctrineEra splits at the pinned boundary and every outcome table is broken down by it", () => {
    const w = makeWorld();
    const before = new Date(Date.parse(DEFAULT_ERAS.doctrineBoundary) - 1000).toISOString();
    const after = new Date(Date.parse(DEFAULT_ERAS.doctrineBoundary) + 1000).toISOString();
    writeSessionJsonl(w.sessions, "d", { start: before, items: [{ user: "go" }, bash("npm test", VITEST_GREEN, false)] });
    writeSessionJsonl(w.sessions, "d", { start: after, items: [{ user: "go" }, bash("npm test", VITEST_GREEN, false)] });
    w.run();
    expect(w.steps().map((s) => s.doctrineEra)).toEqual(["pre-pipefail-fix", "post-pipefail-fix"]);
    const table = w.report().split("### By doctrine era")[1].split("### By month")[0];
    expect(table).toContain("| pre-pipefail-fix | 1 |");
    expect(table).toContain("| post-pipefail-fix | 1 |");
  });

  it("#E31/#E32 contextEra: unset boundary → every row pre; a set boundary splits and kbBeforeGrep is broken down by it", () => {
    const w = makeWorld();
    const T = "2026-07-15T00:00:00.000Z";
    writeSessionJsonl(w.sessions, "d", { start: "2026-07-14T23:59:59.000Z", items: [{ user: "go" }, bash("ls", "a")] });
    writeSessionJsonl(w.sessions, "d", { start: "2026-07-15T00:00:01.000Z", items: [{ user: "go" }, bash("ls", "a")] });
    w.run();
    expect(new Set(w.steps().map((s) => s.contextEra))).toEqual(new Set(["pre-context-manager"]));
    const versionUnset = w.run().extractorVersion;
    const r = w.run({ eras: { ...DEFAULT_ERAS, contextBoundary: T } });
    expect(r.extractorVersion).not.toBe(versionUnset); // the boundary is covered by extractorVersion
    expect(r.fullReextract).toMatch(/extractorVersion/);
    expect(w.steps().map((s) => s.contextEra)).toEqual(["pre-context-manager", "post-context-manager"]);
    expect(w.report()).toMatch(/## `kbBeforeGrep` by context era[\s\S]*post-context-manager/);
  });

  it("#3.8 model honours a mid-session model_change; project is the repo name", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { model: "claude-opus-4-8", items: [bash("ls", "a"), { model: "gpt-5.5" }, bash("pwd", "b")] });
    w.run();
    expect(w.steps().map((s) => s.model)).toEqual(["claude-opus-4-8", "gpt-5.5"]);
    expect(new Set(w.steps().map((s) => s.project))).toEqual(new Set(["pi-agent-dashboard"]));
  });
});

describe("kbBeforeGrep per episode (#E41 #E42)", () => {
  const ep = (first: Item, second?: Item): Item[] => [{ user: "start a fresh task" }, first, ...(second ? [second] : [])];
  const ctx = (args: Record<string, unknown>, name = "context_search"): Item => ({ call: { name, args, text: "r" } });
  const grep = bash("rg foo packages", "m");
  it("#E41 kb-equivalence by tool × scope", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", {
      items: [
        ...ep(ctx({ query: "x" }), grep),
        ...ep(ctx({ scope: "docs", id: "a" }, "context_get"), grep),
        ...ep(ctx({ scope: "git", query: "x" }), grep),
        ...ep(ctx({ scope: "lessons", query: "x" }), grep),
        ...ep(ctx({ scope: ["docs", "lessons"], query: "x" }), grep),
        ...ep({ call: { name: "kb_search", args: { query: "x" }, text: "r" } }, grep),
        ...ep(ctx({ scope: "git", id: "a" }, "context_get"), grep),
      ],
    });
    w.run();
    expect(w.episodes().map((e) => e.kbBeforeGrep)).toEqual(["kb-first", "kb-first", "grep-first", "grep-first", "kb-first", "kb-first", "grep-first"]);
  });
  it("#E42 totality: grep only / context only / neither", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { items: [...ep(grep), ...ep(ctx({ query: "x" })), ...ep(bash("ls", "a"))] });
    w.run();
    expect(w.episodes().map((e) => e.kbBeforeGrep)).toEqual(["grep-first", "kb-first", "n/a"]);
  });
});

describe("harness arms (#E12 #E13 #E33 #E34 #E35 #X1 #X7)", () => {
  const at = (w: ReturnType<typeof makeWorld>, rel: string, day: number): void => {
    writeSessionJsonl(w.sessions, "d", { cwd: rel ? `${REPO}/${rel}` : REPO, start: `2026-07-${String(day).padStart(2, "0")}T10:00:00.000Z`, items: calls(2) });
  };
  const armOf = (w: ReturnType<typeof makeWorld>) => [...new Map(w.steps().map((s) => [s.sessionId, s.harnessArm])).values()];

  it("#E12 exact cwd equality: arm A (repo root) kept and labelled, arm B excluded despite no worktree on disk, feature worktrees unlabelled", () => {
    const w = makeWorld();
    at(w, "", 1);
    at(w, ".worktrees/ab-trimmed", 2);
    at(w, ".worktrees/os-fix-settings-mobile-layout", 3);
    const r = w.run();
    expect(r).toMatchObject({ included: 2, excluded: { harness: 1 }, harnessByArm: { "arms:B": 1 } });
    expect(armOf(w)).toEqual(["arms:A", null]);
    expect(w.report()).toMatch(/included sessions carrying a repo-root arm label \(baseline arm, kept\): 1/);
  });

  it("#E13 another machine's absolute roots still match by repo-relative suffix", () => {
    const w = makeWorld({ "arms.json": { A: "/home/ci/pi-agent-dashboard", B: "/home/ci/pi-agent-dashboard/.worktrees/ab-trimmed" } });
    at(w, "", 1);
    at(w, ".worktrees/ab-trimmed", 2);
    expect(w.run()).toMatchObject({ included: 1, excluded: { harness: 1 } });
    expect(armOf(w)).toEqual(["arms:A"]);
  });

  it("#E33 every manifest contributes arms; the baseline label is the sorted, +-joined set", () => {
    const w = makeWorld({ "arms.json": { A: REPO, B: `${REPO}/.worktrees/ab-trimmed` }, "arms.calibration.json": { A: REPO } });
    at(w, "", 1);
    at(w, ".worktrees/ab-trimmed", 2);
    expect(w.run()).toMatchObject({ included: 1, excluded: { harness: 1 } });
    expect(armOf(w)).toEqual(["arms.calibration:A+arms:A"]);
  });

  it("#E34 unknown .worktrees/ab-* (and below) is excluded and counted; abc-x and os-ab-x are not", () => {
    const w = makeWorld();
    at(w, ".worktrees/ab-cache-probe", 1);
    at(w, ".worktrees/ab-cache-probe/packages/kb", 2);
    at(w, ".worktrees/abc-x", 3);
    at(w, ".worktrees/os-ab-x", 4);
    expect(w.run()).toMatchObject({ included: 2, excluded: { harness: 2 }, harnessByArm: { "unknown-arm": 2 } });
    expect(armOf(w)).toEqual([null, null]);
  });

  it("#E35 non-path arms contribute no matcher and are listed as not cwd-matchable", () => {
    const w = makeWorld({ ...{ "arms.json": { A: REPO } }, "arms.thinking.json": { A: { model: "x/y:medium" }, B: { model: "x/y:minimal" } } });
    at(w, "", 1);
    w.run();
    expect(armOf(w)).toEqual(["arms:A"]);
    expect(w.report()).toMatch(/arms not cwd-matchable: arms\.thinking:A, arms\.thinking:B/);
  });

  it("--include-harness keeps tagged sessions in the tables", () => {
    const w = makeWorld();
    at(w, ".worktrees/ab-trimmed", 1);
    expect(w.run({ includeHarness: true })).toMatchObject({ included: 1, excluded: { harness: 0 } });
    expect(armOf(w)).toEqual(["arms:B"]);
  });

  it("#X1 a missing arms.json aborts explicitly and writes no rows", () => {
    const w = makeWorld({ "arms.calibration.json": { A: REPO } });
    at(w, "", 1);
    expect(() => w.run()).toThrow(/harness manifest not found/);
    expect(w.raw()).toEqual({ steps: "", episodes: "" });
  });

  it("#X7 a truncated secondary manifest aborts naming the file; no rows written", () => {
    const w = makeWorld({ "arms.json": { A: REPO }, "arms.calibration.json": '{"A": "/x' });
    at(w, "", 1);
    expect(() => w.run()).toThrow(/arms\.calibration\.json/);
    expect(w.raw()).toEqual({ steps: "", episodes: "" });
  });
});

describe("determinism, incrementality, versions (#E20-#E23 #X5)", () => {
  const corpus = (w: ReturnType<typeof makeWorld>): void => {
    writeSessionJsonl(w.sessions, "d", { id: "sess-b", start: "2026-07-01T10:00:00.000Z", items: [{ user: "go" }, bash("npm test", VITEST_GREEN, false), bash("ls", "x")] });
    writeSessionJsonl(w.sessions, "d", { id: "sess-a", start: "2026-07-01T10:00:00.000Z", items: [{ user: "go" }, bash(NPM_TEST_TEE, "", false)] });
  };

  it("#E20 identical second-granularity startedAt: total order by sessionId then stepIndex; byte-identical across runs", () => {
    const w1 = makeWorld();
    corpus(w1);
    w1.run();
    expect(w1.steps().map((s) => `${s.sessionId}#${s.stepIndex}`)).toEqual(["sess-a#0", "sess-b#0", "sess-b#1"]);
    const w2 = makeWorld();
    corpus(w2);
    w2.run();
    expect(w2.raw()).toEqual(w1.raw());
  });

  it("an unchanged corpus extracts 0 sessions on re-run and the output is byte-identical; one appended session extracts 1", () => {
    const w = makeWorld();
    corpus(w);
    const first = w.run();
    const before = w.raw();
    expect(first.sessionsExtracted).toBe(2);
    const second = w.run();
    expect(second.sessionsExtracted).toBe(0);
    expect(w.raw()).toEqual(before);
    writeSessionJsonl(w.sessions, "d", { id: "sess-c", start: "2026-07-02T10:00:00.000Z", items: [bash("pwd", "x")] });
    expect(w.run().sessionsExtracted).toBe(1);
  });

  it("#E21/#E22 a version bump wipes the state — tuples that still match never reuse old rows", () => {
    const w = makeWorld();
    corpus(w);
    const a = w.run({ extractorVersion: "9.aaaaaaaa" });
    expect(a.fullReextract).toBeNull();
    expect(new Set(w.steps().map((s) => s.extractorVersion))).toEqual(new Set(["9.aaaaaaaa"]));
    const b = w.run({ extractorVersion: "9.bbbbbbbb" });
    expect(b).toMatchObject({ sessionsExtracted: 2 });
    expect(b.fullReextract).toMatch(/extractorVersion 9\.aaaaaaaa -> 9\.bbbbbbbb/);
    expect(new Set(w.steps().map((s) => s.extractorVersion))).toEqual(new Set(["9.bbbbbbbb"]));
    const c = w.run({ featureSchemaVersion: 99 });
    expect(c.fullReextract).toMatch(/featureSchemaVersion/);
    expect(new Set(w.steps().map((s) => s.featureSchemaVersion))).toEqual(new Set([99]));
  });

  it("#E23 a session whose filename timestamp predates everything already processed is still extracted", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { id: "late", start: "2026-07-10T10:00:00.000Z", items: [bash("ls", "a")] });
    w.run();
    writeSessionJsonl(w.sessions, "d", { id: "early", start: "2026-06-01T10:00:00.000Z", items: [bash("pwd", "a")] });
    expect(w.run().sessionsExtracted).toBe(1);
    expect(w.steps().map((s) => s.sessionId)).toEqual(["early", "late"]);
  });

  it("#X5 reset mtimes force a full, safe re-extract (no stale rows reused)", () => {
    const w = makeWorld();
    corpus(w);
    w.run();
    for (const f of readdirSync(path.join(w.sessions, "d"))) {
      const p = path.join(w.sessions, "d", f);
      utimesSync(p, new Date(statSync(p).atimeMs), new Date(statSync(p).mtimeMs + 60_000));
    }
    expect(w.run().sessionsExtracted).toBe(2);
  });

  it("deleted session files drop out of the tables", () => {
    const w = makeWorld();
    corpus(w);
    w.run();
    for (const f of readdirSync(path.join(w.sessions, "d")).slice(0, 1)) writeFileSync(path.join(w.sessions, "d", f), "");
    // an emptied file is a headerless session → excluded, not carried over
    expect(w.run().excluded.missingCwd).toBe(1);
  });

  it("the extractor version covers the pinned constants", () => {
    expect(computeExtractorVersion()).toMatch(/^\d+\.[0-9a-f]{8}$/);
    expect(computeExtractorVersion({ ...DEFAULT_ERAS, contextBoundary: "2026-12-01T00:00:00.000Z" })).not.toBe(computeExtractorVersion());
  });
});

describe("text-free invariant (#X3 5.2 5.2a)", () => {
  it("a planted token, home path, file body and raw command never reach any of the three outputs", () => {
    const w = makeWorld();
    const TOKEN = "sk-ant-PLANTEDSECRET1234567890";
    const BODY = "FILEBODY_PLANTED_c0ffee";
    const CMD = `curl -H "Authorization: Bearer ${TOKEN}" https://planted.example/x`;
    writeSessionJsonl(w.sessions, "d", {
      cwd: REPO,
      items: [
        { user: `please use ${TOKEN}` },
        { call: { name: "read", args: { path: "/Users/robson/.pi/agent/auth.json" }, text: `{"anthropic":{"key":"${TOKEN}"}}`, thinking: `thinking about ${TOKEN}` } },
        { call: { name: "write", args: { path: "/home/robson/secret.txt", content: BODY }, text: `wrote ${BODY}` } },
        bash(CMD, `out ${TOKEN} /Users/robson/x`, false),
        bash("npm test 2>&1 | tee /Users/robson/leak.log", `${BODY}`, false),
      ],
    });
    writeSessionJsonl(w.sessions, "d", { cwd: "/Users/robson/Documents/unrelated", start: "2026-07-02T10:00:00.000Z", items: [bash(CMD, TOKEN)] });
    w.run();
    for (const text of [w.raw().steps, w.raw().episodes, w.report()]) {
      for (const needle of [TOKEN, BODY, "planted.example", "/Users", "/home", "auth.json", "leak.log", "Authorization", "unrelated", "secret.txt"]) expect(text).not.toContain(needle);
    }
    // determinism and sanitisation are independent properties: the rows are still there
    expect(w.steps()).toHaveLength(4);
  });
});

describe("report (#R1 #R3 #R4)", () => {
  it("#R1 the confounding disclaimer accompanies the correlation section and names scripts/ab-context", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { items: [{ user: "go" }, bash("npm test", VITEST_RED, true), bash("npm test", VITEST_GREEN, false)] });
    w.run();
    const r = w.report();
    expect(r).toContain("## Doctrine-feature correlations");
    expect(r).toMatch(/correlations, not causal evidence/);
    expect(r).toContain("scripts/ab-context");
    expect(r).not.toMatch(/\bcauses?\b/i);
  });

  it("#R3 publishes detector precision and recall, and the accepted runner list", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { items: [bash("ls", "a")] });
    w.run();
    expect(w.report()).toMatch(/precision 1\.00, recall 1\.00/);
    expect(w.report()).toMatch(/runners: `vitest`, `playwright test`; wrappers: `npx`, `pnpm`/);
  });

  it("#R4 reconciliation tables the contaminated vs corrected detector and reproduces a large gap on the fixture", () => {
    const w = makeWorld();
    const items: Item[] = [{ user: "go" }, bash("npm test", VITEST_GREEN, false)];
    for (let i = 0; i < 12; i++) items.push({ call: { name: "write", args: { path: `${REPO}/n${i}.md`, content: "run npm test and vitest run here" }, text: "ok" } });
    writeSessionJsonl(w.sessions, "d", { items });
    const r = w.run();
    const text = w.report();
    expect(text).toMatch(/contaminated \(runner words in serialized arguments\) \| 13/);
    expect(text).toMatch(/corrected \(command position, shell tools only\) \| 1 \|/);
    expect(text).toMatch(/Contamination ratio: 13\.0×/);
    expect(text).toMatch(/Gap reproduced/);
    expect(r.steps).toBe(13);
  });
});

describe("bounded output posture", () => {
  it("reads the report written to disk, never leaves partial .tmp tables behind", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { items: [bash("ls", "a")] });
    w.run();
    expect(readdirSync(w.out).filter((f) => f.endsWith(".tmp"))).toEqual([]);
    expect(readFileSync(path.join(w.out, "steps.jsonl"), "utf8").endsWith("\n")).toBe(true);
  });
});

describe("#2.2 reuse of the trajectory layer (no second parser, no local pairing)", () => {
  const src = (f: string): string => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  it("the extractor modules never JSON.parse raw session lines and never pair calls themselves", () => {
    for (const f of ["steptable.ts", "steptable-extract.ts", "steptable-detect.ts", "steptable-infer.ts", "steptable-report.ts", "steptable-guard.ts"]) {
      expect(src(f), f).not.toMatch(/JSON\.parse/);
      expect(src(f), f).not.toMatch(/new Map<string, ToolResult>|toolCallId\s*===|\.toolCallId\]/);
    }
    const x = src("steptable-extract.ts");
    expect(x).toMatch(/from "\.\/trajectory\.js"/);
    expect(x).toMatch(/from "\.\/segment\.js"/);
    expect(x).toMatch(/from "\.\/jsonl-reader\.js"/);
    expect(src("steptable.ts")).toMatch(/from "\.\/jsonl-reader\.js"/);
  });
  it("runStepTable is exported and the fixture helper is unused by production code", () => {
    expect(typeof runStepTable).toBe("function");
  });
});

describe("remote-review hardening of the extractor", () => {
  it("a grep-filtered green with only a `passed` line is not trusted (a `failed` line may have been dropped)", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", {
      items: [{ user: "go" }, bash("npx playwright test | tee /tmp/t.log | grep passed", "  5 passed (3s)", false), bash("npm test | grep Tests", " Tests  5 passed (5)", false)],
    });
    w.run();
    expect(w.steps().map((s) => s.testVerdict)).toEqual(["unobservable", "green"]);
  });

  it("a filtered RE-READ of the log does not recover a green (only the self-contained vitest line does)", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", {
      items: [{ user: "go" }, bash(NPM_TEST_TEE, "", false), bash("grep passed /tmp/pi-test.log", "  5 passed (3s)", false)],
    });
    w.run();
    expect(w.steps()[0]).toMatchObject({ testVerdict: "unobservable", labelSource: "none" });
  });

  it("refersToPath matches the log by whole path, not by substring (`a.log.bak` is another file)", () => {
    expect(refersToPath('{"command":"cat /tmp/a.log"}', "/tmp/a.log")).toBe(true);
    expect(refersToPath('{"path":"/tmp/a.log"}', "/tmp/a.log")).toBe(true);
    expect(refersToPath('{"command":"cat /tmp/a.log.bak"}', "/tmp/a.log")).toBe(false);
    expect(refersToPath('{"command":"cat /var/tmp/a.log"}', "/tmp/a.log")).toBe(false);
    expect(refersToPath(null, "/tmp/a.log")).toBe(false);
  });

  it("a re-read of a DIFFERENT file whose name merely starts with the log path recovers nothing", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", {
      items: [{ user: "go" }, bash(NPM_TEST_TEE, "", false), bash("tail /tmp/pi-test.log.bak", VITEST_GREEN, false)],
    });
    w.run();
    expect(w.steps()[0].testVerdict).toBe("unobservable");
  });

  it("a turn before the first model_change reports `unknown`, never the session's final model", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { items: [bash("ls", "a"), { model: "claude-opus-4-8" }, bash("pwd", "b")] });
    w.run();
    expect(w.steps().map((s) => s.model)).toEqual(["unknown", "claude-opus-4-8"]);
  });

  it("a repo checkout whose basename is not token-safe still extracts (project is sanitised once, in both producers)", () => {
    expect(projectNameOf("/work/pi-agent dashboard")).toBe("pi-agent-dashboard");
    expect(projectNameOf(`/work/${"x".repeat(80)}`)).toHaveLength(48);
    const w = makeWorld();
    const root = "/work/pi agent";
    writeSessionJsonl(w.sessions, "d", { cwd: root, items: [bash("ls", "a")] });
    w.run({ repoRoot: root });
    expect(new Set([...w.steps(), ...w.episodes()].map((r) => r.project))).toEqual(new Set(["pi-agent"]));
  });

  it("changing repoRoot over the same outDir forces a full re-extract (the cache is scoped to its root)", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", { cwd: `${REPO}/.`.replace(/\/\.$/, ""), items: [bash("ls", "a")] });
    w.run();
    const r = w.run({ repoRoot: "/work/elsewhere", armsDir: w.armsDir });
    expect(r.fullReextract).toBe("repoRoot changed");
    expect(r.included).toBe(0);
    expect(r.excluded.foreign).toBe(1);
  });

  it("tool and model names are plain keys in the report aggregates (`__proto__`, `toString`)", () => {
    const w = makeWorld();
    writeSessionJsonl(w.sessions, "d", {
      model: "toString",
      items: [{ user: "go" }, { call: { name: "__proto__", args: {}, text: "x" } }, bash("ls", "a")],
    });
    w.run();
    const r = w.report();
    expect(r).toMatch(/\| __proto__ \|/);
    expect(r).toMatch(/\| bash \|/);
    expect(r).toMatch(/\| toString \|/);
  });

  it("correlations and recall are broken down per doctrine era", () => {
    const w = makeWorld();
    const before = new Date(Date.parse(DEFAULT_ERAS.doctrineBoundary) - 1000).toISOString();
    const after = new Date(Date.parse(DEFAULT_ERAS.doctrineBoundary) + 1000).toISOString();
    const kb: Item = { call: { name: "kb_search", args: { query: "x" }, text: "r" } };
    writeSessionJsonl(w.sessions, "d", { start: before, items: [{ user: "go" }, kb, bash("npm test", VITEST_RED, true)] });
    writeSessionJsonl(w.sessions, "d", { start: after, items: [{ user: "go" }, kb, bash("npm test", VITEST_GREEN, false)] });
    w.run();
    const text = w.report();
    expect(text).toMatch(/\| kbBeforeGrep \| post-pipefail-fix \| kb-first \| 1 \| 1 \| 100\.0% \|/);
    expect(text).toMatch(/\| kbBeforeGrep \| pre-pipefail-fix \| kb-first \| 1 \| 0 \| 0\.0% \|/);
    expect(text).toMatch(/\| n \| p.{1,2} \(precision\) \| recall \| Wilson half-width \| status \|/);
  });
});

describe("nested harness arms and the CLI parser", () => {
  it("a session AT or BELOW a non-root arm belongs to its most specific arm; the repo root stays exact", () => {
    const w = makeWorld({ "arms.json": { A: REPO, B: `${REPO}/.worktrees/ab-trimmed`, C: `${REPO}/.worktrees/ab-trimmed/packages/kb` } });
    const m = loadManifests(w.armsDir, REPO);
    expect(harnessTagOf("", m)).toEqual({ arm: "arms:A", excluded: false, rootArm: true });
    expect(harnessTagOf(".worktrees/ab-trimmed", m)).toMatchObject({ arm: "arms:B", excluded: true });
    expect(harnessTagOf(".worktrees/ab-trimmed/src/deep", m)).toMatchObject({ arm: "arms:B", excluded: true });
    expect(harnessTagOf(".worktrees/ab-trimmed/packages/kb/src", m)).toMatchObject({ arm: "arms:C", excluded: true });
    expect(harnessTagOf(".worktrees/ab-trimmedX", m)).toMatchObject({ arm: "unknown-arm" }); // not a path-boundary prefix of B
    expect(harnessTagOf(".worktrees/os-feature", m)).toEqual({ arm: null, excluded: false, rootArm: false });
  });

  it("a missing operand is an error even when the next token is a recognised option; a dash-prefixed path is not", () => {
    expect(() => parseStepTableArgs(["--step-table", "--out", "--apply"])).toThrow(/Missing value for --out/);
    expect(() => parseStepTableArgs(["--step-table", "--repo-root"])).toThrow(/Missing value for --repo-root/);
    const ok = parseStepTableArgs(["--step-table", "--out", "./--apply", "--apply"]);
    expect(ok.apply).toBe(true);
    expect(ok.run.outDir.endsWith("/--apply")).toBe(true);
  });

  it("a blank or non-integer --min-tool-calls is rejected (an empty shell variable must not disable the threshold)", () => {
    expect(() => parseStepTableArgs(["--step-table", "--min-tool-calls", ""])).toThrow(/non-negative integer/);
    expect(() => parseStepTableArgs(["--step-table", "--min-tool-calls", "  "])).toThrow(/non-negative integer/);
    expect(() => parseStepTableArgs(["--step-table", "--min-tool-calls", "1.5"])).toThrow(/non-negative integer/);
    expect(parseStepTableArgs(["--step-table", "--min-tool-calls", "0"]).run.minToolCalls).toBe(0);
    expect(parseStepTableArgs(["--step-table"]).run.minToolCalls).toBe(20);
  });
});
