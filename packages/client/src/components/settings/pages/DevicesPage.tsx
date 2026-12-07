/**
 * Settings › Security & access › Devices: pair a phone (QR + code), paired devices, how devices get in,
 * and under Advanced the legacy "Trust whole networks" switch, the network list and the people who signed in.
 * See change: redesign-settings-ux-and-onboarding (task 13.3, mock 2026-12-01-settings-devices).
 */
import { SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiLan, mdiPlus } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { getApiBase } from "../../../lib/api/api-context.js";
import { dedupeInterfaceOffers } from "../../../lib/gateway/gateway-config-ops.js";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { PairedDevicesSection } from "../../connectivity/PairedDevicesSection.js";
import { UsersSection } from "../../connectivity/UsersSection.js";
import { GatewayPairQR } from "../../Gateway/GatewayPairQR.js";
import { Advanced, BTN, ItemRow, Row, Section } from "../kit/index.js";
import { Switch } from "../kit/Switch.js";
import { NetworkTrustNotices } from "../NetworkTrustParts.js";
import type { NetworkInterfaceInfo } from "../settings-config.js";
import { addTrustedEntry, BlockEventTrustBanner, removeTrustedEntry, UnreachableTrustedNetworksAdvisory } from "../TrustedNetworksSection.js";
import { LanRequestsRow, PairingWaiting, UnreachableNotice } from "./DevicesPairing.js";
import { useConfigPage } from "./page-context.js";
import { settingsPath } from "./registry.js";

const WIDE = /^(100\.64\.0\.0\/10|10\.0\.0\.0\/8|172\.16\.0\.0\/12|192\.168\.0\.0\/16|0\.0\.0\.0\/0)$/;

interface Advisory { pendingBindHost?: string; bindHostShadowedBy?: "flag" | "env" | null; onListenAll: () => void; onGoToServer: () => void }

function NetworkList({ items, legacy, onChange, unreachable, advisory }: { items: string[]; legacy: boolean; onChange: (v: string[]) => void; unreachable: string[]; advisory: Advisory }) {
  const [ifaces, setIfaces] = useState<NetworkInterfaceInfo[]>([]);
  const [manual, setManual] = useState("");
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    let live = true;
    void Promise.resolve(fetch(`${getApiBase()}/api/network-interfaces`)).then((r) => r.json()).then((d) => { if (live && d?.success) setIfaces(d.data); }).catch(() => {});
    return () => { live = false; };
  }, []);
  const offers = dedupeInterfaceOffers(ifaces).filter((o) => !items.includes(o.value));
  const unofferable = ifaces.filter((i) => i.pointToPoint && !(i.suggestions ?? []).length);
  const add = (v: string) => { const next = addTrustedEntry(items, v); if (next !== items) onChange(next); };
  return (
    <Row stacked testId="trusted-networks" label={legacy ? "Hosts that skip sign-in" : "Networks that may ask to join"} keyName="auth.bypassHosts"
      help={legacy ? "Any device inside these ranges gets in without a code." : "Devices in these ranges may ask to join; each is still approved with a code. Listing a range never grants access."}
      note={legacy ? "Admitted without sign-in." : "These networks may ask to join."} noteTone={legacy ? "warning" : "muted"}>
      <UnreachableTrustedNetworksAdvisory pendingBindHost={advisory.pendingBindHost ?? "127.0.0.1"} unreachable={unreachable}
        bindHostShadowedBy={advisory.bindHostShadowedBy} onListenOnAllInterfaces={advisory.onListenAll} onGoToServerPage={advisory.onGoToServer} />
      <BlockEventTrustBanner trusted={items} onTrust={add} mode={legacy ? "legacy" : "pair"} />
      <div data-testid="trusted-networks-list" className="flex flex-col divide-y divide-[var(--border-secondary)] rounded-md border border-[var(--border-secondary)] px-2">
        {items.length === 0 && <div className="py-2 text-[12px] text-[var(--text-secondary)]">{i18nT("settings.devicesPage.noneYetOnlyPrivateRanges", undefined, "None yet. Only private ranges may ask to join.")}</div>}
        {items.map((it) => (
          <ItemRow key={it} icon={mdiLan} title={<code className="font-mono">{it}</code>} meta={<code className="font-mono">auth.bypassHosts</code>}
            status={WIDE.test(it) ? <SettingsStatusPill tone="warning">{i18nT("settings.devicesPage.veryWide", undefined, "Very wide")}</SettingsStatusPill> : undefined}
            menu={[{ label: "Remove", danger: true, onSelect: () => onChange(removeTrustedEntry(items, it)) }]} />
        ))}
      </div>
      {unofferable.map((i) => (
        <div key={i.name} data-testid={`trusted-networks-unofferable-${i.name}`} className="text-[12px] text-[var(--text-secondary)]">
          <code className="font-mono">{i.address}</code> ({i.label ?? i.name}){i18nT("settings.devicesPage.unofferable", undefined, ": covers only itself, so there is no range to offer. Use Other range to type one.")}
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {offers.map((o) => (
          <button key={o.value} type="button" className={BTN} data-testid={`trusted-networks-offer-${o.value}`} data-wide={o.wide ? "true" : undefined} onClick={() => add(o.value)}>
            <Icon path={mdiPlus} size={0.55} aria-hidden />{o.label}
          </button>
        ))}
        {asking ? (
          <span className="flex gap-2">
            <input autoFocus data-testid="trusted-networks-manual-input" aria-label={i18nT("settings.devicesPage.otherRange", undefined, "Other range")} value={manual} onChange={(e) => setManual(e.target.value)} placeholder={i18nT("settings.devicesPage.ipWildcardOrCidr", undefined, "IP, wildcard, or CIDR")}
              onKeyDown={(e) => { if (e.key === "Enter" && manual.trim()) { add(manual.trim()); setManual(""); setAsking(false); } }}
              className="focus-ring min-h-[32px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 font-mono text-[12px] text-[var(--text-primary)]" />
            <button type="button" className={BTN} data-testid="trusted-networks-manual-add" onClick={() => { if (manual.trim()) add(manual.trim()); setManual(""); setAsking(false); }}>Add</button>
          </span>
        ) : (
          <button type="button" className={BTN} data-testid="trusted-networks-other-range" onClick={() => setAsking(true)}><Icon path={mdiPlus} size={0.55} aria-hidden />Other range</button>
        )}
      </div>
    </Row>
  );
}

export function DevicesPage() {
  const [, navigate] = useLocation();
  const { bindHostShadowedBy, config, networkTrust, original, pendingBindHost, unreachableEntries, update } = useConfigPage();
  // Nothing outside this computer can reach the dashboard: it listens on loopback and no tunnel is on.
  const unreachable = ["127.0.0.1", "localhost", "::1", undefined].includes(original.bindHost) && !original.tunnel?.enabled;
  const draftLegacy = networkTrust?.draftMode === "legacy";
  const savedLegacy = networkTrust?.savedMode === "legacy";
  const peers = networkTrust?.posture?.networkOnly.distinctPeers ?? 0;
  const operatorChoice = (networkTrust?.posture?.trustModeOrigin ?? original.network?.trustModeOrigin) === "operator";
  const setMode = (legacy: boolean) => update((c) => {
    c.network = { ...c.network, trustMode: legacy ? "legacy" : "pair", trustModeOrigin: "operator" };
    if (!legacy) return;
    // Leaving Pair drops a drafted LAN-requests switch back to its saved value (that checkbox lives in the Pair callouts).
    c.pairing = { ...c.pairing, acceptLanRequests: original?.pairing?.acceptLanRequests === true };
  });
  return (
    <>
      {savedLegacy && peers > 0 && (
        <SettingsNotice tone={operatorChoice ? "info" : "warning"} testId="migration-banner" className="mb-6">
          {peers} {peers === 1 ? "device reaches" : "devices reach"} this dashboard by network trust only.{" "}
          {operatorChoice ? "That is your choice. Pair them in Pair a device to stop relying on it." : "Pair each one in Pair a device, or switch off Trust whole networks under Advanced."}
        </SettingsNotice>
      )}
      <Section title={i18nT("settings.devicesPage.pairADevice", undefined, "Pair a device")} testId="pair-a-device"
        help="Open the dashboard on the other device, then scan the code or type the numbers. You approve each device once.">
        {unreachable ? <UnreachableNotice /> : <GatewayPairQR showLanPanel={false} showWaiting={false} />}
        <PairingWaiting />
        <LanRequestsRow />
      </Section>
      <Section title={i18nT("settings.devicesPage.pairedDevices", undefined, "Paired devices")} testId="paired-devices">
        <PairedDevicesSection />
      </Section>
      <Section title={i18nT("settings.devicesPage.howDevicesGetIn", undefined, "How devices get in")} testId="how-in">
        <Row label="Each device pairs once with a code" keyName="network.trustMode" def="pair" testId="trust-mode"
          help="Every phone, laptop or browser is approved once and can be unpaired on its own."
          status={<SettingsStatusPill tone="success">{i18nT("settings.devicesPage.recommended", undefined, "Recommended")}</SettingsStatusPill>}>
          <span className="text-[13px] text-[var(--text-secondary)]">{draftLegacy ? "Not in use" : "In use"}</span>
        </Row>
      </Section>
      <Advanced count={4}>
        <Row label="Addresses this dashboard answers on" keyName="bindHost · allowedHosts" testId="bind-hosts"
          help="Which network address it listens on and which host names it accepts. Other devices can only reach it when these allow it.">
          <button type="button" className="focus-ring min-h-[32px] rounded px-1.5 text-[13px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-hover)]" onClick={() => navigate(settingsPath({ page: "server", sub: null }))}>
            {config.bindHost && config.bindHost !== "127.0.0.1" ? config.bindHost : "Only this computer"}
          </button>
        </Row>
        <Row label="Trust whole networks" keyName="network.trustMode" def="Off" testId="legacy-toggle"
          help="Any device on the listed networks gets full access without a code. Use only on a network you fully control."
          status={<SettingsStatusPill tone="warning">{i18nT("settings.devicesPage.legacy", undefined, "Legacy")}</SettingsStatusPill>}>
          <Switch checked={draftLegacy} onChange={setMode} label="Trust whole networks" />
        </Row>
        {networkTrust && (
          <NetworkTrustNotices {...networkTrust}
            onModeChange={(mode) => setMode(mode === "legacy")}
            onLanChange={(on) => update((c) => { c.pairing = { ...c.pairing, acceptLanRequests: on }; })} />
        )}
        {draftLegacy && <SettingsNotice tone="warning" testId="legacy-warning">{i18nT("settings.devicesPage.anyoneOnTheseNetworksGuests", undefined, "Anyone on these networks, guests included, gets full control without pairing.")}</SettingsNotice>}
        <NetworkList items={config.auth?.bypassHosts ?? []} legacy={draftLegacy}
          unreachable={unreachableEntries}
          advisory={{
            pendingBindHost, bindHostShadowedBy,
            onListenAll: () => update((c) => { c.bindHost = "0.0.0.0"; }),
            onGoToServer: () => navigate(settingsPath({ page: "server", sub: null })),
          }}
          onChange={(nets) => update((c) => { if (!c.auth) c.auth = { secret: "", providers: {} }; c.auth.bypassHosts = nets; })} />
        <Row label="People who signed in" help="People who signed in through the tunnel. Sign-in is set up in Remote access." testId="signed-in" stacked>
          <UsersSection />
        </Row>
      </Advanced>
    </>
  );
}
