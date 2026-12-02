import type { CodeNodeContext } from "@blackbelt-technology/pi-flows";
import { logFailure, markBuilt, sh } from "./_lib.ts";

type Branch = "ok" | "fail";
interface Input {}
interface Output {}

/** pnpm install + npm run build. Failure → resolver agent (bounded by max_iterations). */
export default async function (_input: Input, ctx: CodeNodeContext): Promise<{ branch: Branch } & Output> {
  for (const cmd of ["pnpm install", "npm run build"]) {
    if (ctx.signal.aborted) throw new Error("aborted");
    const r = await sh(cmd, ctx, 900_000);
    if (!r.ok) {
      logFailure(ctx, "build", cmd, r.out);
      ctx.setSummary(`${cmd} failed → resolver agent`);
      return { branch: "fail" };
    }
  }
  markBuilt(ctx.cwd);
  ctx.setSummary("install + build ok");
  return { branch: "ok" };
}
