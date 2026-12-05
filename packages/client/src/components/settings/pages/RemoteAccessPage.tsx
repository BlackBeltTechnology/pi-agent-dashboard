// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { NumberField, ToggleField } from "@blackbelt-technology/dashboard-plugin-runtime";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { PasskeyImpactNote } from "../../connectivity/PasskeyImpactNote.js";
import { GatewayPage } from "../../Gateway/GatewayPage.js";
import { ProviderSection } from "./ProviderSection.js";
import { useConfigPage } from "./page-context.js";
import { Section } from "./page-parts.js";

export function RemoteAccessPage() {
  const { t } = useI18n();
  const { config, openEnrolment, update } = useConfigPage();
  return (
    <>
                <Section title={t("settings.tunnel", undefined, "Gateway")}>
                  <ToggleField label={t("settings.enableZrokTunnel", undefined, "Enable Gateway")} value={config.tunnel.enabled} onChange={(v) => update((c) => { c.tunnel.enabled = v; })} hint={i18nT("settings.hint.enableGateway", undefined, "Expose the dashboard through a public tunnel.")} />
                  <div className="mt-3 pt-3 border-t border-[var(--border-secondary)] space-y-2">
                    <p className="text-xs text-[var(--text-tertiary)]">
                      {i18nT("tunnel.watchdogProbesThePublicTunnelUrl", undefined, "Watchdog probes the public Gateway URL periodically and recycles it after consecutive failures (e.g. a zrok edge returning 502).")}
                    </p>
                    <ToggleField
                      hint={i18nT("settings.hint.enableWatchdog", undefined, "Probe the tunnel on a timer and restart it when it stops answering. Off leaves a dead tunnel dead until you notice.")}
                      label={t("settings.enableWatchdog", undefined, "Enable Watchdog")}
                      value={config.tunnel.watchdog?.enabled ?? true}
                      onChange={(v) => update((c) => {
                        c.tunnel.watchdog = {
                          enabled: v,
                          intervalMs: c.tunnel.watchdog?.intervalMs ?? 60000,
                          failureThreshold: c.tunnel.watchdog?.failureThreshold ?? 2,
                          probeTimeoutMs: c.tunnel.watchdog?.probeTimeoutMs ?? 10000,
                        };
                      })}
                    />
                    <NumberField
                      hint={i18nT("settings.hint.probeInterval", undefined, "Time between tunnel health probes. Lower detects a dead tunnel sooner and costs more requests.")}
                      label={t("settings.probeInterval", undefined, "Probe interval")}
                      unit="s"
                      value={Math.round((config.tunnel.watchdog?.intervalMs ?? 60000) / 1000)}
                      onChange={(v) => update((c) => {
                        c.tunnel.watchdog = {
                          enabled: c.tunnel.watchdog?.enabled ?? true,
                          intervalMs: Math.max(5, v) * 1000,
                          failureThreshold: c.tunnel.watchdog?.failureThreshold ?? 2,
                          probeTimeoutMs: c.tunnel.watchdog?.probeTimeoutMs ?? 10000,
                        };
                      })}
                    />
                    <NumberField
                      hint={i18nT("settings.hint.failureThreshold", undefined, "Consecutive failed probes before the watchdog restarts the tunnel. Raise it on a flaky network to avoid needless restarts.")}
                      label={i18nT("settings.failureThreshold", undefined, "Failure Threshold")}
                      value={config.tunnel.watchdog?.failureThreshold ?? 2}
                      onChange={(v) => update((c) => {
                        c.tunnel.watchdog = {
                          enabled: c.tunnel.watchdog?.enabled ?? true,
                          intervalMs: c.tunnel.watchdog?.intervalMs ?? 60000,
                          failureThreshold: Math.max(1, v),
                          probeTimeoutMs: c.tunnel.watchdog?.probeTimeoutMs ?? 10000,
                        };
                      })}
                    />
                    <NumberField
                      hint={i18nT("settings.hint.probeTimeout", undefined, "How long a single probe waits for an answer before counting as a failure.")}
                      label={t("settings.probeTimeout", undefined, "Probe timeout")}
                      unit="s"
                      value={Math.round((config.tunnel.watchdog?.probeTimeoutMs ?? 10000) / 1000)}
                      onChange={(v) => update((c) => {
                        c.tunnel.watchdog = {
                          enabled: c.tunnel.watchdog?.enabled ?? true,
                          intervalMs: c.tunnel.watchdog?.intervalMs ?? 60000,
                          failureThreshold: c.tunnel.watchdog?.failureThreshold ?? 2,
                          probeTimeoutMs: Math.max(1, v) * 1000,
                        };
                      })}
                    />
                  </div>
                </Section>
      <GatewayPage />
                <Section title={t("settings.auth", undefined, "Authentication")}>
                  <p className="text-xs text-[var(--text-tertiary)] mb-3">
                    {t("settings.authDescription", undefined, "Configure OAuth providers to protect external (Gateway) access. Localhost is always open.")}
                  </p>
                  {openEnrolment.length > 0 && (
                    <div
                      role="status"
                      data-testid="open-enrolment-banner"
                      className="mb-3 rounded border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-3 py-2 text-xs text-[var(--text-primary)]"
                    >
                      <p className="font-medium">{t("settings.openEnrolmentTitle", undefined, "Sign-in is not restricted")}</p>
                      <ul className="mt-1 list-disc pl-4">
                        {openEnrolment.map((e) => (
                          <li key={e.provider} data-testid={`open-enrolment-${e.provider}`}>
                            {e.mode === "refused"
                              ? t("settings.openEnrolmentRefused", { provider: e.provider }, "Sign-in via {provider} is refused: it is a public identity provider and neither Allowed Users nor auth.groupTiers is set. Add allowed users below to enable sign-in.")
                              : t("settings.openEnrolmentOpen", { provider: e.provider }, "{provider} is open to every issuer account: neither Allowed Users nor auth.groupTiers is set. Add allowed users below to restrict it.")}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {["github", "google", "keycloak", "oidc"].map((key) => (
                    <ProviderSection
                      key={key}
                      providerKey={key}
                      provider={config.auth?.providers[key]}
                      onChange={(p) => update((c) => {
                        if (!c.auth) c.auth = { secret: "", providers: {}, allowedUsers: [] };
                        if (p) {
                          c.auth.providers[key] = p;
                        } else {
                          delete c.auth.providers[key];
                        }
                      })}
                    />
                  ))}
                  <div className="mt-3">
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      {t("settings.allowedUsers", undefined, "Allowed Users")} <span className="text-[var(--text-tertiary)]">({t("settings.allowedUsersHint", undefined, "one per line: username, email, or *@domain")})</span>
                    </label>
                    <textarea
                      className="w-full bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded px-2 py-1.5 text-sm text-[var(--text-primary)] font-mono resize-y"
                      rows={3}
                      placeholder={"octocat\nuser@example.com\n*@company.com"}
                      value={(config.auth?.allowedUsers || []).join("\n")}
                      onChange={(e) => {
                        const users = e.target.value.split("\n").map((s) => s.trim()).filter(Boolean);
                        update((c) => {
                          if (!c.auth) c.auth = { secret: "", providers: {}, allowedUsers: [] };
                          c.auth.allowedUsers = users;
                        });
                      }}
                    />
                  </div>
                  {/* OAuth redirect base — the operator's disambiguator when the
                      dashboard answers on several addresses. `publicBaseUrls` is a
                      list; an OAuth redirect_uri must be ONE pre-registered origin,
                      so it is stated here rather than inferred (D7).
                      See change: config-override-oauth-redirect-base. */}
                  <div className="mt-3">
                    <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                      {t("settings.redirectBaseUrl", undefined, "OAuth Redirect Base URL")}{" "}
                      <span className="text-[var(--text-tertiary)]">
                        ({t(
                          "settings.redirectBaseUrlHint",
                          undefined,
                          "public origin the provider calls back to, e.g. https://pi.example.com — register the same URL with the provider too",
                        )})
                      </span>
                    </label>
                    <input
                      type="url"
                      inputMode="url"
                      data-testid="redirect-base-url-input"
                      className="w-full bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded px-2 py-1.5 text-sm text-[var(--text-primary)] font-mono"
                      placeholder="https://pi.example.com"
                      value={config.auth?.redirectBaseUrl ?? ""}
                      onChange={(e) => {
                        const value = e.target.value;
                        update((c) => {
                          if (!c.auth) c.auth = { secret: "", providers: {} };
                          // Empty string clears it (`||` semantics, D1) — omitting
                          // the key would PRESERVE the old value instead.
                          c.auth.redirectBaseUrl = value;
                        });
                      }}
                    />
                    {/* Passkeys are bound to this origin's hostname (D3). See
                        change: add-passkey-user-auth. */}
                    <PasskeyImpactNote
                      query={{ redirectBaseUrl: config.auth?.redirectBaseUrl ?? "" }}
                      testId="redirect-base-url-passkey-impact"
                      debounceMs={400}
                    />
                  </div>
                </Section>
    </>
  );
}
