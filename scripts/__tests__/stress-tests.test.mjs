/**
 * The stress check, with a stub in place of `npm run test:parallel`
 * (change: prevent-flaky-tests, test-plan E23-E28, X14-X17).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { loadManifest } from "../slow-tier-args.mjs";
import { loadEnvGated } from "../test-selection/verify-executed.mjs";
import { alive, cleanEnv, freePort, RUNNER, readLines, script, start, tempDir, until } from "./helpers/test-runs.mjs";

const STRESS = path.resolve(import.meta.dirname, "..", "stress-tests.mjs");
const SLOW_TEST = 60_000;
const A = "a.test.ts";
const PASS = { [A]: "passed" };

/**
 * `rounds[n]` says what round n does (0 = without load; the last entry repeats): `{ results: { file: status },
 * errors, raw, exit, hang }`; `hang` lasts until the file `go` exists. The stub logs the requested files of each round to `calls`.
 */
function project(rounds, files = [A]) {
  const dir = tempDir();
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), "");
  }
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  fs.writeFileSync(
    path.join(bin, "npm"),
    `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const rounds = ${JSON.stringify(rounds)};
const n = fs.existsSync("calls") ? fs.readFileSync("calls", "utf8").split("\\n").length - 1 : 0;
fs.appendFileSync("calls", process.argv.slice(2).join(" ") + "\\n");
const round = rounds[Math.min(n, rounds.length - 1)];
const dir = process.env.PI_TEST_REPORT_DIR;
fs.mkdirSync(dir, { recursive: true });
const testResults = Object.entries(round.results ?? {}).map(([file, status]) => ({
  name: path.resolve(file), status: status === "failed" ? "failed" : "passed", message: "", startTime: 1, endTime: 2,
  assertionResults: [{ fullName: "t", status }],
}));
if (round.raw !== null) fs.writeFileSync(dir + "/vitest.json", round.raw ?? JSON.stringify({ testResults }));
fs.writeFileSync(dir + "/outside-errors.json", JSON.stringify({ count: round.errors ?? 0 }));
process.exitCode = round.exit ?? (testResults.some((r) => r.status === "failed") ? 1 : 0);
if (round.hang) {
  const timer = setInterval(() => fs.existsSync("go") && clearInterval(timer), 20);
}
`,
    { mode: 0o755 },
  );
  return dir;
}

/** Start the check in `dir`; the slot is off unless a test is about it. */
function stress(dir, args, env = {}, file = STRESS) {
  const PATH = `${path.join(dir, "bin")}${path.delimiter}${process.env.PATH}`;
  const base = { PATH, PI_TEST_GATE: "off", PI_STRESS_CPU_WORKERS: "1", GITHUB_STEP_SUMMARY: path.join(dir, "summary.md"), GITHUB_OUTPUT: path.join(dir, "output") };
  return start(file, args, { cwd: dir, env: cleanEnv({ ...base, ...env }) });
}

const calls = (dir) => readLines(path.join(dir, "calls"));
const read = (dir, name) => (fs.existsSync(path.join(dir, name)) ? fs.readFileSync(path.join(dir, name), "utf8") : "");
const passed = { results: PASS };
const failed = { results: { [A]: "failed" } };

function selection(dir, value) {
  fs.writeFileSync(path.join(dir, "selection.json"), JSON.stringify({ enumerated: true, base: "abc", changed: [A], shards: [[A], [], [], []], ...value }));
  return ["--selection", "selection.json"];
}

describe("rounds under load", () => {
  it("E23: 2 failed rounds of 10 fail the check", async () => {
    const dir = project([passed, passed, failed, passed, failed, passed]);
    const { code, output } = await stress(dir, [A]).done;
    expect(code).toBe(1);
    expect(output).toMatch(/a\.test\.ts` failed 2 of 10 rounds/);
    expect(calls(dir)).toEqual(Array(11).fill(`run test:parallel -- ${A}`));
  });

  it.each([
    [2, true],
    [3, false],
  ])("E23: %i completed rounds without a failure pass; warning: %s", async (rounds, warns) => {
    const { code, output } = await stress(project([passed]), [A], { PI_STRESS_ROUNDS: String(rounds) }).done;
    expect(code).toBe(0);
    expect(/warning: .*not sufficiently tested/.test(output)).toBe(warns);
  });

  it("E24: a failing sibling with a similar name does not count", async () => {
    const dir = project([{ results: { ...PASS, "a.test.tsx": "failed" } }]);
    const { code, output } = await stress(dir, [A], { PI_STRESS_ROUNDS: "3" }).done;
    expect(code).toBe(0);
    expect(output).toMatch(/a\.test\.ts` passed 3 rounds/);
  });

  it("E27: --report-only turns a failure into a warning", async () => {
    const { code, output } = await stress(project([passed, failed]), ["--report-only", A], { PI_STRESS_ROUNDS: "3" }).done;
    expect(code).toBe(0);
    expect(output).toMatch(/warning: .*failed 3 of 3 rounds/);
  });

  it("X14: the round in progress at the time limit is stopped and not counted", async () => {
    const dir = project([passed, passed, passed, passed, { ...passed, hang: true }]);
    // The time limit (minutes) is reached when the file `expire` appears, not when a clock says so.
    const wrapper = script(
      dir,
      "limit.mjs",
      `import fs from "node:fs";
const real = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...args) => {
  if (!(ms > 60_000)) return real(fn, ms, ...args);
  const timer = setInterval(() => { if (fs.existsSync("expire")) { clearInterval(timer); fn(...args); } }, 20);
  return timer;
};
await import(${JSON.stringify(STRESS)});
`,
    );
    const run = stress(dir, [A], {}, wrapper);
    await until(() => calls(dir).length === 5, "round 4 to start");
    fs.writeFileSync(path.join(dir, "expire"), "");
    const { code, output } = await run.done;
    expect(calls(dir)).toHaveLength(5);
    expect(output).toMatch(/passed 3 rounds/);
    expect(output).not.toMatch(/warning|error/);
    expect(code).toBe(0);
  });

  it.each([
    ["the report is missing", { raw: null, exit: 1 }],
    ["the report is malformed", { raw: "{oops" }],
    ["a requested file is not in the report", { results: { "other.test.ts": "passed" } }],
    ["an error is raised outside a test", { ...passed, errors: 1 }],
    ["vitest fails without a failed file", { ...passed, exit: 1 }],
  ])("X16: when %s, the round counts as failed", async (_name, broken) => {
    const { code, output } = await stress(project([passed, passed, broken, passed]), [A], { PI_STRESS_ROUNDS: "3" }).done;
    expect(code).toBe(1);
    expect(output).toMatch(/failed 1 of 3 rounds/);
  });
});

describe("round without load (X15)", () => {
  it("a file that fails there fails the check", async () => {
    const dir = project([failed]);
    const { code, output } = await stress(dir, [A]).done;
    expect(code).toBe(1);
    expect(output).toMatch(/a\.test\.ts` failed without load/);
    expect(calls(dir)).toHaveLength(1);
  });

  it("a requested file that is missing from the report fails the check", async () => {
    const both = [A, "b.test.ts"];
    const { code, output } = await stress(project([passed], both), both, { PI_STRESS_ROUNDS: "3" }).done;
    expect(code).toBe(1);
    expect(output).toMatch(/b\.test\.ts` failed without load/);
  });

  it("a file whose tests all skip is left out and listed", async () => {
    const both = [A, "b.test.ts"];
    const dir = project([{ results: { [A]: "skipped", "b.test.ts": "passed" } }], both);
    const { code } = await stress(dir, both, { PI_STRESS_ROUNDS: "3" }).done;
    expect(code).toBe(0);
    expect(calls(dir).slice(1)).toEqual(Array(3).fill("run test:parallel -- b.test.ts"));
    expect(read(dir, "summary.md")).toMatch(/not tested: `a\.test\.ts` \(it ran no test/);
  });
});

describe("choosing files in a pull request", () => {
  it("E25: only collected unit test files outside the slow and environment-gated lists run", async () => {
    const [slow, gated] = [loadManifest()[0], loadEnvGated()[0]];
    const out = { "deleted.test.ts": /deleted/, "uncollected.test.ts": /unit shard/, "real.test.ts": /unit shard/, "x.budget.test.ts": /unit shard/, [slow]: /slow tier/, [gated]: /environment-gated/ };
    const dir = project([passed], [A, "uncollected.test.ts", "real.test.ts", "x.budget.test.ts"]);
    const args = selection(dir, { changed: [A, "src/code.ts", ...Object.keys(out)], shards: [[A, slow], [gated], [], []], realProcess: ["real.test.ts"] });
    expect((await stress(dir, args, { PI_STRESS_ROUNDS: "3" }).done).code).toBe(0);
    expect(new Set(calls(dir))).toEqual(new Set([`run test:parallel -- ${A}`]));
    const listed = read(dir, "summary.md").split("\n");
    for (const [file, reason] of Object.entries(out)) expect(listed.find((l) => l.includes(`not tested: \`${file}\``))).toMatch(reason);
    expect(listed.join()).not.toContain("src/code.ts");
  });

  it("nothing changed: success without running tests", async () => {
    const dir = project([passed]);
    const { code } = await stress(dir, [...selection(dir, { changed: ["docs/x.md"] }), "--plan"]).done;
    expect(code).toBe(0);
    expect(read(dir, "output")).toBe("work=false\n");
    expect(read(dir, "summary.md")).toContain("no unit test file to test");
  });

  it("--plan says that there is work without running it", async () => {
    const dir = project([passed]);
    expect((await stress(dir, [...selection(dir, {}), "--plan"]).done).code).toBe(0);
    expect(read(dir, "output")).toBe("work=true\n");
    expect(calls(dir)).toEqual([]);
  });

  it.each([
    ["an unknown base", { base: null }],
    ["a selection without shards", { shards: undefined }],
  ])("E26: %s passes with a warning", async (_name, value) => {
    const dir = project([passed]);
    const { code, output } = await stress(dir, selection(dir, value)).done;
    expect(code).toBe(0);
    expect(output).toMatch(/warning: .*no file was tested/);
    expect(calls(dir)).toEqual([]);
  });

  /** A GitHub API that answers the pull request request with `reply`. */
  async function api(status, body) {
    const seen = [];
    const server = http.createServer((req, res) => {
      seen.push([req.url, req.headers.authorization]);
      res.writeHead(status, { "content-type": "application/json", connection: "close" }).end(body);
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    onTestFinished(() => new Promise((resolve) => server.close(resolve)));
    return { seen, env: { GITHUB_API_URL: `http://127.0.0.1:${server.address().port}`, GITHUB_REPOSITORY: "o/r", PR_NUMBER: "7", GITHUB_TOKEN: "secret", PI_STRESS_ROUNDS: "3" } };
  }

  it("E26: the label skips the check and says so", async () => {
    const dir = project([passed]);
    const { seen, env } = await api(200, JSON.stringify({ labels: [{ name: "x" }, { name: "stress:skip" }] }));
    const { code } = await stress(dir, selection(dir, {}), env).done;
    expect(code).toBe(0);
    expect(calls(dir)).toEqual([]);
    expect(seen).toEqual([["/repos/o/r/pulls/7", "Bearer secret"]]);
    expect(read(dir, "summary.md")).toContain("skipped by label");
  });

  it.each([
    ["without the label", 200, '{"labels":[]}'],
    ["when the label cannot be read", 500, "no"],
  ])("E26: the rounds run %s", async (_name, status, body) => {
    const dir = project([passed]);
    const { env } = await api(status, body);
    expect((await stress(dir, selection(dir, {}), env).done).code).toBe(0);
    expect(calls(dir)).toHaveLength(4);
  });
});

describe("machine-wide slot (E28)", () => {
  it("a gated run names the stress run and waits; a nested stress run does not wait", async () => {
    const dir = project([passed, { ...passed, hang: true }]);
    const slot = { PI_TEST_GATE: "", PI_TEST_GATE_PORT: String(await freePort()), PI_TEST_GATE_CALM_LIMIT_MS: "1", PI_TEST_GATE_MEASURE_MS: "10" };
    const holder = stress(dir, [A], slot);
    await until(() => calls(dir).length === 2, "the stress run to reach its first round");
    const gated = start(RUNNER, [process.execPath, "-e", "console.log('ran')"], { cwd: tempDir(), env: cleanEnv(slot) });
    await until(() => gated.output().includes(`waiting for npm run test:stress in ${dir} (PID ${holder.pid})`), "the gated run to name the stress run");
    const nested = await stress(project([passed]), [A], { ...slot, PI_TEST_RUNNER_ACTIVE: "1", PI_STRESS_ROUNDS: "3" }).done;
    expect(nested.code).toBe(0);
    expect(nested.output).not.toContain("waiting");
    expect(gated.output()).not.toContain("ran");
    process.kill(holder.pid, "SIGTERM");
    await holder.done;
    expect((await gated.done).output).toContain("ran");
  }, SLOW_TEST);
});

describe("load processes (X17)", () => {
  const loadOf = (pid) =>
    execFileSync("ps", ["-Ao", "pid=,ppid=,args="], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })
      .split("\n")
      .map((l) => l.trim().split(/\s+/))
      .filter(([, ppid, ...args]) => Number(ppid) === pid && args.join(" ").includes("load-worker.mjs"))
      .map(([p]) => Number(p));

  it.each([
    ["success", 0],
    ["failure", 1],
    ["SIGTERM", 143],
    ["SIGKILL", null],
  ])("none is left after %s", async (end, expected) => {
    const dir = project([passed, { ...(end === "failure" ? failed : passed), hang: true }]);
    const run = stress(dir, [A], { PI_STRESS_ROUNDS: "1" });
    const load = await until(() => calls(dir).length === 2 && loadOf(run.pid).length === 2 && loadOf(run.pid), "the load processes");
    if (end.startsWith("SIG")) process.kill(run.pid, end);
    else fs.writeFileSync(path.join(dir, "go"), "");
    expect((await run.done).code).toBe(expected);
    await until(() => !load.some(alive), "the load processes to end");
  });

  it.each([
    ["does not count when its tests passed", passed, 0, /warning: only 0 rounds/],
    ["still fails the check when a test failed", failed, 1, /a\.test\.ts` failed 1 of 1 rounds/],
  ])("a round in which a load process died %s", async (_name, outcome, expected, says) => {
    const dir = project([passed, { ...outcome, hang: true }]);
    const run = stress(dir, [A], { PI_STRESS_ROUNDS: "3" });
    const [first] = await until(() => calls(dir).length === 2 && loadOf(run.pid).length === 2 && loadOf(run.pid), "the load processes");
    process.kill(first, "SIGKILL");
    await until(() => !loadOf(run.pid).includes(first), "the load process to end");
    fs.writeFileSync(path.join(dir, "go"), "");
    const { code, output } = await run.done;
    expect(output).toMatch(/warning: a load process ended early/);
    expect(output).toMatch(says);
    expect(code).toBe(expected);
  });
});
