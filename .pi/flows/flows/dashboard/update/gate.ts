import type { CodeNodeContext } from "@blackbelt-technology/pi-flows";
import { logFailure, rebaseInProgress, setDetail, sh } from "./_lib.ts";

type Branch = "ok" | "no-role";
interface Input {}
interface Output {
  reason: string;
}

/**
 * True iff `@coding` resolves to a concrete provider/model through the roles
 * plugin's role resolver (the same `roles` map the bridge uses; moved out of
 * `pi-dashboard-shared` by extract-roles-from-core, P7). Imported lazily from
 * this checkout so a missing module degrades to `no-role` instead of a load failure.
 */
async function codingRoleResolves(homeDir?: string): Promise<boolean> {
  const { readRoleConfigFromDisk } = await import("../../../../../packages/roles-plugin/src/shared/role-config-disk.ts");
  const { resolveDefaultModel } = await import("../../../../../packages/roles-plugin/src/shared/role-schema.ts");
  return resolveDefaultModel("@coding", readRoleConfigFromDisk(homeDir)).kind === "role";
}

/**
 * Gate the resolver agent: run it only when `@coding` is assigned. Otherwise
 * abort any in-progress rebase and end at `report` with a clear reason.
 * Never logs or returns providers.json content. `homeDir` is injectable for tests.
 */
export async function gate(ctx: CodeNodeContext, homeDir?: string): Promise<{ branch: Branch } & Output> {
  let reason: string;
  try {
    if (await codingRoleResolves(homeDir)) {
      ctx.setSummary("@coding role resolves → resolver agent");
      return { branch: "ok", reason: "@coding role resolves" };
    }
    reason = "no @coding role assigned — resolver agent skipped (assign it in the dashboard Roles panel)";
  } catch {
    reason = "role check unavailable — cannot resolve @coding; resolver agent skipped";
  }
  if (await rebaseInProgress(ctx)) {
    const abort = await sh("git rebase --abort", ctx, 60_000);
    reason += abort.ok ? "; rebase aborted" : "; rebase abort FAILED — finish or abort it by hand";
  }
  setDetail(ctx.cwd, reason);
  logFailure(ctx, "gate", "@coding role check", reason);
  ctx.setSummary(reason);
  return { branch: "no-role", reason };
}

export default async function (_input: Input, ctx: CodeNodeContext): Promise<{ branch: Branch } & Output> {
  return gate(ctx);
}
