/**
 * CodegraphSettingsClaim — `settings-section` claim for the GLOBAL Code Graph section. Lazy (`module`), so the panel
 * stays out of the cold index chunk (mdi-chunk-size cap). The `tab` field is inert for settings-section claims; this
 * renders under `/settings/plugins/codegraph` only.
 *
 * See change: add-codegraph-code-plane (task 5.5).
 */
import type React from "react";
import { CodegraphSettingsPanel } from "./CodegraphSettingsPanel.js";

export function CodegraphSettingsClaim(): React.ReactElement {
  return <CodegraphSettingsPanel />;
}
