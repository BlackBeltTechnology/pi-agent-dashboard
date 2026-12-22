/**
 * The MCP `render` tool (scene-rendering spec; design D2, D3).
 *
 * Validation (before anything runs; failures consume the Blender reset flag): known keys only; `out`
 * required, confined (`path-outside-root`), `.png` else `unsupported-format`; `input` confined; `backend`
 * jolteon|blender, `mode` preview|final; `width`/`height` 16..4096, `samples` 1..4096, `timeoutSec` 1..600
 * integers; `ev` a finite number in -16..16; `env` a string, checked against `JOLTEON_ENV_PRESETS` only for
 * Jolteon.
 *
 * With `input`: input check (stat vs input limit, self-contained GLB) → provisioning → render → commit.
 * Without: JSPI probe (`jspi-unavailable`) → live pre-check (`invalid-arguments` naming `input`) →
 * provisioning → `handoff` (`requireLive`) → render → commit. Provisioning is outside `timeoutSec`; the
 * budget covers hand-off plus render. `out` is written with `commitOutputs` (all-or-nothing, confined), so
 * a failed / timed-out / cancelled render leaves an existing `out` untouched. Cancel: during provisioning
 * the call is dropped (the download finishes and is cached); during the hand-off the Supervisor call is
 * cancelled (session ended); during the render the renderer tree is killed.
 *
 * See change: add-sculta-modelling (task 3.3).
 */
import * as path from "node:path";
import { ToolError } from "../errors.js";
import type { ToolErrorCode } from "../host/protocol.js";
import type { Cancelled } from "../host/supervisor.js";
import type { ToolContext, ToolResult, ToolRun } from "../mcp/tools.js";
import { commitOutputs, confineExisting, confineOutput, normaliseRelative } from "../mcp/workspace.js";
import { startHandoff } from "./handoff.js";
import { JOLTEON_ENV_PRESETS } from "./jolteon.js";
import { RENDER_DEFAULTS, RENDER_TIMEOUT_DEFAULT_SEC, type RenderParams } from "./params.js";
import { defaultRenderDeps, RenderCancelled, type RenderDeps, readGlbInput, renderGlb, resolveBackend } from "./render.js";

/** Same envelope as `mcp/tools.ts` `errorResult` (kept local: a value import of tools.ts would be an import cycle). */
function errorResult(code: ToolErrorCode, message: string, sessionReset: boolean, durationMs = 0): ToolResult {
  return { isError: true, content: [{ type: "text", text: JSON.stringify({ code, message, sessionReset, durationMs }) }] };
}

const KEYS = ["out", "input", "mode", "backend", "width", "height", "samples", "env", "ev", "timeoutSec"] as const;

interface Prepared extends RenderParams {
  out: string;
  input?: string;
  timeoutSec: number;
}

function invalid(message: string): never {
  throw new ToolError("invalid-arguments", message);
}

function intIn(args: Record<string, unknown>, key: string, min: number, max: number, dflt: number): number {
  const v = args[key];
  if (v === undefined) return dflt;
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) invalid(`"${key}" must be an integer from ${min} to ${max}`);
  return v;
}

function oneOf<T extends string>(args: Record<string, unknown>, key: string, values: readonly T[], dflt: T): T {
  const v = args[key];
  if (v === undefined) return dflt;
  if (typeof v !== "string" || !(values as readonly string[]).includes(v)) invalid(`"${key}" must be one of ${values.join(", ")}`);
  return v as T;
}

function optStr(args: Record<string, unknown>, key: string): string | undefined {
  const v = args[key];
  if (v === undefined) return undefined;
  if (typeof v !== "string") invalid(`"${key}" must be a string`);
  return v;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one guard per render argument domain.
export function prepareRender(raw: unknown): Prepared {
  if (raw === undefined) raw = {};
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) invalid("arguments must be an object");
  const args = raw as Record<string, unknown>;
  for (const k of Object.keys(args)) if (!(KEYS as readonly string[]).includes(k)) invalid(`unknown argument "${k}"`);
  const outRaw = optStr(args, "out");
  if (outRaw === undefined) invalid('"out" is required');
  const out = normaliseRelative(outRaw);
  const inputRaw = optStr(args, "input");
  const input = inputRaw === undefined ? undefined : normaliseRelative(inputRaw);
  const backend = oneOf(args, "backend", ["jolteon", "blender"] as const, RENDER_DEFAULTS.backend);
  const mode = oneOf(args, "mode", ["preview", "final"] as const, RENDER_DEFAULTS.mode);
  const width = intIn(args, "width", 16, 4096, RENDER_DEFAULTS.width);
  const height = intIn(args, "height", 16, 4096, RENDER_DEFAULTS.height);
  const samples = intIn(args, "samples", 1, 4096, RENDER_DEFAULTS.samples);
  const timeoutSec = intIn(args, "timeoutSec", 1, 600, RENDER_TIMEOUT_DEFAULT_SEC);
  const evRaw = args.ev;
  if (evRaw !== undefined && (typeof evRaw !== "number" || !Number.isFinite(evRaw) || evRaw < -16 || evRaw > 16)) invalid('"ev" must be a number from -16 to 16');
  const ev = (evRaw as number | undefined) ?? RENDER_DEFAULTS.ev;
  const env = optStr(args, "env") ?? RENDER_DEFAULTS.env;
  if (backend === "jolteon" && !JOLTEON_ENV_PRESETS.includes(env)) invalid(`"env" must be a Jolteon preset: ${JOLTEON_ENV_PRESETS.join(", ")}`);
  if (path.posix.extname(out).toLowerCase() !== ".png") throw new ToolError("unsupported-format", `${out}: render writes PNG only; use a .png "out"`);
  return { out, input, backend, mode, width, height, samples, env, ev, timeoutSec };
}

export function startRenderTool(rawArgs: unknown, ctx: ToolContext): ToolRun {
  let p: Prepared;
  try {
    p = prepareRender(rawArgs);
  } catch (e) {
    if (e instanceof ToolError) return { promise: Promise.resolve(errorResult(e.code, e.message, ctx.supervisor.takeReset())), cancel() {} };
    throw e;
  }
  const deps: RenderDeps = ctx.render ?? defaultRenderDeps();
  const abort = new AbortController();
  let cancelHandoff: (() => void) | undefined;
  let onCancel: (() => void) | undefined;
  const cancelled = new Promise<"cancel">((r) => {
    onCancel = () => r("cancel");
  });
  /** Await `promise` unless the call is cancelled first (the work goes on in the background). */
  const unlessCancelled = async <T>(promise: Promise<T>): Promise<T | "cancel"> => {
    promise.catch(() => undefined);
    return Promise.race([promise, cancelled]);
  };

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: render call phases (pre-checks, provisioning, hand-off, render, commit), one result per outcome.
  const run = async (): Promise<ToolResult | Cancelled> => {
    const started = Date.now();
    let reset: boolean | undefined; // the Blender flag, consumed once
    const takeReset = (): boolean => {
      reset ??= ctx.supervisor.takeReset();
      return reset;
    };
    const fail = (code: ToolErrorCode, message: string): ToolResult => errorResult(code, message, takeReset(), Date.now() - started);
    try {
      let glb: Uint8Array | undefined;
      if (p.input !== undefined) {
        takeReset();
        const { rel, real } = confineExisting(ctx.root, p.input);
        glb = readGlbInput(real, ctx.limits.inputBytes, rel);
      } else {
        const jspi = ctx.supervisor.probeOnce ? await ctx.supervisor.probeOnce() : undefined;
        if (abort.signal.aborted) return { cancelled: true };
        if (jspi?.mode === "unavailable") {
          return fail("jspi-unavailable", `rendering the live scene needs the Blender WebAssembly runtime, which needs JSPI; Node ${jspi.node} does not provide it (use Node 24 or newer), or pass \`input\``);
        }
        if (!ctx.supervisor.isLive?.()) {
          return fail("invalid-arguments", "no live Blender session to render: build a scene first (blender_* tools), or pass `input` (a .glb)");
        }
      }
      confineOutput(ctx.root, p.out);
      const resolved = await unlessCancelled(resolveBackend(p.backend, deps));
      if (resolved === "cancel" || abort.signal.aborted) return { cancelled: true };
      const clock = Date.now();
      const deadline = clock + p.timeoutSec * 1000;
      if (glb === undefined) {
        const h = startHandoff(ctx.supervisor, p.mode, p.timeoutSec, ctx.limits.inputBytes);
        cancelHandoff = h.cancel;
        if (abort.signal.aborted) h.cancel();
        const res = await h.promise;
        cancelHandoff = undefined;
        if ("cancelled" in res) return { cancelled: true };
        reset ??= res.sessionReset;
        if (!res.ok) return fail(res.code, res.message);
        glb = res.glb;
      }
      const png = await renderGlb(
        resolved,
        glb,
        { params: p, timeoutMs: deadline - Date.now(), timeoutSec: p.timeoutSec, outputLimit: ctx.limits.outputBytes, signal: abort.signal },
        deps,
      );
      if (abort.signal.aborted) return { cancelled: true };
      const dir = path.posix.dirname(p.out);
      const written = commitOutputs(ctx.root, dir === "." ? "" : dir, [{ key: path.posix.basename(p.out), bytes: png }], ctx.limits.outputBytes);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              sessionReset: takeReset(),
              durationMs: Date.now() - started,
              backend: p.backend,
              mode: p.mode,
              width: p.width,
              height: p.height,
              out: written[0]?.path ?? p.out,
              bytes: png.byteLength,
            }),
          },
        ],
      };
    } catch (e) {
      if (e instanceof RenderCancelled) return { cancelled: true };
      if (e instanceof ToolError) return fail(e.code, e.message);
      throw e;
    }
  };

  return {
    promise: run(),
    cancel: () => {
      abort.abort();
      onCancel?.();
      cancelHandoff?.();
    },
  };
}
