import type { CodeNodeContext } from "@blackbelt-technology/pi-flows";
import { logFailure, rebaseInProgress, sh } from "./_lib.ts";

type Branch = "retry" | "ok";
interface Input {}
interface Output {}

/** After the resolver: rebase still open or conflict markers left → back to resolver; else → build. */
export default async function (_input: Input, ctx: CodeNodeContext): Promise<{ branch: Branch } & Output> {
  if (await rebaseInProgress(ctx)) {
    logFailure(ctx, "check", "rebase still in progress", (await sh("git status", ctx, 10_000)).out);
    ctx.setSummary("rebase still in progress → retry resolver");
    return { branch: "retry" };
  }
  const unmerged = await sh("git diff --name-only --diff-filter=U", ctx, 10_000);
  if (unmerged.out.trim()) {
    logFailure(ctx, "check", "unmerged paths remain", unmerged.out);
    ctx.setSummary("unmerged paths remain → retry resolver");
    return { branch: "retry" };
  }
  ctx.setSummary("tree clean → build");
  return { branch: "ok" };
}
