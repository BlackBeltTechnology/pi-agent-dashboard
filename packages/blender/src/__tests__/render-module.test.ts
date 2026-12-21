/**
 * Render module seam (design "Seams under test: Render module"): `renderFile(opts, deps)` / `renderGlb` /
 * argv builders with an injected spawn, env, platform and discovery fs. Catches argv construction (no
 * interpolation, two-token `--ev <v>`), env scrub, discovery order, temp cleanup and kill on timeout.
 *
 * See change: add-sculta-modelling (tasks 3.8, 3.18, 3.19, 3.33, 3.34).
 */
import type { SpawnOptions } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToolError } from "../errors.js";
import { type DiscoveryFs, discoverBlender, MACOS_BUNDLE, nativeArgv, SCRIPT, scrubEnv } from "../render/blender-native.js";
import { jolteonArgv } from "../render/jolteon.js";
import { RENDER_DEFAULTS, type RenderParams } from "../render/params.js";
import { defaultRenderDeps, type RenderDeps, renderFile, renderGlb } from "../render/render.js";
import { cleanupAll, sleep, tmpDir } from "./helpers/fake-host-kit.js";
import { rendererKit, validGlb } from "./helpers/fake-renderer-kit.js";
import { isAlive, waitUntil } from "./helpers/mcp-client.js";

afterEach(async () => {
  await cleanupAll();
});

const P = (over: Partial<RenderParams> = {}): RenderParams => ({ ...RENDER_DEFAULTS, ...over });

async function codeOf(p: Promise<unknown>): Promise<{ code: string; message: string }> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ToolError) return { code: e.code, message: e.message };
    throw e;
  }
  throw new Error("expected a ToolError");
}

describe("E23: Jolteon argv (Render module)", () => {
  it("E23: builds exact argv for defaults and domain edges", () => {
    expect(jolteonArgv("/t/s.glb", "/t/o.png", P())).toEqual([
      "render",
      "/t/s.glb",
      "--mode",
      "fast",
      "--res",
      "960x640",
      "--spp",
      "64",
      "--env",
      "studio_soft",
      "--ev",
      "0",
      "--out",
      "/t/o.png",
    ]);
    const b = jolteonArgv("g", "o", P({ mode: "final", samples: 1 }));
    expect(b.slice(2, 4)).toEqual(["--mode", "pt"]);
    expect(b.slice(6, 8)).toEqual(["--spp", "1"]);
    expect(jolteonArgv("g", "o", P({ samples: 4096 })).slice(6, 8)).toEqual(["--spp", "4096"]);
    const d = jolteonArgv("g", "o", P({ ev: -16 }));
    // Jolteon 211fdc4 ignores `--ev=<v>` silently; only the two-token form applies (ship-it real-binary finding)
    expect(d.slice(10, 12)).toEqual(["--ev", "-16"]);
    expect(d.some((t) => t.startsWith("--ev="))).toBe(false);
    expect(jolteonArgv("g", "o", P({ ev: 16 })).slice(10, 12)).toEqual(["--ev", "16"]);
    expect(jolteonArgv("g", "o", P({ width: 16 })).slice(4, 6)).toEqual(["--res", "16x640"]);
    expect(jolteonArgv("g", "o", P({ width: 4096, height: 4096 })).slice(4, 6)).toEqual(["--res", "4096x4096"]);
  });
});

function fakeFs(execs: string[], dirs: Record<string, string[]> = {}): DiscoveryFs {
  return { isExecutable: (f) => execs.includes(f), list: (d) => dirs[d] ?? [] };
}

describe("E33: native Blender discovery (Render module)", () => {
  it("E33(a): BLENDER_BIN wins over PATH", () => {
    expect(discoverBlender({ BLENDER_BIN: "/opt/A/blender", PATH: "/usr/b" }, "linux", fakeFs(["/opt/A/blender", "/usr/b/blender"]))).toBe("/opt/A/blender");
  });

  it("E33(b)(c): invalid BLENDER_BIN fails closed naming it, no fallthrough", async () => {
    const dir = tmpDir("disc-");
    const plain = path.join(dir, "blender");
    fs.writeFileSync(plain, "x", { mode: 0o644 });
    const onPath = path.join(dir, "bin");
    fs.mkdirSync(onPath);
    fs.writeFileSync(path.join(onPath, "blender"), "#!/bin/sh\n", { mode: 0o755 });
    // A 0o644 file is "not executable" only on POSIX: Windows has no execute bit, so `plain` is checked there only.
    const invalid = process.platform === "win32" ? [path.join(dir, "missing")] : [plain, path.join(dir, "missing")];
    for (const bin of invalid) {
      const r = await codeOf(Promise.resolve().then(() => discoverBlender({ BLENDER_BIN: bin, PATH: onPath }, process.platform)));
      expect(r.code).toBe("render-backend-unavailable");
      expect(r.message).toContain(bin);
    }
  });

  it("E33(d)(e): PATH before the macOS bundle; bundle when PATH has none", () => {
    expect(discoverBlender({ PATH: "/usr/b" }, "darwin", fakeFs(["/usr/b/blender", MACOS_BUNDLE]))).toBe("/usr/b/blender");
    expect(discoverBlender({ PATH: "/usr/none" }, "darwin", fakeFs([MACOS_BUNDLE]))).toBe(MACOS_BUNDLE);
  });

  it("E33(f): win32 skips .cmd shims and picks the newest Program Files install", () => {
    const base = "C:\\Program Files\\Blender Foundation";
    const fsx = fakeFs([`C:\\shims\\blender.cmd`, `${base}\\Blender 4.2\\blender.exe`, `${base}\\Blender 5.3\\blender.exe`], { [base]: ["Blender 4.2", "Blender 5.3"] });
    expect(discoverBlender({ Path: "C:\\shims", ProgramFiles: "C:\\Program Files" }, "win32", fsx)).toBe(`${base}\\Blender 5.3\\blender.exe`);
  });

  it("E33(g): win32 PATH blender.exe is used as an absolute path", () => {
    expect(discoverBlender({ PATH: "C:\\B" }, "win32", fakeFs(["C:\\B\\blender.exe"]))).toBe("C:\\B\\blender.exe");
  });

  it("E33: nothing found names BLENDER_BIN and every location tried", async () => {
    const r = await codeOf(Promise.resolve().then(() => discoverBlender({ PATH: "/x" }, "darwin", fakeFs([]))));
    expect(r.code).toBe("render-backend-unavailable");
    expect(r.message).toContain("BLENDER_BIN");
    expect(r.message).toContain("PATH");
    expect(r.message).toContain(MACOS_BUNDLE);
  });
});

interface Spawned {
  command: string;
  args: string[];
  opts: SpawnOptions;
}

/** A spawn spy that records the call and runs `/bin/sh -c "exit 0"` instead (no PNG → render-failed is fine). */
function spySpawn(calls: Spawned[]): RenderDeps["spawn"] {
  return ((command: string, args: readonly string[], opts: SpawnOptions) => {
    calls.push({ command, args: [...args], opts });
    return defaultRenderDeps().spawn(process.execPath, ["-e", ""], { ...opts, env: process.env });
  }) as RenderDeps["spawn"];
}

describe("E34: native render script spawn (Render module)", () => {
  async function nativeSpawn(params: RenderParams, env: NodeJS.ProcessEnv): Promise<Spawned> {
    const calls: Spawned[] = [];
    const deps = defaultRenderDeps(env, { spawn: spySpawn(calls), platform: process.platform });
    await renderGlb({ backend: "blender", command: "/abs/blender", prefix: [] }, validGlb(), { params, timeoutMs: 10_000, timeoutSec: 10, outputLimit: 1 << 20 }, deps).catch(() => undefined);
    return calls[0];
  }

  it("E34(a): argv is the fixed script plus one JSON argument; paths only inside the JSON; shell:false", async () => {
    const c = await nativeSpawn(P({ backend: "blender" }), { PATH: "/usr/bin" });
    expect(c.command).toBe("/abs/blender");
    expect(c.args.slice(0, 7)).toEqual(["--background", "--factory-startup", "--python-exit-code", "1", "--python-expr", SCRIPT, "--"]);
    expect(c.args).toHaveLength(8);
    expect(c.args[5]).toBe(SCRIPT);
    expect(c.opts.shell).toBe(false);
    const json = JSON.parse(c.args[7]) as Record<string, unknown>;
    expect(path.basename(String(json.glb))).toBe("scene.glb");
    // A hostile input name never reaches argv: the GLB is always copied to the temp dir as scene.glb.
    const weird = nativeArgv(`/t/we'ird".glb`, "/t/o.png", P());
    expect(weird.slice(0, 7)).toEqual(c.args.slice(0, 7));
    expect(JSON.parse(weird[7]).glb).toBe(`/t/we'ird".glb`);
    expect(SCRIPT).not.toContain("we'ird");
  });

  it("E34(b): child env drops BLENDER_*/PYTHON* case-insensitively, keeps the rest", async () => {
    const parent = { BLENDER_USER_SCRIPTS: "x", blender_system_python: "x", PYTHONPATH: "x", PythonHome: "x", BLENDER_BIN: "x", PATH: "/usr/bin", HOME: "/h", BLENDERX: "keep" };
    const c = await nativeSpawn(P({ backend: "blender" }), parent);
    const env = c.opts.env as NodeJS.ProcessEnv;
    for (const k of ["BLENDER_USER_SCRIPTS", "blender_system_python", "PYTHONPATH", "PythonHome", "BLENDER_BIN"]) expect(env).not.toHaveProperty(k);
    expect(env).toMatchObject({ PATH: "/usr/bin", HOME: "/h", BLENDERX: "keep" });
    expect(scrubEnv(parent)).toEqual({ PATH: "/usr/bin", HOME: "/h", BLENDERX: "keep" });
  });

  it("E34(c): preview uses 16 samples, final uses samples", () => {
    expect(JSON.parse(nativeArgv("g", "o", P({ samples: 256, mode: "preview" }))[7]).samples).toBe(16);
    expect(JSON.parse(nativeArgv("g", "o", P({ samples: 256, mode: "final" }))[7]).samples).toBe(256);
  });

  it("E34(d): env preset is ignored by the native backend", () => {
    expect(nativeArgv("g", "o", P({ env: "studio_soft" }))).toEqual(nativeArgv("g", "o", P({ env: "another_preset" })));
  });
});

describe.skipIf(process.platform === "win32")("Render module with the fake renderer", () => {
  const glbFile = (): string => {
    const d = tmpDir("rm-in-");
    const f = path.join(d, "a.glb");
    fs.writeFileSync(f, validGlb());
    return f;
  };
  const base = (kit: ReturnType<typeof rendererKit>, over: Partial<Parameters<typeof renderFile>[0]> = {}) => ({
    ...P(),
    input: glbFile(),
    timeoutSec: 30,
    inputLimit: 1 << 28,
    outputLimit: 1 << 28,
    write: vi.fn(),
    ...over,
  });

  it("X7(a): non-zero exit → render-failed carrying the last output lines", async () => {
    const kit = rendererKit({ steps: [{ lines: 200, lastLine: "LAST-LINE", exit: 1 }] });
    const opts = base(kit);
    const r = await codeOf(renderFile(opts, defaultRenderDeps(kit.env, kit.deps())));
    expect(r.code).toBe("render-failed");
    expect(r.message).toContain("LAST-LINE");
    expect(r.message).toContain("line 199");
    expect(r.message).not.toContain("line 100\n");
    expect(opts.write).not.toHaveBeenCalled();
  });

  it("X7(b): native exit 2 → render-failed naming the missing camera", async () => {
    const kit = rendererKit({ steps: [{ exit: 2 }] });
    const env = { ...kit.env, BLENDER_BIN: kit.bin };
    const r = await codeOf(renderFile(base(kit, { backend: "blender" }), defaultRenderDeps(env, kit.deps({ envOverride: env }))));
    expect(r.code).toBe("render-failed");
    expect(r.message).toMatch(/no camera/);
  });

  it("X8: timeout kills the renderer and its grandchild; out absent", async () => {
    const kit = rendererKit({ steps: [{ grandchild: true, never: true }] });
    const opts = base(kit, { timeoutSec: 1 });
    const r = await codeOf(renderFile(opts, defaultRenderDeps(kit.env, kit.deps())));
    expect(r.code).toBe("timeout");
    const s = kit.starts()[0];
    expect(s.grandchild).toBeTypeOf("number");
    expect(await waitUntil(() => !isAlive(s.pid) && !isAlive(s.grandchild as number), 5000)).toBe(true);
    expect(opts.write).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(s.cwd as string))).toBe(false); // the per-call temp dir is gone
  });

  it("renderFile writes the PNG through the injected writer and reports bytes", async () => {
    const kit = rendererKit();
    let got: Uint8Array | undefined;
    const res = await renderFile(base(kit, { write: (b: Uint8Array) => void (got = b) }), defaultRenderDeps(kit.env, kit.deps()));
    expect(res.backend).toBe("jolteon");
    expect(got?.byteLength).toBe(res.bytes);
    await sleep(0);
  });
});
