/**
 * Real-binary E2E for the Sculta tools: the pinned Sculta (native on macOS/Linux, else WASM; `SCULTA_FLAVOR`
 * honoured) downloaded into a shared test cache, driven through the in-process MCP server. Gated by
 * `SCULTA_E2E=1` (network). E19 additionally needs the real Blender WebAssembly runtime (`BLENDER_WASM_E2E=1`
 * + JSPI) and runs the real launcher.
 *
 *   SCULTA_E2E=1 vitest run src/__tests__/real-sculta.test.ts
 *   SCULTA_E2E=1 BLENDER_WASM_E2E=1 vitest run src/__tests__/real-sculta.test.ts
 *
 * See change: add-sculta-modelling (test-plan E3, E4, E12, E19).
 */

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as readline from "node:readline";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { prepareCompanionLaunch } from "../companion/provision.js";
import { resolveLimits } from "../mcp/workspace.js";
import { SCULTA_PIN } from "../sculta/pin.js";
import { SCULTA_TOOL_DEFS, SCULTA_TOOL_MAP } from "../sculta/tool-defs.js";
import { cleanupAll, makeRoot } from "./helpers/fake-host-kit.js";
import { FakeSupervisor } from "./helpers/fake-supervisor.js";
import { startServer } from "./helpers/mcp-client.js";
import { endAllMcp, startMcp } from "./helpers/mcp-stdio.js";
import { ensureTestCache, realGate, TEST_CACHE } from "./helpers/runtime.js";

const SCULTA_CACHE = path.join(os.tmpdir(), "pi-sculta-test-cache");
const env: NodeJS.ProcessEnv = { ...process.env, SCULTA_HOME: SCULTA_CACHE };
const TIMEOUT = 300_000;

afterEach(async () => {
  await endAllMcp();
  await cleanupAll();
});

const server = () => {
  const root = makeRoot();
  return { root, mcp: startMcp(new FakeSupervisor(), root, resolveLimits({}), { sculta: { env, companion: { env } } }) };
};

describe.skipIf(!process.env.SCULTA_E2E)("real Sculta (SCULTA_E2E)", { timeout: TIMEOUT }, () => {
  beforeAll(async () => {
    await prepareCompanionLaunch(SCULTA_PIN, undefined, { env });
  }, TIMEOUT);

  it("E3: eval writes a valid glTF binary into the root, and a later inspect sees the part it defined", async () => {
    const { root, mcp } = server();
    const r = await mcp.call("sculta_eval", { code: "flange = box(4, 2, 0.4) | cut(cyl(0.5, 1))\nplate = box(1, 1, 0.1)", out: ["parts/flange.glb"] });
    expect(r.isError).toBe(false);
    const glb = fs.readFileSync(path.join(root, "parts/flange.glb"));
    expect(glb.subarray(0, 4).toString("latin1")).toBe("glTF");
    expect(glb.readUInt32LE(4)).toBe(2);
    const i = await mcp.call("sculta_inspect", { part: "plate" });
    expect(i.isError).toBe(false);
    expect(i.output).toContain("plate");
  });

  it("E4: the hand-written sculta_* schemas carry exactly the pinned child's argument names plus timeoutSec", async () => {
    const outcome = await prepareCompanionLaunch(SCULTA_PIN, undefined, { env });
    if (outcome.kind !== "ready") throw new Error(`no Sculta build: ${outcome.platformKey}`);
    const launch = outcome.launch["sculta-mcp"];
    const root = makeRoot();
    const child = spawn(launch.command, [...launch.args, "--root", root], { cwd: root, stdio: ["pipe", "pipe", "inherit"] });
    const rl = readline.createInterface({ input: child.stdout });
    const listed = new Promise<{ name: string; inputSchema: { properties?: Record<string, unknown> } }[]>((resolve) => {
      rl.on("line", (line) => {
        try {
          const m = JSON.parse(line) as { id?: number; result?: { tools: never[] } };
          if (m.id === 2 && m.result) resolve(m.result.tools);
        } catch {
          /* banner */
        }
      });
    });
    for (const msg of [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "contract", version: "1" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
    ]) {
      child.stdin.write(`${JSON.stringify(msg)}\n`);
    }
    const tools = await listed;
    child.stdin.end();
    for (const [ours, theirs] of Object.entries(SCULTA_TOOL_MAP)) {
      const childTool = tools.find((t) => t.name === theirs);
      expect(childTool, theirs).toBeDefined();
      const childArgs = Object.keys(childTool?.inputSchema.properties ?? {}).sort();
      const def = SCULTA_TOOL_DEFS.find((d) => d.name === ours);
      const ourArgs = Object.keys((def?.inputSchema.properties ?? {}) as object)
        .filter((k) => k !== "timeoutSec")
        .sort();
      expect({ tool: ours, args: ourArgs }).toEqual({ tool: ours, args: childArgs });
    }
  });

  it("E12 (a): load() of a file outside the root fails and nothing enters the scene", async () => {
    const { mcp } = server();
    const r = await mcp.call("sculta_eval", { code: 'm = load("/etc/hosts.stl")' });
    expect(r.isError).toBe(true);
    const i = await mcp.call("sculta_inspect", { part: "m" });
    expect(i.isError).toBe(true);
    expect(i.output ?? "").toMatch(/unknown part/i);
  });

  it("E12 (b): a boolean strict mode rejects is sculta-error with Sculta's text after block 0, and r.glb is not written", async () => {
    // The pinned 0.4.7 rejects this cut in strict mode (invariant violation, auto rollback); the planning
    // note's "approximate boolean" has no reliable trigger in this version.
    const { root, mcp } = server();
    const r = await mcp.call("sculta_eval", { code: "a = sphere(1) | cut(sphere(1, at=(0.0000001, 0, 0)))", strict: true, out: ["r.glb"] });
    expect(r.isError).toBe(true);
    expect(r.data.code).toBe("sculta-error");
    expect(String(r.data.message).length).toBeGreaterThan(0);
    expect(r.raw.content.slice(1).some((b) => /ERR/.test(b.text ?? ""))).toBe(true);
    expect(fs.existsSync(path.join(root, "r.glb"))).toBe(false);
  });
});

describe.skipIf(!process.env.SCULTA_E2E || !realGate.enabled)("real Sculta + real Blender WASM (SCULTA_E2E + BLENDER_WASM_E2E)", { timeout: TIMEOUT }, () => {
  beforeAll(async () => {
    await ensureTestCache();
    await prepareCompanionLaunch(SCULTA_PIN, undefined, { env });
  }, TIMEOUT);

  it("E19: a two-part scene GLB from Sculta imports into Blender with part and material names", async () => {
    const root = makeRoot();
    const c = startServer({ cwd: root, env: { SCULTA_HOME: SCULTA_CACHE, BLENDER_WASM_HOME: TEST_CACHE } });
    try {
      const ev = await c.call("sculta_eval", {
        code: [
          'flange = box(4, 2, 0.4) | mat("brushed_steel", color=(0.7, 0.7, 0.72), metallic=1, roughness=0.3)',
          'boss = cyl(0.5, 1, at=(0, 0, 0.7)) | mat("copper", color=(0.85, 0.45, 0.2), metallic=1)',
        ].join("\n"),
      });
      expect(ev.isError, ev.output).toBe(false);
      const ex = await c.call("sculta_export", { scene: true, path: "a.glb" });
      expect(ex.isError, ex.output).toBe(false);
      const imp = await c.call("blender_import", { path: "a.glb" });
      expect(imp.isError, imp.output).toBe(false);
      const scene = await c.call("blender_scene", {});
      const objects = scene.data.objects as { name: string; materials: string[] }[];
      const byName = new Map(objects.map((o) => [o.name, o]));
      expect(byName.get("flange")?.materials).toContain("brushed_steel");
      expect(byName.get("boss")?.materials).toContain("copper");
    } finally {
      await c.close();
    }
  });
});
