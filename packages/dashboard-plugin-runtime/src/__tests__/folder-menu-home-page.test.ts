/**
 * `FolderMenuContribution.homePage` resolution (test-plan #E34).
 * The host binds `homePage` to the contributing plugin's OWN `folder-settings-page` claim.
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { mdiDatabaseRefreshOutline } from "@mdi/js";
import { describe, expect, it } from "vitest";
import {
  createFolderMenuStore,
  type FolderMenuContribution,
  isValidFolderMenuContribution,
  resolveFolderMenuHomePages,
} from "../folder-menu-contributions.js";
import { createSlotRegistry } from "../slot-registry.js";

const SCOPE = "/repo/a";
const item = (over: Partial<FolderMenuContribution> = {}): FolderMenuContribution => ({
  id: "reindex",
  group: "maintenance",
  label: "Index now",
  icon: mdiDatabaseRefreshOutline,
  onSelect: () => {},
  homePage: true,
  ...over,
});

describe("homePage resolution", () => {
  it("binds kb (has a folder page) to {pluginId:'kb'}; x (none) has no home page", () => {
    const registry = createSlotRegistry();
    registry.addClaim({ pluginId: "kb", priority: 100, slot: "folder-settings-page", componentName: "KbFolderPage", label: "Knowledge base" });
    const store = createFolderMenuStore();
    store.registerItem(SCOPE, "kb", item({ id: "kb-reindex" }));
    store.registerItem(SCOPE, "x", item({ id: "x-reindex" }));

    const byId = Object.fromEntries(resolveFolderMenuHomePages(store.getItems(SCOPE), registry).map((i) => [i.id, i]));
    expect(byId["kb-reindex"].homePage).toEqual({ pluginId: "kb" });
    expect(byId["x-reindex"].homePage).toBeUndefined();
  });

  it("takes the plugin id from the registration, never from the payload", () => {
    const registry = createSlotRegistry();
    registry.addClaim({ pluginId: "kb", priority: 100, slot: "folder-settings-page", label: "Knowledge base" });
    const store = createFolderMenuStore();
    const spoof = { ...item({ id: "x-reindex" }), pluginId: "kb", homePage: true } as FolderMenuContribution;
    store.registerItem(SCOPE, "x", spoof);
    const [resolved] = resolveFolderMenuHomePages(store.getItems(SCOPE), registry);
    expect(resolved.pluginId).toBe("x");
    expect(resolved.homePage).toBeUndefined();
  });

  it("an item without homePage stays unbound even when its plugin has a page", () => {
    const registry = createSlotRegistry();
    registry.addClaim({ pluginId: "kb", priority: 100, slot: "folder-settings-page", label: "Knowledge base" });
    const store = createFolderMenuStore();
    store.registerItem(SCOPE, "kb", item({ homePage: undefined }));
    expect(resolveFolderMenuHomePages(store.getItems(SCOPE), registry)[0].homePage).toBeUndefined();
  });

  it("a disabled plugin's page does not bind", () => {
    const registry = createSlotRegistry();
    registry.addClaim({ pluginId: "kb", priority: 100, slot: "folder-settings-page", label: "Knowledge base" });
    registry.setEnabledSet(new Set(["other"]));
    const store = createFolderMenuStore();
    store.registerItem(SCOPE, "kb", item());
    expect(resolveFolderMenuHomePages(store.getItems(SCOPE), registry)[0].homePage).toBeUndefined();
  });

  it("validates homePage as an optional boolean", () => {
    expect(isValidFolderMenuContribution(item())).toBe(true);
    expect(isValidFolderMenuContribution(item({ homePage: "yes" as unknown as boolean }))).toBe(false);
  });
});
