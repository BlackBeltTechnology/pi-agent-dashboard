/**
 * Settings search index + ranking (no DOM). Test names carry the tasks.md scenario id and the
 * test-plan row. See change: redesign-settings-ux-and-onboarding (tasks 9.1, 19.37, 19.38, 19.132).
 */
import { describe, expect, it } from "vitest";
import { FOLDER_SETTINGS_PAGES } from "../../pages/folder-registry.js";
import { SETTINGS_GROUPS, SETTINGS_PAGES } from "../../pages/registry.js";
import type { RailModel } from "../../shell/rail-model.js";
import { folderSearchPages, settingsSearchPages } from "../search-pages.js";
import type { SearchEntry } from "../settings-index-data.js";
import { SEARCH_RESULT_CAP, searchSettings } from "../settings-search.js";

const model = (addons: Array<{ id: string; label: string }> = []): RailModel => ({
  groups: SETTINGS_GROUPS.map((g) => ({
    id: g.id,
    label: g.label,
    items: SETTINGS_PAGES.filter((p) => p.group === g.id).map((p) => ({ key: p.id, path: `/settings/${p.id}`, label: p.label, icon: p.icon })),
  })),
  addons: { label: "Add-on settings", items: addons.map((a) => ({ key: `plugins/${a.id}`, path: `/settings/plugins/${a.id}`, label: a.label, icon: "", pluginId: a.id })) },
});
const pages = (addons?: Array<{ id: string; label: string }>) => settingsSearchPages(model(addons));
const find = (hits: ReturnType<typeof searchSettings>, label: string) => hits.find((h) => h.label === label);

describe("19.37 AE37 what search finds", () => {
  it("finds the pairing setup by help text: Devices and Get started", () => {
    const hits = searchSettings("qr code", pages());
    expect(find(hits, "Pair a device")?.heading).toBe("Security & access › Devices");
    const phone = find(hits, "Pair your phone (optional)");
    expect(phone?.heading).toBe("Get started");
    expect(phone?.kind).toBe("setup");
  });
  it("finds a config key under Devices › Advanced with the key shown", () => {
    const hit = find(searchSettings("bypassHosts", pages()), "Hosts that skip sign-in");
    expect(hit?.heading).toBe("Security & access › Devices");
    expect(hit?.section).toBe("Advanced");
    expect(hit?.keyName).toBe("auth.bypassHosts");
    expect(hit?.field).toEqual({ id: "bypass-hosts", label: "Hosts that skip sign-in", advanced: true });
  });
  it("lists one word under every matching page", () => {
    const headings = new Set(searchSettings("port", pages()).map((h) => h.heading));
    expect(headings.has("System › Server")).toBe(true);
    expect(headings.has("Models › Model proxy")).toBe(true);
  });
  it("matches the heap keyword with the reason and the key", () => {
    const hit = find(searchSettings("oom", pages()), "Memory limit per session (MB)");
    expect(hit?.why).toBe("matches “oom”");
    expect(hit?.keyName).toBe("sessionHeap.maxOldSpaceMb");
  });
  it("is case-insensitive", () => {
    const ids = (q: string) => searchSettings(q, pages()).map((h) => h.id);
    expect(ids("TUNNEL")).toEqual(ids("tunnel"));
    expect(ids("tunnel")[0]).toBe("tunnel");
  });
  it("finds a page title and an add-on page; one loaded after the static index was built", () => {
    expect(searchSettings("flows", pages())).toEqual([]);
    const hit = searchSettings("flows", pages([{ id: "flows", label: "Flows" }]))[0];
    expect(hit).toMatchObject({ kind: "page", pageKey: "plugins/flows", heading: "Add-on settings › Flows", path: "/settings/plugins/flows" });
  });
  it("marks a field whose config key changed in the draft", () => {
    const hits = searchSettings("oom", pages(), { changedKeys: new Set(["sessionHeap.maxOldSpaceMb"]) });
    expect(find(hits, "Memory limit per session (MB)")?.changed).toBe(true);
    expect(find(hits, "Server memory limit (MB)")?.changed).toBe(false);
  });
  it("Folder settings: only that folder's pages (no Server hit)", () => {
    const folder = folderSearchPages(FOLDER_SETTINGS_PAGES, (p) => `/folder/x/settings/${p}`);
    const hits = searchSettings("card", folder);
    expect(hits.length).toBeGreaterThan(0);
    const allowed = new Set<string>(FOLDER_SETTINGS_PAGES.map((p) => p.id));
    for (const h of hits) expect(allowed.has(h.pageKey)).toBe(true);
    expect(searchSettings("heap", folder)).toEqual([]);
  });
});

describe("19.38 AE38 cap and rank", () => {
  const entry = (i: number, label: string, hint: string): SearchEntry => ({ id: `e${i}`, page: "chat", section: "S", label, hint, kw: [] });
  const fixture = (n: number): SearchEntry[] => [
    entry(0, "Gizmo word", "x"),
    ...Array.from({ length: n - 1 }, (_, i) => entry(i + 1, `Other ${i}`, "explains the gizmo")),
  ];
  const chat = [{ key: "chat", label: "Chat", group: "Workspace", path: "/settings/chat" }];
  it.each([[11, 11], [12, 12], [13, 12]])("%i matches -> %i results, label match first", (n, expected) => {
    const hits = searchSettings("gizmo", chat, {}, fixture(n));
    expect(hits).toHaveLength(expected);
    expect(hits[0].label).toBe("Gizmo word");
    expect(SEARCH_RESULT_CAP).toBe(12);
  });
});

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
});
