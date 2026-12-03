// System > Developer: tools for people who build pi or its plugins. Nobody else needs this page.
// Current = the REAL Developer page (17 toggles in front of everyone; fixture plugins mixed into the add-on list).
// Audit: F15 (fixture plugins clutter Add-on settings), F12 (internals toggles in front of novices), naive-walkthrough row 44.
//
// Feature map:
//   Dev build on reload ........ "Rebuild when pi reloads" (saved setting, needs Save)
//   keeper-<id>.log ............ "Keep a log per session" + "Open log folder" in the same row's ⋮ menu
//   Show plugin internals ...... "Show plugin internals" (this browser only, instant)
//   fixture plugins ............ "Show test fixtures": the ONLY place they can appear; when on, a list shows what was added to Add-on settings
//   other debug toggles ........ Debugging section, each with a ? explaining it
import { BTN, ItemRow, NextPhone, NextSettings, PageHeader, Row, type SaveState, Section, Switch } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsNotice } from "@rt/settings-fields.tsx";
import { mdiFlask } from "@mdi/js";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const stage = (h: number, n: ReactNode) => <div style={{ height: h }}>{n}</div>;

const FIXTURES = [
  { id: "echo", name: "Echo tool (fixture)", meta: "Adds a tool that repeats its input" },
  { id: "slow", name: "Slow settings page (fixture)", meta: "Page that takes 5 seconds to load" },
  { id: "broken", name: "Crashing panel (fixture)", meta: "Throws on open, to test error handling" },
];

interface Opts { fixturesOn?: boolean; build?: boolean; r?: string; onDirty?: (d: boolean) => void }
function Body({ fixturesOn = false, build = false, r = "", onDirty }: Opts) {
  const [rebuild, setRebuild] = useState(build);
  const [internals, setInternals] = useState(false);
  const [fx, setFx] = useState(fixturesOn);
  const [keeper, setKeeper] = useState(true);
  const [verbose, setVerbose] = useState(false);
  const [ws, setWs] = useState(false);
  return (
    <div>
      <PageHeader title="Developer" description="Tools for building pi and its add-ons." />
      <Fix n={`${r}1`} tip="Warns first: dev only" block>
        <SettingsNotice tone="warning" testId="dev-note"><strong>For development only.</strong> Leave these off unless you are working on pi or an add-on.</SettingsNotice>
      </Fix>
      <div className="h-4" />
      <Fix n={`${r}2`} tip="Build and logs, each with ?" block>
        <Section title="Build" testId="dev-build">
          <Row label="Rebuild when pi reloads" keyName="devBuildOnReload" def="Off" help="Rebuilds the dashboard code every time you reload pi, so your edits show up. Slows each reload by about 20 seconds.">
            <Switch checked={rebuild} onChange={(v) => { setRebuild(v); onDirty?.(true); }} label="Rebuild when pi reloads" />
          </Row>
          <Row label="Keep a log per session" keyName="keeperLog" def="On" help="Writes one log file per session (keeper-<id>.log) for support and bug reports.">
            <Switch checked={keeper} onChange={(v) => { setKeeper(v); onDirty?.(true); }} label="Keep a log per session" />
          </Row>
        </Section>
      </Fix>
      <Fix n={`${r}3`} tip="Only place fixtures can appear" block>
        <Section title="Add-ons" testId="dev-addons">
          <Row label="Show plugin internals" help="On each add-on's page, shows which parts of the screen it adds to. Only in this browser, applies at once.">
            <Switch checked={internals} onChange={setInternals} label="Show plugin internals" />
          </Row>
          <Row label="Show test fixtures" testId="fixtures-row" help="Adds test add-ons used by pi's own tests to Add-on settings. They are hidden everywhere else. Only in this browser."
            note={fx ? `${FIXTURES.length} test add-ons now appear in Add-on settings.` : undefined}>
            <Switch checked={fx} onChange={setFx} label="Show test fixtures" />
          </Row>
          {fx && FIXTURES.map((f) => <ItemRow key={f.id} testId={`fx-${f.id}`} icon={mdiFlask} title={f.name} meta={f.meta} />)}
        </Section>
      </Fix>
      <Fix n={`${r}4`} tip="Debug switches, off by default" block>
        <Section title="Debugging" testId="dev-debug">
          <Row label="Verbose bridge log" keyName="debug.bridge" def="Off" help="Logs every message between pi and the dashboard. Produces a lot of text."><Switch checked={verbose} onChange={(v) => { setVerbose(v); onDirty?.(true); }} label="Verbose bridge log" /></Row>
          <Row label="Show live connection traffic" keyName="debug.ws" def="Off" help="Shows each WebSocket message in the browser console. Only in this browser."><Switch checked={ws} onChange={setWs} label="Show live connection traffic" /></Row>
          <Row label="Log files" help="Opens the folder that holds the session logs."><button type="button" className={BTN}>Open folder</button></Row>
        </Section>
      </Fix>
    </div>
  );
}

function Page(o: Opts) {
  const [dirty, setDirty] = useState(!!o.build);
  const bar: SaveState = dirty ? { kind: "dirty", count: 1 } : { kind: "clean" };
  return <NextSettings page="developer" setup={null} saveBar={bar} dirty={dirty ? ["developer"] : []} children={<Body {...o} onDirty={setDirty} />} />;
}

const loc = [{ say: "Developer: 17 toggles in the main rail today", target: '[data-testid="settings-content"]', act: "spot" as const }];
const mock: Mock = {
  title: "Developer - build, internals, fixtures, debug",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="developer" />, fixtures, width: 1200, height: 760, script: loc,
    phone: { page: <SettingsPage page="developer" />, fixtures, script: loc },
  },
  frames: [
    {
      title: "Developer - desktop", width: 1200, fixtures,
      why: "F12/F15: dev toggles sit in front of everyone -> one System page, a dev-only note first, each toggle has a ?.",
      current: <Issue n={1} tip="17 toggles, no warning" block>{stage(760, <SettingsPage page="developer" />)}</Issue>,
      proposed: stage(900, <Page />),
    },
    {
      title: "Developer - states", width: 1200, fixtures,
      why: "F15: test fixtures appear only after this switch, and the page says where they went.",
      steps: [
        { label: "fixtures hidden", proposed: stage(900, <Page r="s" />) },
        { label: "fixtures shown", proposed: stage(1100, <Page fixturesOn r="t" />) },
        { label: "rebuild on, unsaved", proposed: stage(900, <Page build r="u" />) },
      ],
    },
    {
      title: "Developer - click through", width: 1200, fixtures,
      why: "Turning on test fixtures lists exactly what shows up in Add-on settings.",
      proposed: stage(1100, <Page r="y" />),
      script: [
        { say: "Read the warning first", target: "dev-note", act: "spot" },
        { say: "Show test fixtures", target: '[data-testid="fixtures-row"] [role="switch"]', act: "click" },
        { say: "What was added", target: "fx-echo", act: "spot" },
      ],
    },
    {
      title: "Developer - phone", phone: true, fixtures,
      why: "F10: same warning and rows on a phone; switches stay inline.",
      current: <Issue n={2} tip="Dense toggle wall" block><div style={{ height: 760 }}><SettingsPage page="developer" /></div></Issue>,
      proposed: <Fix n={2} tip="Warning first, then sections" block><div style={{ height: 760 }}><NextPhone page="developer" setup={null} pages={{ developer: <Body r="p" /> }} /></div></Fix>,
    },
  ],
};
export default mock;
