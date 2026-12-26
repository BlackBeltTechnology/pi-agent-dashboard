// PROPOSED (google plugin): several Google Cloud (gcloud) accounts, signed in from the dashboard, no terminal.
// `GoogleCloudAccounts`  = new section on the plugin's page, under the shipped GoogleSettings.
// `CloudSignInDialog`    = `gcloud auth login --no-launch-browser` run by the server: the user opens
//                          Google's page, then pastes the code. One flow for every browser, local or remote.
// `VertexPane`           = "Add Google Vertex AI" picks one of the same accounts.
// Checked with gcloud 595: one named configuration per account (account + project), `--configuration=<name>` picks one
// for a single command, `configurations activate` sets the default; gcloud keeps one ADC file per account.
import { PaneShell } from "@app/components/settings/PaneShell.tsx";
import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import { Disclosure } from "@blackbelt-technology/pi-dashboard-google-plugin/src/client/Disclosure.tsx";
import { btn, muted, primaryBtn } from "@blackbelt-technology/pi-dashboard-google-plugin/src/client/ui.ts";
import { providerMethods } from "@blackbelt-technology/pi-dashboard-shared/provider-env-catalog.js";
import { mdiLoading, mdiOpenInNew } from "@mdi/js";
import { Icon } from "@mdi/react";
import { SelectField, SettingsActionError, SettingsCopyButton, SettingsNotice, SettingsStatusPill, TextField, ToggleField } from "@rt/settings-fields.tsx";
import { Fix } from "mock-site/kit";
import { type ReactNode, useEffect, useState } from "react";

const HOST = "mac-studio";
const AUTH_URL = "https://accounts.google.com/o/oauth2/auth";
const REGION = providerMethods("google-vertex").find((m) => m.id === "adc")!.fields.find((f) => f.name === "GOOGLE_CLOUD_LOCATION")!;
const PRIMARY = `inline-flex items-center gap-1.5 ${primaryBtn}`;
const SECONDARY = `inline-flex items-center gap-1.5 ${btn}`;
const opts = (xs: readonly string[]) => xs.map((x) => ({ value: x, label: x }));

export interface CloudAccount { name: string; email: string; project: string; projects: string[]; expired?: boolean }
export const WORK: CloudAccount = { name: "work", email: "bmiller@rackinspect.io", project: "rackinspect-prod", projects: ["rackinspect-prod", "rackinspect-staging"] };
export const CLIENT: CloudAccount = { name: "northwind", email: "ben.miller@northwind-rail.com", project: "nw-inspection", projects: ["nw-inspection", "nw-data-lake"] };
export const PERSONAL: CloudAccount = { name: "personal", email: "benmiller.dev@gmail.com", project: "vision-sandbox", projects: ["vision-sandbox"] };

const ring = (on: boolean | undefined, n: number, tip: string, node: ReactNode) => (on ? <Fix n={n} tip={tip} block>{node}</Fix> : node);

// ── Sign-in dialog ───────────────────────────────────────────────────────────
export type SignInStage = "code" | "rejected" | "checking" | "done" | "no-gcloud" | "timed-out";

export function CloudSignInDialog({ stage: initial = "code", adding, first, onClose = () => {}, onDone }: {
  stage?: SignInStage;
  /** The account Google returns in this mock. */
  adding: CloudAccount;
  /** No other account yet: it becomes the default without asking. */
  first?: boolean;
  onClose?: () => void;
  onDone?: (a: CloudAccount, makeDefault: boolean) => void;
}) {
  const [stage, setStage] = useState<SignInStage>(initial);
  const [code, setCode] = useState("");
  const [name, setName] = useState(adding.name);
  const [project, setProject] = useState(adding.project);
  const [makeDefault, setMakeDefault] = useState(!!first);
  useEffect(() => {
    if (stage !== "checking") return;
    const t = setTimeout(() => setStage("done"), 1100); // mock timing only
    return () => clearTimeout(t);
  }, [stage]);
  const bad = stage === "rejected";
  const submit = () => { if (code.trim()) setStage("checking"); };
  const cancel = <button type="button" className={SECONDARY} onClick={onClose}>Cancel</button>;

  let body: ReactNode;
  let footer: ReactNode = cancel;
  if (stage === "code" || bad) {
    body = (
      <ol className="m-0 flex list-none flex-col gap-3 p-0" data-testid="cloud-code">
        <li className="flex flex-col gap-1.5">
          <span>1. Sign in on Google's page and choose the account. The page ends with a code.</span>
          <span className="flex flex-wrap items-center gap-2">
            <a href={AUTH_URL} target="_blank" rel="noopener noreferrer" className={PRIMARY} data-testid="cloud-open" onClick={(e) => e.preventDefault()}>
              Open Google sign-in <Icon path={mdiOpenInNew} size={0.55} aria-hidden />
            </a>
            <SettingsCopyButton text={AUTH_URL} label="Copy link" />
          </span>
        </li>
        <li className="flex flex-col gap-1.5">
          <label htmlFor="cloud-code-input">2. Paste the code here</label>
          <input id="cloud-code-input" data-testid="cloud-code-input" value={code} autoComplete="off" spellCheck={false}
            onChange={(e) => { setCode(e.target.value); if (bad) setStage("code"); }} onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
            aria-invalid={bad || undefined} aria-describedby={bad ? "cloud-code-error" : undefined}
            className="focus-ring min-h-[32px] w-full rounded border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-2 py-1.5 font-mono text-xs text-[var(--text-primary)]" />
          {bad && (
            <SettingsActionError id="cloud-code-error" testId="cloud-code-error" details="(gcloud.auth.login) (invalid_grant) Malformed auth code.">
              Google did not accept this code. Codes work once: open Google sign-in again and paste the new one.
            </SettingsActionError>
          )}
        </li>
      </ol>
    );
    footer = <>{cancel}<button type="button" className={PRIMARY} data-testid="cloud-code-submit" disabled={!code.trim()} onClick={submit}>Continue</button></>;
  } else if (stage === "checking") {
    body = (
      <div role="status" aria-live="polite" className="flex items-center gap-1.5">
        <Icon path={mdiLoading} size={0.55} className="animate-spin motion-reduce:animate-none" aria-hidden />Signing in and loading your projects…
      </div>
    );
  } else if (stage === "done") {
    body = (
      <div className="flex flex-col gap-3" data-testid="cloud-done">
        <p className="m-0">Signed in as <strong>{adding.email}</strong>.</p>
        <SelectField label="Project" hint="Used when a command names no other project." value={project} onChange={setProject} testIds={{ control: "cloud-project" }} options={opts(adding.projects)} />
        <TextField label="Name" hint={`What you call this account when you ask the agent to use it, e.g. "use ${name || "work"}".`} value={name} onChange={setName} testIds={{ control: "cloud-name" }} />
        {!first && (
          <label className="flex items-start gap-2">
            <input type="checkbox" className="focus-ring mt-0.5" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} data-testid="cloud-make-default" />
            <span>Make this the default account</span>
          </label>
        )}
      </div>
    );
    footer = <button type="button" className={PRIMARY} data-testid="cloud-save" disabled={!name.trim()} onClick={() => { onDone?.({ ...adding, name: name.trim(), project }, makeDefault); onClose(); }}>Save</button>;
  } else if (stage === "no-gcloud") {
    body = (
      <SettingsNotice tone="warning" testId="cloud-missing" actions={
        <>
          <a href="https://cloud.google.com/sdk/docs/install" target="_blank" rel="noopener noreferrer" className={SECONDARY} onClick={(e) => e.preventDefault()}>
            Get the Google Cloud CLI <Icon path={mdiOpenInNew} size={0.55} aria-hidden />
          </a>
          <button type="button" className={SECONDARY} onClick={() => setStage("code")}>Check again</button>
        </>
      }>
        This needs the Google Cloud CLI (gcloud) on {HOST}, the dashboard's own computer. Install it there, then check again.
      </SettingsNotice>
    );
  } else {
    body = (
      <SettingsNotice tone="error" testId="cloud-timeout" onRetry={() => setStage("code")} retryLabel="Start again" details="gcloud auth login: no code within 10 min">
        No code was pasted within 10 minutes, so the sign-in was stopped. Your other accounts are unchanged.
      </SettingsNotice>
    );
  }
  return (
    <Dialog open onClose={onClose} title={stage === "done" ? "Google Cloud account added" : "Sign in to Google Cloud"} size="sm" testId="cloud-sign-in">
      <div className="text-xs text-[var(--text-primary)]">{body}</div>
      <div className="flex justify-end gap-2 pt-4">{footer}</div>
    </Dialog>
  );
}

// ── Accounts list (google plugin page) ───────────────────────────────────────
export function GoogleCloudAccounts({ accounts: initial = [], adding = CLIENT, rings }: { accounts?: CloudAccount[]; adding?: CloudAccount; rings?: boolean }) {
  const [accounts, setAccounts] = useState(initial);
  const [def, setDef] = useState(initial[0]?.email ?? "");
  const [open, setOpen] = useState(false);
  const [ask, setAsk] = useState(true);
  const [removing, setRemoving] = useState<CloudAccount | null>(null);
  const patch = (email: string, p: Partial<CloudAccount>) => setAccounts((xs) => xs.map((x) => (x.email === email ? { ...x, ...p } : x)));
  const add = (a: CloudAccount, makeDefault: boolean) => {
    setAccounts((xs) => [...xs.filter((x) => x.email !== a.email), a]);
    if (makeDefault || accounts.length === 0) setDef(a.email);
  };
  const list = (
    <div className="flex flex-col gap-2" data-testid="cloud-accounts">
      {accounts.map((a) => {
        const isDef = a.email === def;
        return (
          <div key={a.email} data-testid={`cloud-account-${a.name}`}>
            <Disclosure toggleTestId={`cloud-toggle-${a.name}`} header={
              <>
                <span className="min-w-0 flex-1">
                  <span className="block break-words text-sm font-semibold text-[var(--text-primary)]">{a.name} · {a.email}</span>
                  <span className="block break-words text-[12px] font-normal text-[var(--text-secondary)]">{isDef ? "Default · " : ""}project {a.project}</span>
                </span>
                <SettingsStatusPill testId={`cloud-status-${a.name}`} status={a.expired ? "reauth_required" : "ok"} tone={a.expired ? "error" : "success"}>{a.expired ? "Sign in again" : "Connected"}</SettingsStatusPill>
              </>
            }>
              <SelectField label="Project" hint="Used when a command names no other project." value={a.project} onChange={(p) => patch(a.email, { project: p })} testIds={{ control: `cloud-project-${a.name}` }} options={opts(a.projects)} />
              <div className="flex flex-wrap items-center gap-2">
                {!isDef && <button type="button" className={SECONDARY} data-testid={`cloud-default-${a.name}`} aria-label={`Make ${a.email} the default`} onClick={() => setDef(a.email)}>Make default</button>}
                <button type="button" className={SECONDARY} aria-label={`Sign in again ${a.email}`} onClick={() => setOpen(true)}>Sign in again</button>
                <button type="button" className={SECONDARY} aria-label={`Sign out ${a.email}`} onClick={() => setRemoving(a)}>Sign out</button>
              </div>
            </Disclosure>
          </div>
        );
      })}
    </div>
  );
  return (
    <section className="flex flex-col gap-3" data-testid="google-cloud" aria-labelledby="google-cloud-title">
      <div className="flex flex-col gap-0.5">
        <h3 id="google-cloud-title" className="m-0 text-sm font-semibold text-[var(--text-primary)]">Google Cloud accounts</h3>
        <p className={`${muted} m-0`}>
          Let the agent manage Google Cloud with gcloud commands, and use Vertex AI models. Agents get the full Google Cloud access of these accounts.
        </p>
      </div>
      {accounts.length > 0 && ring(rings, 1, "Several accounts, one default", list)}
      <div className="flex flex-col items-start gap-1">
        {ring(rings, 2, "Works from any device", (
          <button type="button" className={accounts.length ? SECONDARY : PRIMARY} data-testid="cloud-add" onClick={() => setOpen(true)}>
            {accounts.length ? "Add another Google Cloud account" : "Sign in to Google Cloud"}
          </button>
        ))}
        {accounts.length > 1 && <span className={muted}>Agents use the default account unless you tell them another name. The default applies to every pi session and terminal on {HOST}.</span>}
      </div>
      <ToggleField label="Ask before Google Cloud changes" hint="Agents ask before gcloud, gsutil and bq commands that may change something or show credentials. This covers ordinary commands only: scripts and other programs are not checked." value={ask} onChange={setAsk} />
      {open && <CloudSignInDialog adding={adding} first={accounts.length === 0} onClose={() => setOpen(false)} onDone={add} />}
      {removing && (
        <Dialog open onClose={() => setRemoving(null)} title={`Sign out ${removing.email}?`} size="sm">
          <p className="m-0 text-xs text-[var(--text-primary)]">gcloud on {HOST} can no longer use this account, in pi sessions and in its terminals.</p>
          <div className="flex justify-end gap-2 pt-4">
            <button type="button" className={SECONDARY} onClick={() => setRemoving(null)}>Cancel</button>
            <button type="button" className={SECONDARY} onClick={() => { const rest = accounts.filter((x) => x.email !== removing.email); setAccounts(rest); if (def === removing.email) setDef(rest[0]?.email ?? ""); setRemoving(null); }}>Sign out</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

// ── Add Google Vertex AI ─────────────────────────────────────────────────────
export function VertexPane({ accounts: initial, rings }: { accounts: CloudAccount[]; rings?: boolean }) {
  const [accounts, setAccounts] = useState(initial);
  const [email, setEmail] = useState(initial[0]?.email ?? "");
  const [region, setRegion] = useState(REGION.default ?? "global");
  const [signing, setSigning] = useState(false);
  const acct = accounts.find((a) => a.email === email);
  const [project, setProject] = useState(acct?.project ?? "");
  const pick = (e: string) => {
    if (e === "+") { setSigning(true); return; }
    setEmail(e);
    setProject(accounts.find((a) => a.email === e)?.project ?? "");
  };
  if (signing) return <CloudSignInDialog adding={PERSONAL} first={accounts.length === 0} onClose={() => setSigning(false)} onDone={(a) => { setAccounts((xs) => [...xs, a]); setEmail(a.email); setProject(a.project); }} />;
  return (
    <PaneShell title="Add Google Vertex AI" onBack={() => {}} onClose={() => {}}
      footer={<button type="button" data-testid="dialog-submit" disabled={!acct} className="px-3 py-1.5 text-xs rounded bg-blue-600 hover:bg-blue-500 text-white font-medium disabled:opacity-50">Test & save</button>}
    >
      <div className="space-y-3">
        <SelectField label="Sign in with" hint={null} value="adc" onChange={() => {}} testIds={{ control: "env-method" }}
          options={[{ value: "adc", label: "Google Cloud account" }, { value: "service-account", label: "Key file" }, { value: "api-key", label: "API key" }]} />
        {acct ? (
          <>
            {ring(rings, 3, "Pick any signed-in account", (
              <SelectField label="Account" hint={null} value={email} onChange={pick} testIds={{ control: "vertex-account" }}
                options={[...accounts.map((a) => ({ value: a.email, label: `${a.name} · ${a.email}` })), { value: "+", label: "Sign in to another account…" }]} />
            ))}
            <SelectField label="Project" hint={null} value={project} onChange={setProject} testIds={{ control: "vertex-project" }} options={opts(acct.projects)} />
          </>
        ) : ring(rings, 4, "A button, no terminal", (
          <div className="space-y-2">
            <p className="m-0 text-xs text-[var(--text-secondary)]">No Google Cloud account is signed in yet.</p>
            <button type="button" className={PRIMARY} data-testid="vertex-sign-in" onClick={() => setSigning(true)}>Sign in to Google Cloud</button>
          </div>
        ))}
        <SelectField label="Region" hint={null} value={region} onChange={setRegion} testIds={{ control: "vertex-region" }} options={opts(REGION.options ?? [])} />
        <details><summary className="cursor-pointer text-[11px] text-[var(--text-muted)]">Advanced</summary></details>
      </div>
    </PaneShell>
  );
}
