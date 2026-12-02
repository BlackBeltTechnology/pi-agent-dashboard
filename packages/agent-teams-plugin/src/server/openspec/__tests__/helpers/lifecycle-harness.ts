/**
 * Harness shared by the blocking `lifecycle.test.ts` and its budget copy `lifecycle.budget.test.ts`: the
 * 50-change launch / lock / complete / gone cycle over the fake host and the `FakeClock` runtime.
 * See change: migrate-budget-assertions (B-teams-24).
 */
import v8 from "node:v8";
import vm from "node:vm";
import { expect } from "vitest";
import { createGroupEnv, type GroupEnv } from "../launcher-env.js";

export const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
export const N = 50; // maxTasks: the most tasks one team can hold
const LOCK_CYCLES_PER_CHANGE = 4; // 50 × 4 = 200 lock cycles

export function gc(): () => void {
  v8.setFlagsFromString("--expose_gc");
  return vm.runInNewContext("gc") as () => void;
}

/** A launched member gets a live session so it can use the lock lane. */
export function live(e: GroupEnv, name: string): void {
  if (!e.fake.sessions?.has?.(`S-${name}`)) e.fake.addSession(`S-${name}`, { cwd: e.cwd });
  e.rt.store.patchMember(e.gteam.id, name, { sessionId: `S-${name}`, status: "busy" });
}

export const names = Array.from({ length: N }, (_, i) => `c${String(i).padStart(2, "0")}`);

/** Run every change through launch → lock cycles → complete → member gone, one after the other (the cap frees slots). */
export async function runAll(e: GroupEnv): Promise<{ lockCycles: number }> {
  await e.run();
  let lockCycles = 0;
  for (const c of names) {
    await settle();
    expect(e.launched(c)?.state, c).toBe("launched");
    live(e, `os-${c}`);
    for (let k = 0; k < LOCK_CYCLES_PER_CHANGE; k++) {
      expect((await e.call(`os-${c}`, "ResourceLock", { action: "acquire", name: "harness" })).ok).toBe(true);
      expect((await e.call(`os-${c}`, "ResourceLock", { action: "release", name: "harness" })).ok).toBe(true);
      lockCycles++;
    }
    e.complete(c);
    await settle();
    e.member(`os-${c}`, "gone");
    await settle();
  }
  return { lockCycles };
}

export async function bigEnv() {
  return createGroupEnv({ changes: names, pluginConfig: { maxTeammates: 5, openspecGroupParallel: 5, maxTasks: N } });
}
