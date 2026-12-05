// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { SelectField } from "@blackbelt-technology/dashboard-plugin-runtime";
import { t as i18nT, LANGUAGE_OPTIONS, type Language, useI18n } from "../../../lib/i18n/i18n.js";
import { useConfigPage } from "./page-context.js";
import { Section } from "./page-parts.js";

export function AppearancePage() {
  const { t, language, setLanguage } = useI18n();
  const { config, update } = useConfigPage();
  return (
    <>
                <Section title={t("settings.interface", undefined, "Interface")}>
                  <p className="text-xs text-[var(--text-tertiary)] mb-2">
                    {t("settings.interfaceDescription", undefined, "Choose the dashboard interface language. The selection is saved in this browser.")}
                  </p>
                  <SelectField
                    hint={i18nT("settings.hint.uiLanguage", undefined, "UI language for the dashboard. Session content is never translated.")}
                    label={t("settings.language", undefined, "Language")}
                    value={language}
                    options={LANGUAGE_OPTIONS}
                    onChange={(v) => setLanguage(v as Language)}
                  />
                  {/* Moved here from Sessions: it names the installed PWA, which
                      is an interface concern, not a session one. Its
                      CONFIG_FIELD_PAGE entry moved to "general" in the same
                      change so the Save Bar chip follows it.
                      See change: reorganize-settings-pages-and-descriptions. */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-sm text-[var(--text-secondary)]">{i18nT("landing.pwaDisplayName", undefined, "PWA Display Name")}</label>
                      <input
                        type="text"
                        className="w-56 bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded px-2 py-1 text-sm text-[var(--text-primary)]"
                        placeholder={i18nT("common.autoFromHostname", undefined, "(auto from hostname)")}
                        value={config.dashboardName ?? ""}
                        onChange={(e) => update((c) => { c.dashboardName = e.target.value; })}
                      />
                    </div>
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      {i18nT("landing.shownOnTheHomeScreenApp", undefined, "Shown on the home screen / app drawer when the dashboard is installed as a PWA. Leave blank to auto-derive from the request")} <code>{i18nT("common.host", undefined, "Host")}</code> {i18nT("common.headerOrTheServerHostnameDistinguishe", undefined, "header (or the server hostname). Distinguishes installs from multiple machines or tunnels.")}
                    </p>
                  </div>
                </Section>
    </>
  );
}
