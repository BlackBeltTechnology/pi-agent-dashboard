/** Key allocation: the highest number of the base ref, the working tree and the reservations, plus one (design D7). */
import { keyPrefix, LOCAL_KEY } from "../format/shapes.js";
import { usage } from "./errors.js";
import { checkRef } from "./guards.js";
import type { Operation } from "./operation.js";
import type { Registry } from "./registry.js";

/** Commit of a ref given by a caller. */
export async function commitOf(op: Operation, ref: string): Promise<string> {
  checkRef(ref);
  const commit = await op.gitValue(["rev-parse", "--verify", "--quiet", "--end-of-options", `${ref}^{commit}`]);
  if (!commit) throw usage(`the base ref \`${ref}\` does not resolve to a commit`, { ref });
  return commit;
}

export const DEFAULT_BASE = "refs/remotes/origin/HEAD";

/** The given ref, else the handle's, else `origin/HEAD`; `undefined` when only that last one is missing. */
export async function baseCommit(op: Operation, given: string | undefined): Promise<string | undefined> {
  const ref = given ?? op.tree.options.baseRef;
  if (ref !== undefined) return commitOf(op, ref);
  return op.gitValue(["rev-parse", "--verify", "--quiet", `${DEFAULT_BASE}^{commit}`]);
}

/** Names directly under `tickets/` of a commit; none when it has no such directory. */
export async function ticketNamesOf(op: Operation, commit: string): Promise<string[]> {
  const paths = await op.gitList(["ls-tree", "-z", "--name-only", commit, "tickets/"]);
  return paths.map((path) => path.slice("tickets/".length));
}

export function highest(keys: Iterable<string>, prefix: string): number {
  let max = 0;
  for (const key of keys) if (keyPrefix(key) === prefix) max = Math.max(max, Number(key.slice(prefix.length + 1)) || 0);
  return max;
}

/** `<prefix>-<number>`, as long as the format has a key for it. */
export function keyOf(prefix: string, number: number): string {
  const key = `${prefix}-${number}`;
  if (!LOCAL_KEY.test(key)) throw usage(`there is no key left after ${prefix}-${number - 1}`, { prefix });
  return key;
}

export function nextKey(op: Operation, prefix: string, base: readonly string[], registry: Registry | undefined): string {
  const reserved = registry?.reservations().map((r) => r.key) ?? [];
  return keyOf(prefix, highest([...base, ...op.ticketKeys(), ...reserved], prefix) + 1);
}
