/**
 * `sculta_*` tool dispatch (design D1): argument checks, staging rewrite, child call, all-or-nothing
 * commit and the result envelope.
 *
 * - Checks (before the child is touched): known argument names and types; `code` ≤ 1 MiB
 *   (`limit-exceeded`); `timeoutSec` integer 1..600; every `out` / `path` / `paths[i]` confined like Blender
 *   outputs (`confineOutput`: `path-outside-root`), non-empty, unique, and not `.blend` in any case
 *   (`unsupported-format`, naming `.glb` + `blender_import`).
 * - Staging: target `i` is rewritten to `<staging>/<i>/<basename>`; after a successful child result every
 *   entry of each slot is `lstat`ed (non-regular → `export-failed`; missing primary → `export-failed`),
 *   sizes are summed against the output limit before any read (`limit-exceeded`), then `commitOutputs`
 *   writes primaries at their requested paths and slot extras (sidecars) beside them. Staging is emptied
 *   after every call; child text naming staged paths is rewritten to the requested paths.
 * - Envelope: block 0 JSON `{sessionReset, durationMs[, code, message][, outputTruncated][, imagesDropped]}`,
 *   then the child's image blocks (dropped when > 4 MiB in total), then one text block: the child's text
 *   joined, cut to its last 16 KiB. Child `isError` / JSON-RPC error → `sculta-error`; child exit mid-call →
 *   `session-crashed`; timeout → `timeout` (child killed); cancel → child killed, no response.
 * - `sessionReset` is the Sculta session's own flag, captured when the call starts.
 *
 * See change: add-sculta-modelling (design D1, task 2.5).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { ToolError } from "../errors.js";
import { tailBytes } from "../host/jobs.js";
import { OUTPUT_TAIL_BYTES, type ToolErrorCode } from "../host/protocol.js";
import type { Cancelled } from "../host/supervisor.js";
import type { ContentBlock, ToolResult, ToolRun } from "../mcp/tools.js";
import { commitOutputs, confineOutput, type Limits, MAX_CODE_BYTES } from "../mcp/workspace.js";
import type { ScultaSession } from "./session.js";
import { SCULTA_TIMEOUT_DEFAULT, SCULTA_TOOL_DEFS, SCULTA_TOOL_MAP, type ScultaToolName } from "./tool-defs.js";

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export interface ScultaContext {
  root: string;
  limits: Limits;
  sculta: ScultaSession;
}

type Args = Record<string, unknown>;
type Kind = "string" | "boolean" | "integer" | "strings";

const KINDS: Record<string, Kind> = {
  code: "string",
  out: "strings",
  part: "string",
  scene: "boolean",
  size: "integer",
  strict: "boolean",
  view: "string",
  lint: "boolean",
  topic: "string",
  action: "string",
  tag: "string",
  path: "string",
  paths: "strings",
  timeoutSec: "integer",
};

const invalid = (message: string): never => {
  throw new ToolError("invalid-arguments", message);
};

interface Target {
  /** Requested root-relative path (normalised). */
  rel: string;
  /** Staged absolute path handed to the child. */
  staged: string;
  slot: number;
}

interface Prepared {
  childTool: string;
  args: Args;
  targets: Target[];
  timeoutSec: number;
}

function checkType(key: string, v: unknown): void {
  const kind = KINDS[key];
  const ok =
    kind === "string"
      ? typeof v === "string"
      : kind === "boolean"
        ? typeof v === "boolean"
        : kind === "integer"
          ? typeof v === "number" && Number.isInteger(v)
          : Array.isArray(v) && v.every((x) => typeof x === "string");
  if (!ok) invalid(`"${key}" must be ${kind === "strings" ? "an array of strings" : kind === "integer" ? "an integer" : `a ${kind}`}`);
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one linear pass of argument checks, each a single failure branch.
function prepare(name: ScultaToolName, raw: unknown, ctx: ScultaContext): Prepared {
  if (raw === undefined) raw = {};
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) invalid("arguments must be an object");
  const args = raw as Args;
  const def = SCULTA_TOOL_DEFS.find((d) => d.name === name);
  const allowed = Object.keys((def?.inputSchema.properties ?? {}) as object);
  const required = ((def?.inputSchema.required ?? []) as string[]).slice();
  for (const k of Object.keys(args)) if (!allowed.includes(k)) invalid(`unknown argument "${k}"`);
  for (const k of required) if (args[k] === undefined) invalid(`"${k}" is required`);
  for (const [k, v] of Object.entries(args)) if (v !== undefined) checkType(k, v);

  const timeoutSec = args.timeoutSec === undefined ? SCULTA_TIMEOUT_DEFAULT : (args.timeoutSec as number);
  if (timeoutSec < 1 || timeoutSec > 600) invalid('"timeoutSec" must be an integer from 1 to 600');
  if (typeof args.code === "string" && Buffer.byteLength(args.code, "utf8") > MAX_CODE_BYTES) {
    throw new ToolError("limit-exceeded", `code is over ${MAX_CODE_BYTES} bytes`);
  }
  for (const k of ["out", "paths"] as const) if (Array.isArray(args[k]) && (args[k] as string[]).length === 0) invalid(`"${k}" must not be empty`);

  const requested: { key: "out" | "path" | "paths"; index?: number; raw: string }[] = [];
  if (Array.isArray(args.out)) (args.out as string[]).forEach((r, index) => requested.push({ key: "out", index, raw: r }));
  if (typeof args.path === "string") requested.push({ key: "path", raw: args.path });
  if (Array.isArray(args.paths)) (args.paths as string[]).forEach((r, index) => requested.push({ key: "paths", index, raw: r }));

  const staging = requested.length > 0 ? ctx.sculta.staging() : "";
  const seen = new Set<string>();
  const targets: Target[] = requested.map((r, slot) => {
    const { rel } = confineOutput(ctx.root, r.raw); // empty → invalid-arguments; escaping/absolute → path-outside-root
    if (rel === "") invalid(`"${r.key}": "${r.raw}" is not a file path`);
    if (path.posix.extname(rel).toLowerCase() === ".blend") {
      throw new ToolError(
        "unsupported-format",
        `${r.raw}: Sculta cannot write .blend here; export .glb instead and load it into Blender with blender_import`,
      );
    }
    if (seen.has(rel)) invalid(`"${r.raw}" is requested more than once`);
    seen.add(rel);
    return { rel, staged: path.join(staging, String(slot), path.posix.basename(rel)), slot };
  });

  const fwd: Args = { ...args };
  delete fwd.timeoutSec;
  const byKey = (key: string): Target[] => targets.filter((_, i) => requested[i].key === key);
  if (Array.isArray(args.out)) fwd.out = byKey("out").map((t) => t.staged);
  if (typeof args.path === "string") fwd.path = byKey("path")[0].staged;
  if (Array.isArray(args.paths)) fwd.paths = byKey("paths").map((t) => t.staged);
  return { childTool: SCULTA_TOOL_MAP[name], args: fwd, targets, timeoutSec };
}

// ── staging → root ─────────────────────────────────────────────────────────

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: per-slot staging checks (missing primary, non-regular entry, sidecar key), each one failure branch.
function collectStaged(targets: Target[], limits: Limits): { key: string; file: string; size: number }[] {
  const files: { key: string; file: string; size: number }[] = [];
  for (const t of targets) {
    const slotDir = path.dirname(t.staged);
    const primary = path.basename(t.staged);
    let names: string[] = [];
    try {
      names = fs.readdirSync(slotDir);
    } catch {
      /* slot never created */
    }
    if (!names.includes(primary)) throw new ToolError("export-failed", `Sculta reported success but did not write ${t.rel}`);
    for (const n of names) {
      const file = path.join(slotDir, n);
      const st = fs.lstatSync(file);
      if (!st.isFile()) throw new ToolError("export-failed", `Sculta wrote ${n} for ${t.rel} as something other than a regular file`);
      const dir = path.posix.dirname(t.rel);
      files.push({ key: n === primary ? t.rel : dir === "." ? n : `${dir}/${n}`, file, size: st.size });
    }
  }
  const total = files.reduce((s, f) => s + f.size, 0);
  if (total > limits.outputBytes) throw new ToolError("limit-exceeded", `outputs total ${total} bytes, over the ${limits.outputBytes}-byte limit`);
  return files;
}

function commitStaged(ctx: ScultaContext, targets: Target[]): { path: string; bytes: number }[] {
  if (targets.length === 0) return [];
  const files = collectStaged(targets, ctx.limits);
  return commitOutputs(
    ctx.root,
    "",
    files.map((f) => ({ key: f.key, bytes: new Uint8Array(fs.readFileSync(f.file)) })),
    ctx.limits.outputBytes,
  );
}

// ── envelope ───────────────────────────────────────────────────────────────

function rewriteStaging(text: string, targets: Target[], staging: string | undefined): string {
  let out = text;
  for (const t of [...targets].sort((a, b) => b.staged.length - a.staged.length)) out = out.replaceAll(t.staged, t.rel);
  if (staging) out = out.replaceAll(staging, ".");
  return out;
}

function childBlocks(content: unknown): { images: ContentBlock[]; texts: string[] } {
  const images: ContentBlock[] = [];
  const texts: string[] = [];
  if (!Array.isArray(content)) return { images, texts };
  for (const b of content) {
    if (b === null || typeof b !== "object") continue;
    const block = b as { type?: unknown; text?: unknown; data?: unknown; mimeType?: unknown };
    if (block.type === "text" && typeof block.text === "string") texts.push(block.text);
    else if (block.type === "image" && typeof block.data === "string" && typeof block.mimeType === "string") images.push(b as ContentBlock);
  }
  return { images, texts };
}

export function scultaEnvelope(
  fields: Record<string, unknown>,
  content: unknown,
  isError: boolean,
  rewrite: (t: string) => string = (t) => t,
): ToolResult {
  const { images, texts } = childBlocks(content);
  const imageBytes = images.reduce((s, b) => s + Buffer.byteLength((b as { data: string }).data, "base64"), 0);
  const head: Record<string, unknown> = { ...fields };
  let forwarded = images;
  if (imageBytes > MAX_IMAGE_BYTES) {
    head.imagesDropped = true;
    forwarded = [];
  }
  const joined = rewrite(texts.join("\n"));
  const tail = tailBytes(joined, OUTPUT_TAIL_BYTES);
  if (tail.truncated) head.outputTruncated = true;
  const blocks: ContentBlock[] = [{ type: "text", text: JSON.stringify(head) }, ...forwarded];
  if (tail.text) blocks.push({ type: "text", text: tail.text });
  return isError ? { isError: true, content: blocks } : { content: blocks };
}

const firstLine = (texts: string[]): string => {
  const line = texts
    .join("\n")
    .split("\n")
    .find((l) => l.trim());
  return line ? line.trim().slice(0, 500) : "";
};

// ── run ────────────────────────────────────────────────────────────────────

/** Validate and run one `sculta_*` call. Never throws: failures are tool results. */
export function startScultaTool(name: ScultaToolName, rawArgs: unknown, ctx: ScultaContext): ToolRun {
  const session = ctx.sculta;
  let prepared: Prepared;
  try {
    prepared = prepare(name, rawArgs, ctx);
  } catch (e) {
    if (e instanceof ToolError) return { promise: Promise.resolve(scultaEnvelope({ code: e.code, message: e.message, sessionReset: session.takeReset(), durationMs: 0 }, [], true)), cancel() {} };
    throw e;
  }
  const p = prepared;
  let cancelled = false;
  let abort: (() => void) | undefined;
  let onCancel: (() => void) | undefined;
  const cancelledSignal = new Promise<"cancel">((r) => {
    onCancel = () => r("cancel");
  });

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: call phases (start, child call, outcome switch, commit) with one result per outcome.
  const run = async (): Promise<ToolResult | Cancelled> => {
    const reset = session.takeReset();
    const started = Date.now();
    const fail = (code: ToolErrorCode, message: string, content: unknown = []): ToolResult =>
      scultaEnvelope({ code, message, sessionReset: reset, durationMs: Date.now() - started }, content, true, (t) => rewriteStaging(t, p.targets, p.targets.length ? session.staging() : undefined));

    // Provisioning + child start: not counted in timeoutSec. A cancel here drops the call; the download
    // (single-flight) and the start go on in the background, so the next call reuses them.
    const ensure = session.ensure();
    ensure.catch(() => undefined);
    try {
      if ((await Promise.race([ensure.then(() => "ok" as const), cancelledSignal])) === "cancel") return { cancelled: true };
    } catch (e) {
      if (e instanceof ToolError) return fail(e.code, e.message);
      throw e;
    }
    if (cancelled) return { cancelled: true };

    session.begin();
    try {
      session.clearStaging();
      const settled = await session.call(p.childTool, p.args, p.timeoutSec * 1000, (a) => {
        abort = a;
      });
      abort = undefined;
      switch (settled.kind) {
        case "cancel":
          await session.kill();
          return { cancelled: true };
        case "timeout":
          await session.kill();
          return fail("timeout", `the call exceeded ${p.timeoutSec} s; the Sculta session was ended and its parts are lost`);
        case "exit":
          await new Promise((r) => setImmediate(r));
          return fail("session-crashed", `the Sculta session ended during the call:\n${session.lastLines()}`);
        case "rpc-error":
          return fail("sculta-error", `Sculta rejected the call: ${settled.message}`);
        case "result": {
          const { content, isError } = settled.result;
          if (isError === true) {
            const msg = firstLine(childBlocks(content).texts);
            return fail("sculta-error", msg ? `Sculta reported an error: ${msg}` : "Sculta reported an error", content);
          }
          let written: { path: string; bytes: number }[];
          try {
            written = commitStaged(ctx, p.targets);
          } catch (e) {
            if (e instanceof ToolError) return fail(e.code, e.message, content);
            return fail("export-failed", `could not write outputs: ${(e as Error).message}`, content);
          }
          const fields: Record<string, unknown> = { sessionReset: reset, durationMs: Date.now() - started };
          if (p.targets.length > 0) fields.files = written;
          return scultaEnvelope(fields, content, false, (t) => rewriteStaging(t, p.targets, session.staging()));
        }
      }
    } finally {
      try {
        session.clearStaging();
      } catch {
        /* staging already gone (shutdown) */
      }
      session.end();
    }
  };

  return {
    promise: run(),
    cancel: () => {
      cancelled = true;
      onCancel?.();
      abort?.();
    },
  };
}
