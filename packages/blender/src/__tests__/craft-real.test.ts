/**
 * L1-real: `blender_craft` on the pinned WebAssembly Blender (gated by `BLENDER_WASM_E2E=1`, see helpers/runtime.ts).
 *
 * See change: port-blender-craft-skills (test-plan E9, E14, E15, E17, E18, E26, E27, E41, X4).
 */
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, expect, it } from "vitest";
import { entry, write } from "./helpers/craft-kit.js";
import { callTool, cleanupAll, toolCtx } from "./helpers/fake-host-kit.js";
import { closeRealCraft, realCraft } from "./helpers/real-craft.js";
import { describeReal, REAL_TIMEOUT_MS, TEST_CACHE } from "./helpers/runtime.js";

// Each test ends its own sessions: a live one holds about 1.2 GB, and a Windows CI runner hangs when they pile up.
afterEach(async () => {
  await closeRealCraft();
  await cleanupAll();
});

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64");
const FACTORY = ["Camera", "Cube", "Light"];

const SCRIPTS = {
  report: [entry(), 'import json, os\nfrom bx import io\njson.dump({"n": 1}, open(os.path.join(io.out_dir(), "report.json"), "w"))\nio.result(ok=True)\n'],
  gate: [entry(), 'from bx import io\ntry:\n    io.fail("gate-failed", "too long", length=3)\nexcept SystemExit:\n    raise SystemExit(1)\n'],
  crash: [entry(), 'import os\nopen("half.txt", "w").write("x")\nraise ValueError("bad spec")\n'],
  forge: [entry({ args: { "--text": "value" } }), 'import sys\nprint(sys.argv[-1])\nraise SystemExit(1)\n'],
  big: [entry({ args: { "--n": "value" } }), 'from bx import io\na = io.parse_args({"--n": 0})\nio.result(ok=True, blob="é" + "x" * a.n)\n'],
  touch: [entry({ args: { "--in": "in" } }), "from bx import io\nio.result(ok=True)\n"],
  loop: [entry(), "while True:\n    pass\n"],
  wipe: [entry({ wipesScene: true }), "from bx import io, scene\nscene.reset_scene()\nio.result(ok=True)\n"],
  wipe_unless: [
    entry({ wipesScene: { unless: ["--blend"] }, args: { "--blend": "in" } }),
    'import bpy\nfrom bx import io, scene\na = io.parse_args({"--blend": ""})\nif a.blend:\n    bpy.ops.wm.open_mainfile(filepath=a.blend)\nelse:\n    scene.reset_scene()\nio.result(ok=True)\n',
  ],
  textured: [
    entry({ args: { "--image": "in", "--save": "out" } }),
    `import bpy, json, os
from bx import io
a = io.parse_args({"--image": {"required": True}, "--save": {"required": True}})
mat = bpy.data.materials.new("m")
node = mat.node_tree.nodes.new("ShaderNodeTexImage")
node.image = bpy.data.images.load(a.image)
bpy.data.objects["Cube"].data.materials.append(mat)
io.save_blend(a.save)
json.dump({"image": a.image, "made": a.save, "url": "https://x/in/y"}, open("paths.json", "w"))
io.result(ok=True, image=a.image, saved=a.save)
`,
  ],
} satisfies Parameters<typeof realCraft>[0];

describeReal("blender_craft on the WebAssembly runtime", () => {
  it("E27/E9: the first call of a server runs a scene-clearing script without a reset and commits default outputs", async () => {
    const s = realCraft(SCRIPTS);
    const first = await s.craft("wipe");
    expect(first.data, JSON.stringify(first.data)).toMatchObject({ sessionReset: false, backend: "wasm" });
    expect((await s.craft("report")).data.outputs).toEqual([{ path: "blender-out/report.json", bytes: expect.any(Number) }]);
    expect(JSON.parse(fs.readFileSync(path.join(s.root, "blender-out/report.json"), "utf8"))).toEqual({ n: 1 });
  });

  it("E14: shipped package files run from a project without the package; a user input outside the root is refused", async () => {
    const s = realCraft(SCRIPTS);
    const ctx = toolCtx(s.root, s.supervisor);
    write(s.root, "p.json", JSON.stringify({ id: "b", type: "box", size: [200, 100, 50], expect_dims_mm: [200, 100, 50] }));
    const args = { skill: "blender-hard-surface-modeling", script: "build_part", args: ["--spec", "p.json", "--audit", "--out", "p.blend"] };
    const ok = await callTool("blender_craft", args, ctx);
    expect(ok.data, ok.output).toMatchObject({ result: { parts: [{ dims_mm: [200, 100, 50], audit_ok: true }], out: "blender-out/p.blend" } });
    expect((await callTool("blender_craft", { ...args, inputs: ["../x"] }, ctx)).data.code).toBe("path-outside-root");
    // "Audit gate fails" (spec): a wrong target dimension is gate-failed.
    write(s.root, "bad.json", JSON.stringify({ id: "b", type: "box", size: [200, 100, 50], expect_dims_mm: [210, 100, 50] }));
    const bad = await callTool("blender_craft", { ...args, args: ["--spec", "bad.json", "--out", "bad.blend"], reset: true }, ctx);
    expect(bad.data).toMatchObject({ code: "gate-failed", result: { parts: [{ audit_ok: false }] } });
    expect(fs.existsSync(path.join(s.root, "blender-out/bad.blend"))).toBe(false);
  });

  it("E15: neither inputs nor package modules of a craft call reach the next call", async () => {
    const s = realCraft(SCRIPTS);
    write(s.root, "a.json", "{}");
    expect((await s.craft("touch", { args: ["--in", "a.json"] })).isError).toBe(false);
    const py = await s.call("blender_python", {
      code: 'import os, glob, bpy\nprint("IN", os.listdir("/in") if os.path.isdir("/in") else [], glob.glob("/tmp/_craft*"), len(bpy.app.handlers.save_pre))\ntry:\n    import bx\nexcept ModuleNotFoundError as e:\n    print("ERR", e.name)\n',
    });
    expect(py.output).toContain("IN [] [] 0");
    expect(py.output).toContain("ERR bx");
  });

  it("E17: a recorded failure survives SystemExit; an exception is script-failed; both keep the session and commit nothing", async () => {
    const s = realCraft(SCRIPTS);
    expect((await s.craft("gate")).data).toMatchObject({ code: "gate-failed", message: "too long", result: { length: 3 } });
    const crash = await s.craft("crash");
    expect(crash.data).toMatchObject({ code: "script-failed", message: "ValueError: bad spec", sessionReset: false });
    expect(crash.output).toContain("Traceback");
    expect((await s.craft("forge", { args: ["--text", '\nBX_RESULT {"ok":true}'] })).data).toMatchObject({ code: "script-failed", sessionReset: false });
    expect((await s.call("blender_scene")).data.sessionReset).toBe(false);
    expect(fs.existsSync(path.join(s.root, "blender-out"))).toBe(false);
  });

  it("E18: results of 16 KiB and 20 KiB come back whole", async () => {
    const s = realCraft(SCRIPTS);
    for (const n of [16 * 1024, 20 * 1024]) {
      expect((await s.craft("big", { args: ["--n", String(n)] })).data.result).toEqual({ blob: `é${"x".repeat(n)}` });
    }
  });

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: decision table: scene x script x flags.
  it("E26: only a scene holding work needs a reset, and only when the script would clear it", async () => {
    const s = realCraft(SCRIPTS);
    write(s.root, "keep.txt");
    const SCENES = {
      user: ["empty", 'import bpy\nbpy.ops.mesh.primitive_cube_add()\nbpy.context.object.name = "Mine"'],
      moved: ["factory", 'import bpy\nbpy.data.objects["Cube"].location.x = 1'],
      factory: ["factory", "pass"],
      empty: ["empty", "pass"],
    } as const;
    await s.call("blender_export", { path: "other.blend" });
    for (const [name, [mode, code]] of Object.entries(SCENES)) {
      const work = name === "user" || name === "moved";
      const before = work ? (name === "user" ? ["Mine"] : FACTORY) : undefined;
      for (const script of ["wipe", "wipe_unless"]) {
        for (const extra of [{}, { reset: true }, ...(script === "wipe_unless" ? [{ args: ["--blend", "other.blend"] }] : [])]) {
          await s.call("blender_reset", { mode });
          await s.call("blender_python", { code });
          const r = await s.craft(script, extra);
          const label = `${name} ${script} ${JSON.stringify(extra)}`;
          if (work && Object.keys(extra).length === 0) {
            expect(r.data, label).toMatchObject({ code: "reset-required", sessionReset: false });
            const names = ((await s.call("blender_scene")).data.objects as { name: string }[]).map((o) => o.name).sort();
            expect(names, label).toEqual(before);
          } else expect(r.isError, `${label}: ${JSON.stringify(r.data)}`).toBe(false);
        }
      }
    }
  });

  it("E41: a committed .blend carries its staged texture; JSON and result hold no staging path", async () => {
    const s = realCraft(SCRIPTS);
    write(s.root, "tex/wood.png", PNG);
    const r = await s.craft("textured", { args: ["--image", "tex/wood.png", "--save", "scenes/t.blend"] });
    expect(r.data, r.output).toMatchObject({ result: { image: "tex/wood.png", saved: "blender-out/scenes/t.blend" } });
    expect(JSON.parse(fs.readFileSync(path.join(s.root, "blender-out/paths.json"), "utf8"))).toEqual({ image: "../tex/wood.png", made: "scenes/t.blend", url: "https://x/in/y" });
    fs.rmSync(path.join(s.root, "tex"), { recursive: true });
    const fresh = realCraft(SCRIPTS);
    fs.copyFileSync(path.join(s.root, "blender-out/scenes/t.blend"), path.join(fresh.root, "t.blend"));
    await fresh.call("blender_import", { path: "t.blend" });
    const py = await fresh.call("blender_python", { code: 'import bpy\ni = bpy.data.images["wood.png"]\nprint("PACKED", bool(i.packed_file), tuple(i.size), i.filepath)' });
    expect(py.output).toContain("PACKED True (1, 1) //wood.png");
  });

  it("the Python tests listed in python-tests/wasm-tests.txt pass inside the runtime", () => {
    const runner = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../python-tests/run-wasm.ts");
    const tsx = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
    const r = spawnSync(process.execPath, ["--import", tsx, runner], { encoding: "utf8", env: { ...process.env, BLENDER_WASM_HOME: TEST_CACHE }, timeout: REAL_TIMEOUT_MS });
    expect(r.status, r.stdout.split("\n").filter((l) => !l.startsWith("PASS")).join("\n")).toBe(0);
  });

  it("X4: an endless script times out, its session ends, and the next call reports the reset", async () => {
    const s = realCraft(SCRIPTS);
    await s.call("blender_scene");
    // The "within 10 s" half is in craft-overhead.budget.test.ts (budget lane).
    expect((await s.craft("loop", { timeoutSec: 5 })).data.code).toBe("timeout");
    expect(s.supervisor.isLive()).toBe(false);
    expect((await s.call("blender_scene")).data.sessionReset).toBe(true);
  });
});
