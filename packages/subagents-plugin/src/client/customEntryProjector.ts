/**
 * `customEntryProjectors` export: shrinks the `subagents:run` custom-entry payload
 * before the shell's display truncation. The producer persists the whole run
 * timeline under `details`; tail-keeping truncation would drop the head
 * (`status` / `result`) the run card reads. Pure + sync.
 *
 * See change: externalize-flows-and-subagents (D14).
 */
import type { CustomEntryProjector } from "@blackbelt-technology/dashboard-plugin-runtime";

/** Max chars of `result` kept on the projected body. */
export const SUBAGENT_RUN_RESULT_MAX_CHARS = 4000;

/** Keep `id, agentId, run, cwd, status` + capped `result`; drop `details`. Non-objects pass through. */
export function projectSubagentRun(content: unknown): unknown {
  if (!content || typeof content !== "object" || Array.isArray(content)) return content;
  const c = content as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of ["id", "agentId", "run", "cwd", "status"]) if (c[k] !== undefined) out[k] = c[k];
  if (typeof c.result === "string") out.result = c.result.slice(0, SUBAGENT_RUN_RESULT_MAX_CHARS);
  else if (c.result !== undefined) out.result = c.result;
  return out;
}

export const customEntryProjectors: CustomEntryProjector[] = [{ customType: "subagents:run", project: projectSubagentRun }];
