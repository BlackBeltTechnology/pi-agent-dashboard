/**
 * Native Blender backend of `blender_craft` (design D8): one short-lived child in a private temp directory
 * (`in/`, `out/`, the closure archive, the result file), allowlisted environment, autoexec off, factory startup
 * unless the script needs MPFB. The child is killed on timeout and cancel and exits by itself when this process
 * dies (watchdog in `_craft_boot.py`). It returns bytes; committing is the runner's job.
 *
 * See change: port-blender-craft-skills.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { ToolError } from "../errors.js";
import { tailBytes } from "../host/jobs.js";
import { OUTPUT_TAIL_BYTES } from "../host/protocol.js";
import type { OutputFile } from "../mcp/workspace.js";
import { discoverBlender } from "../render/blender-native.js";
import type { RenderDeps } from "../render/render.js";
import { CRAFT_ARCHIVE, NATIVE_ENTRY_PY } from "./loader.js";
import type { Areas, Materialised } from "./prepare.js";

/** Variables Blender, GPU drivers and the OS need; everything else (credentials included) stays out. */
const ENV_ALLOWED =
  /^(PATH|HOME|USER|LOGNAME|SHELL|LANG|LC_\w+|TZ|TMPDIR|TEMP|TMP|DISPLAY|WAYLAND_DISPLAY|XAUTHORITY|XDG_\w+|LD_LIBRARY_PATH|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|PATHEXT|USERPROFILE|HOMEDRIVE|HOMEPATH|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES(\(X86\))?|NUMBER_OF_PROCESSORS|PROCESSOR_\w+|CUDA_\w+|HIP_\w+|ROCR_\w+|VK_\w+|LIBGL_\w+|MESA_\w+)$/i;

export function nativeEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([k]) => ENV_ALLOWED.test(k)));
}

export function nativeCraftArgv(entry: string, config: string, needsMpfb: boolean): string[] {
  return ["--background", "--disable-autoexec", ...(needsMpfb ? [] : ["--factory-startup"]), "--python-exit-code", "1", "--python", entry, "--", config];
}

/** Locate native Blender; craft has its own code and no renderer to fall back to. */
export function findNativeBlender(deps: RenderDeps): string {
  try {
    return discoverBlender(deps.env, deps.platform, deps.discovery);
  } catch (e) {
    if (!(e instanceof ToolError)) throw e;
    const message = e.message.replace(/, or use backend: "jolteon"/, "");
    throw new ToolError("backend-unavailable", `${message}. The backend "native" needs an installed Blender`);
  }
}

export interface NativeRun {
  script: string;
  pythonPath: string[];
  archive: Uint8Array;
  materialise: (areas: Areas) => Materialised;
  needsMpfb: boolean;
  outputLabel: string;
  outputLimit: number;
  timeoutSec: number;
  nonce: string;
  signal: AbortSignal;
}

export type NativeResult =
  | { kind: "exit"; how: string; envelope: string | undefined; files: OutputFile[]; output: string; outputTruncated: boolean }
  | { kind: "timeout"; output: string; outputTruncated: boolean }
  | { kind: "cancelled" };

/** Regular files below `dir`; sizes are summed before anything is read. Symlinks are not followed. */
function collect(dir: string, limit: number): OutputFile[] {
  const found: { key: string; file: string; size: number }[] = [];
  const walk = (d: string, prefix: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const key = prefix ? `${prefix}/${e.name}` : e.name;
      const file = path.join(d, e.name);
      if (e.isDirectory()) walk(file, key);
      else if (e.isFile()) found.push({ key, file, size: fs.statSync(file).size });
    }
  };
  walk(dir, "");
  if (found.reduce((n, f) => n + f.size, 0) > limit) throw new ToolError("limit-exceeded", `outputs exceed the ${limit}-byte limit`);
  return found.map((f) => ({ key: f.key, bytes: new Uint8Array(fs.readFileSync(f.file)) }));
}

const posix = (p: string): string => p.replaceAll(path.sep, "/");

export async function runNative(command: string, run: NativeRun, deps: RenderDeps): Promise<NativeResult> {
  if (run.signal.aborted) return { kind: "cancelled" };
  // Realpath: scripts resolve their paths, and the staged prefix must still match (macOS /var → /private/var).
  const dir = fs.realpathSync(await deps.mkdtemp(path.join(deps.tmpdir(), "pi-craft-")));
  try {
    if (run.signal.aborted) return { kind: "cancelled" }; // cancelled while the directory was made: no listener yet
    const areas: Areas = { in: posix(path.join(dir, "in")), out: posix(path.join(dir, "out")) };
    const m = run.materialise(areas);
    for (const d of m.dirs) fs.mkdirSync(d, { recursive: true });
    for (const [rel, bytes] of Object.entries(m.files)) {
      const file = path.join(areas.in, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, bytes, { mode: 0o600 });
    }
    const archive = path.join(dir, CRAFT_ARCHIVE);
    const entry = path.join(dir, "entry.py");
    const config = path.join(dir, "config.json");
    const result = path.join(dir, `result-${run.nonce}.json`);
    fs.writeFileSync(archive, run.archive);
    fs.writeFileSync(entry, NATIVE_ENTRY_PY);
    fs.writeFileSync(
      config,
      JSON.stringify({
        archive: posix(archive),
        closure: posix(path.join(dir, "closure")),
        script: run.script,
        path: run.pythonPath,
        argv: m.argv,
        in: areas.in,
        out: areas.out,
        dirs: m.dirs,
        output_label: run.outputLabel,
        parent_pid: process.pid,
        result: posix(result),
      }),
    );
    let output = "";
    let truncated = false;
    const onData = (chunk: Buffer | string): void => {
      const tail = tailBytes(output + chunk.toString(), OUTPUT_TAIL_BYTES);
      output = tail.text;
      truncated ||= tail.truncated;
    };
    let child: ReturnType<RenderDeps["spawn"]>;
    try {
      child = deps.spawn(command, nativeCraftArgv(entry, config, run.needsMpfb), {
        shell: false,
        detached: deps.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
        cwd: dir,
        env: nativeEnv(deps.env),
      });
    } catch (e) {
      throw new ToolError("backend-unavailable", `native Blender failed to start: ${(e as Error).message}`);
    }
    const unregister = deps.register(child.pid);
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    type Settled = { kind: "exit"; how: string } | { kind: "error"; error: Error } | { kind: "timeout" } | { kind: "cancelled" };
    const settled = await new Promise<Settled>((resolve) => {
      child.once("error", (error) => resolve({ kind: "error", error }));
      child.once("close", (code, signal) => resolve({ kind: "exit", how: code === null ? `was killed by ${signal ?? "a signal"}` : `exited with code ${code}` }));
      timer = setTimeout(() => resolve({ kind: "timeout" }), run.timeoutSec * 1000);
      onAbort = () => resolve({ kind: "cancelled" });
      run.signal.addEventListener("abort", onAbort, { once: true });
    });
    clearTimeout(timer);
    if (onAbort) run.signal.removeEventListener("abort", onAbort);
    try {
      if ((settled.kind === "timeout" || settled.kind === "cancelled") && child.pid !== undefined) await deps.kill(child.pid).catch(() => undefined);
    } finally {
      unregister();
    }
    if (settled.kind === "error") throw new ToolError("backend-unavailable", `native Blender failed to start: ${settled.error.message}`);
    if (settled.kind === "cancelled") return settled;
    if (settled.kind === "timeout") return { kind: "timeout", output, outputTruncated: truncated };
    const envelope = fs.existsSync(result) ? fs.readFileSync(result, "utf8") : undefined;
    return { kind: "exit", how: settled.how, envelope, files: collect(areas.out, run.outputLimit), output, outputTruncated: truncated };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}
