/**
 * Settings › Security & access › Overview: "Who can reach this dashboard?" presets (preview, written
 * together through the Save bar), the effective posture layer by layer, and the hardening knobs under
 * Advanced. See change: redesign-settings-ux-and-onboarding (task 13.2, mock 2026-12-01-settings-security-overview).
 */
import { SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiCellphone, mdiMonitor, mdiPlus, mdiWeb } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { openRemoteAccess } from "../../../lib/remote-access/open-request.js";
import { roads } from "../../../lib/remote-access/steps.js";
import { useRemoteAccessSnapshot } from "../../../lib/remote-access/use-remote-access-snapshot.js";
import { AllowedHostsSection } from "../AllowedHostsSection.js";
import { Advanced, BTN, BTN_PRIMARY, CONTROL, HelpTip, OptionCard, OverflowMenu, Row, Section } from "../kit/index.js";
import { applyPreset, type PresetId, presetChanges, presetFromConfig, signInConfigured, TRUST_PRESETS } from "../trust-presets.js";
import { useConfigPage, useSettingsInvalid } from "./page-context.js";
import { type SettingsPageId, settingsPath } from "./registry.js";

const ICONS: Record<PresetId, string> = { local: mdiMonitor, phone: mdiCellphone, anywhere: mdiWeb };
const TEXT_BTN = "focus-ring inline-flex min-h-[32px] items-center rounded px-1.5 text-[13px] font-semibold text-[var(--accent-primary)] hover:bg-[var(--bg-hover)]";
const envChip = (name: string, testId: string) => (
  <code data-testid={testId} className="rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-secondary)]">{name}</code>
);

type Tone = "success" | "info" | "warning" | "neutral";
interface Layer { id: string; name: string; tone: Tone; pill: string; why: string; to: SettingsPageId }

/** Effective posture, derived from the SAVED config (never the draft). */
function posture(saved: PresetId, o: { hostGate: string; signIn: boolean; gateOn: boolean; csp: string; localProof: boolean; tunnel: "on" | "off" | "loading" | "unknown" }): Layer[] {
  const phone = saved === "phone";
  const any = saved === "anywhere";
  // The tunnel layers reflect what is running, not only what is configured: Remote access reads the same live state.
  const down = any && o.tunnel === "off";
  const checking = any && o.tunnel === "loading";
  const reach = any && !down && !checking;
  return [
    { id: "local-proof", name: "This browser is proven local", tone: o.localProof ? "success" : "warning", pill: o.localProof ? "Yes" : "No", why: o.localProof ? "You opened the dashboard with pi-dashboard open, so local control works here." : "Run pi-dashboard open on this computer to unlock local control in this browser.", to: "security-overview" },
    { id: "host-check", name: "Host check", tone: o.hostGate === "enforce" ? "success" : "warning", pill: o.hostGate === "enforce" ? "Enforced" : "Report only", why: o.hostGate !== "enforce" ? "Unknown host names are logged, not refused." : phone ? "Only localhost, this network's address and *.local are admitted. Anything else gets refused." : any ? "Only the tunnel address and localhost are admitted." : "Only localhost is admitted. Other host names get refused.", to: "security-overview" },
    { id: "reachable", name: "Reachable from", tone: checking ? "neutral" : reach ? "warning" : phone ? "info" : "success", pill: checking ? "Checking…" : reach ? "Anywhere" : phone ? "This network" : "This computer", why: checking ? "Reading whether the tunnel is running." : down ? "The tunnel is set up but not running, so nothing outside this computer can connect right now." : any ? "Anyone with the link can reach the sign-in page." : phone ? "Devices on this network can reach the pairing page." : "Nothing outside this computer can connect.", to: "server" },
    { id: "devices", name: "Devices", tone: phone || any ? "info" : "neutral", pill: phone || any ? "Pair each device" : "Not needed", why: phone || any ? "Each new device needs a one-time code you approve." : "No other device can ask to join.", to: "remote-access" },
    { id: "tunnel", name: "Tunnel", tone: down ? "warning" : checking ? "neutral" : any ? "info" : "neutral", pill: down ? "Set up, not running" : checking ? "Checking…" : any ? "On" : "Off", why: down ? "The tunnel is turned on in settings but is not connected, so there is no link right now. Remote access shows Off until it connects." : any ? "The public link appears on Remote access when it is online." : "No public link exists.", to: "remote-access" },
    { id: "tunnel-signin", name: "Sign-in for the tunnel", tone: any ? (o.signIn ? "success" : "warning") : "neutral", pill: any ? (o.signIn ? "Set up" : "Not set up") : "Not needed", why: any ? "The tunnel is only reachable behind sign-in." : "Only matters when the tunnel is on.", to: "remote-access" },
    { id: "folder-access", name: "Folder access", tone: o.gateOn ? "success" : "warning", pill: o.gateOn ? "Asking first" : "Not asking", why: o.gateOn ? "Agents ask before touching folders outside their project." : "Agents can touch folders outside their project without asking.", to: "folder-access" },
    { id: "csp-status", name: "Content security", tone: "neutral", pill: o.csp, why: o.csp === "Enforced" ? "Browser script rules are enforced." : "Browser script rules are logged, not blocked. Fine for everyday use.", to: "security-overview" },
  ];
}

/** A path that skips sign-in must be a specific path prefix: "/" alone would skip sign-in for every request. */
function validateBypassPath(v: string): string | null {
  if (!v.startsWith("/")) return "Start the path with /, for example /webhooks/github.";
  if (v === "/" || v === "/*") return "That would skip sign-in for every request. Enter a specific path.";
  return null;
}

/** Stacked list editor: one row per entry with a ⋮ Remove, then "+ Add". */
function ListEditor({ label, help, keyName, items, onChange, addLabel, empty, testId, validate }: { label: string; help: string; keyName: string; items: string[]; onChange: (v: string[]) => void; addLabel: string; empty: string; testId: string; validate?: (v: string) => string | null }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const commit = () => {
    const v = draft.trim();
    const bad = v && validate ? validate(v) : null;
    if (bad) return setError(bad);
    if (v && !items.includes(v)) onChange([...items, v]);
    setDraft(""); setError(null); setAdding(false);
  };
  return (
    <Row label={label} help={help} keyName={keyName} stacked testId={testId}>
      <ul className="flex flex-col">
        {items.length === 0 && <li className="text-[12px] text-[var(--text-secondary)]">{empty}</li>}
        {items.map((it) => (
          <li key={it} className="flex min-h-[36px] items-center gap-2">
            <code className="min-w-0 flex-1 truncate font-mono text-[12px] text-[var(--text-primary)]">{it}</code>
            <OverflowMenu label={it} actions={[{ label: "Remove", danger: true, onSelect: () => onChange(items.filter((x) => x !== it)) }]} />
          </li>
        ))}
      </ul>
      {error && <div role="alert" className="text-[12px] text-[var(--severity-error-fg)]">{error}</div>}
      {adding ? (
        <div className="flex gap-2">
          <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === "Enter" && commit()} aria-label={label}
            className={`${CONTROL} min-w-0 flex-1 font-mono`} />
          <button type="button" className={BTN} onClick={commit}>Add</button>
        </div>
      ) : (
        <div><button type="button" className={TEXT_BTN} onClick={() => setAdding(true)}><Icon path={mdiPlus} size={0.55} aria-hidden />{addLabel}</button></div>
      )}
    </Row>
  );
}

export function SecurityOverviewPage() {
  const [, navigate] = useLocation();
  const { config, original, update } = useConfigPage();
  const saved = presetFromConfig(original);
  const sel = presetFromConfig(config);
  const dirty = sel !== saved;
  // Only a CHANGE to "From anywhere" needs sign-in; an unchanged tunnel never blocks other pages' saves.
  const needsSignIn = dirty && sel === "anywhere" && !signInConfigured(config);
  useSettingsInvalid("trust-preset", needsSignIn ? "Set up sign-in first" : null);

  // After a preset save lands, say what to do next (phone: pair; anywhere: tunnel behind sign-in).
  const prev = useRef(saved);
  const [justSaved, setJustSaved] = useState<PresetId | null>(null);
  useEffect(() => {
    if (prev.current !== saved) setJustSaved(saved === "local" ? null : saved);
    prev.current = saved;
  }, [saved]);
  useEffect(() => { if (dirty) setJustSaved(null); }, [dirty]);

  const [localProof, setLocalProof] = useState(true);
  useEffect(() => {
    let off = false;
    Promise.resolve(fetch("/api/health")).then((r) => r.json()).then((h) => { if (!off && h?.localProof) setLocalProof(false); }).catch(() => {});
    return () => { off = true; };
  }, []);

  const { snapshot } = useRemoteAccessSnapshot(true, false);
  const tunnel = roads(snapshot).internet.state;
  const rows = presetChanges(saved, sel);
  const layers = posture(saved, {
    hostGate: original.hostGate?.mode ?? "enforce",
    signIn: signInConfigured(original),
    gateOn: (original.agentPathGate?.enabled ?? true) && original.agentPathGateEnvOverride !== "off",
    csp: (config.trustedTypesEnvOverride ?? original.security?.trustedTypes) === "enforce" ? "Enforced" : "Report only",
    localProof,
    tunnel,
  });
  const go = (to: SettingsPageId) => navigate(settingsPath({ page: to, sub: null }));

  return (
    <>
      <section className="mb-6" data-testid="who-can-reach">
        <div className="mb-2 flex min-h-[24px] items-center gap-1.5">
          <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{i18nT("settings.securityOverviewPage.whoCanReachThisDashboard", undefined, "Who can reach this dashboard")}</h3>
          <HelpTip label={i18nT("settings.securityOverviewPage.whoCanReachThisDashboard", undefined, "Who can reach this dashboard")} keyName="bindHost, network.trustMode, tunnel.enabled, hostGate.mode">{i18nT("settings.securityOverviewPage.eachAnswerSetsTheListen", undefined, "Each answer sets the listen address, device pairing, the tunnel and the host check together, so the settings behind it are filled in for you.")}</HelpTip>
        </div>
        <div role="radiogroup" aria-label={i18nT("settings.securityOverviewPage.whoCanReachThisDashboard", undefined, "Who can reach this dashboard")} className="flex flex-col gap-2">
          {TRUST_PRESETS.map((p) => (
            <OptionCard key={p.id} testId={`preset-${p.id}`} selected={sel === p.id} icon={ICONS[p.id]} title={p.title} summary={p.summary}
              badge={saved === p.id ? (p.id === "anywhere" && tunnel === "off"
                ? <SettingsStatusPill tone="warning">{i18nT("settings.securityOverviewPage.setUpNotRunning", undefined, "Set up, not running")}</SettingsStatusPill>
                : <SettingsStatusPill tone="success">{i18nT("settings.securityOverviewPage.inUse", undefined, "In use")}</SettingsStatusPill>) : undefined}
              details={<ul className="list-disc pl-4">{p.changes.map((c) => <li key={c}>{c}</li>)}</ul>}
              onSelect={() => update((c) => applyPreset(c, p.id))} />
          ))}
        </div>
      </section>

      {dirty && (
        <div data-testid="preset-preview">
          <Section title={i18nT("settings.securityOverviewPage.whatWillChangeWhenYou", undefined, "What will change when you save")}>
            {rows.map(([k, from, to]) => (
              <Row key={k} label={k}><span className="text-[13px]"><span className="text-[var(--text-secondary)] line-through">{from}</span> → <strong className="text-[var(--text-primary)]">{to}</strong></span></Row>
            ))}
          </Section>
          {sel === "phone" && <SettingsNotice tone="info" className="mb-6">{i18nT("settings.securityOverviewPage.afterSavingPairYourPhone", undefined, "After saving, pair your phone with a QR code.")}</SettingsNotice>}
          {needsSignIn && (
            <SettingsNotice tone="warning" className="mb-6" actions={<button type="button" className={BTN} data-testid="open-remote-access" onClick={() => go("remote-access")}>Set up sign-in</button>}>Set up sign-in first.</SettingsNotice>
          )}
        </div>
      )}
      {!dirty && justSaved && (
        <SettingsNotice tone="success" className="mb-6" actions={justSaved === "phone" ? <button type="button" className={BTN_PRIMARY} onClick={() => go("remote-access")}>Pair your phone</button> : undefined}>
          {justSaved === "phone" ? "Saved. Pair your phone to connect it." : "Saved. The tunnel is on, behind sign-in."}
        </SettingsNotice>
      )}

      <Section title={i18nT("settings.securityOverviewPage.effectivePosture", undefined, "Effective posture")} help={i18nT("settings.securityOverviewPage.whatIsTrueRightNow", undefined, "What is true right now, layer by layer. Change opens the page that controls it.")} testId="posture">
        {layers.map((l) => (
          <Row key={l.id} label={l.name} help={l.why} testId={`posture-${l.id}`}>
            <SettingsStatusPill tone={l.tone}>{l.pill}</SettingsStatusPill>
            <button type="button" className={TEXT_BTN} onClick={() => go(l.to)}>Change</button>
          </Row>
        ))}
      </Section>

      <Advanced count={6}>
        <div className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">
          <Row label="Host check" keyName="hostGate.mode" help="Refuses requests that arrive under a host name not on the list. This is what stops DNS rebinding. Report only just logs." testId="host-check-mode">
            <select aria-label={i18nT("settings.securityOverviewPage.hostCheck", undefined, "Host check")} className={CONTROL} value={config.hostGate?.mode ?? "enforce"} onChange={(e) => update((c) => { c.hostGate = { mode: e.target.value as "enforce" | "report" }; })}>
              <option value="enforce">Enforce (recommended)</option>
              <option value="report">{i18nT("settings.securityOverviewPage.reportOnly", undefined, "Report only")}</option>
            </select>
          </Row>
          <ListEditor testId="allowed-hosts-editor" label="Extra allowed host names" keyName="allowedHosts" items={config.allowedHosts ?? []} onChange={(hosts) => update((c) => { c.allowedHosts = hosts; })} addLabel="Add host name" empty="None added. Local hosts need no entry."
            help="Bare host names only: no https:// and no port. Admitted now: localhost, any IP address, *.local, live-preview hosts." />
          <Row label="Admitted hosts and recent refusals" stacked testId="host-gate-observed"
            help="What the host check admits right now and which names it refused since start. Allow adds a refused name to Extra allowed host names; names you do not recognise are the reason this check exists.">
            <AllowedHostsSection observedOnly mode={config.hostGate?.mode ?? "enforce"} allowedHosts={config.allowedHosts ?? []}
              onModeChange={() => {}} onAllowedHostsChange={(hosts) => update((c) => { c.allowedHosts = hosts; })} onNavigate={navigate} />
          </Row>
          <Row label="Trusted Types" keyName="security.trustedTypes" help="Blocks risky script injection in the browser. Enforce without testing can break pages, so it starts as report only.">
            {config.trustedTypesEnvOverride
              ? <>{envChip("PI_DASHBOARD_TRUSTED_TYPES", "tt-env-chip")}<SettingsStatusPill tone="info">{i18nT("settings.securityOverviewPage.setByEnvironment", undefined, "Set by environment")}</SettingsStatusPill></>
              : (
                <select aria-label={i18nT("settings.securityOverviewPage.trustedTypes", undefined, "Trusted Types")} className={CONTROL} value={String(config.security?.trustedTypes ?? "default")}
                  onChange={(e) => update((c) => {
                    const { trustedTypes: _drop, ...rest } = c.security ?? {};
                    c.security = e.target.value === "default" ? rest : { ...rest, trustedTypes: e.target.value as "off" | "report" | "enforce" };
                  })}>
                  <option value="default">Default (report only)</option>
                  <option value="enforce">{i18nT("settings.securityOverviewPage.enforce", undefined, "Enforce")}</option>
                  <option value="off">Off</option>
                </select>
              )}
          </Row>
          <Row label="Content Security Policy" help="Which scripts and sites a page may load. The environment decides it; it cannot be changed here." testId="csp">
            {envChip("PI_DASHBOARD_CSP", "csp-env-chip")}<SettingsStatusPill tone="info">{i18nT("settings.securityOverviewPage.setByEnvironment", undefined, "Set by environment")}</SettingsStatusPill>
          </Row>
          <ListEditor testId="bypass-urls-editor" validate={validateBypassPath} label="Paths that skip sign-in" keyName="auth.bypassUrls" items={config.auth?.bypassUrls ?? []}
            onChange={(urls) => update((c) => { if (!c.auth) c.auth = { secret: "", providers: {} }; c.auth.bypassUrls = urls; })} addLabel="Add path" empty="None. Every request needs sign-in or pairing."
            help="Requests to these paths are not checked. Add one only for webhooks you trust, such as /webhooks/github." />
          <Row label={i18nT("settings.securityOverviewPage.trustWholeNetworks", undefined, "Trust whole networks")} status={<SettingsStatusPill tone="warning">{i18nT("settings.securityOverviewPage.legacy", undefined, "Legacy")}</SettingsStatusPill>} help={`Today: ${config.network?.trustMode === "legacy" ? "on" : "off"}. Pairing each device is used instead. The switch and the network list live in Remote access › On my Wi-Fi.`}>
            <button type="button" className={TEXT_BTN} onClick={() => openRemoteAccess(navigate, { way: "wifi", scroll: "legacy-toggle" })}>Open Remote access</button>
          </Row>
        </div>
      </Advanced>
    </>
  );
}
