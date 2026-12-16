/**
 * Settings page registry, alias table, last-page memory, rail model and add-on page grouping (no DOM
 * beyond jsdom's `localStorage`). Test names carry the tasks.md scenario id and the test-plan row.
 * See change: redesign-settings-ux-and-onboarding (tasks 8.2-8.4; 19.1, 19.3-19.5, 19.7, 19.9, 19.10, 19.16, 19.191).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RESERVED_SETTINGS_LABELS, resolveSettingsPlacements, resolveSettingsPromotions } from "../../../../lib/settings-promotions.js";
import { buildRailModel } from "../../shell/rail-model.js";
import { computeAddonSettingsPages } from "../addon-pages.js";
import { SETTINGS_PAGE_COMPONENTS } from "../page-components.js";
import {
  DEFAULT_SETTINGS_PAGE, LAST_PAGE_STORAGE_KEY, lastSettingsPageScroll, readLastSettingsPage, resolveSettingsRoute,
  SETTINGS_ALIAS_SCROLL, SETTINGS_GROUPS, SETTINGS_PAGE_ALIASES, SETTINGS_PAGES, settingsPath, writeLastSettingsPage,
} from "../registry.js";

const tr = (_k: string, _p: unknown, fallback: string) => fallback;
const rail = (over: Partial<Parameters<typeof buildRailModel>[0]> = {}) =>
  buildRailModel({ t: tr as never, addonPages: [], promotedModelPages: [], addonIssueCount: 0, servicesNeedingAttention: 0, ...over });

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("19.1 AE1 rail groups and order", () => {
  it("builds exactly the six groups, in importance order, with the pages in order", () => {
    const m = rail();
    expect([...m.groups.map((g) => g.label), m.addons.label]).toEqual(["Models", "Extend", "Workspace", "Security & access", "System", "Add-on settings"]);
    const labels = (id: string) => m.groups.find((g) => g.id === id)?.items.map((i) => i.label);
    expect(labels("models")).toEqual(["Providers", "Default model & roles", "Model proxy"]);
    expect(labels("extend")).toEqual(["Add-ons", "Library", "Services", "OpenSpec"]);
    expect(labels("workspace")).toEqual(["Appearance", "Chat", "Session cards", "Sessions", "Agent instructions"]);
    expect(labels("security")).toEqual(["Overview", "Remote access", "Folder access", "Secrets"]);
    expect(labels("system")).toEqual(["pi", "Server", "Other dashboards", "Developer"]);
  });
  it("labels no group or page General", () => {
    const m = rail();
    const all = [...m.groups.map((g) => g.label), ...m.groups.flatMap((g) => g.items.map((i) => i.label))];
    expect(all.filter((l) => /\bGeneral\b/.test(l))).toEqual([]);
  });
  it("registers a component and a header sentence for every page", () => {
    for (const p of SETTINGS_PAGES) expect(SETTINGS_PAGE_COMPONENTS[p.id], p.id).toBeTypeOf("function");
    expect(new Set(SETTINGS_PAGES.map((p) => p.group))).toEqual(new Set(SETTINGS_GROUPS.map((g) => g.id)));
  });
});

describe("19.3 AE3 canonical and legacy settings URLs", () => {
  const cases: [string, string | undefined, string][] = [
    ["general", undefined, "/settings/appearance"],
    ["security", undefined, "/settings/security-overview"],
    ["gateway", undefined, "/settings/remote-access"],
    ["remote", undefined, "/settings/other-dashboards"],
    ["servers", undefined, "/settings/other-dashboards"],
    ["access", undefined, "/settings/folder-access"],
    ["vault", undefined, "/settings/secrets"],
    ["pi-settings", undefined, "/settings/pi"],
    ["instructions", undefined, "/settings/agent-instructions"],
    ["network", undefined, "/settings/remote-access"],
    ["pairing", undefined, "/settings/remote-access"],
    ["devices", undefined, "/settings/remote-access"],
    ["advanced", undefined, "/settings/developer"],
    ["packages", undefined, "/settings/add-ons"],
    ["addons", undefined, "/settings/add-ons"],
    ["extensions", undefined, "/settings/add-ons"],
    ["plugins", undefined, "/settings/add-ons"],
    ["runtimes", undefined, "/settings/services/runtimes"],
    ["skills", undefined, "/settings/library/skills"],
    ["agents", undefined, "/settings/library/agents"],
    ["prompts", undefined, "/settings/library/prompts"],
    ["themes", undefined, "/settings/library/themes"],
  ];
  it.each(cases)("%s %s → %s", (page, sub, to) => {
    const r = resolveSettingsRoute(page, sub);
    expect(r && settingsPath(r)).toBe(to);
    // an alias is a different page id than the one typed, so the panel `replace`-navigates
    expect(r?.page).not.toBe(page);
  });
  it.each(["server", "sessions", "providers", "add-ons", "openspec", "services", "developer"])("kept id %s opens as it is", (id) => {
    const r = resolveSettingsRoute(id);
    expect(r?.page).toBe(id);
  });
  it("no retired id is a registry page id", () => {
    const ids = new Set<string>(SETTINGS_PAGES.map((p) => p.id));
    for (const old of Object.keys(SETTINGS_PAGE_ALIASES).filter((k) => !k.includes("/"))) expect(ids.has(old), old).toBe(false);
  });
  it("carries a Library tab as the sub-segment; an unknown tab opens Skills", () => {
    expect(resolveSettingsRoute("library", "agents")).toEqual({ page: "library", sub: "agents" });
    expect(resolveSettingsRoute("library", "bogus")).toEqual({ page: "library", sub: null });
    expect(resolveSettingsRoute("library")).toEqual({ page: "library", sub: null });
  });
});

describe("addons alias (rework-addons-browse-tab #E27)", () => {
  it("/settings/addons redirects to the Add-ons page", () => {
    expect(SETTINGS_PAGE_ALIASES.addons).toBe("add-ons");
    expect(resolveSettingsRoute("addons")).toEqual({ page: "add-ons", sub: null });
  });
});

describe("19.4 AE4 resolution order", () => {
  it("(a) a valid page wins over a stray ?tab (no replace)", () => {
    expect(resolveSettingsRoute("remote-access")).toEqual({ page: "remote-access", sub: null });
    // `devices` is only a legacy alias now.
    expect(resolveSettingsRoute("devices")).toEqual({ page: "remote-access", sub: null });
  });
  it("(b) legacy ?tab=security resolves to Overview", () => {
    expect(resolveSettingsRoute("security")).toEqual({ page: "security-overview", sub: null });
  });
  it("(c)/(d) an unknown id resolves to null; the caller opens the last page used, else Providers", () => {
    expect(resolveSettingsRoute("bogus")).toBeNull();
    writeLastSettingsPage({ page: "remote-access", sub: null });
    expect(readLastSettingsPage()).toBe("remote-access");
    window.localStorage.clear();
    expect(readLastSettingsPage()).toBe(DEFAULT_SETTINGS_PAGE);
    expect(DEFAULT_SETTINGS_PAGE).toBe("providers");
  });
});

describe("19.5 AE5 last page used", () => {
  it.each([
    ["devices", "remote-access"],
    ["remote-access", "remote-access"],
    ["bogus", "providers"],
    ["", "providers"],
    ["plugins/../x", "providers"],
    ["plugins/flows", "plugins/flows"],
    ["general", "providers"],
  ])("stored %j → %s, and nothing is written to the dashboard config", (stored, expected) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
    window.localStorage.setItem(LAST_PAGE_STORAGE_KEY, stored);
    expect(readLastSettingsPage()).toBe(expected);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe("devices alias lands on its section (settings-hotfix 9.5/9.6)", () => {
  it("devices and pairing carry the Devices scroll target; network does not", () => {
    expect(SETTINGS_ALIAS_SCROLL).toEqual({ devices: "remote-devices", pairing: "remote-devices" });
  });
  it("a remembered devices page asks for the Devices section; any other value does not", () => {
    window.localStorage.setItem(LAST_PAGE_STORAGE_KEY, "devices");
    expect(lastSettingsPageScroll()).toBe("remote-devices");
    window.localStorage.setItem(LAST_PAGE_STORAGE_KEY, "constructor");
    expect(lastSettingsPageScroll()).toBeUndefined();
    window.localStorage.setItem(LAST_PAGE_STORAGE_KEY, "chat");
    expect(lastSettingsPageScroll()).toBeUndefined();
  });
  it("no page id is devices", () => {
    expect(SETTINGS_PAGES.map((p) => p.id)).not.toContain("devices" as never);
  });
});

describe("19.191 AX17 storage fault", () => {
  it("falls back to Providers when localStorage throws, and remembering never throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("denied"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("denied"); });
    expect(readLastSettingsPage()).toBe("providers");
    expect(() => writeLastSettingsPage({ page: "chat", sub: null })).not.toThrow();
  });
});

describe("19.7 AE7 page-id registry contract", () => {
  it("ignores the segment of a plain page; keeps plugin and service ids", () => {
    expect(resolveSettingsRoute("server", "anything")).toEqual({ page: "server", sub: null });
    expect(resolveSettingsRoute("plugins", "flows")).toEqual({ page: "plugins", sub: "flows" });
    expect(resolveSettingsRoute("services", "docling")).toEqual({ page: "services", sub: "docling" });
  });
  it("rejects a path-like or hostile sub-segment", () => {
    // an unusable plugin id is dropped, which leaves a bare `plugins` → Add-ons
    expect(resolveSettingsRoute("plugins", "..")).toEqual({ page: "add-ons", sub: null });
    expect(resolveSettingsRoute("plugins", 'a"]')).toEqual({ page: "add-ons", sub: null });
  });
});

const row = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, displayName: name, firstParty: true, status: { enabled: true, loaded: true } as { enabled?: boolean; loaded?: boolean; error?: string },
  claims: [{ slot: "settings-section" as const }], ...extra,
});

describe("19.9 AE9 Add-on settings group", () => {
  const rows = [
    row("grammar", "Grammar & spelling"),
    row("browser", "Browser relay"),
    row("intent", "Intent only", { claims: [] }),
    row("broken", "Broken one", { status: { enabled: true, loaded: false, error: "boom" } }),
    row("off", "Switched off", { status: { enabled: false } }),
    row("noclaim", "No settings", { claims: [] }),
    row("roles", "Roles", { claims: [{ slot: "settings-section" as const, placement: { kind: "embed", page: "default-model", title: "Roles" } }] }),
    row("skill-atlas", "Skill Atlas", { claims: [{ slot: "settings-section" as const, placement: { kind: "embed", page: "library", title: "Skill Atlas" } }] }),
    row("demo", "Demo Plugin (fixture)"),
  ];
  const contributes = (r: (typeof rows)[number]) => r.claims.length > 0 || r.id === "intent";
  const placements = resolveSettingsPlacements(rows as never, RESERVED_SETTINGS_LABELS);
  it("lists enabled add-ons with settings, A–Z, hiding fixtures and embedded plugins", () => {
    const { addonPages } = computeAddonSettingsPages(rows, { contributes, placements, showFixtures: false });
    expect(addonPages.map((p) => p.row.id)).toEqual(["broken", "browser", "grammar", "intent"]);
    expect(addonPages.find((p) => p.row.id === "broken")?.row.status.error).toBe("boom");
  });
  it("lists a fixture, flagged, only when Show test fixtures is on", () => {
    const { addonPages } = computeAddonSettingsPages(rows, { contributes, placements, showFixtures: true });
    expect(addonPages.find((p) => p.row.id === "demo")?.fixture).toBe(true);
    expect(addonPages.map((p) => p.row.id)).not.toContain("roles");
    expect(addonPages.map((p) => p.row.id)).not.toContain("skill-atlas");
  });
  it("shows a health dot per add-on page in the rail model", () => {
    const { addonPages } = computeAddonSettingsPages(rows, { contributes, placements, showFixtures: false });
    const m = rail({ addonPages });
    expect(m.addons.items.map((i) => i.label)).toEqual(["Broken one", "Browser relay", "Grammar & spelling", "Intent only"]);
    expect(m.addons.items.find((i) => i.pluginId === "broken")?.health?.label).toBe("error");
  });
});

describe("19.10 AE10 Models nav group (promotion)", () => {
  const budget = (id: string, over: Record<string, unknown> = {}) => ({
    id, displayName: id, firstParty: true, status: { enabled: true }, claims: [{ slot: "settings-section" as const, nav: { group: "models", label: "Budget", ...over } }],
  });
  it("puts a promoted add-on after Model proxy and keeps it out of Add-on settings", () => {
    const rows = [budget("a"), row("b", "Zed")];
    const placements = resolveSettingsPlacements(rows as never, RESERVED_SETTINGS_LABELS);
    const g = computeAddonSettingsPages(rows as never, { contributes: () => true, placements, showFixtures: false });
    const m = rail({ addonPages: g.addonPages as never, promotedModelPages: g.promotedModelPages as never });
    expect(m.groups.find((x) => x.id === "models")?.items.map((i) => i.label)).toEqual(["Providers", "Default model & roles", "Model proxy", "Budget"]);
    expect(m.addons.items.map((i) => i.label)).toEqual(["Zed"]);
  });
  it("reserves every built-in label, new and retired (a collision stays an add-on page)", () => {
    for (const label of [" providers ", "Devices", "Workspace", "Appearance", "Default model & roles", "Security & access", "Other dashboards"]) {
      const promotions = resolveSettingsPromotions([budget("x", { label })] as never, RESERVED_SETTINGS_LABELS);
      expect(promotions.size, label).toBe(0);
    }
  });
  it("honours the second claim when the first targets an unknown group", () => {
    const r = { id: "two", firstParty: true, claims: [{ slot: "settings-section", nav: { group: "dashboard", label: "Two" } }, { slot: "settings-section", nav: { group: "models", label: "Two" } }] };
    expect(resolveSettingsPromotions([r] as never, RESERVED_SETTINGS_LABELS).get("two")?.group).toBe("models");
  });
});

describe("19.16 AE16 page header sentences", () => {
  it.each(SETTINGS_PAGES.map((p) => [p.id, p.description] as const))("%s: one sentence of at most 90 characters", (_id, d) => {
    expect(d.length).toBeLessThanOrEqual(90);
    expect(d.endsWith(".")).toBe(true);
    // One sentence: dots inside a path (~/.pi/agent/settings.json) do not start a new one.
    expect((d.match(/\.(?:\s|$)/g) ?? []).length).toBe(1);
  });
});

describe("19.12 AE12 rail warning model", () => {
  it("says it in words (no lone ⚠), with the full meaning as screen-reader text; none at 0", () => {
    const m = rail({ addonIssueCount: 6 });
    const badge = m.groups.flatMap((g) => g.items).find((i) => i.key === "add-ons")?.badge;
    expect(badge?.text).toBe("6 need attention");
    expect(badge?.sr).toBe("6 add-ons need attention");
    expect(`${badge?.text}`).not.toMatch(/problem/i);
    expect(rail({ addonIssueCount: 0 }).groups.flatMap((g) => g.items).find((i) => i.key === "add-ons")?.badge).toBeUndefined();
  });
});
