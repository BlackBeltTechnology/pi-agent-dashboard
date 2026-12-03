// Security & access > Other dashboards: dashboards on other computers you can open from here.
// Current = the REAL Remote Servers page (frame 1; known servers + "Scan network" + "Add server manually").
// Audit: F11 (jargon: server / peer / discovery), F7 (reachability shown nowhere until you click), audit §4 (nothing is added or trusted automatically).
//
// Feature map (old control -> where it is now):
//   Remote Servers > known servers list ............................. Known dashboards (ItemRow: Open primary, status pill, ⋮ Rename / Forget)
//   Remote Servers > Remove ......................................... ⋮ > Forget (confirms, names the dashboard)
//   Remote Servers > Add server manually ............................ "Add" dialog: address -> Test -> name -> Save (Save only after a good test)
//   Remote Servers > Scan network (discovery) ....................... "Find on this network" switch + ? help; results list with Add
//   Protection kept: discovery is OFF by default, found dashboards are never added or trusted automatically, Add still needs a passing Test.
import { BTN, BTN_PRIMARY, ItemRow, NextPhone, NextSettings, PageHeader, Row, Section, Switch, TextInput } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiLaptop, mdiLoading, mdiPlus, mdiServer } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 900;

type Reach = "up" | "down" | "checking";
interface Dash { id: string; name: string; addr: string; reach: Reach; seen: string }
const DASHES: Dash[] = [
  { id: "studio", name: "Studio Mac", addr: "192.168.10.41:8000", reach: "up", seen: "Checked just now" },
  { id: "build", name: "Build box", addr: "build.tail37f828.ts.net", reach: "up", seen: "Checked 2 minutes ago" },
  { id: "laptop", name: "Dana's work laptop", addr: "192.168.10.88:8000", reach: "down", seen: "Last reached yesterday" },
];
const FOUND = [
  { id: "nas", name: "Home server", addr: "192.168.10.12:8000" },
  { id: "mini", name: "Mac mini", addr: "192.168.10.57:8000" },
];

interface Opts { dashes?: Dash[]; confirm?: string | null; add?: boolean; addStage?: "idle" | "testing" | "ok" | "fail"; discovery?: boolean; scanning?: boolean; r?: string }
interface Ctl { dashes: Dash[]; setDashes: (d: Dash[]) => void; confirm: string | null; setConfirm: (c: string | null) => void; add: boolean; setAdd: (b: boolean) => void }
function useCtl(o: Opts): Ctl {
  const [dashes, setDashes] = useState<Dash[]>(o.dashes ?? DASHES);
  const [confirm, setConfirm] = useState<string | null>(o.confirm ?? null);
  const [add, setAdd] = useState(!!o.add);
  return { dashes, setDashes, confirm, setConfirm, add, setAdd };
}

function Modal({ fixed, label, testId, children }: { fixed?: boolean; label: string; testId: string; children: ReactNode }) {
  return (
    <div className={`${fixed ? "fixed" : "absolute"} inset-0 z-10 flex items-center justify-center bg-[var(--bg-primary)]/80 p-4`} data-testid={testId}>
      <div role="dialog" aria-modal="true" aria-label={label} className="w-full max-w-[420px] rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 shadow-lg">{children}</div>
    </div>
  );
}

function ForgetDialog({ d, onCancel, onConfirm, fixed }: { d: Dash; onCancel: () => void; onConfirm: () => void; fixed?: boolean }) {
  return (
    <Modal fixed={fixed} label={`Forget ${d.name}`} testId="forget-dialog">
      <h3 className="text-base font-semibold text-[var(--text-primary)]">Forget {d.name}?</h3>
      <p className="mt-1 text-[13px] text-[var(--text-secondary)]">It leaves this list. The other computer is not changed, and you can add it again.</p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={BTN} onClick={onCancel} data-testid="forget-cancel">Cancel</button>
        <button type="button" className={BTN_PRIMARY} onClick={onConfirm} data-testid="forget-confirm">Forget</button>
      </div>
    </Modal>
  );
}

function AddDialog({ stage: s0 = "idle", onClose, onSave, fixed }: { stage?: "idle" | "testing" | "ok" | "fail"; onClose: () => void; onSave: (d: Dash) => void; fixed?: boolean }) {
  const [stage, setStage] = useState(s0);
  const [addr, setAddr] = useState(s0 === "idle" ? "" : s0 === "fail" ? "192.168.10.99:8000" : "192.168.10.57:8000");
  const [name, setName] = useState(s0 === "ok" ? "Mac mini" : "");
  const test = () => { setStage("testing"); setTimeout(() => { const ok = !addr.includes("99"); setStage(ok ? "ok" : "fail"); if (ok && !name) setName("Mac mini"); }, 700); };
  return (
    <Modal fixed={fixed} label="Add a dashboard" testId="add-dialog">
      <h3 className="text-base font-semibold text-[var(--text-primary)]">Add a dashboard</h3>
      <div className="mt-3 flex flex-col gap-3">
        <Row stacked label="Address" help="The address you see in the other computer's browser, like 192.168.10.57:8000 or a link.">
          <TextInput label="Address" mono value={addr} onChange={(v) => { setAddr(v); setStage("idle"); }} placeholder="192.168.10.57:8000" />
        </Row>
        <div className="flex flex-wrap items-center gap-2" data-testid="add-test-row">
          <button type="button" className={BTN} onClick={test} disabled={addr.trim() === "" || stage === "testing"} data-testid="add-test">
            {stage === "testing" && <Icon path={mdiLoading} size={0.55} spin aria-hidden />}Test connection
          </button>
          {stage === "ok" && <SettingsStatusPill tone="success">Reachable</SettingsStatusPill>}
        </div>
        {stage === "fail" && <SettingsNotice tone="error" testId="add-fail">Nothing answered at that address. Check that the dashboard is running there and that you are on the same network.</SettingsNotice>}
        {stage === "ok" && <Row stacked label="Name"><TextInput label="Name" value={name} onChange={setName} /></Row>}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={BTN} onClick={onClose} data-testid="add-cancel">Cancel</button>
        <button type="button" className={BTN_PRIMARY} disabled={stage !== "ok" || name.trim() === ""} data-testid="add-save"
          onClick={() => onSave({ id: `n-${addr}`, name, addr, reach: "up", seen: "Checked just now" })}>Add</button>
      </div>
    </Modal>
  );
}

function dialogs(ctl: Ctl, o: Opts, fixed = false) {
  const t = ctl.dashes.find((d) => d.id === ctl.confirm);
  if (t) return <ForgetDialog fixed={fixed} d={t} onCancel={() => ctl.setConfirm(null)} onConfirm={() => { ctl.setDashes(ctl.dashes.filter((x) => x.id !== t.id)); ctl.setConfirm(null); }} />;
  if (ctl.add) return <AddDialog fixed={fixed} stage={o.addStage} onClose={() => ctl.setAdd(false)} onSave={(d) => { ctl.setDashes([...ctl.dashes, d]); ctl.setAdd(false); }} />;
  return null;
}

const PILL: Record<Reach, ReactNode> = {
  up: <SettingsStatusPill tone="success">Reachable</SettingsStatusPill>,
  down: <SettingsStatusPill tone="warning">Not answering</SettingsStatusPill>,
  checking: <SettingsStatusPill tone="info">Checking</SettingsStatusPill>,
};

function Body({ o, ctl }: { o: Opts; ctl: Ctl }) {
  const r = o.r ?? "";
  const [disc, setDisc] = useState(!!o.discovery);
  const [found, setFound] = useState(FOUND);
  const addBtn = <button type="button" className={BTN} onClick={() => ctl.setAdd(true)} data-testid="add-dashboard"><Icon path={mdiPlus} size={0.55} aria-hidden />Add by address</button>;
  return (
    <div>
      <PageHeader title="Other dashboards" description="Dashboards on your other computers, one click away." />
      <Fix n={`${r}1`} tip="Status and Open on every row" block>
        <Section title={`Known dashboards · ${ctl.dashes.length}`} actions={addBtn} testId="known">
          {ctl.dashes.length === 0 && <div className="text-[13px] text-[var(--text-secondary)]">None yet. Add one by its address, or turn on Find on this network below.</div>}
          <div className="flex flex-col divide-y divide-[var(--border-secondary)]">
            {ctl.dashes.map((d) => (
              <ItemRow key={d.id} testId={`dash-${d.id}`} icon={d.id === "build" ? mdiServer : mdiLaptop} title={d.name}
                meta={<><span className="font-mono">{d.addr}</span> · {d.seen}</>} status={PILL[d.reach]}
                action={d.reach === "down" ? <button type="button" className={BTN}>Check again</button> : <button type="button" className={BTN_PRIMARY} data-testid={`open-${d.id}`}>Open</button>}
                menu={[{ label: "Rename" }, { label: "Forget", danger: true, onSelect: () => ctl.setConfirm(d.id) }]} />
            ))}
          </div>
        </Section>
      </Fix>
      <Fix n={`${r}2`} tip="Search is a switch, off by default" block>
        <Section title="Find on this network" testId="discovery">
          <Row label="Look for dashboards on this network" keyName="discovery.enabled" def="Off" testId="discovery-switch"
            help="Shows dashboards running on your Wi-Fi so you can add them. This computer also becomes visible to them. Nothing is added until you choose Add.">
            <Switch checked={disc} onChange={setDisc} label="Look for dashboards on this network" />
          </Row>
          {disc && (
            <div className="flex flex-col divide-y divide-[var(--border-secondary)]" data-testid="found">
              {o.scanning ? (
                <div className="flex items-center gap-2 py-2 text-[13px] text-[var(--text-secondary)]"><Icon path={mdiLoading} size={0.6} spin aria-hidden />Looking…</div>
              ) : found.length === 0 ? (
                <div className="py-2 text-[13px] text-[var(--text-secondary)]">No new dashboards found.</div>
              ) : found.map((f) => (
                <ItemRow key={f.id} testId={`found-${f.id}`} icon={mdiLaptop} title={f.name} meta={<span className="font-mono">{f.addr}</span>}
                  action={<button type="button" className={BTN_PRIMARY} onClick={() => { ctl.setDashes([...ctl.dashes, { id: f.id, name: f.name, addr: f.addr, reach: "up", seen: "Checked just now" }]); setFound(found.filter((x) => x.id !== f.id)); }}>Add</button>} />
              ))}
            </div>
          )}
        </Section>
      </Fix>
    </div>
  );
}

function Page(o: Opts) {
  const ctl = useCtl(o);
  return <NextSettings page="other-dashboards" setup={null} overlay={dialogs(ctl, o)} children={<Body o={o} ctl={ctl} />} />;
}
function PhoneBody({ r }: { r: string }) {
  const o: Opts = { r, discovery: true };
  const ctl = useCtl(o);
  return <><Body o={o} ctl={ctl} />{dialogs(ctl, o, true)}</>;
}

const stage = (h: number, n: ReactNode) => <div style={{ height: h }}>{n}</div>;
const loc = [{ say: "Remote Servers: the page today", target: '[data-testid="settings-content"]', act: "spot" as const }];

const mock: Mock = {
  title: "Other dashboards - known list, add, find",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="remote" />, fixtures, width: 1200, height: 760, script: loc,
    phone: { page: <SettingsPage page="remote" />, fixtures, script: loc },
  },
  frames: [
    {
      title: "Other dashboards - desktop", width: 1200, fixtures,
      why: "F11: servers, peers and discovery -> one list with Open, a status pill and a safe, opt-in search.",
      current: <Issue n={1} tip="Server jargon, no status shown" block>{stage(H, <SettingsPage page="remote" />)}</Issue>,
      proposed: stage(760, <Page />),
    },
    {
      title: "Other dashboards - find on network", width: 1200, fixtures,
      why: "Discovery is off until you flip it; found dashboards are only added when you choose Add.",
      steps: [
        { label: "switch off", proposed: stage(760, <Page r="s" />) },
        { label: "looking", proposed: stage(860, <Page discovery scanning r="t" />) },
        { label: "found two", proposed: stage(900, <Page discovery r="u" />) },
        { label: "empty list", proposed: stage(700, <Page dashes={[]} r="v" />) },
      ],
    },
    {
      title: "Other dashboards - add by address", width: 1200, fixtures,
      why: "Add needs a passing Test first, so a typo never lands in the list.",
      steps: [
        { label: "address empty", proposed: stage(800, <Page add r="w" />) },
        { label: "testing", proposed: stage(800, <Page add addStage="testing" r="x" />) },
        { label: "reachable, named", proposed: stage(800, <Page add addStage="ok" r="y" />) },
        { label: "no answer", proposed: stage(800, <Page add addStage="fail" r="z" />) },
      ],
    },
    {
      title: "Other dashboards - click through", width: 1200, fixtures,
      why: "Forget lives in the ⋮ menu; the confirm names the dashboard and Cancel keeps it (#1216).",
      proposed: stage(760, <Page r="q" />),
      script: [
        { say: "Open the menu of Build box", target: '[data-testid="dash-build"] [data-testid="next-menu"]', act: "click" },
        { say: "Forget", target: '[data-testid="dash-build"] [role="menuitem"]:last-child', act: "click" },
        { say: "Confirm names the dashboard", target: "forget-dialog", act: "spot" },
        { say: "Cancel keeps it", target: "forget-cancel", act: "click" },
      ],
    },
    {
      title: "Other dashboards - phone", phone: true, fixtures,
      why: "F10: rows stack with Open and ⋮; Add by address opens a full-screen dialog.",
      current: <Issue n={2} tip="Wide rows, buttons crowd" block><div style={{ height: 760 }}><SettingsPage page="remote" /></div></Issue>,
      proposed: <Fix n={2} tip="Open + ⋮ per row" block><div style={{ height: 760 }}><NextPhone page="other-dashboards" setup={null} pages={{ "other-dashboards": <PhoneBody r="p" /> }} /></div></Fix>,
    },
  ],
};
export default mock;
