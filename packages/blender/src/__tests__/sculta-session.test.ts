/**
 * Sculta tools over the MCP stdio seam: the real `runServer` + `ScultaSession` driving the scriptable
 * fake Sculta child (`helpers/fake-sculta.mjs`), provisioned from fixture archives through an injected
 * fetch spy. Blender calls use a fake supervisor or the real Supervisor over the fake host.
 *
 * See change: add-sculta-modelling (test-plan E2, E5–E11, E13–E18, E44, E79, X1–X5).
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { COMPANION_STAMP } from "../companion/pin.js";
import { resolveLimits } from "../mcp/workspace.js";
import { cleanupAll, makeHarness, makeRoot, settlesWithin, sleep, tmpDir } from "./helpers/fake-host-kit.js";
import { FakeSupervisor, okOutcome } from "./helpers/fake-supervisor.js";
import { isAlive, waitUntil } from "./helpers/mcp-client.js";
import { endAllMcp, type Mcp, startMcp } from "./helpers/mcp-stdio.js";
import { type KitOptions, nativeScript, type ScultaKit, scultaKit } from "./helpers/sculta-kit.js";

afterEach(async () => {
  await endAllMcp();
  await cleanupAll();
  vi.restoreAllMocks();
});

const MIB = 1024 * 1024;
const ONE_MB_LIMITS = resolveLimits({ BLENDER_WASM_MAX_OUTPUT_MB: "1" });

interface Setup {
  kit: ScultaKit;
  mcp: Mcp;
  root: string;
}

function setup(opts: KitOptions & { supervisor?: unknown; limits?: ReturnType<typeof resolveLimits>; root?: string } = {}): Setup {
  const kit = scultaKit(opts);
  const root = opts.root ?? makeRoot();
  const mcp = startMcp((opts.supervisor as never) ?? new FakeSupervisor(), root, opts.limits ?? resolveLimits({}), { sculta: kit.deps() });
  return { kit, mcp, root };
}

const stagingOf = (kit: ScultaKit): string => {
  const argv = kit.starts()[0]?.argv ?? [];
  return argv[argv.lastIndexOf("--root") + 1];
};

describe("proxying (E2)", () => {
  it("E2: sculta_* map to eval/inspect/tx/export with unchanged argument names, no timeoutSec, staged targets, and texts naming the requested paths", async () => {
    const { kit, mcp, root } = setup({
      cfg: { replies: { eval: { content: [{ type: "text", text: "wrote {{targets}}" }] }, export: { content: [{ type: "text", text: "exported {{targets}}" }] } } },
    });
    const a = await mcp.call("sculta_eval", { code: "p = box(1,1,1)", out: ["parts/flange.glb"], timeoutSec: 30 });
    const b = await mcp.call("sculta_inspect", { topic: "spec" });
    const c = await mcp.call("sculta_tx", { action: "undo" });
    const d = await mcp.call("sculta_export", { part: "p", path: "p.stl" });
    for (const r of [a, b, c, d]) expect(r.isError).toBe(false);
    const calls = kit.calls();
    expect(calls.map((e) => e.name)).toEqual(["eval", "inspect", "tx", "export"]);
    expect(Object.keys(calls[0].args ?? {}).sort()).toEqual(["code", "out"]);
    expect(calls[1].args).toEqual({ topic: "spec" });
    expect(calls[2].args).toEqual({ action: "undo" });
    expect(Object.keys(calls[3].args ?? {}).sort()).toEqual(["part", "path"]);
    const staging = stagingOf(kit);
    expect(staging).toBeTruthy();
    expect(String((calls[0].args as { out: string[] }).out[0]).startsWith(staging + path.sep)).toBe(true);
    expect(String(calls[3].args?.path).startsWith(staging + path.sep)).toBe(true);
    expect(a.output).toContain("parts/flange.glb");
    expect(d.output).toContain("p.stl");
    for (const r of [a, b, c, d]) expect(JSON.stringify(r.raw)).not.toContain(staging);
    expect(fs.readFileSync(path.join(root, "parts/flange.glb"), "utf8")).toBe("FAKE");
    expect(fs.existsSync(path.join(root, "p.stl"))).toBe(true);
  });
});

describe("one persistent session (E5)", () => {
  it("E5: eval, inspect and tx reach one child spawned once; that pid is gone after the server's stdin closes", async () => {
    const { kit, mcp } = setup();
    for (const [t, a] of [["sculta_eval", { code: "x" }], ["sculta_inspect", {}], ["sculta_tx", { action: "undo" }]] as const) {
      expect((await mcp.call(t, a)).isError).toBe(false);
    }
    expect(kit.starts()).toHaveLength(1);
    const pids = new Set(kit.calls().map((c) => c.pid));
    expect(pids.size).toBe(1);
    const pid = [...pids][0];
    expect(isAlive(pid)).toBe(true);
    await mcp.end();
    expect(await waitUntil(() => !isAlive(pid), 3000, 25)).toBe(true);
  });
});

describe("reset signal (E6)", () => {
  it("E6 (a)(b): first eval false; after the live child is killed the next call runs on a new pid with true, then false", async () => {
    const { kit, mcp } = setup();
    const first = await mcp.call("sculta_eval", { code: "x" });
    expect(first.data.sessionReset).toBe(false);
    const pid = kit.calls()[0].pid;
    process.kill(pid, "SIGKILL");
    expect(await waitUntil(() => !isAlive(pid), 3000, 25)).toBe(true);
    await sleep(50);
    const second = await mcp.call("sculta_eval", { code: "x" });
    expect(second.isError).toBe(false);
    expect(second.data.sessionReset).toBe(true);
    expect(kit.calls().at(-1)?.pid).not.toBe(pid);
    expect((await mcp.call("sculta_inspect", {})).data.sessionReset).toBe(false);
  });

  it("E6 (c): a Blender timeout is reported by blender_scene, not by a failing sculta_eval", async () => {
    const h = makeHarness({ steps: [{ delayMs: 5000 }, {}] });
    const { mcp } = setup({ supervisor: h.supervisor() as never });
    expect((await mcp.call("blender_python", { code: "loop", timeoutSec: 1 })).data.code).toBe("timeout");
    const bad = await mcp.call("sculta_eval", { code: "x", out: ["../x.glb"] });
    expect(bad.data.code).toBe("path-outside-root");
    expect(bad.data.sessionReset).toBe(false);
    expect((await mcp.call("blender_scene", {})).data.sessionReset).toBe(true);
  });

  it("E6 (d)(e): fresh blender_scene false; a killed Sculta child shows only on the next sculta call", async () => {
    const h = makeHarness();
    const { kit, mcp } = setup({ supervisor: h.supervisor() as never });
    expect((await mcp.call("sculta_eval", { code: "x" })).data.sessionReset).toBe(false);
    expect((await mcp.call("blender_scene", {})).data.sessionReset).toBe(false); // (e) first Blender call
    const pid = kit.calls()[0].pid;
    process.kill(pid, "SIGKILL");
    expect(await waitUntil(() => !isAlive(pid), 3000, 25)).toBe(true);
    await sleep(50);
    expect((await mcp.call("blender_scene", {})).data.sessionReset).toBe(false); // (d)
    expect((await mcp.call("sculta_eval", { code: "x" })).data.sessionReset).toBe(true);
  });

  it("E6 (f): after a Blender timeout the failing python call carries true, then blender_scene and sculta_eval false", async () => {
    const h = makeHarness({ steps: [{ delayMs: 5000 }, { error: { code: "python-error", message: "boom" } }, {}] });
    const { mcp } = setup({ supervisor: h.supervisor() as never });
    expect((await mcp.call("blender_python", { code: "loop", timeoutSec: 1 })).data.code).toBe("timeout");
    const failed = await mcp.call("blender_python", { code: "raise" });
    expect(failed.data.code).toBe("python-error");
    expect(failed.data.sessionReset).toBe(true);
    expect((await mcp.call("blender_scene", {})).data.sessionReset).toBe(false);
    expect((await mcp.call("sculta_eval", { code: "x" })).data.sessionReset).toBe(false);
  });
});

describe("result envelope (E7, E8)", () => {
  it("E7: JSON block 0, text forwarding with a 16 KiB tail, sculta-error for isError and JSON-RPC errors", async () => {
    const at16k = "y".repeat(16384);
    const over = `${"z".repeat(16385 - 8)}END-MARK`;
    const third = 100 * 1024;
    const blocks = [
      { type: "text" as const, text: "a".repeat(third / 3) },
      { type: "text" as const, text: "b".repeat(third / 3) },
      { type: "text" as const, text: `${"c".repeat(third - 2 * Math.floor(third / 3) - 8)}END-MARK` },
    ];
    const { mcp } = setup({
      cfg: {
        replies: {
          inspect: [
            { content: [{ type: "text", text: "ok" }] },
            { content: [{ type: "text", text: at16k }] },
            { content: [{ type: "text", text: over }] },
            { content: blocks },
            { isError: true, content: [{ type: "text", text: "approximate boolean rejected" }] },
            { rpcError: { code: -32602, message: "bad part" } },
          ],
        },
      },
    });
    const a = await mcp.call("sculta_inspect", {});
    expect(typeof a.data.sessionReset).toBe("boolean");
    expect(a.data.durationMs as number).toBeGreaterThanOrEqual(0);
    expect(a.raw.content[1].text).toBe("ok");
    expect(a.data.code).toBeUndefined();
    expect(a.data.outputTruncated).toBeUndefined();
    const b = await mcp.call("sculta_inspect", {});
    expect(b.output).toBe(at16k);
    expect(b.data.outputTruncated).toBeUndefined();
    for (const r of [await mcp.call("sculta_inspect", {}), await mcp.call("sculta_inspect", {})]) {
      expect(Buffer.byteLength(r.output ?? "")).toBeLessThanOrEqual(16384);
      expect(r.output?.endsWith("END-MARK")).toBe(true);
      expect(r.data.outputTruncated).toBe(true);
    }
    const e = await mcp.call("sculta_inspect", {});
    expect(e.isError).toBe(true);
    expect(e.data.code).toBe("sculta-error");
    expect(String(e.data.message).length).toBeGreaterThan(0);
    expect(e.raw.content.slice(1).some((c) => c.text?.includes("approximate boolean rejected"))).toBe(true);
    const { response } = mcp.send("tools/call", { name: "sculta_inspect", arguments: {} });
    const f = await response;
    expect(f.error).toBeUndefined();
    const fr = f.result as unknown as { isError: boolean; content: { text: string }[] };
    expect(fr.isError).toBe(true);
    const head = JSON.parse(fr.content[0].text) as { code: string; message: string };
    expect(head.code).toBe("sculta-error");
    expect(head.message).toContain("bad part");
  });

  it("E8: image blocks up to 4 MiB in total are forwarded byte-equal between block 0 and the text; over 4 MiB they are dropped", async () => {
    const { kit, mcp } = setup();
    const imgs = (total: number) => [
      { type: "image" as const, data: Buffer.alloc(total - 1000, 1).toString("base64"), mimeType: "image/png" },
      { type: "image" as const, data: Buffer.alloc(1000, 2).toString("base64"), mimeType: "image/png" },
    ];
    for (const [total, dropped] of [
      [4194304, false],
      [4194305, true],
      [5 * MIB, true],
    ] as const) {
      const images = imgs(total);
      kit.setCfg({ replies: { eval: { content: [...images, { type: "text", text: "preview" }] } } });
      const r = await mcp.call("sculta_eval", { code: "x", view: "iso" });
      expect(r.isError).toBe(false);
      const between = r.raw.content.slice(1, -1);
      expect(r.raw.content.at(-1)?.text).toBe("preview");
      if (dropped) {
        expect(r.data.imagesDropped).toBe(true);
        expect(r.raw.content.some((c) => c.type === "image")).toBe(false);
      } else {
        expect(r.data.imagesDropped).toBeUndefined();
        expect(between).toEqual(images);
      }
    }
  });
});

describe("timeoutSec domain (E9)", () => {
  it("E9: 0 / 601 / 1.5 are invalid-arguments and never reach the child; 1 and 600 run", async () => {
    const { kit, mcp } = setup({ cfg: { replies: { eval: { delayMs: 100 } } } });
    const codes: unknown[] = [];
    for (const t of [0, 1, 600, 601, 1.5]) {
      const r = await mcp.call("sculta_eval", { code: "x", timeoutSec: t });
      codes.push(r.isError ? r.data.code : "ok");
    }
    expect(codes).toEqual(["invalid-arguments", "ok", "ok", "invalid-arguments", "invalid-arguments"]);
    expect(kit.calls()).toHaveLength(2);
  });
});

describe("confinement (E10, E11)", () => {
  it("E10: escaping / absolute targets are path-outside-root; empty, missing or duplicate targets are invalid-arguments; the child is never called", async () => {
    const outside = tmpDir("sculta-outside-");
    const { kit, mcp, root } = setup();
    const cases: [string, Record<string, unknown>, string][] = [
      ["sculta_export", { path: "../outside.glb" }, "path-outside-root"],
      ["sculta_export", { path: path.join(outside, "x.glb") }, "path-outside-root"],
      ["sculta_export", { paths: ["ok.stl", "../x.stl"] }, "path-outside-root"],
      ["sculta_eval", { code: "x", out: [""] }, "invalid-arguments"],
      ["sculta_eval", { code: "x", out: [] }, "invalid-arguments"],
      ["sculta_export", { path: "a.glb", paths: ["./a.glb"] }, "invalid-arguments"],
    ];
    for (const [tool, args, code] of cases) expect({ tool, args, code: (await mcp.call(tool, args)).data.code }).toEqual({ tool, args, code });
    expect(kit.calls()).toHaveLength(0);
    for (const p of [path.join(root, "..", "outside.glb"), path.join(outside, "x.glb"), path.join(root, "ok.stl"), path.join(root, "a.glb")]) {
      expect(fs.existsSync(p)).toBe(false);
    }
  });

  it("E11: the child has no SCULTA_MCP_ROOT, exactly two --root values (root, staging) and cwd = root", async () => {
    const { kit, mcp, root } = setup({ env: { SCULTA_MCP_ROOT: "/" } });
    expect((await mcp.call("sculta_eval", { code: "x" })).isError).toBe(false);
    const start = kit.starts()[0];
    expect(start.env?.SCULTA_MCP_ROOT).toBeNull();
    const argv = start.argv ?? [];
    const roots = argv.flatMap((a, i) => (a === "--root" ? [argv[i + 1]] : []));
    expect(roots).toHaveLength(2);
    expect(roots[0]).toBe(root);
    expect(roots[1]).not.toBe(root);
    expect(fs.statSync(roots[1]).isDirectory()).toBe(true);
    expect(start.cwd).toBe(root);
  });
});

describe("staged, all-or-nothing writes (E13–E16)", () => {
  it("E13: dangling symlink target stays unwritten; a partly escaping eval writes nothing; a failing eval keeps the old file; staging is emptied", async () => {
    const outside = tmpDir("sculta-outside-");
    const { kit, mcp, root } = setup();
    fs.symlinkSync(path.join(outside, "target.glb"), path.join(root, "escape.glb"));
    await mcp.call("sculta_export", { path: "escape.glb" });
    expect(fs.existsSync(path.join(outside, "target.glb"))).toBe(false);

    const b = await mcp.call("sculta_eval", { code: "x", out: ["a.glb", "../b.glb"] });
    expect(b.data.code).toBe("path-outside-root");
    expect(fs.existsSync(path.join(root, "a.glb"))).toBe(false);

    fs.writeFileSync(path.join(root, "a.glb"), "OLD");
    kit.setCfg({ replies: { eval: { isError: true, content: [{ type: "text", text: "failed" }] } } });
    const c = await mcp.call("sculta_eval", { code: "x", out: ["a.glb"] });
    expect(c.data.code).toBe("sculta-error");
    expect(fs.readFileSync(path.join(root, "a.glb"), "utf8")).toBe("OLD");
    const staging = stagingOf(kit);
    expect(fs.readdirSync(staging)).toHaveLength(0);

    kit.setCfg({ replies: { eval: {} } });
    expect((await mcp.call("sculta_eval", { code: "x", out: ["d1.glb"] })).isError).toBe(false);
    expect(fs.readdirSync(staging)).toHaveLength(0);
  });

  it("E13 (d): a failing eval leaves the staging dir empty too", async () => {
    const { kit, mcp } = setup({ cfg: { replies: { eval: { isError: true } } } });
    expect((await mcp.call("sculta_eval", { code: "x", out: ["z.glb"] })).data.code).toBe("sculta-error");
    expect(fs.readdirSync(stagingOf(kit))).toHaveLength(0);
  });

  it("E14: code at 1 MiB reaches the child, 1 MiB + 1 is limit-exceeded without a call", async () => {
    const { kit, mcp } = setup();
    expect((await mcp.call("sculta_eval", { code: "a".repeat(MIB) })).isError).toBe(false);
    const big = await mcp.call("sculta_eval", { code: "a".repeat(MIB + 1) });
    expect(big.data.code).toBe("limit-exceeded");
    expect(kit.calls()).toHaveLength(1);
  });

  it("E14: with a 1 MiB output limit a 2 MiB staged STL is limit-exceeded and absent; 1 MiB over two files commits both byte-equal", async () => {
    const { kit, mcp, root } = setup({ limits: ONE_MB_LIMITS });
    kit.setCfg({ replies: { export: { writes: [{ slot: 0, size: 2 * MIB }] } } });
    expect((await mcp.call("sculta_export", { path: "big.stl" })).data.code).toBe("limit-exceeded");
    expect(fs.existsSync(path.join(root, "big.stl"))).toBe(false);
    kit.setCfg({ replies: { eval: { writes: [{ slot: 0, size: MIB / 2 }, { slot: 1, size: MIB / 2 }] } } });
    expect((await mcp.call("sculta_eval", { code: "x", out: ["a.glb", "b.glb"] })).isError).toBe(false);
    for (const f of ["a.glb", "b.glb"]) expect(fs.readFileSync(path.join(root, f)).equals(Buffer.alloc(MIB / 2, 0x61))).toBe(true);
  });

  it("E15: a sidecar in the slot is committed beside its primary and counted in the limit", async () => {
    const { kit, mcp, root } = setup({ limits: ONE_MB_LIMITS });
    kit.setCfg({ replies: { export: { writes: [{ slot: 0, size: MIB - 100 }, { slot: 0, name: "a.bin", size: 100 }] } } });
    expect((await mcp.call("sculta_export", { path: "m/a.gltf" })).isError).toBe(false);
    expect(fs.statSync(path.join(root, "m/a.gltf")).size).toBe(MIB - 100);
    expect(fs.readFileSync(path.join(root, "m/a.bin")).equals(Buffer.alloc(100, 0x61))).toBe(true);
    kit.setCfg({ replies: { export: { writes: [{ slot: 0, size: MIB - 100 }, { slot: 0, name: "a.bin", size: 101 }] } } });
    expect((await mcp.call("sculta_export", { path: "n/a.gltf" })).data.code).toBe("limit-exceeded");
    expect(fs.existsSync(path.join(root, "n/a.gltf"))).toBe(false);
    expect(fs.existsSync(path.join(root, "n/a.bin"))).toBe(false);
  });

  it("E16: a missing, symlinked or directory output is export-failed and nothing is written", async () => {
    const { kit, mcp, root } = setup();
    for (const writes of [[{ slot: 0 }], [{ slot: 0 }, { slot: 1, kind: "symlink" as const }], [{ slot: 0 }, { slot: 1, kind: "dir" as const }]]) {
      kit.setCfg({ replies: { export: { writes } } });
      const r = await mcp.call("sculta_export", { part: "p", paths: ["a.glb", "b.stl"] });
      expect(r.data.code).toBe("export-failed");
      expect(fs.existsSync(path.join(root, "a.glb"))).toBe(false);
      expect(fs.existsSync(path.join(root, "b.stl"))).toBe(false);
    }
  });
});

describe("no .blend through Sculta (E17)", () => {
  it("E17: .blend in any case is unsupported-format before the child or Blender; model.blend.glb is fine", async () => {
    const sup = new FakeSupervisor();
    const { kit, mcp, root } = setup({ supervisor: sup as never });
    for (const [tool, args] of [
      ["sculta_export", { path: "model.BLEND" }],
      ["sculta_eval", { code: "x", out: ["a.Blend"] }],
      ["sculta_export", { paths: ["a.glb", "b.blend"] }],
    ] as const) {
      const r = await mcp.call(tool, args);
      expect(r.data.code).toBe("unsupported-format");
      expect(r.data.message).toContain(".glb");
      expect(r.data.message).toContain("blender_import");
    }
    expect(kit.calls()).toHaveLength(0);
    expect(sup.requests).toHaveLength(0);
    expect(fs.existsSync(path.join(root, "a.glb"))).toBe(false);
    expect((await mcp.call("sculta_export", { path: "model.blend.glb" })).isError).toBe(false);
    expect(fs.existsSync(path.join(root, "model.blend.glb"))).toBe(true);
  });
});

describe("no JSPI needed (E18)", () => {
  it("E18: with JSPI unavailable on Node 22.22 sculta_eval succeeds without a probe; blender_scene fails jspi-unavailable with nothing provisioned", async () => {
    const h = makeHarness({}, { probe: { mode: "unavailable", node: "v22.22.0" } });
    const { mcp } = setup({ supervisor: h.supervisor() as never });
    expect((await mcp.call("sculta_eval", { code: "x" })).isError).toBe(false);
    expect(h.spies.probe).not.toHaveBeenCalled();
    const scene = await mcp.call("blender_scene", {});
    expect(scene.data.code).toBe("jspi-unavailable");
    expect(scene.data.message).toContain("22.22");
    expect(scene.data.message).toContain("Node 24 or newer");
    expect(h.spies.provision).not.toHaveBeenCalled();
  });

  it.skipIf(Number(process.versions.node.split(".")[0]) >= 24)("E18 (Node 22 leg): the real JSPI probe reports unavailable while sculta_eval works", async () => {
    const { probeJspi } = await import("../host/probe.js");
    const h = makeHarness({}, { deps: { probe: () => probeJspi() } });
    const { mcp } = setup({ supervisor: h.supervisor() as never });
    expect((await mcp.call("sculta_eval", { code: "x" })).isError).toBe(false);
    expect((await mcp.call("blender_scene", {})).data.code).toBe("jspi-unavailable");
    expect(h.spies.provision).not.toHaveBeenCalled();
  });
});

describe("lazy companion provisioning (E44, X3, X4)", () => {
  it("E44: only sculta_eval + sculta_export fetch the Sculta archive once and nothing for Blender or Jolteon", async () => {
    const globalFetch = vi.spyOn(globalThis, "fetch");
    const h = makeHarness();
    const { kit, mcp } = setup({ supervisor: h.supervisor() as never });
    expect((await mcp.call("sculta_eval", { code: "x" })).isError).toBe(false);
    expect((await mcp.call("sculta_export", { path: "a.glb" })).isError).toBe(false);
    expect(kit.fetchSpy).toHaveBeenCalledTimes(1);
    expect(globalFetch).not.toHaveBeenCalled();
    expect(h.spies.provision).not.toHaveBeenCalled();
    expect(h.spies.spawnHost).not.toHaveBeenCalled();
  });

  it("X3 (a): a 2 s download is not counted in timeoutSec: 1", async () => {
    const { mcp } = setup({ fetchDelayMs: 2000 });
    const r = await mcp.call("sculta_eval", { code: "x", timeoutSec: 1 });
    expect(r.isError).toBe(false);
  });

  it("X3 (b): a 2 s initialize reply is not counted in timeoutSec: 1", async () => {
    const { mcp } = setup({ cfg: { initDelayMs: 2000 } });
    const r = await mcp.call("sculta_eval", { code: "x", timeoutSec: 1 });
    expect(r.isError).toBe(false);
  });

  it("X4: cancelling the first call during its download sends no response; the download completes and the next call reuses it", async () => {
    const { kit, mcp } = setup({ fetchDelayMs: 1000 });
    const first = mcp.callAsync("sculta_eval", { code: "x" });
    await sleep(200);
    mcp.notify("notifications/cancelled", { requestId: first.id });
    const second = await mcp.call("sculta_eval", { code: "y" });
    expect(second.isError).toBe(false);
    expect(await settlesWithin(first.response, 300)).toBe(false);
    expect(kit.fetchSpy).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(path.join(kit.wasmDir, COMPANION_STAMP))).toBe(true);
  });
});

describe.skipIf(process.platform === "win32")("native executable verification (E79)", () => {
  const sha = (f: string): string => createHash("sha256").update(fs.readFileSync(f)).digest("hex");

  async function primed(): Promise<{ kit: ScultaKit; pinned: string }> {
    const kit = scultaKit({ native: true, nativeScriptBytes: 400 });
    const mcp = startMcp(new FakeSupervisor(), makeRoot(), resolveLimits({}), { sculta: kit.deps() });
    expect((await mcp.call("sculta_eval", { code: "x" })).isError).toBe(false);
    await mcp.end();
    return { kit, pinned: sha(path.join(kit.nativeDir, "sculta-mcp")) };
  }

  for (const variant of ["(a) truncated", "(b) same-size replacement"] as const) {
    it(`E79 ${variant}: the version dir is re-provisioned before any child spawns, and the call succeeds`, async () => {
      const { kit, pinned } = await primed();
      const bin = path.join(kit.nativeDir, "sculta-mcp");
      if (variant === "(a) truncated") fs.writeFileSync(bin, fs.readFileSync(bin).subarray(0, 100));
      else fs.writeFileSync(bin, nativeScript(400, "tampered"), { mode: 0o755 });
      const startsBefore = kit.starts().length;
      kit.fetchSpy.mockClear();
      const mcp = startMcp(new FakeSupervisor(), makeRoot(), resolveLimits({}), { sculta: kit.deps() });
      expect((await mcp.call("sculta_eval", { code: "x" })).isError).toBe(false);
      expect(kit.fetchSpy).toHaveBeenCalledTimes(1);
      expect(sha(bin)).toBe(pinned);
      expect(kit.starts()).toHaveLength(startsBefore + 1);
    });
  }
});

describe("crash, timeout and override failures (X1, X2, X5)", () => {
  it("X1: a child exiting mid-call is session-crashed; ping still answers; the next call runs on a new pid with sessionReset true", async () => {
    const { kit, mcp } = setup({ cfg: { replies: { eval: { crash: true } } } });
    const r = await mcp.call("sculta_eval", { code: "x" });
    expect(r.isError).toBe(true);
    expect(r.data.code).toBe("session-crashed");
    expect((await mcp.send("ping").response).result).toEqual({});
    const pid = kit.calls()[0].pid;
    const next = await mcp.call("sculta_inspect", {});
    expect(next.isError).toBe(false);
    expect(next.data.sessionReset).toBe(true);
    expect(kit.calls().at(-1)?.pid).not.toBe(pid);
  });

  it("X2 (a): a stuck call times out within 3 s and its child is gone; Sculta reports the loss, Blender does not", async () => {
    const sup = new FakeSupervisor(() => okOutcome({ result: { objects: [] } }));
    const { kit, mcp } = setup({ supervisor: sup as never, cfg: { replies: { eval: { never: true } } } });
    const t0 = Date.now();
    const r = await mcp.call("sculta_eval", { code: "x", timeoutSec: 1 });
    expect(r.data.code).toBe("timeout");
    expect(Date.now() - t0).toBeLessThan(3000);
    const pid = kit.calls()[0].pid;
    expect(await waitUntil(() => !isAlive(pid), 2000, 25)).toBe(true);
    expect((await mcp.call("sculta_inspect", {})).data.sessionReset).toBe(true);
    expect((await mcp.call("blender_scene", {})).data.sessionReset).toBe(false);
  });

  it("X2 (b): a reply after 1.5 s within timeoutSec: 2 succeeds", async () => {
    const { mcp } = setup({ cfg: { replies: { eval: { delayMs: 1500 } } } });
    expect((await mcp.call("sculta_eval", { code: "x", timeoutSec: 2 })).isError).toBe(false);
  });

  it("X5 (a): SCULTA_FLAVOR=gpu is provision-failed naming override-invalid and gpu", async () => {
    const { mcp } = setup({ env: { SCULTA_FLAVOR: "gpu" } });
    const r = await mcp.call("sculta_eval", { code: "x" });
    expect(r.data.code).toBe("provision-failed");
    expect(r.data.message).toContain("override-invalid");
    expect(r.data.message).toContain("gpu");
  });

  it("X5 (b): SCULTA_BIN without sculta-mcp is provision-failed naming override-invalid and the missing path", async () => {
    const bin = tmpDir("sculta-bin-");
    fs.writeFileSync(path.join(bin, process.platform === "win32" ? "sculta.exe" : "sculta"), "#!/bin/sh\n", { mode: 0o755 });
    const { mcp } = setup({ env: { SCULTA_BIN: bin } });
    const r = await mcp.call("sculta_eval", { code: "x" });
    expect(r.data.code).toBe("provision-failed");
    expect(r.data.message).toContain("override-invalid");
    expect(r.data.message).toContain(path.join(bin, process.platform === "win32" ? "sculta-mcp.exe" : "sculta-mcp"));
  });
});
