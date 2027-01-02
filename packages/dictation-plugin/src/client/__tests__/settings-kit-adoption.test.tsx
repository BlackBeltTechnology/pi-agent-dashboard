/** The settings page follows the shared field kit. See change: add-dictation-plugin. */
import { collectKitViolations, installSettingsGlobals, mountSettings } from "@blackbelt-technology/dashboard-plugin-runtime/test-support/settings-kit";
import { afterEach, expect, it, vi } from "vitest";
import { DictationSettings } from "../DictationSettings.js";

afterEach(() => vi.unstubAllGlobals());

it.each(["soniox", "tinyasr"])("%s: named controls, switches, resolving hints", async (engine) => {
  installSettingsGlobals([["/status", { engines: {} }]]);
  const body = await mountSettings({
    id: "dictation",
    Component: () => <DictationSettings />,
    configs: { dictation: { engine, language: "hu" } },
    ready: "dictation-engine",
    minSwitches: 1,
  });
  const { switches, ...violations } = collectKitViolations(body);
  expect(violations).toEqual({ checkboxes: [], wrongRole: [], unnamed: [], dangling: [] });
  expect(switches).toBeGreaterThanOrEqual(1);
});
