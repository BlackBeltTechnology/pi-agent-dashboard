/**
 * `browser` tool — the dashboard's own wrapper around the `agent-browser` CLI,
 * replacing the third-party `npm:pi-agent-browser`.
 *
 * Fixes four defects of the replaced tool: every pi session shared one daemon
 * (now `--session pi-<hash of session id>`), shutdown closed the shared
 * browser (now closes only the own session, never on `reload`, never when
 * relay-attached), arguments were split on whitespace (now quote-aware argv,
 * no shell) and CLI/version drift went unnoticed (now a version floor).
 *
 * `registerBrowserTool` is called from the bridge default export, before the
 * re-entry guard, so subagent children get it too — but the tool itself is
 * registered at `session_start`, and only when no other `browser` tool exists:
 * pi drops a whole extension whose load-time tool name clashes with an earlier
 * one (`resource-loader.js` detectExtensionConflicts), which would take the
 * entire bridge down for anyone who still has `npm:pi-agent-browser`.
 * Opt out with `PI_DASHBOARD_BROWSER_TOOL=off`. Pure helpers live in `browser-cli.ts`.
 *
 * See change: add-dashboard-browser-tool.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, formatSize, truncateHead } from "@earendil-works/pi-coding-agent";
import { Text } from "@earendil-works/pi-tui";
import { Type } from "typebox";
import { splitCommand, UnterminatedQuoteError } from "./browser-args.js";
import {
  buildArgv,
  fileTargetOf,
  fileUrlToPath,
  hintsFor,
  INSTALL_HINT,
  isConnectCommand,
  isStartError,
  judgeVersion,
  mimeFor,
  type ParsedCommand,
  parsePid,
  parseVersion,
  redactTickets,
  sessionName,
} from "./browser-cli.js";

export { BROWSER_CLI_FLOOR, buildArgv, redactTickets, sessionName } from "./browser-cli.js";

const CALL_TIMEOUT_MS = 60_000;
const CLOSE_TIMEOUT_MS = 5_000;
const STATE_KEY = Symbol.for("pi-dashboard.browser-tool");
const SESSION_FILE_EXTS = ["sock", "pid", "version", "stream", "engine"];

export const TOOL_DESCRIPTION = `Browser automation via agent-browser CLI.
Workflow: open URL → snapshot -i (get @refs like @e1) → interact → re-snapshot after page changes.
Commands:
  open <url> - Navigate to URL
  snapshot -i - Interactive elements with @refs (re-snapshot after navigation)
  click <@ref> - Click element
  fill <@ref> <text> - Clear and type
  type <@ref> <text> - Type without clearing
  select <@ref> <value> - Select dropdown
  press <key> - Press key (Enter, Tab, etc.)
  scroll <dir> [px] - Scroll (up/down/left/right)
  get text|url|title [@ref] - Get information
  wait <@ref|ms> - Wait for element or time
  screenshot [--full] - Take screenshot (image returned inline)
  close - Close browser
Any valid agent-browser command works.`;

// ── per-process state (survives `reload`) ───────────────────────────────

interface SessionState {
  used: boolean;
  attached: boolean;
  named: boolean;
}

function stateMap(): Map<string, SessionState> {
  const g = globalThis as unknown as Record<symbol, Map<string, SessionState> | undefined>;
  let m = g[STATE_KEY];
  if (!m) {
    m = new Map();
    g[STATE_KEY] = m;
  }
  return m;
}

function stateFor(name: string): SessionState {
  const m = stateMap();
  let s = m.get(name);
  if (!s) {
    s = { used: false, attached: false, named: false };
    m.set(name, s);
  }
  return s;
}

// ── types ───────────────────────────────────────────────────────────────

export interface BrowserToolDeps {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  homedir?: () => string;
  tmpdir?: () => string;
  fs?: Pick<typeof fs, "existsSync" | "readFileSync" | "unlinkSync" | "mkdtempSync" | "writeFileSync" | "chmodSync">;
  isPidAlive?: (pid: number) => boolean;
  log?: (message: string) => void;
}

interface CliOutcome {
  code: number;
  stdout: string;
  stderr: string;
  killed?: boolean;
  timedOut?: boolean;
  aborted?: boolean;
}

type Part = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

interface ToolResult {
  content: Part[];
  details: Record<string, unknown>;
  isError?: boolean;
}

interface ToolCtx {
  sessionManager?: { getSessionId?: () => string };
  ui?: { notify?: (message: string, level: string) => void };
}

interface Theme {
  fg(color: string, text: string): string;
  bold(text: string): string;
}

interface RenderResult {
  content?: Array<{ text?: string }>;
  details?: Record<string, unknown>;
  isError?: boolean;
}

type Parsed = Extract<ParsedCommand, { ok: true }>;

interface Prepared {
  parsed: Parsed;
  safeCommand: string;
  state: SessionState;
  ownState: SessionState | undefined;
}

// ── small pure helpers ──────────────────────────────────────────────────

const abortedResult = (): CliOutcome => ({ code: 130, stdout: "", stderr: "", aborted: true });

function errorResult(text: string, details: Record<string, unknown> = {}): ToolResult {
  return { content: [{ type: "text", text }], details: { ...details, error: text }, isError: true };
}

/** Resolves with a timed-out / aborted outcome when the call exceeds its budget or the signal fires. */
function createGuard(signal: AbortSignal | undefined, timeout: number): { limit: Promise<CliOutcome>; dispose: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  const limit = new Promise<CliOutcome>((resolve) => {
    timer = setTimeout(() => resolve({ code: 124, stdout: "", stderr: "", timedOut: true }), timeout);
    if (signal) {
      onAbort = () => resolve(abortedResult());
      signal.addEventListener("abort", onAbort, { once: true });
    }
  });
  const dispose = () => {
    if (timer) clearTimeout(timer);
    if (signal && onAbort) signal.removeEventListener("abort", onAbort);
  };
  return { limit, dispose };
}

/** Prepend a one-time warning and append the `[browser session: …]` line. */
function annotate(text: string, warning: string | undefined, session: string | undefined): string {
  let t = warning ? `${warning}\n${text}` : text;
  if (session) t = `${t}${t ? "\n" : ""}[browser session: ${session}]`;
  return t;
}

function trySplit(command: string): { tokens: string[] } | { error: string } {
  try {
    const tokens = splitCommand(command);
    return tokens.length === 0 ? { error: "Empty browser command." } : { tokens };
  } catch (e) {
    return { error: e instanceof UnterminatedQuoteError ? `${e.message}. Close the quote or escape it.` : String(e) };
  }
}

const failText = (r: CliOutcome): string => redactTickets((r.stderr || r.stdout).trim());

type ToolEntry = { name: string };

/** True when some other extension already supplies a `browser` tool (e.g. npm:pi-agent-browser). */
export function hasBrowserTool(tools: ToolEntry[]): boolean {
  return tools.some((t) => t.name === "browser");
}

const CLASH_MESSAGE =
  "Another extension already provides a `browser` tool (npm:pi-agent-browser?), so the dashboard's per-session `browser` tool was not registered. Remove `npm:pi-agent-browser` from `packages` in ~/.pi/agent/settings.json (or `pi remove npm:pi-agent-browser`) and reload to use it.";

// ── rendering ───────────────────────────────────────────────────────────

function snapshotLine(content: string, truncated: unknown, expanded: boolean, theme: Theme): string {
  const refCount = (content.match(/@e\d+/g) || []).length;
  let text = theme.fg("success", `${refCount} interactive elements`);
  if (truncated) text += theme.fg("warning", " (truncated)");
  return expanded ? `${text}\n${theme.fg("dim", content)}` : text;
}

function resultLine(result: RenderResult, expanded: boolean, theme: Theme): string {
  const details = result.details ?? {};
  const content = result.content?.[0]?.text ?? "";
  if (result.isError || details.error) return theme.fg("error", String(details.error || content || "Error"));
  if (details.action === "screenshot") return theme.fg("success", `Screenshot saved: ${details.screenshotPath || "unknown"}`);
  if (details.action === "snapshot") return snapshotLine(content, details.truncated, expanded, theme);
  if (expanded) return theme.fg("dim", content);
  return theme.fg("dim", (content.split("\n")[0] || "(no output)") + (content.includes("\n") ? "…" : ""));
}

function renderBrowserResult(result: RenderResult, opts: { expanded: boolean; isPartial: boolean }, theme: Theme): Text {
  if (opts.isPartial) return new Text(theme.fg("warning", "Running..."), 0, 0);
  return new Text(resultLine(result, opts.expanded, theme), 0, 0);
}

// ── runtime ─────────────────────────────────────────────────────────────

function createRuntime(pi: ExtensionAPI, deps: BrowserToolDeps) {
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  const homedir = deps.homedir ?? os.homedir;
  const tmpdir = deps.tmpdir ?? os.tmpdir;
  const fsx = deps.fs ?? fs;
  const isPidAlive = deps.isPidAlive ?? defaultIsPidAlive;
  const log = deps.log ?? ((m: string) => console.warn(`[browser-tool] ${m}`));

  let cliOk = false;
  let bypassWarning: string | undefined;
  let clashWarned = false;
  let registered = false;
  const repairs = new Map<string, Promise<void>>();

  async function execOnce(argv: string[], signal: AbortSignal | undefined, timeout: number): Promise<CliOutcome> {
    try {
      const r = await pi.exec("agent-browser", argv, { signal, timeout });
      const out: CliOutcome = { code: r.code, stdout: r.stdout ?? "", stderr: r.stderr ?? "", killed: r.killed };
      if (signal?.aborted) out.aborted = true;
      else if (r.killed) out.timedOut = true;
      return out;
    } catch (e) {
      if (signal?.aborted) return abortedResult();
      return { code: 127, stdout: "", stderr: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Run `agent-browser <argv>` bounded by a timeout and the abort signal. */
  function runCli(argv: string[], signal: AbortSignal | undefined, timeout: number): Promise<CliOutcome> {
    if (signal?.aborted) return Promise.resolve(abortedResult());
    const guard = createGuard(signal, timeout);
    return Promise.race([execOnce(argv, signal, timeout), guard.limit]).finally(guard.dispose);
  }

  /** Returns an error result when the CLI is missing/old, else undefined. Caches only a success. */
  async function ensureCli(signal: AbortSignal | undefined): Promise<ToolResult | undefined> {
    if (cliOk) return undefined;
    const probe = await runCli(["--version"], signal, 5_000);
    if (probe.aborted) return errorResult("browser call aborted");
    if (probe.code !== 0 && !parseVersion(probe.stdout)) {
      log(`agent-browser not usable: ${redactTickets(`${probe.stdout}\n${probe.stderr}`.trim()).slice(0, 200)}`);
      return errorResult(`agent-browser is not installed or not on PATH. Install it (this tool never installs it): ${INSTALL_HINT}`);
    }
    const verdict = judgeVersion(probe.stdout || probe.stderr, env.PI_BROWSER_ALLOW_OLD_CLI === "1");
    if (verdict.error) {
      log(verdict.error.split(".")[0] ?? "agent-browser version refused");
      return errorResult(verdict.error);
    }
    bypassWarning = verdict.warning;
    cliOk = true;
    return undefined;
  }

  function cleanStaleFiles(name: string): void {
    const dir = path.join(homedir(), ".agent-browser");
    let raw: string | undefined;
    try {
      raw = fsx.readFileSync(path.join(dir, `${name}.pid`), "utf8") as string;
    } catch {
      raw = undefined;
    }
    const pid = parsePid(raw);
    if (pid !== undefined && isPidAlive(pid)) return;
    for (const ext of SESSION_FILE_EXTS) {
      try {
        fsx.unlinkSync(path.join(dir, `${name}.${ext}`));
      } catch {
        /* absent */
      }
    }
  }

  /** Repair own stale daemon files, then `close` the session. Serialised per name. */
  function repair(name: string, signal: AbortSignal | undefined): Promise<void> {
    const existing = repairs.get(name);
    if (existing) return existing;
    const p = (async () => {
      cleanStaleFiles(name);
      await runCli(["--session", name, "close"], signal, 10_000);
    })().finally(() => {
      repairs.delete(name);
    });
    repairs.set(name, p);
    return p;
  }

  function writeTempFile(content: string, prefix: string): string {
    const dir = fsx.mkdtempSync(path.join(tmpdir(), `pi-browser-${prefix.replace(/[^\w-]/g, "_")}-`)) as string;
    try {
      fsx.chmodSync(dir, 0o700);
    } catch {
      /* best effort */
    }
    const file = path.join(dir, "output.txt");
    fsx.writeFileSync(file, content, { mode: 0o600 });
    return file;
  }

  function earlyRefusal(command: string, signal: AbortSignal | undefined): ToolResult | undefined {
    if (platform === "win32") return errorResult("The browser tool is not supported yet on Windows.", { command });
    if (signal?.aborted) return errorResult("browser call aborted", { command });
    return undefined;
  }

  /** Synchronous pre-flight: platform, abort, split, session rules, missing file:// target. */
  function prepare(command: string, signal: AbortSignal | undefined, ctx: ToolCtx | undefined): { result: ToolResult } | Prepared {
    const early = earlyRefusal(command, signal);
    if (early) return { result: early };
    const safeCommand = redactTickets(command);
    const split = trySplit(command);
    if ("error" in split) return { result: errorResult(split.error, { command: safeCommand }) };
    const parsed = buildArgv(split.tokens, sessionName(ctx?.sessionManager?.getSessionId?.() ?? "unknown-session"));
    if (!parsed.ok) return { result: errorResult(parsed.error, { command: safeCommand }) };
    const ownState = parsed.own ? stateFor(parsed.session) : undefined;
    const state = ownState ?? stateFor(parsed.session);
    const missing = ownState?.attached ? undefined : missingFileTarget(parsed);
    if (missing) {
      return { result: errorResult(`The file target does not exist: ${missing}. Serve just-written files over HTTP with serve_mockup and open that http:// URL instead of file://.`, { command: safeCommand }) };
    }
    return { parsed, safeCommand, state, ownState };
  }

  function missingFileTarget(parsed: Parsed): string | undefined {
    const target = fileTargetOf(parsed);
    if (!target) return undefined;
    const local = fileUrlToPath(target);
    return local !== undefined && fsx.existsSync(local) ? undefined : target;
  }

  /** Decorates a result: bypass warning once, session name on first call / every connect, details. */
  function makeFinisher(prep: Prepared, nameIt: boolean): (r: ToolResult) => ToolResult {
    return (r) => {
      const first = r.content[0];
      if (first?.type === "text") {
        const warning = bypassWarning;
        bypassWarning = undefined;
        first.text = annotate(first.text, warning, nameIt ? prep.parsed.session : undefined);
      }
      r.details = { ...r.details, session: prep.parsed.session, command: prep.safeCommand };
      return r;
    };
  }

  const startFailure = (parsed: Parsed, res: CliOutcome, connect: boolean): ToolResult => {
    const text = failText(res);
    if (connect) {
      return errorResult(`${text}\nThe browser daemon failed to start while connecting. Next step: run any other command first (it repairs the daemon), then call \`browser_connect\` for a fresh URL.`, { exitCode: res.code });
    }
    return errorResult(`${text}\nThe browser daemon could not be started (one repair attempted). Visual check NOT done: do not claim a visual result. Next step for the user: run \`agent-browser doctor\`.`, { exitCode: res.code });
  };

  /** On a daemon start error: repair own session and retry once (never for connect). */
  async function recoverStart(parsed: Parsed, connect: boolean, first: CliOutcome, signal: AbortSignal | undefined): Promise<{ res: CliOutcome; fail?: ToolResult }> {
    if (first.code === 0 || !isStartError(`${first.stderr}\n${first.stdout}`)) return { res: first };
    log(`daemon start error for ${parsed.session}: ${failText(first).slice(0, 200)}`);
    if (connect) return { res: first, fail: startFailure(parsed, first, true) };
    let res = first;
    if (parsed.own) {
      await repair(parsed.session, signal);
      res = await runCli(parsed.argv, signal, CALL_TIMEOUT_MS);
    }
    const stillFailing = res.code !== 0 && isStartError(`${res.stderr}\n${res.stdout}`);
    return stillFailing ? { res, fail: startFailure(parsed, res, false) } : { res };
  }

  const abnormal = (res: CliOutcome): ToolResult | undefined => {
    if (res.aborted) return errorResult("browser call aborted");
    if (res.timedOut) return errorResult(`browser command timed out after ${CALL_TIMEOUT_MS / 1000} s`);
    return undefined;
  };

  function failureResult(parsed: Parsed, res: CliOutcome): ToolResult {
    const hints = hintsFor(parsed, `${res.stderr}\n${res.stdout}`);
    return errorResult([failText(res) || `Command failed with exit code ${res.code}`, ...hints].join("\n"), { exitCode: res.code });
  }

  function screenshotResult(output: string): ToolResult | undefined {
    const m = output.match(/saved to (.+)$/im);
    if (!m) return undefined;
    const screenshotPath = (m[1] as string).trim();
    try {
      const data = (fsx.readFileSync(screenshotPath) as Buffer).toString("base64");
      return {
        content: [
          { type: "text", text: output },
          { type: "image", data, mimeType: mimeFor(screenshotPath) },
        ],
        details: { action: "screenshot", screenshotPath },
      };
    } catch (err) {
      const readError = (err as Error).message;
      return { content: [{ type: "text", text: `${output}\n(could not read screenshot file: ${readError})` }], details: { action: "screenshot", screenshotPath, readError } };
    }
  }

  function textResult(parsed: Parsed, output: string): ToolResult {
    const truncation = truncateHead(output, { maxLines: DEFAULT_MAX_LINES, maxBytes: DEFAULT_MAX_BYTES });
    let text = truncation.content;
    if (truncation.truncated) {
      const tempFile = writeTempFile(output, parsed.verb || "out");
      text += `\n\n[Output truncated: ${truncation.outputLines} of ${truncation.totalLines} lines`;
      text += ` (${formatSize(truncation.outputBytes)} of ${formatSize(truncation.totalBytes)}).`;
      text += ` Full output saved to: ${tempFile}]`;
    }
    const hints = hintsFor(parsed, output);
    const hintText = hints.length ? `\n${hints.join("\n")}` : "";
    return { content: [{ type: "text", text: (text || "(no output)") + hintText }], details: { action: parsed.verb, truncated: truncation.truncated } };
  }

  function successResult(parsed: Parsed, res: CliOutcome): ToolResult {
    const output = redactTickets(res.stdout.trim());
    return (parsed.verb === "screenshot" ? screenshotResult(output) : undefined) ?? textResult(parsed, output);
  }

  async function runPrepared(prep: Prepared, signal: AbortSignal | undefined): Promise<ToolResult> {
    const { parsed, state, ownState } = prep;
    const connect = isConnectCommand(parsed);
    const nameIt = connect || !state.named;
    state.named = true;
    if (ownState) ownState.used = true;
    const finish = makeFinisher(prep, nameIt);

    const first = await runCli(parsed.argv, signal, CALL_TIMEOUT_MS);
    const rec = await recoverStart(parsed, connect, first, signal);
    if (rec.fail) return finish(rec.fail);
    const stop = abnormal(rec.res);
    if (stop) return finish(stop);
    if (rec.res.code !== 0) return finish(failureResult(parsed, rec.res));
    if (connect && ownState) ownState.attached = true;
    return finish(successResult(parsed, rec.res));
  }

  async function execute(params: { command: string }, signal: AbortSignal | undefined, ctx: ToolCtx | undefined): Promise<ToolResult> {
    const prep = prepare(String(params?.command ?? "").trim(), signal, ctx);
    if ("result" in prep) return prep.result;
    const cliError = await ensureCli(signal);
    if (cliError) return { ...cliError, details: { ...cliError.details, command: prep.safeCommand } };
    return runPrepared(prep, signal);
  }

  /** Bounded `close` of the own session; never throws. */
  async function closeWithin(name: string): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        pi.exec("agent-browser", ["--session", name, "close"], { timeout: CLOSE_TIMEOUT_MS }).catch(() => undefined),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, CLOSE_TIMEOUT_MS);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Close only this session's browser. Never on reload, never when unused, never when relay-attached. */
  async function onShutdown(event: { reason?: string } | undefined, ctx: ToolCtx | undefined): Promise<void> {
    try {
      if (event?.reason === "reload") return;
      const id = ctx?.sessionManager?.getSessionId?.();
      if (!id) return;
      const name = sessionName(id);
      const st = stateMap().get(name);
      if (!st?.used || st.attached) return;
      stateMap().delete(name);
      await closeWithin(name);
    } catch {
      /* browser may already be closed */
    }
  }

  /**
   * Register the tool unless another extension already supplies `browser`
   * (then warn once and leave it alone). Runs at session_start: getAllTools()
   * throws while extensions are loading, and a load-time clash would make pi
   * drop the whole bridge extension.
   */
  function onSessionStart(ctx: ToolCtx | undefined, register: () => void): void {
    if (registered) return;
    try {
      if (hasBrowserTool(pi.getAllTools() as ToolEntry[])) {
        warnClash(ctx);
        return;
      }
    } catch {
      /* cannot tell: fall through and register */
    }
    registered = true;
    register();
  }

  function warnClash(ctx: ToolCtx | undefined): void {
    if (clashWarned) return;
    clashWarned = true;
    try {
      ctx?.ui?.notify?.(CLASH_MESSAGE, "warning");
    } catch {
      /* never block session start */
    }
  }

  return { execute, onShutdown, onSessionStart };
}

function defaultIsPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

// ── registration ────────────────────────────────────────────────────────

export function registerBrowserTool(pi: ExtensionAPI, deps: BrowserToolDeps = {}): void {
  if ((deps.env ?? process.env).PI_DASHBOARD_BROWSER_TOOL === "off") return;
  const rt = createRuntime(pi, deps);

  const definition = {
    name: "browser",
    label: "Browser",
    description: TOOL_DESCRIPTION,
    parameters: Type.Object({
      command: Type.String({ description: "agent-browser command (without 'agent-browser' prefix)" }),
    }),
    renderCall: (args: { command?: string }, theme: Theme) =>
      new Text(theme.fg("toolTitle", theme.bold("browser ")) + theme.fg("accent", redactTickets(args.command ?? "")), 0, 0),
    renderResult: renderBrowserResult,
    execute: (_toolCallId: string, params: { command: string }, signal: AbortSignal | undefined, _onUpdate: unknown, ctx: ToolCtx) => rt.execute(params, signal, ctx),
  };

  pi.on("session_shutdown", (event: { reason?: string }, ctx: ToolCtx) => rt.onShutdown(event, ctx));
  pi.on("session_start", (_event: unknown, ctx: ToolCtx) => rt.onSessionStart(ctx, () => pi.registerTool(definition)));
}
