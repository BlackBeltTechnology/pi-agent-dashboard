// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { useLocation } from "wouter";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { PairedDevicesSection } from "../../connectivity/PairedDevicesSection.js";
import { UsersSection } from "../../connectivity/UsersSection.js";
import { TrustedNetworksSection } from "../TrustedNetworksSection.js";
import { useConfigPage } from "./page-context.js";
import { Section } from "./page-parts.js";

export function DevicesPage() {
  const { t } = useI18n();
  const [, navigate] = useLocation();
  const { bindHostShadowedBy, config, networkTrust, original, pendingBindHost, unreachableEntries, update } = useConfigPage();
  return (
    <>
                {networkTrust && (
                <TrustedNetworksSection
                  trust={{
                    ...networkTrust,
                    onModeChange: (mode) => update((c) => {
                      c.network = { ...c.network, trustMode: mode };
                      // Leaving Pair drops a drafted LAN-requests switch: that checkbox lives in the Pair callouts.
                      if (mode !== "pair") c.pairing = { ...c.pairing, acceptLanRequests: original?.pairing?.acceptLanRequests === true };
                    }),
                    onLanChange: (on) => update((c) => { c.pairing = { ...c.pairing, acceptLanRequests: on }; }),
                  }}
                  bypassHosts={config.auth?.bypassHosts ?? []}
                  legacyTrustedNetworks={config.trustedNetworks ?? []}
                  pendingBindHost={pendingBindHost}
                  unreachable={unreachableEntries}
                  bindHostShadowedBy={bindHostShadowedBy}
                  onListenOnAllInterfaces={() => update((c) => { c.bindHost = "0.0.0.0"; })}
                  onGoToServerPage={() => navigate("/settings/server")}
                  onChange={(nets) => update((c) => {
                    if (!c.auth) c.auth = { secret: "", providers: {} };
                    c.auth.bypassHosts = nets;
                  })}
                />
                )}
                <Section title={t("settings.pairDevice", undefined, "Pair a device")}>
                  {/* A route, not a duplicate (D2): Security keeps the words an
                      operator expects and one click to the act, which lives on
                      the Gateway "Connect a device" surface. Body names the
                      destination and what happens there (NN/g link writing);
                      button mirrors the Gateway page's `Open Security →` shape.
                      See mockups/security-pair.html variant A1. */}
                  <p className="mb-3 max-w-[56ch] text-xs text-[var(--text-secondary)]">
                    {t(
                      "settings.pairDeviceBody",
                      undefined,
                      "Pairing happens on the Gateway page, where you pick which endpoint the device connects over, scan the QR, and approve it with the code shown on the device.",
                    )}
                  </p>
                  <button
                    type="button"
                    data-testid="security-pair-link"
                    className="rounded border border-[var(--border-secondary)] px-3 py-1.5 text-sm text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]"
                    onClick={() => {
                      navigate("/settings/gateway");
                      // The section renders after the route swap — scroll once
                      // it exists, so the link LANDS + SCROLLS (test-plan F3).
                      requestAnimationFrame(() => {
                        document.getElementById("connect-a-device")?.scrollIntoView({ block: "start" });
                      });
                    }}
                  >
                    {t("settings.pairDeviceLink", undefined, "Open Gateway ▸ Connect a device →")}
                  </button>
                </Section>
                <Section title={t("settings.pairedDevices", undefined, "Paired Devices")}>
                  <PairedDevicesSection />
                </Section>
                <Section title={t("settings.users", undefined, "Users")}>
                  <UsersSection />
                </Section>
    </>
  );
}
