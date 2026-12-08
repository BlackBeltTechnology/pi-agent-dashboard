/**
 * `customEntryProjectors` export: shrinks the `subagents:run` custom-entry payload
 * before the shell's display truncation. The producer persists the whole run
 * timeline under `details`; tail-keeping truncation would drop the head
 * (`status` / `result`) the run card reads. Pure + sync.
 *
 * See change: externalize-flows-and-subagents (D14).
 * See change: add-designed-subagent-cards (D4): keeps identity/stat scalars of `details`.
 */
import type { CustomEntryProjector } from "@blackbelt-technology/dashboard-plugin-runtime";

/** Max chars of `result` kept on the projected body. */
const SUBAGENT_RUN_RESULT_MAX_CHARS = 4000;
/** Max chars of each identity string kept from `details`. */
const SUBAGENT_RUN_FIELD_MAX_CHARS = 256;
/** String scalars kept from `details` (cut to 256 chars). See change: add-designed-subagent-cards (D4). */
const DETAIL_STRINGS = ["subagentType", "description", "modelName", "tokens"] as const;
/** Finite-number scalars kept from `details`. */
const DETAIL_NUMBERS = ["turnCount", "durationMs"] as const;

/**
 * Keep `id, agentId, run, cwd, status` (scalars), capped `result`, and the typed identity /
 * stat scalars of `details`; drop the rest of `details` (the timeline). Non-objects pass through.
 */
const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Copy the typed identity / stat scalars of `details` onto `out`. */
function keepDetailScalars(d: Record<string, unknown>, out: Record<string, unknown>): void {
  for (const k of DETAIL_STRINGS) {
    const v = d[k];
    if (typeof v === "string") out[k] = v.slice(0, SUBAGENT_RUN_FIELD_MAX_CHARS);
  }
  for (const k of DETAIL_NUMBERS) if (isFiniteNumber(d[k])) out[k] = d[k];
}

function projectSubagentRun(content: unknown): unknown {
  if (!isRecord(content)) return content;
  const out: Record<string, unknown> = {};
  for (const k of ["id", "agentId", "run", "cwd", "status"]) {
    const v = content[k];
    if (typeof v === "string" || isFiniteNumber(v)) out[k] = v;
  }
  if (typeof content.result === "string") out.result = content.result.slice(0, SUBAGENT_RUN_RESULT_MAX_CHARS);
  if (isRecord(content.details)) keepDetailScalars(content.details, out);
  return out;
}

export const customEntryProjectors: CustomEntryProjector[] = [{ customType: "subagents:run", project: projectSubagentRun }];
