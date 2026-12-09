// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).
// Full-bleed page: the shell draws no header for it, so it passes its own (title + description from the registry).
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { InstructionsPage } from "../../DirectorySettings/InstructionsPage.js";
import { PageHeader } from "../kit/PageHeader.js";
import { findSettingsPage } from "./registry.js";

export function AgentInstructionsPage() {
  const def = findSettingsPage("agent-instructions");
  const header = def && <PageHeader title={i18nT(def.labelKey, undefined, def.label)} description={def.description} />;
  return <InstructionsPage header={header} />;
}
