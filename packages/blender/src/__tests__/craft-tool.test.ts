/**
 * The MCP `blender_craft` tool: validation, manifest allowlist, result encoding, and how native calls stay out of the
 * Blender session's accounting (reset flag, idle clock, JSPI gate).
 *
 * See change: port-blender-craft-skills (test-plan E4, E34, E35, E38, E39).
 */
import { afterEach, describe, expect, it } from "vitest";
import { TOOL_ERROR_CODES } from "../host/protocol.js";
import { resolveLimits } from "../mcp/workspace.js";
import { entry, fakeBlender, okEnvelope, skillsWith } from "./helpers/craft-kit.js";
import { cleanupAll, makeHarness, makeRoot, sleep } from "./helpers/fake-host-kit.js";
import { FakeSupervisor, okOutcome } from "./helpers/fake-supervisor.js";
import { isAlive, waitUntil } from "./helpers/mcp-client.js";
import { endAllMcp, type Mcp, startMcp } from "./helpers/mcp-stdio.js";

afterEach(async () => {
  await endAllMcp();
  await cleanupAll();
});

const TOOLS = ["blender_python", "blender_scene", "blender_import", "blender_export", "blender_reset", "blender_craft", "sculta_eval", "sculta_inspect", "sculta_tx", "sculta_export", "render"];
const NEW_CODES = ["script-not-found", "script-failed", "spec-invalid", "gate-failed", "backend-unsupported", "backend-unavailable", "backend-mismatch", "reset-required"];

describe("over a fake supervisor", () => {
  const start = (craftSkillsDir?: string): { mcp: Mcp; sup: FakeSupervisor } => {
    const sup = new FakeSupervisor(() => okOutcome({ craftResult: okEnvelope({ tris: 7 }), output: "hello\n" }));
    return { sup, mcp: startMcp(sup, makeRoot(), resolveLimits({}), craftSkillsDir ? { craftSkillsDir } : {}) };
  };

  it("E4: only manifest entries of the shipped package run; a traversal starts nothing", async () => {
    const { mcp, sup } = start();
    const call = (script: string) => mcp.call("blender_craft", { skill: "blender-hard-surface-modeling", script, args: ["--spec", '{"id":"a","type":"box","size":[1,1,1]}'] });
    for (const script of ["../../x.py", "a/b.py", "..", "", "nope.py"]) {
      expect((await call(script)).data, script).toMatchObject({ code: "script-not-found", sessionReset: false });
    }
    for (const skill of ["../blender", "blender", "nope"]) {
      expect((await mcp.call("blender_craft", { skill, script: "build_part" })).data.code, skill).toBe("script-not-found");
    }
    expect(sup.requests).toHaveLength(0);
    expect((await call("build_part.py")).isError).toBe(false);
    expect(sup.requests).toHaveLength(1);
  });

  it("E34: tools/list is the 11 tools; an unknown tool is invalid-arguments; the 8 new codes are tool codes", async () => {
    const { mcp } = start();
    const list = (await mcp.send("tools/list").response).result as { tools: { name: string }[] };
    expect(list.tools.map((t) => t.name)).toEqual(TOOLS);
    expect((await mcp.call("blender_render", {})).data.code).toBe("invalid-arguments");
    expect(TOOL_ERROR_CODES).toEqual(expect.arrayContaining(NEW_CODES));
  });

  it.each([
    [{ script: "run" }, "skill"],
    [{ skill: "demo" }, "script"],
    [{ skill: "demo", script: "run", args: "--x" }, "args"],
    [{ skill: "demo", script: "run", backend: "auto" }, "backend"],
    [{ skill: "demo", script: "run", reset: "yes" }, "reset"],
    [{ skill: "demo", script: "run", timeoutSec: 601 }, "timeoutSec"],
    [{ skill: "demo", script: "run", cwd: "/" }, "cwd"],
  ])("rejects %j", async (args, key) => {
    const { mcp, sup } = start(skillsWith({ run: [entry()] }));
    expect((await mcp.call("blender_craft", args)).data).toMatchObject({ code: "invalid-arguments", message: expect.stringContaining(key) });
    expect(sup.requests).toHaveLength(0);
  });

  it("encodes the report as `result` and the printed output as the last block", async () => {
    const { mcp } = start(skillsWith({ run: [entry()] }));
    const r = await mcp.call("blender_craft", { skill: "demo", script: "run" });
    expect(r.data).toMatchObject({ sessionReset: false, backend: "wasm", skill: "demo", script: "run", result: { tris: 7 }, outputs: [] });
    expect(r.output).toBe("hello\n");
  });
});

describe.skipIf(process.platform === "win32")("native calls and the Blender session", () => {
  const call = { skill: "demo", script: "run", backend: "native" };
  const setup = (h: ReturnType<typeof makeHarness>, step = {}) => {
    const b = fakeBlender(step);
    const mcp = startMcp(h.supervisor(), makeRoot(), resolveLimits({}), { craftSkillsDir: skillsWith({ run: [entry()] }), render: b.render });
    return { b, mcp };
  };

  it("E35: a native call leaves a pending reset for the next Blender call, also when it is rejected", async () => {
    const { mcp } = setup(makeHarness({ steps: [{}, { exitCode: 3 }] }));
    await mcp.call("blender_scene");
    expect((await mcp.call("blender_scene")).data.code).toBe("session-crashed");
    expect((await mcp.call("blender_craft", call)).data).toMatchObject({ backend: "native", sessionReset: false });
    expect((await mcp.call("blender_craft", { ...call, script: "nope" })).data).toMatchObject({ code: "script-not-found", sessionReset: false });
    expect((await mcp.call("blender_craft", { ...call, args: 1 })).data).toMatchObject({ code: "invalid-arguments", sessionReset: false });
    expect((await mcp.call("blender_scene")).data.sessionReset).toBe(true);
  });

  it("a rejected wasm call reports the pending reset, like any blender_* tool", async () => {
    const { mcp } = setup(makeHarness({ steps: [{}, { exitCode: 3 }] }));
    await mcp.call("blender_scene");
    await mcp.call("blender_scene");
    expect((await mcp.call("blender_craft", { ...call, backend: "wasm", script: "nope" })).data).toMatchObject({ code: "script-not-found", sessionReset: true });
    expect((await mcp.call("blender_scene")).data.sessionReset).toBe(false);
  });

  it("E38: without JSPI the native backend runs and the wasm backend is jspi-unavailable", async () => {
    const h = makeHarness({}, { probe: { mode: "unavailable", node: "v22.22.0" } });
    const { mcp } = setup(h);
    expect((await mcp.call("blender_craft", call)).isError).toBe(false);
    const wasm = await mcp.call("blender_craft", { ...call, backend: "wasm" });
    expect(wasm.data).toMatchObject({ code: "jspi-unavailable", message: expect.stringContaining("Node 24 or newer") });
    expect(h.spies.provision).not.toHaveBeenCalled();
  });

  it("E39: native calls do not keep an idle Blender session alive", async () => {
    const h = makeHarness({}, { deps: { idleMs: 2000 } });
    const { b, mcp } = setup(h, { delayMs: 200 });
    await mcp.call("blender_python", { code: "pass" });
    const hostPid = h.boots()[0].pid;
    const until = Date.now() + 3000;
    while (Date.now() < until) expect((await mcp.call("blender_craft", call)).isError).toBe(false);
    expect(b.log().length).toBeGreaterThan(1);
    expect(await waitUntil(() => !isAlive(hostPid), 2000)).toBe(true);
    expect((await mcp.call("blender_scene")).data.sessionReset).toBe(true);
    await sleep(0);
  });
});
