/**
 * Settings-kit adoption for the subagents settings panel (#E6 of the former core
 * `plugin-settings-consistency` suite, same assertions): no native checkbox, boolean
 * controls are `role="switch"`, every control has an accessible name, every
 * `aria-describedby` id resolves. Moved out of core so the core suite carries no
 * edge to this package (it mounts a fixture plugin instead).
 * See change: retro-ux-plugin-settings-wave-2; externalize-flows-and-subagents (task 5.3).
 */
import { collectKitViolations, installSettingsGlobals, mountSettings } from "@blackbelt-technology/dashboard-plugin-runtime/test-support/settings-kit";
import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SubagentsSettings } from "../client/SubagentsSettings.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("subagents settings: kit adoption (#E6)", () => {
  it("no native checkbox, named controls, switches, hint ids resolve", async () => {
    installSettingsGlobals();
    const body = await mountSettings({
      id: "subagents",
      Component: SubagentsSettings,
      configs: { subagents: { inheritContext: true } },
      ready: "[role=switch]",
      minSwitches: 1,
    });
    const v = collectKitViolations(body);
    expect(v.checkboxes).toEqual([]);
    expect(v.wrongRole).toEqual([]);
    expect(v.switches).toBeGreaterThanOrEqual(1);
    expect(v.unnamed).toEqual([]);
    expect(v.dangling).toEqual([]);
  });
});
