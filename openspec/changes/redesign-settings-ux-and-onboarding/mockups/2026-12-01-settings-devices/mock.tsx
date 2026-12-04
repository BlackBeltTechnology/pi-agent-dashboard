// Security & access › Devices: pair a phone, see paired devices, choose how devices get in.
// Current = the REAL Security page (pair link, paired devices, trust mode, trusted networks are all in it).
// Audit: F7 (pairing spread over Gateway + Security), F11 (jargon), F10 (phone), audit §4 (pairing: QR + numeric code kept, never auto-approve).
//
// Feature map (old control -> where it is now):
//   Security › "Pair a device" (link row) ........................... Pair a device card: QR + numeric code, endpoint, expiry, "New code"
//   Gateway › Connect a device (QR payload, no_reachable_endpoint) .. Pair a device card (empty state explains how to make it reachable)
//   Gateway › "Devices on this network: accept requests" ............ "Let devices on this network ask to join" toggle in the pairing card (pairing.acceptLanRequests, OFF by default)
//   Pair requests (pending, approve by typing the code) ............. "A device wants to join" row: type the code it shows, Approve stays off until it matches; Reject
//   Security › Paired devices (list, revoke) ........................ Paired devices (ItemRow per device; Unpair + Rename in the ⋮ menu, Unpair confirms)
//   Paired devices › revoked list ................................... "Recently unpaired" collapsed list
//   Security › Network access trust mode (Pair / Trust networks) .... "How devices get in": Pair each device (recommended); Trust whole networks in Advanced (legacy)
//   Security › Trusted networks (CIDR list) ......................... Advanced › "Hosts that skip sign-in" (auth.bypassHosts), always listed, with "+ Add" and suggestions from this computer's networks
//   Security › Users ................................................ Advanced › "People who signed in" (read-only list)
//   Protection kept: QR + numeric code, typed code to approve (no one-click Approve), LAN requests off by default, nothing auto-approved, legacy never the default, wide ranges warned.
import { Advanced, BTN, BTN_PRIMARY, ItemRow, NextPhone, NextSettings, PageHeader, Row, Section, type SaveState, Switch } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsCopyButton, SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiCellphone, mdiChevronRight, mdiLan, mdiPlus, mdiRefresh, mdiTablet } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 900;
const CODE = "482 913"; // shown on the dashboard for the pairing card
const DEVICE_CODE = "4821 7730"; // shown on the asking device; typed here to approve it
const COPY_STRING = "https://mac-type.tail37f828.ts.net:8000/pair#v1.eyJ1IjoibWFjLXR5cGUifQ";
const FINGERPRINT = "3F:9A:C4:1D:7B:20:E8:55:A1:0C:96:4E:D2:7F:38:BB:61:09:CE:5A:F4:12:8D:70:2B:E6:93:AC:17:4D:FA:80";
const URLS = ["https://mac-type.tail37f828.ts.net:8000", "https://dana-macbook.share.zrok.io"];
const REQUEST_URL = "http://192.168.10.172:8000/pair?request";

/** Illustrative QR: deterministic cells + three finder squares, token colours only. */
function Qr({ size = 148 }: { size?: number }) {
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

interface Device { id: string; name: string; meta: string; last: string }
const DEVICES: Device[] = [
  { id: "iphone", name: "Dana's iPhone 15", meta: "Safari on iOS 19 · paired 2 days ago", last: "Active 5 minutes ago" },
  { id: "ipad", name: "Dana's iPad", meta: "Safari on iPadOS 19 · paired 3 weeks ago", last: "Last seen 6 days ago" },
];

type Phase = "unreachable" | "ready" | "request" | "done";
interface Opts { typed?: string; lan?: boolean; banner?: "upgrade" | "operator"; phase?: Phase; devices?: Device[]; confirm?: string | null; legacy?: boolean; advancedOpen?: boolean; r?: string }
interface Ctl { devices: Device[]; setDevices: (d: Device[]) => void; confirm: string | null; setConfirm: (c: string | null) => void }
function useCtl(d0: Device[] = DEVICES, c0: string | null = null): Ctl {
  const [devices, setDevices] = useState<Device[]>(d0);
  const [confirm, setConfirm] = useState<string | null>(c0);
  return { devices, setDevices, confirm, setConfirm };
}
function dialogFor(ctl: Ctl, fixed = false) {
  const t = ctl.devices.find((d) => d.id === ctl.confirm);
  if (!t) return null;
  return <ConfirmDialog fixed={fixed} device={t} onCancel={() => ctl.setConfirm(null)} onConfirm={() => { ctl.setDevices(ctl.devices.filter((x) => x.id !== t.id)); ctl.setConfirm(null); }} />;
}

function ConfirmDialog({ device, onCancel, onConfirm, fixed = false }: { device: Device; onCancel: () => void; onConfirm: () => void; fixed?: boolean }) {
  return (
    <div className={`${fixed ? "fixed" : "absolute"} inset-0 z-10 flex items-center justify-center bg-[var(--bg-primary)]/80 p-4`} data-testid="unpair-dialog">
      <div role="dialog" aria-modal="true" aria-label={`Unpair ${device.name}`} className="w-full max-w-[400px] rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 shadow-lg">
        <h3 className="text-base font-semibold text-[var(--text-primary)]">Unpair {device.name}?</h3>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">It loses access right away. To use it again, pair it with a new code.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={BTN} onClick={onCancel} data-testid="unpair-cancel">Cancel</button>
          <button type="button" className={BTN_PRIMARY} onClick={onConfirm} data-testid="unpair-confirm">Unpair</button>
        </div>
      </div>
    </div>
  );
}

function NetworkList({ items, onChange, legacy }: { items: string[]; onChange: (v: string[]) => void; legacy: boolean }) {
  const sugg = [{ v: "192.168.10.0/24", t: "This Wi-Fi (en0)" }, { v: "100.64.0.0/10", t: "Your whole tailnet" }];
  return (
    <Row stacked label="Hosts that skip sign-in" keyName="auth.bypassHosts" testId="trusted-networks"
      help={legacy ? "Any device inside these ranges gets in without a code." : "Devices in these ranges may ask to join; each is still approved with a code. Listing a range never grants access."}
      note={legacy ? "Admitted without sign-in." : "These networks may ask to join."} noteTone={legacy ? "warning" : "muted"}>
      <div className="flex flex-col divide-y divide-[var(--border-secondary)] rounded-md border border-[var(--border-secondary)] px-2">
        {items.length === 0 && <div className="py-2 text-[12px] text-[var(--text-secondary)]">None yet. Only private ranges may ask to join.</div>}
        {items.map((it) => (
          <ItemRow key={it} icon={mdiLan} title={<code className="font-mono">{it}</code>}
            status={it.startsWith("100.64") ? <SettingsStatusPill tone="warning">Very wide</SettingsStatusPill> : undefined}
            menu={[{ label: "Remove", danger: true, onSelect: () => onChange(items.filter((x) => x !== it)) }]} />
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {sugg.filter((g) => !items.includes(g.v)).map((g) => (
          <button key={g.v} type="button" className={BTN} onClick={() => onChange([...items, g.v])}><Icon path={mdiPlus} size={0.55} aria-hidden />{g.t}</button>
        ))}
        <button type="button" className={BTN}><Icon path={mdiPlus} size={0.55} aria-hidden />Other range</button>
      </div>
    </Row>
  );
}

function Body(o: Opts & { ctl: Ctl; onDirty?: (d: boolean) => void }) {
  const { phase: p0 = "ready", legacy: l0 = false, advancedOpen = false, r = "", ctl, onDirty } = o;
  const [phase, setPhase] = useState<Phase>(p0);
  const { devices, setDevices, setConfirm } = ctl;
  const [lan, setLan] = useState(!!o.lan);
  const [typed, setTyped] = useState(o.typed ?? "");
  const match = typed.replace(/\D/g, "") === DEVICE_CODE.replace(" ", "");
  const [legacy, setLegacy] = useState(l0);
  const [nets, setNets] = useState<string[]>(["192.168.10.0/24"]);
  const pick = (v: boolean) => { setLegacy(v); onDirty?.(v); };
  return (
    <div>
      <PageHeader title="Devices" description="Phones and computers that may open this dashboard." />
      {o.banner && (
        <Fix n={`${r}0`} tip="Who gets in by network alone" block>
          <SettingsNotice tone={o.banner === "upgrade" ? "warning" : "info"} testId="migration-banner">
            {o.banner === "upgrade"
              ? "3 devices reach this dashboard by network trust only. Pair each one in Pair a device, or switch off Trust whole networks under Advanced."
              : "3 devices reach this dashboard by network trust only. That is your choice. Pair them in Pair a device to stop relying on it."}
          </SettingsNotice>
        </Fix>
      )}
      <Fix n={`${r}1`} tip="QR + code, with a real empty state" block>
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
                <div className="mt-1 text-[12px] text-[var(--text-secondary)]">Expires in <span data-testid="pair-ttl">4 min</span></div>
                <button type="button" className={`${BTN} mt-2`}><Icon path={mdiRefresh} size={0.55} aria-hidden />New code</button>
              </div>
            </div>
          )}
          {phase !== "unreachable" && (
            <>
              <Row stacked label="Pairing link" help="Paste this on the other device if it cannot scan the code." testId="pair-copy-string">
                <div className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--text-primary)]">{COPY_STRING}</code><SettingsCopyButton text={COPY_STRING} label="Copy" /></div>
              </Row>
              <Row stacked label="Fingerprint" help="The other device shows the same fingerprint when it is talking to this dashboard." testId="pair-fingerprint">
                <code className="break-all font-mono text-[12px] text-[var(--text-primary)]">{FINGERPRINT}</code>
              </Row>
              <Row stacked label="Addresses" help="Where the other device can reach this dashboard." testId="pair-urls">
                {URLS.map((u) => (
                  <div key={u} className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--text-primary)]">{u}</code><SettingsCopyButton text={u} label="Copy" /></div>
                ))}
              </Row>
            </>
          )}
          {lan && (
            <Row stacked label="Request page" help="Open this address in the browser of a device on your Wi-Fi, then choose Request access." testId="request-urls">
              <div className="flex items-center gap-2"><code className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--text-primary)]">{REQUEST_URL}</code><SettingsCopyButton text={REQUEST_URL} label="Copy" /></div>
            </Row>
          )}
          {lan && (phase === "request" || phase === "ready") && (
            <>
              <ItemRow testId="knock-row" icon={mdiLan} title="192.168.16.31"
                status={<><SettingsStatusPill tone="neutral">Network request</SettingsStatusPill><SettingsStatusPill tone="warning">Unencrypted</SettingsStatusPill></>}
                meta="says “Roberts-MacBook-Pro” · 1 min ago" action={<button type="button" className={BTN} aria-label="Review request from 192.168.16.31" onClick={() => setPhase("request")}>Review</button>} />
              <ItemRow testId="qr-row" icon={mdiCellphone} title="Pixel 9" status={<SettingsStatusPill tone="neutral">Pairing link</SettingsStatusPill>} meta="Opened your pairing link · 2 min ago"
                action={<button type="button" className={BTN} aria-label="Review pairing link from Pixel 9" onClick={() => setPhase("request")}>Review</button>} />
            </>
          )}
          {phase === "request" && (
            <SettingsNotice tone="info" testId="pair-request" actions={<><button type="button" className={BTN_PRIMARY} disabled={!match} data-testid="pair-approve" onClick={() => { setPhase("done"); setDevices([{ id: "pixel", name: "Pixel 9", meta: "Chrome on Android 16", last: "Active now" }, ...devices]); }}>Approve</button><button type="button" className={BTN} onClick={() => setPhase("ready")}>Reject</button></>}>
              <strong>Pixel 9 wants to join.</strong> Type the 8-digit code shown on its screen to approve it.
              <input aria-label="Code shown on the device" inputMode="numeric" placeholder="0000 0000" value={typed} onChange={(e) => setTyped(e.target.value)} data-testid="pair-code-input"
                className="focus-ring mt-2 block min-h-[32px] w-40 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 font-mono text-[14px] tracking-widest text-[var(--text-primary)]" />
            </SettingsNotice>
          )}
          {phase === "done" && <SettingsNotice tone="success">Pixel 9 is paired.</SettingsNotice>}
          <Row label="Let devices on this network ask to join" keyName="pairing.acceptLanRequests" def="Off" testId="lan-requests"
            help="A phone on your Wi-Fi can ask to connect. You still approve it by typing the code it shows. Without TLS, traffic on your network is not encrypted.">
            <span className="inline-flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">{lan ? "On" : "Off"}<Switch checked={lan} onChange={setLan} label="Let devices on this network ask to join" /></span>
          </Row>
        </Section>
      </Fix>
      <Fix n={`${r}2`} tip="One row per device, Unpair in ⋮" block>
        <Section title={`Paired devices · ${devices.length}`} testId="paired-devices">
          {devices.length === 0 && <div className="text-[13px] text-[var(--text-secondary)]">No device yet. Scan the code above to add one.</div>}
          {devices.map((d) => (
            <ItemRow key={d.id} testId={`device-${d.id}`} icon={d.id === "ipad" ? mdiTablet : mdiCellphone} title={d.name} meta={`${d.meta} · ${d.last}`}
              status={d.last === "Active now" ? <SettingsStatusPill tone="success">Active now</SettingsStatusPill> : undefined}
              menu={[{ label: "Rename" }, { label: "Unpair", danger: true, onSelect: () => setConfirm(d.id) }]} />
          ))}
          <Row label="Recently unpaired" help="Devices you unpaired in the last 30 days, so you can tell what changed." testId="recently-unpaired">
            <span className="text-[13px] text-[var(--text-secondary)]">None</span>
          </Row>
        </Section>
      </Fix>
      <Fix n={`${r}3`} tip="Pair each device, the safe default" block>
        <Section title="How devices get in" testId="how-in">
          <Row label="Each device pairs once with a code" keyName="network.trustMode" def="pair" testId="trust-mode"
            help="Every phone, laptop or browser is approved once and can be unpaired on its own."
            status={<SettingsStatusPill tone="success">Recommended</SettingsStatusPill>}>
            <span className="text-[13px] text-[var(--text-secondary)]">{legacy ? "Not in use" : "In use"}</span>
          </Row>
        </Section>
      </Fix>
      <Fix n={`${r}4`} tip="Legacy mode hidden, with a warning" block>
        <Advanced open={advancedOpen} count={4}>
          <Row label="Addresses this dashboard answers on" keyName="bindHost · allowedHosts" testId="bind-hosts"
            help="Which network address it listens on and which host names it accepts. Other devices can only reach it when these allow it.">
            <span className="text-[13px] text-[var(--text-secondary)]">This computer only</span>
          </Row>
          <Row label="Trust whole networks" keyName="network.trustMode" def="Off" testId="legacy-toggle"
            help="Any device on the listed networks gets full access without a code. Use only on a network you fully control."
            status={<SettingsStatusPill tone="warning">Legacy</SettingsStatusPill>}>
            <Switch checked={legacy} onChange={pick} label="Trust whole networks" />
          </Row>
          {legacy && <SettingsNotice tone="warning" testId="legacy-warning">Anyone on these networks, guests included, gets full control without pairing.</SettingsNotice>}
          <NetworkList items={nets} onChange={setNets} legacy={legacy} />
          <Row label="People who signed in" help="People who signed in through the tunnel. Sign-in is set up in Remote access." testId="signed-in">
            <span className="text-[13px] text-[var(--text-secondary)]">No one yet</span>
          </Row>
        </Advanced>
      </Fix>
    </div>
  );
}

function Page(o: Opts) {
  const [dirty, setDirty] = useState(!!o.legacy && !o.banner);
  const ctl = useCtl(o.devices, o.confirm ?? null);
  const bar: SaveState = dirty ? { kind: "dirty", count: 2 } : { kind: "clean" };
  return <NextSettings page="devices" setup={null} saveBar={bar} dirty={dirty ? ["devices"] : []} overlay={dialogFor(ctl)} children={<Body {...o} legacy={o.legacy || !!o.banner} ctl={ctl} onDirty={setDirty} />} />;
}

function PhoneBody({ r }: { r: string }) {
  const ctl = useCtl();
  return <><Body ctl={ctl} r={r} />{dialogFor(ctl, true)}</>;
}

const stage = (h: number, n: ReactNode) => <div style={{ height: h }}>{n}</div>;

const mock: Mock = {
  title: "Devices - pair, list, how devices get in",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="security" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Security: pairing and trust today", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="security" />, fixtures, script: [{ say: "Security: pairing and trust today", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Devices - desktop", width: 1200, fixtures,
      why: "F7/F11: pairing is a link row to another page; trust mode and networks are config words -> one Devices page.",
      current: <Issue n={1} tip="Pairing is a link to another page" block>{stage(H, <SettingsPage page="security" />)}</Issue>,
      proposed: stage(1900, <Page />),
    },
    {
      title: "Devices - pairing states", width: 1200, fixtures,
      why: "Audit §4: QR + code kept; approving needs the typed code. Draw each state a first-time user meets.",
      steps: [
        { label: "no reachable address", proposed: stage(760, <Page phase="unreachable" devices={[]} r="s" />) },
        { label: "code ready", proposed: stage(1500, <Page phase="ready" devices={[]} r="t" />) },
        { label: "device asks to join", proposed: stage(1700, <Page phase="request" r="u" />) },
        { label: "code typed", proposed: stage(1700, <Page phase="request" typed="4821 7730" r="z" />) },
        { label: "approved", proposed: stage(1700, <Page phase="done" r="v" />) },
        { label: "requests on, a network request waits", proposed: stage(1900, <Page lan phase="request" r="q" />) },
      ],
    },
    {
      title: "Devices - unpair and legacy", width: 1200, fixtures,
      why: "Remove asks first (issue #1216); legacy trust sits under Advanced with a plain warning and a Save bar.",
      steps: [
        { label: "unpair confirm", proposed: stage(900, <Page confirm="iphone" r="w" />) },
        { label: "migration banner (upgrade)", proposed: stage(1700, <Page banner="upgrade" advancedOpen r="m" />) },
        { label: "migration banner (your choice)", proposed: stage(1700, <Page banner="operator" r="n" />) },
        { label: "legacy chosen", proposed: stage(1500, <Page legacy advancedOpen r="x" />) },
      ],
    },
    {
      title: "Devices - click through", width: 1200, fixtures,
      why: "Unpair lives in the ⋮ menu; the confirm names the device; Cancel keeps it (S5, #1216).",
      proposed: stage(900, <Page r="y" />),
      script: [
        { say: "Open the menu of Dana's iPhone", target: '[data-testid="device-iphone"] [data-testid="next-menu"]', act: "click" },
        { say: "Unpair", target: '[data-testid="device-iphone"] [role="menuitem"]:last-child', act: "click" },
        { say: "Confirm names the device", target: "unpair-dialog", act: "spot" },
        { say: "Cancel keeps it", target: "unpair-cancel", act: "click" },
      ],
    },
    {
      title: "Devices - phone", phone: true, fixtures,
      why: "F10: QR on top, device rows with a ⋮ menu, confirm fills the screen.",
      current: <Issue n={2} tip="Long form, pair link buried" block><div style={{ height: 760 }}><SettingsPage page="security" /></div></Issue>,
      proposed: <Fix n={2} tip="QR first, devices below" block><div style={{ height: 760 }}><NextPhone page="devices" setup={null} pages={{ devices: <PhoneBody r="p" /> }} /></div></Fix>,
    },
  ],
};
export default mock;
