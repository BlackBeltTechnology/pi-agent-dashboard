/**
 * Consistency of the shipped craft skills: manifests against what the scripts do, failure exits, forbidden instructions
 * in SKILL.md files, closure sizes, description budget and the port parity table.
 *
 * @structural-pin reads the shipped Python scripts, manifests, SKILL.md files and parity.json: that package content is the contract under test
 *
 * See change: port-blender-craft-skills (test-plan E1, E2, E22, E24, E42; tasks 1.5, 1.6, 2.6).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { closureBytes, craftSkills, loadManifest, MAX_CLOSURE_BYTES, resolveScript, type ScriptEntry } from "../craft/manifest.js";
import { prepareArgs } from "../craft/prepare.js";
import { resolveLimits } from "../mcp/workspace.js";
import { craftKit, entry, skillsWith, write } from "./helpers/craft-kit.js";
import { cleanupAll, makeRoot } from "./helpers/fake-host-kit.js";
import { bannedImports, bareFailures, type Capability, importClosure, reachedCapabilities } from "./helpers/py-capabilities.js";

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const SKILLS = path.join(PKG, ".pi/skills");
const TESTS = path.join(PKG, "python-tests");

afterAll(cleanupAll);

const read = (rel: string): string => fs.readFileSync(path.join(SKILLS, rel), "utf8").replace(/\r\n/g, "\n");
const list = (dir: string): string[] =>
  fs.readdirSync(path.join(SKILLS, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? list(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
const python = fs.readdirSync(SKILLS).flatMap(list).filter((f) => f.endsWith(".py"));
const entries = craftSkills(SKILLS).flatMap((skill) => Object.entries(loadManifest(SKILLS, skill).scripts).map(([name, e]) => [`${skill}/${name}`, skill, name, e] as const));

/** What an entry must declare for the capabilities its script reaches. */
function undeclared(e: ScriptEntry, caps: ReadonlySet<Capability>): string[] {
  const needs: string[] = [...e.needs, ...Object.values(e.needsWhen ?? {}).flat()];
  const bad = [...caps].filter((c) => ["render", "bake", "cycles", "subsurf", "mpfb"].includes(c) && !needs.includes(c)) as string[];
  if (caps.has("wipe") && e.wipesScene === false) bad.push("wipesScene");
  if (caps.has("open") && !Object.entries(e.args).some(([flag, type]) => type === "in" && flag.startsWith("--blend"))) bad.push("a typed --blend argument");
  if (e.backends.includes("wasm")) bad.push(...[...caps].filter((c) => c === "random" || c === "png").map((c) => `${c} on wasm`));
  return bad;
}

describe("manifests", () => {
  it("ships eight skills whose every script file has an entry", () => {
    expect(craftSkills(SKILLS)).toHaveLength(8);
    const files = new Set(entries.map(([, skill, name]) => resolveScript(SKILLS, skill, name).file));
    const mains = python.filter((f) => /^def main\(/m.test(read(f)));
    expect(mains.filter((f) => !files.has(f))).toEqual([]);
    expect([...files].filter((f) => !mains.includes(f))).toEqual([]);
  });

  it.each(entries)("E24: %s declares what it reaches, its whole closure and every flag", (_id, skill, name, e) => {
    const s = resolveScript(SKILLS, skill, name);
    expect(undeclared(e, reachedCapabilities(SKILLS, s.file, s.closure))).toEqual([]);
    const importable = importClosure(SKILLS, s.file, [...list(skill), ...list("blender/scripts")]);
    expect(importable.filter((f) => !s.closure.includes(f))).toEqual([]);
    // Flags of the script itself and of the shared argument specs it pulls in.
    let src = read(s.file);
    if (src.includes("COMMON_ARGS")) src += read("blender/scripts/common/_mat_lib.py");
    if (src.includes("common_spec(")) src += read("blender-camera-cinematography/scripts/_cam_lib.py");
    const flags = new Set([...src.matchAll(/"(--[a-z][\w-]*)":/g)].map((m) => m[1]));
    expect([...flags].sort()).toEqual(Object.keys(e.args).sort());
    expect(Object.keys(e.pointers ?? {}).filter((f) => e.args[f] !== "spec")).toEqual([]);
    // Native-only entries say why, so `backend-unsupported` can.
    if (!e.backends.includes("wasm")) expect(e.needs.length > 0 || e.nativeReason).toBeTruthy();
    else expect(e.needs).toEqual([]);
  });

  it("E24: an undeclared indirect render, a banned import and an undeclared scene wipe are caught; a clean script passes", () => {
    const dir = skillsWith({
      mask: [entry(), "from bx import render\ndef main():\n    render.silhouette_mask(None, None)\n"],
      wipe: [entry(), "from bx import scene as S\ndef main():\n    S.reset_scene()\n"],
      noise: [entry(), "import numpy as np\ndef main():\n    np.random.default_rng(1)\n"],
      clean: [entry(), "from bx import io, render\ndef unused():\n    render.render_still('x')\ndef main():\n    io.result(ok=True)\n"],
    });
    const check = (name: string): string[] => {
      const s = resolveScript(dir, "demo", name);
      return undeclared(s.entry, reachedCapabilities(dir, s.file, s.closure));
    };
    expect(check("mask")).toContain("render");
    expect(check("wipe")).toEqual(["wipesScene"]);
    expect(check("noise")).toEqual(["random on wasm"]);
    expect(check("clean")).toEqual([]);
    for (const src of ["import subprocess\n", "import urllib.request\n", "    from socket import socket\n"]) expect(bannedImports(src), src).toHaveLength(1);
    expect(bannedImports("import os  # subprocess\n")).toEqual([]);
  });

  it("no shipped Python uses subprocess, urllib or socket", () => {
    expect(python.filter((f) => bannedImports(read(f)).length > 0)).toEqual([]);
  });

  it("1.5: every closure stays within 4 MiB", () => {
    for (const [id, skill, name] of entries) expect(closureBytes(SKILLS, resolveScript(SKILLS, skill, name)), id).toBeLessThanOrEqual(MAX_CLOSURE_BYTES);
  });

  it("the example specs of the skills pass the spec check of their script", () => {
    const root = makeRoot();
    for (const [skill, script, flag, file] of [
      ["blender-hard-surface-modeling", "build_part", "--spec", "assets/example_bracket.json"],
      ["blender-hard-surface-modeling", "build_part", "--spec", "assets/example_mast_assembly.json"],
      ["blender-hard-surface-modeling", "pallet_rack", "--spec", "assets/example_pallet_rack.json"],
      ["blender-hard-surface-modeling", "kitbash", "--library", "assets/parts_library.json"],
      ["blender-hard-surface-modeling", "trim_uv", "--strips", "assets/trim_strips.json"],
      ["blender-object-animation", "keyframes", "--spec", "assets/timeline_example.json"],
      ["blender-human-character", "make_human", "--sheet", "assets/sample_sheet.json"],
      ["blender-human-character", "make_human", "--sheet", "assets/sample_sheet_female.json"],
      ["blender-reference-modeling", "fit_report", "--spec", "references/spec-template.json"],
    ]) {
      write(root, "spec.json", read(`${skill}/${file}`));
      for (const f of ["photo_mask.png", "pts.json"]) write(root, f);
      const e = resolveScript(SKILLS, skill, script).entry;
      expect(() => prepareArgs({ root, entry: e, args: [flag, "spec.json"], inputs: [], limits: resolveLimits({}) }), file).not.toThrow();
    }
  });
});

describe("failure exits", () => {
  it("E22: bare SystemExit and io.result without ok=True are caught; io.fail passes", () => {
    expect(bareFailures("raise SystemExit(1)\n")).toHaveLength(1);
    expect(bareFailures("sys.exit(3)\n")).toHaveLength(1);
    expect(bareFailures("io.result(ok=False)\n")).toHaveLength(1);
    expect(bareFailures("io.result(**res)\n")).toHaveLength(1);
    expect(bareFailures("L.finish(a, ok=done)\n")).toHaveLength(1);
    expect(bareFailures('io.fail("gate-failed", "too long")  # not raise SystemExit(1)\nio.result(ok=True, n=1)\n')).toEqual([]);
  });

  it("1.6: no shipped script can fail without io.fail", () => {
    const infra = ["blender/scripts/bx/io.py", "blender/scripts/_craft_boot.py"];
    expect(python.filter((f) => !infra.includes(f)).flatMap((f) => bareFailures(read(f)).map((b) => `${f}: ${b}`))).toEqual([]);
  });
});

describe("SKILL.md", () => {
  const FORBIDDEN = [/from bx import/, /import bx\b/, /\bbx\.(io|scene|render|compat|checks)\b/, /blender -b\b/, /--python\b/, /<package>\/skills\//, /sys\.path/, /BX_RESULT/];
  const forbidden = (text: string): string[] => FORBIDDEN.filter((re) => re.test(text)).map((re) => re.source);

  it("E2: the scan names each forbidden instruction and accepts a clean file", () => {
    expect(forbidden("```python\nfrom bx import io\n```")).toEqual(["from bx import"]);
    expect(forbidden("blender -b --python x.py")).toEqual(["blender -b\\b", "--python\\b"]);
    expect(forbidden("S=<package>/skills/blender/scripts")).toEqual(["<package>\\/skills\\/"]);
    expect(forbidden("Run `blender_craft` with `script: build_part`.")).toEqual([]);
  });

  it.each(["blender", ...craftSkills(SKILLS)])("E2: %s tells agents to use blender_craft only", (skill) => {
    const text = read(`${skill}/SKILL.md`);
    expect(forbidden(text)).toEqual([]);
    expect(text).toContain("blender_craft");
  });

  it("E2: every script a SKILL.md names in its table or steps is in the manifest", () => {
    for (const skill of craftSkills(SKILLS)) {
      const scripts = Object.keys(loadManifest(SKILLS, skill).scripts);
      const text = read(`${skill}/SKILL.md`);
      expect(scripts.filter((s) => !text.includes(s)), `${skill}: undocumented scripts`).toEqual([]);
      const all = new Set(entries.map(([, , name]) => name));
      const called = [...text.matchAll(/`([a-z]+(?:_[a-z]+)+) --/g)].map((m) => m[1]);
      expect(called.filter((s) => !all.has(s)), `${skill}: unknown scripts`).toEqual([]);
      for (const m of text.matchAll(/"skill": "([^"]+)", "script": "([^"]+)"/g)) expect(() => resolveScript(SKILLS, m[1], m[2])).not.toThrow();
    }
  });

  const description = (text: string): string => /^description: (.+)$/m.exec(text)?.[1] ?? "";
  const withinBudget = (text: string): boolean => description(text).length > 0 && description(text).length <= 400;

  it("E1: a description of 400 characters passes and 401 fails; every shipped skill is within the budget", () => {
    const doc = (n: number): string => `---\nname: x\ndescription: ${"a".repeat(n)}\n---\n`;
    expect(withinBudget(doc(400))).toBe(true);
    expect(withinBudget(doc(401))).toBe(false);
    for (const skill of craftSkills(SKILLS)) {
      const text = read(`${skill}/SKILL.md`);
      expect(withinBudget(text), skill).toBe(true);
      expect(text).toMatch(new RegExp(`^name: ${skill}$`, "m"));
      expect(description(text), `${skill}: ": " breaks YAML`).not.toContain(": ");
    }
  });
});

describe("port parity", () => {
  // The 79 test files of the eight craft skills and the 2 of the router skill in the source collection.
  const SOURCE: Record<string, string> = {
  "blender-camera-cinematography":
    "clearance frame_objects instance_subject instances occlusion occlusion_per_subject path_rigs shots",
  "blender-character-animation":
    "arm_clearance arm_points_bip01 cycle cycle_along_path cycle_path_laps_sole import_keeps_actions lower_arms max_biped mpfb_rig resample_recentre retarget rigify roles shoulder_retarget source_rest_frame toe_box_sole toe_followers vertical_ground walk",
  "blender-hard-surface-modeling":
    "hard_surface hs_connector hs_fasteners hs_fixes hs_pallet_rack hs_perforation hs_rack_reference hs_shapes",
  "blender-human-character":
    "detail_mpfb detail_nompfb folds_nompfb garment_material_nompfb human_mpfb human_nompfb import_character_nompfb vest_layers_nompfb",
  "blender-lighting-render":
    "lighting_render",
  "blender-materials-texturing":
    "audit audit_albedo audit_only bake cli decal pattern_deform pbr_set presets presets_organic presets_workwear tri_guard wear wear_caps wear_chips wear_eevee",
  "blender-object-animation":
    "motion_qa_perf object_animation object_animation_fixes object_animation_v3 wheel_slip_fast",
  "blender-reference-modeling":
    "assembly_dims cli_chain cli_gates fit_camera_silhouette flip_masks fscore import_fit mask_auto perspective proportions ref_mask reference_loop solve_camera visual_hull",
  "blender":
    "bx cross_skill_imports",
  };
  const source = Object.entries(SOURCE).flatMap(([skill, names]) => names.split(" ").map((n) => `${skill}/test_${n}.py`));
  type Row = { status: string; test?: string; reason?: string };
  const unmapped = (table: Record<string, Row>): string[] =>
    source.filter((f) => {
      const row = table[f];
      if (!row) return true;
      if (row.status === "excluded") return !row.reason;
      return !["kept", "wasm"].includes(row.status) || !row.test || !fs.existsSync(path.join(TESTS, row.test));
    });

  it("E42: every source test file maps to a kept test, a WASM-run test or a reasoned exclusion", () => {
    expect(source).toHaveLength(81);
    const table = JSON.parse(fs.readFileSync(path.join(TESTS, "parity.json"), "utf8")) as Record<string, Row>;
    expect(unmapped(table)).toEqual([]);
    const { [source[0]]: _gone, ...rest } = table;
    expect(unmapped(rest)).toEqual([source[0]]);
    expect(unmapped({ ...table, [source[1]]: { status: "excluded" } })).toEqual([source[1]]);
    const listed = fs.readFileSync(path.join(TESTS, "wasm-tests.txt"), "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#"));
    expect(Object.entries(table).filter(([, r]) => r.status === "wasm").map(([f]) => f).filter((f) => !listed.includes(f))).toEqual([]);
  });
});

it("the kit runs a shipped script end to end up to the backend", async () => {
  const k = craftKit(SKILLS);
  write(k.root, "p.json", read("blender-hard-surface-modeling/assets/example_bracket.json"));
  expect(await k.run({ skill: "blender-hard-surface-modeling", script: "build_part", args: ["--spec", "p.json", "--out", "p.blend"] })).toMatchObject({ ok: true });
});
