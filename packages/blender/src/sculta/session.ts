/**
 * The one Sculta MCP child of a `blender-wasm` server (design D1): an in-process MCP *client* of
 * `sculta-mcp`.
 *
 * - Lazy: provisioned (`prepareCompanionLaunch`, which also verifies native executables once per process)
 *   and spawned on the first Sculta call. Native: `<cache>/sculta-mcp`; WASM: `process.execPath
 *   <cache>/bin/sculta-mcp.mjs`. argv `--root <root> --root <staging>`, `cwd = <root>`, env without
 *   `SCULTA_MCP_ROOT`, `detached` on POSIX (own process group), through `platform/exec.ts`.
 * - Protocol: `initialize` → `notifications/initialized`, then one `tools/call` at a time (the server gate
 *   serialises calls). Non-JSON child stdout goes to stderr; child stderr is forwarded to stderr.
 * - Start failure (spawn error, exit or no `initialize` reply) → `provision-failed` + `repairCompanion()`.
 * - Loss (crash, timeout, cancel, idle stop) sets the Sculta reset flag, which only Sculta results read
 *   (`takeReset()`); the Blender flag lives in the Supervisor.
 * - Idle stop after `BLENDER_WASM_IDLE_SEC` (default 600) without a Sculta call, on its own timer.
 * - Every kill goes through `platform/process.ts` (`killNow` = `killProcess(pid, {timeoutMs: 0})`); the
 *   child pid is tracked in the server's `ChildRegistry` for teardown.
 *
 * See change: add-sculta-modelling (design D1, D4, task 2.4).
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as readline from "node:readline";
import { type ChildProcess, spawn } from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import type { CompanionPin } from "../companion/pin.js";
import { type CompanionDeps, type CompanionReport, prepareCompanionLaunch, repairCompanion } from "../companion/provision.js";
import { ToolError } from "../errors.js";
import { DEFAULT_IDLE_SEC } from "../host/supervisor.js";
import { ChildRegistry, type KillFn, killNow } from "../mcp/children.js";
import { SCULTA_PIN } from "./pin.js";

export const SCULTA_INIT_TIMEOUT_MS = 60_000;
const STDERR_LINES = 20;
const EXIT_WAIT_MS = 2000;

export interface ScultaSessionDeps {
  root: string;
  pin: CompanionPin;
  /** Companion provisioning deps (fetch, env with `SCULTA_BIN` / `SCULTA_FLAVOR` / `SCULTA_HOME`, …). */
  companion: Partial<CompanionDeps>;
  /** Base environment of the child (`SCULTA_MCP_ROOT` is always removed). */
  env: NodeJS.ProcessEnv;
  stderr(text: string): void;
  registry: ChildRegistry;
  kill: KillFn;
  idleMs: number;
  initTimeoutMs: number;
  platform: NodeJS.Platform;
  now(): number;
}

export function defaultScultaDeps(root: string, env: NodeJS.ProcessEnv = process.env, over: Partial<ScultaSessionDeps> = {}): ScultaSessionDeps {
  const idleSec = Number.parseInt(env.BLENDER_WASM_IDLE_SEC ?? "", 10);
  const stderr = over.stderr ?? ((t: string) => void process.stderr.write(t));
  return {
    root,
    pin: SCULTA_PIN,
    companion: { env, log: (line: string) => stderr(`${line}\n`) },
    env,
    stderr,
    registry: new ChildRegistry(),
    kill: killNow,
    idleMs: (Number.isFinite(idleSec) && idleSec > 0 ? idleSec : DEFAULT_IDLE_SEC) * 1000,
    initTimeoutMs: SCULTA_INIT_TIMEOUT_MS,
    platform: process.platform,
    now: () => Date.now(),
    ...over,
  };
}

/** What one child `tools/call` produced. */
export type ScultaSettled =
  | { kind: "result"; result: { content?: unknown; isError?: unknown } }
  | { kind: "rpc-error"; message: string }
  | { kind: "exit" }
  | { kind: "timeout" }
  | { kind: "cancel" };

interface Live {
  proc: ChildProcess;
  pid: number;
  pending: Map<number, (msg: { result?: unknown; error?: { message?: unknown } }) => void>;
  exited: Promise<void>;
  hasExited: boolean;
  unregister: () => void;
}

export class ScultaSession {
  private readonly deps: ScultaSessionDeps;
  private child: Live | undefined;
  private live = false;
  private lost = false;
  private starting: Promise<void> | undefined;
  private busy = false;
  private stopped = false;
  private idleTimer: ReturnType<typeof setTimeout> | undefined;
  private stagingDir: string | undefined;
  private nextId = 0;
  private stderrTail: string[] = [];

  constructor(deps: ScultaSessionDeps) {
    this.deps = deps;
  }

  get root(): string {
    return this.deps.root;
  }

  /** Pid of the live child (test seam). */
  get pid(): number | undefined {
    return this.live ? this.child?.pid : undefined;
  }

  /** Consume the Sculta reset flag (true once after the session was lost). */
  takeReset(): boolean {
    const r = this.lost;
    this.lost = false;
    return r;
  }

  isLive(): boolean {
    return this.child !== undefined && this.live;
  }

  /** The private staging directory (realpath, outside the root), created on first use. */
  staging(): string {
    if (!this.stagingDir) this.stagingDir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "pi-sculta-staging-")));
    return this.stagingDir;
  }

  /** Empty the staging directory (after every call). */
  clearStaging(): void {
    if (!this.stagingDir) return;
    for (const e of fs.readdirSync(this.stagingDir)) fs.rmSync(path.join(this.stagingDir, e), { recursive: true, force: true });
  }

  /** Provision + spawn + `initialize` (shared by concurrent callers). Never counted in a call's timeout. */
  async ensure(): Promise<void> {
    if (this.stopped) throw new ToolError("session-crashed", "server is shutting down");
    if (this.isLive()) return;
    this.starting ??= this.start().finally(() => {
      this.starting = undefined;
    });
    await this.starting;
  }

  /** Mark a call in progress (no idle stop while busy). */
  begin(): void {
    this.busy = true;
    this.clearIdle();
  }

  end(): void {
    this.busy = false;
    this.armIdle();
  }

  /** One `tools/call` on the live child. `onAbort` receives the function that cancels the wait. */
  call(tool: string, args: Record<string, unknown>, timeoutMs: number, onAbort: (abort: () => void) => void): Promise<ScultaSettled> {
    const c = this.child;
    if (!c || !this.live) return Promise.resolve({ kind: "exit" });
    const id = ++this.nextId;
    return new Promise<ScultaSettled>((resolve) => {
      const onExit = (): void => done({ kind: "exit" });
      const done = (s: ScultaSettled): void => {
        clearTimeout(timer);
        c.pending.delete(id);
        c.proc.off("exit", onExit);
        resolve(s);
      };
      const timer = setTimeout(() => done({ kind: "timeout" }), timeoutMs);
      c.pending.set(id, (msg) => {
        if (msg.error !== undefined) {
          const m = msg.error?.message;
          done({ kind: "rpc-error", message: typeof m === "string" ? m : JSON.stringify(msg.error) });
        } else done({ kind: "result", result: (msg.result ?? {}) as { content?: unknown; isError?: unknown } });
      });
      c.proc.once("exit", onExit);
      onAbort(() => done({ kind: "cancel" }));
      if (c.hasExited) {
        done({ kind: "exit" });
        return;
      }
      this.write(c, { jsonrpc: "2.0", id, method: "tools/call", params: { name: tool, arguments: args } });
    });
  }

  /** Last child stderr lines, for `session-crashed` diagnostics. */
  lastLines(): string {
    return this.stderrTail.length ? this.stderrTail.join("\n") : "(no diagnostic output)";
  }

  /** End the child now (timeout, cancel, idle); a live session counts as lost. */
  async kill(): Promise<void> {
    const c = this.child;
    if (!c) return;
    this.child = undefined;
    if (this.live) this.lost = true;
    this.live = false;
    this.clearIdle();
    await this.terminate(c);
  }

  /** Kill the child, remove the staging dir and refuse further starts. */
  async shutdown(): Promise<void> {
    this.stopped = true;
    this.clearIdle();
    const c = this.child;
    this.child = undefined;
    this.live = false;
    if (c) await this.terminate(c);
    if (this.stagingDir) fs.rmSync(this.stagingDir, { recursive: true, force: true });
    this.stagingDir = undefined;
  }

  // ── start ────────────────────────────────────────────────────────────────

  private async start(): Promise<void> {
    let report: CompanionReport;
    try {
      const outcome = await prepareCompanionLaunch(this.deps.pin, undefined, this.deps.companion);
      if (outcome.kind === "unsupported-platform") {
        throw new ToolError("provision-failed", `unsupported-platform: Sculta ${outcome.version} has no build for ${outcome.platformKey}`);
      }
      report = outcome;
    } catch (e) {
      if (e instanceof ToolError) throw e;
      const code = (e as { code?: unknown }).code;
      throw new ToolError("provision-failed", `${typeof code === "string" ? `${code}: ` : ""}${(e as Error).message}`);
    }
    if (this.stopped) throw new ToolError("session-crashed", "server is shutting down");
    const launch = report.launch["sculta-mcp"];
    if (!launch) throw new ToolError("provision-failed", `the Sculta runtime in ${report.dir} has no sculta-mcp entry`);

    const failure = await this.spawnAndInitialize(launch.command, launch.args);
    if (failure === undefined) return;
    if (report.source !== "override") await repairCompanion(report, this.deps.companion).catch(() => false);
    throw new ToolError("provision-failed", `Sculta did not start: ${failure}\n${this.lastLines()}`);
  }

  /** Spawn and handshake; `undefined` on success, else the reason. */
  private async spawnAndInitialize(command: string, baseArgs: string[]): Promise<string | undefined> {
    const env: NodeJS.ProcessEnv = { ...this.deps.env };
    for (const k of Object.keys(env)) if (k.toUpperCase() === "SCULTA_MCP_ROOT") delete env[k];
    this.stderrTail = [];
    let proc: ChildProcess;
    try {
      proc = spawn(command, [...baseArgs, "--root", this.deps.root, "--root", this.staging()], {
        cwd: this.deps.root,
        env,
        stdio: ["pipe", "pipe", "pipe"],
        detached: this.deps.platform !== "win32",
        shell: false,
      });
    } catch (e) {
      return (e as Error).message;
    }
    let spawnError: Error | undefined;
    const c: Live = {
      proc,
      pid: proc.pid ?? -1,
      pending: new Map(),
      hasExited: false,
      exited: new Promise<void>((r) => proc.once("exit", () => r())),
      unregister: this.deps.registry.register(proc.pid),
    };
    proc.once("exit", () => {
      c.hasExited = true;
      c.unregister();
      if (this.child !== c) return;
      this.child = undefined;
      if (this.live) this.lost = true;
      this.live = false;
      this.clearIdle();
    });
    proc.on("error", (e) => {
      spawnError = e;
      c.hasExited = true;
    });
    proc.stdin?.on("error", () => undefined);
    proc.stderr?.on("data", (chunk: Buffer | string) => {
      const text = chunk.toString();
      this.deps.stderr(text);
      for (const l of text.split("\n")) if (l.trim()) this.stderrTail.push(l);
      if (this.stderrTail.length > STDERR_LINES) this.stderrTail.splice(0, this.stderrTail.length - STDERR_LINES);
    });
    if (proc.stdout) {
      const rl = readline.createInterface({ input: proc.stdout, crlfDelay: Number.POSITIVE_INFINITY });
      rl.on("line", (line) => this.onLine(c, line));
    }
    this.child = c;
    this.live = false;

    const id = ++this.nextId;
    const reply = await new Promise<"ok" | "exit" | "timeout">((resolve) => {
      const done = (v: "ok" | "exit" | "timeout"): void => {
        clearTimeout(timer);
        c.pending.delete(id);
        proc.off("exit", onExit);
        proc.off("error", onExit);
        resolve(v);
      };
      const onExit = (): void => done("exit");
      const timer = setTimeout(() => done("timeout"), this.deps.initTimeoutMs);
      proc.once("exit", onExit);
      proc.once("error", onExit);
      c.pending.set(id, (msg) => done(msg.error === undefined ? "ok" : "exit"));
      this.write(c, {
        jsonrpc: "2.0",
        id,
        method: "initialize",
        params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "blender-wasm", version: "1" } },
      });
    });
    if (reply === "ok" && this.child === c && !c.hasExited && !this.stopped) {
      this.write(c, { jsonrpc: "2.0", method: "notifications/initialized" });
      this.live = true;
      this.armIdle();
      return undefined;
    }
    if (this.child === c) this.child = undefined;
    await this.terminate(c);
    if (spawnError) return spawnError.message;
    if (this.stopped) return "server is shutting down";
    return reply === "timeout" ? `no initialize reply within ${Math.round(this.deps.initTimeoutMs / 1000)} s` : "the child exited during initialize";
  }

  private onLine(c: Live, line: string): void {
    if (!line.trim()) return;
    let msg: unknown;
    try {
      msg = JSON.parse(line);
    } catch {
      this.deps.stderr(`sculta-mcp: ${line}\n`);
      return;
    }
    if (msg === null || typeof msg !== "object") {
      this.deps.stderr(`sculta-mcp: ${line}\n`);
      return;
    }
    const id = (msg as { id?: unknown }).id;
    if (typeof id === "number") c.pending.get(id)?.(msg as never);
  }

  private write(c: Live, msg: unknown): void {
    if (c.hasExited || !c.proc.stdin?.writable) return;
    c.proc.stdin.write(`${JSON.stringify(msg)}\n`);
  }

  private async terminate(c: Live): Promise<void> {
    c.unregister();
    if (c.pid <= 1 || c.hasExited || c.proc.exitCode !== null || c.proc.signalCode !== null) return;
    await this.deps.kill(c.pid).catch(() => undefined);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      c.exited,
      new Promise<void>((r) => {
        timer = setTimeout(r, EXIT_WAIT_MS);
        timer.unref?.();
      }),
    ]);
    if (timer) clearTimeout(timer);
  }

  // ── idle ─────────────────────────────────────────────────────────────────

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = undefined;
  }

  private armIdle(): void {
    this.clearIdle();
    if (this.stopped || this.busy || !this.isLive()) return;
    this.idleTimer = setTimeout(() => {
      if (this.busy) return;
      void this.kill();
    }, this.deps.idleMs);
    this.idleTimer.unref?.();
  }
}
