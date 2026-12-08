/**
 * The subagents plugin owns the composer-dock `dock*` row strings: every key its
 * dock row passes to `t(...)` exists in both plugin locales (zh-CN, hu).
 * Moved from `packages/client/src/__tests__/i18n-dock-completeness.test.ts` (same
 * assertions) so the core suite has no path edge to this package.
 * See change: add-composer-dock (task 9.4); externalize-flows-and-subagents (task 5.4);
 * dock-background-roster-rows (test-plan #E16: `DockRosterRow.tsx` + `rowOpenDisabledReason`).
 *
 * @structural-pin the catalog is a TS object literal read as text; the call-site keys are only knowable from source
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "..");
const read = (p: string) => fs.readFileSync(p, "utf-8");

/** Keys used by `t("dock…")` in `files`; each must appear once per locale block (zh-CN, hu). */
const missingDockKeys = (pluginSrc: string, files: string[], extra: string[] = []): string[] => {
  const used = files.flatMap((f) => [...read(path.resolve(SRC, f)).matchAll(/\bt\(\s*"(dock\w+)"/g)].map((m) => m[1] as string));
  return [...new Set([...used, ...extra])].filter((key) => pluginSrc.split(`${key}:`).length - 1 !== 2);
};

const DOCK_MODULES = ["client/SubagentDockGroup.tsx", "client/DockRosterRow.tsx"];
// See change: dock-background-roster-rows (test-plan #E16): the roster row's stated Open reason.
const EXTRA_KEYS = ["rowOpenDisabledReason"];

describe("subagents plugin dock i18n completeness", () => {
  it("subagents-plugin dock row strings are in both plugin locales", () => {
    const pluginSrc = read(path.resolve(SRC, "i18n.ts"));
    const used = DOCK_MODULES.flatMap((f) => [...read(path.resolve(SRC, f)).matchAll(/\bt\(\s*"(dock\w+)"/g)]);
    expect(used.length).toBeGreaterThan(0);
    expect(read(path.resolve(SRC, "client/DockRosterRow.tsx"))).toMatch(/\bt\(\s*"dockShowFullQuestion"/);
    expect(missingDockKeys(pluginSrc, DOCK_MODULES, EXTRA_KEYS)).toEqual([]);
  });

  it("removing one locale entry is caught (#E16)", () => {
    const pluginSrc = read(path.resolve(SRC, "i18n.ts"));
    for (const key of ["dockQueuedOpenReason", "rowOpenDisabledReason"]) {
      const cut = pluginSrc.replace(new RegExp(`\\n\\s*${key}:[^\\n]*`), "");
      expect(missingDockKeys(cut, DOCK_MODULES, EXTRA_KEYS)).toContain(key);
    }
  });
});
