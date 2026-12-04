// Add-on settings: the 4 patterns every page in the rail group "Add-on settings" follows.
// Audit F15 (needs-setup pages show 20-40 fields for something that is not installed); ui-plan row "Plugin page patterns".
// No Current pane: the HAR carries no plugin settings registrations (plugin pages render empty in SettingsPage).
//
// Every add-on page = PageHeader (name + one sentence + On/Off switch) then ONE of:
//   1. Simple form ..... Grammar & spelling: a few Rows in one Section, Save bar when dirty
//   2. Needs setup ..... Hermes memory: one-line state + ONE primary "Set up"; the fields stay collapsed until it is set up
//   3. Entity list ..... MCP servers: ItemRow per server, "+ Add server" dialog, edit / restart / remove in the ⋮ menu (remove confirms)
//   4. Redirect stub ... Gmail: one line + one link to where the settings moved; no fields
import { Advanced, BTN, BTN_PRIMARY, ItemRow, NextPhone, NextSettings, PageHeader, Row, Section, Segmented, type SaveState, Select, Switch, TextInput } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiChevronRight, mdiConsole, mdiPlus, mdiWeb } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const stage = (h: number, n: ReactNode) => <div style={{ height: h }}>{n}</div>;

/** Same header on every add-on page: name, one plain sentence, On/Off. */
const DEPS: Record<string, { id: string; deps: string }> = {
  "Grammar & spelling": { id: "grammar", deps: "None." },
  "Hermes memory": { id: "hermes-memory", deps: "Needs the pi extension pi-hermes-memory." },
  "MCP servers": { id: "mcp-client", deps: "None." },
};

function AddonHeader({ title, description, on = true, onChange, r }: { title: string; description: string; on?: boolean; onChange?: (v: boolean) => void; r: string }) {
  const [v, setV] = useState(on);
  return (
    <Fix n={`${r}1`} tip="Same header on every page" block>
      <PageHeader title={title} description={description} actions={<Switch checked={onChange ? on : v} onChange={onChange ?? setV} label={`${title} on`} />} />
      {DEPS[title] && (
        <Advanced label="Details">
          <Row label="Add-on id" testId="addon-details-id"><code className="font-mono text-[12px] text-[var(--text-primary)]">{DEPS[title].id}</code></Row>
          <Row label="Depends on" testId="addon-details-deps"><span className="text-[13px] text-[var(--text-primary)]">{DEPS[title].deps}</span></Row>
        </Advanced>
      )}
    </Fix>
  );
}

// ---- 1. Simple form -------------------------------------------------------------------------
function Grammar({ r = "", onDirty }: { r?: string; onDirty?: (d: boolean) => void }) {
  const [live, setLive] = useState(true);
  const [lang, setLang] = useState("English (US)");
  const [spell, setSpell] = useState(true);
  const [limit, setLimit] = useState("4000");
  const touch = () => onDirty?.(true);
  return (
    <div>
      <AddonHeader r={r} title="Grammar & spelling" description="Underlines mistakes in the message box as you type." />
      <Fix n={`${r}2`} tip="A few rows, one section" block>
        <Section title="Checking" testId="grammar-checking">
          <Row label="Check as I type" keyName="grammar.live" def="On" help="Checks after a short pause. Turn off to check only when you send."><Switch checked={live} onChange={(v) => { setLive(v); touch(); }} label="Check as I type" /></Row>
          <Row label="Language" keyName="grammar.language" def="English (US)" help="Used for spelling and grammar rules."><Select label="Language" value={lang} onChange={(v) => { setLang(v); touch(); }} options={["English (US)", "English (UK)", "Deutsch", "Français"]} /></Row>
          <Row label="Check spelling" keyName="grammar.spelling" def="On" help="Underlines words that are not in the dictionary."><Switch checked={spell} onChange={(v) => { setSpell(v); touch(); }} label="Check spelling" /></Row>
        </Section>
      </Fix>
      <Fix n={`${r}3`} tip="Rare options stay folded" block>
        <Advanced count={1}>
          <Row label="Skip messages longer than" keyName="grammar.maxChars" def="4000 characters" help="Long pasted logs are not checked, to keep typing fast.">
            <TextInput label="Skip messages longer than" value={limit} onChange={(v) => { setLimit(v); touch(); }} width="w-28" mono />
          </Row>
        </Advanced>
      </Fix>
    </div>
  );
}

// ---- 2. Needs setup -------------------------------------------------------------------------
function Hermes({ ready = false, r = "" }: { ready?: boolean; r?: string }) {
  const [isReady, setReady] = useState(ready);
  const [store, setStore] = useState("~/.hermes/memory");
  return (
    <div>
      <AddonHeader r={r} title="Hermes memory" description="Lets pi remember facts between sessions." />
      {!isReady ? (
        <>
          <Fix n={`${r}2`} tip="One line, one action" block>
            <div data-testid="needs-setup" className="mb-5 flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-4">
              <div className="min-w-[200px] flex-1">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text-primary)]">Not set up yet<SettingsStatusPill tone="neutral">Needs setup</SettingsStatusPill></div>
                <div className="mt-0.5 text-[12px] text-[var(--text-secondary)]">Hermes isn't installed on this computer.</div>
              </div>
              <button type="button" className={BTN_PRIMARY} data-testid="setup-btn" onClick={() => setReady(true)}>Set up Hermes<Icon path={mdiChevronRight} size={0.5} aria-hidden /></button>
            </div>
          </Fix>
          <Fix n={`${r}3`} tip="23 fields hidden until it works" block>
            <section className="mb-5 rounded-lg border border-[var(--border-secondary)] px-3 py-2.5 text-[13px] text-[var(--text-secondary)]" data-testid="collapsed-fields">Settings (23) appear after setup.</section>
          </Fix>
        </>
      ) : (
        <>
          <Fix n={`${r}2`} tip="Ready: state in one line" block>
            <SettingsNotice tone="success" testId="ready-note">Hermes is installed and running.</SettingsNotice>
          </Fix>
          <div className="h-4" />
          <Fix n={`${r}3`} tip="Fields appear only now" block>
            <Section title="Memory" testId="hermes-fields">
              <Row label="Memory folder" keyName="hermes.store" def="~/.hermes/memory" help="Where Hermes keeps what it remembers."><TextInput label="Memory folder" value={store} onChange={setStore} width="w-64" mono /></Row>
              <Row label="Remember across projects" keyName="hermes.crossProject" def="Off" help="When on, a fact learned in one folder can be used in another."><Switch checked={false} label="Remember across projects" /></Row>
            </Section>
            <Advanced count={21} />
          </Fix>
        </>
      )}
    </div>
  );
}

// ---- 3. Entity list -------------------------------------------------------------------------
interface Srv { id: string; name: string; meta: string; web?: boolean; state: "Running" | "Stopped" }
const SERVERS: Srv[] = [
  { id: "fs", name: "Filesystem", meta: "npx @modelcontextprotocol/server-filesystem ~/Projects", state: "Running" },
  { id: "pg", name: "Postgres (staging)", meta: "uvx mcp-server-postgres", state: "Running" },
  { id: "linear", name: "Linear", meta: "https://mcp.linear.app/sse", web: true, state: "Stopped" },
];
type Dlg = null | "add" | string;
function McpDialog({ dlg, close, remove, add, fixed }: { dlg: Dlg; close: () => void; remove: (id: string) => void; add: () => void; fixed?: boolean }) {
  const [kind, setKind] = useState("cmd");
  if (!dlg) return null;
  const shell = `${fixed ? "fixed" : "absolute"} inset-0 z-10 flex items-center justify-center bg-[var(--bg-primary)]/80 p-4`;
  const card = "w-full max-w-[420px] rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 shadow-lg";
  if (dlg === "add") {
    return (
      <div className={shell} data-testid="add-dialog">
        <div role="dialog" aria-modal="true" aria-label="Add a server" className={card}>
          <h3 className="text-base font-semibold text-[var(--text-primary)]">Add a server</h3>
          <div className="mt-3 flex flex-col gap-3">
            <Row label="Name"><TextInput label="Name" value="" placeholder="Sentry" width="w-48" /></Row>
            <Row label="Connects by" help="A command runs on this computer. A web address connects to a hosted server."><Segmented label="Connects by" value={kind} onChange={setKind} options={[{ value: "cmd", label: "Command" }, { value: "web", label: "Web address" }]} /></Row>
            <TextInput label={kind === "cmd" ? "Command" : "Web address"} value="" placeholder={kind === "cmd" ? "npx @sentry/mcp-server" : "https://mcp.sentry.dev/sse"} mono />
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={BTN} onClick={close} data-testid="add-cancel">Cancel</button>
            <button type="button" className={BTN_PRIMARY} onClick={add} data-testid="add-confirm">Add server</button>
          </div>
        </div>
      </div>
    );
  }
  const s = SERVERS.find((x) => x.id === dlg);
  return (
    <div className={shell} data-testid="remove-dialog">
      <div role="dialog" aria-modal="true" aria-label={`Remove ${s?.name}`} className={card}>
        <h3 className="text-base font-semibold text-[var(--text-primary)]">Remove {s?.name}?</h3>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">pi can no longer use its tools. You can add it again later.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={BTN} onClick={close} data-testid="remove-cancel">Cancel</button>
          <button type="button" className={BTN_PRIMARY} onClick={() => remove(dlg)}>Remove</button>
        </div>
      </div>
    </div>
  );
}
function useMcp(d0: Dlg = null) {
  const [dlg, setDlg] = useState<Dlg>(d0);
  const [list, setList] = useState(SERVERS);
  return { dlg, setDlg, list, setList };
}
type Mcp = ReturnType<typeof useMcp>;
const mcpDialog = (m: Mcp, fixed = false) => <McpDialog fixed={fixed} dlg={m.dlg} close={() => m.setDlg(null)} remove={(id) => { m.setList(m.list.filter((x) => x.id !== id)); m.setDlg(null); }} add={() => m.setDlg(null)} />;
function McpBody({ m, r = "" }: { m: Mcp; r?: string }) {
  return (
    <div>
      <AddonHeader r={r} title="MCP servers" description="Extra tools pi can use, from programs and services you connect." />
      <Fix n={`${r}2`} tip="One row per server, + Add on top" block>
        <Section title={`Servers · ${m.list.length}`} testId="mcp-list" actions={<button type="button" className={BTN_PRIMARY} data-testid="add-server" onClick={() => m.setDlg("add")}><Icon path={mdiPlus} size={0.55} aria-hidden />Add server</button>}>
          {m.list.length === 0 && <div className="text-[13px] text-[var(--text-secondary)]">No servers yet. Add one to give pi more tools.</div>}
          {m.list.map((s) => (
            <ItemRow key={s.id} testId={`srv-${s.id}`} icon={s.web ? mdiWeb : mdiConsole} title={s.name} meta={s.meta}
              status={s.state === "Running" ? <SettingsStatusPill tone="success">Running</SettingsStatusPill> : <SettingsStatusPill tone="neutral">Stopped</SettingsStatusPill>}
              menu={[{ label: "Edit" }, { label: s.state === "Running" ? "Restart" : "Start" }, { label: "Remove", danger: true, onSelect: () => m.setDlg(s.id) }]} />
          ))}
        </Section>
      </Fix>
    </div>
  );
}

// ---- 4. Redirect stub -----------------------------------------------------------------------
function Gmail({ r = "" }: { r?: string }) {
  return (
    <div>
      <Fix n={`${r}1`} tip="Name and sentence, no switch" block><PageHeader title="Gmail" description="Gmail has no settings of its own." /></Fix>
      <Fix n={`${r}2`} tip="One line, one link" block>
        <SettingsNotice tone="info" testId="redirect-stub" actions={<button type="button" className={BTN_PRIMARY} data-testid="open-google">Open Google accounts<Icon path={mdiChevronRight} size={0.5} aria-hidden /></button>}>
          Gmail sign-in moved to Google accounts.
        </SettingsNotice>
      </Fix>
    </div>
  );
}

function Frame({ page, body, saveBar, overlay }: { page: string; body: ReactNode; saveBar?: SaveState; overlay?: ReactNode }) {
  return <NextSettings page={page} setup={null} saveBar={saveBar} overlay={overlay} children={body} />;
}
function GrammarPage() {
  const [d, setD] = useState(false);
  return <Frame page="p-grammar" saveBar={d ? { kind: "dirty", count: 1 } : { kind: "clean" }} body={<Grammar r="a" onDirty={setD} />} />;
}
function McpPage({ d0 = null, r = "c" }: { d0?: Dlg; r?: string }) {
  const m = useMcp(d0);
  return <Frame page="p-mcp" body={<McpBody m={m} r={r} />} overlay={mcpDialog(m)} />;
}
function PhoneHermes() {
  return <NextPhone page="p-hermes" setup={null} pages={{ "p-hermes": <Hermes r="p" /> }} />;
}

const loc = [{ say: "Add-ons: each plugin page is built its own way today", target: '[data-testid="settings-content"]', act: "spot" as const }];
const mock: Mock = {
  title: "Add-on settings - four page patterns",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="add-ons" />, fixtures, width: 1200, height: 760, script: loc,
    phone: { page: <SettingsPage page="add-ons" />, fixtures, script: loc },
  },
  frames: [
    {
      title: "Pattern 1 - simple form (Grammar & spelling)", width: 1200, fixtures,
      why: "F15: an add-on with few settings is one header plus one short form; rare options fold into Advanced.",
      proposed: stage(760, <GrammarPage />),
    },
    {
      title: "Pattern 2 - needs setup (Hermes memory)", width: 1200, fixtures,
      why: "F15: not installed = one line and one Set up button; 23 fields wait until it works.",
      steps: [
        { label: "needs setup", proposed: stage(560, <Frame page="p-hermes" body={<Hermes r="s" />} />) },
        { label: "after setup", proposed: stage(660, <Frame page="p-hermes" body={<Hermes ready r="t" />} />) },
      ],
    },
    {
      title: "Pattern 3 - entity list (MCP servers)", width: 1200, fixtures,
      why: "A list of things = ItemRow per item, + Add on top, rest in the menu; Remove asks first.",
      steps: [
        { label: "list", proposed: stage(620, <McpPage r="u" />) },
        { label: "add dialog", proposed: stage(620, <McpPage d0="add" r="v" />) },
        { label: "remove confirm", proposed: stage(620, <McpPage d0="linear" r="w" />) },
      ],
    },
    {
      title: "Pattern 4 - redirect stub (Gmail)", width: 1200, fixtures,
      why: "A page whose settings moved is one line and a link, never an empty form.",
      proposed: stage(420, <Frame page="p-gmail" body={<Gmail r="x" />} />),
    },
    {
      title: "Add-on settings - click through", width: 1200, fixtures,
      why: "The list pattern: Add opens a dialog, Cancel leaves the list unchanged.",
      proposed: stage(620, <McpPage r="y" />),
      script: [
        { say: "Add server", target: "add-server", act: "click" },
        { say: "Name, how it connects, command", target: "add-dialog", act: "spot" },
        { say: "Cancel", target: "add-cancel", act: "click" },
        { say: "Open the menu of Linear", target: '[data-testid="srv-linear"] [data-testid="next-menu"]', act: "click" },
      ],
    },
    {
      title: "Needs setup - phone", phone: true, fixtures,
      why: "F10: same one-line state and one action on a phone; no wall of fields.",
      proposed: <Fix n={1} tip="Set up first, fields later" block><div style={{ height: 640 }}><PhoneHermes /></div></Fix>,
    },
  ],
};
export default mock;
