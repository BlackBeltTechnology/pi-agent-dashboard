// Shared pairing view: Security & access › Devices › "Pair a device". ONE component, two homes:
// the Devices page and the setup flow's "Pair your phone" step (W1/W2, reconcile 2026-12-04).
// QR, pairing link (copy string), full fingerprint, addresses, the device's 8-digit code typed here, approval.
// `tunnelOnly` = the From anywhere preset: the tunnel link is the only address, no Wi-Fi request page or switch.
import { BTN, BTN_PRIMARY, ItemRow, Row, Section, Switch } from "@locate/settings-next.tsx";
import { SettingsCopyButton, SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiCellphone, mdiChevronRight, mdiLan, mdiLockOpenOutline, mdiRefresh } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useEffect, useState } from "react";

export const CODE = "482 913"; // shown on the dashboard for the pairing card
export const DEVICE_CODE = "4821 7730"; // shown on the asking device; typed here to approve it
const COPY_STRING = "https://mac-type.tail37f828.ts.net:8000/pair#v1.eyJ1IjoibWFjLXR5cGUifQ";
const FINGERPRINT = "3F:9A:C4:1D:7B:20:E8:55:A1:0C:96:4E:D2:7F:38:BB:61:09:CE:5A:F4:12:8D:70:2B:E6:93:AC:17:4D:FA:80";
const URLS = ["https://mac-type.tail37f828.ts.net:8000", "https://dana-macbook.share.zrok.io"];
const TUNNEL_URLS = ["https://dana-macbook.share.zrok.io"];
const TUNNEL_COPY_STRING = "https://dana-macbook.share.zrok.io/pair#v1.eyJ1IjoibWFjLXR5cGUifQ";
const REQUEST_URL = "http://192.168.10.172:8000/pair?request";

/** Illustrative QR: deterministic cells + three finder squares, token colours only. */
export function Qr({ size = 148 }: { size?: number }) {
  const n = 25;
  const cells: ReactNode[] = [];
  const finder = (x: number, y: number) => x < 8 && y < 8 || x > n - 9 && y < 8 || x < 8 && y > n - 9;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (finder(x, y)) continue;
    if (((x * 7 + y * 13 + x * y * 3) % 5) < 2) cells.push(<rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" />);
  }
  const f = (ox: number, oy: number) => (
    <g key={`${ox}${oy}`}><rect x={ox} y={oy} width="7" height="7" /><rect x={ox + 1} y={oy + 1} width="5" height="5" style={{ fill: "var(--bg-primary)" }} /><rect x={ox + 2} y={oy + 2} width="3" height="3" /></g>
  );
  return (
    <svg role="img" aria-label="QR code to scan with your phone (illustration)" width={size} height={size} viewBox={`-1 -1 ${n + 2} ${n + 2}`} style={{ fill: "var(--text-primary)" }} data-testid="pair-qr">
      <rect x="-1" y="-1" width={n + 2} height={n + 2} style={{ fill: "var(--bg-primary)" }} />
      {cells}{f(0, 0)}{f(n - 7, 0)}{f(0, n - 7)}
    </svg>
  );
}

export type Phase = "unreachable" | "ready" | "request" | "done";

export function PairingView({ phase: p0 = "ready", lan: lan0 = false, typed: t0 = "", tunnelOnly = false, expired = false, autoAsk = false, pairedNotice = true, onLan, onPaired, onNewCode, onPhase }: {
  phase?: Phase; lan?: boolean; typed?: string; tunnelOnly?: boolean;
  /** The code ran out: "Expired" instead of the countdown (the host shows the New code button). */
  expired?: boolean;
  /** Mock only: the phone scans the QR and asks to join 1.2 s after mount. */
  autoAsk?: boolean;
  /** Devices shows "<name> is paired."; setup shows it in its own status line. */
  pairedNotice?: boolean;
  onLan?: (v: boolean) => void; onPaired?: () => void; onNewCode?: () => void; onPhase?: (p: Phase) => void;
}) {
  const [phase, setPhaseRaw] = useState<Phase>(p0);
  const setPhase = (p: Phase) => { setPhaseRaw(p); onPhase?.(p); };
  const [lan, setLanRaw] = useState(lan0);
  const setLan = (v: boolean) => { setLanRaw(v); onLan?.(v); };
  const [typed, setTyped] = useState(t0);
  const match = typed.replace(/\D/g, "") === DEVICE_CODE.replace(" ", "");
  useEffect(() => {
    if (!autoAsk || phase !== "ready") return;
    const t = setTimeout(() => setPhase("request"), 1200);
    return () => clearTimeout(t);
  }, [autoAsk, phase]);
  const urls = tunnelOnly ? TUNNEL_URLS : URLS;
  const copy = tunnelOnly ? TUNNEL_COPY_STRING : COPY_STRING;
  const showLan = lan && !tunnelOnly;
  return (
    <Section title="Pair a device" help="Open the dashboard on the other device, then scan the code or type the numbers. You approve each device once." testId="pair">
      {phase === "unreachable" ? (
        <>
          <SettingsNotice tone="warning" testId="pair-unreachable" actions={<button type="button" className={BTN_PRIMARY}>Choose the phone preset<Icon path={mdiChevronRight} size={0.5} aria-hidden /></button>}>
            Other devices can't reach this dashboard yet. It only listens on this computer.
          </SettingsNotice>
          <p data-testid="pair-localhost-note" className="text-[12px] text-[var(--text-secondary)]">You opened this page at <code className="font-mono">http://localhost</code>. Only this computer can use that address.</p>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-4">
          <Qr />
          <div className="min-w-0 flex-1 basis-52">
            <div className="text-[12px] text-[var(--text-secondary)]">Or type this code on the device</div>
            <div className="mt-0.5 font-mono text-3xl font-semibold tracking-widest text-[var(--text-primary)]" data-testid="pair-code">{CODE}</div>
            <div className="mt-1 text-[12px] text-[var(--text-secondary)]">{expired ? "Expired" : <>Expires in <span data-testid="pair-ttl">4 min</span></>}</div>
            <button type="button" className={`${BTN} mt-2`} onClick={onNewCode}><Icon path={mdiRefresh} size={0.55} aria-hidden />New code</button>
          </div>
        </div>
      )}
      {phase !== "unreachable" && (
        <>
          <Row stacked label="Pairing link" help="Paste this on the other device if it cannot scan the code." testId="pair-copy-string">
            <div className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--text-primary)]">{copy}</code><SettingsCopyButton text={copy} label="Copy" /></div>
          </Row>
          <Row stacked label="Fingerprint" help="The other device shows the same fingerprint when it is talking to this dashboard." testId="pair-fingerprint">
            <code className="break-all font-mono text-[12px] text-[var(--text-primary)]">{FINGERPRINT}</code>
          </Row>
          <Row stacked label={tunnelOnly ? "Tunnel link" : "Addresses"} help={tunnelOnly ? "The phone reaches this dashboard through the tunnel." : "Where the other device can reach this dashboard."} testId="pair-urls">
            {urls.map((u) => (
              <div key={u} className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--text-primary)]">{u}</code><SettingsCopyButton text={u} label="Copy" /></div>
            ))}
          </Row>
        </>
      )}
      {showLan && (
        <Row stacked label="Request page" help="Open this address in the browser of a device on your Wi-Fi, then choose Request access." testId="request-urls">
          <div className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--text-primary)]">{REQUEST_URL}</code><SettingsCopyButton text={REQUEST_URL} label="Copy" /></div>
        </Row>
      )}
      {showLan && (phase === "request" || phase === "ready") && (
        <>
          <ItemRow testId="knock-row" icon={mdiLan} title="192.168.16.31"
            status={<><SettingsStatusPill tone="neutral">Network request</SettingsStatusPill><SettingsStatusPill tone="warning" icon={mdiLockOpenOutline}>Unencrypted</SettingsStatusPill></>}
            meta="says “Roberts-MacBook-Pro” · 1 min ago" action={<button type="button" className={BTN} aria-label="Review request from 192.168.16.31" onClick={() => setPhase("request")}>Review</button>} />
          <ItemRow testId="qr-row" icon={mdiCellphone} title="Pixel 9" status={<SettingsStatusPill tone="neutral">Pairing link</SettingsStatusPill>} meta="Opened your pairing link · 2 min ago"
            action={<button type="button" className={BTN} aria-label="Review pairing link from Pixel 9" onClick={() => setPhase("request")}>Review</button>} />
        </>
      )}
      {phase === "request" && (
        <SettingsNotice tone="info" testId="pair-request" actions={<><button type="button" className={BTN_PRIMARY} disabled={!match} data-testid="pair-approve" onClick={() => { setPhase("done"); onPaired?.(); }}>Approve</button><button type="button" className={BTN} onClick={() => setPhase("ready")}>Reject</button></>}>
          <strong>Pixel 9 wants to join.</strong> Type the 8-digit code shown on its screen to approve it.
          <input aria-label="Code shown on the device" inputMode="numeric" placeholder="0000 0000" value={typed} onChange={(e) => setTyped(e.target.value)} data-testid="pair-code-input"
            className="focus-ring mt-2 block min-h-[32px] w-40 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 font-mono text-[14px] tracking-widest text-[var(--text-primary)]" />
        </SettingsNotice>
      )}
      {phase === "done" && pairedNotice && <SettingsNotice tone="success">Pixel 9 is paired.</SettingsNotice>}
      {!tunnelOnly && (
        <Row label="Let devices on this network ask to join" keyName="pairing.acceptLanRequests" def="Off" testId="lan-requests"
          help="A phone on your Wi-Fi can ask to connect. You still approve it by typing the code it shows. Without TLS, traffic on your network is not encrypted.">
          <span className="inline-flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">{lan ? "On" : "Off"}<Switch checked={lan} onChange={setLan} label="Let devices on this network ask to join" /></span>
        </Row>
      )}
    </Section>
  );
}
