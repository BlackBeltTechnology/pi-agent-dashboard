/** Git state of the board's top bar, from local refs only (design D8). */
import {
  GIT_READONLY_BRANCH,
  GIT_READONLY_CHANGED_PATHS,
  GIT_READONLY_NEWER_COMMITS,
  GIT_READONLY_PREFIX,
  GIT_READONLY_SHORT_HEAD,
} from "@blackbelt-technology/pi-dashboard-shared/platform/git.js";
import { runAsync } from "@blackbelt-technology/pi-dashboard-shared/platform/runner.js";
import { compareKeys, TICKET_KEY } from "../shared/keys.js";
import type { HeaderResponse } from "../shared/types.js";

const TICKETS = "tickets/";

/** Everything is left out outside git, and when git is missing, fails or takes too long. */
export async function gitHeader(root: string): Promise<Omit<HeaderResponse, "liveUpdates">> {
  const input = { cwd: root };
  const [prefix, branch, changed, newer] = await Promise.all([
    runAsync(GIT_READONLY_PREFIX, input, input),
    runAsync(GIT_READONLY_BRANCH, input, input),
    runAsync(GIT_READONLY_CHANGED_PATHS, { ...input, path: TICKETS }, input),
    runAsync(GIT_READONLY_NEWER_COMMITS, { ...input, ref: "origin/HEAD", path: TICKETS }, input),
  ]);
  if (!prefix.ok || !branch.ok || !changed.ok) return {};
  let name = branch.value;
  if (name === undefined) {
    const head = await runAsync(GIT_READONLY_SHORT_HEAD, input, input);
    if (!head.ok) return {};
    name = head.value;
  }
  const base = `${prefix.value}${TICKETS}`;
  const keys = changed.value.flatMap((p) => (p.startsWith(base) ? [p.slice(base.length).split("/")[0]] : [])).filter((key) => TICKET_KEY.test(key));
  return {
    ...(name === undefined ? {} : { branch: name }),
    uncommitted: [...new Set(keys)].sort(compareKeys),
    ...(newer.ok ? { defaultBranchNewer: newer.value > 0 } : {}),
  };
}
