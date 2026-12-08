/**
 * Devices › Pair a device, the parts around the QR: "A device wants to join" (approved ONLY by typing
 * the 8-digit code the device shows; no one-click Approve), "Let devices on this network ask to join"
 * (`pairing.acceptLanRequests`, off by default, written with the Save bar) with the request page + Copy,
 * and the notice shown while nothing outside this computer can reach the dashboard.
 * See change: redesign-settings-ux-and-onboarding (task 13.3, specs qr-device-pairing + lan-knock-pairing, mock 2026-12-01-settings-devices).
 */
import { SettingsCopyButton, SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiCellphone, mdiChevronRight, mdiLan, mdiLockOpenOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocation } from "wouter";
import { getGatewayEndpoints } from "../../../lib/gateway/gateway-endpoints.js";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { describeUserAgent } from "../../../lib/pairing/describe-user-agent.js";
import { approvePending, denyPending, type PendingPairing } from "../../../lib/pairing/pairing-approval-api.js";
import { pairingApprovalStore } from "../../../lib/pairing/pairing-approval-store.js";
import { BTN, BTN_PRIMARY, CONTROL, ItemRow, Row } from "../kit/index.js";
import { Switch } from "../kit/Switch.js";
import { useConfigPage } from "./page-context.js";
import { settingsPath } from "./registry.js";

const CODE_LENGTH = 8;
const age = (at: number) => {
  const min = Math.max(0, Math.round((Date.now() - at) / 60_000));
  return min < 1 ? "just now" : min < 60 ? `${min} min ago` : `${Math.round(min / 60)} h ago`;
};
const deviceName = (p: PendingPairing) => (p.provenance === "knock" && p.requesterName ? p.requesterName : describeUserAgent(p.userAgent));

/** A waiting device: Review opens the typed-code approval inline. A wrong code approves nothing. */
function WaitingRow({ p }: { p: PendingPairing }) {
  const knock = p.provenance === "knock";
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const digits = typed.replace(/\D/g, "");
  const drop = () => pairingApprovalStore.setPending(pairingApprovalStore.getState().pending.filter((x) => x.pendingId !== p.pendingId));
  const approve = async () => {
    if (digits.length !== CODE_LENGTH || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await approvePending(p.pendingId, digits);
      if (res.ok) { setMessage(`${res.device.label} is paired.`); drop(); }
      else if ("attemptsLeft" in res) setMessage(`That code does not match. ${res.attemptsLeft} ${res.attemptsLeft === 1 ? "try" : "tries"} left.`);
      else setMessage(`Could not approve: ${res.error}`);
    } catch (e) {
      setMessage(`Could not approve: ${(e as Error)?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  };
  const reject = async () => {
    setBusy(true);
    try { await denyPending(p.pendingId); drop(); } catch (e) { setMessage(`Could not reject: ${(e as Error)?.message ?? e}`); } finally { setBusy(false); }
  };
  const name = deviceName(p);
  return (
    <div data-testid="pairing-waiting-row" data-pending-id={p.pendingId}>
      <ItemRow icon={knock ? mdiLan : mdiCellphone} title={knock ? (p.remoteAddress ?? "—") : name}
        status={<>
          <SettingsStatusPill tone="neutral">{knock ? "Network request" : "Pairing link"}</SettingsStatusPill>
          {knock && p.unencrypted && <SettingsStatusPill tone="warning" icon={mdiLockOpenOutline}>{i18nT("settings.devicesPairing.unencrypted", undefined, "Unencrypted")}</SettingsStatusPill>}
        </>}
        meta={knock ? `${p.requesterName ? `says “${p.requesterName}” · ` : ""}${describeUserAgent(p.userAgent)} · ${age(p.createdAt)}` : `Opened your pairing link · ${age(p.createdAt)}`}
        action={<button type="button" className={BTN} data-testid="pairing-waiting-review" aria-label={knock ? `Review request from ${p.remoteAddress ?? "this device"}` : `Review pairing link from ${name}`} onClick={() => setOpen(!open)}>{open ? "Hide" : "Review"}</button>} />
      {open && (
        <SettingsNotice tone="info" testId="pair-request"
          actions={<>
            <button type="button" className={BTN_PRIMARY} data-testid="pair-approve" disabled={digits.length !== CODE_LENGTH || busy} onClick={() => void approve()}>Approve</button>
            <button type="button" className={BTN} data-testid="pair-reject" disabled={busy} onClick={() => void reject()}>Reject</button>
          </>}>
          <strong>{name} wants to join.</strong> Type the 8-digit code shown on its screen to approve it.
          <input aria-label={i18nT("settings.devicesPairing.codeShownOnTheDevice", undefined, "Code shown on the device")} inputMode="numeric" placeholder="0000 0000" value={typed} onChange={(e) => setTyped(e.target.value)} data-testid="pair-code-input"
            onKeyDown={(e) => { if (e.key === "Enter") void approve(); }} className={`${CONTROL} mt-2 block w-40 font-mono tracking-widest`} />
          {message && <div role="status" data-testid="pair-request-message" className="mt-1 text-[12px]">{message}</div>}
        </SettingsNotice>
      )}
    </div>
  );
}

export function PairingWaiting() {
  const { pending } = useSyncExternalStore(pairingApprovalStore.subscribe, pairingApprovalStore.getState);
  if (pending.length === 0) return null;
  return <>{pending.map((p) => <WaitingRow key={p.pendingId} p={p} />)}</>;
}

/** The operator switch for LAN requests: a draft config edit (Save bar), never an instant write. */
export function LanRequestsRow() {
  const { config, update } = useConfigPage();
  const on = config.pairing?.acceptLanRequests === true;
  const [urls, setUrls] = useState<string[]>([]);
  useEffect(() => {
    if (!on) { setUrls([]); return; }
    let live = true;
    void Promise.resolve(getGatewayEndpoints()).then((eps) => { if (live) setUrls(eps.filter((e) => e.kind === "lan").map((e) => `${e.url.replace(/\/+$/, "")}/pair?request`)); }).catch(() => {});
    return () => { live = false; };
  }, [on]);
  return (
    <>
      <Row label="Let devices on this network ask to join" keyName="pairing.acceptLanRequests" def="Off" testId="lan-requests"
        help="A phone on your Wi-Fi can ask to connect. You still approve it by typing the code it shows. Without TLS, traffic on your network is not encrypted.">
        <span className="inline-flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
          <span data-testid="lan-requests-state">{on ? "On" : "Off"}</span>
          <Switch label="Let devices on this network ask to join" checked={on} onChange={(v) => update((c) => { c.pairing = { ...c.pairing, acceptLanRequests: v }; })} />
        </span>
      </Row>
      {on && urls.length > 0 && (
        <Row stacked label="Request page" testId="request-urls" help="Open this address in the browser of a device on your Wi-Fi, then choose Request access.">
          {urls.map((u) => (
            <div key={u} className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--text-primary)]">{u}</code><SettingsCopyButton text={u} label="Copy" /></div>
          ))}
        </Row>
      )}
    </>
  );
}

/** Nothing outside this computer can reach the dashboard yet: say so and offer the phone preset. */
export function UnreachableNotice() {
  const [, navigate] = useLocation();
  return (
    <>
      <SettingsNotice tone="warning" testId="pair-unreachable"
        actions={<button type="button" className={BTN_PRIMARY} onClick={() => navigate(settingsPath({ page: "security-overview", sub: null }))}>Choose the phone preset<Icon path={mdiChevronRight} size={0.5} aria-hidden /></button>}>
        Other devices can't reach this dashboard yet. It only listens on this computer.
      </SettingsNotice>
      <p data-testid="pair-localhost-note" className="text-[12px] text-[var(--text-secondary)]">You opened this page at <code className="font-mono">{window.location.origin}</code>. Only this computer can use that address.</p>
    </>
  );
}
