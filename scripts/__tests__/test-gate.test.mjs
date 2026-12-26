/**
 * The local gate: one full run per machine, and the calm-machine wait
 * (change: prevent-flaky-tests, test-plan E11-E15, X6-X9).
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { gateEnabled, gateSettings, takeSlot, waitForSlot } from "../lib/test-slot.mjs";
import { waitForCalm } from "../test-run.mjs";
import { alive, cleanEnv, freePort, listenOn, RUNNER, readLines, script, start, tempDir, until } from "./helpers/test-runs.mjs";

const NODE = process.execPath;
const SLOW = 60_000;

/** The slot on a port of its own; the calm-machine wait ends after one measurement. */
const gated = (port, extra) => cleanEnv({ PI_TEST_GATE_PORT: String(port), PI_TEST_GATE_CALM_LIMIT_MS: "1", PI_TEST_GATE_MEASURE_MS: "10", ...extra });

/**
 * A command that logs `<name> start`, runs until `<dir>/<name>.go` exists (at once with `free`) and logs `<name> end`.
 */
function loggingCommand(dir) {
  return script(
    dir,
    "command.mjs",
    `import fs from "node:fs";
const [name, free] = process.argv.slice(2);
const log = (what) => fs.appendFileSync(${JSON.stringify(path.join(dir, "log"))}, name + " " + what + "\\n");
if (process.env.STUBBORN) process.on("SIGTERM", () => {});
log("start " + process.pid);
const timer = setInterval(() => {
  if (!free && !fs.existsSync(${JSON.stringify(dir)} + "/" + name + ".go")) return;
  clearInterval(timer);
  log("end");
}, 20);
`,
  );
}

const logOf = (dir) => readLines(path.join(dir, "log"));
const events = (dir) => logOf(dir).map((l) => l.split(" ").slice(0, 2).join(" "));
const started = (dir, name) => until(() => logOf(dir).find((l) => l.startsWith(`${name} start`)), `${name} to start`, SLOW);
const release = (dir, name) => fs.writeFileSync(path.join(dir, `${name}.go`), "");

describe("one full run at a time", () => {
  it("E11: the second run names the first and starts its command after the first has ended", async () => {
    const dir = tempDir();
    const [treeA, treeB] = ["worktree-a", "worktree-b"].map((n) => path.join(dir, n));
    for (const t of [treeA, treeB]) fs.mkdirSync(t);
    const command = loggingCommand(dir);
    const env = gated(await freePort());
    const a = start(RUNNER, [NODE, command, "a"], { cwd: treeA, env });
    await started(dir, "a");
    const b = start(RUNNER, [NODE, command, "b", "free"], { cwd: treeB, env });
    await until(() => b.output().includes(`waiting for npm test in ${treeA} (PID ${a.pid})`), "b to name a");
    release(dir, "a");
    expect((await b.done).code).toBe(0);
    expect(events(dir)).toEqual(["a start", "a end", "b start", "b end"]);
  }, SLOW);

  it.each(["PI_TEST_GATE_HOLDER_LIMIT_MS", "PI_TEST_GATE_TOTAL_LIMIT_MS"])("E12: after %s the run starts with a warning", async (limit) => {
    const dir = tempDir();
    const command = loggingCommand(dir);
    const port = await freePort();
    const a = start(RUNNER, [NODE, command, "a"], { cwd: dir, env: gated(port) });
    await started(dir, "a");
    const b = start(RUNNER, [NODE, command, "b", "free"], { cwd: dir, env: gated(port, { [limit]: "50" }) });
    const { code, output } = await b.done;
    expect(code).toBe(0);
    expect(output).toMatch(/warning: .*another full run is still active.*PID \d+/);
    expect(events(dir)).toEqual(["a start", "b start", "b end"]);
    release(dir, "a");
    await a.done;
  }, SLOW);

  it("E13: a new holder starts the limit for the same holder again", async () => {
    let time = 0;
    const asked = [];
    const holder = (pid) => ({ state: "holder", holder: { pid, pgid: null, startedAt: pid, tool: "npm test", worktree: `/w${pid}` } });
    const settings = { ...gateSettings({}), holderLimitMs: 10_000, totalLimitMs: 1_000_000 };
    const logged = [];
    const { slot } = await waitForSlot({
      tryTake: () => Promise.resolve(null),
      askHolder: () => {
        asked.push(time);
        return Promise.resolve(holder(time < 9000 ? 11 : 12));
      },
      settings,
      log: (t) => logged.push(t),
      now: () => time,
      sleep: (ms) => {
        time += ms;
        return Promise.resolve();
      },
    });
    expect(slot).toBeNull();
    // Holder 12 appeared at 9 s, so the wait lasts until 19 s, not 10 s.
    expect(asked.at(-1)).toBe(19_000);
    expect(logged.filter((l) => l.startsWith("waiting for")).map((l) => /\/w\d+/.exec(l)[0])).toEqual(["/w11", "/w12"]);
  });

  it("E14: CI, PI_TEST_GATE=off and nested runs do not wait; a plain run does", async () => {
    const dir = tempDir();
    const command = loggingCommand(dir);
    const port = await freePort();
    const a = start(RUNNER, [NODE, command, "a"], { cwd: dir, env: gated(port) });
    await started(dir, "a");
    const plain = start(RUNNER, [NODE, command, "plain", "free"], { cwd: dir, env: gated(port) });
    await until(() => plain.output().includes("waiting for npm test"), "the plain run to wait");
    for (const extra of [{ CI: "true" }, { PI_TEST_GATE: "off" }, { PI_TEST_RUNNER_ACTIVE: "1" }]) {
      expect(gateEnabled(cleanEnv(extra))).toBe(false);
      const run = await start(RUNNER, [NODE, command, "free", "free"], { cwd: dir, env: gated(port, extra) }).done;
      expect(run.code).toBe(0);
      expect(run.output).not.toMatch(/waiting|warning/);
    }
    expect(events(dir)).not.toContain("plain start");
    release(dir, "a");
    expect((await plain.done).code).toBe(0);
    await a.done;
  }, SLOW);
});

describe("another program on the port", () => {
  const quick = { PI_TEST_GATE_REPLY_MS: "300" };
  const ESC = String.fromCharCode(27);
  const forged = JSON.stringify({ kind: "pi-test-slot", pid: 4242, pgid: null, tool: `${ESC}[2Jnpm test`, worktree: `${ESC}]0;x${String.fromCharCode(7)}/w`, startedAt: 1 });

  it.each([
    ["HTTP", (s) => s.end("HTTP/1.1 400 Bad Request\r\n\r\n")],
    ["1 MB of data", (s) => s.end("x".repeat(1024 * 1024))],
    ["control characters", (s) => s.end(`${ESC}[31mred${ESC}[0m`)],
    ["nothing", () => {}],
  ])("X6: %s: the command runs without the slot, after a warning", async (_name, reply) => {
    const dir = tempDir();
    const port = await freePort();
    await listenOn(port, reply);
    const run = await start(RUNNER, [NODE, "-e", "console.log('ran')"], { cwd: dir, env: gated(port, quick) }).done;
    expect(run.code).toBe(0);
    expect(run.output).toMatch(/warning: port \d+ .*without the machine-wide slot[\s\S]*ran/);
    expect(run.output).not.toContain(ESC);
    expect(run.output).not.toContain("xxx");
  });

  it("X6: a forged holder line is printed without control characters", async () => {
    const dir = tempDir();
    const port = await freePort();
    await listenOn(port, (s) => s.end(forged));
    const run = await start(RUNNER, [NODE, "-e", "0"], { cwd: dir, env: gated(port, { PI_TEST_GATE_HOLDER_LIMIT_MS: "1" }) }).done;
    expect(run.output).toMatch(/npm test in .*\/w \(PID 4242\)/);
    expect([...run.output].filter((c) => c < " " && c !== "\n")).toEqual([]);
  });
});

describe("a slow or dying holder", () => {
  const holderLine = (pid) => JSON.stringify({ kind: "pi-test-slot", tool: "npm test", pid, pgid: null, worktree: "/w", startedAt: 1 });

  it("X7: a holder that answers only the second attempt is waited for", async () => {
    const dir = tempDir();
    const port = await freePort();
    const holder = await listenOn(port, (s, n) => n >= 2 && s.end(holderLine(4242)));
    const run = start(RUNNER, [NODE, "-e", "console.log('ran')"], { cwd: dir, env: gated(port, { PI_TEST_GATE_REPLY_MS: "1000" }) });
    await until(() => run.output().includes("waiting for npm test in /w (PID 4242)"), "the run to wait");
    expect(run.output()).not.toContain("ran");
    await holder.close();
    const { output } = await run.done;
    expect(output).toContain("ran");
    expect(output).not.toContain("without the machine-wide slot");
  }, SLOW);

  it("X8: when the holder ends while being asked, the second run takes the slot", async () => {
    const dir = tempDir();
    const command = loggingCommand(dir);
    const port = await freePort();
    const dying = await listenOn(port, (s) => {
      s.destroy();
      void dying.close();
    });
    const second = start(RUNNER, [NODE, command, "second"], { cwd: dir, env: gated(port) });
    await started(dir, "second");
    expect(second.output()).not.toContain("without the machine-wide slot");
    const third = start(RUNNER, [NODE, command, "third", "free"], { cwd: dir, env: gated(port) });
    await until(() => third.output().includes(`(PID ${second.pid})`), "the third run to name the second");
    release(dir, "second");
    await third.done;
    expect(events(dir)).toEqual(["second start", "second end", "third start", "third end"]);
  }, SLOW);

  it("X9: after SIGKILL to the holder, a waiting run starts only when the old tests are gone", async () => {
    const dir = tempDir();
    const command = loggingCommand(dir);
    const port = await freePort();
    const holder = start(RUNNER, [NODE, command, "holder"], { cwd: dir, env: gated(port, { STUBBORN: "1" }) });
    const oldPid = Number((await started(dir, "holder")).split(" ")[2]);
    // The waiting command looks for the old one the moment it starts.
    const probe = script(
      dir,
      "probe.mjs",
      `let state = "gone"; try { process.kill(${oldPid}, 0); state = "alive"; } catch {}
console.log("old tests " + state);`,
    );
    const waiting = start(RUNNER, [NODE, probe], { cwd: dir, env: gated(port) });
    await until(() => waiting.output().includes(`(PID ${holder.pid})`), "the second run to wait");
    process.kill(holder.pid, "SIGKILL");
    const { output, code } = await waiting.done;
    expect(code).toBe(0);
    expect(output).toContain("old tests gone");
    expect(alive(oldPid)).toBe(false);
  }, SLOW);

  it("waits for the process group a killed holder left behind", async () => {
    const dir = tempDir();
    const command = loggingCommand(dir);
    const port = await freePort();
    // Tests in a group of their own that outlive the holder, as in the moment before its watchdog acts.
    const old = start(command, ["old"], { cwd: dir });
    await started(dir, "old");
    const holder = await listenOn(port, (s) => s.end(JSON.stringify({ ...JSON.parse(holderLine(4242)), pgid: old.pid })));
    const next = start(RUNNER, [NODE, command, "next", "free"], { cwd: dir, env: gated(port) });
    await until(() => next.output().includes("(PID 4242)"), "the next run to wait");
    await holder.close();
    await until(() => next.output().includes("waiting for the tests of the ended run (PID 4242)"), "the next run to see the old tests");
    expect(events(dir)).toEqual(["old start"]);
    release(dir, "old");
    await next.done;
    expect(events(dir)).toEqual(["old start", "old end", "next start", "next end"]);
  }, SLOW);
});

describe("E15: calm-machine wait", () => {
  /** Runs the wait over the given measurements, 3 s apart; the last one repeats. */
  async function calm(measurements, limitMs = 20_000) {
    let time = 0;
    let n = 0;
    const logged = [];
    await waitForCalm({
      measure: () => {
        time += 3000;
        const cpuBusy = measurements[Math.min(n++, measurements.length - 1)];
        return Promise.resolve({ memoryLevel: null, memoryPressure: null, ...(typeof cpuBusy === "object" ? cpuBusy : { cpuBusy }) });
      },
      limitMs,
      log: (t) => logged.push(t),
      now: () => time,
    });
    return { measured: n, logged };
  }

  it("waits at 80% and above, not below", async () => {
    expect(await calm([79.9])).toEqual({ measured: 1, logged: [] });
    for (const cpu of [80, 80.1]) {
      const r = await calm([cpu, 10]);
      expect(r.measured).toBe(2);
      expect(r.logged[0]).toContain(`CPU ${cpu}% busy`);
    }
  });

  it("gives no warning after calming down, and names the value when the machine stays busy", async () => {
    expect((await calm([95, 95, 20])).logged.join()).not.toMatch(/warning/);
    expect((await calm([95])).logged.at(-1)).toMatch(/warning: .*CPU 95% busy.*starting the tests anyway/);
    expect((await calm([{ cpuBusy: 5, memoryLevel: 2 }])).logged.at(-1)).toMatch(/warning: .*memory pressure level 2/);
  });

  it("does not wait for an unknown value", async () => {
    expect(await calm([{ cpuBusy: null, memoryPressure: null }])).toEqual({ measured: 1, logged: [] });
  });

  it("does not change the number of workers", async () => {
    const env = gated(await freePort(), { PI_VITEST_MAX_WORKERS: "3" });
    const { output } = await start(RUNNER, [NODE, "-e", "console.log('workers=' + process.env.PI_VITEST_MAX_WORKERS)"], { cwd: tempDir(), env }).done;
    expect(output).toContain("workers=3");
  });
});

it("a port that cannot be listened on costs only the protection", async () => {
  const logged = [];
  const slot = await takeSlot({ tool: "npm test", env: { PI_TEST_GATE_PORT: "1e9" }, log: (t) => logged.push(t) });
  expect(slot.held).toBe(false);
  expect(logged.join()).toMatch(/warning: .*without the machine-wide slot/);
});
