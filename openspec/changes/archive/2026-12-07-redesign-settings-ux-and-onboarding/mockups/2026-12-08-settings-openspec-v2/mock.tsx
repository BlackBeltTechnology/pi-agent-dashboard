// v2 (2026-12-08 review): sections never touch. "Offer OpenSpec initialization" is a switch row inside Folders (not a loose checkbox);
//   Projects (Update all, n need an update, Show projects) is its own section; Advanced has space above it.
// Extend › OpenSpec: watch OpenSpec changes, per-folder opt-outs, check interval under Advanced.
// Current = the REAL OpenSpec page (SettingsPanel /settings/openspec over the HAR): profile, background polling, jitter, workflow buttons,
//           all knobs visible (greyed) when the feature is off, jargon ("openspec list / openspec status", "mtime", "Jitter").
// Proposed = shared next shell; one switch, a folder list with per-folder switches, polling knobs in plain words under Advanced.
// Audit: F11 (jargon), naive-walkthrough #37 (disabled toggle with all its settings still shown), ui-plan §3 ("a disabled feature collapses its knobs").
//
// Feature map (every old control -> where it is now):
//   Enable OpenSpec background checks (switch)         -> Watching › "Watch OpenSpec changes"
//   Disabled switch, every knob still shown (greyed)   -> knobs collapse away when the switch is off (frame "off")
//   Profile / workflow buttons (ff, verify, sync, bulk-archive, onboard) -> Card buttons › "Workflow buttons" (Core | Expanded)
//   Poll interval (openspec list / status)             -> Advanced › "Check every" (seconds)
//   Jitter                                             -> Advanced › "Spread checks out" (seconds, plain words)
//   Per-folder opt-out (Session cards: "Manage OpenSpec opt-outs") -> Folders list: one switch per folder; the Session cards link lands here

import har from "@locate/settings.har.json";
import { Advanced, BTN, ItemRow, NextPhone, NextSettings, NumberInput, OverflowMenu, PageHeader, Row, type SaveState, Section, Select, Switch } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import { mdiFolderOutline } from "@mdi/js";
import { SettingsStatusPill } from "@rt/settings-fields.tsx";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 760;

interface Folder { id: string; name: string; parent: string; changes: number }
const FOLDER_LIST: Folder[] = [
  { id: "pi-agent-dashboard", name: "pi-agent-dashboard", parent: "~/Projects/Pi-Packages", changes: 3 },
  { id: "kestrel", name: "kestrel-logistics-customer-portal-frontend-2026-migration", parent: "~/Work/clients/kestrel-logistics", changes: 1 },
  { id: "pi-kb-indexer", name: "pi-kb-indexer", parent: "~/Projects/Pi-Packages", changes: 2 },
  { id: "dotfiles", name: "dotfiles", parent: "~", changes: 0 },
];

interface Init { enabled?: boolean; off?: string[]; interval?: string; adv?: boolean; none?: boolean; profile?: string }
const DEFAULTS = { enabled: true, off: ["pi-kb-indexer"], interval: "60", stagger: "5", spawns: "3", detect: "mtime", profile: "core" };

function useOpenSpec(init: Init = {}) {
  const base = { ...DEFAULTS, off: init.off ?? DEFAULTS.off };
  const [enabled, setEnabled] = useState(init.enabled ?? DEFAULTS.enabled);
  const [off, setOff] = useState<string[]>(base.off);
  const [interval, setInterval_] = useState(init.interval ?? DEFAULTS.interval);
  const [stagger, setStagger] = useState(DEFAULTS.stagger);
  const [spawns, setSpawns] = useState(DEFAULTS.spawns);
  const [detect, setDetect] = useState(DEFAULTS.detect);
  const [profile, setProfile] = useState(init.profile ?? DEFAULTS.profile);
  const [offer, setOffer] = useState(true);
  const n = Number(interval);
  const bad = interval.trim() === "" || !Number.isFinite(n) || n < 5;
  const changed = (enabled !== DEFAULTS.enabled ? 1 : 0) + off.filter((x) => !DEFAULTS.off.includes(x)).length + DEFAULTS.off.filter((x) => !off.includes(x)).length
    + (interval !== DEFAULTS.interval ? 1 : 0) + (stagger !== DEFAULTS.stagger ? 1 : 0) + (spawns !== DEFAULTS.spawns ? 1 : 0) + (detect !== DEFAULTS.detect ? 1 : 0) + (profile !== DEFAULTS.profile ? 1 : 0);
  const bar: SaveState = changed === 0 ? { kind: "clean" } : { kind: "dirty", count: changed, invalid: bad ? "Check every needs 5 seconds or more" : undefined };
  return { offer, setOffer, enabled, setEnabled, off, setOff, interval, setInterval_, stagger, setStagger, spawns, setSpawns, detect, setDetect, profile, setProfile, bad, bar, changed };
}
type St = ReturnType<typeof useOpenSpec>;

function FolderRows({ st, none }: { st: St; none?: boolean }) {
  const list = none ? FOLDER_LIST.map((f) => ({ ...f, changes: 0 })) : FOLDER_LIST;
  return (
    <>
      {list.map((f) => {
        const has = f.changes > 0;
        const watching = has && !st.off.includes(f.id);
        return (
          <ItemRow key={f.id} testId={`os-folder-${f.id}`} icon={mdiFolderOutline}
            title={<span className="break-all">{f.name}</span>}
            meta={`in ${f.parent} · ${has ? `${f.changes} ${f.changes === 1 ? "change" : "changes"}` : "no openspec folder"}`}
            status={!has ? <SettingsStatusPill tone="neutral">Not set up</SettingsStatusPill> : undefined}
            help={has ? "Turn off to stop checking this folder. Its session cards then show no OpenSpec line." : "OpenSpec is not set up here, so there is nothing to watch."}
            toggle={<Switch label={`Watch ${f.name}`} checked={watching} disabled={!has}
              onChange={(v) => st.setOff(v ? st.off.filter((x) => x !== f.id) : [...st.off, f.id])} />} />
        );
      })}
    </>
  );
}

function OpenSpecBody({ st, adv, none }: { st: St; adv?: boolean; none?: boolean }) {
  const folders = none ? [] : FOLDER_LIST.filter((f) => f.changes > 0);
  const watched = folders.filter((f) => !st.off.includes(f.id)).length;
  return (
    <div data-testid="openspec-page">
      <PageHeader title="OpenSpec" description="Show OpenSpec changes on session cards and keep their progress up to date." />
      <Section title="Watching" testId="os-watching">
        <Row label="Watch OpenSpec changes" testId="os-enabled" keyName="openspec.enabled" def="On"
          help="Looks for new proposals and task progress in your folders and shows them on session cards."
          note={st.enabled ? (none ? undefined : `Watching ${watched} of ${folders.length} folders · last checked 12 s ago`) : "Off: cards show no OpenSpec phase or progress."}>
          <Switch label="Watch OpenSpec changes" checked={st.enabled} onChange={st.setEnabled} />
        </Row>
      </Section>
      {st.enabled && (
        <>
          <Section title="Folders" testId="os-folders"
            help="Turn a folder off to stop checking it. The Session cards page links here as Manage OpenSpec opt-outs."
            actions={st.off.length > 0 && !none ? <span className="text-[12px] text-[var(--text-secondary)]">{st.off.length} turned off</span> : undefined}>
            {none ? (
              <div className="flex flex-wrap items-center gap-3" data-testid="os-empty">
                <span className="text-[13px] text-[var(--text-primary)]">No folder uses OpenSpec yet</span>
                <span className="flex-1" />
                <button type="button" className={BTN}>Show how to start</button>
              </div>
            ) : <FolderRows st={st} />}
            <Row label="Offer OpenSpec initialization" testId="os-offer-init" keyName="openspec.offerInitialization" def="On"
              help="When on, folders without OpenSpec show a one-line initialize offer on the folder card. Broken or stale projects keep their notices.">
              <Switch label="Offer OpenSpec initialization" checked={st.offer} onChange={st.setOffer} />
            </Row>
          </Section>
          <Section title="Projects" testId="os-projects" help="Projects whose OpenSpec instructions are older than the installed OpenSpec."
            actions={<button type="button" className={BTN}>Update all</button>}>
            <Row label="1 of 3 projects need an update" noteTone="warning" note="Updating rewrites the project's OpenSpec instructions.">
              <button type="button" className={BTN}>Show projects</button>
            </Row>
          </Section>
          <Section title="Card buttons" testId="os-buttons">
            <Row label="Workflow buttons" keyName="openspec.profile" def="Core"
              help="Core shows propose, apply and archive. Expanded adds fast-forward, verify, sync, bulk archive and onboard.">
              <Select label="Workflow buttons" value={st.profile} onChange={st.setProfile} width="w-40" options={[{ value: "core", label: "Core" }, { value: "expanded", label: "Expanded" }]} />
            </Row>
          </Section>
          <Advanced count={4} open={adv}>
            <Row label="Check every" keyName="openspec.pollIntervalSeconds" def="60 seconds"
              help="How often each watched folder is checked. A lower number is fresher but uses more of your computer."
              note={st.bad ? "Use 5 seconds or more." : undefined} noteTone="error">
              <NumberInput label="Check every" unit="sec" value={st.interval} onChange={st.setInterval_} invalid={st.bad} />
            </Row>
            <Row label="Spread checks out" keyName="openspec.jitterSeconds" def="5 seconds"
              help="Adds a random wait so many folders are not all checked at the same moment.">
              <NumberInput label="Spread checks out" unit="sec" value={st.stagger} onChange={st.setStagger} />
            </Row>
            <Row label="Checks at the same time" keyName="openspec.maxConcurrentSpawns" def="3"
              help="How many folders may be checked at once, 1 to 16. A lower number is gentler on your computer.">
              <NumberInput label="Checks at the same time" value={st.spawns} onChange={st.setSpawns} />
            </Row>
            <Row label="Skip unchanged changes" keyName="openspec.changeDetection" def="Skip unchanged"
              help="Skip unchanged re-reads a change only when its files changed. Always re-reads every change on every check.">
              <Select label="Skip unchanged changes" value={st.detect} onChange={st.setDetect} width="w-48" options={[{ value: "mtime", label: "Skip unchanged" }, { value: "always", label: "Always re-read" }]} />
            </Row>
          </Advanced>
        </>
      )}
    </div>
  );
}

function Desk({ init, adv, none, h = H }: { init?: Init; adv?: boolean; none?: boolean; h?: number }) {
  const st = useOpenSpec(init);
  return (
    <div style={{ height: h }}>
      <NextSettings page="openspec" setup={null} saveBar={st.bar} dirty={st.changed ? ["openspec"] : []} children={<OpenSpecBody st={st} adv={adv} none={none} />} />
    </div>
  );
}
function Phone() {
  const st = useOpenSpec();
  return <div style={{ height: 760 }}><NextPhone page="openspec" saveBar={st.bar} pages={{ openspec: <OpenSpecBody st={st} /> }} /></div>;
}

/** Stand-in for the Session cards row that links here (the real row is reviewed in the session-cards mock). */
function CardsLinkRow() {
  return (
    <div className="mx-auto w-full max-w-[700px] p-4">
      <Section title="Card rows">
        <Row label="OpenSpec change" help="The attached change, its artifact chips and workflow actions. Hiding this does not turn OpenSpec off.">
          <button type="button" data-testid="card-openspec-link" className="focus-ring text-[12px] font-semibold text-[var(--accent-primary)] hover:underline">Manage OpenSpec opt-outs</button>
          <Switch label="OpenSpec change" checked onChange={() => {}} />
          <OverflowMenu label="OpenSpec change" actions={[{ label: "Open OpenSpec settings" }]} />
        </Row>
      </Section>
    </div>
  );
}

const mock: Mock = {
  title: "OpenSpec v2 - sections spaced, offer switch, Projects section",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="openspec" />, fixtures, width: 1200, height: H,
    script: [{ say: "OpenSpec today", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="openspec" />, fixtures, script: [{ say: "OpenSpec today", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "OpenSpec - on, with folders", width: 1200, fixtures,
      why: "F11: jargon and every knob always shown -> one switch, a folder list with opt-outs, interval under Advanced.",
      current: <Issue n={1} tip="Jargon, all knobs at once" block><div style={{ height: H }}><SettingsPage page="openspec" /></div></Issue>,
      proposed: <Fix n={1} tip="Switch, folders, plain words" block><Desk /></Fix>,
    },
    {
      title: "OpenSpec - switched off", width: 1200, fixtures,
      why: "#37: off still showed every setting greyed. Off now says what stops; the rest collapses.",
      current: <Issue n={2} tip="Off, yet every setting shown" block><div style={{ height: H }}><SettingsPage page="openspec" /></div></Issue>,
      proposed: <Fix n={2} tip="Off: knobs collapse away" block><Desk init={{ enabled: false }} h={420} /></Fix>,
    },
    {
      title: "OpenSpec - try it", width: 1200, fixtures,
      why: "The reviewer judges the loop: opt a folder out, see the count and Save bar; switch watching off and the knobs go.",
      proposed: <Desk />,
      script: [
        { say: "Turn off the dashboard folder", target: '[data-testid="os-folder-pi-agent-dashboard"] [role="switch"]', act: "click", expect: (d) => !!d.querySelector('[data-testid="next-save-bar"]') },
        { say: "Two folders are off", target: "os-folders", act: "spot" },
        { say: "Open Advanced", target: '[data-testid="next-advanced"] button', act: "click", expect: (d) => !!d.querySelector('input[aria-label="Check every"]') },
        { say: "Too low an interval", target: 'input[aria-label="Check every"]', act: "type", text: "2" },
        { say: "Switch watching off", target: '[data-testid="os-enabled"] [role="switch"]', act: "click", expect: (d) => !d.querySelector('[data-testid="os-folders"]') },
      ],
    },
    {
      title: "OpenSpec - states", width: 1200, fixtures,
      why: "Advanced holds four check knobs; a bad interval blocks Save; no OpenSpec folders: one line, one action.",
      steps: [
        { label: "advanced", proposed: <Fix n={3} tip="Two timing knobs, collapsed by default" block><Desk adv h={900} /></Fix> },
        { label: "bad interval", proposed: <Fix n={4} tip="Save blocked, reason shown" block><Desk adv init={{ interval: "2" }} h={900} /></Fix> },
        { label: "no folders", proposed: <Fix n={5} tip="One line, one action" block><Desk none h={560} /></Fix> },
      ],
    },
    {
      title: "OpenSpec - from Session cards", width: 1200, fixtures,
      why: "Session cards links here as 'Manage OpenSpec opt-outs'. The link lands on the Folders list, not the page top.",
      steps: [
        { label: "link on Session cards", proposed: <Fix n={6} tip="Link kept on the card row" block><div style={{ height: 260 }}><CardsLinkRow /></div></Fix> },
        { label: "lands on Folders", proposed: <Fix n={7} tip="Opt-outs list is the target" block><Desk h={720} /></Fix> },
      ],
    },
    {
      title: "OpenSpec - phone", phone: true, fixtures,
      why: "F10: rows stack, each folder keeps a 44 px switch; long folder names fold in the middle.",
      current: <Issue n={8} tip="Same jargon, all knobs" block><div style={{ height: 760 }}><SettingsPage page="openspec" /></div></Issue>,
      proposed: <Fix n={8} tip="Folders as a stacked list" block><Phone /></Fix>,
    },
  ],
};
export default mock;
