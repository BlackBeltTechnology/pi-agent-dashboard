/**
 * MCP-stdio seam for the `render` tool: `runServer` over in-memory streams, a fake (or fake-host-backed real)
 * Supervisor, and the fake renderer as `JOLTEON_BIN` / `BLENDER_BIN` or inside a fixture Jolteon pin.
 *
 * See change: add-sculta-modelling (tasks 3.5–3.7, 3.9–3.11, 3.13–3.15, 3.22, 3.23, 3.31, 3.32, 3.35).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildJobScript } from "../host/jobs.js";
import type { ServerDeps } from "../mcp/server.js";
import { type Limits, resolveLimits } from "../mcp/workspace.js";
import type { DiscoveryFs } from "../render/blender-native.js";
import type { RenderDeps } from "../render/render.js";
import { cleanupAll, type FakeHostConfig, type Harness, makeHarness, makeRoot, settlesWithin } from "./helpers/fake-host-kit.js";
import { makeGlb, pngSize, type RendererKit, type RendererStep, rendererKit, validGlb } from "./helpers/fake-renderer-kit.js";
import { FakeSupervisor } from "./helpers/fake-supervisor.js";
import { isAlive, waitUntil } from "./helpers/mcp-client.js";
import { endAllMcp, type Mcp, startMcp } from "./helpers/mcp-stdio.js";

afterEach(async () => {
  await endAllMcp();
  await cleanupAll();
});

const b64 = (b: Buffer): { base64: string } => ({ base64: b.toString("base64") });

interface Setup {
  root: string;
  kit: RendererKit;
  mcp: Mcp;
}

function setup(o: { sup?: ServerDeps["supervisor"]; kit?: RendererKit; steps?: RendererStep[]; render?: Partial<RenderDeps>; limits?: Limits } = {}): Setup {
  const root = makeRoot();
  const kit = o.kit ?? rendererKit({ steps: o.steps });
  const mcp = startMcp(o.sup ?? new FakeSupervisor(), root, o.limits ?? resolveLimits({}), { render: { ...kit.deps(), ...o.render } });
  fs.writeFileSync(path.join(root, "a.glb"), validGlb());
  return { root, kit, mcp };
}

/** A real Supervisor over the fake host; op 0 is the `blender_scene` that makes the session live. */
function liveHarness(steps: FakeHostConfig["steps"], opts: Parameters<typeof makeHarness>[1] = {}): Harness {
  return makeHarness({ steps }, opts);
}

const handoffStep = (glb: Buffer = validGlb(), extra: Record<string, unknown> = {}) => ({ files: { "scene.glb": b64(glb) }, ...extra });

// Tests that start a renderer spawn the fake renderer kit's `#!/bin/sh` wrapper (shell:false) — POSIX only.
const posixIt = it.skipIf(process.platform === "win32");

describe("E20: render tool (MCP stdio)", () => {
  posixIt("E20: renders a self-contained GLB to <root>/flange.png with the documented result", async () => {
    const s = setup();
    fs.copyFileSync(path.join(s.root, "a.glb"), path.join(s.root, "flange.glb"));
    const r = await s.mcp.call("render", { input: "flange.glb", out: "flange.png" });
    expect(r.isError).toBe(false);
    const file = path.join(s.root, "flange.png");
    expect(pngSize(fs.readFileSync(file))).toEqual({ width: 960, height: 640 });
    expect(r.data).toMatchObject({ backend: "jolteon", mode: "preview", width: 960, height: 640, out: "flange.png", bytes: fs.statSync(file).size, sessionReset: false });
    expect(r.data.durationMs).toBeTypeOf("number");
    expect(s.kit.starts()).toHaveLength(1);
  });
});

describe("E21: render argument domains (MCP stdio)", () => {
  posixIt("E21: invalid values are invalid-arguments, nothing spawned or written; edge values render", async () => {
    const s = setup();
    const cases: [Record<string, unknown>, boolean][] = [
      [{ backend: "eevee" }, false],
      [{ mode: "draft" }, false],
      ...[15, 16, 4096, 4097, 100.5].map((w, i): [Record<string, unknown>, boolean] => [{ width: w }, [false, true, true, false, false][i]]),
      [{ height: 15 }, false],
      [{ height: 4097 }, false],
      ...[0, 1, 4096, 4097, 2.5].map((v, i): [Record<string, unknown>, boolean] => [{ samples: v }, [false, true, true, false, false][i]]),
      ...[-17, -16, -0.5, 16, 17].map((v, i): [Record<string, unknown>, boolean] => [{ ev: v }, [false, true, true, true, false][i]]),
      ...[0, 1, 600, 601, 1.5].map((v, i): [Record<string, unknown>, boolean] => [{ timeoutSec: v }, [false, true, true, false, false][i]]),
    ];
    const noOut = await s.mcp.call("render", { input: "a.glb" });
    expect(noOut.data.code).toBe("invalid-arguments");
    for (const [extra, ok] of cases) {
      const before = s.kit.starts().length;
      const r = await s.mcp.call("render", { input: "a.glb", out: "a.png", ...extra });
      const png = path.join(s.root, "a.png");
      if (ok) {
        expect(r.isError, JSON.stringify(extra)).toBe(false);
        expect(s.kit.starts()).toHaveLength(before + 1);
        fs.rmSync(png);
      } else {
        expect(r.data.code, JSON.stringify(extra)).toBe("invalid-arguments");
        expect(s.kit.starts()).toHaveLength(before);
        expect(fs.existsSync(png)).toBe(false);
      }
    }
  }, 60_000);
});

describe("E22: out format and env scope (MCP stdio)", () => {
  posixIt("E22: .jpg → unsupported-format; bad env → invalid for Jolteon, ignored for native Blender", async () => {
    const kit = rendererKit();
    const env = { ...kit.env, BLENDER_BIN: kit.bin };
    const s = setup({ kit, render: kit.deps({ envOverride: env }) });
    expect((await s.mcp.call("render", { input: "a.glb", out: "a.jpg" })).data.code).toBe("unsupported-format");
    expect((await s.mcp.call("render", { input: "a.glb", out: "a.png", env: "no_such_preset" })).data.code).toBe("invalid-arguments");
    expect(kit.starts()).toHaveLength(0);
    const ok = await s.mcp.call("render", { input: "a.glb", out: "a.png", env: "no_such_preset", backend: "blender" });
    expect(ok.isError).toBe(false);
    expect(ok.data.backend).toBe("blender");
    expect(kit.starts()).toHaveLength(1);
    expect(kit.starts()[0].argv?.[0]).toBe("--background");
  });
});

describe("E24: self-contained GLB input only (MCP stdio)", () => {
  posixIt("E24: external URIs, corrupt headers, .gltf and missing files fail before any renderer starts", async () => {
    const s = setup();
    const put = (name: string, bytes: Buffer | string): string => {
      fs.writeFileSync(path.join(s.root, name), bytes);
      return name;
    };
    const asset = { version: "2.0" };
    const cases: [string, string | undefined][] = [
      [put("a1.glb", makeGlb({ asset, images: [{ uri: "../../etc/secret.png" }] })), "unsupported-format"],
      [put("b1.glb", makeGlb({ asset, buffers: [{ uri: "model.bin", byteLength: 4 }] })), "unsupported-format"],
      [put("c1.glb", makeGlb({ asset, images: [{ uri: "data:image/png;base64,AAAA" }], buffers: [{ byteLength: 8 }] }, { bin: Buffer.alloc(8) })), undefined],
      [put("d1.glb", makeGlb("{not json")), "unsupported-format"],
      [put("e1.glb", Buffer.concat([Buffer.from("abcd"), Buffer.alloc(60)])), "unsupported-format"],
      [put("f1.glb", makeGlb({ asset }, { length: 1_000_000, padTo: 2000 })), "unsupported-format"],
      [put("g1.gltf", JSON.stringify({ asset })), "unsupported-format"],
      ["missing.glb", "input-not-found"],
    ];
    for (const [input, code] of cases) {
      const before = s.kit.starts().length;
      const r = await s.mcp.call("render", { input, out: "a.png" });
      if (code === undefined) {
        expect(r.isError, input).toBe(false);
        expect(s.kit.starts()).toHaveLength(before + 1);
      } else {
        expect(r.data.code, input).toBe(code);
        expect(s.kit.starts()).toHaveLength(before);
      }
    }
  });
});

describe("E25 / E28 / E30: scene hand-off (MCP stdio)", () => {
  it("E25: a hand-off GLB referencing /etc/hosts is unsupported-format; no renderer", async () => {
    const h = liveHarness([{}, handoffStep(makeGlb({ asset: { version: "2.0" }, images: [{ uri: "/etc/hosts" }] }))]);
    const s = setup({ sup: h.supervisor() });
    expect((await s.mcp.call("blender_scene", {})).isError).toBe(false);
    const r = await s.mcp.call("render", { out: "a.png" });
    expect(r.data.code).toBe("unsupported-format");
    expect(s.kit.starts()).toHaveLength(0);
  });

  posixIt("E28: the handoff job carries the mode; its script exports GLB + cameras + COMPAT, lights only in final", async () => {
    const h = liveHarness([{}, handoffStep(), handoffStep()]);
    const s = setup({ sup: h.supervisor() });
    await s.mcp.call("blender_scene", {});
    expect((await s.mcp.call("render", { out: "a.png", mode: "preview" })).isError).toBe(false);
    expect((await s.mcp.call("render", { out: "b.png", mode: "final" })).isError).toBe(false);
    const ops = h.ops().filter((o) => o.op === "handoff");
    expect(ops.map((o) => o.args)).toEqual([{ mode: "preview" }, { mode: "final" }]);
    const script = buildJobScript("handoff", { mode: "final" }, "n", 1);
    expect(script).toContain('export_format="GLB"');
    expect(script).toContain("export_cameras=True");
    expect(script).toContain('export_import_convert_lighting_mode="COMPAT"');
    expect(script).toContain('export_lights=(A["mode"] == "final")');
  });

  posixIt("E30: the hand-off is bounded by the INPUT limit (1 MiB): equal passes, one byte over fails", async () => {
    const MiB = 1024 * 1024;
    const h = liveHarness([{}, handoffStep(makeGlb({ asset: { version: "2.0" } }, { padTo: MiB })), handoffStep(makeGlb({ asset: { version: "2.0" } }, { padTo: MiB + 1 }))]);
    const dirs: string[] = [];
    const s = setup({
      sup: h.supervisor(),
      limits: resolveLimits({ BLENDER_WASM_MAX_INPUT_MB: "1" }),
      render: { mkdtemp: async (p) => dirs[dirs.push(fs.mkdtempSync(p)) - 1] },
    });
    await s.mcp.call("blender_scene", {});
    expect((await s.mcp.call("render", { out: "a.png" })).isError).toBe(false);
    const r = await s.mcp.call("render", { out: "b.png" });
    expect(r.data.code).toBe("limit-exceeded");
    expect(s.kit.starts()).toHaveLength(1);
    expect(h.ops().filter((o) => o.op === "handoff")[1].outputLimit).toBeGreaterThanOrEqual(MiB + 1);
    for (const d of dirs) expect(fs.existsSync(d)).toBe(false);
  });
});

describe("E26: render the current Blender scene (MCP stdio)", () => {
  it("E26(a): not live → invalid-arguments naming input; no boot, no download", async () => {
    const h = liveHarness([]);
    const kit = rendererKit();
    const s = setup({ sup: h.supervisor(), kit, render: kit.deps({ envOverride: kit.pinnedEnv }) });
    const r = await s.mcp.call("render", { out: "a.png" });
    expect(r.data.code).toBe("invalid-arguments");
    expect(r.data.message).toContain("input");
    expect(h.boots()).toHaveLength(0);
    expect(h.spies.provision).not.toHaveBeenCalled();
    expect(kit.fetchSpy).not.toHaveBeenCalled();
  });

  it("E26(b): JSPI unavailable → jspi-unavailable, no download", async () => {
    const h = liveHarness([], { probe: { mode: "unavailable", node: "v22.22.0" } });
    const kit = rendererKit();
    const s = setup({ sup: h.supervisor(), kit, render: kit.deps({ envOverride: kit.pinnedEnv }) });
    const r = await s.mcp.call("render", { out: "a.png" });
    expect(r.data.code).toBe("jspi-unavailable");
    expect(r.data.message).toContain("Node 24 or newer");
    expect(kit.fetchSpy).not.toHaveBeenCalled();
  });

  posixIt("E26(c): live → one handoff job, renderer once, success", async () => {
    const h = liveHarness([{}, handoffStep()]);
    const s = setup({ sup: h.supervisor() });
    await s.mcp.call("blender_scene", {});
    const r = await s.mcp.call("render", { out: "a.png" });
    expect(r.isError).toBe(false);
    expect(h.ops().filter((o) => o.op === "handoff")).toHaveLength(1);
    expect(s.kit.starts()).toHaveLength(1);
  });

  it("E26(d): session lost while queued behind a timed-out blender_python → invalid-arguments, no boot", async () => {
    const h = liveHarness([{}, { delayMs: 5000 }]);
    const s = setup({ sup: h.supervisor() });
    await s.mcp.call("blender_scene", {});
    const py = s.mcp.callAsync("blender_python", { code: "x", timeoutSec: 1 });
    const render = s.mcp.callAsync("render", { out: "a.png" });
    expect((await py.response).data.code).toBe("timeout");
    const r = await render.response;
    expect(r.data.code).toBe("invalid-arguments");
    expect(r.data.message).toContain("input");
    expect(h.boots()).toHaveLength(1);
  });

  posixIt("E26(e)(f): after a crash, render reports sessionReset once; a following blender_scene does not", async () => {
    const h = liveHarness([{}, { exitCode: 1 }, {}]);
    const s = setup({ sup: h.supervisor() });
    await s.mcp.call("blender_scene", {});
    expect((await s.mcp.call("blender_python", { code: "x" })).data.code).toBe("session-crashed");
    const e = await s.mcp.call("render", { out: "a.png" });
    expect(e.data).toMatchObject({ code: "invalid-arguments", sessionReset: true });
    expect(h.boots()).toHaveLength(1);
    // (f) the same with input: render consumes the flag; blender_scene then reports false.
    const h2 = liveHarness([{}, { exitCode: 1 }, {}]);
    const s2 = setup({ sup: h2.supervisor() });
    await s2.mcp.call("blender_scene", {});
    await s2.mcp.call("blender_python", { code: "x" });
    const f = await s2.mcp.call("render", { input: "a.glb", out: "a.png" });
    expect(f.data).toMatchObject({ sessionReset: true });
    expect(f.isError).toBe(false);
    expect((await s2.mcp.call("blender_scene", {})).data.sessionReset).toBe(false);
  });

  posixIt("E26(g): JSPI unavailable does not affect render with input; JOLTEON_BIN used, nothing fetched", async () => {
    const h = liveHarness([], { probe: { mode: "unavailable", node: "v22.22.0" } });
    const s = setup({ sup: h.supervisor() });
    const r = await s.mcp.call("render", { input: "a.glb", out: "a.png" });
    expect(r.isError).toBe(false);
    expect(s.kit.starts()).toHaveLength(1);
    expect(s.kit.fetchSpy).not.toHaveBeenCalled();
    expect(h.spies.provision).not.toHaveBeenCalled();
  });
});

describe("E29: temp dir lifecycle (MCP stdio)", () => {
  posixIt("E29: the mkdtemp dir is removed after render-failed, success and timeout; no partial PNG in the root", async () => {
    const h = liveHarness([{}, handoffStep(), handoffStep(), handoffStep()]);
    const dirs: string[] = [];
    const s = setup({ sup: h.supervisor(), steps: [{ exit: 1, partialBytes: 10 }, {}, { never: true, partialBytes: 10 }], render: { mkdtemp: async (p) => dirs[dirs.push(fs.mkdtempSync(p)) - 1] } });
    await s.mcp.call("blender_scene", {});
    expect((await s.mcp.call("render", { out: "a.png" })).data.code).toBe("render-failed");
    expect(fs.readdirSync(s.root).filter((f) => f.endsWith(".png"))).toEqual([]);
    expect((await s.mcp.call("render", { out: "a.png" })).isError).toBe(false);
    fs.rmSync(path.join(s.root, "a.png"));
    expect((await s.mcp.call("render", { out: "a.png", timeoutSec: 1 })).data.code).toBe("timeout");
    expect(fs.readdirSync(s.root).filter((f) => f.endsWith(".png"))).toEqual([]);
    expect(dirs).toHaveLength(3);
    for (const d of dirs) expect(fs.existsSync(d)).toBe(false);
  });
});

function noDiscovery(): DiscoveryFs {
  return { isExecutable: () => false, list: () => [] };
}

describe("E37: render failures (MCP stdio)", () => {
  it("E37(a): no Jolteon build for the platform → render-backend-unavailable suggesting the blender backend", async () => {
    const kit = rendererKit();
    const deps = kit.deps({ envOverride: kit.pinnedEnv });
    const s = setup({ kit, render: { ...deps, companion: { ...deps.companion, platform: "freebsd", arch: "x64" } } });
    const r = await s.mcp.call("render", { input: "a.glb", out: "a.png" });
    expect(r.data.code).toBe("render-backend-unavailable");
    expect(r.data.message).toContain('backend: "blender"');
    expect(kit.fetchSpy).not.toHaveBeenCalled();
  });

  it("E37(b): native Blender missing → render-backend-unavailable naming BLENDER_BIN and the locations", async () => {
    const kit = rendererKit();
    const env = { ...kit.env, PATH: "/nonexistent" };
    const s = setup({ kit, render: { ...kit.deps({ envOverride: env }), discovery: noDiscovery(), platform: "darwin" } });
    const r = await s.mcp.call("render", { input: "a.glb", out: "a.png", backend: "blender" });
    expect(r.isError).toBe(true);
    expect(r.data.code).toBe("render-backend-unavailable");
    expect(r.data.message).toContain("BLENDER_BIN");
    expect(r.data.message).toContain("PATH");
    expect(r.data.message).toContain("/Applications/Blender.app");
  });

  it("E37(c)(d): out / input outside the root → path-outside-root, no renderer", async () => {
    const s = setup();
    expect((await s.mcp.call("render", { input: "a.glb", out: "../x.png" })).data.code).toBe("path-outside-root");
    expect((await s.mcp.call("render", { input: "../x.glb", out: "a.png" })).data.code).toBe("path-outside-root");
    expect(s.kit.starts()).toHaveLength(0);
  });

  it("E37(e): a Jolteon archive with the wrong sha512 → provision-failed naming integrity-mismatch", async () => {
    const kit = rendererKit({ badIntegrity: true });
    const s = setup({ kit, render: kit.deps({ envOverride: kit.pinnedEnv }) });
    const r = await s.mcp.call("render", { input: "a.glb", out: "a.png" });
    expect(r.data.code).toBe("provision-failed");
    expect(r.data.message).toContain("integrity-mismatch");
    expect(kit.starts()).toHaveLength(0);
  });
});

describe("E38: a failed render writes nothing (MCP stdio)", () => {
  posixIt("E38(a)–(e): render-failed / timeout / cancel / over-limit keep the old out; an at-limit PNG is written", async () => {
    const MiB = 1024 * 1024;
    const s = setup({
      steps: [{ exit: 1, partialBytes: 100 }, { never: true }, { never: true }, { bytes: MiB + 1 }, { bytes: MiB }],
      limits: resolveLimits({ BLENDER_WASM_MAX_OUTPUT_MB: "1" }),
    });
    const out = path.join(s.root, "a.png");
    fs.writeFileSync(out, "OLD");
    const args = { input: "a.glb", out: "a.png" };
    expect((await s.mcp.call("render", args)).data.code).toBe("render-failed");
    expect(fs.readFileSync(out, "utf8")).toBe("OLD");
    expect((await s.mcp.call("render", { ...args, timeoutSec: 1 })).data.code).toBe("timeout");
    expect(fs.readFileSync(out, "utf8")).toBe("OLD");
    const c = s.mcp.callAsync("render", args);
    expect(await waitUntil(() => s.kit.starts().length === 3, 5000)).toBe(true);
    s.mcp.notify("notifications/cancelled", { requestId: c.id });
    expect(await settlesWithin(c.response, 1500)).toBe(false);
    expect(await waitUntil(() => !isAlive(s.kit.starts()[2].pid), 5000)).toBe(true);
    expect(fs.readFileSync(out, "utf8")).toBe("OLD");
    expect((await s.mcp.call("render", args)).data.code).toBe("limit-exceeded");
    expect(fs.readFileSync(out, "utf8")).toBe("OLD");
    const e = await s.mcp.call("render", args);
    expect(e.isError).toBe(false);
    expect(e.data.bytes).toBe(MiB);
    expect(fs.statSync(out).size).toBe(MiB);
  }, 30_000);
});

describe("E60: timeout ends the session (MCP stdio)", () => {
  posixIt("E60(a): a stalled renderer → timeout, renderer gone, next blender_scene sessionReset false", async () => {
    const h = liveHarness([{}, {}]);
    const s = setup({ sup: h.supervisor(), steps: [{ never: true, grandchild: true }] });
    await s.mcp.call("blender_scene", {});
    expect((await s.mcp.call("render", { input: "a.glb", out: "a.png", timeoutSec: 1 })).data.code).toBe("timeout");
    const st = s.kit.starts()[0];
    expect(await waitUntil(() => !isAlive(st.pid) && !isAlive(st.grandchild as number), 5000)).toBe(true);
    expect((await s.mcp.call("blender_scene", {})).data.sessionReset).toBe(false);
  });

  it("E60(b): a stalled hand-off → timeout; the Blender session ended (next Blender call sessionReset true)", async () => {
    const h = liveHarness([{}, { delayMs: 5000 }, {}]);
    const s = setup({ sup: h.supervisor() });
    await s.mcp.call("blender_scene", {});
    expect((await s.mcp.call("render", { out: "a.png", timeoutSec: 1 })).data.code).toBe("timeout");
    expect(s.kit.starts()).toHaveLength(0);
    expect((await s.mcp.call("blender_scene", {})).data.sessionReset).toBe(true);
  });

  posixIt("E60(c): the budget covers hand-off plus render (600 ms + 600 ms > 1 s)", async () => {
    const h = liveHarness([{}, handoffStep(validGlb(), { delayMs: 600 })]);
    const s = setup({ sup: h.supervisor(), steps: [{ delayMs: 600 }] });
    await s.mcp.call("blender_scene", {});
    expect((await s.mcp.call("render", { out: "a.png", timeoutSec: 1 })).data.code).toBe("timeout");
  });
});

describe("X6 / X9: provisioning and cache repair (MCP stdio + Companion provisioning)", () => {
  posixIt("X6: a slow first download is not counted in timeoutSec", async () => {
    const kit = rendererKit({ fetchDelayMs: 2000 });
    const s = setup({ kit, render: kit.deps({ envOverride: kit.pinnedEnv }) });
    const r = await s.mcp.call("render", { input: "a.glb", out: "a.png", timeoutSec: 1 });
    expect(r.isError).toBe(false);
    expect(kit.fetchSpy).toHaveBeenCalledTimes(1);
  });

  it.skipIf(process.platform === "win32")("X9: a cached jolteon that fails to start is removed; the next render re-provisions", async () => {
    const kit = rendererKit();
    const s = setup({ kit, render: kit.deps({ envOverride: kit.pinnedEnv }) });
    expect((await s.mcp.call("render", { input: "a.glb", out: "a.png" })).isError).toBe(false);
    const exe = path.join(kit.versionDir, "jolteon");
    const size = fs.statSync(exe).size;
    fs.writeFileSync(exe, Buffer.alloc(size, 0xcf));
    const fetches = kit.fetchSpy.mock.calls.length;
    const first = await s.mcp.call("render", { input: "a.glb", out: "b.png" });
    expect(first.isError, JSON.stringify(first.data)).toBe(true);
    expect(fs.existsSync(kit.versionDir)).toBe(false);
    const second = await s.mcp.call("render", { input: "a.glb", out: "c.png" });
    expect(second.isError).toBe(false);
    expect(kit.fetchSpy.mock.calls.length - fetches).toBe(1);
  });
});

