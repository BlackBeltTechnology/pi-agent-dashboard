import type { CodeNodeContext } from "@blackbelt-technology/pi-flows";
import { hasUnmergedPaths, logFailure, sh } from "./_lib.ts";

type Branch = "ok" | "conflict";
interface Input {}
interface Output {}

/** Rebase local commits onto upstream. Conflicts are left in place for the resolver agent. */
export default async function (_input: Input, ctx: CodeNodeContext): Promise<{ branch: Branch } & Output> {
  const upstream = await sh("git rev-parse --abbrev-ref @{u}", ctx, 10_000);
  if (!upstream.ok) {
    logFailure(ctx, "rebase", "git rev-parse --abbrev-ref @{u}", upstream.out);
    throw new Error("no upstream branch configured for the current branch — cannot rebase");
  }
  const cmd = "git rebase --autostash @{u}";
  const r = await sh(cmd, ctx, 120_000);
  // git exits 0 even when the autostash restore conflicts — check the index too.
  if (r.ok && !(await hasUnmergedPaths(ctx))) {
    ctx.setSummary("rebased onto upstream");
    return { branch: "ok" };
  }
  logFailure(ctx, "rebase", cmd, `${r.out}\n--- git status ---\n${(await sh("git status", ctx, 10_000)).out}`);
  ctx.setSummary("rebase conflict → resolver agent");
  return { branch: "conflict" };
}
