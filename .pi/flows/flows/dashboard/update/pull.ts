import type { CodeNodeContext } from "@blackbelt-technology/pi-flows";
import { assertDashboardCheckout, hasUnmergedPaths, logFailure, resetState, sh } from "./_lib.ts";

type Branch = "ok" | "diverged";
interface Input {}
interface Output {}

/** git pull (fast-forward only). Diverged history → rebase step. Network/other errors → soft fail. */
export default async function (_input: Input, ctx: CodeNodeContext): Promise<{ branch: Branch } & Output> {
  assertDashboardCheckout(ctx.cwd); // before any write or git command
  resetState(ctx.cwd);

  const fetch = await sh("git fetch --prune", ctx, 120_000);
  if (!fetch.ok) {
    logFailure(ctx, "pull", "git fetch --prune", fetch.out);
    throw new Error(`git fetch failed:\n${fetch.out.slice(-2000)}`);
  }

  const pull = await sh("git pull --ff-only --autostash", ctx, 120_000);
  if (pull.ok && (await hasUnmergedPaths(ctx))) {
    // ff succeeded but the autostash restore conflicted: local edits are kept in the stash.
    logFailure(ctx, "pull", "git pull --ff-only --autostash", pull.out);
    throw new Error("pull left unmerged paths (autostash restore conflicted) — resolve them, then `git stash drop`");
  }
  if (pull.ok) {
    ctx.setSummary("pulled (fast-forward)");
    return { branch: "ok" };
  }
  logFailure(ctx, "pull", "git pull --ff-only --autostash", pull.out);
  ctx.setSummary("cannot fast-forward → rebase");
  return { branch: "diverged" };
}
