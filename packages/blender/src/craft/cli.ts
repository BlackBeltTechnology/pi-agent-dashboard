/**
 * `pi-blender craft <skill> <script> … [-- script args]` (blender-craft-skills "Craft CLI"): the same runner as the
 * `blender_craft` tool, confined to the current directory. The WASM session lives only for this one call.
 *
 * See change: port-blender-craft-skills.
 */
import { ToolError } from "../errors.js";
import type { ToolErrorCode } from "../host/protocol.js";
import type { Cancelled } from "../host/supervisor.js";
import { resolveLimits, resolveRoot } from "../mcp/workspace.js";
import type { RenderDeps } from "../render/render.js";
import { type CraftDeps, type CraftOutcome, type CraftRequest, type CraftRun, startCraft } from "./runner.js";
import { parseCraftRequest } from "./tool.js";

const EXIT_70: readonly ToolErrorCode[] = ["script-failed", "gate-failed", "python-error", "timeout", "session-crashed", "export-failed"];
const EXIT_69: readonly ToolErrorCode[] = ["jspi-unavailable", "provision-failed", "boot-failed", "backend-unavailable"];

export function craftExit(code: string): number {
  if ((EXIT_69 as readonly string[]).includes(code)) return 69;
  return (EXIT_70 as readonly string[]).includes(code) ? 70 : 1;
}

export interface CraftCliDeps {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
  env: NodeJS.ProcessEnv;
  cwd: () => string;
  usage: string;
  /** A session for the WASM backend; `shutdown` runs when the call ends. */
  supervisor: () => CraftDeps["supervisor"] & { shutdown(): Promise<void> };
  render: RenderDeps;
  onTerminate: (fn: () => void) => () => void;
  /** Runner override (tests). */
  start?: (req: CraftRequest, deps: CraftDeps) => CraftRun;
}

interface Parsed {
  request: Record<string, unknown>;
  json: boolean;
  help: boolean;
}

const VALUES: Record<string, string> = { "--backend": "backend", "--out-dir": "outputDir", "--timeout": "timeoutSec", "--input": "inputs" };

/** Options before `--`, script arguments after it; `--opt value` and `--opt=value`. */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: flat option walk.
export function parseCraftArgs(argv: readonly string[]): Parsed {
  const cut = argv.indexOf("--");
  const own = cut < 0 ? argv : argv.slice(0, cut);
  const inputs: string[] = [];
  const names: string[] = [];
  const request: Record<string, unknown> = { args: cut < 0 ? [] : argv.slice(cut + 1), inputs };
  const out: Parsed = { request, json: own.includes("--json"), help: own.includes("--help") || own.includes("-h") };
  for (let i = 0; i < own.length; i++) {
    const a = own[i];
    const eq = a.startsWith("--") ? a.indexOf("=") : -1;
    const flag = eq > 0 ? a.slice(0, eq) : a;
    if (a === "--json" || a === "--help" || a === "-h") continue;
    if (a === "--reset") request.reset = true;
    else if (flag in VALUES) {
      const v = eq > 0 ? a.slice(eq + 1) : own[++i];
      if (v === undefined) throw new ToolError("invalid-arguments", `${flag} needs a value`);
      if (flag === "--input") inputs.push(v);
      else request[VALUES[flag]] = flag === "--timeout" ? Number(v) : v;
    } else if (a.startsWith("-")) throw new ToolError("invalid-arguments", `unknown option for craft: ${a} (script arguments go after --)`);
    else names.push(a);
  }
  if (names.length !== 2 && !out.help) throw new ToolError("invalid-arguments", "craft needs <skill> <script>");
  [request.skill, request.script] = names;
  return out;
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: argument parsing, one run, one report per outcome.
export async function craftCommand(argv: readonly string[], deps: CraftCliDeps): Promise<number> {
  const json = argv.slice(0, argv.includes("--") ? argv.indexOf("--") : undefined).includes("--json");
  const fail = (code: string, message: string, extra = ""): number => {
    if (json) deps.stdout(`${JSON.stringify({ code, message })}\n`);
    deps.stderr(`pi-blender: ${code}: ${message}\n${extra}`);
    return craftExit(code);
  };
  let req: CraftRequest;
  let root: string;
  try {
    const parsed = parseCraftArgs(argv);
    if (parsed.help) {
      deps.stderr(deps.usage);
      return 0;
    }
    req = parseCraftRequest(parsed.request);
    root = resolveRoot(deps.cwd(), undefined);
  } catch (e) {
    if (e instanceof ToolError) return fail(e.code, e.message.replace(/"timeoutSec"/, "--timeout"), deps.usage);
    throw e;
  }
  const supervisor = deps.supervisor();
  const run = (deps.start ?? startCraft)(req, { root, limits: resolveLimits(deps.env), supervisor, render: deps.render });
  const unregister = deps.onTerminate(() => run.cancel());
  let o: CraftOutcome | Cancelled;
  try {
    o = await run.promise;
  } finally {
    unregister();
    await supervisor.shutdown();
  }
  if ("cancelled" in o) {
    fail("cancelled", "the script was interrupted; Blender was stopped");
    return 70;
  }
  if (o.output) deps.stderr(o.output.endsWith("\n") ? o.output : `${o.output}\n`);
  if (!o.ok) {
    if (o.report) deps.stderr(`${JSON.stringify(o.report)}\n`);
    return fail(o.code, o.message);
  }
  const { report, outputs, durationMs } = o;
  if (json) deps.stdout(`${JSON.stringify({ skill: req.skill, script: req.script, backend: req.backend, result: report, outputs, durationMs })}\n`);
  else deps.stdout(`${JSON.stringify(report, null, 2)}\n${outputs.map((f) => `wrote ${f.path} (${f.bytes} bytes)\n`).join("")}`);
  return 0;
}
