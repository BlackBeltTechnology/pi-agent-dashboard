// Security & access › Secrets: saved accounts, saved variables, how long sudo is remembered.
// Current = the REAL Vault page (frame 1). Sudo credential sits on today's Access page.
// Audit: F11 (jargon: "Account / Variable / Project grant / Session env", "Expose it as a variable"), naive-walkthrough #11
// (a second place for API keys, nothing says which to use), audit §4 sudo/vault (surface the grace hours, keep them bounded).
//
// Feature map (old control -> where it is now):
//   Vault › Accounts (list, add, delete) ............................ Saved accounts (ItemRow; Delete in the ⋮ menu, Delete confirms; no Reveal, no Copy)
//   Vault › Add account ............................................. "Add" dialog, type Account (name, user, secret)
//   Vault › Variables (tabs kept) ................................... Variables tab: one card per variable, Set / Not set only, Delete confirms
//   Vault › "Expose it as a variable" ............................... Add dialog, type Variable: "Name sessions see it under"
//   Vault › Import candidates (auth.json) ........................... Advanced › "Import from another tool"
//   Vault › Project grants / Session env ............................ Advanced › link row to Folder access
//   Access › Sudo credential (grace hours) .......................... "Remember sudo for" select = sudoCredentialPrompt.cacheMinutes (default 5 min, never longer than 60)
//   Protection kept: values never shown (only Set / Not set; no Reveal, no Copy), delete confirms, sudo memory is bounded and can be "Ask every time".
import { Advanced, BTN, BTN_PRIMARY, CONTROL, ItemRow, NextPhone, NextSettings, OverflowMenu, PageHeader, Row, type SaveState, Section, Segmented, Select, TextInput } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsNotice } from "@rt/settings-fields.tsx";
import { mdiChevronRight, mdiKeyVariant, mdiPlus, mdiSourceBranch, mdiVariable } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 900;
const SUDO_SAVED = "5";

interface Secret { id: string; kind: "account" | "variable"; name: string; sub: string; value: string; used: string }
const SECRETS: Secret[] = [
  { id: "gh", kind: "account", name: "GitHub", sub: "dana-miller", value: "ghp_4Kc9Zt1xQm7vB2Lr", used: "Used in 2 folders" },
  { id: "npm", kind: "account", name: "npm registry", sub: "dana.miller", value: "npm_8Hs2Qw5Ye0Nd3Fa", used: "Used in 1 folder" },
  { id: "hub", kind: "account", name: "Docker Hub", sub: "danam", value: "", used: "Not used yet" },
  { id: "poly", kind: "variable", name: "POLY_PIZZA_KEY", sub: "", value: "pp_live_29Ac81Dd", used: "Seen by the Demo plugin" },
];
/** Never a tail or partial value: a secret is only "Set" or "Not set". */
const state = (v: string) => (v ? "Set" : "Not set");

type Tab = "accounts" | "variables" | "grants" | "env";
interface Opts { tab?: Tab; secrets?: Secret[]; confirm?: string | null; add?: boolean; addKind?: "account" | "variable"; filled?: boolean; sudo?: string; r?: string; advancedOpen?: boolean }
interface Ctl { secrets: Secret[]; setSecrets: (s: Secret[]) => void; confirm: string | null; setConfirm: (c: string | null) => void; add: boolean; setAdd: (b: boolean) => void }
function useCtl(o: Opts): Ctl {
  const [secrets, setSecrets] = useState<Secret[]>(o.secrets ?? SECRETS);
  const [confirm, setConfirm] = useState<string | null>(o.confirm ?? null);
  const [add, setAdd] = useState(!!o.add);
  return { secrets, setSecrets, confirm, setConfirm, add, setAdd };
}

function Modal({ fixed, label, testId, children }: { fixed?: boolean; label: string; testId: string; children: ReactNode }) {
  return (
    <div className={`${fixed ? "fixed" : "absolute"} inset-0 z-10 flex items-center justify-center bg-[var(--bg-primary)]/80 p-4`} data-testid={testId}>
      <div role="dialog" aria-modal="true" aria-label={label} className="w-full max-w-[420px] rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 shadow-lg">{children}</div>
    </div>
  );
}

function ConfirmDialog({ item, onCancel, onConfirm, fixed }: { item: Secret; onCancel: () => void; onConfirm: () => void; fixed?: boolean }) {
  return (
    <Modal fixed={fixed} label={`Delete ${item.name}`} testId="delete-dialog">
      <h3 className="text-base font-semibold text-[var(--text-primary)]">Delete {item.name}?</h3>
      <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
        {item.used === "Not used yet" ? "Nothing uses it yet." : `${item.used}. They will ask for it again.`} This can't be undone.
      </p>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={BTN} onClick={onCancel} data-testid="delete-cancel">Cancel</button>
        <button type="button" className={BTN_PRIMARY} onClick={onConfirm} data-testid="delete-confirm">Delete</button>
      </div>
    </Modal>
  );
}

function AddDialog({ kind: k0 = "account", filled, onClose, onSave, fixed }: { kind?: "account" | "variable"; filled?: boolean; onClose: () => void; onSave: (s: Secret) => void; fixed?: boolean }) {
  const [kind, setKind] = useState(k0);
  const [name, setName] = useState(filled ? (k0 === "account" ? "Hugging Face" : "OPENAI_ORG") : "");
  const [user, setUser] = useState(filled ? "dana-miller" : "");
  const [value, setValue] = useState(filled ? "hf_Qw83LpZ0aTn71" : "");
  const ready = name.trim() !== "" && value !== "";
  return (
    <Modal fixed={fixed} label="Add a secret" testId="add-dialog">
      <h3 className="text-base font-semibold text-[var(--text-primary)]">Add a secret</h3>
      <div className="mt-3 flex flex-col gap-3">
        <Segmented label="Type" value={kind} onChange={(v) => setKind(v as "account" | "variable")} options={[{ value: "account", label: "Account" }, { value: "variable", label: "Variable" }]} />
        <Row stacked label={kind === "account" ? "Name" : "Name sessions see it under"} help={kind === "account" ? "What you call it, like GitHub." : "Sessions read it as an environment variable with this name."}>
          <TextInput label="Name" value={name} onChange={setName} mono={kind === "variable"} placeholder={kind === "account" ? "GitHub" : "MY_API_KEY"} />
        </Row>
        {kind === "account" && (
          <Row stacked label="Username"><TextInput label="Username" value={user} onChange={setUser} placeholder="dana-miller" /></Row>
        )}
        <Row stacked label={kind === "account" ? "Password or token" : "Value"} help="Stored on this computer. It is hidden after you save and is never shown or copied again.">
          <input type="password" aria-label="Secret value" value={value} onChange={(e) => setValue(e.target.value)} className={`${CONTROL} w-full font-mono`} data-testid="add-value" />
        </Row>
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={BTN} onClick={onClose} data-testid="add-cancel">Cancel</button>
        <button type="button" className={BTN_PRIMARY} disabled={!ready} data-testid="add-save"
          onClick={() => onSave({ id: `n-${name}`, kind, name, sub: kind === "account" ? user : "", value, used: "Not used yet" })}>Save</button>
      </div>
    </Modal>
  );
}

function dialogs(ctl: Ctl, o: Opts, fixed = false) {
  const t = ctl.secrets.find((s) => s.id === ctl.confirm);
  if (t) return <ConfirmDialog fixed={fixed} item={t} onCancel={() => ctl.setConfirm(null)} onConfirm={() => { ctl.setSecrets(ctl.secrets.filter((x) => x.id !== t.id)); ctl.setConfirm(null); }} />;
  if (ctl.add) return <AddDialog fixed={fixed} kind={o.addKind} filled={o.filled} onClose={() => ctl.setAdd(false)} onSave={(s) => { ctl.setSecrets([...ctl.secrets, s]); ctl.setAdd(false); }} />;
  return null;
}

function SecretRow({ s, onDelete }: { s: Secret; onDelete: () => void }) {
  return (
    <ItemRow testId={`secret-${s.id}`} icon={s.kind === "account" ? (s.id === "gh" ? mdiSourceBranch : mdiKeyVariant) : mdiVariable}
      title={s.name}
      meta={<><span data-testid={`state-${s.id}`}>{state(s.value)}</span>{s.sub && ` · ${s.sub}`} · {s.used}</>}
      menu={[{ label: "Delete", danger: true, onSelect: onDelete }]} />
  );
}

/** One card per variable: name, Set or Not set, who sees it, Delete. */
function VarCard({ s, onDelete }: { s: Secret; onDelete: () => void }) {
  return (
    <div data-testid={`var-${s.id}`} className="flex flex-wrap items-center gap-3 rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3">
      <Icon path={mdiVariable} size={0.8} aria-hidden className="text-[var(--text-secondary)]" />
      <div className="min-w-0 flex-1">
        <code className="font-mono text-[13px] font-semibold text-[var(--text-primary)]">{s.name}</code>
        <div className="text-[12px] text-[var(--text-secondary)]"><span data-testid={`state-${s.id}`}>{state(s.value)}</span> · {s.used}</div>
      </div>
      <OverflowMenu label={s.name} actions={[{ label: "Delete", danger: true, onSelect: onDelete }]} />
    </div>
  );
}

function Body({ o, ctl, onSudo }: { o: Opts; ctl: Ctl; onSudo?: (v: string) => void }) {
  const r = o.r ?? "";
  const [tab, setTab] = useState<Tab>(o.tab ?? "accounts");
  const [sudo, setSudo] = useState(o.sudo ?? "5");
  const accounts = ctl.secrets.filter((s) => s.kind === "account");
  const vars = ctl.secrets.filter((s) => s.kind === "variable");
  const addBtn = (kind: string) => <button type="button" className={BTN} onClick={() => ctl.setAdd(true)} data-testid={`add-${kind}`}><Icon path={mdiPlus} size={0.55} aria-hidden />Add</button>;
  const tabs: [Tab, string][] = [["accounts", "Accounts"], ["variables", "Variables"], ["grants", "Project grants"], ["env", "Session env"]];
  const ends = sudo === "0" ? undefined : `Next prompt after ${sudo === "60" ? "1 hour" : `${sudo} minutes`}.`;
  return (
    <div>
      <PageHeader title="Secrets" description="Passwords and keys the dashboard keeps for you." />
      <Fix n={`${r}1`} tip="Vault tabs kept, Set or Not set only" block>
        <div role="tablist" aria-label="Vault" className="mb-3 flex gap-1 border-b border-[var(--border-secondary)]">
          {tabs.map(([v, l]) => (
            <button key={v} type="button" role="tab" aria-selected={tab === v} data-testid={`tab-${v}`} onClick={() => setTab(v)}
              className={`focus-ring min-h-[36px] border-b-2 px-3 text-[13px] font-semibold ${tab === v ? "border-[var(--accent-primary)] text-[var(--text-primary)]" : "border-transparent text-[var(--text-secondary)]"}`}>{l}</button>
          ))}
        </div>
        {tab === "accounts" && (
          <Section title={`Saved accounts · ${accounts.length}`} actions={addBtn("account")} help="Sign-ins for sites your sessions use, like GitHub or npm. Model provider keys live in Models." testId="accounts">
            <div className="flex flex-col divide-y divide-[var(--border-secondary)]">
              {accounts.length === 0 && <div className="py-2 text-[13px] text-[var(--text-secondary)]">No account yet. Add one so sessions can sign in for you.</div>}
              {accounts.map((s) => <SecretRow key={s.id} s={s} onDelete={() => ctl.setConfirm(s.id)} />)}
            </div>
          </Section>
        )}
        {tab === "variables" && (
          <Section title={`Saved variables · ${vars.length}`} actions={addBtn("variable")} help="A named value that sessions can read, like an API key. They see the name, never the list." testId="variables">
            <div className="flex flex-col gap-2">
              {vars.length === 0 && <div className="text-[13px] text-[var(--text-secondary)]">No variable yet.</div>}
              {vars.map((s) => <VarCard key={s.id} s={s} onDelete={() => ctl.setConfirm(s.id)} />)}
            </div>
          </Section>
        )}
        {tab === "grants" && (
          <Section title="Project grants" testId="grants" help="Each folder asks before it first uses a secret. Review those choices in Folder access.">
            <button type="button" className={`${BTN} self-start`}>Open Folder access<Icon path={mdiChevronRight} size={0.5} aria-hidden /></button>
          </Section>
        )}
        {tab === "env" && (
          <Section title="Session env" testId="env" help="Variables a running session was given. Values are never shown.">
            <div className="text-[13px] text-[var(--text-secondary)]">No session is using a variable right now.</div>
          </Section>
        )}
      </Fix>
      <Fix n={`${r}2`} tip="Sudo memory: 5 min default, 1 hour max" block>
        <Section title="Sudo" testId="sudo">
          <Row label="Remember sudo for" keyName="sudoCredentialPrompt.cacheMinutes" def="5 min" testId="sudo-grace"
            help="After you enter your password once, the dashboard reuses it for this long, 1 hour at most. Choose Ask every time to be asked on each use."
            note={ends}>
            <Select label="Remember sudo for" value={sudo} onChange={(v) => { setSudo(v); onSudo?.(v); }} width="w-44" options={[{ value: "0", label: "Ask every time" }, { value: "5", label: "5 minutes" }, { value: "15", label: "15 minutes" }, { value: "30", label: "30 minutes" }, { value: "60", label: "1 hour" }]} />
          </Row>
        </Section>
      </Fix>
      <Fix n={`${r}3`} tip="Rare jobs tucked away" block>
        <Advanced open={o.advancedOpen} count={1}>
          <Row label="Import from another tool" help="Copy sign-ins from a file another tool already saved." testId="import">
            <span className="text-[13px] text-[var(--text-secondary)]">system-one auth.json not found</span>
          </Row>
        </Advanced>
      </Fix>
    </div>
  );
}

function Page(o: Opts) {
  const ctl = useCtl(o);
  // Changing "Remember sudo for" is a setting like any other: it waits for the Save bar (saved value: 5 minutes).
  const [sudo, setSudo] = useState(o.sudo ?? SUDO_SAVED);
  const dirty = sudo !== SUDO_SAVED;
  const bar: SaveState = dirty ? { kind: "dirty", count: 1 } : { kind: "clean" };
  return <NextSettings page="secrets" setup={null} saveBar={bar} dirty={dirty ? ["secrets"] : []} overlay={dialogs(ctl, o)} children={<Body o={o} ctl={ctl} onSudo={setSudo} />} />;
}
function PhoneBody({ r }: { r: string }) {
  const o: Opts = { r };
  const ctl = useCtl(o);
  return <><Body o={o} ctl={ctl} />{dialogs(ctl, o, true)}</>;
}

const stage = (h: number, n: ReactNode) => <div style={{ height: h }}>{n}</div>;
const loc = [{ say: "Vault: the page today", target: '[data-testid="settings-content"]', act: "spot" as const }];

const mock: Mock = {
  title: "Secrets - accounts, variables, sudo",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="vault" />, fixtures, width: 1200, height: 760, script: loc,
    phone: { page: <SettingsPage page="vault" />, fixtures, script: loc },
  },
  frames: [
    {
      title: "Secrets - desktop", width: 1200, fixtures,
      why: "F11: Jargon tabs -> plain lists in tabs, per-variable cards, one bounded sudo setting.",
      current: <Issue n={1} tip="Jargon tabs, no guidance" block>{stage(H, <SettingsPage page="vault" />)}</Issue>,
      proposed: stage(1000, <Page />),
    },
    {
      title: "Secrets - states", width: 1200, fixtures,
      why: "Values are never shown: only Set or Not set. No Reveal, no Copy. An empty list says what to do next.",
      steps: [
        { label: "variables tab", proposed: stage(1000, <Page tab="variables" r="s" />) },
        { label: "sudo: 1 hour (longest)", proposed: stage(1000, <Page sudo="60" r="t" />) },
        { label: "empty", proposed: stage(1000, <Page secrets={[]} r="u" />) },
        { label: "sudo: ask every time", proposed: stage(1000, <Page sudo="0" r="v" />) },
      ],
    },
    {
      title: "Secrets - add and delete", width: 1200, fixtures,
      why: "One Add dialog for both kinds; Delete names the secret and what breaks (#1216).",
      steps: [
        { label: "add an account", proposed: stage(900, <Page add r="w" />) },
        { label: "add a variable", proposed: stage(900, <Page add addKind="variable" filled tab="variables" r="x" />) },
        { label: "delete confirm", proposed: stage(900, <Page confirm="gh" r="y" />) },
      ],
    },
    {
      title: "Secrets - click through", width: 1200, fixtures,
      why: "Delete lives in the ⋮ menu; Delete confirms and Cancel keeps it.",
      proposed: stage(900, <Page r="z" />),
      script: [
        { say: "Open the menu of GitHub", target: '[data-testid="secret-gh"] [data-testid="next-menu"]', act: "click" },
        { say: "Delete", target: '[data-testid="secret-gh"] [role="menuitem"]:last-child', act: "click" },
        { say: "Confirm names the secret", target: "delete-dialog", act: "spot" },
        { say: "Cancel keeps it", target: "delete-cancel", act: "click" },
      ],
    },
    {
      title: "Secrets - phone", phone: true, fixtures,
      why: "F10: one column, Set / Not set rows with a ⋮ menu, dialogs fill the screen.",
      current: <Issue n={2} tip="Tabs and tables, wide on a phone" block><div style={{ height: 760 }}><SettingsPage page="vault" /></div></Issue>,
      proposed: <Fix n={2} tip="Rows with ⋮, one column" block><div style={{ height: 760 }}><NextPhone page="secrets" setup={null} pages={{ secrets: <PhoneBody r="p" /> }} /></div></Fix>,
    },
  ],
};
export default mock;
