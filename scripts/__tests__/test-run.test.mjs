/**
 * The test runner: load record, exit codes, signals (change: prevent-flaky-tests, test-plan E5-E7, X1-X5).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { overloadReasons } from "../lib/machine-load.mjs";
import { failedFiles } from "../lib/test-report.mjs";
import { loadLines } from "../test-run.mjs";
import { alive, cleanEnv, RUNNER, script, start, stubbornTree, tempDir, treePids, until } from "./helpers/test-runs.mjs";

const NODE = process.execPath;
const ungated = (extra) => cleanEnv({ PI_TEST_GATE: "off", ...extra });

const result = (root, name, status, startTime = 1000, endTime = 2000) => ({ name: path.join(root, name), status, startTime, endTime, message: "", assertionResults: [] });

/** A command that writes the given reports and exits with `code`. */
function reportingCommand(dir, reports, code) {
  return script(
    dir,
    "command.mjs",
    `import fs from "node:fs";
fs.mkdirSync(process.env.PI_TEST_REPORT_DIR, { recursive: true });
for (const [name, text] of Object.entries(${JSON.stringify(reports)})) fs.writeFileSync(process.env.PI_TEST_REPORT_DIR + "/" + name, text);
process.exitCode = ${code};
`,
  );
}

describe("load during a failed file", () => {
  /** Calm samples every 2 s, one overloaded sample at `at` seconds. */
  const record = (at) => {
    const sample = (s, late) => {
      const values = { at: s * 1000, timerLateMs: late, cpuBusy: 100, cpuPressure: null, memoryLevel: 1, memoryPressure: null, coresOutside: 0 };
      return { ...values, overloaded: overloadReasons(values, 8) };
    };
    return { cores: 8, intervalMs: 2000, samples: [...[6, 9, 11, 13, 15, 18].map((s) => sample(s, 0)), sample(at, 700)] };
  };
  const failed = (start, end) => failedFiles({ testResults: [result("/repo", "a.test.ts", "failed", start * 1000, end * 1000)] }, "/repo");

  it("E5: a sample counts when it lies in the time range, widened by one interval on each side", () => {
    const [before, first, last, after] = [7.9, 8, 16, 16.1].map((at) => loadLines(failed(10, 14), record(at))[0]);
    for (const line of [before, after]) expect(line).toMatch(/^a\.test\.ts .*was not overloaded/);
    for (const line of [first, last]) expect(line).toMatch(/^a\.test\.ts \(\d\d:\d\d:\d\d to \d\d:\d\d:\d\d\): the machine was overloaded while this file ran: timer 700 ms late$/);
  });

  it("E5: the load is unknown without a time range or without samples", () => {
    expect(loadLines(failed(10, 10), record(10))[0]).toMatch(/a\.test\.ts: .*unknown/);
    expect(loadLines(failed(10, 14), { cores: 8, intervalMs: 2000, samples: [] })[0]).toMatch(/unknown/);
  });
});

describe("test-run", () => {
  it("E6: names a failed file of the real-process phase", async () => {
    const dir = tempDir();
    const command = reportingCommand(
      dir,
      {
        "vitest.json": JSON.stringify({ testResults: [result(dir, "main.test.ts", "passed")] }),
        "vitest-real-process.json": JSON.stringify({ testResults: [result(dir, "real.test.ts", "failed")] }),
      },
      1,
    );
    const { code, output } = await start(RUNNER, [NODE, command], { cwd: dir, env: ungated() }).done;
    expect(code).toBe(1);
    expect(output).toMatch(/real\.test\.ts.*machine/);
    expect(output).not.toContain("main.test.ts");
  });

  it.each([0, 1, 7])("E7: keeps exit code %i and passes arguments on unchanged", async (code) => {
    const dir = tempDir();
    const command = script(dir, "print.mjs", `console.log(JSON.stringify(process.argv.slice(2))); process.exitCode = ${code};`);
    const run = await start(RUNNER, [NODE, command, "a b", "--flag=x"], { cwd: dir, env: ungated() }).done;
    expect(run.code).toBe(code);
    expect(run.output).toContain('["a b","--flag=x"]');
  });

  it("writes the load record", async () => {
    const dir = tempDir();
    await start(RUNNER, [NODE, "-e", "0"], { cwd: dir, env: ungated() }).done;
    const record = JSON.parse(fs.readFileSync(path.join(dir, "test-results", "host-load.json"), "utf8"));
    expect(record).toMatchObject({ version: 1, intervalMs: 2000, samples: expect.any(Array) });
  });

  it("reports a command that cannot start", async () => {
    const run = await start(RUNNER, ["no-such-command-here"], { cwd: tempDir(), env: ungated() }).done;
    expect(run.code).toBe(127);
    expect(run.output).toContain("no-such-command-here");
  });

  it.each(["SIGTERM", "SIGINT"])("X1: %s ends the command and its detached grandchild before the runner exits", async (signal) => {
    const dir = tempDir();
    const run = start(RUNNER, [NODE, stubbornTree(dir)], { cwd: dir, env: ungated({ PI_TEST_STOP_GRACE_MS: "300" }) });
    const pids = await treePids(dir);
    process.kill(run.pid, signal);
    const { code } = await run.done;
    expect(pids.filter(alive)).toEqual([]);
    expect(code).toBe(signal === "SIGTERM" ? 143 : 130);
  });

  it("lets the command clean up on SIGTERM when `ps` is not available", async () => {
    const dir = tempDir();
    const command = script(
      dir,
      "polite.mjs",
      `import fs from "node:fs";
process.on("SIGTERM", () => { fs.writeFileSync("cleaned", ""); process.exit(0); });
setInterval(() => {}, 1000);
fs.writeFileSync("ready", "");`,
    );
    const run = start(RUNNER, [NODE, command], { cwd: dir, env: ungated({ PATH: dir }) });
    await until(() => fs.existsSync(path.join(dir, "ready")), "the command to start");
    process.kill(run.pid, "SIGTERM");
    expect((await run.done).code).toBe(143);
    expect(fs.existsSync(path.join(dir, "cleaned"))).toBe(true);
  });

  // Root ignores folder permissions.
  it.skipIf(process.getuid?.() === 0)("a nested run keeps the exit code when its scratch folder cannot be removed", async () => {
    const dir = tempDir();
    const command = script(
      dir,
      "locked.mjs",
      `import fs from "node:fs";
const locked = process.env.PI_TEST_REPORT_DIR + "/locked";
fs.mkdirSync(locked + "/inner", { recursive: true });
fs.chmodSync(locked, 0o500);
fs.writeFileSync("scratch", process.env.PI_TEST_REPORT_DIR);`,
    );
    const run = await start(RUNNER, [NODE, command], { cwd: dir, env: cleanEnv({ PI_TEST_RUNNER_ACTIVE: "1" }) }).done;
    const scratch = fs.readFileSync(path.join(dir, "scratch"), "utf8");
    fs.chmodSync(path.join(scratch, "locked"), 0o700);
    fs.rmSync(scratch, { recursive: true });
    expect(run.code).toBe(0);
    expect(run.output).toMatch(/warning: cannot remove/);
  });

  it("X2: SIGKILL to the runner's process group ends the command tree", async () => {
    const dir = tempDir();
    const run = start(RUNNER, [NODE, stubbornTree(dir)], { cwd: dir, env: ungated() });
    const pids = await treePids(dir);
    process.kill(-run.pid, "SIGKILL");
    await until(() => !pids.some(alive), "the command tree to end");
  });

  it.each([0, 1])("X3: a record that cannot be written leaves exit code %i as it is", async (code) => {
    const dir = tempDir();
    fs.writeFileSync(path.join(dir, "test-results"), "a file, not a folder");
    const run = await start(RUNNER, [NODE, "-e", `process.exitCode = ${code}`], { cwd: dir, env: ungated() }).done;
    expect(run.code).toBe(code);
    expect(run.output).toMatch(/warning: cannot write the machine load/);
  });

  it("X4: names no file from the reports of an earlier run", async () => {
    const dir = tempDir();
    fs.mkdirSync(path.join(dir, "test-results"));
    for (const [name, file] of [["vitest.json", "old-main.test.ts"], ["vitest-real-process.json", "old-real.test.ts"]]) {
      fs.writeFileSync(path.join(dir, "test-results", name), JSON.stringify({ testResults: [result(dir, file, "failed")] }));
    }
    const run = await start(RUNNER, [NODE, "-e", "process.exitCode = 1"], { cwd: dir, env: ungated() }).done;
    expect(run.code).toBe(1);
    expect(run.output).not.toMatch(/old-(main|real)/);
  });

  it("X5: a nested run keeps the outer reports and load record, and does not wait", async () => {
    const dir = tempDir();
    const inner = reportingCommand(dir, { "vitest.json": '{"from":"inner"}', "host-load.json": '{"from":"inner"}' }, 0);
    const outer = script(
      dir,
      "outer.mjs",
      `import { spawnSync } from "node:child_process";
import fs from "node:fs";
fs.mkdirSync("test-results", { recursive: true });
fs.writeFileSync("test-results/vitest.json", '{"from":"outer"}');
const env = { ...process.env };
delete env.PI_TEST_GATE;
process.exitCode = spawnSync(process.execPath, [${JSON.stringify(RUNNER)}, process.execPath, ${JSON.stringify(inner)}], { stdio: "inherit", env }).status;
`,
    );
    const { code, output } = await start(RUNNER, [NODE, outer], { cwd: dir, env: ungated() }).done;
    expect(code).toBe(0);
    expect(output).not.toMatch(/waiting/);
    expect(fs.readFileSync(path.join(dir, "test-results", "vitest.json"), "utf8")).toBe('{"from":"outer"}');
    expect(JSON.parse(fs.readFileSync(path.join(dir, "test-results", "host-load.json"), "utf8")).samples).toEqual(expect.any(Array));
  });
});
