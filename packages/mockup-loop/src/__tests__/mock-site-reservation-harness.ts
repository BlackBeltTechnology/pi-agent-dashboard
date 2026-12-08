/**
 * Shared harness of `mock-site-reservation-wait.test.ts` (blocking: case (c), fake clock) and
 * `mock-site-reservation-wait.budget.test.ts` (timed cases (a)(b)): a fake pi host whose `mock-site:base-reservation`
 * emit records `{ at, probe }`, the fixture-root list, and the run count. The `vi.mock("node:child_process")` spawn
 * recorder is hoisted per file and therefore repeated in each file. See change: migrate-budget-assertions (B-mockup-03).
 */
import * as fs from "node:fs";
import frontendMockupLoop from "../extension.js";

type Tool = { name: string; execute: (id: string, p: any) => Promise<{ content: { text: string }[]; details: any }> };
export type Probe = { port: number; pending?: Promise<unknown>; signal: AbortSignal };
export function fakePi(onProbe?: (p: Probe) => void) {
  const tools = new Map<string, Tool>();
  const emitted: { at: number; probe: Probe }[] = [];
  const pi: any = {
    registerTool: (t: Tool) => tools.set(t.name, t),
    registerCommand() {},
    on() {},
    // Only the base-reservation probe: `mockup:served` (R4) is a separate event with its own tests.
    events: { emit: (c: string, d: Probe) => { if (c !== "mock-site:base-reservation") return; emitted.push({ at: Date.now(), probe: d }); onProbe?.(d); } },
  };
  frontendMockupLoop(pi);
  return { tool: tools.get("serve_mock_site")!, emitted };
}
export const roots: string[] = [];
export const removeRoots = (): void => {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
};
export const RUNS = 3;
