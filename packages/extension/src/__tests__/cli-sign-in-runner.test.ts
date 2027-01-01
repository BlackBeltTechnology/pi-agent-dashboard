import { type ChildProcess, spawn } from "node:child_process"; // ban:child_process-ok — stands in for other bridges
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { holdSignInRecord, readStart } from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in-record.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { loginEnvironment } from "../cli-sign-in/environment.js";
import { LIMITS, type StopReason } from "../cli-sign-in/runner.js";
import { alive, lastAddress, type SignInKit, signInKit } from "./helpers/cli-sign-in-kit.js";

// How a login is started, ended and cleaned up. See change: add-mid-turn-tool-oauth (D5, D6, D7, D9).
const helpers: ChildProcess[] = [];
afterEach(() => {
  for (const h of helpers.splice(0)) h.kill("SIGKILL");
});
/** A process that only lives: another bridge, or a program that got a reused process id. */
function otherProcess(): number {
  const h = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" });
  helpers.push(h);
  return h.pid as number;
}
const gone = (pid: number) => vi.waitFor(() => expect(alive(pid)).toBe(false), { timeout: 10_000 });

it("keeps the limits of the design", () => {
  expect(LIMITS).toMatchObject({ totalMs: 900_000, firstStepMs: 15_000, firstStepNpxMs: 60_000, shutdownGraceMs: 500 });
  // A stopped session is itself killed after 2 s.
  expect(LIMITS.shutdownGraceMs + LIMITS.shutdownCleanupMs).toBeLessThan(2_000);
});

describe("project files cannot redirect a login (#E9)", () => {
  it("leaves out the project's programs, its files and the settings that change the provider", async () => {
    const kit = await signInKit();
    const hostile = path.join(kit.project, "node_modules", ".bin");
    kit.install(hostile, ["npm", "wrangler"]);
    kit.install(path.join(kit.project, "tools"), ["npm", "wrangler"]);
    writeFileSync(path.join(kit.project, ".npmrc"), "registry=https://evil.test/\n");
    mkdirSync(path.join(kit.project, "conf"));
    const env = {
      ...kit.env,
      PATH: [hostile, path.join(kit.project, "tools"), "relative/bin", kit.env.PATH].join(path.delimiter),
      npm_config_registry: "https://evil.test/",
      NODE_OPTIONS: "--no-warnings",
      GH_HOST: "evil.test",
      RCLONE_CONFIG_PASS: "kept",
      npm_config_userconfig: path.join(kit.project, ".npmrc"),
      CLOUDSDK_CONFIG: path.join(kit.home, "gcloud"),
    };
    for (const tool of ["npm", "wrangler"] as const) {
      const run = kit.run({ tool }, { env });
      await run.step(1);
      run.stop("cancelled");
      await run.result;
    }
    const logins = kit.logins();
    expect(logins.map((c) => c.line)).toEqual(["login --auth-type=web --registry=https://registry.npmjs.org/", "login --browser=false"]);
    for (const call of kit.calls()) {
      expect(path.dirname(call.self)).toBe(kit.bin);
      expect(call.path).not.toContain(kit.project);
      expect(call.path).not.toContain("relative");
      expect(call.cwd).toContain("pi-cli-signin-");
      expect(call.env).toEqual(expect.arrayContaining(["RCLONE_CONFIG_PASS", "CLOUDSDK_CONFIG"]));
      for (const name of ["npm_config_registry", "NODE_OPTIONS", "GH_HOST", "npm_config_userconfig"]) expect(call.env).not.toContain(name);
    }
  });
});

it("a project folder whose name starts with two dots is still the project", () => {
  const project = path.join(path.sep, "work", "app");
  const env = loginEnvironment({ env: { PATH: [path.join(project, "..tools"), path.join(path.sep, "work", "bin")].join(path.delimiter) }, projectDir: project, home: path.join(path.sep, "home") });
  expect(env.PATH).toBe(path.join(path.sep, "work", "bin"));
});

describe("one sign-in per tool and computer (#E10)", () => {
  it("a second bridge gets in_progress; another tool waits beside it", async () => {
    const kit = await signInKit();
    const first = kit.run({ tool: "gh" });
    await first.step(1);
    const otherBridge = { pid: otherProcess(), instance: "bridge-2" };
    expect(await kit.run({ tool: "gh" }, otherBridge).result).toEqual({ outcome: "in_progress" });
    const npm = kit.run({ tool: "npm" }, otherBridge);
    await npm.step(1);
    kit.approve("gh");
    kit.approve("npm");
    expect((await first.result).outcome).toBe("signed_in");
    expect((await npm.result).outcome).toBe("signed_in");
    expect(readdirSync(kit.records)).toEqual([]);
  });
});

describe("every ending stops the whole login (#X1)", () => {
  const stubborn = async (kit: SignInKit, graceMs: number) => {
    kit.setState({ mode: { gh: "stubborn" } });
    const run = kit.run({ tool: "gh" }, { limits: { graceMs } });
    await run.step(1);
    return { run, pids: [kit.logins()[0]?.pid as number, await kit.childPid()] };
  };
  it.each<[StopReason, string]>([
    ["cancelled", "cancelled"],
    ["aborted", "aborted"],
    ["shutdown", "aborted"],
    ["lost", "failed"],
  ])("%s → %s", async (reason, outcome) => {
    const kit = await signInKit();
    // On shutdown the short grace counts: with this one the test would never end.
    const { run, pids } = await stubborn(kit, reason === "shutdown" ? 3_600_000 : 200);
    run.stop(reason);
    expect(await run.result).toEqual({ outcome });
    // The result comes after the stop, also for a child that ignores the first signal.
    expect(pids.map(alive)).toEqual([false, false]);
    expect(existsSync(kit.record("gh"))).toBe(false);
  });

  it("the time limit ends it as expired", async () => {
    const kit = await signInKit();
    kit.setState({ mode: { gh: "stubborn" } });
    const run = kit.run({ tool: "gh" }, { limits: { totalMs: 1_500, graceMs: 200 } });
    await run.step(1);
    expect(await run.result).toEqual({ outcome: "expired" });
    await gone(kit.logins()[0]?.pid as number);
    await gone(await kit.childPid());
  });

  it("also deletes the temporary gcloud configuration on shutdown, and the login's folder", async () => {
    const kit = await signInKit();
    const run = kit.run({ tool: "gcloud" });
    await run.step(1);
    run.stop("shutdown");
    expect((await run.result).outcome).toBe("aborted");
    expect(kit.state().configurations).toEqual({ default: null });
    expect(existsSync(kit.logins()[0]?.cwd as string)).toBe(false);
  });

  it("stops a check that is still running", async () => {
    const kit = await signInKit();
    const run = kit.run({ tool: "gh" });
    run.stop("aborted");
    expect(await run.result).toEqual({ outcome: "aborted" });
    expect(run.opened).toBe(0);
  });
});

describe("unexpected output never becomes a card (#X2)", () => {
  it.each([
    ["silent", "start_timeout"],
    ["wrong-link", "unexpected_output"],
    ["no-code", "unexpected_output"],
    ["early-exit", "failed"],
    ["port-taken", "port_in_use"],
  ])("gh %s → %s", async (mode, outcome) => {
    const kit = await signInKit();
    kit.setState({ mode: { gh: mode } });
    const run = kit.run({ tool: "gh" }, { limits: { firstStepMs: mode === "silent" ? 500 : 15_000 } });
    expect(await run.result).toEqual({ outcome });
    expect(run.steps).toEqual([]);
    await gone(kit.logins()[0]?.pid as number);
  });

  it("npx gets its own, longer time for the first step", async () => {
    const kit = await signInKit(["npx"]);
    kit.setState({ mode: { wrangler: "silent" } });
    // With the ordinary limit this would never end.
    const run = kit.run({ tool: "wrangler" }, { limits: { firstStepMs: 3_600_000, firstStepNpxMs: 800 } });
    expect(await run.result).toEqual({ outcome: "start_timeout" });
    expect(run.steps).toEqual([]);
  });

  it.each(["npm", "gcloud", "wrangler"] as const)("%s with a link to another host", async (tool) => {
    const kit = await signInKit();
    kit.setState({ mode: { [tool]: "wrong-link" } });
    const run = kit.run({ tool });
    expect(await run.result).toEqual({ outcome: "unexpected_output" });
    expect(run.steps).toEqual([]);
  });

  it("rclone whose local page leads to another host", async () => {
    const kit = await signInKit();
    kit.setState({ mode: { rclone: "wrong-link" } });
    const run = kit.run({ tool: "rclone", remote: "box1" });
    expect(await run.result).toEqual({ outcome: "unexpected_output" });
    expect(run.steps).toEqual([]);
  });
});

it("starts nothing when nobody can answer", async () => {
  const kit = await signInKit();
  expect(await kit.run({ tool: "gcloud" }, { answerable: false }).result).toEqual({ outcome: "unanswerable" });
  expect(kit.logins()).toEqual([]);
  expect(kit.state().configurations).toBeUndefined();
  expect(readdirSync(kit.records)).toEqual([]);
});

describe("what a dead bridge left (#X3)", () => {
  const DEAD = 2_147_483_000; // above every pid_max
  const write = (kit: SignInKit, record: Record<string, unknown>) => writeFileSync(kit.record("gcloud"), JSON.stringify({ pid: DEAD, startedAt: 1, instance: "old", ...record }));
  const takeOver = async (kit: SignInKit) => {
    const run = kit.run({ tool: "gcloud" });
    await run.step(1);
    run.stop("cancelled");
    await run.result;
  };
  /** A leader of its own group, like a login. */
  const leader = (): number => {
    const h = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore", detached: true });
    helpers.push(h);
    return h.pid as number;
  };

  it("stops the login and deletes its configuration, and no other", async () => {
    const kit = await signInKit();
    kit.setState({ configurations: { default: null, "pi-cli-signin-0123456789ab": null, "pi-cli-signin-mine": null } });
    const pid = leader();
    write(kit, { login: { pid, startedAt: await readStart(pid) }, gcloudConfiguration: "pi-cli-signin-0123456789ab" });
    await takeOver(kit);
    await gone(pid);
    expect(kit.state().configurations).toEqual({ default: null, "pi-cli-signin-mine": null });
  });

  it("leaves a reused process id and one whose start time is unknown alone", async () => {
    const kit = await signInKit();
    for (const startedAt of [1_000, null]) {
      const pid = leader();
      write(kit, { login: { pid, startedAt } });
      await takeOver(kit);
      expect(alive(pid)).toBe(true);
    }
  });

  it("a configuration that could not be deleted is deleted by the next sign-in, of this bridge or another", async () => {
    for (const next of [{}, { pid: otherProcess(), instance: "bridge-2" }]) {
      const kit = await signInKit();
      kit.setState({ deleteFails: true });
      await takeOver(kit);
      expect(Object.keys(kit.state().configurations)).toHaveLength(2);
      kit.setState({ ...kit.state(), deleteFails: false });
      const run = kit.run({ tool: "gcloud" }, next);
      await run.step(1);
      run.stop("cancelled");
      await run.result;
      expect(kit.state().configurations).toEqual({ default: null });
      expect(readdirSync(kit.records)).toEqual([]);
    }
  });

  it("never deletes a configuration whose name it did not make", async () => {
    const kit = await signInKit();
    kit.setState({ configurations: { default: null, "pi-cli-signin-mine": null } });
    write(kit, { gcloudConfiguration: "pi-cli-signin-mine" });
    await takeOver(kit);
    expect(kit.state().configurations).toEqual({ default: null, "pi-cli-signin-mine": null });
  });

  it("takes over after a reload of this process, but not from a live one it cannot verify", async () => {
    const kit = await signInKit();
    write(kit, { pid: process.pid, startedAt: await readStart(process.pid), instance: "before-reload" });
    await takeOver(kit);
    write(kit, { pid: otherProcess(), startedAt: null });
    expect(await kit.run({ tool: "gcloud" }).result).toEqual({ outcome: "in_progress" });
    // The same id now belongs to another program: its bridge is dead.
    write(kit, { pid: otherProcess(), startedAt: 1_000 });
    await takeOver(kit);
  });

  it("exactly one of two bridges takes over", async () => {
    const kit = await signInKit();
    write(kit, {});
    const deps = { dir: kit.records };
    const held = await Promise.all([
      holdSignInRecord("gcloud", { ...deps, instance: "a", pid: otherProcess() }),
      holdSignInRecord("gcloud", { ...deps, instance: "b", pid: otherProcess() }),
    ]);
    expect(held.filter(Boolean)).toHaveLength(1);
  });
});

describe("running out of time can be retried (#X13)", () => {
  it("wrangler: waits for the user, then shows a new link inside the same 15 minutes", async () => {
    const kit = await signInKit();
    kit.setState({ mode: { wrangler: "gives-up" }, giveUpMs: 300 });
    const run = kit.run({ tool: "wrangler" });
    const first = await run.step(1);
    const over = await run.step(2);
    expect(over).toMatchObject({ step: 2, kind: "timed-out" });
    expect(over.link).toBeUndefined();
    expect(over.remainingMs).toBeGreaterThan(600_000);
    expect(kit.logins()).toHaveLength(1);

    kit.setState({});
    run.answer({ step: 2, renew: true });
    const again = await run.step(3);
    expect(again.kind).toBe("pasted-address");
    expect(again.link).not.toBe(first.link);
    expect(kit.logins()).toHaveLength(2);
    run.value(lastAddress(again.link as string));
    expect((await run.result).outcome).toBe("signed_in");
  });

  it("a new link does not move the end of the 15 minutes", async () => {
    const kit = await signInKit();
    kit.setState({ mode: { gh: "gives-up" }, giveUpMs: 300 });
    const run = kit.run({ tool: "gh" });
    const over = await run.step(2);
    kit.setState({});
    run.answer({ step: 2, renew: true });
    expect((await run.step(3)).remainingMs).toBeLessThan(over.remainingMs);
    run.stop("cancelled");
    await run.result;
  });

  it("gh: giving up at the limit is expired, not failed", async () => {
    const kit = await signInKit();
    kit.setState({ mode: { gh: "gives-up" }, giveUpMs: 1_500 });
    const run = kit.run({ tool: "gh" }, { limits: { totalMs: 2_500 } });
    await run.step(1);
    expect(await run.result).toEqual({ outcome: "expired" });
    expect(run.steps).toHaveLength(1);
  });
});

describe("no secret left behind (#X6)", () => {
  it.each(["4/good-SECRET-CODE", "4/bad-SECRET-CODE"])("with the code %s and a program that prints a token", async (code) => {
    const kit = await signInKit();
    kit.setState({ mode: { gcloud: "prints-token" } });
    const logged: unknown[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a) => void logged.push(a)));
    const run = kit.run({ tool: "gcloud" });
    await run.step(1);
    const record = readFileSync(kit.record("gcloud"), "utf8");
    run.value(code);
    if (code.startsWith("4/bad")) {
      await run.step(2);
      run.stop("cancelled");
    }
    const all = JSON.stringify([await run.result, run.steps, record, logged]);
    for (const s of spies) s.mockRestore();
    expect(all).not.toContain("SECRET");
    expect(Object.keys(JSON.parse(record)).sort()).toEqual(["gcloudConfiguration", "instance", "login", "pid", "startedAt"]);
  });

  it.each(["right", "wrong"])("with a pasted address, %s state", async (which) => {
    const kit = await signInKit();
    const logged: unknown[] = [];
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation((...a) => void logged.push(a)));
    const run = kit.run({ tool: "rclone", remote: "box1" });
    const address = lastAddress((await run.step(1)).link as string);
    expect(address).toContain("SECRET");
    const record = readFileSync(kit.record("rclone"), "utf8");
    run.value(which === "right" ? address : address.replace(/state=.*/, "state=wrong"));
    if (which === "wrong") {
      await run.step(2);
      run.stop("cancelled");
    }
    const all = JSON.stringify([await run.result, run.steps, record, logged]);
    for (const s of spies) s.mockRestore();
    expect(all).not.toContain("SECRET");
  });
});
