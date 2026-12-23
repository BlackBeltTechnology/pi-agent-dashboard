/** Two branches of a `World`, and the merge or rebase that `resolve` settles. */
import { FakeClock } from "./fakes.js";
import type { World } from "./world.js";
import type { Tickets } from "../src/api/types.js";

export const DEVELOP = "develop";
export const FEATURE = "feature";

/** Handle whose operations are dated `HH:MM` of the test's day. */
export const at = (world: World, time: string): Promise<Tickets> => world.open({}, world.seams({ clock: new FakeClock(Date.parse(`2026-12-03T${time}:00Z`)) }));

/** Commit work on a branch cut from the current `develop`, then come back to the branch. */
export async function branches(world: World, steps: { develop?: () => unknown; feature?: () => unknown }): Promise<void> {
  if (world.tryGit("rev-parse", "--verify", "-q", FEATURE).status !== 0) world.git("branch", FEATURE);
  for (const [branch, step] of [[DEVELOP, steps.develop], [FEATURE, steps.feature]] as const) {
    if (!step) continue;
    world.git("switch", "-q", branch);
    await step();
    world.commit(branch);
    if (branch === DEVELOP) world.git("push", "-q", "origin", DEVELOP);
  }
  world.git("switch", "-q", FEATURE);
}

/** `git merge origin/develop` into the feature branch, left uncommitted. */
export function merge(world: World): void {
  const { status, stderr } = world.tryGit("merge", "-q", "--no-ff", "--no-commit", `origin/${DEVELOP}`);
  if (status !== 0 && !world.exists(".git/MERGE_HEAD")) throw new Error(`the merge did not start: ${stderr}`);
}

/** Stage what `resolve` left and commit the merge. */
export function finish(world: World): void {
  world.git("add", "-A");
  world.git("commit", "-q", "--no-edit");
}
