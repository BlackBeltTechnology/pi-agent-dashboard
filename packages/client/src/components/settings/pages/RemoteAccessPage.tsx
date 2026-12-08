/**
 * Settings › Security & access › Remote access: a Status landing (Off / On with the link and Copy, the
 * networks admitted without sign-in, "Set up remote access" opening the guided wizard) and, folded under
 * Advanced, the tunnel switch + Gateway controls (no pairing here: Devices owns it), Sign-in (provider
 * rows, "Who may sign in", public address) and "Keep the link alive". Never shows Off while the status
 * is still loading; a failed read says Unknown with Retry.
 * See change: redesign-settings-ux-and-onboarding (task 13.3, specs remote-access-wizard + qr-device-pairing, mock 2026-12-01-settings-remote-access).
 */
import { SettingsCopyButton, SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiChevronRight, mdiLoading, mdiPlus } from "@mdi/js";
import { Icon } from "@mdi/react";
import { lazy, Suspense, useState } from "react";
import { useLocation } from "wouter";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { openEntries, type RaConfig, roads } from "../../../lib/remote-access/steps.js";
import { useRemoteAccessSnapshot } from "../../../lib/remote-access/use-remote-access-snapshot.js";
import { PasskeyImpactNote } from "../../connectivity/PasskeyImpactNote.js";
import { GatewayPage } from "../../Gateway/GatewayPage.js";
import { Advanced, BTN, BTN_PRIMARY, CONTROL, ItemRow, NumberInput, OverflowMenu, Row, Section } from "../kit/index.js";
import { Switch } from "../kit/Switch.js";
import { ProviderSection } from "./ProviderSection.js";
import { useConfigPage } from "./page-context.js";
import { settingsPath } from "./registry.js";

const RemoteAccessDialog = lazy(() => import("../../remote-access/RemoteAccessDialog.js").then((m) => ({ default: m.RemoteAccessDialog })));
const TEXT_BTN = "focus-ring inline-flex min-h-[32px] items-center gap-1 rounded px-1.5 text-[13px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-hover)]";
const PROVIDER_EXTRA: Record<string, string> = { keycloak: "Your own Keycloak server.", oidc: "Any provider that speaks OpenID Connect." };
const PROVIDER_ROWS: [string, string][] = [["github", "GitHub"], ["google", "Google"], ["keycloak", "Keycloak"], ["oidc", "Other OpenID Connect"]];
const kindOf = (v: string) => (v.startsWith("*@") ? "Whole domain" : v.includes("@") ? "Email" : "GitHub name");

function StatusSection({ onSetup, onTurnOff, guard, config, refresh, snapshot }: {
  onSetup: () => void; onTurnOff: () => void; guard: string; config: RaConfig | undefined;
  refresh: () => Promise<void>; snapshot: ReturnType<typeof useRemoteAccessSnapshot>["snapshot"];
}) {
  const [, navigate] = useLocation();
  const net = roads(snapshot).internet;
  const nets = config ? openEntries(config).length : 0;
  return (
    <Section title={i18nT("settings.remoteAccessPage.status", undefined, "Status")} testId="remote-status">
      {net.state === "loading" ? (
        <Row label="Checking…" help="Reading the tunnel and the configuration." testId="status-load">
          <span role="status" className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]"><Icon path={mdiLoading} size={0.6} aria-hidden className="animate-spin motion-reduce:animate-none" />{i18nT("settings.remoteAccessPage.loading", undefined, "Loading")}</span>
        </Row>
      ) : net.state === "unknown" ? (
        <Row label="Unknown" help="The state could not be read, so it is not shown as Off." testId="status-load" note="Couldn't read the current state." noteTone="warning">
          <button type="button" className={BTN} data-testid="status-load-retry" onClick={() => void refresh()}>Retry</button>
        </Row>
      ) : net.state === "on" ? (
        <>
          <Row label="On" testId="remote-on" help={guard} status={<SettingsStatusPill tone="success">{net.private ? "Only my devices" : "Public link"}</SettingsStatusPill>}>
            <button type="button" className={BTN} data-testid="remote-turn-off" onClick={onTurnOff}>{i18nT("settings.remoteAccessPage.turnOff", undefined, "Turn off")}</button>
          </Row>
          {net.address && (
            <Row label="Link" help="Open it on any device that is allowed." testId="remote-link">
              <span className="flex min-w-0 items-center gap-1">
                <span className="truncate font-mono text-[12px] text-[var(--text-primary)]">{net.address}</span>
                <SettingsCopyButton text={net.address} label="Copy link" />
              </span>
            </Row>
          )}
        </>
      ) : (
        <Row label="Off" testId="remote-off" note="Only this computer can open the dashboard.">
          <button type="button" className={BTN_PRIMARY} data-testid="remote-setup-btn" onClick={onSetup}>{i18nT("settings.remoteAccessPage.setUpRemoteAccess", undefined, "Set up remote access")}</button>
        </Row>
      )}
      {net.state !== "loading" && nets > 0 && (
        <SettingsNotice tone="warning" testId="remote-nets-warning"
          actions={<button type="button" className={TEXT_BTN} onClick={() => navigate(settingsPath({ page: "devices", sub: null }))}>Open Security &amp; access › Devices › Advanced<Icon path={mdiChevronRight} size={0.5} aria-hidden /></button>}>
          {nets} {nets === 1 ? "network is" : "networks are"} admitted without sign-in.
        </SettingsNotice>
      )}
    </Section>
  );
}

/** Stacked list: a row per entry with ⋮ Remove, then "+ Add person". */
function PeopleEditor({ items, onChange }: { items: string[]; onChange: (v: string[]) => void }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const commit = () => { const v = draft.trim(); if (v && !items.includes(v)) onChange([...items, v]); setDraft(""); setAdding(false); };
  return (
    <Row label="Who may sign in" keyName="auth.allowedUsers" stacked testId="allowed-users"
      help="A GitHub name, an email address, or a whole domain written as *@your-company.com. Only these people get past sign-in.">
      <ul className="flex flex-col">
        {items.length === 0 && <li className="text-[12px] text-[var(--text-secondary)]">{i18nT("settings.remoteAccessPage.nobodyYetAddYourselfFirst", undefined, "Nobody yet. Add yourself first.")}</li>}
        {items.map((u) => (
          <li key={u} className="flex min-h-[36px] items-center gap-2">
            <span className="min-w-0 flex-1 truncate text-[13px] text-[var(--text-primary)]">{u}</span>
            <span className="text-[12px] text-[var(--text-secondary)]">{kindOf(u)}</span>
            <OverflowMenu label={u} actions={[{ label: "Remove", danger: true, onSelect: () => onChange(items.filter((x) => x !== u)) }]} />
          </li>
        ))}
      </ul>
      {adding ? (
        <div className="flex gap-2">
          <input autoFocus aria-label={i18nT("settings.remoteAccessPage.whoMaySignIn", undefined, "Who may sign in")} value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && commit()} className={`${CONTROL} min-w-0 flex-1`} />
          <button type="button" className={BTN} onClick={commit}>Add</button>
        </div>
      ) : (
        <div><button type="button" data-testid="add-user" className={TEXT_BTN} onClick={() => setAdding(true)}><Icon path={mdiPlus} size={0.55} aria-hidden />Add person</button></div>
      )}
    </Row>
  );
}

export function RemoteAccessPage() {
  const [, navigate] = useLocation();
  const { config, openEnrolment, update } = useConfigPage();
  const { snapshot, refresh } = useRemoteAccessSnapshot(true, false);
  const [wizard, setWizard] = useState(false);
  const wd = config.tunnel.watchdog;
  const setWd = (p: Partial<NonNullable<typeof wd>>) => update((c) => {
    c.tunnel.watchdog = { enabled: c.tunnel.watchdog?.enabled ?? true, intervalMs: c.tunnel.watchdog?.intervalMs ?? 60000, failureThreshold: c.tunnel.watchdog?.failureThreshold ?? 2, probeTimeoutMs: c.tunnel.watchdog?.probeTimeoutMs ?? 10000, ...p };
  });
  const onProviders = PROVIDER_ROWS.filter(([k]) => config.auth?.providers[k]);
  const users = config.auth?.allowedUsers ?? [];
  const guard = onProviders.length > 0 && users.length > 0
    ? `${onProviders[0][1]} sign-in. ${users.length === 1 ? `Only ${users[0]}` : `${users.length} people`} for now.`
    : "Anyone with the link can reach it.";
  const setProvider = (key: string, p: Parameters<React.ComponentProps<typeof ProviderSection>["onChange"]>[0]) => update((c) => {
    if (!c.auth) c.auth = { secret: "", providers: {}, allowedUsers: [] };
    if (p) c.auth.providers[key] = p; else delete c.auth.providers[key];
  });
  const cfg = snapshot.config.status === "value" ? snapshot.config.value : undefined;
  return (
    <>
      <StatusSection onSetup={() => setWizard(true)} onTurnOff={() => update((c) => { c.tunnel.enabled = false; })} guard={guard} config={cfg} refresh={refresh} snapshot={snapshot} />
      <Advanced count={10}>
        <Section title={i18nT("settings.remoteAccessPage.tunnel", undefined, "Tunnel")} testId="tunnel-section" help={i18nT("settings.remoteAccessPage.aTunnelGivesThisDashboard", undefined, "A tunnel gives this dashboard a link that works away from this computer.")}>
          <Row label="Reachable by link" keyName="tunnel.enabled" testId="tunnel" help="Turns the link on or off. Turning it off closes it at once."
            note={config.tunnel.enabled ? "On. The link appears once it connects." : "Off. No link exists."}>
            <span data-testid="tunnel-switch" className="inline-flex"><Switch label="Reachable by link" checked={config.tunnel.enabled} onChange={(v) => update((c) => { c.tunnel.enabled = v; })} /></span>
          </Row>
        </Section>
        <GatewayPage showPairing={false} />
        <Section title={i18nT("settings.remoteAccessPage.signIn", undefined, "Sign-in")} testId="signin" help={i18nT("settings.remoteAccessPage.whoIsAllowedThroughThe", undefined, "Who is allowed through the tunnel.")}>
          {openEnrolment.length > 0 && (
            <div role="status" data-testid="open-enrolment-banner" className="rounded border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-3 py-2 text-[12px] text-[var(--severity-warning-fg)]">
              <p className="font-semibold">Sign-in is not restricted</p>
              <ul className="mt-1 list-disc pl-4">
                {openEnrolment.map((e) => (
                  <li key={e.provider} data-testid={`open-enrolment-${e.provider}`}>
                    {e.mode === "refused"
                      ? `Sign-in via ${e.provider} is refused: it is a public identity provider and nobody is listed under Who may sign in. Add people below to enable sign-in.`
                      : `${e.provider} is open to every issuer account: nobody is listed under Who may sign in. Add people below to restrict it.`}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {PROVIDER_ROWS.map(([key, name]) => {
            const on = !!config.auth?.providers[key];
            return (
              <div key={key}>
                <ItemRow title={name} testId={`signin-row-${name}`} meta={on ? "People can sign in with this account." : PROVIDER_EXTRA[key] ?? "Not set up."}
                  status={on ? <SettingsStatusPill tone="success">On</SettingsStatusPill> : undefined}
                  action={on ? undefined : <button type="button" data-testid={`signin-${name}`} className={BTN} onClick={() => setProvider(key, { clientId: "", clientSecret: "", ...(key === "keycloak" || key === "oidc" ? { issuerUrl: "" } : {}) })}>Set up</button>}
                  menu={on ? [{ label: "Turn off", danger: true, onSelect: () => setProvider(key, null) }] : undefined} />
                {on && <div className="pb-2"><ProviderSection providerKey={key} provider={config.auth?.providers[key]} onChange={(p) => setProvider(key, p)} /></div>}
              </div>
            );
          })}
          <PeopleEditor items={users} onChange={(v) => update((c) => { if (!c.auth) c.auth = { secret: "", providers: {}, allowedUsers: [] }; c.auth.allowedUsers = v; })} />
          <Row label="Public address for sign-in" keyName="auth.redirectBaseUrl" testId="redirect-base" stacked
            help="The address people type in their browser. Register this same address with the sign-in provider.">
            <input type="url" inputMode="url" aria-label={i18nT("settings.remoteAccessPage.publicAddressForSignIn", undefined, "Public address for sign-in")} data-testid="redirect-base-url-input" className={`${CONTROL} font-mono`} placeholder="https://pi.example.com"
              value={config.auth?.redirectBaseUrl ?? ""}
              onChange={(e) => { const value = e.target.value; update((c) => { if (!c.auth) c.auth = { secret: "", providers: {} }; c.auth.redirectBaseUrl = value; }); }} />
            <PasskeyImpactNote query={{ redirectBaseUrl: config.auth?.redirectBaseUrl ?? "" }} testId="redirect-base-url-passkey-impact" debounceMs={400} />
          </Row>
        </Section>
        <Section title={i18nT("settings.remoteAccessPage.keepTheLinkAlive", undefined, "Keep the link alive")} testId="watchdog-section" help={i18nT("settings.remoteAccessPage.checksTheLinkAndReconnects", undefined, "Checks the link and reconnects it if it drops.")}>
          <Row label="Keep the link alive" testId="watchdog" keyName="tunnel.watchdog.enabled" help="Checks the link and reconnects it if it drops."><Switch label="Keep the link alive" checked={wd?.enabled ?? true} onChange={(v) => setWd({ enabled: v })} /></Row>
          <Row label="Check every" testId="probe" keyName="tunnel.watchdog.intervalMs" help="How often the link is tested."><NumberInput label="Check every" unit="s" value={Math.round((wd?.intervalMs ?? 60000) / 1000)} onChange={(v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) setWd({ intervalMs: Math.max(5, n) * 1000 }); }} /></Row>
          <Row label="Reconnect after" keyName="tunnel.watchdog.failureThreshold" help="Failed checks in a row."><NumberInput label="Reconnect after" unit="fails" value={wd?.failureThreshold ?? 2} onChange={(v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) setWd({ failureThreshold: Math.max(1, n) }); }} /></Row>
          <Row label="Wait up to" keyName="tunnel.watchdog.probeTimeoutMs" help="Time to wait for each check."><NumberInput label="Wait up to" unit="s" value={Math.round((wd?.probeTimeoutMs ?? 10000) / 1000)} onChange={(v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) setWd({ probeTimeoutMs: Math.max(1, n) * 1000 }); }} /></Row>
        </Section>
        <Row label="Paths that skip sign-in" testId="paths-link" help="Paths that skip sign-in are in Security & access › Overview › Advanced. Networks that skip it are in Security & access › Devices › Advanced.">
          <button type="button" className={TEXT_BTN} onClick={() => navigate(settingsPath({ page: "security-overview", sub: null }))}>Open Security &amp; access › Overview › Advanced</button>
        </Row>
      </Advanced>
      {wizard && (
        <Suspense fallback={null}>
          <RemoteAccessDialog onClose={() => { setWizard(false); void refresh(); }} />
        </Suspense>
      )}
    </>
  );
}
