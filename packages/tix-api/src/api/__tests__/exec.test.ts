import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { World } from "../../../test-support/world.js";
import { childEnvironment, createExec, REMOVED_VARIABLES } from "../exec.js";

interface Spawned {
  file: string;
  args: readonly string[];
  options: Record<string, any>;
}

/** A spawn that records its calls; `git` children exit with 0 unless they hang. */
function spy(hangs = false) {
  const calls: Spawned[] = [];
  const kills: string[] = [];
  const spawn = (file: string, args: readonly string[], options: object) => {
    calls.push({ file, args, options });
    const child = Object.assign(new EventEmitter(), { pid: 4242, stdout: new PassThrough(), stderr: new PassThrough(), stdin: null, kill: () => kills.push("kill") });
    if (file === "git" && !hangs) setImmediate(() => child.emit("close", 0));
    if (file === "taskkill") {
      setImmediate(() => {
        for (const c of children) c.emit("exit", 1);
        child.emit("close", 0);
      });
    } else children.push(child);
    return child as never;
  };
  const children: EventEmitter[] = [];
  return { calls, kills, spawn };
}

describe("exec", () => {
  it("starts git with an argument array, hidden and without a shell or a time limit", async () => {
    const { calls, spawn } = spy();
    await createExec({ spawn, env: () => ({}) })(["status", "a b; $(id)"]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ file: "git", args: ["status", "a b; $(id)"], options: { windowsHide: true } });
    expect(calls[0].options.shell).toBeUndefined();
    expect(calls[0].options.timeout).toBeUndefined();
  });

  it("removes what selects a repository and keeps the rest, GIT_CONFIG* included (A6)", () => {
    const removed = Object.fromEntries(REMOVED_VARIABLES.map((name) => [name, "x"]));
    const kept = { PATH: "/bin", GIT_CONFIG_COUNT: "1", GIT_CONFIG_PARAMETERS: "'a=b'", GIT_NO_REPLACE_OBJECTS: "1", GIT_TERMINAL_PROMPT: "0" };
    expect(childEnvironment({ ...removed, ...kept })).toEqual(kept);
  });

  it("covers every variable git itself calls local to a repository", async () => {
    const world = await World.create({}, { origin: false });
    const local = world.git("rev-parse", "--local-env-vars").split("\n");
    const kept = local.filter((name) => !(REMOVED_VARIABLES as readonly string[]).includes(name));
    expect(kept.filter((name) => !name.startsWith("GIT_CONFIG"))).toEqual(["GIT_NO_REPLACE_OBJECTS"]);
  });

  it("kills the process tree on Windows with taskkill, and only there (X14 e)", async () => {
    const windows = spy(true);
    const result = await createExec({ platform: "win32", spawn: windows.spawn })(["cat-file"], { timeout: 30 });
    expect(result.timedOut).toBe(true);
    expect(windows.calls[1]).toMatchObject({ file: "taskkill", args: ["/PID", "4242", "/T", "/F"], options: { windowsHide: true } });
    expect(windows.kills).toEqual([]);
  });

  it("reports a missing program instead of throwing", async () => {
    const result = await createExec({ env: () => ({ PATH: "/nonexistent" }) })(["status"]);
    expect(result).toMatchObject({ missing: true, code: null });
  });

  it("limits git only while the lock is held", async () => {
    const world = await World.create({ "T-1": {} });
    const seams = world.seams();
    const tickets = await world.open({ identity: {} }, seams);
    world.git("config", "user.name", "levente");
    await tickets.move("T-1", "done");
    expect(seams.calls.length).toBeGreaterThan(0);
    expect(seams.calls.filter((c) => c.options.timeout !== undefined)).toEqual([]);
  });
});
