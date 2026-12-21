/**
 * Scene hand-off for `render` without `input` (design D2, scene-rendering "GLB scene hand-off with portable
 * light units"): enqueues the fixed `handoff` op (`requireLive`: no live session at dequeue →
 * `invalid-arguments`, never a boot), then bounds the returned GLB by the INPUT limit (256 MiB /
 * `BLENDER_WASM_MAX_INPUT_MB`), not the output limit, and runs `checkGlbSelfContained` on it (agent code can
 * patch the exporter). The GLB reaches the renderer only through `renderGlb`'s per-call `mkdtemp` dir.
 *
 * See change: add-sculta-modelling (task 3.1).
 */
import { ToolError } from "../errors.js";
import type { Cancelled, Outcome, OutcomeErr } from "../host/supervisor.js";
import type { SupervisorLike } from "../mcp/tools.js";
import { checkGlbSelfContained } from "./glb-check.js";
import type { RenderMode } from "./params.js";

/** Room for the job's own `report.json` / status file, which the host counts against `outputLimit`. */
export const HANDOFF_SLACK_BYTES = 64 * 1024;

export type HandoffResult = { ok: true; glb: Uint8Array; sessionReset: boolean } | OutcomeErr | Cancelled;

export interface HandoffRun {
  promise: Promise<HandoffResult>;
  cancel(): void;
}

export function startHandoff(supervisor: SupervisorLike, mode: RenderMode, timeoutSec: number, inputLimit: number): HandoffRun {
  const call = supervisor.enqueue({
    op: "handoff",
    args: { mode } as never,
    timeoutSec,
    outputLimit: inputLimit + HANDOFF_SLACK_BYTES,
    requireLive: true,
  });
  const promise = call.promise.then((o: Outcome | Cancelled): HandoffResult => {
    if ("cancelled" in o || !o.ok) return o;
    const fail = (e: ToolError): OutcomeErr => ({ ok: false, code: e.code, message: e.message, sessionReset: o.sessionReset, durationMs: o.durationMs });
    const glb = o.files["scene.glb"] ?? Object.entries(o.files).find(([k]) => k.toLowerCase().endsWith(".glb"))?.[1];
    if (!glb) return fail(new ToolError("render-failed", "the scene hand-off produced no GLB"));
    if (glb.byteLength > inputLimit) return fail(new ToolError("limit-exceeded", `the scene hand-off GLB (${glb.byteLength} bytes) is over the ${inputLimit}-byte input limit`));
    try {
      checkGlbSelfContained(glb, "scene hand-off");
    } catch (e) {
      if (e instanceof ToolError) return fail(e);
      throw e;
    }
    return { ok: true, glb, sessionReset: o.sessionReset };
  });
  return { promise, cancel: () => call.cancel() };
}
