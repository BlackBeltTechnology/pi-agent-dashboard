/**
 * The slot registry exposes the `cardSections` / `toolCallCategories` the registered
 * plugins declare (enabled plugins only) and keeps the shell's declared-section set
 * (focus profile) in sync. See change: externalize-flows-and-subagents (C2, C3; test-plan E27, E28, E29).
 */
import { defaultFocusValue, setDeclaredCardSectionIds } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { afterEach, describe, expect, it } from "vitest";
import { createSlotRegistry } from "../slot-registry.js";

afterEach(() => setDeclaredCardSectionIds([]));

const flows = { id: "flows", displayName: "Flows", cardSections: [{ id: "flows", label: "FLOWS", slot: "session-card-flows" }] } as const;
const subagents = { id: "subagents", displayName: "Subagents", toolCallCategories: [{ id: "agent", label: "Agent", default: true }] } as const;

describe("registry declarations", () => {
  it("lists declared card sections and categories with their plugin id", () => {
    const r = createSlotRegistry();
    r.registerPlugin(flows);
    r.registerPlugin(subagents);
    expect(r.getCardSections()).toEqual([{ pluginId: "flows", id: "flows", label: "FLOWS", slot: "session-card-flows" }]);
    expect(r.getToolCallCategories()).toEqual([{ pluginId: "subagents", id: "agent", label: "Agent", default: true }]);
  });

  it("a plugin that declares nothing contributes nothing (plugin absent = no switch, no toggle)", () => {
    const r = createSlotRegistry();
    r.registerPlugin({ id: "x", displayName: "X" });
    expect(r.getCardSections()).toEqual([]);
    expect(r.getToolCallCategories()).toEqual([]);
  });

  it("a disabled plugin's declarations are not offered", () => {
    const r = createSlotRegistry();
    r.registerPlugin(flows);
    r.registerPlugin(subagents);
    r.setEnabledSet(new Set(["subagents"]));
    expect(r.getCardSections()).toEqual([]);
    expect(r.getToolCallCategories()).toHaveLength(1);
  });

  it("registering a plugin with a card section makes the built-in focus profile hide it", () => {
    expect(defaultFocusValue("flows")).toBeUndefined();
    const r = createSlotRegistry();
    r.registerPlugin(flows);
    expect(defaultFocusValue("flows")).toBe(false);
  });
});
