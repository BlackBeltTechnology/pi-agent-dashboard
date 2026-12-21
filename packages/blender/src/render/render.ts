/**
 * The render module (design D3, "Seams under test: Render module"): shared by the MCP `render` tool and the
 * `pi-blender render` CLI. Every failure is a `ToolError` (code = the tool / CLI failure class) or
 * `RenderCancelled`.
 *
 * Phases, each usable alone:
 * - `resolveBackend(backend, deps)` — provisioning (NOT counted in `timeoutSec`): Jolteon via
 *   `prepareCompanionLaunch` (`JOLTEON_BIN` override, pinned asset; `unsupported-platform` →
 *   `render-backend-unavailable` suggesting `backend: "blender"`; `ProvisionError` → `provision-failed`
 *   naming its code), native Blender via `discoverBlender`.
 * - `readGlbInput(file, inputLimit)` — `.glb` extension, `stat` before reading (`input-not-found`,
 *   `limit-exceeded`), then `checkGlbSelfContained`.
 * - `renderGlb(resolved, glb, run, deps)` — per-call `mkdtemp` dir (removed in `finally`), GLB written
 *   there, renderer spawned `shell: false`, `detached` on POSIX, pid registered; timeout / cancel →
 *   `deps.kill` (default `killProcess(pid, {timeoutMs: 500})`, process-group / tree kill); non-zero exit →
 *   `render-failed` with the last output lines (native exit 2 → "no camera"); start failure or non-zero
 *   exit of a cached Jolteon → `repairCompanion()`. Returns the PNG bytes (`limit-exceeded` over
 *   `outputLimit`); writes nothing outside the temp dir.
 * - `renderFile(opts, deps)` — the three above plus `opts.write(png)` (MCP: confined `commitOutputs`; CLI:
 *   temp sibling + rename). `opts.write` runs only after a successful render.
 *
 * See change: add-sculta-modelling (tasks 3.1–3.3; CLI reuse in section 5).
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { spawn } from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import { killProcess } from "@blackbelt-technology/pi-dashboard-shared/platform/process.js";
import type { CompanionPin } from "../companion/pin.js";
import { type CompanionDeps, type CompanionReport, prepareCompanionLaunch, repairCompanion } from "../companion/provision.js";
import { ToolError } from "../errors.js";
import { JOLTEON_PIN } from "../jolteon/pin.js";
import { type DiscoveryFs, defaultDiscoveryFs, discoverBlender, NATIVE_NO_CAMERA_EXIT, nativeArgv, scrubEnv } from "./blender-native.js";
import { checkGlbSelfContained } from "./glb-check.js";
import { jolteonArgv } from "./jolteon.js";
import type { RenderBackend, RenderParams } from "./params.js";

const OUTPUT_LINES = 20;
export const RENDER_KILL_TIMEOUT_MS = 500;

export interface RenderDeps {
  /** Parent environment: `JOLTEON_BIN`, `BLENDER_BIN`, `PATH`, `ProgramFiles`; base env of the renderer. */
  env: NodeJS.ProcessEnv;
  platform: NodeJS.Platform;
  jolteonPin: CompanionPin;
  /** Companion provisioning overrides (fetch, homedir, platform/arch, verified set, …). */
  companion: Partial<CompanionDeps>;
  spawn: typeof spawn;
  kill: (pid: number) => Promise<unknown>;
  /** Track a renderer pid for teardown (`ChildRegistry.register`); returns the unregister function. */
  register: (pid: number | undefined) => () => void;
  discovery: DiscoveryFs;
  mkdtemp: (prefix: string) => Promise<string>;
  tmpdir: () => string;
  now: () => number;
}

export function defaultRenderDeps(env: NodeJS.ProcessEnv = process.env, over: Partial<RenderDeps> = {}): RenderDeps {
  return {
    env,
    platform: process.platform,
    jolteonPin: JOLTEON_PIN,
    companion: { env },
    spawn,
    kill: (pid) => killProcess(pid, { timeoutMs: RENDER_KILL_TIMEOUT_MS }),
    register: () => () => {},
    discovery: defaultDiscoveryFs,
    mkdtemp: (prefix) => fs.promises.mkdtemp(prefix),
    tmpdir: () => os.tmpdir(),
    now: () => Date.now(),
    ...over,
  };
}

/** The call was cancelled while rendering: the renderer tree is already killed; the caller sends no response. */
export class RenderCancelled extends Error {
  constructor() {
    super("render cancelled");
    this.name = "RenderCancelled";
  }
}

export interface ResolvedBackend {
  backend: RenderBackend;
  command: string;
  /** argv prefix before the backend's own arguments (the wasm flavour's `.mjs` entry). */
  prefix: string[];
  /** The provisioned Jolteon runtime (absent for native Blender). */
  report?: CompanionReport;
}

/** Provision / discover the backend. Not counted in `timeoutSec`. */
export async function resolveBackend(backend: RenderBackend, deps: RenderDeps): Promise<ResolvedBackend> {
  if (backend === "blender") return { backend, command: discoverBlender(deps.env, deps.platform, deps.discovery), prefix: [] };
  let outcome: Awaited<ReturnType<typeof prepareCompanionLaunch>>;
  try {
    outcome = await prepareCompanionLaunch(deps.jolteonPin, undefined, { env: deps.env, platform: deps.platform, ...deps.companion });
  } catch (e) {
    const code = (e as { code?: unknown }).code;
    throw new ToolError("provision-failed", `${typeof code === "string" ? `${code}: ` : ""}${(e as Error).message}`);
  }
  if (outcome.kind === "unsupported-platform") {
    throw new ToolError(
      "render-backend-unavailable",
      `Jolteon ${outcome.version} has no build for ${outcome.platformKey} (set JOLTEON_BIN to a local jolteon executable); use backend: "blender" with a native Blender install instead`,
    );
  }
  const launch = outcome.launch.jolteon;
  if (!launch) throw new ToolError("provision-failed", `the Jolteon runtime in ${outcome.dir} has no jolteon executable`);
  return { backend, command: launch.command, prefix: launch.args, report: outcome };
}

/** Read a renderer input file: `.glb` only, size checked via `stat` before reading, then the self-contained check. */
export function readGlbInput(file: string, inputLimit: number, label = path.basename(file)): Uint8Array {
  if (path.extname(file).toLowerCase() !== ".glb") throw new ToolError("unsupported-format", `${label}: render takes a binary .glb input`);
  let st: fs.Stats;
  try {
    st = fs.statSync(file);
  } catch {
    throw new ToolError("input-not-found", `${label} does not exist`);
  }
  if (!st.isFile()) throw new ToolError("input-not-found", `${label} is not a regular file`);
  if (st.size > inputLimit) throw new ToolError("limit-exceeded", `${label} is over the ${inputLimit}-byte input limit`);
  const bytes = new Uint8Array(fs.readFileSync(file));
  if (bytes.byteLength > inputLimit) throw new ToolError("limit-exceeded", `${label} is over the ${inputLimit}-byte input limit`);
  checkGlbSelfContained(bytes, label);
  return bytes;
}

export interface RenderRun {
  params: RenderParams;
  /** Remaining budget for this render (ms); `<= 0` → `timeout` without spawning. */
  timeoutMs: number;
  /** Shown in the `timeout` message. */
  timeoutSec: number;
  outputLimit: number;
  signal?: AbortSignal;
}

type Settled = { kind: "exit"; code: number | null; signal: NodeJS.Signals | null } | { kind: "error"; error: NodeJS.ErrnoException } | { kind: "timeout" } | { kind: "cancel" };

/** Render `glb` with an already resolved backend; returns the PNG bytes. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one renderer lifecycle: temp dir, spawn, settle race, kill, failure mapping, cleanup.
export async function renderGlb(resolved: ResolvedBackend, glb: Uint8Array, run: RenderRun, deps: RenderDeps): Promise<Uint8Array> {
  if (run.signal?.aborted) throw new RenderCancelled();
  if (run.timeoutMs <= 0) throw new ToolError("timeout", `the render exceeded ${run.timeoutSec} s`);
  const dir = await deps.mkdtemp(path.join(deps.tmpdir(), "pi-render-"));
  try {
    const glbPath = path.join(dir, "scene.glb");
    const outPath = path.join(dir, "render.png");
    fs.writeFileSync(glbPath, glb, { mode: 0o600 });
    const native = resolved.backend === "blender";
    const args = [...resolved.prefix, ...(native ? nativeArgv(glbPath, outPath, run.params) : jolteonArgv(glbPath, outPath, run.params))];
    const lines: string[] = [];
    let partial = "";
    const onData = (chunk: Buffer | string): void => {
      partial += chunk.toString();
      const parts = partial.split(/\r?\n/);
      partial = parts.pop() ?? "";
      for (const l of parts) if (l.trim()) lines.push(l);
      if (lines.length > OUTPUT_LINES) lines.splice(0, lines.length - OUTPUT_LINES);
    };
    const lastLines = (): string => {
      const all = partial.trim() ? [...lines, partial].slice(-OUTPUT_LINES) : lines;
      return all.length ? all.join("\n") : "(no output)";
    };

    const name = native ? "native Blender" : "Jolteon";
    const startFailed = async (error: NodeJS.ErrnoException): Promise<never> => {
      const repaired = resolved.report ? await repairCompanion(resolved.report, deps.companion).catch(() => false) : false;
      throw new ToolError(
        "render-failed",
        `${name} failed to start (${error.code ?? error.message})${repaired ? "; its damaged cached runtime was removed and is re-provisioned on the next call" : ""}`,
      );
    };
    let child: ReturnType<RenderDeps["spawn"]>;
    try {
      // ENOEXEC / EACCES may throw synchronously instead of emitting "error".
      child = deps.spawn(resolved.command, args, {
        shell: false,
        detached: deps.platform !== "win32",
        stdio: ["ignore", "pipe", "pipe"],
        cwd: dir,
        env: native ? scrubEnv(deps.env) : deps.env,
      });
    } catch (e) {
      return await startFailed(e as NodeJS.ErrnoException);
    }
    const unregister = deps.register(child.pid);
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;
    const settled = await new Promise<Settled>((resolve) => {
      child.once("error", (error) => resolve({ kind: "error", error }));
      child.once("close", (code, signal) => resolve({ kind: "exit", code, signal }));
      timer = setTimeout(() => resolve({ kind: "timeout" }), run.timeoutMs);
      onAbort = () => resolve({ kind: "cancel" });
      run.signal?.addEventListener("abort", onAbort, { once: true });
    });
    if (timer) clearTimeout(timer);
    if (onAbort) run.signal?.removeEventListener("abort", onAbort);
    try {
      if (settled.kind === "timeout" || settled.kind === "cancel") {
        if (child.pid !== undefined) await deps.kill(child.pid).catch(() => undefined);
        if (settled.kind === "cancel") throw new RenderCancelled();
        throw new ToolError("timeout", `the render exceeded ${run.timeoutSec} s; the renderer was stopped`);
      }
    } finally {
      unregister();
    }
    if (settled.kind === "error") return await startFailed(settled.error);
    if (settled.code !== 0) {
      if (native && settled.code === NATIVE_NO_CAMERA_EXIT) {
        throw new ToolError("render-failed", `no camera: the scene has no camera, which the native Blender backend needs (add one, or use backend: "jolteon")\n${lastLines()}`);
      }
      const repaired = resolved.report ? await repairCompanion(resolved.report, deps.companion).catch(() => false) : false;
      const how = settled.code === null ? `was killed by ${settled.signal ?? "a signal"}` : `exited with code ${settled.code}`;
      throw new ToolError("render-failed", `${name} ${how}${repaired ? " (its damaged cached runtime was removed)" : ""}:\n${lastLines()}`);
    }
    let st: fs.Stats;
    try {
      st = fs.statSync(outPath);
    } catch {
      throw new ToolError("render-failed", `${name} wrote no image:\n${lastLines()}`);
    }
    if (st.size > run.outputLimit) throw new ToolError("limit-exceeded", `the rendered image (${st.size} bytes) is over the ${run.outputLimit}-byte output limit`);
    return new Uint8Array(fs.readFileSync(outPath));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export interface RenderFileOptions extends RenderParams {
  /** Absolute path of the `.glb` input. */
  input: string;
  /** Label used in messages (default: the basename). */
  inputLabel?: string;
  timeoutSec: number;
  inputLimit: number;
  outputLimit: number;
  signal?: AbortSignal;
  /** Persist the PNG; called only after a successful render. Its `ToolError`s propagate. */
  write: (png: Uint8Array) => void | Promise<void>;
}

export interface RenderFileResult {
  backend: RenderBackend;
  bytes: number;
  /** Render time (input check + render + write); provisioning excluded. */
  durationMs: number;
}

/** File in → PNG out: input check, provisioning (outside the timeout), render, `write`. */
export async function renderFile(opts: RenderFileOptions, deps: RenderDeps): Promise<RenderFileResult> {
  const glb = readGlbInput(opts.input, opts.inputLimit, opts.inputLabel);
  const resolved = await resolveBackend(opts.backend, deps);
  if (opts.signal?.aborted) throw new RenderCancelled();
  const started = deps.now();
  const png = await renderGlb(resolved, glb, { params: opts, timeoutMs: opts.timeoutSec * 1000, timeoutSec: opts.timeoutSec, outputLimit: opts.outputLimit, signal: opts.signal }, deps);
  await opts.write(png);
  return { backend: opts.backend, bytes: png.byteLength, durationMs: deps.now() - started };
}
