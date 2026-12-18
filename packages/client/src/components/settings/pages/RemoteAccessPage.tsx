/**
 * Settings › Security & access › Remote access, organised by where the dashboard opens from: the "Opens from"
 * status strip, three way-in cards (On my Wi-Fi, Only my devices, Anyone with the link) with their setup inline,
 * the Devices section (pairing, waiting requests, paired devices, people who signed in) and a collapsed Advanced
 * (keep-alive, extra links, the provider readiness board). Every former dialog opener lands here through
 * `open-request` (which card to expand, or the Devices section). Never shows Off while a state is still loading.
 * See change: settings-hotfix (D4, tasks 9.10-9.25; replaces the Remote access dialog and the Devices page).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { openRemoteAccess, subscribeOpenRequest, takeOpenRequest, type Way } from "../../../lib/remote-access/open-request.js";
import type { RunState } from "../../../lib/remote-access/steps.js";
import { useRemoteAccessSnapshot } from "../../../lib/remote-access/use-remote-access-snapshot.js";
import { GatewayEndpoints } from "../../Gateway/GatewayEndpoints.js";
import { GatewayReadinessBoard } from "../../Gateway/GatewayReadinessBoard.js";
import { GatewayTlsSection } from "../../Gateway/GatewayTlsSection.js";
import { GatewayUrlManager } from "../../Gateway/GatewayUrlManager.js";
import { Advanced, NumberInput, Row, Section } from "../kit/index.js";
import { Switch } from "../kit/Switch.js";
import { DevicesSection } from "./DevicesSection.js";
import { PublicSignInRows } from "./PublicSignIn.js";
import { useConfigPage } from "./page-context.js";
import { OpensFromStrip, WayInCard } from "./RemoteAccessCards.js";
import { WifiTrustRows } from "./WifiTrustRows.js";

const WAYS: Way[] = ["wifi", "mesh", "public"];

export function RemoteAccessPage() {
  const [, navigate] = useLocation();
  const { config, original, update } = useConfigPage();
  const [needs, setNeeds] = useState<ReadonlySet<Way>>(new Set());
  const { snapshot, refresh, poll, pendingCount } = useRemoteAccessSnapshot(true, needs.size > 0);
  const ra = { snapshot, refresh, poll, pendingCount };
  const [expanded, setExpanded] = useState<Record<Way, boolean>>({ wifi: false, mesh: false, public: false });
  const [resume, setResume] = useState<Partial<Record<Way, RunState>>>({});
  const [advanced, setAdvanced] = useState({ open: false, n: 0 });
  /** A `data-testid` to scroll into view once the next render has it (a card or Advanced just opened). */
  const scrollTo = useRef<string | null>(null);

  const onPollNeed = useCallback((way: Way, need: boolean) => {
    setNeeds((prev) => {
      if (prev.has(way) === need) return prev;
      const next = new Set(prev);
      if (need) next.add(way); else next.delete(way);
      return next;
    });
  }, []);
  const expand = useCallback((way: Way) => {
    setExpanded((e) => (e[way] ? e : { ...e, [way]: true }));
  }, []);
  const toggle = (way: Way) => {
    const opening = !expanded[way];
    setExpanded((e) => ({ ...e, [way]: opening }));
    // One evaluation per expansion.
    if (opening) void refresh();
  };
  const goto = useCallback((target: "advanced" | "wifi-trust") => {
    if (target === "advanced") {
      setAdvanced((a) => ({ open: true, n: a.n + 1 }));
      scrollTo.current = "gateway-readiness-board";
    } else {
      expand("wifi");
      scrollTo.current = "trusted-networks";
    }
  }, [expand]);

  // Every dialog opener leaves a request: expand its card, resume its run, or scroll to Devices.
  useEffect(() => {
    const apply = () => {
      const req = takeOpenRequest();
      if (!req) return;
      if (req.way) {
        const w = req.way;
        if (req.run) setResume((r) => ({ ...r, [w]: req.run as RunState }));
        expand(w);
        void refresh();
      }
      if (req.scroll) scrollTo.current = req.scroll;
    };
    apply();
    return subscribeOpenRequest(apply);
  }, [expand, refresh]);

  // A saved config (the Save bar) changes what the strip and cards read: re-read them.
  const seenOriginal = useRef(original);
  useEffect(() => {
    if (seenOriginal.current === original) return;
    seenOriginal.current = original;
    void refresh();
  }, [original, refresh]);

  useEffect(() => {
    const id = scrollTo.current;
    if (!id) return;
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (!el) return;
    scrollTo.current = null;
    (el as HTMLElement).scrollIntoView?.({ block: "start" });
  });

  const wd = config.tunnel.watchdog;
  const setWd = (p: Partial<NonNullable<typeof wd>>) => update((c) => {
    c.tunnel.watchdog = { enabled: c.tunnel.watchdog?.enabled ?? true, intervalMs: c.tunnel.watchdog?.intervalMs ?? 60000, failureThreshold: c.tunnel.watchdog?.failureThreshold ?? 2, probeTimeoutMs: c.tunnel.watchdog?.probeTimeoutMs ?? 10000, ...p };
  });
  const turnOff: Record<Way, () => void> = {
    // Exactly today's writes: the tunnel switch for the two tunnel ways, the LAN-requests switch for Wi-Fi.
    wifi: () => update((c) => { c.pairing = { ...c.pairing, acceptLanRequests: false }; }),
    mesh: () => update((c) => { c.tunnel.enabled = false; }),
    public: () => update((c) => { c.tunnel.enabled = false; }),
  };
  const reveals: Record<Way, string> = {
    wifi: "trust-mode legacy-toggle trusted-networks bind-hosts lan-requests",
    mesh: "",
    public: "tunnel allowed-users oauth redirect-base",
  };
  const children: Record<Way, React.ReactNode> = {
    wifi: <WifiTrustRows />,
    mesh: null,
    public: <PublicSignInRows />,
  };

  return (
    <>
      <OpensFromStrip snapshot={snapshot} refresh={refresh} onOpenTrusted={() => goto("wifi-trust")} />
      <div className="mb-6 flex flex-col gap-2">
        {WAYS.map((way) => (
          <WayInCard
            key={way}
            way={way}
            snapshot={snapshot}
            ra={ra}
            expanded={expanded[way]}
            onToggle={() => toggle(way)}
            onTurnOff={turnOff[way]}
            initialRun={resume[way]}
            goto={goto}
            onPollNeed={onPollNeed}
            reveals={reveals[way]}
          >
            {children[way]}
          </WayInCard>
        ))}
      </div>
      <DevicesSection onSetUpWifi={() => openRemoteAccess(navigate, { way: "wifi" })} />
      <Advanced key={advanced.n} count={4} open={advanced.open}>
        <Section title={i18nT("settings.remoteAccessPage.keepTheLinkAlive", undefined, "Keep the link alive")} testId="watchdog-section" help={i18nT("settings.remoteAccessPage.checksTheLinkAndReconnects", undefined, "Checks the link and reconnects it if it drops.")}>
          <Row label="Keep the link alive" testId="watchdog" keyName="tunnel.watchdog.enabled" help="Checks the link and reconnects it if it drops."><Switch label="Keep the link alive" checked={wd?.enabled ?? true} onChange={(v) => setWd({ enabled: v })} /></Row>
          <Row label="Check every" testId="probe" keyName="tunnel.watchdog.intervalMs" help="How often the link is tested."><NumberInput label="Check every" unit="s" value={Math.round((wd?.intervalMs ?? 60000) / 1000)} onChange={(v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) setWd({ intervalMs: Math.max(5, n) * 1000 }); }} /></Row>
          <Row label="Reconnect after" testId="reconnect-after" keyName="tunnel.watchdog.failureThreshold" help="Failed checks in a row."><NumberInput label="Reconnect after" unit="fails" value={wd?.failureThreshold ?? 2} onChange={(v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) setWd({ failureThreshold: Math.max(1, n) }); }} /></Row>
          <Row label="Wait up to" testId="probe-timeout" keyName="tunnel.watchdog.probeTimeoutMs" help="Time to wait for each check."><NumberInput label="Wait up to" unit="s" value={Math.round((wd?.probeTimeoutMs ?? 10000) / 1000)} onChange={(v) => { const n = Number(v); if (Number.isFinite(n) && n > 0) setWd({ probeTimeoutMs: Math.max(1, n) * 1000 }); }} /></Row>
        </Section>
        <section data-testid="extra-links" aria-label={i18nT("settings.remoteAccessPage.extraLinks", undefined, "Extra links")} className="flex flex-col gap-2">
          <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">{i18nT("settings.remoteAccessPage.extraLinks", undefined, "Extra links")}</h3>
          <GatewayUrlManager />
        </section>
        <GatewayReadinessBoard active />
        <GatewayTlsSection onSetupRequested={() => goto("advanced")} />
        <GatewayEndpoints />
      </Advanced>
    </>
  );
}
