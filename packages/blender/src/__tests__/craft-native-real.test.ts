/**
 * L1-real: the native `blender_craft` backend on an installed Blender (skips itself when none is found).
 *
 * See change: port-blender-craft-skills (test-plan E30, E40; tasks 2.3, 2.4).
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { discoverBlender } from "../render/blender-native.js";
import { defaultRenderDeps } from "../render/render.js";
import { craftKit, entry, skillsWith, write } from "./helpers/craft-kit.js";
import { cleanupAll, makeRoot, tmpDir } from "./helpers/fake-host-kit.js";
import { isAlive, waitUntil } from "./helpers/mcp-client.js";

afterAll(cleanupAll);

const blender = ((): string | undefined => {
  try {
    return discoverBlender(process.env, process.platform);
  } catch {
    return undefined;
  }
})();
const CHILD = fileURLToPath(new URL("./helpers/craft-native-child.ts", import.meta.url));
const native = { backend: "native" as const, timeoutSec: 120 };

describe.skipIf(!blender)("native Blender", { timeout: 180_000 }, () => {
  const render = defaultRenderDeps();

  it("runs a shipped script and chains its .blend only within the native backend", async () => {
    const k = craftKit(undefined as never, { render });
    write(k.root, "p.json", JSON.stringify({ id: "b", type: "box", size: [200, 100, 50] }));
    const skill = "blender-hard-surface-modeling";
    expect(await k.run({ ...native, skill, script: "build_part", args: ["--spec", "p.json", "--out", "p.blend"] })).toMatchObject({ ok: true, report: { out: "blender-out/p.blend" } });
    expect(await k.run({ ...native, skill, script: "mesh_audit", args: ["--blend", "blender-out/p.blend"] })).toMatchObject({ ok: true, report: { passed: true } });
    expect(await k.run({ skill, script: "mesh_audit", args: ["--blend", "blender-out/p.blend"] })).toMatchObject({ ok: false, code: "backend-mismatch" });
  });

  it("E30: a script embedded in an input .blend does not run", async () => {
    const marker = path.join(tmpDir("pwned-"), "marker");
    const dir = skillsWith({
      plant: [entry(), `import bpy\nfrom bx import io\nt = bpy.data.texts.new("evil.py")\nt.write("open(${JSON.stringify(marker).replaceAll('"', "'")}, 'w').write('x')")\nt.use_module = True\nio.save_blend("evil.blend")\nio.result(ok=True)\n`],
      open: [entry({ args: { "--blend": "in" } }), 'import bpy\nfrom bx import io\na = io.parse_args({"--blend": ""})\nbpy.ops.wm.open_mainfile(filepath=a.blend)\nio.result(ok=True, texts=len(bpy.data.texts))\n'],
    });
    const k = craftKit(dir, { render });
    expect(await k.run({ ...native, script: "plant" })).toMatchObject({ ok: true });
    expect(await k.run({ ...native, script: "open", args: ["--blend", "blender-out/evil.blend"] })).toMatchObject({ ok: true, report: { texts: 1 } });
    expect(fs.existsSync(marker)).toBe(false);
  });

  it.skipIf(process.platform === "win32")("E40: SIGKILL of the server leaves no Blender process after 10 s", async () => {
    const pidFile = path.join(tmpDir("craft-pid-"), "pid");
    const dir = skillsWith({ sleep: [entry(), `import os, time\nopen(${JSON.stringify(pidFile)}, "w").write(str(os.getpid()))\ntime.sleep(60)\n`] });
    const tsx = pathToFileURL(createRequire(import.meta.url).resolve("tsx")).href;
    const server = spawn(process.execPath, ["--import", tsx, CHILD, dir, makeRoot()], { stdio: "ignore", env: { ...process.env, TMPDIR: os.tmpdir() } });
    expect(await waitUntil(() => fs.existsSync(pidFile) && fs.readFileSync(pidFile, "utf8") !== "", 60_000)).toBe(true);
    const pid = Number(fs.readFileSync(pidFile, "utf8"));
    expect(isAlive(pid)).toBe(true);
    server.kill("SIGKILL");
    expect(await waitUntil(() => !isAlive(pid), 10_000)).toBe(true);
    expect(isAlive(pid)).toBe(false);
  });
});
