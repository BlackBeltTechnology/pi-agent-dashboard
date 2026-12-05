// Security & access › Remote access: the tunnel (ONE honest switch) + Sign-in that guards it.
// Advanced: ONE disclosure labelled "Advanced", count 10 (see ADV_COUNT).
// Current = the REAL Gateway page (frame 1) and the REAL Security page (frame 2). Proposed = shared next shell.
// Audit: F7 (5 places), F11 (jargon, fake-looking placeholders), F12 ("Enable Gateway" on while "Not connected"), audit §4 (tunnel never without auth).
//
// Feature map (old control -> where it is now):
//   Server › "Enable Gateway" switch ................................ Tunnel › the ONE switch (tunnel.enabled), state Off / Connecting / Online at <url>
//   Gateway › Provider zrok / ngrok / tailscale / zerotier .......... Tunnel › "Provider" radio cards with readiness pill (Refresh kept)
//   Gateway › Mode Public / Private ................................. Tunnel › "Who can open the link"
//   Gateway › Connect / Not connected ............................... Tunnel switch + state line (no separate Connect button)
//   Gateway › Reserved URL name ..................................... Tunnel › "Reserved link name" (zrok.persistent)
//   Gateway › Gateway URLs + "Add gateway URL" ...................... Advanced › "Extra links" list editor with "+ Add"
//   Server › Watchdog (enabled, interval, failures, probe timeout) .. Advanced › "Keep the link alive" (watchdog.*)
//   Gateway › Devices on this network (accept requests) ............. Devices page (link row in Advanced)
//   Gateway › Connect a device (QR) ................................. Devices page (own mock)
//   Security › OAuth providers GitHub / Google / Keycloak / OIDC .... Sign-in › provider rows (Set up / On)
//   Security › Allowed users (textarea) ............................. Sign-in › "Who may sign in" list editor with "+ Add"
//   Security › OAuth redirect base URL .............................. Sign-in › "Public address for sign-in" (+ "Use the tunnel address")
//   Security › Bypass URL prefixes .................................. Overview › Advanced (link row in Advanced here)
import { Advanced, BTN, BTN_PRIMARY, HelpTip, ItemRow, NextPhone, NextSettings, NumberInput, OptionCard, OverflowMenu, PageHeader, Row, Section, Switch, TextInput } from "@locate/settings-next.tsx";
import { SettingsPage } from "@locate/settings-page.tsx";
import har from "@locate/settings.har.json";
import { SettingsCopyButton, SettingsNotice, SettingsStatusPill } from "@rt/settings-fields.tsx";
import { mdiCheckCircle, mdiChevronDown, mdiChevronRight, mdiGithub, mdiLoading, mdiLock, mdiOpenInNew, mdiPlus, mdiWeb } from "@mdi/js";
import { Icon } from "@mdi/react";
import { Fix, type Fixtures, Issue, type Mock } from "mock-site/kit";
import { type ReactNode, useEffect, useRef, useState } from "react";

const fixtures = (): Fixtures => ({ http: {}, har });
const H = 900;
/** Settings under Advanced, one count: switch, Provider, Reserved link name, Who may sign in, Public address for sign-in, Keep the link alive (+ 3 numbers), Extra links. */
const ADV_COUNT = 10;
const URL_ONLINE = "https://dana-macbook.share.zrok.io";
const TEXT_BTN = "focus-ring inline-flex min-h-[32px] items-center gap-1 rounded px-1.5 text-[13px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-hover)]";

type TunnelState = "off" | "connecting" | "online" | "error";

const PROVIDERS = [
  { id: "zrok", label: "zrok", pill: { tone: "warning" as const, text: "Not installed" }, note: "Free public links.", more: "Needs the zrok program on this Mac." },
  { id: "ngrok", label: "ngrok", pill: { tone: "warning" as const, text: "Not installed" }, note: "Public links.", more: "Needs an ngrok account." },
  { id: "tailscale", label: "Tailscale", pill: { tone: "success" as const, text: "Ready" }, note: "Private link for your own devices.", more: "Address: mac-type.tail37f828.ts.net." },
  { id: "zerotier", label: "ZeroTier", pill: { tone: "warning" as const, text: "Not installed" }, note: "Private network for your devices.", more: "Needs ZeroTier installed on this Mac." },
];

/** Stacked list editor: a row per entry with ⋮ Remove, then "+ Add". */
function ListEditor({ label, help, keyName, items, onChange, addLabel, empty, kind, inputLabel, addTestId, testId, sample }: {
  label: string; help: string; keyName: string; items: string[]; onChange: (v: string[]) => void; addLabel: string; empty: string;
  kind?: (v: string) => string; inputLabel?: string; addTestId?: string; testId?: string; sample?: string;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const commit = () => { const v = draft.trim(); if (v && !items.includes(v)) onChange([...items, v]); setDraft(""); setAdding(false); };
  return (
    <Row label={label} help={help} keyName={keyName} stacked testId={testId}>
      <ul className="flex flex-col">
        {items.length === 0 && <li className="text-[12px] text-[var(--text-secondary)]">{empty}</li>}
        {items.map((u) => (
          <li key={u} className="flex min-h-[36px] items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--text-primary)]">{u}</span>
            {kind && <span className="text-[12px] text-[var(--text-secondary)]">{kind(u)}</span>}
            <OverflowMenu label={u} actions={[{ label: "Remove", danger: true, onSelect: () => onChange(items.filter((x) => x !== u)) }]} />
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="flex gap-2">
          <input autoFocus aria-label={inputLabel ?? label} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && commit()}
            className="focus-ring min-h-[32px] min-w-0 flex-1 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[13px] text-[var(--text-primary)]" />
          <button type="button" className={BTN} onClick={commit}>Add</button>
        </div>
      ) : (
        <div><button type="button" data-testid={addTestId} className={TEXT_BTN} onClick={() => (sample ? onChange([...items, sample]) : setAdding(true))}><Icon path={mdiPlus} size={0.55} aria-hidden />{addLabel}</button></div>
      )}
    </Row>
  );
}

function ProviderRow({ name, on, onToggle, extra }: { name: string; on: boolean; onToggle: () => void; extra?: string }) {
  return (
    <ItemRow title={name} testId={`signin-row-${name}`} meta={on ? "People can sign in with this account." : extra ?? "Not set up."}
      status={on ? <SettingsStatusPill tone="success">On</SettingsStatusPill> : undefined}
      action={on ? undefined : <button type="button" data-testid={`signin-${name}`} className={BTN} onClick={onToggle}>Set up</button>}
      menu={on ? [{ label: "Turn off", danger: true, onSelect: onToggle }] : undefined} />
  );
}

interface Opts { signin?: boolean; tunnel?: TunnelState; users?: string[]; advancedOpen?: boolean; nets?: number; r?: string }

/** The one Status section of the page (spec remote-access-wizard): Off / On, what guards the link, and the networks admitted without sign-in. */
type Load = "loading" | "unknown" | undefined;
/** Never show a default (Off) while the source is still loading; a failed read says "unknown" with Retry. */
function LoadRow({ load, onRetry, testId }: { load: "loading" | "unknown"; onRetry: () => void; testId: string }) {
  return load === "loading" ? (
    <Row label="Checking…" help="Reading the tunnel and the configuration." testId={testId}>
      <span role="status" className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]"><Icon path={mdiLoading} size={0.6} aria-hidden className="animate-spin motion-reduce:animate-none" />Loading</span>
    </Row>
  ) : (
    <Row label="Unknown" help="The state could not be read, so it is not shown as Off." testId={testId}
      note="Couldn't read the current state." noteTone="warning">
      <button type="button" className={BTN} data-testid={`${testId}-retry`} onClick={onRetry}>Retry</button>
    </Row>
  );
}

function StatusSection({ on, nets = 0, onSetup, onOff, load, onRetry = () => {} }: { on: Result | null; nets?: number; onSetup: () => void; onOff: () => void; load?: Load; onRetry?: () => void }) {
  return (
    <Section title="Status" testId="remote-status">
      {load ? <LoadRow load={load} onRetry={onRetry} testId="status-load" /> : on ? (
        <>
          <Row label="On" status={<SettingsStatusPill tone="success">{on.kind === "private" ? "Only my devices" : "Public link"}</SettingsStatusPill>} testId="remote-on" help={on.guard}>
            <button type="button" className={BTN} onClick={onOff}>Turn off</button>
          </Row>
          <Row label="Link" help="Open it on any device that is allowed.">
            <span className="flex min-w-0 items-center gap-1"><span className="truncate font-mono text-[12px] text-[var(--text-primary)]">{on.url}</span><SettingsCopyButton text={on.url} label="Copy link" /></span>
          </Row>
        </>
      ) : (
        <Row label="Off" help="Only this computer can open the dashboard." testId="remote-off">
          <button type="button" className={BTN_PRIMARY} data-testid="remote-setup-btn" onClick={onSetup}>Set up remote access</button>
        </Row>
      )}
      {!load && nets > 0 && (
        <SettingsNotice tone="warning" testId="remote-nets-warning" actions={<button type="button" className={TEXT_BTN}>Open Security &amp; access › Devices › Advanced<Icon path={mdiChevronRight} size={0.5} aria-hidden /></button>}>
          {nets} {nets === 1 ? "network is" : "networks are"} admitted without sign-in.
        </SettingsNotice>
      )}
    </Section>
  );
}

function Body({ signin: s0 = false, tunnel: t0 = "off", users: u0, advancedOpen = true, nets = 0, r = "" }: Opts) {
  const [dialog, setDialog] = useState(false);
  const [signin, setSignin] = useState(s0);
  const [gh, setGh] = useState(s0);
  const [google, setGoogle] = useState(false);
  const [kc, setKc] = useState(false);
  const [oidc, setOidc] = useState(false);
  const [users, setUsers] = useState<string[]>(u0 ?? (s0 ? ["dana-miller", "dana@pi-dashboard.dev"] : []));
  const [provider, setProvider] = useState("zrok");
  const [name, setName] = useState("dana-macbook");
  const [redirect, setRedirect] = useState(s0 ? URL_ONLINE : "");
  const [tunnel, setTunnel] = useState<TunnelState>(t0);
  const [wd, setWd] = useState(true);
  const [extra, setExtra] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const signinOk = signin && (gh || google || kc || oidc) && users.length > 0;
  const flip = () => {
    if (tunnel === "off") { setTunnel("connecting"); timer.current = setTimeout(() => setTunnel("online"), 1400); }
    else { if (timer.current) clearTimeout(timer.current); setTunnel("off"); }
  };
  const syncSignin = (g: boolean, go: boolean, k: boolean, o: boolean) => setSignin(g || go || k || o);
  const pill = tunnel === "online" ? <SettingsStatusPill tone="success">Online</SettingsStatusPill>
    : tunnel === "connecting" ? <SettingsStatusPill tone="info" icon={mdiLoading} spinning>Connecting</SettingsStatusPill>
    : tunnel === "error" ? <SettingsStatusPill tone="error">Could not connect</SettingsStatusPill>
    : undefined;
  const line = (
    <span data-testid="tunnel-line">
      {tunnel === "off" && "Off. No link exists."}
      {tunnel === "connecting" && "Connecting to zrok. The link appears in a few seconds."}
      {tunnel === "online" && <>Online at <code className="font-mono text-[12px] text-[var(--text-primary)]">{URL_ONLINE}</code></>}
      {tunnel === "error" && "No link could be made."}
    </span>
  );
  const noteTone = tunnel === "error" ? "error" : tunnel === "online" ? "success" : "muted";
  return (
    <>
      <PageHeader title="Remote access" description="Open this dashboard from your phone or another computer." />
      <StatusSection on={tunnel === "online" ? { kind: "public", url: URL_ONLINE, guard: signinOk ? "GitHub sign-in. Only dana-miller for now." : "Anyone with the link can reach it." } : null} nets={nets} onSetup={() => setDialog(true)} onOff={flip} />
      <Advanced open={advancedOpen} count={ADV_COUNT}>
      <Fix n={`${r}1`} tip="One switch, honest state" block>
        <Section title="Tunnel" help="A tunnel gives this dashboard a link that works away from this computer." testId="tunnel">
          <Row label="Reachable by link" status={pill} note={line} noteTone={noteTone} keyName="tunnel.enabled" testId="tunnel-state"
            help="Turns the link on or off. Turning it off closes it at once.">
            {tunnel === "online" && <><SettingsCopyButton text={URL_ONLINE} label="Copy link" /><button type="button" className={BTN}><Icon path={mdiOpenInNew} size={0.55} aria-hidden />Open</button></>}
            <span data-testid="tunnel-switch" className="inline-flex"><Switch label="Reachable by link" checked={tunnel === "connecting" || tunnel === "online"} onChange={flip}/></span>
          </Row>
          {tunnel === "error" && (
            <SettingsNotice tone="error" onRetry={() => setTunnel("off")} details="zrok: executable not found in PATH"
              remedies={[{ icon: mdiOpenInNew, content: "Install zrok, then choose Try again." }, { icon: mdiChevronRight, content: "Or pick Tailscale below: it is already connected." }]}>
              The tunnel did not start.
            </SettingsNotice>
          )}
          <Row label="Provider" keyName="tunnel.provider" help="Which service makes the link. Checked a moment ago." stacked>
            <div role="radiogroup" aria-label="Tunnel provider" className="grid gap-2 sm:grid-cols-2">
              {PROVIDERS.map((p) => (
                <OptionCard key={p.id} testId={`provider-${p.id}`} selected={provider === p.id} title={p.label} summary={p.note} details={p.more}
                  badge={<SettingsStatusPill tone={p.pill.tone}>{p.pill.text}</SettingsStatusPill>} onSelect={() => setProvider(p.id)} />
              ))}
            </div>
            <div><button type="button" className={TEXT_BTN}>Check again</button></div>
          </Row>
          <Row label="Reserved link name" keyName="tunnel.zrok.reservedName" help="The same address every time you connect. zrok names are shared by everyone, so short ones are often taken." testId="reserved-name">
            <TextInput label="Reserved link name" value={name} onChange={setName} mono width="w-56" />
          </Row>
        </Section>
      </Fix>
      <Fix n={`${r}2`} tip="Sign-in guards the link" block>
        <Section title="Sign-in" help="Who is allowed through the tunnel." testId="signin">
          <ProviderRow name="GitHub" on={gh} onToggle={() => { setGh(!gh); syncSignin(!gh, google, kc, oidc); }} />
          <ProviderRow name="Google" on={google} onToggle={() => { setGoogle(!google); syncSignin(gh, !google, kc, oidc); }} />
          <ProviderRow name="Keycloak" on={kc} onToggle={() => { setKc(!kc); syncSignin(gh, google, !kc, oidc); }} extra="Your own Keycloak server." />
          <ProviderRow name="Other OpenID Connect" on={oidc} onToggle={() => { setOidc(!oidc); syncSignin(gh, google, kc, !oidc); }} extra="Any provider that speaks OpenID Connect." />
          <ListEditor label="Who may sign in" keyName="auth.allowedUsers" items={users} onChange={setUsers} addLabel="Add person" addTestId="add-user" testId="allowed-users"
            empty="Nobody yet. Add yourself first." kind={(v) => (v.startsWith("*@") ? "Whole domain" : v.includes("@") ? "Email" : "GitHub name")}
            help="A GitHub name, an email address, or a whole domain written as *@your-company.com. Only these people get past sign-in." />
          <Row label="Public address for sign-in" keyName="auth.redirectBaseUrl" testId="redirect-base" stacked
            help="The address people type in their browser. Register this same address with the sign-in provider.">
            <div className="flex items-center gap-2">
              <TextInput label="Public address for sign-in" value={redirect} onChange={setRedirect} mono />
              <button type="button" className={`${TEXT_BTN} shrink-0`} onClick={() => setRedirect(URL_ONLINE)}>Use tunnel address</button>
            </div>
          </Row>
          {signinOk && <SettingsNotice tone="success">Sign-in is ready: {users.length} {users.length === 1 ? "person" : "people"} can get through.</SettingsNotice>}
        </Section>
      </Fix>
      <Fix n={`${r}3`} tip="Keep-alive and links, folded away" block>
          <div className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">
            <Row label="Keep the link alive" keyName="tunnel.watchdog.enabled" help="Checks the link and reconnects it if it drops."><Switch label="Keep the link alive" checked={wd} onChange={setWd} /></Row>
            <Row label="Check every" keyName="tunnel.watchdog.intervalMs" help="How often the link is tested."><NumberInput label="Check every" unit="s" value={60} /></Row>
            <Row label="Reconnect after" keyName="tunnel.watchdog.failureThreshold" help="Failed checks in a row."><NumberInput label="Reconnect after" unit="fails" value={2} /></Row>
            <Row label="Wait up to" keyName="tunnel.watchdog.probeTimeoutMs" help="Time to wait for each check."><NumberInput label="Wait up to" unit="s" value={10} /></Row>
            <ListEditor label="Extra links" keyName="publicBaseUrls" items={extra} onChange={setExtra} addLabel="Add a link" empty="None. The tunnel link above is used." sample="https://pi.dana-home.example"
              help="Another address that reaches this dashboard, such as one from a reverse proxy." />
            <Row label="Paths that skip sign-in" help="Paths that skip sign-in are in Security &amp; access › Overview › Advanced. Networks that skip it are in Security &amp; access › Devices › Advanced."><button type="button" className={TEXT_BTN}>Open Security &amp; access › Overview › Advanced</button></Row>
          </div>
      </Fix>
      </Advanced>
      {dialog && <RemoteSetupDialog onClose={() => setDialog(false)} onDone={() => setDialog(false)} nets={nets} />}
    </>
  );
}

// ---------------------------------------------------------------------------------------------
// GUIDED SETUP (user ask: "the setup should be much easier"). One button -> a dialog that asks one
// question at a time, installs/connects what is needed, tests the link. Same modal pattern as the
// shared Add provider dialog. Protection is unchanged: a PUBLIC link still requires sign-in; a
// PRIVATE path (Tailscale: only your own devices) is guarded by device pairing (Devices page).
// The manual controls above stay, under Advanced.
// ---------------------------------------------------------------------------------------------
const TS_URL = "https://mac-type.tail37f828.ts.net:8000";
type Kind = "private" | "public";
type GStep = "who" | "private" | "public" | "signin" | "done";
interface Result { kind: Kind; url: string; guard: string }

const Spin = () => <Icon path={mdiLoading} size={0.6} className="animate-spin motion-reduce:animate-none" aria-hidden />;
function Check({ ok, children, testId }: { ok: boolean; children: ReactNode; testId?: string }) {
  return (
    <li data-testid={testId} className="flex items-center gap-2 py-1.5 text-[13px] text-[var(--text-primary)]">
      <Icon path={ok ? mdiCheckCircle : mdiChevronRight} size={0.65} aria-hidden className={ok ? "text-[var(--severity-success-fg)]" : "text-[var(--text-secondary)]"} />{children}
    </li>
  );
}
/** Run `fn` after a short fake delay (mock: install / connect / sign-in). */
function useBusy(): [string | null, (what: string, fn: () => void) => void] {
  const [busy, setBusy] = useState<string | null>(null);
  return [busy, (what, fn) => { setBusy(what); setTimeout(() => { setBusy(null); fn(); }, 900); }];
}

export interface DlgInit { kind0?: Kind; installed0?: boolean; token0?: string; signedIn0?: boolean; addrOpen0?: boolean; load0?: Load; primary?: string | null; nets?: number }
export function RemoteSetupDialog({ onClose, onDone, start = "who", kind0 = "private", installed0 = false, token0 = "", signedIn0 = false, addrOpen0 = false, load0, primary = null, nets = 0 }: { onClose: () => void; onDone: (r: Result) => void; start?: GStep } & DlgInit) {
  const [step, setStep] = useState<GStep>(start);
  const [kind, setKind] = useState<Kind>(kind0);
  const [installed, setInstalled] = useState(installed0);
  const [token, setToken] = useState(token0);
  const [signedIn, setSignedIn] = useState(signedIn0);
  const [addr, setAddr] = useState<"reserved" | "temp">("reserved");
  const [addrOpen, setAddrOpen] = useState(addrOpen0);
  const [load, setLoad] = useState<Load>(load0);
  const loadRows = load ? (
    <ul className="m-0 list-none p-0" data-testid="remote-load-rows">
      {["Checking the provider", "Checking the address"].map((t) => (
        <li key={t} className="flex items-center gap-2 py-1.5 text-[13px] text-[var(--text-secondary)]">
          {load === "loading"
            ? <><Icon path={mdiLoading} size={0.65} aria-hidden className="animate-spin motion-reduce:animate-none" role="status" />{t}…</>
            : <><span className="flex-1">{t}: unknown</span><button type="button" className={BTN} data-testid="remote-load-retry" onClick={() => setLoad("loading")}>Retry</button></>}
        </li>
      ))}
    </ul>
  ) : null;
  const [busy, run] = useBusy();
  const result: Result = kind === "private"
    ? { kind, url: TS_URL, guard: "Only your devices. A new device pairs with a code." }
    : { kind, url: URL_ONLINE, guard: "GitHub sign-in. Only dana-miller for now." };
  const title = { who: "Set up remote access", private: "Only my devices", public: "Get a public link", signin: "Who may sign in?", done: "Remote access is on" }[step];
  const back = step === "signin" ? "public" : "who";
  const next: Record<GStep, { label: string; ok: boolean; go: () => void } | null> = {
    who: { label: "Continue", ok: true, go: () => setStep(kind) },
    private: { label: "Turn on", ok: true, go: () => run("Connecting…", () => setStep("done")) },
    public: { label: "Continue", ok: installed && token !== "", go: () => setStep("signin") },
    signin: { label: "Turn on", ok: signedIn && nets === 0, go: () => run("Connecting…", () => setStep("done")) },
    done: null,
  };
  const n = next[step];
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/60 p-4" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <div role="dialog" aria-modal aria-label={title} data-testid="remote-setup" style={{ maxWidth: 480 }} className="w-full rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] shadow-lg">
        <h2 className="border-b border-[var(--border-secondary)] px-4 py-3 text-base font-semibold text-[var(--text-primary)]">{title}</h2>
        <div className="flex flex-col gap-3 px-4 py-3">
          {step === "who" && (
            <div role="radiogroup" aria-label="Who should reach this dashboard?" className="flex flex-col gap-2">
              <OptionCard testId="remote-who-private" selected={kind === "private"} onSelect={() => setKind("private")} icon={mdiLock} title="Only my devices"
                summary="Through Tailscale, already running on this Mac." badge={<SettingsStatusPill tone="success">Recommended</SettingsStatusPill>} />
              <OptionCard testId="remote-who-public" selected={kind === "public"} onSelect={() => setKind("public")} icon={mdiWeb} title="Anyone with the link"
                summary="A public link. People sign in first." />
            </div>
          )}
          {step === "who" && kind === "private" && primary && (
            <SettingsNotice tone="warning" testId="remote-primary-warning" actions={<button type="button" className={TEXT_BTN}>Open Security &amp; access › Remote access › Advanced<Icon path={mdiChevronRight} size={0.5} aria-hidden /></button>}>
              {primary} is connected and stays your provider. Turn it off first, then switch to Tailscale under Security &amp; access › Remote access › Advanced.
            </SettingsNotice>
          )}
          {(step === "private" || step === "public") && loadRows}
          {step === "private" && !load && (
            <ul className="m-0 list-none p-0">
              <Check ok>Tailscale is running, signed in as dana@</Check>
              <Check ok>This Mac is mac-type.tail37f828.ts.net</Check>
              <Check ok={false}>Your phone: install Tailscale, then pair it with a code</Check>
            </ul>
          )}
          {step === "public" && !load && (
            <ul className="m-0 list-none p-0">
              <Check ok={installed} testId="remote-zrok-install">
                <span className="flex-1">{installed ? "zrok is installed" : "zrok (free) is not installed"}</span>
                {!installed && <button type="button" className={BTN} data-testid="remote-install" disabled={!!busy} onClick={() => run("Installing…", () => setInstalled(true))}>{busy ? <><Spin />Installing…</> : "Install zrok"}</button>}
              </Check>
              {installed && (
                <li data-testid="remote-address" className="py-1">
                  <button type="button" aria-expanded={addrOpen} onClick={() => setAddrOpen(!addrOpen)} className="focus-ring flex w-full items-center gap-2 rounded py-1 text-left text-[13px] text-[var(--text-primary)]">
                    <Icon path={mdiCheckCircle} size={0.65} aria-hidden className="text-[var(--severity-success-fg)]" />
                    <span className="flex-1">{addr === "reserved" ? "Public address: robson-home.shares.zrok.io" : "Public address: a temporary address"}</span>
                    <Icon path={addrOpen ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden />
                  </button>
                  {addrOpen && (
                    <div className="ml-6 mt-1 flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]">
                      <span>{addr === "reserved" ? "Reserved name: robson-home. The link stays the same each time." : "A new link each time you connect."}</span>
                      {addr === "reserved" && <button type="button" className={BTN} data-testid="remote-temp-address" onClick={() => setAddr("temp")}>Use a temporary address</button>}
                    </div>
                  )}
                </li>
              )}
              {token0 && token === token0 ? <Check ok testId="remote-token-saved">zrok token is saved</Check> : (
              <li className="py-1.5">
                <Row stacked label="zrok token" help="Free. Create an account at zrok.io and copy the token it shows. Kept on this computer.">
                  <span className="flex items-center gap-2">
                    <input aria-label="zrok token" data-testid="remote-token" disabled={!installed} value={token} onChange={(e) => setToken(e.target.value)} placeholder="Paste your token" className="focus-ring min-h-[32px] flex-1 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 font-mono text-[13px] text-[var(--text-primary)] disabled:opacity-50" />
                    <a href="#zrok" className="focus-ring inline-flex items-center gap-1 rounded text-[13px] font-semibold text-[var(--accent-primary)]">Get a token<Icon path={mdiOpenInNew} size={0.5} aria-hidden /></a>
                  </span>
                </Row>
              </li>
              )}
            </ul>
          )}
          {step === "signin" && (
            <>
              {nets > 0 && (
                <SettingsNotice tone="warning" testId="remote-who-may-enter" actions={<button type="button" className={TEXT_BTN}>Open Security &amp; access › Devices › Advanced<Icon path={mdiChevronRight} size={0.5} aria-hidden /></button>}>
                  {nets} {nets === 1 ? "network gets" : "networks get"} full access without sign-in. The link stays off until that is fixed.
                </SettingsNotice>
              )}
              {signedIn
                ? <ul className="m-0 list-none p-0"><Check ok testId="remote-signed-in">Signed in as dana-miller. Only you can open the link.</Check></ul>
                : <button type="button" className={`${BTN} w-full justify-center min-h-[40px]`} data-testid="remote-github" disabled={!!busy} onClick={() => run("Waiting for GitHub…", () => setSignedIn(true))}>
                    {busy ? <><Spin />Waiting for GitHub…</> : <><Icon path={mdiGithub} size={0.65} aria-hidden />Sign in with GitHub</>}
                  </button>}
              <p className="flex items-center gap-1 text-[12px] text-[var(--text-secondary)]">Add more people later.<HelpTip label="Sign-in">Everyone who opens the public link signs in first. Google, Keycloak and other OpenID providers are under Advanced.</HelpTip></p>
            </>
          )}
          {step === "done" && (
            <div data-testid="remote-done-body">
              <div className="flex items-center gap-2 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-primary)] px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-[var(--text-primary)]">{result.url}</span>
                <SettingsCopyButton text={result.url} label="Copy link" />
              </div>
              <p className="mt-2 flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]"><Icon path={mdiLock} size={0.5} aria-hidden />{result.guard}</p>
            </div>
          )}
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-[var(--border-secondary)] px-4 py-3">
          {step !== "who" && step !== "done" && <button type="button" className={BTN} onClick={() => setStep(back)}>Back</button>}
          <span className="flex-1" />
          {step === "done"
            ? <button type="button" className={BTN_PRIMARY} data-testid="remote-finish" onClick={() => onDone(result)}>Done</button>
            : <>
                <button type="button" className={BTN} onClick={onClose}>Cancel</button>
                {n && <button type="button" className={BTN_PRIMARY} data-testid="remote-next" disabled={!n.ok || !!busy} onClick={n.go}>{busy === "Connecting…" ? <><Spin />{busy}</> : n.label}</button>}
              </>}
        </div>
      </div>
    </div>
  );
}

/** The page after the redesign: ONE status card + one button; the manual controls live under Advanced. */
function EasyBody({ on: on0 = null, dialog: d0 = false, start, nets = 0, dlg, load: l0 }: { on?: Result | null; dialog?: boolean; start?: GStep; nets?: number; dlg?: DlgInit; load?: Load }) {
  const [on, setOn] = useState<Result | null>(on0);
  const [load, setLoad] = useState<Load>(l0);
  const [dialog, setDialog] = useState(d0);
  return (
    <>
      <PageHeader title="Remote access" description="Open this dashboard from your phone or another computer." />
      <StatusSection on={on} nets={nets} load={load} onRetry={() => setLoad("loading")} onSetup={() => setDialog(true)} onOff={() => setOn(null)} />
      <Advanced count={ADV_COUNT}>
        <p className="text-[13px] text-[var(--text-secondary)]">The switch, provider, link name, sign-in, keep-alive and extra links (frames 1 to 4) live here, unchanged.</p>
      </Advanced>
      {dialog && <RemoteSetupDialog start={start} {...dlg} nets={nets} onClose={() => setDialog(false)} onDone={(r) => { setOn(r); setDialog(false); }} />}
    </>
  );
}
const easy = (o: Parameters<typeof EasyBody>[0] = {}) => <NextSettings page="remote-access" setup={null} children={<EasyBody {...o} />} />;

const stage = (h: number, n: ReactNode) => <div style={{ height: h }}>{n}</div>;
const page = (o: Opts) => <NextSettings page="remote-access" setup={null} children={<Body {...o} />} />;

const mock: Mock = {
  title: "Remote access - tunnel switch and sign-in",
  category: "Settings",
  change: "redesign-settings-ux-and-onboarding",
  locate: {
    page: <SettingsPage page="gateway" />, fixtures, width: 1200, height: 760,
    script: [{ say: "Gateway: the tunnel today", target: '[data-testid="settings-content"]', act: "spot" }],
    phone: { page: <SettingsPage page="gateway" />, fixtures, script: [{ say: "Gateway: the tunnel today", target: '[data-testid="settings-content"]', act: "spot" }] },
  },
  frames: [
    {
      title: "Remote access - tunnel desktop", width: 1200, fixtures,
      why: "F12: 'Enable Gateway' on while 'Not connected'; F7: 3 pages -> one switch with its true state.",
      current: <Issue n={1} tip="Switch on, page says Not connected" block>{stage(H, <SettingsPage page="gateway" />)}</Issue>,
      proposed: stage(1500, page({ signin: false, tunnel: "off" })),
    },
    {
      title: "Remote access - sign-in desktop", width: 1200, fixtures,
      why: "F11: textarea with fake-looking placeholders (octocat, user@example.com) -> a list editor with + Add.",
      current: <Issue n={2} tip="Fake examples look like real users" block>{stage(H, <SettingsPage page="security" />)}</Issue>,
      proposed: stage(1500, page({ signin: true, tunnel: "off", users: ["dana-miller"], r: "b" })),
    },
    {
      title: "Remote access - the switch, step by step", width: 1200, fixtures,
      why: "Honest states: Off, Off with sign-in ready, Connecting, Online at the real URL, and a clear error.",
      steps: [
        { label: "off: no sign-in yet", proposed: stage(960, page({ signin: false, tunnel: "off", r: "s" })) },
        { label: "ready to switch on", proposed: stage(960, page({ signin: true, tunnel: "off", r: "t" })) },
        { label: "connecting", proposed: stage(960, page({ signin: true, tunnel: "connecting", r: "u" })) },
        { label: "online", proposed: stage(960, page({ signin: true, tunnel: "online", r: "v" })) },
        { label: "could not start", proposed: stage(960, page({ signin: true, tunnel: "error", r: "w" })) },
      ],
    },
    {
      title: "Remote access - turn it on", width: 1200, fixtures,
      why: "Judge the interaction: flip the switch, the state goes Connecting then Online.",
      proposed: stage(960, page({ signin: false, tunnel: "off", r: "x" })),
      script: [
        { say: "The link is off", target: "tunnel-line", act: "spot" },
        { say: "Flip the switch", target: '[data-testid="tunnel-switch"] button', act: "click" },
        { say: "State says Connecting", target: "tunnel-line", act: "spot", expect: (d: Document) => !!d.querySelector('[data-testid="tunnel-line"]')?.textContent?.includes("Connecting") },
      ],
    },
    {
      title: "Remote access - guided setup, only my devices (script)", width: 1200, fixtures,
      why: "One button, one question, one click: Tailscale already runs, so 'Only my devices' just turns on. Guarded by pairing.",
      proposed: <Fix n={4} tip="One button, one question, done" block>{stage(640, easy())}</Fix>,
      script: [
        { say: "One button", target: "remote-setup-btn", act: "click", expect: (d) => !!d.querySelector('[data-testid="remote-setup"]') },
        { say: "Only my devices (recommended)", target: "remote-who-private", act: "click" },
        { say: "Continue", target: "remote-next", act: "click" },
        { say: "Everything is already in place", target: "remote-next", act: "click", expect: (d) => !!d.querySelector('[data-testid="remote-done-body"]') },
        { say: "The link and what guards it", target: "remote-done-body", act: "spot" },
        { say: "Done", target: "remote-finish", act: "click", expect: (d) => !!d.querySelector('[data-testid="remote-on"]') },
      ],
    },
    {
      title: "Remote access - guided setup, public link (script)", width: 1200, fixtures,
      why: "Public link: install zrok, paste a free token, sign in with GitHub. Sign-in stays required; only you at first.",
      proposed: <Fix n={5} tip="Install, token, GitHub, done" block>{stage(640, easy())}</Fix>,
      script: [
        { say: "Set up", target: "remote-setup-btn", act: "click" },
        { say: "Anyone with the link", target: "remote-who-public", act: "click" },
        { say: "Continue", target: "remote-next", act: "click" },
        { say: "Install zrok, one click", target: "remote-install", act: "click", expect: (d) => !d.querySelector('[data-testid="remote-install"]') },
        { say: "Paste the free token", target: "remote-token", act: "type", text: "zrok_demo_token" },
        { say: "Continue", target: "remote-next", act: "click" },
        { say: "Sign in with GitHub", target: "remote-github", act: "click", expect: (d) => !!d.querySelector('[data-testid="remote-signed-in"]') },
        { say: "Turn on", target: "remote-next", act: "click", expect: (d) => !!d.querySelector('[data-testid="remote-done-body"]') },
        { say: "Done", target: "remote-finish", act: "click", expect: (d) => !!d.querySelector('[data-testid="remote-on"]') },
      ],
    },
    {
      title: "Remote access - after setup", width: 1200, fixtures,
      why: "One status card: on, how, the link with Copy, Turn off. Service, link name and sign-in providers under Advanced.",
      proposed: stage(520, easy({ on: { kind: "private", url: TS_URL, guard: "Only your devices. A new device pairs with a code." } })),
    },
    {
      title: "Remote access - setup dialog states", width: 1200, fixtures,
      why: "The gates the spec adds: a public address you can make temporary, sign-in blocked while networks skip it, and no provider switch while one is connected.",
      steps: [
        { label: "public address, opened", proposed: <Fix n={6} tip="Address row, temporary option" block>{stage(700, easy({ dialog: true, start: "public", dlg: { kind0: "public", installed0: true, token0: "zrok_demo_token", addrOpen0: true } }))}</Fix> },
        { label: "who may enter: 1 network", proposed: <Fix n={7} tip="Sign-in gate, Turn on off" block>{stage(700, easy({ dialog: true, start: "signin", nets: 1, dlg: { kind0: "public", installed0: true, token0: "zrok_demo_token", signedIn0: true } }))}</Fix> },
        { label: "zrok is connected", proposed: <Fix n={8} tip="Provider stays until turned off" block>{stage(700, easy({ dialog: true, start: "who", dlg: { kind0: "private", primary: "zrok" } }))}</Fix> },
      ],
    },
    {
      title: "Remote access - loading and unknown", width: 1200, fixtures,
      why: "No default is shown as fact: Status and the dialog's ✓ rows show a loading line until read; a failed read says unknown with Retry.",
      steps: [
        { label: "status loading", proposed: <Fix n={10} tip="Loading, never a default Off" block>{stage(460, easy({ load: "loading" }))}</Fix> },
        { label: "status unknown", proposed: <Fix n={11} tip="Unknown with Retry, not Off" block>{stage(460, easy({ load: "unknown" }))}</Fix> },
        { label: "✓ rows loading", proposed: <Fix n={12} tip="Rows load before they tick" block>{stage(700, easy({ dialog: true, start: "private", dlg: { load0: "loading" } }))}</Fix> },
        { label: "✓ rows unknown", proposed: <Fix n={13} tip="Unknown rows with Retry" block>{stage(700, easy({ dialog: true, start: "public", dlg: { kind0: "public", installed0: true, load0: "unknown" } }))}</Fix> },
        { label: "all ✓ rows kept listed", proposed: <Fix n={14} tip="Satisfied rows stay, with values" block>{stage(700, easy({ dialog: true, start: "public", dlg: { kind0: "public", installed0: true, token0: "zrok_demo_token" } }))}</Fix> },
      ],
    },
    {
      title: "Remote access - networks without sign-in", width: 1200, fixtures,
      why: "Status counts networks admitted without sign-in and links to Devices › Advanced.",
      steps: [
        { label: "off, 1 network", proposed: <Fix n={9} tip="Count of open networks, with a link" block>{stage(520, easy({ nets: 1 }))}</Fix> },
        { label: "on, 2 networks", proposed: stage(560, easy({ nets: 2, on: { kind: "public", url: URL_ONLINE, guard: "GitHub sign-in. Only dana-miller for now." } })) },
      ],
    },
    {
      title: "Remote access - phone", phone: true, fixtures,
      why: "F10: provider cards and the switch stack in one column; the state line stays beside the switch.",
      current: <Issue n={3} tip="Provider chips and Connect button" block><div style={{ height: 760 }}><SettingsPage page="gateway" /></div></Issue>,
      proposed: <Fix n={3} tip="Switch, state and reason up top" block><div style={{ height: 760 }}><NextPhone page="remote-access" setup={null} pages={{ "remote-access": <Body signin tunnel="online" r="p" /> }} /></div></Fix>,
    },
  ],
};
export default mock;
