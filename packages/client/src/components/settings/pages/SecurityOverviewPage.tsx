// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { useLocation } from "wouter";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { AllowedHostsSection } from "../AllowedHostsSection.js";
import { TrustedTypesSection } from "../TrustedTypesSection.js";
import { useConfigPage } from "./page-context.js";
import { Section } from "./page-parts.js";

export function SecurityOverviewPage() {
  const { t } = useI18n();
  const [, navigate] = useLocation();
  const { config, update } = useConfigPage();
  return (
    <>
      <Section title="Paths that skip sign-in">
                  <div className="mt-3">
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      {t("settings.bypassUrls", undefined, "Bypass URL Prefixes")} <span className="text-[var(--text-tertiary)]">({t("settings.bypassUrlsHint", undefined, "one per line — requests to these paths skip auth")})</span>
                    </label>
                    <textarea
                      className="w-full bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded px-2 py-1.5 text-sm text-[var(--text-primary)] font-mono resize-y"
                      rows={2}
                      data-testid="bypass-urls-textarea"
                      placeholder={"/webhooks/\n/metrics"}
                      value={(config.auth?.bypassUrls || []).join("\n")}
                      onChange={(e) => {
                        const urls = e.target.value.split("\n").map((s) => s.trim()).filter(Boolean);
                        update((c) => {
                          if (!c.auth) c.auth = { secret: "", providers: {} };
                          c.auth.bypassUrls = urls;
                        });
                      }}
                    />
                  </div>
      </Section>
                {/* Allowed hostnames — the Host gate's operator surface, between
                    the two network-trust neighbours. Mode + hostnames edit the
                    panel draft; the section itself never writes.
                    See change: add-host-allowlist-admission. */}
                <AllowedHostsSection
                  mode={config.hostGate?.mode ?? "enforce"}
                  allowedHosts={config.allowedHosts ?? []}
                  onModeChange={(mode) => update((c) => { c.hostGate = { mode }; })}
                  onAllowedHostsChange={(hosts) => update((c) => { c.allowedHosts = hosts; })}
                  onNavigate={navigate}
                />
                <TrustedTypesSection
                  value={config.security?.trustedTypes}
                  envOverride={config.trustedTypesEnvOverride ?? null}
                  onChange={(mode) => update((c) => {
                    const { trustedTypes: _drop, ...rest } = c.security ?? {};
                    c.security = mode === undefined ? rest : { ...rest, trustedTypes: mode };
                  })}
                />
    </>
  );
}
