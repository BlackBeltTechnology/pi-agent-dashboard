/**
 * World + helpers shared by the blocking `inproc-performance.test.ts` and its budget copy
 * `inproc-performance.budget.test.ts`: real driver ↔ real lead host over the contract double, fake clock.
 * See change: migrate-budget-assertions (X-teams-02).
 */
import { createInProcPair, type InProcPair } from "../../../__tests__/harness/inproc-pair.js";
import type { SteerCommand } from "../../../shared/inproc-protocol.js";
import type { Mail } from "../../../shared/types.js";

export async function world(members: string[], opts: Parameters<typeof createInProcPair>[0] = {}): Promise<InProcPair> {
  // A flood of 8 KB mails must measure the command channel, not the mail log's own compaction (its default cap is 2 MiB).
  const pair = createInProcPair({ host: { double: { maxConcurrent: 8 } }, store: { maxMailLogBytes: () => 256 * 1024 * 1024 }, ...opts });
  await pair.start();
  for (const m of members) {
    pair.reserve(m);
    await pair.spawn(m);
    pair.store.patchMember(pair.team.id, m, { status: "busy" });
  }
  return pair;
}
export const mailTo = (pair: InProcPair, to: string, text: string): Mail => pair.store.appendMail(pair.team.id, { from: "lead", to, kind: "message", text, wake: true }) as Mail;
export const steers = (pair: InProcPair): SteerCommand[] => pair.cmds().filter((c) => c.cmd === "steer") as SteerCommand[];
/** Turn the promise queue until `done()` (a long chain of acks needs many turns). */
export async function until(pair: InProcPair, done: () => boolean, max = 20_000): Promise<void> {
  for (let i = 0; i < max && !done(); i++) {
    await pair.settle();
    if (i % 25 === 24) await macrotask(); // the mail log persists to disk: let its real I/O drain instead of piling up behind microtasks
  }
}
export const macrotask = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
