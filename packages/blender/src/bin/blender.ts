/**
 * `pi-blender` — headless Blender (WebAssembly) for pi agents.
 *
 *   ensure [--json] [--only blender|sculta|jolteon|all]   provision (blender: JSPI probe first)
 *   status [--json]               cache + JSPI + companions + nativeBlender; never downloads
 *   mcp [--root <dir>]            stdio MCP server (blender-wasm)
 *   mcp --register [--root <dir>] opt-in registration in <cwd>/.pi/mcp.json
 *   sculta|jolteon <args…>        provision, then run the tool's CLI with args unchanged, stdio inherited
 *   render <in.glb> -o <out.png>  one-shot render through the render module (unconfined paths)
 *   craft <skill> <script> [-- …] run one shipped craft script (paths confined to the current directory)
 *
 * Exit codes: 0 ok / `--help`; 1 usage, invalid arguments or registration failure; 69 provisioning, JSPI or
 * backend-unavailable failure; 70 render failed / timed out; passthroughs: the child's code or 128 + signo.
 * Launched by `bin/pi-blender` with an IPC channel: on `disconnect` (launcher or an ancestor died) the
 * server kills its Blender host and exits.
 *
 * See change: add-blender-wasm-mcp (design D7, task 5.1).
 * See change: add-sculta-modelling (tasks 5.1–5.3; design D4 passthrough disconnect, D5 exit 69).
 * See change: port-blender-craft-skills (`craft`).
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import { killProcess } from "@blackbelt-technology/pi-dashboard-shared/platform/process.js";
import type { CompanionPin, CompanionRuntime } from "../companion/pin.js";
import { type CompanionDeps, prepareCompanionLaunch, repairCompanion } from "../companion/provision.js";
import { type CraftCliDeps, craftCommand } from "../craft/cli.js";
import { ToolError } from "../errors.js";
import { type ProbeResult, probeJspi } from "../host/probe.js";
import { defaultSupervisorDeps, Supervisor } from "../host/supervisor.js";
import { JOLTEON_PIN } from "../jolteon/pin.js";
import { ChildRegistry } from "../mcp/children.js";
import { runServer, type ServerDeps } from "../mcp/server.js";
import { resolveLimits, resolveRoot } from "../mcp/workspace.js";
import { registerMcp } from "../mcp-register.js";
import { type ProvisionDeps, type ProvisionResult, provision } from "../provision.js";
import { type DiscoveryFs, defaultDiscoveryFs, discoverBlender } from "../render/blender-native.js";
import { defaultRenderDeps, RenderCancelled, type RenderDeps, renderFile } from "../render/render.js";
import { prepareRender } from "../render/tool.js";
import { type CacheStatus, cacheStatus, companionStatus, failureReport, provisionReport } from "../report.js";
import { SCULTA_PIN } from "../sculta/pin.js";
import type { ScultaSession } from "../sculta/session.js";

export const USAGE = `usage: pi-blender <command> [options]

commands:
  ensure [--json] [--only blender|sculta|jolteon|all]
                                 provision runtimes (default blender: probe JSPI, then download and verify)
  status [--json]                report the caches, companions, native Blender and JSPI (never downloads)
  mcp [--root <dir>]             run the blender-wasm stdio MCP server (root: default the current directory)
  mcp --register [--root <dir>]  add a "blender-wasm" entry to <cwd>/.pi/mcp.json (opt-in)
  sculta <args…>                 run the Sculta CLI (provisioned on first use); args go to sculta unchanged
  jolteon <args…>                run the Jolteon CLI (provisioned on first use); args go to jolteon unchanged
  render <input.glb> -o <out.png> [--final] [--backend jolteon|blender] [--width N] [--height N]
         [--samples N] [--env <preset>] [--ev <stops>] [--timeout <sec>] [--json]
                                 render a self-contained GLB to PNG (paths relative to the current directory)
  craft <skill> <script> [--backend wasm|native] [--input FILE]... [--out-dir DIR] [--reset]
        [--timeout SEC] [--json] [-- script args]
                                 run one craft-skill script (default backend wasm; files go to blender-out/);
                                 "-- --help" prints the script's own arguments

Exit codes: 0 ok, 1 usage / invalid arguments, 69 provisioning or backend unavailable, 70 render or script failed.
The Blender runtime needs Node 24 or newer (WebAssembly JSPI); it (~175 MB) is fetched on first use.
`;

export interface CliDeps {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  probe: () => Promise<ProbeResult>;
  provision: () => Promise<ProvisionResult>;
  cacheStatus: () => CacheStatus;
  register: (opts: { root?: string }) => number;
  runMcp: (opts: { root?: string }) => Promise<number>;
  /** Environment for companions, render and native-Blender discovery. */
  env: NodeJS.ProcessEnv;
  cwd: () => string;
  scultaPin: CompanionPin;
  jolteonPin: CompanionPin;
  /** Companion provisioning overrides (fetch, homedir, platform/arch, …); `env` comes from `env`. */
  companion: Partial<CompanionDeps>;
  /** Passthrough child spawn (non-detached, `stdio: "inherit"`). */
  spawn: typeof spawn;
  /** Terminate a passthrough child (shared `killProcess`). */
  kill: (pid: number) => Promise<unknown>;
  /** Run `fn` on SIGINT / SIGTERM / IPC `disconnect`; returns the unregister function. */
  onTerminate: (fn: () => void) => () => void;
  /** Render-module overrides for `render`. */
  render: Partial<RenderDeps>;
  /** WASM session of `craft`, and the runner itself (tests). */
  craftSupervisor: CraftCliDeps["supervisor"];
  startCraft?: CraftCliDeps["start"];
  /** Native-Blender discovery for `status` (never runs Blender). */
  discovery: DiscoveryFs;
}

function onTerminateDefault(fn: () => void): () => void {
  const sigs = ["SIGINT", "SIGTERM"] as const;
  for (const s of sigs) process.on(s, fn);
  const ipc = process.connected;
  if (ipc) process.on("disconnect", fn);
  return () => {
    for (const s of sigs) process.off(s, fn);
    if (ipc) process.off("disconnect", fn);
  };
}

export function defaultCliDeps(provisionDeps: Partial<ProvisionDeps> = {}): CliDeps {
  return {
    stdout: (t) => process.stdout.write(t),
    stderr: (t) => process.stderr.write(t),
    probe: () => probeJspi(),
    provision: () => provision(provisionDeps),
    cacheStatus: () => cacheStatus(provisionDeps),
    register: (opts) => registerMcp({ root: opts.root }),
    runMcp: (opts) => runMcpServer(opts.root),
    env: process.env,
    cwd: () => process.cwd(),
    scultaPin: SCULTA_PIN,
    jolteonPin: JOLTEON_PIN,
    companion: {},
    spawn,
    kill: (pid) => killProcess(pid),
    onTerminate: onTerminateDefault,
    render: {},
    craftSupervisor: () => new Supervisor(defaultSupervisorDeps()),
    discovery: defaultDiscoveryFs,
  };
}

/** Bound on `supervisor.shutdown()` in the SIGINT/SIGTERM/disconnect path (design D4). */
const SIGNAL_SHUTDOWN_BOUND_MS = 2000;

const JSPI_HINT = (node: string): string => `the Blender WebAssembly runtime needs JSPI, which Node ${node} does not provide; use Node 24 or newer`;

const ENSURE_TARGETS = ["blender", "sculta", "jolteon", "all"] as const;
type EnsureTarget = (typeof ENSURE_TARGETS)[number];

function parseEnsureArgs(args: string[]): { json: boolean; only: EnsureTarget; error?: string } {
  let json = false;
  let only: string = "blender";
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--json") json = true;
    else if (a === "--only") only = args[++i] ?? "";
    else if (a.startsWith("--only=")) only = a.slice("--only=".length);
    else return { json, only: "blender", error: `unknown option for ensure: ${a}` };
  }
  if (!(ENSURE_TARGETS as readonly string[]).includes(only)) return { json, only: "blender", error: `--only must be one of ${ENSURE_TARGETS.join(", ")}` };
  return { json, only: only as EnsureTarget };
}

function companionDeps(deps: CliDeps): Partial<CompanionDeps> {
  return { env: deps.env, ...deps.companion };
}

function pinOf(runtime: CompanionRuntime, deps: CliDeps): CompanionPin {
  return runtime === "sculta" ? deps.scultaPin : deps.jolteonPin;
}

/** Provision one companion; the JSON entry plus whether it is ready. */
async function ensureCompanion(runtime: CompanionRuntime, deps: CliDeps): Promise<{ ok: boolean; entry: Record<string, unknown> }> {
  try {
    const outcome = await prepareCompanionLaunch(pinOf(runtime, deps), undefined, companionDeps(deps));
    if (outcome.kind === "unsupported-platform") {
      const env = runtime === "sculta" ? "SCULTA_BIN" : "JOLTEON_BIN";
      return { ok: false, entry: { code: "unsupported-platform", message: `${runtime} ${outcome.version} has no build for ${outcome.platformKey}; set ${env}`, version: outcome.version } };
    }
    const { launch: _launch, ...report } = outcome;
    return { ok: true, entry: report };
  } catch (e) {
    return { ok: false, entry: { ...failureReport(e) } };
  }
}

/** The Blender runtime as an `ensure --only all` entry (JSPI gate first). */
async function ensureBlenderEntry(deps: CliDeps): Promise<{ ok: boolean; entry: Record<string, unknown> }> {
  const probe = await deps.probe();
  if (probe.mode === "unavailable") return { ok: false, entry: { code: "jspi-unavailable", message: JSPI_HINT(probe.node), jspi: "unavailable", node: probe.node } };
  try {
    return { ok: true, entry: { ...provisionReport(await deps.provision(), probe.mode) } };
  } catch (e) {
    return { ok: false, entry: { ...failureReport(e), jspi: probe.mode } };
  }
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one report per selected runtime (blender JSPI gate, sculta, jolteon) with per-runtime failure mapping.
async function ensureKeyed(only: Exclude<EnsureTarget, "blender">, json: boolean, deps: CliDeps): Promise<number> {
  const runtimes = only === "all" ? (["sculta", "jolteon", "blender"] as const) : ([only] as const);
  const out: Record<string, Record<string, unknown>> = {};
  let ok = true;
  for (const r of runtimes) {
    const res = r === "blender" ? await ensureBlenderEntry(deps) : await ensureCompanion(r, deps);
    out[r] = res.entry;
    ok &&= res.ok;
    if (res.ok) {
      if (!json) deps.stdout(`${r} ${String(res.entry.version)} ready (${String(res.entry.source)}${res.entry.flavour ? `, ${String(res.entry.flavour)}` : ""}) at ${String(res.entry.dir)}, licence ${String(res.entry.licence)}\n`);
    } else deps.stderr(`pi-blender: ${r}: ${String(res.entry.code)}: ${String(res.entry.message)}\n`);
  }
  if (json) deps.stdout(`${JSON.stringify(out)}\n`);
  return ok ? 0 : 69;
}

async function ensure(args: string[], deps: CliDeps): Promise<number> {
  const parsed = parseEnsureArgs(args);
  if (parsed.error) {
    deps.stderr(`pi-blender: ${parsed.error}\n${USAGE}`);
    return 1;
  }
  const { json, only } = parsed;
  if (only !== "blender") return ensureKeyed(only, json, deps);
  const probe = await deps.probe();
  if (probe.mode === "unavailable") {
    const message = JSPI_HINT(probe.node);
    deps.stdout(json ? `${JSON.stringify({ code: "jspi-unavailable", message, jspi: "unavailable", node: probe.node })}\n` : "");
    deps.stderr(`pi-blender: ${message}\n`);
    return 69;
  }
  try {
    const report = provisionReport(await deps.provision(), probe.mode);
    deps.stdout(json ? `${JSON.stringify(report)}\n` : `runtime ${report.version} ready (${report.source}) at ${report.dir}\n  ${(report.bytes / 1e6).toFixed(0)} MB, licence ${report.licence}, JSPI ${report.jspi}\n`);
    return 0;
  } catch (e) {
    const f = failureReport(e);
    deps.stdout(json ? `${JSON.stringify({ ...f, jspi: probe.mode })}\n` : "");
    deps.stderr(`pi-blender: ${f.code}: ${f.message}\n`);
    return 69;
  }
}

async function status(args: string[], deps: CliDeps): Promise<number> {
  const json = args.includes("--json");
  const unknown = args.filter((a) => a !== "--json");
  if (unknown.length) {
    deps.stderr(`pi-blender: unknown option for status: ${unknown[0]}\n`);
    return 1;
  }
  const cache = deps.cacheStatus();
  const probe = await deps.probe();
  const c = deps.companion;
  const host = { env: deps.env, platform: c.platform ?? process.platform, arch: c.arch ?? process.arch, homedir: c.homedir ?? os.homedir };
  const companions = { sculta: companionStatus(deps.scultaPin, host), jolteon: companionStatus(deps.jolteonPin, host) };
  let nativeBlender: string | null;
  try {
    nativeBlender = discoverBlender(deps.env, host.platform, deps.discovery);
  } catch {
    nativeBlender = null;
  }
  if (json) {
    deps.stdout(`${JSON.stringify({ ...cache, jspi: probe.mode, node: probe.node, companions, nativeBlender })}\n`);
    return 0;
  }
  const lines = [
    `pinned runtime: ${cache.pinned.version} — ${cache.pinned.cached ? `cached at ${cache.pinned.dir}` : "not cached"}`,
    `source: ${cache.source}`,
    `cache root: ${cache.root}`,
    `cached versions: ${cache.versions.length ? cache.versions.map((v) => `${v.version} (${(v.bytes / 1e6).toFixed(0)} MB)`).join(", ") : "none"}`,
    `licence: ${cache.licence}`,
    `JSPI: ${probe.mode} (Node ${probe.node})`,
    ...Object.entries(companions).map(
      ([name, st]) =>
        `${name}: ${st.version} ${st.flavour ?? "(no build)"} — ${st.cached ? `cached (${(st.bytes / 1e6).toFixed(1)} MB)` : "not cached"}, source ${st.source}, licence ${st.licence}${st.code ? ` [${st.code}]` : ""}`,
    ),
    `native Blender: ${nativeBlender ?? "not found"}`,
  ];
  deps.stdout(`${lines.join("\n")}\n`);
  return 0;
}

interface McpArgs {
  register: boolean;
  root?: string;
  error?: string;
}

function parseMcpArgs(argv: string[]): McpArgs {
  const out: McpArgs = { register: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--register") out.register = true;
    else if (a === "--root") {
      const v = argv[++i];
      if (!v || v.startsWith("--")) return { ...out, error: "--root needs a directory" };
      out.root = v;
    } else if (a.startsWith("--root=")) {
      out.root = a.slice("--root=".length);
      if (!out.root) return { ...out, error: "--root needs a directory" };
    } else return { ...out, error: `unknown option for mcp: ${a}` };
  }
  return out;
}

/** The real server: confined root, supervisor, stdio. Exits 1 (via the returned code) on a bad root. */
export async function runMcpServer(rootArg: string | undefined, over: Partial<Pick<ServerDeps, "supervisor" | "render" | "sculta">> = {}): Promise<number> {
  let root: string;
  try {
    root = resolveRoot(process.cwd(), rootArg);
  } catch (e) {
    process.stderr.write(`pi-blender: ${(e as Error).message}\n`);
    return 1;
  }
  const supervisor = over.supervisor ?? new Supervisor(defaultSupervisorDeps());
  const version = readPackageVersion();
  // Sculta child and renderer trees: killed at once before the Blender session (design D4), whose
  // shutdown is bounded at 2 s.
  const children = new ChildRegistry();
  let sculta: ScultaSession | undefined;
  const done = (): void => {
    children.close();
    void children
      .killAll()
      // Sculta shutdown also removes its staging dir (as the stdin-EOF path does); bounded with the supervisor.
      .then(() => Promise.race([Promise.allSettled([sculta?.shutdown(), supervisor.shutdown()]), new Promise<void>((r) => setTimeout(r, SIGNAL_SHUTDOWN_BOUND_MS).unref())]))
      .finally(() => process.exit(0));
  };
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.on(sig, done);
  // The launcher (or an ancestor) died: the Blender host must not outlive it.
  if (process.connected) process.on("disconnect", done);
  return runServer({
    stdin: process.stdin,
    stdout: process.stdout,
    stderr: (t) => process.stderr.write(t),
    root,
    limits: resolveLimits(process.env),
    supervisor,
    version,
    children,
    onSculta: (s) => {
      sculta = s;
    },
    ...(over.render ? { render: over.render } : {}),
    ...(over.sculta ? { sculta: over.sculta } : {}),
  });
}

/** Package version: `../package.json` from the bundled `dist/`, `../../package.json` from `src/bin/`. */
function readPackageVersion(): string {
  for (const rel of ["../package.json", "../../package.json"]) {
    try {
      const pkg = JSON.parse(fs.readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8")) as { name?: unknown; version?: unknown };
      if (typeof pkg.version === "string" && pkg.name === "@blackbelt-technology/pi-dashboard-blender") return pkg.version;
    } catch {
      /* try the next location */
    }
  }
  return "0.0.0";
}

/** `pi-blender sculta|jolteon <args…>`: provision, then run the tool with args unchanged and stdio inherited. */
async function passthrough(runtime: CompanionRuntime, args: string[], deps: CliDeps): Promise<number> {
  let outcome: Awaited<ReturnType<typeof prepareCompanionLaunch>>;
  try {
    outcome = await prepareCompanionLaunch(pinOf(runtime, deps), undefined, companionDeps(deps));
  } catch (e) {
    const f = failureReport(e);
    deps.stderr(`pi-blender: ${f.code}: ${f.message}\n`);
    return 69;
  }
  if (outcome.kind === "unsupported-platform") {
    const env = runtime === "sculta" ? "SCULTA_BIN" : "JOLTEON_BIN";
    deps.stderr(`pi-blender: render-backend-unavailable: ${runtime} ${outcome.version} has no build for ${outcome.platformKey}; set ${env} to a local ${runtime} executable\n`);
    return 69;
  }
  const launch = outcome.launch[runtime];
  if (!launch) {
    deps.stderr(`pi-blender: provision-failed: the ${runtime} runtime in ${outcome.dir} has no ${runtime} executable\n`);
    return 69;
  }
  // A cached runtime that fails to start is re-hashed and removed when damaged (as Sculta / render do).
  const startFailed = async (e: Error): Promise<number> => {
    deps.stderr(`pi-blender: ${runtime} failed to start: ${e.message}\n`);
    await repairCompanion(outcome, companionDeps(deps)).catch(() => false);
    return 69;
  };
  let child: ReturnType<CliDeps["spawn"]>;
  try {
    child = deps.spawn(launch.command, [...launch.args, ...args], { stdio: "inherit", shell: false, detached: false, env: deps.env });
  } catch (e) {
    return startFailed(e as Error);
  }
  // Design D4: the child must not outlive the launcher (signal, or the bin launcher's IPC disconnect).
  const unregister = deps.onTerminate(() => {
    if (child.pid !== undefined) void deps.kill(child.pid).catch(() => undefined);
  });
  try {
    return await new Promise<number>((resolve) => {
      child.once("error", (e: Error) => resolve(startFailed(e)));
      child.once("close", (code: number | null, signal: NodeJS.Signals | null) => {
        resolve(code ?? 128 + ((signal && os.constants.signals[signal]) || 0));
      });
    });
  } finally {
    unregister();
  }
}

const RENDER_VALUE_OPTS: Record<string, string> = {
  "-o": "out",
  "--out": "out",
  "--backend": "backend",
  "--width": "width",
  "--height": "height",
  "--samples": "samples",
  "--env": "env",
  "--ev": "ev",
  "--timeout": "timeoutSec",
};
const RENDER_NUMERIC = new Set(["width", "height", "samples", "ev", "timeoutSec"]);

interface RenderCliArgs {
  input?: string;
  json: boolean;
  help: boolean;
  values: Record<string, string>;
  final: boolean;
  error?: string;
}

/** Each value option takes the next token (so `--ev -2` works) or `--opt=value`. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: flat option table walk; `--k v` and `--k=v` forms, flags and one positional.
function parseRenderArgs(args: string[]): RenderCliArgs {
  const r: RenderCliArgs = { json: false, help: false, values: {}, final: false };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const eq = a.indexOf("=");
    const flag = a.startsWith("--") && eq > 0 ? a.slice(0, eq) : a;
    if (a === "--json") r.json = true;
    else if (a === "--final") r.final = true;
    else if (a === "--help" || a === "-h") r.help = true;
    else if (flag in RENDER_VALUE_OPTS) {
      const v = flag !== a ? a.slice(eq + 1) : args[++i];
      if (v === undefined) return { ...r, error: `${flag} needs a value` };
      r.values[RENDER_VALUE_OPTS[flag]] = v;
    } else if (a.startsWith("-") && a !== "-") return { ...r, error: `unknown option for render: ${a}` };
    else if (r.input === undefined) r.input = a;
    else return { ...r, error: `unexpected argument: ${a}` };
  }
  return r;
}

/** CLI exit code of a render-module failure code (blender-cli-entrypoint "Render CLI"). */
function renderExit(code: string): number {
  if (code === "invalid-arguments" || code === "input-not-found" || code === "unsupported-format") return 1;
  if (code === "render-backend-unavailable" || code === "provision-failed") return 69;
  return 70;
}

/** Write `png` to `out` via a temp sibling + rename: a failure leaves an existing `out` untouched, no temp left. */
function writeAtomic(out: string, png: Uint8Array): void {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const tmpFile = path.join(path.dirname(out), `.${path.basename(out)}.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.writeFileSync(tmpFile, png);
    fs.renameSync(tmpFile, out);
  } catch (e) {
    fs.rmSync(tmpFile, { force: true });
    throw new ToolError("render-failed", `could not write ${out}: ${(e as Error).message}`);
  }
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: argument parsing, domain checks, render, one report per outcome.
async function renderCmd(args: string[], deps: CliDeps): Promise<number> {
  const a = parseRenderArgs(args);
  if (a.help) {
    deps.stderr(USAGE);
    return 0;
  }
  const fail = (code: string, message: string, usage = false): number => {
    if (a.json) deps.stdout(`${JSON.stringify({ code, message })}\n`);
    deps.stderr(`pi-blender: ${code}: ${message}\n${usage ? USAGE : ""}`);
    return renderExit(code);
  };
  if (a.error) return fail("invalid-arguments", a.error, true);
  // An empty `-o ""` / `--out=` would resolve to cwd: a usage error like a missing one.
  if (!a.input || !a.values.out) return fail("invalid-arguments", "render needs <input.glb> and -o <out.png>", true);
  const outAbs = path.resolve(deps.cwd(), a.values.out);
  const inAbs = path.resolve(deps.cwd(), a.input);
  // Domain checks: the MCP tool's `prepareRender` (its `out` stands in for the unconfined CLI path).
  const raw: Record<string, unknown> = { out: path.basename(outAbs) || "out" };
  if (a.final) raw.mode = "final";
  for (const [k, v] of Object.entries(a.values)) {
    if (k === "out") continue;
    raw[k] = RENDER_NUMERIC.has(k) && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : v;
  }
  let p: ReturnType<typeof prepareRender>;
  try {
    p = prepareRender(raw);
  } catch (e) {
    if (e instanceof ToolError) return fail(e.code, e.message.replace(/"timeoutSec"/, "--timeout"));
    throw e;
  }
  const limits = resolveLimits(deps.env);
  const c = deps.companion;
  const renderDeps = defaultRenderDeps(deps.env, {
    platform: c.platform ?? process.platform,
    jolteonPin: deps.jolteonPin,
    companion: companionDeps(deps),
    ...deps.render,
  });
  const abort = new AbortController();
  const unregister = deps.onTerminate(() => abort.abort());
  try {
    const { out: _out, input: _input, timeoutSec, ...params } = p;
    const res = await renderFile(
      { ...params, input: inAbs, inputLabel: a.input, timeoutSec, inputLimit: limits.inputBytes, outputLimit: limits.outputBytes, signal: abort.signal, write: (png) => writeAtomic(outAbs, png) },
      renderDeps,
    );
    const report = { backend: res.backend, mode: p.mode, width: p.width, height: p.height, out: outAbs, bytes: res.bytes, durationMs: res.durationMs };
    deps.stdout(a.json ? `${JSON.stringify(report)}\n` : `rendered ${outAbs} (${res.backend}, ${p.mode}, ${p.width}x${p.height}, ${res.bytes} bytes, ${res.durationMs} ms)\n`);
    return 0;
  } catch (e) {
    if (e instanceof RenderCancelled) return fail("cancelled", "the render was interrupted; the renderer was stopped");
    if (e instanceof ToolError) return fail(e.code, e.message);
    return fail("render-failed", (e as Error).message);
  } finally {
    unregister();
  }
}

export async function main(argv: string[], partial: Partial<CliDeps> = {}): Promise<number> {
  const deps: CliDeps = { ...defaultCliDeps(), ...partial };
  const [cmd, ...rest] = argv;
  if (cmd === "--help" || cmd === "-h") {
    deps.stderr(USAGE);
    return 0;
  }
  switch (cmd) {
    case "ensure":
      return ensure(rest, deps);
    case "status":
      return status(rest, deps);
    case "sculta":
    case "jolteon":
      return passthrough(cmd, rest, deps);
    case "render":
      return renderCmd(rest, deps);
    case "craft":
      return craftCommand(rest, {
        stdout: deps.stdout,
        stderr: deps.stderr,
        env: deps.env,
        cwd: deps.cwd,
        usage: USAGE,
        supervisor: deps.craftSupervisor,
        render: defaultRenderDeps(deps.env, { discovery: deps.discovery, ...deps.render }),
        onTerminate: deps.onTerminate,
        start: deps.startCraft,
      });
    case "mcp": {
      if (rest.includes("--help") || rest.includes("-h")) {
        deps.stderr(USAGE);
        return 0;
      }
      const parsed = parseMcpArgs(rest);
      if (parsed.error) {
        deps.stderr(`pi-blender: ${parsed.error}\n`);
        return 1;
      }
      return parsed.register ? deps.register({ root: parsed.root }) : deps.runMcp({ root: parsed.root });
    }
    default:
      deps.stderr(USAGE);
      return 1;
  }
}

/** True when this module is the process entry (direct run, bin symlink, or tsx). */
function isEntry(): boolean {
  try {
    const entry = process.argv[1];
    return !!entry && fs.realpathSync(entry) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (e) => {
      process.stderr.write(`pi-blender: ${(e as Error).message}\n`);
      process.exit(1);
    },
  );
}
