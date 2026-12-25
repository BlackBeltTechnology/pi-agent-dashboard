// Part of the pi-blackhole fork; not upstream code.
/**
 * Bounds the regexes a model passes to `recall` (change: adopt-pi-blackhole-0-6, test-plan #X1).
 *
 * A query term with operators is compiled as written and matched on the session thread, so one term
 * with catastrophic backtracking (`(a+)+$`) would hang the session. JavaScript cannot interrupt a
 * running match, except inside `node:vm`, whose timeout also stops the functions the script calls.
 */
import vm from "node:vm";

/** Wall-clock budget for matching the regex terms of one search. */
export const REGEX_MATCH_BUDGET_MS = 75;

/** Longer regex terms are searched as literal text. */
export const REGEX_TERM_MAX_CHARS = 512;

const sandbox = vm.createContext(Object.create(null) as Record<string, unknown>);
const callWork = new vm.Script("work()");

/** Run `work` on this thread; false when it ran out of `budgetMs` (it was stopped) or threw. */
export function completesWithin(work: () => void, budgetMs: number): boolean {
  sandbox.work = work;
  try {
    callWork.runInContext(sandbox, { timeout: budgetMs });
    return true;
  } catch {
    return false;
  } finally {
    sandbox.work = undefined;
  }
}
