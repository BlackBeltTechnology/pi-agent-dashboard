// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).
import { resolveClientTrustMode } from "../../../lib/network-trust/trust-posture.js";
import { AccessPromptsSection } from "../AccessPromptsSection.js";
import { AccessSection } from "../AccessSection.js";
import { AgentPathGateSection } from "../AgentPathGateSection.js";
import { PiTrustMirrorSection } from "../PiTrustMirrorSection.js";
import { useConfigPage } from "./page-context.js";

export function FolderAccessPage() {
  const { config, original, selectedCwd, update } = useConfigPage();
  return (
    <>
                <AccessPromptsSection selectedCwd={selectedCwd} />
                <AccessSection configTrustMode={resolveClientTrustMode(original).mode} />
                <PiTrustMirrorSection />
                <AgentPathGateSection
                  value={config.agentPathGate ?? { enabled: true, timeoutSeconds: 120 }}
                  envOverride={config.agentPathGateEnvOverride ?? null}
                  onChange={(next) => update((c) => { c.agentPathGate = next; })}
                />
    </>
  );
}
