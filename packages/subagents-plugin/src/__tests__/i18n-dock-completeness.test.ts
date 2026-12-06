/**
 * The subagents plugin owns the composer-dock `dock*` row strings: every key its
 * dock row passes to `t(...)` exists in both plugin locales (zh-CN, hu).
 * Moved from `packages/client/src/__tests__/i18n-dock-completeness.test.ts` (same
 * assertions) so the core suite has no path edge to this package.
 * See change: add-composer-dock (task 9.4); externalize-flows-and-subagents (task 5.4).
 *
 * @structural-pin the catalog is a TS object literal read as text; the call-site keys are only knowable from source
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const SRC = path.resolve(__dirname, "..");
const read = (p: string) => fs.readFileSync(p, "utf-8");

describe("subagents plugin dock i18n completeness", () => {
  it("subagents-plugin dock row strings are in both plugin locales", () => {
    const pluginSrc = read(path.resolve(SRC, "i18n.ts"));
    const rows = read(path.resolve(SRC, "client/SubagentDockGroup.tsx"));
    const used = [...rows.matchAll(/\bt\(\s*"(dock\w+)"/g)].map((m) => m[1] as string);
    expect(used.length).toBeGreaterThan(0);
    for (const key of new Set(used)) {
      // once per locale block (zh-CN, hu)
      expect(pluginSrc.split(`${key}:`).length - 1, key).toBe(2);
    }
  });
});
