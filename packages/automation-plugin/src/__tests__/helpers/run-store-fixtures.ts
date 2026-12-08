/**
 * Run-store fixtures shared by `run-store.test.ts` and `run-store.budget.test.ts`.
 * See change: migrate-budget-assertions (B-automation-03, M-automation-01).
 */
import fs from "node:fs";
import path from "node:path";

/** Seed `count` parent runs, each with one child run (`2 × count` records) under `<base>/.pi/automation/runs`. */
export function seedFamilies(base: string, count: number): void {
  const root = path.join(base, ".pi", "automation", "runs");
  for (let i = 0; i < count; i++) {
    const pid = `p-${String(i).padStart(3, "0")}`;
    const cid = `${pid}-c`;
    const pdir = path.join(root, pid);
    fs.mkdirSync(path.join(pdir, cid), { recursive: true });
    fs.writeFileSync(path.join(pdir, "run.json"), JSON.stringify({ runId: pid, name: "n", status: "done", startedAt: i, dir: pdir, children: [cid] }));
    fs.writeFileSync(path.join(pdir, cid, "run.json"), JSON.stringify({ runId: cid, name: "n", status: "done", startedAt: i, dir: path.join(pdir, cid), parentRunId: pid }));
  }
}
