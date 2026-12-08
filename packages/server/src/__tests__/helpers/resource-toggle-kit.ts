/**
 * Shared helpers of `resource-activation-toggle.test.ts` and its `resource-activation-toggle.budget.test.ts`
 * sibling: a skill fixture writer and the `applyResourceToggle` request wrapper. The default cwd comes from
 * each file's own `tmpDir` (module state each file reassigns in its own `beforeEach`).
 *
 * See change: migrate-budget-assertions (B-srv-121; design D3).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { applyResourceToggle, type ToggleResult } from "../../pi/resource-activation-toggle.js";

export function writeDirSkill(base: string, name: string): string {
  const dir = path.join(base, "skills", name);
  fs.mkdirSync(dir, { recursive: true });
  const p = path.join(dir, "SKILL.md");
  fs.writeFileSync(p, `---\nname: ${name}\ndescription: ${name}\n---\nbody`);
  return p;
}

export interface ToggleRequest {
  scope?: "local" | "global";
  cwd?: string;
  type?: "extension" | "skill" | "prompt" | "theme";
  filePath: string;
  enabled: boolean;
  packageSource?: string;
}

/** Build a `toggle(req)` whose default cwd is read lazily from the caller's `tmpDir`. */
export function makeToggle(defaultCwd: () => string): (req: ToggleRequest) => Promise<ToggleResult> {
  return (req) =>
    applyResourceToggle({
      scope: req.scope ?? "local",
      cwd: req.cwd ?? defaultCwd(),
      type: req.type ?? "skill",
      filePath: req.filePath,
      enabled: req.enabled,
      packageSource: req.packageSource,
    });
}

export function expectOk(res: ToggleResult) {
  if (!res.ok) throw new Error(`expected ok, got ${res.status}: ${res.error}`);
}
