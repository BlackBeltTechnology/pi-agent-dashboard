/** Scenario 19.48 (AE48): legacy folder page ids redirect. See change: redesign-settings-ux-and-onboarding (task 16.1). */
import { describe, expect, it } from "vitest";
import { FOLDER_SETTINGS_PAGES, resolveFolderSettingsRoute } from "../folder-registry.js";

describe("folder settings route resolution", () => {
  it.each([
    ["instructions", undefined, "agent-instructions", null],
    ["cards", undefined, "session-cards", null],
    ["extensions", undefined, "add-ons", null],
    ["packages", undefined, "add-ons", null],
    ["skills", undefined, "library", "skills"],
    ["agents", undefined, "library", "agents"],
    ["prompts", undefined, "library", "prompts"],
    ["themes", undefined, "library", "themes"],
    [undefined, undefined, "add-ons", null],
  ])("AE48: %s → %s %s", (raw, sub, page, tab) => {
    const r = resolveFolderSettingsRoute(raw, sub);
    expect(r.page).toBe(page);
    expect(r.sub).toBe(tab);
  });

  it("marks retired ids non-canonical (caller replace-navigates) and new ids canonical", () => {
    expect(resolveFolderSettingsRoute("cards").canonical).toBe(false);
    expect(resolveFolderSettingsRoute("session-cards").canonical).toBe(true);
    expect(resolveFolderSettingsRoute("library", "agents").canonical).toBe(true);
    expect(resolveFolderSettingsRoute("library", "bogus")).toMatchObject({ page: "library", sub: null, canonical: false });
  });

  it("lists exactly the five folder pages in rail order", () => {
    expect(FOLDER_SETTINGS_PAGES.map((p) => p.label)).toEqual(["Add-ons", "Library", "Session cards", "Agent instructions", "Folder access"]);
  });
});

// See change: redesign-kb-folder-page-and-stale-resolver.
describe("add-on folder page route", () => {
  it("addon/<pluginId> resolves canonically to the plugin page", () => {
    expect(resolveFolderSettingsRoute("addon", "kb")).toEqual({ page: "addon", sub: "kb", canonical: true });
  });

  it("addon without a (valid) plugin id keeps the page with no sub (the unknown-page state decides)", () => {
    expect(resolveFolderSettingsRoute("addon")).toMatchObject({ page: "addon", sub: null });
    expect(resolveFolderSettingsRoute("addon", "a b")).toMatchObject({ page: "addon", sub: null });
  });

  it("the core page list is unchanged by add-on pages", () => {
    expect(FOLDER_SETTINGS_PAGES.map((p) => p.id)).not.toContain("addon");
  });
});
