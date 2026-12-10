/**
 * Remote access › Devices section: the migration banner, "Pair a device" (QR + code), the waiting requests,
 * "Paired devices · N" and "People who signed in". Replaces the retired Devices page content.
 * See change: redesign-settings-ux-and-onboarding (task 13.3); settings-hotfix (task 9.11, specs qr-device-pairing + trusted-networks).
 */
import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useRef, useState } from "react";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { PairedDevicesSection } from "../../connectivity/PairedDevicesSection.js";
import { UsersSection } from "../../connectivity/UsersSection.js";
import { GatewayPairQR } from "../../Gateway/GatewayPairQR.js";
import { BTN_PRIMARY, Row, Section } from "../kit/index.js";
import { PairingWaiting, UnreachableNotice } from "./DevicesPairing.js";
import { useConfigPage } from "./page-context.js";

export function DevicesSection({ onSetUpWifi }: { onSetUpWifi: () => void }) {
  const { networkTrust, original } = useConfigPage();
  const [paired, setPaired] = useState<number | null>(null);
  const pairView = useRef<HTMLDivElement>(null);
  // The pairing view starts on its own (QR + code); the action brings it into view and moves focus to it.
  const showPairing = () => {
    pairView.current?.scrollIntoView?.({ block: "start" });
    pairView.current?.focus();
  };
  // Nothing outside this computer can reach the dashboard: it listens on loopback and no tunnel is on.
  const unreachable = ["127.0.0.1", "localhost", "::1", undefined].includes(original.bindHost) && !original.tunnel?.enabled;
  const savedLegacy = networkTrust?.savedMode === "legacy";
  const peers = networkTrust?.posture?.networkOnly.distinctPeers ?? 0;
  const operatorChoice = (networkTrust?.posture?.trustModeOrigin ?? original.network?.trustModeOrigin) === "operator";
  const bannerText = (
    <>
      {peers} {peers === 1 ? "device reaches" : "devices reach"} this dashboard by network trust only.{" "}
      {operatorChoice ? "That is your choice. Pair them in Pair a device to stop relying on it." : "Pair each one in Pair a device, or switch off Trust whole networks in On my Wi-Fi."}
    </>
  );
  return (
    <section data-testid="remote-devices" aria-label={i18nT("settings.remoteAccessPage.devices", undefined, "Devices")} className="mb-2">
      <div className="mb-3 flex items-center gap-2">
        <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">{i18nT("settings.remoteAccessPage.devices", undefined, "Devices")}</h2>
        <span className="flex-1" />
        <button type="button" className={BTN_PRIMARY} onClick={showPairing}>{i18nT("settings.devicesPage.pairADevice", undefined, "Pair a device")}</button>
      </div>
      {savedLegacy && peers > 0 && (
        operatorChoice ? (
          <p data-testid="migration-banner" className="mb-6 text-[12px] text-[var(--text-secondary)]">{bannerText}</p>
        ) : (
          <SettingsNotice tone="warning" testId="migration-banner" className="mb-6">{bannerText}</SettingsNotice>
        )
      )}
      <div ref={pairView} tabIndex={-1} data-testid="pair-a-device-view" className="outline-none">
      <Section title={i18nT("settings.devicesPage.pairADevice", undefined, "Pair a device")} testId="pair-a-device"
        help="Open the dashboard on the other device, then scan the code or type the numbers. You approve each device once.">
        {unreachable ? <UnreachableNotice onSetUpWifi={onSetUpWifi} /> : <GatewayPairQR showLanPanel={false} showWaiting={false} />}
        <PairingWaiting />
      </Section>
      </div>
      <Section title={paired === null ? i18nT("settings.devicesPage.pairedDevices", undefined, "Paired devices") : `${i18nT("settings.devicesPage.pairedDevices", undefined, "Paired devices")} · ${paired}`} testId="paired-devices">
        <PairedDevicesSection onCount={setPaired} />
      </Section>
      <Section title={i18nT("settings.devicesPage.peopleWhoSignedIn", undefined, "People who signed in")} testId="signed-in-section">
        <Row label="People who signed in" help="People who signed in through the tunnel. Sign-in is set up under Anyone with the link." testId="signed-in" stacked>
          <UsersSection />
        </Row>
      </Section>
    </section>
  );
}
