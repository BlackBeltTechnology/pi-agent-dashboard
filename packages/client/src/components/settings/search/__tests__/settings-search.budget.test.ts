/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Search keeps up with typing: the median of 20 `searchSettings` calls over the full index (built-in entries
 * plus 20 add-on pages with entries) stays under 50 ms, for an exact query (test-plan #P1) and for a query
 * whose long words only match one edit away (fuzzy path, test-plan #P2). Node-listed like `settings-search.test.ts`.
 * See change: settings-search-coverage (tasks 3.6, 3.7).
 */
import { describe, expect, it } from "vitest";
import { SETTINGS_GROUPS, SETTINGS_PAGES } from "../../pages/registry.js";
import type { RailModel } from "../../shell/rail-model.js";
import { settingsSearchPages } from "../search-pages.js";
import { pluginSearchEntries, SEARCH_ENTRIES } from "../settings-index-data.js";
import { searchSettings } from "../settings-search.js";

const ADDONS = Array.from({ length: 20 }, (_, i) => ({ id: i === 0 ? "gmail" : `addon-${i}`, label: i === 0 ? "Gmail" : `Add-on ${i}` }));
const model: RailModel = {
  groups: SETTINGS_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    items: SETTINGS_PAGES.filter((p) => p.group === g.id).map((p) => ({ key: p.id, path: `/settings/${p.id}`, label: p.label, icon: p.icon })),
  })),
  addons: { label: "Add-on settings", items: ADDONS.map((a) => ({ key: `plugins/${a.id}`, path: `/settings/plugins/${a.id}`, label: a.label, icon: "", pluginId: a.id })) },
};
const pages = settingsSearchPages(model);
const rows = ADDONS.map((a) => ({
  id: a.id,
  displayName: a.label,
  status: { enabled: true, loaded: true },
  searchEntries: Array.from({ length: 8 }, (_, j) => ({ label: `${a.label} option ${j} limit`, configKey: `opt${j}Setting`, keywords: ["server", "memory", `kw${j}`] })),
}));
const entries = [...SEARCH_ENTRIES, ...pluginSearchEntries(rows)];

function medianMs(query: string): number {
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const t0 = performance.now();
    searchSettings(query, pages, {}, entries);
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return times[10];
}

describe("searchSettings budget", () => {
  it("P1 an exact 3-word query: median < 50 ms", () => {
    expect(medianMs("server port tunnel")).toBeLessThan(50);
  });
  it("P2 a 3-word typo query (fuzzy path): median < 50 ms", () => {
    expect(medianMs("sesison memmory limitz")).toBeLessThan(50);
  });
});
