/**
 * The MCP `blender_craft` tool: argument validation and result encoding around `startCraft` (design D2, D11).
 *
 * Success: `{sessionReset, durationMs, backend, skill, script, result, outputs}`; a failure adds the script's own
 * report as `result` when it wrote one. Printed output, when present, is the last content block.
 *
 * See change: port-blender-craft-skills.
 */
import { ToolError } from "../errors.js";
import type { ToolContext, ToolDef, ToolResult, ToolRun } from "../mcp/tools.js";
import { MAX_INPUT_FILES } from "../mcp/workspace.js";
import { CRAFT_BACKENDS, type CraftBackend } from "./manifest.js";
import { type CraftOutcome, type CraftRequest, startCraft } from "./runner.js";

export const CRAFT_TOOL = "blender_craft";
export const CRAFT_TIMEOUT_DEFAULT = 120;
export const CRAFT_OUTPUT_DIR = "blender-out";

export const CRAFT_TOOL_DEF: ToolDef = {
  name: CRAFT_TOOL,
  description:
    "Run one script of a shipped craft skill (blender-hard-surface-modeling, blender-materials-texturing, blender-object-animation, ...). The skill's SKILL.md lists its scripts and flags; args: [\"--help\"] prints a script's usage. Path flags take root-relative paths; written files appear below `outputDir`. backend \"wasm\" (default) works on the live blender_* scene; \"native\" runs an installed Blender in its own process and is needed for Cycles, renders, baking, Subsurf and MPFB. Use one backend per workflow: .blend files do not cross over, GLB does.",
  inputSchema: {
    type: "object",
    properties: {
      skill: { type: "string", description: "Craft skill name." },
      script: { type: "string", description: "Script name from that skill, with or without .py." },
      args: { type: "array", items: { type: "string" }, description: "Script arguments as separate strings, e.g. [\"--spec\", \"part.json\", \"--out\", \"part.blend\"]." },
      inputs: { type: "array", items: { type: "string" }, maxItems: MAX_INPUT_FILES, description: "Extra root-relative files to stage (files named by path flags are staged anyway)." },
      outputDir: { type: "string", description: `Root-relative directory for the script's files (default ${CRAFT_OUTPUT_DIR}).` },
      backend: { type: "string", enum: [...CRAFT_BACKENDS], description: "wasm (default) or native." },
      reset: { type: "boolean", description: "wasm only: start from an empty scene. Required when the script clears a live scene that holds work." },
      timeoutSec: { type: "integer", minimum: 1, maximum: 600, description: `Script timeout in seconds (default ${CRAFT_TIMEOUT_DEFAULT}); on wasm an expiry also ends the session.` },
    },
    required: ["skill", "script"],
    additionalProperties: false,
  },
};

const KEYS = Object.keys(CRAFT_TOOL_DEF.inputSchema.properties as object);

function invalid(message: string): never {
  throw new ToolError("invalid-arguments", message);
}

function strings(args: Record<string, unknown>, key: string): string[] {
  const v = args[key] ?? [];
  if (!Array.isArray(v) || v.some((s) => typeof s !== "string")) invalid(`"${key}" must be an array of strings`);
  return v as string[];
}

/** Whether a call names the native backend: it touches neither the Blender session nor its reset flag. */
export function isNativeCraft(name: string, args: unknown): boolean {
  return name === CRAFT_TOOL && args !== null && typeof args === "object" && (args as Record<string, unknown>).backend === "native";
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one guard per tool argument.
export function parseCraftRequest(raw: unknown): CraftRequest {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) invalid("arguments must be an object");
  const a = raw as Record<string, unknown>;
  for (const k of Object.keys(a)) if (!KEYS.includes(k)) invalid(`unknown argument "${k}"`);
  if (typeof a.skill !== "string") invalid('"skill" must be a string');
  if (typeof a.script !== "string") invalid('"script" must be a string');
  const outputDir = a.outputDir ?? CRAFT_OUTPUT_DIR;
  if (typeof outputDir !== "string") invalid('"outputDir" must be a string');
  const backend = a.backend ?? "wasm";
  if (!(CRAFT_BACKENDS as readonly unknown[]).includes(backend)) invalid(`"backend" must be one of ${CRAFT_BACKENDS.join(", ")}`);
  if (a.reset !== undefined && typeof a.reset !== "boolean") invalid('"reset" must be a boolean');
  const timeoutSec = a.timeoutSec ?? CRAFT_TIMEOUT_DEFAULT;
  if (typeof timeoutSec !== "number" || !Number.isInteger(timeoutSec) || timeoutSec < 1 || timeoutSec > 600) invalid('"timeoutSec" must be an integer from 1 to 600');
  return {
    skill: a.skill,
    script: a.script,
    args: strings(a, "args"),
    inputs: strings(a, "inputs"),
    outputDir,
    backend: backend as CraftBackend,
    reset: a.reset === true,
    timeoutSec,
  };
}

function encode(o: CraftOutcome, req?: CraftRequest): ToolResult {
  const fields = o.ok
    ? { sessionReset: o.sessionReset, durationMs: o.durationMs, backend: req?.backend, skill: req?.skill, script: req?.script, result: o.report, outputs: o.outputs }
    : { code: o.code, message: o.message, sessionReset: o.sessionReset, durationMs: o.durationMs, ...(o.report ? { result: o.report } : {}) };
  const content: ToolResult["content"] = [{ type: "text", text: JSON.stringify({ ...fields, ...(o.outputTruncated ? { outputTruncated: true } : {}) }) }];
  if (o.output) content.push({ type: "text", text: o.output });
  return o.ok ? { content } : { isError: true, content };
}

export function startCraftTool(rawArgs: unknown, ctx: ToolContext): ToolRun {
  let req: CraftRequest;
  try {
    req = parseCraftRequest(rawArgs ?? {});
  } catch (e) {
    if (!(e instanceof ToolError)) throw e;
    const sessionReset = isNativeCraft(CRAFT_TOOL, rawArgs) ? false : ctx.supervisor.takeReset();
    return { promise: Promise.resolve(encode({ ok: false, code: e.code, message: e.message, sessionReset, durationMs: 0 })), cancel() {} };
  }
  const run = startCraft(req, { root: ctx.root, limits: ctx.limits, supervisor: ctx.supervisor, render: ctx.render, skillsDir: ctx.craftSkillsDir });
  return { promise: run.promise.then((o) => ("cancelled" in o ? o : encode(o, req))), cancel: run.cancel };
}
