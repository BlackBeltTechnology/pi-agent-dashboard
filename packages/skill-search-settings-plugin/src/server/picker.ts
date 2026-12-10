/**
 * skill-search-settings · the pinned picker's offered list: GLOBAL-scope skills only (user skills and globally
 * installed packages; never the server working directory's project skills), de-duplicated by name. Names that
 * fail pi's name rules are listed with `valid: false` and a reason code.
 *
 * See change: add-context-manager-skill-search (design D9; task 9.2).
 */
import type { PiResource, PiResourcesResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { skillNameProblem } from "../shared/skills-settings.js";

export interface PickerSkill {
  name: string;
  description: string;
  valid: boolean;
  /** Machine code of the broken name rule when `valid` is false. */
  reason?: string;
}

export function pickerSkills(result: PiResourcesResult): PickerSkill[] {
  const seen = new Map<string, PickerSkill>();
  const add = (r: PiResource): void => {
    if (r.enabled === false || seen.has(r.name)) return;
    const reason = skillNameProblem(r.name);
    seen.set(r.name, { name: r.name, description: r.description ?? "", valid: reason === undefined, ...(reason ? { reason } : {}) });
  };
  for (const r of result.global?.skills ?? []) add(r);
  for (const p of result.packages ?? []) {
    if (p.scope === "local") continue;
    for (const r of p.resources?.skills ?? []) add(r);
  }
  return [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
}
