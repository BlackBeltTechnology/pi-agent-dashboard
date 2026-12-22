/**
 * Native Blender backend (design D3, scene-rendering "Native Blender discovery" / "Native Blender render
 * script").
 *
 * - `discoverBlender`: `BLENDER_BIN` (not an executable file → `render-backend-unavailable` naming it, no
 *   fallthrough) → `blender` on `PATH` (`blender.exe` only on win32; `.cmd`/`.bat` shims cannot run with
 *   `shell: false`) → default install (macOS bundle; `%ProgramFiles%\Blender Foundation\Blender*\blender.exe`,
 *   newest version first). Missing → `render-backend-unavailable` listing every location tried.
 * - `nativeArgv`: `--background --factory-startup --python-exit-code 1 --python-expr <SCRIPT> -- <JSON>`.
 *   `SCRIPT` is a constant; paths and numbers arrive only inside the JSON (read via `sys.argv`).
 * - `scrubEnv`: drops every key whose upper-cased name starts with `BLENDER_` or `PYTHON`.
 * - Script exit 2 = no camera (`NATIVE_NO_CAMERA_EXIT`).
 *
 * See change: add-sculta-modelling (task 3.2).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { ToolError } from "../errors.js";
import { NATIVE_PREVIEW_SAMPLES, type RenderParams } from "./params.js";

export const NATIVE_NO_CAMERA_EXIT = 2;
export const MACOS_BUNDLE = "/Applications/Blender.app/Contents/MacOS/Blender";

/** The fixed render script: empty factory scene, GLB import (COMPAT light units), first camera, neutral world, Cycles CPU. */
export const SCRIPT = `import json, sys
import bpy
P = json.loads(sys.argv[sys.argv.index("--") + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
try:
    bpy.ops.import_scene.gltf(filepath=P["glb"], export_import_convert_lighting_mode="COMPAT")
except TypeError:
    bpy.ops.import_scene.gltf(filepath=P["glb"], export_import_convert_lighting_mode="RAW")
scene = bpy.context.scene
cams = sorted((o for o in scene.objects if o.type == "CAMERA"), key=lambda o: o.name)
if not cams:
    print("render-failed: no camera in the scene", file=sys.stderr)
    sys.exit(${NATIVE_NO_CAMERA_EXIT})
scene.camera = cams[0]
world = bpy.data.worlds.new("pi-render-world")
world.use_nodes = True
bg = world.node_tree.nodes.get("Background")
bg.inputs[0].default_value = (0.5, 0.5, 0.5, 1.0)
bg.inputs[1].default_value = 1.0
scene.world = world
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = int(P["samples"])
scene.render.resolution_x = int(P["width"])
scene.render.resolution_y = int(P["height"])
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.view_settings.exposure = float(P["ev"])
scene.render.filepath = P["out"]
bpy.ops.render.render(write_still=True)
`;

export function nativeArgv(glb: string, out: string, p: RenderParams): string[] {
  const params = { glb, out, samples: p.mode === "preview" ? NATIVE_PREVIEW_SAMPLES : p.samples, width: p.width, height: p.height, ev: p.ev };
  return ["--background", "--factory-startup", "--python-exit-code", "1", "--python-expr", SCRIPT, "--", JSON.stringify(params)];
}

export function scrubEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(env)) {
    const u = k.toUpperCase();
    if (u.startsWith("BLENDER_") || u.startsWith("PYTHON")) continue;
    out[k] = v;
  }
  return out;
}

export interface DiscoveryFs {
  /** A regular file the current user may execute (win32: any regular file). */
  isExecutable(file: string, platform: NodeJS.Platform): boolean;
  /** Directory entries, `[]` when unreadable. */
  list(dir: string): string[];
}

export const defaultDiscoveryFs: DiscoveryFs = {
  isExecutable(file, platform) {
    try {
      const st = fs.statSync(file);
      if (!st.isFile()) return false;
      if (platform === "win32") return true;
      fs.accessSync(file, fs.constants.X_OK);
      return true;
    } catch {
      return false;
    }
  },
  list(dir) {
    try {
      return fs.readdirSync(dir);
    } catch {
      return [];
    }
  },
};

/** Case-insensitive on win32 (`Path`, `ProgramFiles`). */
function envGet(env: NodeJS.ProcessEnv, name: string, platform: NodeJS.Platform): string | undefined {
  if (platform !== "win32") return env[name];
  const key = Object.keys(env).find((k) => k.toUpperCase() === name.toUpperCase());
  return key === undefined ? undefined : env[key];
}

function versionKey(name: string): number[] {
  return (name.match(/\d+/g) ?? []).map(Number);
}

function newerFirst(a: string, b: string): number {
  const va = versionKey(a);
  const vb = versionKey(b);
  for (let i = 0; i < Math.max(va.length, vb.length); i++) {
    const d = (vb[i] ?? -1) - (va[i] ?? -1);
    if (d !== 0) return d;
  }
  return 0;
}

/** Absolute path of the native Blender executable, or `render-backend-unavailable`. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: discovery order BLENDER_BIN → PATH → per-platform defaults.
export function discoverBlender(env: NodeJS.ProcessEnv, platform: NodeJS.Platform, dfs: DiscoveryFs = defaultDiscoveryFs): string {
  const p = platform === "win32" ? path.win32 : path.posix;
  const bin = envGet(env, "BLENDER_BIN", platform);
  if (bin) {
    const abs = p.resolve(bin);
    if (dfs.isExecutable(abs, platform)) return abs;
    throw new ToolError("render-backend-unavailable", `BLENDER_BIN=${bin} is not an executable file (no fallback is tried); fix or unset BLENDER_BIN`);
  }
  const tried: string[] = ["BLENDER_BIN (unset)"];
  const exe = platform === "win32" ? "blender.exe" : "blender";
  for (const dir of (envGet(env, "PATH", platform) ?? "").split(platform === "win32" ? ";" : ":")) {
    if (!dir || !p.isAbsolute(dir)) continue;
    const cand = p.join(dir, exe);
    if (dfs.isExecutable(cand, platform)) return cand;
  }
  tried.push(`${exe} on PATH`);
  if (platform === "darwin") {
    if (dfs.isExecutable(MACOS_BUNDLE, platform)) return MACOS_BUNDLE;
    tried.push(MACOS_BUNDLE);
  } else if (platform === "win32") {
    const base = p.join(envGet(env, "ProgramFiles", platform) ?? "C:\\Program Files", "Blender Foundation");
    const dirs = dfs
      .list(base)
      .filter((d) => /^Blender\b/i.test(d))
      .sort(newerFirst);
    for (const d of dirs) {
      const cand = p.join(base, d, "blender.exe");
      if (dfs.isExecutable(cand, platform)) return cand;
    }
    tried.push(p.join(base, "Blender*", "blender.exe"));
  }
  throw new ToolError(
    "render-backend-unavailable",
    `native Blender not found; tried: ${tried.join(", ")}. Install Blender, set BLENDER_BIN to its executable, or use backend: "jolteon"`,
  );
}
