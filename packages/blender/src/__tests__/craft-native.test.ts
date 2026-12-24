/**
 * Native `blender_craft` backend with a fake Blender executable: argv, environment, discovery, commits, timeout,
 * cancellation, crash.
 *
 * See change: port-blender-craft-skills (test-plan E28, E29, E31, E36, E37, X1).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { nativeEnv } from "../craft/native.js";
import { startCraft } from "../craft/runner.js";
import { ChildRegistry } from "../mcp/children.js";
import { resolveLimits } from "../mcp/workspace.js";
import { defaultRenderDeps } from "../render/render.js";
import { craftKit, entry, fakeBlender, okEnvelope, request, skillsWith, write } from "./helpers/craft-kit.js";
import { cleanupAll, makeHarness, makeRoot, settlesWithin, sleep } from "./helpers/fake-host-kit.js";
import { isAlive, waitUntil } from "./helpers/mcp-client.js";
import { endAllMcp, startMcp } from "./helpers/mcp-stdio.js";

afterEach(async () => {
  await endAllMcp();
  await cleanupAll();
});

const native = { backend: "native" as const };
const posix = describe.skipIf(process.platform === "win32"); // the fake is a #!/bin/sh wrapper

describe("nativeEnv", () => {
  it("E28: keeps what Blender needs and drops credentials and interpreter variables", () => {
    const env = nativeEnv({ PATH: "/bin", HOME: "/h", LC_ALL: "C", AWS_SECRET_ACCESS_KEY: "s", GITHUB_TOKEN: "t", PYTHONPATH: "/p", BLENDER_USER_SCRIPTS: "/x", NODE_OPTIONS: "-r x", LD_PRELOAD: "x" });
    expect(env).toEqual({ PATH: "/bin", HOME: "/h", LC_ALL: "C" });
  });
});

describe("discovery", () => {
  it("E29: no native Blender → backend-unavailable naming the locations tried, zero spawns", async () => {
    let spawns = 0;
    const render = defaultRenderDeps(
      { PATH: "/nowhere" },
      {
        discovery: { isExecutable: () => false, list: () => [] },
        spawn: (() => {
          spawns++;
          throw new Error("spawned");
        }) as never,
      },
    );
    const o = await craftKit(skillsWith({ run: [entry()] }), { render }).run(native);
    expect(o).toMatchObject({ ok: false, code: "backend-unavailable", message: expect.stringMatching(/BLENDER_BIN.*PATH/) });
    expect(o.ok === false && o.message).not.toMatch(/jolteon/i);
    expect(spawns).toBe(0);
  });
});

posix("native child", () => {
  it.each([
    [[], true],
    [["mpfb"], false],
  ] as const)("E28: needs %j → --factory-startup: %s; autoexec off, clean env, private temp cwd", async (needs, factory) => {
    const b = fakeBlender({}, { AWS_SECRET_ACCESS_KEY: "s", GITHUB_TOKEN: "t" });
    const k = craftKit(skillsWith({ run: [entry({ needs: [...needs] })] }), { render: b.render });
    expect(await k.run(native)).toMatchObject({ ok: true, sessionReset: false });
    const [start] = b.log();
    expect(start.argv).toEqual(expect.arrayContaining(["--background", "--disable-autoexec"]));
    expect(start.argv.includes("--factory-startup")).toBe(factory);
    expect(start.env).not.toHaveProperty("AWS_SECRET_ACCESS_KEY");
    expect(start.env).not.toHaveProperty("GITHUB_TOKEN");
    expect(path.basename(start.cwd)).toMatch(/^pi-craft-/);
    expect(start.cwd.startsWith(k.root)).toBe(false);
    expect(start.config).toMatchObject({ parent_pid: process.pid, output_label: "blender-out" });
    expect(fs.existsSync(start.cwd)).toBe(false);
    expect(k.supervisor.requests).toHaveLength(0);
  });

  it("stages inputs below its own in/ and hands the script those paths", async () => {
    const b = fakeBlender();
    const k = craftKit(skillsWith({ run: [entry({ args: { "--img": "in", "--save": "out" } })] }), { render: b.render });
    write(k.root, "t/a.png");
    expect(await k.run({ ...native, args: ["--img", "t/a.png", "--save", "x/b.blend"] })).toMatchObject({ ok: true });
    const { config, cwd } = b.log()[0];
    expect(config.argv).toEqual(["--img", `${cwd}/in/t/a.png`, "--save", `${cwd}/out/x/b.blend`]);
  });

  it("E31: an escaping --save writes nothing; a success commits; one byte over the limit commits nothing", async () => {
    const b = fakeBlender();
    const dir = skillsWith({ run: [entry({ args: { "--save": "out" } })] });
    const k = craftKit(dir, { render: b.render, limits: resolveLimits({ BLENDER_WASM_MAX_OUTPUT_MB: "1" }) });
    const blend = path.join(k.root, "blender-out/b.blend");
    expect(await k.run({ ...native, args: ["--save", "../../etc/x.blend"] })).toMatchObject({ ok: false, code: "path-outside-root" });
    expect(b.log()).toHaveLength(0);
    const args = ["--save", "b.blend"];
    b.setStep({ bytes: { "b.blend": 1024 * 1024 + 1 } });
    expect(await k.run({ ...native, args })).toMatchObject({ ok: false, code: "limit-exceeded" });
    expect(fs.existsSync(path.dirname(blend))).toBe(false);
    b.setStep({ bytes: { "b.blend": 1024 * 1024 } });
    expect(await k.run({ ...native, args })).toMatchObject({ ok: true });
    expect(fs.statSync(blend).size).toBe(1024 * 1024);
    expect(JSON.parse(fs.readFileSync(`${blend}.craft.json`, "utf8"))).toMatchObject({ backend: "native" });
  });

  it("X1: a child that dies without a result is script-failed with its stderr tail; nothing is committed", async () => {
    const b = fakeBlender({ files: { "b.blend": "x" }, envelope: null as never, stderr: "Segmentation fault in depsgraph", exit: 139 });
    const k = craftKit(skillsWith({ run: [entry()] }), { render: b.render });
    const o = await k.run(native);
    expect(o).toMatchObject({ ok: false, code: "script-failed", message: expect.stringContaining("139"), output: expect.stringContaining("Segmentation fault in depsgraph") });
    expect(fs.existsSync(path.join(k.root, "blender-out"))).toBe(false);
  });

  it("a cancel that lands while the temp directory is being made spawns nothing and leaves no directory", async () => {
    const b = fakeBlender();
    let made = "";
    let cancel = (): void => {};
    const mkdtemp = async (prefix: string): Promise<string> => {
      made = fs.mkdtempSync(prefix);
      await sleep(1); // let the caller take its handle
      cancel();
      return made;
    };
    const k = craftKit(skillsWith({ run: [entry()] }), { render: { ...b.render, mkdtemp } });
    const run = startCraft(request(native), k.deps);
    cancel = run.cancel;
    expect(await run.promise).toEqual({ cancelled: true });
    expect(b.log()).toHaveLength(0);
    expect(fs.existsSync(made)).toBe(false);
  });

  const server = (b: ReturnType<typeof fakeBlender>) => {
    const h = makeHarness();
    const root = makeRoot();
    const children = new ChildRegistry();
    // Pids as the backend registers them at spawn: a loaded machine may not have booted the fake yet.
    const pids: number[] = [];
    const register = (pid: number | undefined): (() => void) => {
      if (pid !== undefined) pids.push(pid);
      return children.register(pid);
    };
    const mcp = startMcp(h.supervisor(), root, resolveLimits({}), { craftSkillsDir: skillsWith({ run: [entry()] }), children, render: { ...b.render, register } });
    return { mcp, root, pids };
  };

  it("E36: a native timeout ends only the child; the WASM scene is untouched", async () => {
    const b = fakeBlender({ delayMs: 30_000 });
    const { mcp, pids } = server(b);
    expect((await mcp.call("blender_scene")).isError).toBe(false);
    const r = await mcp.call("blender_craft", { skill: "demo", script: "run", backend: "native", timeoutSec: 1 });
    expect(r.data).toMatchObject({ code: "timeout", sessionReset: false });
    const [pid] = pids;
    expect(pid).toBeTypeOf("number");
    expect(await waitUntil(() => !isAlive(pid), 5000)).toBe(true);
    expect((await mcp.call("blender_scene")).data.sessionReset).toBe(false);
  });

  it("E37: cancelling a native call sends no response, ends the child, commits nothing and keeps the WASM scene", async () => {
    const b = fakeBlender({ delayMs: 30_000, files: { "b.blend": "x" }, envelope: okEnvelope() });
    const { mcp, root } = server(b);
    expect((await mcp.call("blender_scene")).isError).toBe(false);
    const call = mcp.callAsync("blender_craft", { skill: "demo", script: "run", backend: "native" });
    expect(await waitUntil(() => b.log().length === 1, 10_000)).toBe(true);
    mcp.notify("notifications/cancelled", { requestId: call.id });
    const { pid } = b.log()[0];
    expect(await waitUntil(() => !isAlive(pid), 5000)).toBe(true);
    expect((await mcp.call("blender_scene")).data.sessionReset).toBe(false);
    expect(await settlesWithin(call.response, 100)).toBe(false);
    expect(fs.existsSync(path.join(root, "blender-out"))).toBe(false);
  });
});
