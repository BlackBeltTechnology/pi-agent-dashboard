/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1). Settings search query time (19.132 AP3), moved out of the
 * blocking suite: a wall-clock bound is a budget, not a behaviour.
 * See changes: redesign-settings-ux-and-onboarding (AP3), migrate-budget-assertions.
 */
import { describe, expect, it } from "vitest";
import { SETTINGS_GROUPS, SETTINGS_PAGES } from "../../pages/registry.js";
import type { RailModel } from "../../shell/rail-model.js";
import { pluginSearchEntries, SEARCH_ENTRIES } from "../settings-index-data.js";
import { settingsSearchPages } from "../search-pages.js";
import { searchSettings } from "../settings-search.js";

const model = (addons: Array<{ id: string; label: string }> = []): RailModel => ({
  groups: SETTINGS_GROUPS.map((g) => ({ id: g.id, label: g.label, items: SETTINGS_PAGES.filter((p) => p.group === g.id).map((p) => ({ key: p.id, path: `/settings/${p.id}`, label: p.label, icon: p.icon })) })),
  addons: { label: "Add-on settings", items: addons.map((a) => ({ key: `plugins/${a.id}`, path: `/settings/plugins/${a.id}`, label: a.label, icon: "", pluginId: a.id })) },
});
const pages = (addons?: Array<{ id: string; label: string }>) => settingsSearchPages(model(addons));

describe("19.132 AP3 query time", () => {
  it("p95 over 200 queries of 1-3 words stays within 50 ms (full index, 20 add-on pages)", () => {
    const addons = Array.from({ length: 20 }, (_, i) => ({ id: `addon-${i}`, label: i === 0 ? "Gmail" : `Add-on ${i}` }));
    const p = pages(addons);
    const vocab = ["tunnel", "port", "heap", "oom", "theme", "qr", "code", "memory", "limit", "session", "card", "key", "sign", "in", "device", "pair", "gmail", "add-on", "model", "proxy"];
    const times: number[] = [];
    for (let i = 0; i < 200; i++) {
      const n = (i % 3) + 1;
      const q = Array.from({ length: n }, (_, j) => vocab[(i * 7 + j * 3) % vocab.length]).join(" ");
      const t0 = performance.now();
      searchSettings(q, p);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]).toBeLessThanOrEqual(50);
  });

  // See change: settings-hotfix (#S8): 20 add-on pages at the max 50 entries x 10 keywords.
  it("p95 per keystroke stays within 50 ms with 20 add-on pages at max plugin entries", () => {
    const addons = Array.from({ length: 20 }, (_, i) => ({ id: `addon-${i}`, label: i === 0 ? "Gmail" : `Add-on ${i}` }));
    const rows = addons.map((a, i) => ({
      id: a.id,
      displayName: a.label,
      status: { enabled: true, loaded: true },
      searchEntries: Array.from({ length: 50 }, (_, j) => ({
        label: `Setting ${i}-${j} label`,
        configKey: `key.${i}.${j}`,
        keywords: Array.from({ length: 10 }, (_, k) => `kw${j}x${k}`),
      })),
    }));
    const p = pages(addons);
    const entries = [...SEARCH_ENTRIES, ...pluginSearchEntries(rows)];
    const vocab = ["setting", "label", "key", "kw3x4", "gmail", "port", "tunnel", "add-on", "memory", "7", "model"];
    const times: number[] = [];
    for (let n = 1; n <= 3; n++) {
      for (let i = 0; i < 50; i++) {
        const q = Array.from({ length: n }, (_, j) => vocab[(i * 5 + j * 3) % vocab.length]).join(" ");
        const t0 = performance.now();
        searchSettings(q, p, {}, entries);
        times.push(performance.now() - t0);
      }
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]).toBeLessThanOrEqual(50);
  });
});
