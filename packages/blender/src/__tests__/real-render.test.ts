/**
 * Real-binary E2E for the `render` tool. Gates:
 * - `SCULTA_E2E=1` for every suite (network: the pinned Sculta builds the test GLBs);
 * - real Jolteon: `JOLTEON_BIN` must name a local `jolteon` executable (the Jolteon pin has no assets until
 *   the post-merge pin follow-up, task 4.3);
 * - `BLENDER_WASM_E2E=1` + JSPI (`realGate`) where the live Blender WebAssembly scene is used;
 * - native Blender installed (discovered like the backend does) for E35.
 *
 *   SCULTA_E2E=1 vitest run src/__tests__/real-render.test.ts
 *   SCULTA_E2E=1 JOLTEON_BIN=/path/jolteon BLENDER_WASM_E2E=1 vitest run src/__tests__/real-render.test.ts
 *
 * See change: add-sculta-modelling (tasks 3.12, 3.16, 3.20, 3.24, 3.25; test-plan E27, E31, E35, E39, E53).
 */
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { inflateSync } from "node:zlib";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { prepareCompanionLaunch } from "../companion/provision.js";
import { resolveLimits } from "../mcp/workspace.js";
import { discoverBlender } from "../render/blender-native.js";
import { SCULTA_PIN } from "../sculta/pin.js";
import { cleanupAll, makeRoot, tmpDir } from "./helpers/fake-host-kit.js";
import { makeGlb } from "./helpers/fake-renderer-kit.js";
import { FakeSupervisor } from "./helpers/fake-supervisor.js";
import { descendants, type McpClient, SOCKET_GUARD, startServer } from "./helpers/mcp-client.js";
import { endAllMcp, type Mcp, startMcp } from "./helpers/mcp-stdio.js";
import { realGate, TEST_CACHE } from "./helpers/runtime.js";

const SCULTA_CACHE = path.join(os.tmpdir(), "pi-sculta-test-cache");
const TIMEOUT = 600_000;
const SCULTA = process.env.SCULTA_E2E === "1";
const JOLTEON = SCULTA && !!process.env.JOLTEON_BIN;
const nativeBlender = ((): string | undefined => {
  try {
    return discoverBlender(process.env, process.platform);
  } catch {
    return undefined;
  }
})();
const env: NodeJS.ProcessEnv = { ...process.env, SCULTA_HOME: SCULTA_CACHE };

const clients: McpClient[] = [];
afterEach(async () => {
  for (const c of clients.splice(0)) {
    if (c.child.exitCode === null && c.child.signalCode === null) {
      c.child.stdin?.end();
      await Promise.race([c.exited, new Promise((r) => setTimeout(r, 8000))]);
    }
  }
  await endAllMcp();
  await cleanupAll();
});

/** In-process server (no live Blender session needed). */
function server(): { root: string; mcp: Mcp } {
  const root = makeRoot();
  return { root, mcp: startMcp(new FakeSupervisor(), root, resolveLimits({}), { sculta: { env, companion: { env } }, render: { env, companion: { env } } }) };
}

async function scultaGlb(mcp: Mcp, out: string): Promise<void> {
  const r = await mcp.call("sculta_eval", { code: "flange = box(4, 2, 0.4) | cut(cyl(0.5, 1))", out: [out] });
  expect(r.isError, JSON.stringify(r.data)).toBe(false);
}

/** Decode an 8-bit RGB/RGBA non-interlaced PNG into its pixel bytes (enough for Jolteon / Cycles output). */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: minimal PNG unfilter (five filter types).
function decodePng(buf: Buffer): { width: number; height: number; channels: number; px: Buffer } {
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const colourType = buf[25];
  const channels = colourType === 6 ? 4 : 3;
  const idat: Buffer[] = [];
  for (let o = 8; o < buf.length; ) {
    const len = buf.readUInt32BE(o);
    const type = buf.subarray(o + 4, o + 8).toString("latin1");
    if (type === "IDAT") idat.push(buf.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const px = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[y * stride + x - channels] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= channels && y > 0 ? px[(y - 1) * stride + x - channels] : 0;
      const p = a + b - c;
      const pred = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c) : 0;
      px[y * stride + x] = (line[x] + pred) & 0xff;
    }
  }
  return { width, height, channels, px };
}

function clippedShare(file: string): number {
  const { px, channels } = decodePng(fs.readFileSync(file));
  let white = 0;
  let n = 0;
  for (let i = 0; i < px.length; i += channels, n++) if (px[i] === 255 && px[i + 1] === 255 && px[i + 2] === 255) white++;
  return white / n;
}

function meanLuminance(file: string): number {
  const { px, channels } = decodePng(fs.readFileSync(file));
  let sum = 0;
  let n = 0;
  for (let i = 0; i < px.length; i += channels, n++) sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
  return sum / n;
}

const STAGE = (sun: number) =>
  `import bpy\nbpy.ops.object.camera_add(location=(8, -8, 6), rotation=(1.1, 0, 0.785))\nbpy.context.scene.camera = bpy.context.object\nbpy.ops.object.light_add(type="SUN", location=(0, 0, 10))\nbpy.context.object.data.energy = ${sun}`;

/** The real launcher with a live Blender WebAssembly session holding a Sculta flange, a camera and a sun. */
async function stagedLauncher(sun: number): Promise<{ c: McpClient; root: string }> {
  const root = tmpDir("render-root-");
  const c = startServer({ cwd: root, env: { SCULTA_HOME: SCULTA_CACHE, BLENDER_WASM_HOME: TEST_CACHE } });
  clients.push(c);
  const e = await c.call("sculta_eval", { code: "flange = box(4, 2, 0.4) | cut(cyl(0.5, 1))", out: ["flange.glb"] });
  expect(e.isError, JSON.stringify(e.data)).toBe(false);
  expect((await c.call("blender_reset", { mode: "empty" })).isError).toBe(false);
  expect((await c.call("blender_import", { path: "flange.glb" })).isError).toBe(false);
  const s = await c.call("blender_python", { code: STAGE(sun) });
  expect(s.isError, JSON.stringify(s.data)).toBe(false);
  return { c, root };
}

describe.skipIf(!SCULTA)("real render (SCULTA_E2E)", { timeout: TIMEOUT }, () => {
  beforeAll(async () => {
    await prepareCompanionLaunch(SCULTA_PIN, undefined, { env });
  }, TIMEOUT);

  describe.skipIf(!JOLTEON || !realGate.enabled)("live Blender scene + real Jolteon (JOLTEON_BIN, BLENDER_WASM_E2E)", () => {
    it("E27: render without input writes a PNG and leaves the scene unchanged", async () => {
      const { c, root } = await stagedLauncher(3.5);
      const before = (await c.call("blender_scene")).data.objects;
      const r = await c.call("render", { out: "s.png" });
      expect(r.isError, JSON.stringify(r.data)).toBe(false);
      expect(fs.readFileSync(path.join(root, "s.png")).subarray(1, 4).toString("latin1")).toBe("PNG");
      expect((await c.call("blender_scene")).data.objects).toEqual(before);
    });

    it("E31(a)(b): a staged sun 3.5 in final and a sun 1000 in preview clip < 5 % of pixels", async () => {
      const a = await stagedLauncher(3.5);
      expect((await a.c.call("render", { out: "a.png", mode: "final", ev: 0 })).isError).toBe(false);
      expect(clippedShare(path.join(a.root, "a.png"))).toBeLessThan(0.05);
      const b = await stagedLauncher(1000);
      expect((await b.c.call("render", { out: "b.png", mode: "preview" })).isError).toBe(false);
      expect(clippedShare(path.join(b.root, "b.png"))).toBeLessThan(0.05);
    });
  });

  describe.skipIf(!JOLTEON)("real Jolteon on a Sculta GLB (JOLTEON_BIN)", () => {
    it("E31(c)(d): final path-traced render; ev −2 is darker than ev 0", async () => {
      const { root, mcp } = server();
      await scultaGlb(mcp, "f.glb");
      const c = await mcp.call("render", { input: "f.glb", out: "c.png", mode: "final", samples: 128 }); // Jolteon strict mode (kept, ship-it 2026-12) fails unconverged frames at 32 spp
      expect(c.isError, JSON.stringify(c.data)).toBe(false);
      expect(c.data).toMatchObject({ backend: "jolteon", mode: "final" });
      expect(fs.existsSync(path.join(root, "c.png"))).toBe(true);
      expect((await mcp.call("render", { input: "f.glb", out: "dark.png", ev: -2 })).isError).toBe(false);
      expect((await mcp.call("render", { input: "f.glb", out: "base.png", ev: 0 })).isError).toBe(false);
      expect(meanLuminance(path.join(root, "dark.png"))).toBeLessThan(meanLuminance(path.join(root, "base.png")));
    });

    it("E39: a 4096² × 4096 spp final render with timeoutSec 1 → timeout; no renderer 5 s later; out absent", async () => {
      const { root, mcp } = server();
      await scultaGlb(mcp, "f.glb");
      const pidsBefore = new Set(descendants(process.pid).map((d) => d.pid));
      const r = await mcp.call("render", { input: "f.glb", out: "big.png", mode: "final", width: 4096, height: 4096, samples: 4096, timeoutSec: 1 });
      expect(r.data.code).toBe("timeout");
      await new Promise((res) => setTimeout(res, 5000));
      const jolteon = path.basename(process.env.JOLTEON_BIN as string);
      expect(descendants(process.pid).filter((d) => !pidsBefore.has(d.pid) && d.command.includes(jolteon))).toEqual([]);
      expect(fs.existsSync(path.join(root, "big.png"))).toBe(false);
    });

    it.skipIf(process.platform === "win32")("E53: no listener or UDP socket during a final render with the Sculta child live", async () => {
      const root = tmpDir("render-root-");
      const guardLog = path.join(tmpDir("render-guard-"), "guard.log");
      const c = startServer({ cwd: root, env: { SCULTA_HOME: SCULTA_CACHE, NODE_OPTIONS: `--require ${SOCKET_GUARD}`, BLENDER_WASM_GUARD_LOG: guardLog } });
      clients.push(c);
      expect((await c.call("sculta_eval", { code: "f = box(1, 1, 1)", out: ["f.glb"] })).isError).toBe(false);
      const pending = c.callAsync("render", { input: "f.glb", out: "f.png", mode: "final", width: 1920, height: 1280, samples: 512 });
      const sampled: string[] = [];
      for (let i = 0; i < 6; i++) {
        await new Promise((r) => setTimeout(r, 500));
        const pids = [c.child.pid as number, ...descendants(c.child.pid as number).map((d) => d.pid)];
        try {
          sampled.push(execFileSync("lsof", ["-nP", "-a", "-p", pids.join(","), "-i"], { encoding: "utf8" }));
        } catch {
          /* lsof exits 1 when nothing matches: no socket at all */
        }
      }
      await pending.response;
      const lines = sampled.join("\n").split("\n");
      expect(lines.filter((l) => /\(LISTEN\)/.test(l) || /\bUDP\b/.test(l))).toEqual([]);
      const logged = fs.existsSync(guardLog) ? fs.readFileSync(guardLog, "utf8").split("\n").filter(Boolean) : [];
      expect(logged.filter((l) => /"kind":"(listen|bind|dgram)"/.test(l))).toEqual([]);
    });
  });

  describe.skipIf(!nativeBlender)("native Blender Cycles", () => {
    it("E35(a): a scene with a camera renders through native Blender", async () => {
      const { root, mcp } = server();
      // A one-triangle scene with a camera looking at it, as a self-contained GLB.
      const bin = Buffer.alloc(36);
      [-1, -1, 0, 1, -1, 0, 0, 1, 0].forEach((v, i) => bin.writeFloatLE(v, i * 4));
      const glb = makeGlb(
        {
          asset: { version: "2.0" },
          scene: 0,
          scenes: [{ nodes: [0, 1] }],
          nodes: [{ mesh: 0 }, { camera: 0, translation: [0, 0, 4] }],
          cameras: [{ type: "perspective", perspective: { yfov: 0.8, znear: 0.1, zfar: 100, aspectRatio: 1.5 } }],
          meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
          accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: "VEC3", min: [-1, -1, 0], max: [1, 1, 0] }],
          bufferViews: [{ buffer: 0, byteLength: 36 }],
          buffers: [{ byteLength: 36 }],
        },
        { bin },
      );
      fs.writeFileSync(path.join(root, "cam.glb"), glb);
      const r = await mcp.call("render", { input: "cam.glb", out: "cycles.png", backend: "blender", mode: "final", samples: 8, width: 96, height: 64 });
      expect(r.isError, JSON.stringify(r.data)).toBe(false);
      expect(r.data.backend).toBe("blender");
      const png = fs.readFileSync(path.join(root, "cycles.png"));
      expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
      expect(png.readUInt32BE(16)).toBe(96);
      expect(png.readUInt32BE(20)).toBe(64);
      // Kept for the manual E36 inspection (task 3.21).
      fs.copyFileSync(path.join(root, "cycles.png"), path.join(os.tmpdir(), "pi-render-e35-cycles.png"));
    });

    it("E35(b): a Sculta GLB without a camera → render-failed naming the missing camera", async () => {
      const { mcp } = server();
      await scultaGlb(mcp, "f.glb");
      const r = await mcp.call("render", { input: "f.glb", out: "f.png", backend: "blender", mode: "final" });
      expect(r.data.code).toBe("render-failed");
      expect(r.data.message).toMatch(/no camera/);
    });
  });
});

