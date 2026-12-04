// Security & access › Overview: "Who can reach this dashboard?" presets + effective posture + Advanced.
// Current = the REAL Security page (and, in frame 2, the real Access page). Proposed = shared next shell (ui-plan.md §2, §7).
// Audit: F7 (remote access spread over 5 places), F11 (jargon), F12 (state contradicts itself); audit §4 (host gate, trust mode, tunnel+auth).
//
// Feature map (old control -> where it is now):
//   Security › Network access trust mode (Pair / Trust networks) ... preset sets "Pair each device"; mode radio lives in Devices › Advanced (link row here)
//   Security › Trusted networks .................................... Devices › Advanced (link row here)
//   Security › Allowed hostnames (mode, additional, admitted, refusals) . Advanced › "Host check" + "Allowed hostnames" (written by the preset)
//   Access › listen interface (local / all / specific) ............. Advanced › "Listen on" radios (written by the preset)
//   Access › AllowedHosts (host gate mode enforce/report) ........... Advanced › "Host check"
//   Access › Trusted Types / CSP .................................... Advanced › "Content security"
//   Security › Bypass URL prefixes ................................. Advanced › "Paths that skip sign-in" (list editor)
//   Security › OAuth providers / Allowed users / Redirect base ...... Remote access › Sign-in (own mock)
//   Gateway › Enable Gateway / provider / reserved name / watchdog .. Remote access › Tunnel (own mock)
//   Server › Enable Gateway ......................................... Remote access › Tunnel (one switch)
//   Local proof (pi_dash_local cookie) .............................. Posture checklist row "This browser is proven local" (+ lockout screen in security-prompts mock)
//   Header "Local Offline" remote-access menu ....................... posture checklist
import { Advanced, BTN, BTN_PRIMARY, HelpTip, NextPhone, NextSettings, OptionCard, OverflowMenu, PageHeader, Row, Section, Select, TRUST_PRESETS, type SaveState } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiCellphone, mdiMonitor, mdiPlus, mdiWeb } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 900;

type PresetId = "local" | "phone" | "anywhere";

/** Cards = TRUST_PRESETS copy only (S10); the page just adds an icon. */
const PRESETS: { id: PresetId; icon: string; preset: (typeof TRUST_PRESETS)[number] }[] = [
  { id: "local", icon: mdiMonitor, preset: TRUST_PRESETS[0] },
  { id: "phone", icon: mdiCellphone, preset: TRUST_PRESETS[1] },
  { id: "anywhere", icon: mdiWeb, preset: TRUST_PRESETS[2] },
];

const TEXT_BTN = "focus-ring inline-flex min-h-[32px] items-center rounded px-1.5 text-[13px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-hover)]";

/** Stacked list editor: one row per entry with a ⋮ Remove, then "+ Add". */
function ListEditor({ label, help, keyName, items, onChange, addLabel, empty }: { label: string; help: string; keyName: string; items: string[]; onChange: (v: string[]) => void; addLabel: string; empty: string }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const commit = () => { const v = draft.trim(); if (v && !items.includes(v)) onChange([...items, v]); setDraft(""); setAdding(false); };
  return (
    <Row label={label} help={help} keyName={keyName} stacked>
      <ul className="flex flex-col">
        {items.length === 0 && <li className="text-[12px] text-[var(--text-secondary)]">{empty}</li>}
        {items.map((it) => (
          <li key={it} className="flex min-h-[36px] items-center gap-2">
            <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--text-primary)]">{it}</code>
            <OverflowMenu label={it} actions={[{ label: "Remove", danger: true, onSelect: () => onChange(items.filter((x) => x !== it)) }]} />
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="flex gap-2">
          <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && commit()} aria-label={label}
            className="focus-ring min-h-[32px] min-w-0 flex-1 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 font-mono text-[12px] text-[var(--text-primary)]" />
          <button type="button" className={BTN} onClick={commit}>Add</button>
        </div>
      ) : (
        <div><button type="button" className={TEXT_BTN} onClick={() => setAdding(true)}><Icon path={mdiPlus} size={0.55} aria-hidden />{addLabel}</button></div>
      )}
    </Row>
  );
}

type Tone = "success" | "info" | "warning" | "neutral";
interface Layer { id: string; name: string; tone: Tone; pill: string; why: string }

/** Effective posture, derived from the SAVED preset. */
function posture(saved: PresetId): Layer[] {
  const phone = saved === "phone";
  const any = saved === "anywhere";
  return [
    { id: "local-proof", name: "This browser is proven local", tone: "success", pill: "Yes", why: "You opened the dashboard with pi-dashboard open, so local control works here." },
    { id: "host-check", name: "Host check", tone: "success", pill: "Enforced", why: phone ? "Only localhost, 192.168.10.172 and *.local are admitted. Anything else gets refused." : any ? "Only the tunnel address and localhost are admitted." : "Only localhost is admitted. Other host names get refused." },
    { id: "reachable", name: "Reachable from", tone: any ? "warning" : phone ? "info" : "success", pill: any ? "Anywhere" : phone ? "This network" : "This computer", why: any ? "Anyone with the link can reach the sign-in page." : phone ? "Devices on 192.168.10.0/24 can reach the pairing page." : "Nothing outside this computer can connect." },
    { id: "devices", name: "Devices", tone: phone || any ? "info" : "neutral", pill: phone || any ? "Pair each device" : "Not needed", why: phone || any ? "0 devices paired. Each new device needs a one-time code you approve." : "No other device can ask to join." },
    { id: "tunnel", name: "Tunnel", tone: any ? "info" : "neutral", pill: any ? "Connecting" : "Off", why: any ? "zrok is starting. The public link appears here when it is online." : "No public link exists." },
    { id: "tunnel-signin", name: "Sign-in for the tunnel", tone: any ? "warning" : "neutral", pill: any ? "Not set up" : "Not needed", why: any ? "Anywhere needs GitHub, Google or another sign-in before it can be saved." : "Only matters when the tunnel is on." },
    { id: "folder-access", name: "Folder access", tone: "success", pill: "Asking first", why: "Agents ask before touching folders outside their project. 1 folder allowed so far." },
    { id: "csp-status", name: "Content security", tone: "neutral", pill: "Report only", why: "Browser script rules are logged, not blocked. Fine for everyday use." },
  ];
}

const ENV_CHIP = <code data-testid="env-chip" className="rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">PI_DASHBOARD_HOST_GATE</code>;

function Posture({ saved, envGate = false }: { saved: PresetId; envGate?: boolean }) {
  return (
    <Section title="Effective posture" help="What is true right now, layer by layer. Change opens the page that controls it." testId="posture">
      {posture(saved).map((l) => (
        <Row key={l.id} label={l.name} help={l.why} testId={`posture-${l.id}`}>
          {envGate && l.id === "host-check" ? <>{ENV_CHIP}<SettingsStatusPill tone="info">Set by environment</SettingsStatusPill></> : <SettingsStatusPill tone={l.tone}>{l.pill}</SettingsStatusPill>}
          <button type="button" className={TEXT_BTN}>Change</button>
        </Row>
      ))}
    </Section>
  );
}

const CHANGES: Record<PresetId, Record<PresetId, [string, string, string][]>> = {
  local: { local: [], phone: [
    ["Listens on", "this computer only", "all network cards"],
    ["Devices", "none needed", "pair each one"],
  ], anywhere: [
    ["Tunnel", "off", "on (zrok)"],
    ["Sign-in", "not needed", "required first"],
  ] },
  phone: { local: [], phone: [], anywhere: [] },
  anywhere: { local: [], phone: [], anywhere: [] },
};

function Advanceds({ open }: { open: boolean }) {
  const [mode, setMode] = useState("enforce");
  const [listen, setListen] = useState("local");
  const [hosts, setHosts] = useState<string[]>([]);
  const [tt, setTt] = useState("default");
  const [csp, setCsp] = useState("report");
  const [bypass, setBypass] = useState<string[]>([]);
  return (
    <Advanced open={open} count={7}>
      <div className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">
        <Row label="Host check" keyName="hostGate.mode" help="Refuses requests that arrive under a host name not on the list. This is what stops DNS rebinding. Report only just logs." testId="host-check-mode">
          <Select value={mode} onChange={setMode} label="Host check" options={[{ value: "enforce", label: "Enforce (recommended)" }, { value: "report", label: "Report only" }]} />
        </Row>
        <ListEditor label="Extra allowed host names" keyName="allowedHosts" items={hosts} onChange={setHosts} addLabel="Add host name" empty="None added. Local hosts need no entry."
          help="Bare host names only: no https:// and no port. Admitted now: localhost, any IP address, *.local, live-preview hosts." />
        <Row label="Listen on" keyName="bindHost" testId="listen-on"
          help="This computer only: other devices cannot connect. All network cards: anything on your Wi-Fi or LAN can reach the port; the host check and pairing still apply. One address: en0 · 192.168.10.172 or utun0 · 100.74.191.63 (tailnet).">
          <Select value={listen} onChange={setListen} label="Listen on" options={[{ value: "local", label: "This computer only" }, { value: "all", label: "All network cards" }, { value: "specific", label: "One address" }]} />
        </Row>
        <Row label="Trusted Types" keyName="security.trustedTypes" help="Blocks risky script injection in the browser. Enforce without testing can break pages, so it starts as report only.">
          <Select value={tt} onChange={setTt} label="Trusted Types" options={[{ value: "default", label: "Default (report only)" }, { value: "enforce", label: "Enforce" }, { value: "off", label: "Off" }]} />
        </Row>
        <Row label="Content Security Policy" keyName="PI_DASHBOARD_CSP (environment)" help="Which scripts and sites a page may load. Report only logs what it would block." testId="csp">
          <Select value={csp} onChange={setCsp} label="Content Security Policy" options={[{ value: "report", label: "Report only" }, { value: "enforce", label: "Enforce" }, { value: "off", label: "Off" }]} />
        </Row>
        <ListEditor label="Paths that skip sign-in" keyName="auth.bypassUrls" items={bypass} onChange={setBypass} addLabel="Add path" empty="None. Every request needs sign-in or pairing."
          help="Requests to these paths are not checked. Add one only for webhooks you trust, such as /webhooks/github." />
        <Row label="Trust whole networks" status={<SettingsStatusPill tone="warning">Legacy</SettingsStatusPill>} help="Today: off. Pairing each device is used instead. The switch and the network list live in Devices › Advanced.">
          <button type="button" className={TEXT_BTN}>Open Devices</button>
        </Row>
      </div>
    </Advanced>
  );
}

/** The page + its Save bar, wired together so the script frame can click through. */
function Overview({ start = "local", pick, saved: savedProp, advancedOpen = false, phone = false, r = "", envGate = false }: { start?: PresetId; pick?: PresetId; saved?: boolean; advancedOpen?: boolean; phone?: boolean; r?: string; envGate?: boolean }) {
  const [sel, setSel] = useState<PresetId>(pick ?? start);
  const [base, setBase] = useState<PresetId>(savedProp ? (pick ?? start) : start);
  const [justSaved, setJustSaved] = useState(!!savedProp);
  const dirty = sel !== base;
  const rows = CHANGES[base][sel];
  const bar: SaveState = !dirty && justSaved && base === "phone" ? { kind: "restart" } : dirty ? { kind: "dirty", count: Math.max(rows.length, 1), ...(sel === "anywhere" ? { saveLabel: "Set up sign-in first" } : {}) } : justSaved ? { kind: "saved" } : { kind: "clean" };
  const body = (
    <>
      <PageHeader title="Overview" description="Pick who can reach this dashboard." />
      <Fix n={`${r}1`} tip="Three plain answers, not 5 pages" block>
        <section className="mb-6" data-testid="who-can-reach">
          <div className="mb-2 flex min-h-[24px] items-center gap-1.5">
            <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Who can reach this dashboard</h3>
            <HelpTip label="Who can reach this dashboard" keyName="bindHost, network.trustMode, tunnel.enabled, hostGate.mode">Each answer sets the listen address, device pairing, the tunnel and the host check together, so the settings behind it are filled in for you.</HelpTip>
          </div>
          <div role="radiogroup" aria-label="Who can reach this dashboard" className="flex flex-col gap-2">
            {PRESETS.map((p) => (
              <OptionCard key={p.id} testId={`preset-${p.id}`} selected={sel === p.id} icon={p.icon} title={p.preset.title} summary={p.preset.summary}
                badge={base === p.id ? <SettingsStatusPill tone="success">In use</SettingsStatusPill> : undefined}
                details={<ul className="list-disc pl-4">{p.preset.changes.map((c) => <li key={c}>{c}</li>)}</ul>}
                onSelect={() => { setSel(p.id); setJustSaved(false); }} />
            ))}
          </div>
        </section>
      </Fix>
      {dirty && (
        <Fix n={`${r}2`} tip="Preview before anything changes" block>
          <div data-testid="preset-preview">
            <Section title="What will change when you save">
              {rows.map(([k, from, to]) => (
                <Row key={k} label={k}><span className="text-[13px]"><span className="text-[var(--text-secondary)] line-through">{from}</span> → <strong className="text-[var(--text-primary)]">{to}</strong></span></Row>
              ))}
              {envGate && <Row label="Host check" testId="preview-host-check"><span className="flex items-center gap-2">{ENV_CHIP}<SettingsStatusPill tone="info">Set by environment</SettingsStatusPill></span></Row>}
            </Section>
            {sel === "phone" && <SettingsNotice tone="info" className="mb-6">After saving, pair your phone with a QR code.</SettingsNotice>}
            {sel === "anywhere" && <SettingsNotice tone="warning" className="mb-6" actions={<button type="button" className={BTN} data-testid="open-remote-access">Set up sign-in</button>}>Set up sign-in first.</SettingsNotice>}
          </div>
        </Fix>
      )}
      {!dirty && justSaved && base !== "local" && (
        <SettingsNotice tone="success" className="mb-6" actions={base === "phone" ? <button type="button" className={BTN_PRIMARY}>Pair your phone</button> : <button type="button" className={BTN_PRIMARY}>Set up sign-in</button>}>
          {base === "phone" ? "Saved. Pair your phone to connect it." : "Saved. The tunnel is on, behind sign-in."}
        </SettingsNotice>
      )}
      <Fix n={`${r}3`} tip="Every layer: status, why, change" block><Posture saved={base} envGate={envGate} /></Fix>
      <Fix n={`${r}4`} tip="Expert knobs, on the same page" block><Advanceds open={advancedOpen} /></Fix>
    </>
  );
  if (phone) return body;
  return (
    <NextSettings page="security-overview" setup={null} saveBar={bar} dirty={dirty ? ["security-overview"] : []} children={body} />
  );
}

/** Phone body wrapper (NextPhone owns the save bar slot). */
function PhoneOverview() {
  return <NextPhone page="security-overview" pages={{ "security-overview": <Overview phone pick="phone" /> }} saveBar={{ kind: "dirty", count: 3 }} setup={null} />;
}

const stage = (n: ReactNode) => <div style={{ height: H }}>{n}</div>;

const mock: Mock = {
  title: "Security overview - who can reach the dashboard",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="security" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Security (one of 5 remote-access places)", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="security" />, fixtures, script: [{ say: "Security (one of 5 places)", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Security overview - desktop", width: 1200, fixtures,
      why: "F7/F11: remote access is spread over 5 pages of config words -> one question with 3 answers and a live posture.",
      current: <Issue n={1} tip="OAuth, trust mode, hosts: no answer" block>{stage(<SettingsPage page="security" />)}</Issue>,
      proposed: stage(<Overview />),
    },
    {
      title: "Security overview - Advanced opened", width: 1200, fixtures,
      why: "F7/F11: the second page (Access) carries listen interface, Trusted Types, grants; all land under Advanced.",
      current: <Issue n={2} tip="Listen interface buried on Access" block>{stage(<SettingsPage page="access" />)}</Issue>,
      proposed: <div style={{ height: 1180 }}><Overview advancedOpen /></div>,
    },
    {
      title: "Security overview - pick the phone preset", width: 1200, fixtures,
      why: "Pick a card, read the preview, then Save. Nothing changes before Save; protections stay.",
      steps: [
        { label: "1 pick phone", proposed: <div style={{ height: 1100 }}><Overview pick="phone" r="s" /></div> },
        { label: "2 saved, restart and pair", proposed: <div style={{ height: 1000 }}><Overview start="local" pick="phone" saved r="t" /></div> },
        { label: "3 anywhere needs sign-in", proposed: <div style={{ height: 1100 }}><Overview pick="anywhere" r="u" /></div> },
      ],
    },
    {
      title: "Security overview - host check set by environment", width: 1200, fixtures,
      why: "PI_DASHBOARD_HOST_GATE decides the host check. The preview and posture say so; Save leaves it alone.",
      steps: [
        { label: "1 pick phone", proposed: <div style={{ height: 1100 }}><Overview pick="phone" envGate r="e" /></div> },
        { label: "2 saved, host check unchanged", proposed: <div style={{ height: 1000 }}><Overview start="local" pick="phone" saved envGate r="f" /></div> },
      ],
    },
    {
      title: "Security overview - click through", width: 1200, fixtures,
      why: "A reviewer can judge the interaction: choosing a card shows the preview and the Save bar.",
      proposed: <div style={{ height: 1100 }}><Overview /></div>,
      script: [
        { say: "Choose phone + this network", target: "preset-phone", act: "click" },
        { say: "Read what changes", target: "preset-preview", act: "spot" },
        { say: "Save bar appears", target: "next-save-bar", act: "spot" },
      ],
    },
    {
      title: "Security overview - phone", phone: true, fixtures,
      why: "F10: cards stack, posture rows wrap, 44 px targets; the Save bar stays reachable.",
      current: <Issue n={5} tip="Long forms, no summary" block><div style={{ height: 760 }}><SettingsPage page="security" /></div></Issue>,
      proposed: <Fix n={5} tip="Cards + posture on one screen" block><div style={{ height: 760 }}><PhoneOverview /></div></Fix>,
    },
  ],
};
export default mock;
