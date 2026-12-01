import type { CodeNodeContext } from "@blackbelt-technology/pi-flows";
import { errorLog, markReported, readStatus } from "./_lib.ts";

interface Input {}
interface Output { status: string }

/** Final node. Reached on success (fall-through) or via on_error. Throws when not launched — no on_error here, so it escalates to a hard halt (run = error). */
export default async function (_input: Input, ctx: CodeNodeContext): Promise<Output> {
  const s = readStatus(ctx.cwd);
  if (s.launched) {
    markReported(ctx.cwd);
    ctx.setSummary(`dashboard updated: ${s.detail}`);
    return { status: `updated: ${s.detail}` };
  }
  const why = s.detail ? `${s.detail} — ` : "";
  throw new Error(`dashboard update failed: ${why}see ${errorLog(ctx.cwd)}`);
}
