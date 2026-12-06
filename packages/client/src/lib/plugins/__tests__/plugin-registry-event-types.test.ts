/**
 * The generated registry carries `{id, displayName, eventTypes}` for the bundled
 * plugins, so the shell knows event ownership without hard-coding a prefix.
 * See change: decouple-plugins-from-core (task 2.8).
 */
import { createSlotRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { matchEventTypeOwner } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/event-type-owners.js";
import { describe, expect, it } from "vitest";
import { PLUGIN_REGISTRY } from "../../../generated/plugin-registry.js";

function registryFromGenerated() {
  const registry = createSlotRegistry();
  for (const entry of PLUGIN_REGISTRY) {
    registry.registerPlugin({
      id: entry.manifest.id,
      displayName: entry.manifest.displayName,
      eventTypes: entry.manifest.eventTypes,
    });
  }
  return registry;
}

// The externalized plugins (subagents, flows) are asserted only while they are in the generated registry (absent in
// the removal tree, where it is regenerated without them). See change: externalize-flows-and-subagents (task 5.4).
const EXPECTED: Array<{ id: string; eventTypes: string[]; sample: string }> = [
  { id: "subagents", eventTypes: ["subagent_*"], sample: "subagent_entry" },
  { id: "flows", eventTypes: ["flow_*"], sample: "flow_step" },
];
const inRegistry = (id: string) => PLUGIN_REGISTRY.some((e) => e.manifest.id === id);

describe("generated plugin registry › eventTypes", () => {
  it("every registered plugin among subagents/flows declares its owned event types", () => {
    const byId = new Map(PLUGIN_REGISTRY.map((e) => [e.manifest.id, e.manifest]));
    for (const { id, eventTypes } of EXPECTED.filter((e) => inRegistry(e.id))) {
      expect(byId.get(id)?.eventTypes).toEqual(eventTypes);
    }
  });

  it("owner lookup resolves registered plugins' types and ignores near-misses, even when plugins are disabled", () => {
    const registry = registryFromGenerated();
    registry.setEnabledSet(new Set());
    const owners = registry.getEventTypeOwners();
    for (const { id, sample } of EXPECTED.filter((e) => inRegistry(e.id))) {
      expect(matchEventTypeOwner(owners, sample)?.ownerId).toBe(id);
    }
    expect(matchEventTypeOwner(owners, "subagentx")).toBeUndefined();
  });
});
