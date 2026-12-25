/**
 * CraftRunner over a fake Supervisor: manifest lookup, argument typing, spec checks, staging, envelope mapping, commits,
 * backend rules. No runtime.
 *
 * See change: port-blender-craft-skills (test-plan E5-E8, E10-E13, E16, E20, E21, E23, E25, X2, X3).
 */
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { CRAFT_NEEDS, checkClosureSize, MAX_CLOSURE_BYTES, resolveScript } from "../craft/manifest.js";
import { startCraft } from "../craft/runner.js";
import { ToolError } from "../errors.js";
import { resolveLimits } from "../mcp/workspace.js";
import { craftKit, entry, failedEnvelope, okEnvelope, request, skillsWith, staged, write } from "./helpers/craft-kit.js";
import { cleanupAll, makeHarness, makeRoot, sleep } from "./helpers/fake-host-kit.js";

afterEach(cleanupAll);

const exists = (root: string, rel: string): boolean => fs.existsSync(path.join(root, rel));
const enc = (s: string): Uint8Array => new Uint8Array(Buffer.from(s));

describe("manifest lookup", () => {
  it("E5: an unparseable manifest and a missing closure file are script-not-found naming the skill, nothing enqueued", async () => {
    const broken = skillsWith({ run: [entry()] });
    fs.writeFileSync(path.join(broken, "demo/manifest.json"), "{");
    const missing = skillsWith({ run: [entry({ closure: ["demo/scripts/_lib.py"] })] });
    for (const dir of [broken, missing]) {
      const k = craftKit(dir);
      const o = await k.run();
      expect(o).toMatchObject({ ok: false, code: "script-not-found", message: expect.stringContaining('"demo"') });
      expect(k.supervisor.requests).toHaveLength(0);
    }
  });

  it("a malformed entry is refused with the field named", async () => {
    const dir = skillsWith({ run: [{ ...entry(), backends: ["gpu"] } as never] });
    expect(await craftKit(dir).run()).toMatchObject({ ok: false, code: "script-not-found", message: expect.stringContaining("backends") });
  });
});

describe("path arguments", () => {
  const io = entry({ args: { "--blend": "in", "--save": "out", "--dir": "indir", "--name": "value", "--fast": "switch" } });

  it("E6: in/out flags are staged and rewritten; the output exists only after success", async () => {
    const dir = skillsWith({ run: [io] });
    const k = craftKit(dir, { answer: { files: { "b.blend": enc("BLEND") } } });
    write(k.root, "parts/a.blend", "SRC");
    const pending = k.run({ args: ["--blend", "parts/a.blend", "--save", "b.blend", "--name", "-2"] });
    expect(exists(k.root, "blender-out/b.blend")).toBe(false);
    const o = await pending;
    expect(o).toMatchObject({ ok: true });
    const s = await staged(k.supervisor);
    expect(s.argv).toEqual(["--blend", "/in/parts/a.blend", "--save", "/out/b.blend", "--name", "-2"]);
    expect(s.files["/in/parts/a.blend"]).toBe("SRC");
    expect(fs.readFileSync(path.join(k.root, "blender-out/b.blend"), "utf8")).toBe("BLEND");
  });

  it("accepts --flag=value and creates the parent of a nested output", async () => {
    const k = craftKit(skillsWith({ run: [io] }));
    expect(await k.run({ args: ["--save=deep/er/b.blend"] })).toMatchObject({ ok: true });
    const s = await staged(k.supervisor);
    expect(s.argv).toEqual(["--save", "/out/deep/er/b.blend"]);
    expect(s.dirs).toContain("/out/deep/er");
  });

  it("E7: a directory stages 3 and 64 files; 65 is limit-exceeded", async () => {
    const dir = skillsWith({ run: [io] });
    for (const [n, ok] of [[3, true], [64, true], [65, false]] as const) {
      const k = craftKit(dir);
      for (let i = 0; i < n; i++) write(k.root, `textures/sub${i % 2}/t${i}.png`);
      const o = await k.run({ args: ["--dir", "textures/"] });
      if (ok) {
        expect(o).toMatchObject({ ok: true });
        const s = await staged(k.supervisor);
        expect(s.argv).toEqual(["--dir", "/in/textures"]);
        expect(Object.keys(s.files).filter((f) => f.startsWith("/in/textures/"))).toHaveLength(n);
      } else {
        expect(o).toMatchObject({ ok: false, code: "limit-exceeded" });
        expect(k.supervisor.requests).toHaveLength(0);
      }
    }
  });

  it.each([
    ["--blend", "/etc/x.blend", "path-outside-root"],
    ["--blend", "~/x.blend", "path-outside-root"],
    ["--blend", "../../x.blend", "path-outside-root"],
    ["--save", "/etc/x.blend", "path-outside-root"],
    ["--save", "~/x.blend", "path-outside-root"],
    ["--blend", "parts/a.blend", undefined],
    ["--other", "/etc/x.blend", "invalid-arguments"],
    ["--other", "~/x.blend", "invalid-arguments"],
    ["--other", "../../x.blend", "invalid-arguments"],
    ["--other", "parts/a.blend", "invalid-arguments"],
    ["--ble", "parts/a.blend", "invalid-arguments"], // argparse would accept the abbreviation
  ])("E8: %s %s → %s", async (flag, value, code) => {
    const k = craftKit(skillsWith({ run: [io] }));
    write(k.root, "parts/a.blend");
    const o = await k.run({ args: [flag, value] });
    if (code) expect(o).toMatchObject({ ok: false, code });
    else expect(o).toMatchObject({ ok: true });
    expect(k.supervisor.requests).toHaveLength(code ? 0 : 1);
  });

  it("refuses a value for a switch, two values for a path and a positional argument", async () => {
    const k = craftKit(skillsWith({ run: [io] }));
    for (const args of [["--fast", "x"], ["--save", "a.blend", "b.blend"], ["--save"], ["a.blend"]]) {
      expect(await k.run({ args }), args.join(" ")).toMatchObject({ ok: false, code: "invalid-arguments" });
    }
  });

  it("an input symlink that leaves the root is path-outside-root", async () => {
    const k = craftKit(skillsWith({ run: [io] }));
    const other = makeRoot();
    write(other, "secret.blend");
    fs.symlinkSync(path.join(other, "secret.blend"), path.join(k.root, "link.blend"));
    expect(await k.run({ args: ["--blend", "link.blend"] })).toMatchObject({ ok: false, code: "path-outside-root" });
  });
});

describe("spec files", () => {
  const spec = entry({ args: { "--spec": "spec" }, pointers: { "--spec": ["/materials/0/texture", "/views/*/mask"] } });
  const run = async (doc: unknown, extra: (root: string) => void = () => {}, at = "spec.json") => {
    const k = craftKit(skillsWith({ run: [spec] }));
    write(k.root, at, typeof doc === "string" ? doc : JSON.stringify(doc));
    extra(k.root);
    return { k, o: await k.run({ args: ["--spec", at] }) };
  };

  it("E10: a listed field escaping the root is path-outside-root and nothing starts", async () => {
    for (const texture of ["../../secret.png", "/etc/passwd", "~/x.png"]) {
      const { k, o } = await run({ materials: [{ texture }] });
      expect(o, texture).toMatchObject({ ok: false, code: "path-outside-root" });
      expect(k.supervisor.requests).toHaveLength(0);
    }
  });

  it("E11: a wildcard pointer stages and rewrites every mask", async () => {
    const { k, o } = await run({ views: { front: { mask: "m/f.png" }, side: { mask: "m/s.png" }, top: { mask: "m/t.png" } } }, (r) => {
      for (const v of "fst") write(r, `m/${v}.png`, v);
    });
    expect(o).toMatchObject({ ok: true });
    const s = await staged(k.supervisor);
    expect(JSON.parse(s.files["/in/spec.json"])).toEqual({ views: { front: { mask: "/in/m/f.png" }, side: { mask: "/in/m/s.png" }, top: { mask: "/in/m/t.png" } } });
    expect([s.files["/in/m/f.png"], s.files["/in/m/s.png"], s.files["/in/m/t.png"]]).toEqual(["f", "s", "t"]);
  });

  it("a reference resolves next to the spec first, then from the root; a missing one is input-not-found", async () => {
    const both = (r: string): void => {
      write(r, "ref/a.png", "near");
      write(r, "a.png", "root");
      write(r, "b.png", "root-b");
    };
    const near = await run({ views: [{ mask: "a.png" }, { mask: "b.png" }, { mask: "../b.png" }] }, both, "ref/spec.json");
    expect(JSON.parse((await staged(near.k.supervisor)).files["/in/ref/spec.json"])).toEqual({ views: [{ mask: "/in/ref/a.png" }, { mask: "/in/b.png" }, { mask: "/in/b.png" }] });
    expect((await run({ views: [{ mask: "zz.png" }] })).o).toMatchObject({ ok: false, code: "input-not-found" });
  });

  it.each([
    ["see ../x.png", "invalid-arguments"],
    ["a.png", "invalid-arguments"],
    ["C:\\x", "invalid-arguments"],
    ["hello", undefined],
    ["M8 x 1.25", undefined],
  ])("E12: the unlisted string %s → %s", async (note, code) => {
    const { k, o } = await run({ note, deep: [{ note }] });
    expect(o).toMatchObject(code ? { ok: false, code } : { ok: true });
    expect(k.supervisor.requests).toHaveLength(code ? 0 : 1);
  });

  it("broken JSON is spec-invalid; inline JSON is checked and passed on", async () => {
    expect((await run("{ nope")).o).toMatchObject({ ok: false, code: "spec-invalid" });
    const k = craftKit(skillsWith({ run: [spec] }));
    expect(await k.run({ args: ["--spec", '{"n": 1}'] })).toMatchObject({ ok: true });
    expect((await staged(k.supervisor)).argv).toEqual(["--spec", '{"n":1}']);
    expect(await k.run({ args: ["--spec", '{"n": "/etc/passwd"}'] })).toMatchObject({ ok: false, code: "invalid-arguments" });
  });
});

describe("closure archive", () => {
  it("E13: reserved input names are refused; 4 MiB passes the closure guard, one byte more fails", async () => {
    const k = craftKit(skillsWith({ run: [entry({ args: { "--blend": "in" } })] }));
    write(k.root, "_craft.zip");
    write(k.root, "_craft/x");
    for (const over of [{ inputs: ["_craft.zip"] }, { inputs: ["_craft/x"] }, { inputs: ["_CRAFT.ZIP"] }, { args: ["--blend", "_craft/x"] }]) {
      expect(await k.run(over)).toMatchObject({ ok: false, code: "invalid-arguments" });
    }
    expect(k.supervisor.requests).toHaveLength(0);
    expect(() => checkClosureSize(MAX_CLOSURE_BYTES, "x")).not.toThrow();
    expect(() => checkClosureSize(MAX_CLOSURE_BYTES + 1, "x")).toThrow(ToolError);
  });

  it("extra inputs are staged at their own relative path beside the archive", async () => {
    const k = craftKit(skillsWith({ run: [entry()] }));
    write(k.root, "tex/a.png", "A");
    expect(await k.run({ inputs: ["tex/a.png"] })).toMatchObject({ ok: true });
    const s = await staged(k.supervisor);
    expect(Object.keys(s.files).sort()).toEqual(["/in/_craft.zip", "/in/tex/a.png"]);
    expect(s.files["/in/_craft.zip"].startsWith("PK\x03\x04")).toBe(true);
  });
});

describe("results", () => {
  const dir = (): string => skillsWith({ run: [entry({ args: { "--save": "out" } })] });

  it("E16: a printed BX_RESULT marker without a result file is script-failed", async () => {
    const o = await craftKit(dir(), { answer: { output: '\nBX_RESULT {"ok":true}\n', craftResult: undefined } }).run();
    expect(o).toMatchObject({ ok: false, code: "script-failed" });
  });

  it.each([
    ["spec-invalid", "spec-invalid"],
    ["gate-failed", "gate-failed"],
    ["script-failed", "script-failed"],
    [undefined, "script-failed"],
    ["bogus", "script-failed"],
  ])("E20: script code %s → %s", async (code, expected) => {
    const o = await craftKit(dir(), { answer: { craftResult: failedEnvelope(code, "too long") } }).run();
    expect(o).toMatchObject({ ok: false, code: expected, message: "too long" });
  });

  it("E21: files of a failed run are not committed", async () => {
    const k = craftKit(dir(), { answer: { files: { "b.blend": enc("x") }, craftResult: failedEnvelope("gate-failed") } });
    expect(await k.run({ args: ["--save", "b.blend"] })).toMatchObject({ ok: false });
    expect(exists(k.root, "blender-out")).toBe(false);
  });

  it.each(["", "{", "null", "3"])("X2: result file %j → script-failed, unreadable result", async (craftResult) => {
    expect(await craftKit(dir(), { answer: { craftResult } }).run()).toMatchObject({ ok: false, code: "script-failed", message: expect.stringContaining("unreadable result") });
  });

  it("returns the script's report without its own ok/code/message fields", async () => {
    const o = await craftKit(dir(), { answer: { craftResult: okEnvelope({ tris: 12 }) } }).run();
    expect(o).toMatchObject({ ok: true, report: { tris: 12 } });
    expect(o.report).not.toHaveProperty("ok");
  });

  it("X3: the WASM host dying mid-script is session-crashed; the next call reports the reset", async () => {
    const h = makeHarness({ steps: [{ exitCode: 9 }, { craftResult: okEnvelope() }] });
    const deps = { root: makeRoot(), limits: resolveLimits({}), supervisor: h.supervisor(), skillsDir: dir() };
    expect(await startCraft(request(), deps).promise).toMatchObject({ ok: false, code: "session-crashed", sessionReset: false });
    expect(await startCraft(request(), deps).promise).toMatchObject({ ok: true, sessionReset: true });
    expect(h.ops().map((o) => o.op)).toEqual(["craft", "craft"]);
    await sleep(0);
  });
});

describe("backends", () => {
  it.each([...CRAFT_NEEDS])("E23: wasm with the native-only need %s is backend-unsupported naming it", async (need) => {
    const k = craftKit(skillsWith({ run: [entry({ backends: ["native"], needs: [need] })] }));
    expect(await k.run()).toMatchObject({ ok: false, code: "backend-unsupported", message: expect.stringContaining(need) });
    expect(k.supervisor.requests).toHaveLength(0);
  });

  it("E23: no need runs on wasm; a need tied to a flag refuses only that flag; nativeReason is named", async () => {
    const k = craftKit(
      skillsWith({
        run: [entry()],
        audit: [entry({ args: { "--measure": "switch" }, needsWhen: { "--measure": ["render"] } })],
        physics: [entry({ backends: ["native"], nativeReason: "no physics engine" })],
      }),
    );
    expect(await k.run()).toMatchObject({ ok: true });
    expect(await k.run({ script: "audit" })).toMatchObject({ ok: true });
    expect(await k.run({ script: "audit", args: ["--measure"] })).toMatchObject({ ok: false, code: "backend-unsupported", message: expect.stringContaining("render") });
    expect(await k.run({ script: "physics" })).toMatchObject({ ok: false, message: expect.stringContaining("no physics engine") });
  });

  const sidecar = (backend: string, sha: string): string => JSON.stringify({ backend, sha256: sha });
  const sha = (s: string): string => createHash("sha256").update(s).digest("hex");

  it.each([
    ["wasm", "wasm", true, true],
    ["wasm", "native", true, false],
    ["wasm", "missing", true, true],
    ["wasm", "wasm", false, true],
    ["wasm", "native", false, false],
    ["native", "wasm", true, false],
    ["native", "missing", true, false],
    ["native", "native", false, false],
  ] as const)("E25: %s reading a .blend with sidecar %s (hash matches: %s) → runs: %s", async (backend, side, match, runs) => {
    const k = craftKit(skillsWith({ run: [entry({ args: { "--blend": "in" } })] }));
    write(k.root, "a.blend", "BLEND");
    if (side !== "missing") write(k.root, "a.blend.craft.json", sidecar(side, match ? sha("BLEND") : "0"));
    const o = await k.run({ backend, args: ["--blend", "a.blend"] });
    expect(o).toMatchObject(runs ? { ok: true } : { ok: false, code: "backend-mismatch" });
  });

  it("a committed .blend gets a sidecar with backend and hash; a script cannot forge it", async () => {
    const files = { "a.blend": enc("BLEND"), "a.blend.craft.json": enc(sidecar("native", "f")), "n.json": enc("{}") };
    const k = craftKit(skillsWith({ run: [entry()] }), { answer: { files } });
    const o = await k.run();
    expect(o.ok && o.outputs.map((f) => f.path).sort()).toEqual(["blender-out/a.blend", "blender-out/a.blend.craft.json", "blender-out/n.json"]);
    expect(JSON.parse(fs.readFileSync(path.join(k.root, "blender-out/a.blend.craft.json"), "utf8"))).toEqual({ backend: "wasm", sha256: sha("BLEND") });
  });

  it("the live scene is guarded exactly when the script would clear it and no reset is asked", async () => {
    const dir = skillsWith({ run: [entry({ wipesScene: { unless: ["--keep"] }, args: { "--keep": "switch" } })], always: [entry({ wipesScene: true })], never: [entry()] });
    const guard = async (over: Parameters<typeof request>[0]): Promise<[boolean, boolean]> => {
      const k = craftKit(dir);
      await k.run(over);
      const s = await staged(k.supervisor);
      return [s.guardScene, s.reset];
    };
    expect(await guard({})).toEqual([true, false]);
    expect(await guard({ args: ["--keep"] })).toEqual([false, false]);
    expect(await guard({ script: "always" })).toEqual([true, false]);
    expect(await guard({ script: "always", reset: true })).toEqual([false, true]);
    expect(await guard({ script: "never" })).toEqual([false, false]);
  });

  it("resolveScript accepts the name with and without .py", () => {
    const dir = skillsWith({ run: [entry()] });
    expect(resolveScript(dir, "demo", "run.py").script).toBe(resolveScript(dir, "demo", "run").script);
  });
});
