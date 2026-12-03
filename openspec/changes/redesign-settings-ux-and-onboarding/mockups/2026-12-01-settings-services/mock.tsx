// Extend > Services: tabs Services / Runtimes. Plain descriptions; runtime detection that cannot hang.
// Current = the REAL pages (SettingsPanel /settings/services and /settings/runtimes). Proposed = shared next shell.
// Audit: F11 (jargon: "Host VM", "hypervisor", "unavailable"), F12 (state truth), F4 (two rail items for one idea).
// Feature map (every old control -> where it is now):
//  All services: intro sentence                              -> `?` next to the tabs (what a service is, who starts it)
//  "Clean up leftovers" button                               -> text button + `?` (explanation) on the Services toolbar
//  "+ Add service" (paste a JSON definition)                 -> Services tab "Add service": From an add-on / Paste a definition (textarea under "Edit as text")
//  Empty state "No services yet ... pi-dashboard service add <id>" -> empty state: what, how (UI + CLI command kept)
//  Service detail, secrets, logs (per service)               -> ItemRow: status pill, Stop/Start button, menu Logs + Secrets, address + idle stop in the `?`
//  Runtimes: intro + Refresh                                  -> `?` next to the tabs + "Refresh"
//  Runtimes table: Runtime, Installed, Version, Reachable, Host VM, create/start/stop/remove -> ItemRow per runtime: ONE pill (Installed / Not running / Not installed) + facts (Version, Reachable, Host VM, Can create / start / stop / remove) in the `?`
//  "Detecting runtimes..." forever                            -> "Detecting runtimes..." with a 10 s limit, then "Taking longer than usual" + Retry
import { BTN, BTN_PRIMARY, CONTROL, HelpTip, ItemRow, NextPhone, NextSettings, PageHeader, Row, Section } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiLoading, mdiPlus, mdiRefresh } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { useEffect, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 760;

type Tab = "services" | "runtimes";
type Phase = "detecting" | "slow" | "ready" | "failed";

const RUNTIMES = [
  { id: "docker", kind: "Container tool", installed: true, version: "29.9.3", reachable: false, why: "Docker is installed, but its engine is not running. Start Docker Desktop to use it." },
  { id: "podman", kind: "Container tool", installed: false },
  { id: "qemu", kind: "Virtual machine tool", installed: false },
  { id: "virtualbox", kind: "Virtual machine tool", installed: false },
  { id: "vmware", kind: "Virtual machine tool", installed: false },
];

const TAB_HELP: Record<Tab, string> = {
  services: "A service is a small helper program that an add-on needs, such as a document converter. The dashboard starts it when something asks for it and stops it when it has been idle.",
  runtimes: "Container and virtual-machine tools found on this computer. The dashboard only looks at them; it never starts or stops your virtual machines.",
};

function Tabs({ value, onChange }: { value: Tab; onChange: (t: Tab) => void }) {
  return (
    <div className="mb-3 flex items-center gap-1 border-b border-[var(--border-primary)]">
      <div role="tablist" className="flex flex-1 gap-1">
        {([["services", "Services"], ["runtimes", "Runtimes"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={value === id} data-testid={`services-tab-${id}`} onClick={() => onChange(id)}
            className={`focus-ring -mb-px min-h-[44px] sm:min-h-[36px] border-b-2 px-3 text-[13px] ${value === id ? "border-[var(--accent-primary)] font-semibold text-[var(--text-primary)]" : "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>{label}</button>
        ))}
      </div>
      <HelpTip label={value === "services" ? "Services" : "Runtimes"} align="right">{TAB_HELP[value]}</HelpTip>
    </div>
  );
}

function ServicesTab({ withData, adding }: { withData: boolean; adding?: boolean }) {
  const [json, setJson] = useState('{\n  "id": "docling",\n  "command": "docling-serve --port 5001",\n  "idleStopMinutes": 10\n}');
  const addBtn = <button type="button" className={BTN_PRIMARY}><Icon path={mdiPlus} size={0.6} aria-hidden />Add service</button>;
  return (
    <div data-testid="services-pane">
      <div className="mb-3 flex items-center gap-1.5">
        {(withData || adding) && addBtn}
        <span className="flex-1" />
        <button type="button" className="focus-ring rounded text-[13px] font-semibold text-[var(--tint-blue-fg)]">Clean up leftovers</button>
        <HelpTip label="Clean up leftovers" align="right">Stops helpers that no add-on uses any more.</HelpTip>
      </div>
      {adding && (
        <Section title="Add a service" help="Pick one an installed add-on offers, or paste your own definition." testId="service-add-panel">
          <Row label="From an add-on">
            <button type="button" className={BTN}>docling</button><button type="button" className={BTN}>markitdown</button>
          </Row>
          <Row label="Edit as text" help="JSON. Needs an id and a command." stacked>
            <textarea aria-label="Service definition" value={json} onChange={(e) => setJson(e.target.value)} rows={5} className={`${CONTROL} w-full py-1.5 font-mono`} />
          </Row>
          <div className="flex justify-end gap-2"><button type="button" className={BTN}>Cancel</button><button type="button" className={BTN}>Add</button></div>
        </Section>
      )}
      {!withData ? (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-[var(--border-secondary)] p-4" data-testid="services-empty">
          <span className="flex items-center gap-1 text-[13px] text-[var(--text-primary)]">No services yet
            <HelpTip label="No services yet">Nothing you have installed needs a helper program right now. To add one by hand, choose Add service, or run <code className="font-mono">pi-dashboard service add &lt;id&gt;</code> in a terminal.</HelpTip></span>
          <span className="flex-1" />
          {addBtn}
        </div>
      ) : (
        <Section title="Services">
          <ItemRow testId="service-docling" title="docling" meta="Document converter, from pi-dashboard-docs" status={<SettingsStatusPill tone="success">Running</SettingsStatusPill>}
            help="localhost:5001. Started 4 min ago, when Agent Teams asked for it. Stops after 10 min idle."
            action={<button type="button" className={BTN}>Stop</button>} menu={[{ label: "Logs" }, { label: "Secrets (1)" }]} />
          <ItemRow testId="service-markitdown" title="markitdown" meta="Converts Office files to text, from pi-dashboard-docs" status={<SettingsStatusPill tone="neutral">Stopped</SettingsStatusPill>}
            help="Not running. Stops after 10 min idle."
            action={<button type="button" className={BTN}>Start</button>} menu={[{ label: "Logs" }]} />
        </Section>
      )}
    </div>
  );
}

/** Detection never hangs: `detecting` -> after `limitMs` -> `slow` (Retry) ; Retry -> detecting -> ready. */
function RuntimesTab({ phase: forced, limitMs = 2500, retryMs = 1200 }: { phase?: Phase; limitMs?: number; retryMs?: number }) {
  const [phase, setPhase] = useState<Phase>(forced ?? "detecting");
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (forced) return;
    const t = setTimeout(() => setPhase(run === 0 ? "slow" : "ready"), run === 0 ? limitMs : retryMs);
    return () => clearTimeout(t);
  }, [run, forced, limitMs, retryMs]);
  const retry = () => { setPhase("detecting"); setRun((r) => r + 1); };
  return (
    <div data-testid="runtimes-pane">
      <div className="mb-3 flex items-center gap-2"><button type="button" className={BTN} data-testid="runtimes-refresh" disabled={phase === "detecting"}><Icon path={mdiRefresh} size={0.55} aria-hidden />Refresh</button>
        {phase === "ready" && <span className="text-[12px] text-[var(--text-secondary)]">Checked just now</span>}</div>
      {phase === "detecting" && (
        <div role="status" data-testid="runtimes-detecting" className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
          <div className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]"><Icon path={mdiLoading} size={0.7} className="animate-spin motion-reduce:animate-none" aria-hidden />Detecting runtimes… <span className="text-[12px] text-[var(--text-secondary)]">gives up after 10 s</span></div>
          <div className="mt-3 space-y-2" aria-hidden>{[0, 1, 2].map((i) => <div key={i} className="h-11 animate-pulse rounded-md bg-[var(--bg-tertiary)] motion-reduce:animate-none" />)}</div>
        </div>
      )}
      {(phase === "slow" || phase === "failed") && (
        <SettingsNotice tone="warning" testId="runtimes-slow" actions={<button type="button" className={BTN_PRIMARY} data-testid="runtimes-retry" onClick={retry}><Icon path={mdiRefresh} size={0.55} aria-hidden />Retry</button>}>
          Taking longer than usual. Docker or Podman may still be starting.
        </SettingsNotice>
      )}
      {phase === "ready" && (
        <div data-testid="runtimes-list">
          <Section title="Runtimes">
            {RUNTIMES.map((r) => (
              <ItemRow key={r.id} testId={`runtime-${r.id}`} title={r.id} meta={r.installed && r.why ? r.why : r.kind}
                status={r.installed ? (r.reachable ? <SettingsStatusPill tone="success">Installed {r.version}</SettingsStatusPill> : <SettingsStatusPill tone="warning">Not running</SettingsStatusPill>) : <SettingsStatusPill tone="neutral">Not installed</SettingsStatusPill>}
                help={r.installed
                  ? <>{r.kind}. Version {r.version}. Reachable: {r.reachable ? "yes" : "no, the engine is not running"}. Runs inside a virtual machine: unknown. Create / start / stop / remove: not while the engine is stopped.</>
                  : <>{r.kind}. Not found on this computer. Create / start / stop / remove: no, install it first.</>} />
            ))}
          </Section>
        </div>
      )}
    </div>
  );
}

export function ServicesBody({ tab: initial = "services", withData = false, phase, adding }: { tab?: Tab; withData?: boolean; phase?: Phase; adding?: boolean }) {
  const [tab, setTab] = useState<Tab>(initial);
  return (
    <>
      <PageHeader title="Services" description="Helper programs that add-ons use, and the container tools on this computer." />
      <Tabs value={tab} onChange={setTab} />
      {tab === "services" ? <ServicesTab withData={withData} adding={adding} /> : <RuntimesTab phase={phase} />}
    </>
  );
}

const mock: Mock = {
  title: "Services - services and runtimes",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="services" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Services (and Runtimes) under Services", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="services" />, fixtures, script: [{ say: "the Services page", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Services - empty, desktop", width: 1200, fixtures,
      why: "Two rail items and a terse intro -> one page, plain description, an empty state that says what and how (F4, F11).",
      current: (<Issue n={1} tip="Jargon intro, two rail items" block><div style={{ height: H }}><SettingsPage page="services" /></div></Issue>),
      proposed: (<Fix n={1} tip="Plain description, how to add" block><div style={{ height: H }}><NextSettings page="services" setup={null}><ServicesBody /></NextSettings></div></Fix>),
    },
    {
      title: "Services - Runtimes tab", width: 1200, fixtures,
      why: "Wide 9-column table with 'unavailable', 'hypervisor', 'Host VM' -> plain cards with details (F11).",
      current: (<Issue n={2} tip="9 columns, 'unavailable' x6" block><div style={{ height: H }}><SettingsPage page="runtimes" /></div></Issue>),
      proposed: (<Fix n={2} tip="One card per runtime, plain words" block><div style={{ height: H }}><NextSettings page="services" setup={null}><ServicesBody tab="runtimes" phase="ready" /></NextSettings></div></Fix>),
    },
    {
      title: "Services - runtime detection that cannot hang", width: 1200, fixtures,
      why: "'Detecting runtimes…' forever today -> 10 s limit, a clear message and Retry (F12).",
      proposed: <div style={{ height: 620 }}><NextSettings page="services" setup={null}><ServicesBody tab="runtimes" /></NextSettings></div>,
      script: [
        { say: "Detecting, with a limit", target: "runtimes-detecting", act: "spot" },
        { say: "Takes too long: Retry", target: "runtimes-retry", act: "click" },
        { say: "Result", target: "runtime-docker", act: "spot" },
      ],
    },
    {
      title: "Services - states", width: 1200, fixtures,
      why: "Populated list with status pills; Add service panel with 'Edit as text' for JSON.",
      steps: [
        { label: "running services", proposed: <Fix n={3} tip="Status, address, idle stop" block><div style={{ height: 520 }}><NextSettings page="services" setup={null}><ServicesBody withData /></NextSettings></div></Fix> },
        { label: "add service", proposed: <Fix n={4} tip="Pick, or paste as text" block><div style={{ height: 700 }}><NextSettings page="services" setup={null}><ServicesBody adding /></NextSettings></div></Fix> },
        { label: "detection failed", proposed: <div style={{ height: 480 }}><NextSettings page="services" setup={null}><ServicesBody tab="runtimes" phase="slow" /></NextSettings></div> },
      ],
    },
    {
      title: "Services - phone", phone: true, fixtures,
      why: "A 9-column table scrolls sideways on a phone -> stacked cards (F10).",
      current: (<Issue n={5} tip="Table needs sideways scroll" block><div style={{ height: 760 }}><SettingsPage page="runtimes" /></div></Issue>),
      proposed: (<Fix n={5} tip="Stacked cards, no side scroll" block><div style={{ height: 760 }}><NextPhone page="services" pages={{ services: <ServicesBody tab="runtimes" phase="ready" /> }} /></div></Fix>),
    },
  ],
};
export default mock;
