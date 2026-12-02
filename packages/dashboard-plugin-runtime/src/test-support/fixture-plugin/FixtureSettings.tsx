/**
 * Fixture plugin settings panel (test only): one settings-kit `ToggleField` on a
 * buffered draft source. Core suites that enumerate "every plugin settings
 * component" (plugin-settings-consistency) mount this in place of a first-party
 * plugin. See change: externalize-flows-and-subagents (D7, task 5.3).
 */
// biome-ignore lint/correctness/noUndeclaredDependencies: test-only support module; react is a peer of this package
import { type ReactElement, useState } from "react";
import { usePluginConfig } from "../../plugin-context.js";
import { ToggleField } from "../../settings-fields.js";
import { useSettingsDraftSource } from "../../settings-draft-context.js";

export function FixtureSettings(): ReactElement {
  const config = usePluginConfig<{ enabled?: boolean }>();
  const base = config.enabled ?? true;
  const [value, setValue] = useState(base);
  useSettingsDraftSource({
    id: "plugin:fixture",
    isDirty: value !== base,
    commit: async () => {},
    reset: () => setValue(base),
  });
  return (
    <div className="space-y-3" data-testid="fixture-settings">
      <ToggleField
        label="Enable the fixture"
        hint="Test-only toggle."
        value={value}
        onChange={setValue}
        testIds={{ control: "fixture-enabled-toggle" }}
      />
    </div>
  );
}
