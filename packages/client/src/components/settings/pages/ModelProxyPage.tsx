// Models › Model proxy: share connected models with other apps. See change: redesign-settings-ux-and-onboarding (task 10.4).
import { ModelProxySection } from "../ModelProxySection.js";
import { useConfigPage } from "./page-context.js";

export function ModelProxyPage() {
  const { catalogueModels, config, update } = useConfigPage();
  // `ModelProxySection` renders its own kit Sections (Sharing / Preferred models / Model aliases).
  return (
    <ModelProxySection
      config={config.modelProxy ?? {}}
      onChange={(patch) => update((c) => { c.modelProxy = { ...c.modelProxy, ...patch }; })}
      availableModels={catalogueModels}
    />
  );
}
