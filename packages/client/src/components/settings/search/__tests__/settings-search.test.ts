/**
 * Settings search index + ranking (no DOM). Test names carry the tasks.md scenario id and the
 * test-plan row. See change: redesign-settings-ux-and-onboarding (tasks 9.1, 19.37, 19.38, 19.132).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { FOLDER_SETTINGS_PAGES } from "../../pages/folder-registry.js";
import { SETTINGS_GROUPS, SETTINGS_PAGES } from "../../pages/registry.js";
import type { RailModel } from "../../shell/rail-model.js";
import { folderSearchPages, settingsSearchPages } from "../search-pages.js";
import { pluginSearchEntries, SEARCH_ENTRIES, type SearchEntry } from "../settings-index-data.js";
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
    expect(find(hits, "Pair a device")?.heading).toBe("Security & access › Remote access");
    expect(find(hits, "Pair a device")?.section).toBe("Devices");
    const phone = find(hits, "Pair your phone (optional)");
    expect(phone?.heading).toBe("Get started");
    expect(phone?.kind).toBe("setup");
  });
  it("finds a config key under Remote access › On my Wi-Fi with the key shown", () => {
    const hit = find(searchSettings("bypassHosts", pages()), "Hosts that skip sign-in");
    expect(hit?.heading).toBe("Security & access › Remote access");
    expect(hit?.section).toBe("On my Wi-Fi");
    expect(hit?.keyName).toBe("auth.bypassHosts");
    expect(hit?.field).toEqual({ id: "trusted-networks", label: "Hosts that skip sign-in", advanced: false });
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


// See change: settings-hotfix (test-plan #S6): plugin `searchEntries` merged for loaded, enabled plugins only.
describe("plugin searchEntries merge (S6)", () => {
  const subagents = JSON.parse(readFileSync(resolve(__dirname, "../../../../../../subagents-plugin/package.json"), "utf8"))["pi-dashboard-plugin"];
  const row = (id: string, displayName: string, status: { enabled: boolean; loaded: boolean } | null, searchEntries?: unknown[]) => ({
    id,
    displayName,
    status,
    searchEntries: searchEntries as never,
  });
  const rows = [
    row("subagents", "Subagents", { enabled: true, loaded: true }, subagents.searchEntries),
    row("zebra-on", "Zebra On", { enabled: true, loaded: true }, [{ label: "Zebra knob", keywords: ["stripe"] }]),
    row("zebra-off", "Zebra Off", { enabled: false, loaded: true }, [{ label: "Zebra knob" }]),
    row("zebra-unloaded", "Zebra Unloaded", { enabled: true, loaded: false }, [{ label: "Zebra knob" }]),
    row("plain", "Plain Addon", { enabled: true, loaded: true }),
  ];
  const ids = ["subagents", "zebra-on", "zebra-off", "zebra-unloaded", "plain"];
  const p = pages(ids.map((id) => ({ id, label: rows.find((r) => r.id === id)?.displayName ?? id })));
  const entries = [...SEARCH_ENTRIES, ...pluginSearchEntries(rows)];
  const q = (s: string) => searchSettings(s, p, {}, entries);

  it("finds the real Subagents entry under Add-on settings › Subagents with its key", () => {
    const hit = find(q("inherit context"), "Share the parent conversation");
    expect(hit?.heading).toBe("Add-on settings › Subagents");
    expect(hit?.keyName).toBe("inheritContext");
    expect(hit?.field?.configKey).toBe("inheritContext");
    expect(hit?.pageKey).toBe("plugins/subagents");
  });
  it("finds another field by its key", () => {
    expect(find(q("maxConcurrent"), "Max parallel subagents")?.field?.configKey).toBe("maxConcurrent");
  });
  it("keywords are case-insensitive", () => {
    expect(find(q("INHERIT"), "Share the parent conversation")).toBeDefined();
  });
  it("an entry is searchable only for a loaded, enabled plugin", () => {
    const heads = q("zebra").filter((h) => h.label === "Zebra knob").map((h) => h.pageKey);
    expect(heads).toEqual(["plugins/zebra-on"]);
  });
  it("an add-on page with no entries is still found by title", () => {
    expect(q("plain addon").some((h) => h.kind === "page" && h.pageKey === "plugins/plain")).toBe(true);
  });
  it("an entry without configKey has no field jump target", () => {
    expect(find(q("zebra"), "Zebra knob")?.field).toBeUndefined();
  });
});
