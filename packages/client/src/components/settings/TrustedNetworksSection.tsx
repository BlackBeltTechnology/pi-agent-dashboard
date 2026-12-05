// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { LayerPortal } from "@blackbelt-technology/pi-dashboard-client-utils/LayerPortal";
import type { TrustMode } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { mdiAlertOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import React, { useEffect, useState } from "react";
import { usePopoverFlip } from "../../hooks/usePopoverFlip.js";
import { getApiBase } from "../../lib/api/api-context.js";
import { type BlockEvent, getBlockEvents } from "../../lib/gateway/gateway-api.js";
import { dedupeInterfaceOffers, suggestTrustEntries } from "../../lib/gateway/gateway-config-ops.js";
import { t as i18nT, useI18n } from "../../lib/i18n/i18n.js";
import { callout } from "../connectivity/connectivity-ui.js";
import { canRequestAccess, type NetworkTrustControls, NetworkTrustModeRadio, NetworkTrustNotices, PairRefusedPeer } from "./NetworkTrustParts.js";
import { Section } from "./pages/page-parts.js";
import type { NetworkInterfaceInfo } from "./settings-config.js";


/** Pure: append a trimmed entry to the list if non-empty and not a duplicate. Exported for tests. */
export function addTrustedEntry(current: string[], entry: string): string[] {
  const trimmed = entry.trim();
  if (!trimmed) return current;
  if (current.includes(trimmed)) return current;
  return [...current, trimmed];
}

/** Pure: remove an entry (exact match). Exported for tests. */
export function removeTrustedEntry(current: string[], entry: string): string[] {
  return current.filter((n) => n !== entry);
}

/**
 * "This device was refused — Trust this network?" banner (task 7.2). Surfaces
 * recent guard denials from the anti-poisoning ring buffer; only `trustable`
 * (non-loopback, non-proxied socket-peer) IPs get a Trust action. A one-click
 * add appends the exact host (default) or a wider subnet to the trusted list;
 * the blast-radius warning is stated inline (one entry bypasses auth for every
 * host it covers). Advisory only — never auto-adds. See change: add-tunnel-providers.
 */
export function BlockEventTrustBanner({
  trusted,
  onTrust,
  mode = "legacy",
}: {
  trusted: string[];
  onTrust: (entry: string) => void;
  /** In `pair` mode a refusal is information only: no Trust action, just the way to request access. */
  mode?: TrustMode;
}) {
  const [events, setEvents] = useState<BlockEvent[]>([]);
  // IPs the operator has acted on this session. A wide-subnet trust (e.g.
  // 10.0.0.0/8) does not contain the exact IP string, so `trusted.includes`
  // alone would leave the banner up — track the dismissal explicitly.
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  useEffect(() => {
    let alive = true;
    getBlockEvents()
      .then((evs) => { if (alive) setEvents(evs); })
      .catch(() => { /* ignore */ });
    return () => { alive = false; };
  }, []);

  const trust = (ip: string, entry: string) => {
    setDismissed((prev) => new Set(prev).add(ip));
    onTrust(entry);
  };

  if (mode === "pair") {
    // Refused peers stay listed (the operator's cue) — once an address is allowed the row
    // flips from the allow action to the "have the device request access" note.
    const refused = events.filter((e) => e.trustable);
    if (refused.length === 0) return null;
    return (
      <div className="space-y-1.5 mb-2" data-testid="block-event-banner">
        {refused.map((ev) => (
          <PairRefusedPeer
            key={ev.ip}
            ip={ev.ip}
            count={ev.count}
            eligible={canRequestAccess(ev.ip, trusted)}
            onAllow={() => onTrust(ev.ip)}
          />
        ))}
      </div>
    );
  }

  const pending = events.filter((e) => e.trustable && !trusted.includes(e.ip) && !dismissed.has(e.ip));
  if (pending.length === 0) return null;

  return (
    <div className="space-y-1.5 mb-2" data-testid="block-event-banner">
      {pending.map((ev) => {
        const suggestions = suggestTrustEntries(ev.ip);
        return (
          <div
            key={ev.ip}
            className="flex flex-wrap items-center gap-2 rounded border border-[#4a3c14] bg-[var(--amber-soft,#3a2e10)] px-2.5 py-1.5"
            data-testid={`block-event-${ev.ip}`}
          >
            <span className="flex-1 text-xs text-[var(--text-secondary)]">
              <b className="font-mono text-[var(--amber,#e2b24a)]">{ev.ip}</b> {i18nT("settings.ipRefusedNotTrusted", undefined, "refused — not trusted")}
              {ev.count > 1 ? ` (${ev.count}×)` : ""}.
            </span>
            {suggestions.map((s) => (
              <button
                key={s.value}
                type="button"
                data-testid={`block-event-trust-${s.value}`}
                title={
                  s.wide
                    ? i18nT("settings.trustWholeRangeTitle", { range: s.value }, "Grants unauthenticated access to the whole {range} range")
                    : i18nT("settings.trustExactHostTitle", undefined, "Grants unauthenticated access to this exact host")
                }
                onClick={() => trust(ev.ip, s.value)}
                className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${
                  s.wide
                    ? "border-[#4a3c14] text-[var(--amber,#e2b24a)] hover:bg-[var(--amber-soft,#3a2e10)]"
                    : "border-[#23502f] bg-[var(--green-soft,#132d1c)] text-[#5dd67f]"
                }`}
              >
                + Trust {s.wide ? s.value : "host"}
              </button>
            ))}
          </div>
        );
      })}
    </div>
  );
}

/** Pure: should the legacy-hint be visible? Exported for tests. */
export function shouldShowLegacyHint(legacyTrustedNetworks: string[]): boolean {
  return legacyTrustedNetworks.length > 0;
}

/**
 * "These trusted networks cannot reach this dashboard" advisory.
 *
 * Fills the silent quadrant: with a loopback or specific-NIC bind, a peer in an
 * unreachable range is refused at the TCP layer, so no request handler runs, no
 * block event is recorded, and `BlockEventTrustBanner` stays permanently blank.
 *
 * INDEPENDENT of that banner, not mutually exclusive with it — with
 * `bindHost=10.0.0.5` and a trusted `192.168.1.0/24`, a peer at `10.0.0.9` IS
 * accepted by the NIC, denied by the guard, and recorded. Both render; this one
 * goes first, because it explains why block events may be MISSING for the
 * unreachable range.
 *
 * A live region: the condition can arise while the section is already on screen
 * (the user adds an entry, or a WS push moves `pendingBindHost`), so its
 * appearance must be announced rather than silently painted.
 *
 * See change: warn-unreachable-trusted-networks.
 */
export function UnreachableTrustedNetworksAdvisory({
  pendingBindHost,
  unreachable,
  bindHostShadowedBy,
  onListenOnAllInterfaces,
  onGoToServerPage,
}: {
  pendingBindHost: string;
  unreachable: string[];
  /**
   * `"flag"` / `"env"` when `--host` or `PI_DASHBOARD_HOST` decides the bind
   * host. Both remediations write `config.bindHost`, which those two shadow —
   * offering them there would hand the user a fix that silently does nothing.
   */
  bindHostShadowedBy?: "flag" | "env" | null;
  onListenOnAllInterfaces?: () => void;
  onGoToServerPage?: () => void;
}) {
  const { t } = useI18n();
  if (unreachable.length === 0) return null;
  const shadowed = bindHostShadowedBy === "flag" || bindHostShadowedBy === "env";
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="unreachable-trusted-networks-advisory"
      className="mb-2 rounded border border-[var(--warn-border,#4a3c14)] bg-[var(--warn-bg,#3a2e10)] px-2.5 py-2"
    >
      <p className="text-xs text-[var(--warn-body,var(--text-secondary))]">
        {t(
          "settings.unreachableTrustedNetworks",
          { host: pendingBindHost, entries: unreachable.join(", ") },
          `This dashboard listens on {host}, so devices in {entries} cannot reach it — these entries have no effect.`,
        )}
      </p>
      {shadowed && (
        <p className="mt-1.5 text-[11px] text-[var(--warn-body,var(--text-secondary))]" data-testid="unreachable-advisory-shadowed">
          {bindHostShadowedBy === "flag"
            ? t("settings.bindHostShadowedByFlag", undefined, "The listen interface comes from the --host flag, which overrides this setting. Restart the server with --host 0.0.0.0.")
            : t("settings.bindHostShadowedByEnv", undefined, "The listen interface comes from PI_DASHBOARD_HOST, which overrides this setting. Set PI_DASHBOARD_HOST=0.0.0.0 and restart.")}
        </p>
      )}
      <div className="mt-1.5 flex flex-wrap items-center gap-2">
        {!shadowed && onListenOnAllInterfaces && (
          <button
            type="button"
            onClick={onListenOnAllInterfaces}
            data-testid="unreachable-advisory-listen-all"
            className="rounded border border-[var(--warn-border,#4a3c14)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warn-fg,#e2b24a)] hover:bg-[var(--warn-bg,#3a2e10)] cursor-pointer"
          >
            {t("settings.listenOnAllInterfacesAction", undefined, "Listen on all interfaces (0.0.0.0)")}
          </button>
        )}
        {!shadowed && onGoToServerPage && (
          <button
            type="button"
            onClick={onGoToServerPage}
            data-testid="unreachable-advisory-server-link"
            className="text-[11px] underline text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
          >
            {t("settings.chooseListenInterfaceOnServer", undefined, "Choose a listen interface on the Server page")}
          </button>
        )}
      </div>
      <p className="mt-1.5 text-[11px] text-[var(--text-tertiary)]">
        {t(
          "settings.bindHostRestartNote",
          undefined,
          "Changing the listen interface is a Server setting and takes effect after a restart.",
        )}
      </p>
    </div>
  );
}

export function TrustedNetworksSection({
  trust,
  bypassHosts,
  legacyTrustedNetworks,
  pendingBindHost,
  unreachable = [],
  bindHostShadowedBy,
  onListenOnAllInterfaces,
  onGoToServerPage,
  onChange,
}: {
  /** Mode radio + callout inputs, derived by the panel from its draft. See change: retire-trusted-networks-bypass. */
  trust: NetworkTrustControls;
  bypassHosts: string[];
  legacyTrustedNetworks: string[];
  /** Effective bind host of the NEXT start, draft included. */
  pendingBindHost?: string;
  /** Trusted entries that bind host cannot serve. */
  unreachable?: string[];
  /** `--host` / `PI_DASHBOARD_HOST` shadowing, when either governs. */
  bindHostShadowedBy?: "flag" | "env" | null;
  onListenOnAllInterfaces?: () => void;
  onGoToServerPage?: () => void;
  onChange: (nets: string[]) => void;
}) {
  const { t } = useI18n();
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [interfaces, setInterfaces] = useState<NetworkInterfaceInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [manualEntry, setManualEntry] = useState("");
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);
  const { flipUp, maxHeight, anchorRight, maxWidth, triggerRect } = usePopoverFlip(triggerRef, {
    open: dropdownOpen,
    estimatedWidth: 280,
    minPopoverHeight: 0,
    preferredAnchor: "left",
  });

  // Close dropdown on outside click
  React.useEffect(() => {
    if (!dropdownOpen) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target)) return;
      if (triggerRef.current?.contains(target)) return;
      setDropdownOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [dropdownOpen]);

  const fetchInterfaces = async () => {
    if (dropdownOpen) { setDropdownOpen(false); return; }
    setLoading(true);
    try {
      const res = await fetch(`${getApiBase()}/api/network-interfaces`);
      const data = res.ok ? await res.json() : null;
      // A failed enumeration degrades the dropdown to empty; the section and
      // the manual-entry field stay usable (#X5).
      setInterfaces(data?.success ? data.data : []);
    } catch { setInterfaces([]); }
    setLoading(false);
    setDropdownOpen(true);
  };

  // One row per OFFER, not per interface. Dedupe lives here rather than in the
  // endpoint: the listen-interface picker consumes the same payload one option
  // per ADDRESS, so collapsing server-side would make a real bind address
  // unselectable (Decision 12). Keyed on the suggestion value, so two tunnels
  // that both resolve to `100.64.0.0/10` produce one row.
  const offerRows = React.useMemo(() => dedupeInterfaceOffers(interfaces), [interfaces]);
  const unofferable = React.useMemo(
    () => interfaces.filter((i) => i.pointToPoint && (i.suggestions?.length ?? 0) === 0),
    [interfaces],
  );

  const addNetwork = (entry: string) => {
    const next = addTrustedEntry(bypassHosts, entry);
    if (next !== bypassHosts) onChange(next);
    setDropdownOpen(false);
  };

  const removeNetwork = (entry: string) => {
    onChange(removeTrustedEntry(bypassHosts, entry));
  };

  const handleManualAdd = () => {
    const value = manualEntry.trim();
    if (!value) return;
    addNetwork(value);
    setManualEntry("");
  };

  const pair = trust.draftMode === "pair";
  // Migration callout stands in for the legacy full-access warning (the count already says it).
  const migrationShown = trust.draftMode === "legacy" && trust.savedMode === "legacy" && (trust.posture?.networkOnly.distinctPeers ?? 0) > 0;

  return (
    <Section id="network-access" title={t("settings.networkAccess.title", undefined, "Network access")}>
      <NetworkTrustModeRadio draftMode={trust.draftMode} onModeChange={trust.onModeChange} />
      <NetworkTrustNotices {...trust} />

      <div>
        <p data-testid="trusted-networks-heading" className="mb-1 text-xs font-semibold text-[var(--text-secondary)]">
          {pair
            ? t("settings.networkAccess.pairListTitle", undefined, "Networks that may request access")
            : t("settings.networkAccess.legacyListTitle", undefined, "Trusted networks — admitted without sign-in")}
        </p>
        <p data-testid="trusted-networks-description" className="text-xs text-[var(--text-tertiary)] mb-2">
          {pair
            ? t(
                "settings.networkAccess.pairListHint",
                undefined,
                "Devices on private networks (192.168.x.x, 10.x.x.x, 172.16–31.x.x, Tailscale 100.64.0.0/10) can always request access. Add other ranges here; every device in an added range may request access. Listing a network never grants access by itself.",
              )
            : t("settings.trustedNetworksDescription", undefined, "Devices matching these networks or hosts can access the dashboard without authentication. Accepts exact IP, wildcard, or CIDR.")}
        </p>
      </div>

      {/* Reachability advisory FIRST — it explains why block events may be
          missing for the unreachable range. The two are independent and may
          coexist. See change: warn-unreachable-trusted-networks. */}
      <UnreachableTrustedNetworksAdvisory
        pendingBindHost={pendingBindHost ?? "127.0.0.1"}
        unreachable={unreachable}
        bindHostShadowedBy={bindHostShadowedBy}
        onListenOnAllInterfaces={onListenOnAllInterfaces}
        onGoToServerPage={onGoToServerPage}
      />

      {/* Block-event "Trust this network?" banner (task 7.2); information-only in pair mode. */}
      <BlockEventTrustBanner trusted={bypassHosts} onTrust={addNetwork} mode={trust.draftMode} />

      {bypassHosts.length > 0 && (
        <div className="space-y-1 mb-2" data-testid="trusted-networks-list">
          {bypassHosts.map((net) => (
            <div key={net} className="flex items-center justify-between bg-[var(--bg-secondary)] rounded px-2 py-1">
              <span className="text-sm text-[var(--text-primary)] font-mono">{net}</span>
              <button
                onClick={() => removeNetwork(net)}
                className="text-red-400 hover:text-red-300 text-xs px-1 cursor-pointer"
                title={t("common.remove", undefined, "Remove")}
                data-testid={`trusted-networks-remove-${net}`}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <button
            ref={triggerRef}
            onClick={fetchInterfaces}
            className="text-xs px-2 py-1 rounded bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            data-testid="trusted-networks-add-local"
          >
            {loading ? t("settings.detecting", undefined, "Detecting...") : t("settings.addLocalNetwork", undefined, "+ Add Local Network")}
          </button>
          {dropdownOpen && (offerRows.length > 0 || unofferable.length > 0) && (
            <LayerPortal>
            <div
              ref={panelRef}
              style={{
                minWidth: 280,
                maxHeight,
                maxWidth,
                visibility: triggerRect ? "visible" : "hidden",
                ...(triggerRect
                  ? flipUp
                    ? { bottom: Math.round(window.innerHeight - triggerRect.top + 4) }
                    : { top: Math.round(triggerRect.bottom + 4) }
                  : {}),
                ...(triggerRect
                  ? anchorRight
                    ? { right: Math.max(0, Math.round(window.innerWidth - triggerRect.right)) }
                    : { left: Math.round(triggerRect.left) }
                  : {}),
              }}
              className="fixed overflow-y-auto z-popover bg-[var(--bg-surface)] border border-[var(--border-primary)] rounded-lg shadow-xl py-1"
              data-testid="trusted-networks-dropdown"
            >
              {offerRows.map((row) => (
                <button
                  key={row.value}
                  onClick={() => addNetwork(row.value)}
                  disabled={bypassHosts.includes(row.value)}
                  data-testid={`trusted-networks-offer-${row.value}`}
                  data-wide={row.wide ? "true" : "false"}
                  title={
                    row.wide
                      ? pair
                        ? i18nT("settings.networkAccess.wideRangePair", { range: row.value }, "Every device in the {range} range may request access")
                        : i18nT("settings.trustWholeRangeTitle", { range: row.value }, "Grants unauthenticated access to the whole {range} range")
                      : undefined
                  }
                  className={`w-full flex items-center justify-between px-3 py-1.5 text-xs text-left hover:bg-[var(--bg-tertiary)] transition-colors cursor-pointer ${
                    bypassHosts.includes(row.value) ? "opacity-40" : ""
                  } ${row.wide ? "text-[var(--warn-fg,#e2b24a)]" : ""}`}
                >
                  <span className={`font-mono ${row.wide ? "text-[var(--warn-fg,#e2b24a)]" : "text-[var(--text-primary)]"}`}>
                    {row.value}
                  </span>
                  <span className="text-[var(--text-tertiary)] ml-2">
                    {row.label}
                    {row.wide ? ` · ${i18nT("settings.wideRange", undefined, "whole range")}` : ""}
                  </span>
                </button>
              ))}
              {/* A /32 in no recognised range is SHOWN, not omitted: the user has
                  the device and legitimately wants it trusted, so the absence of
                  an offer has to be legible rather than a silent hole.
                  See change: warn-unreachable-trusted-networks. */}
              {unofferable.map((iface) => (
                <div
                  key={`unofferable-${iface.address}`}
                  data-testid={`trusted-networks-unofferable-${iface.name}`}
                  className="w-full px-3 py-1.5 text-xs text-left opacity-60"
                >
                  <span className="text-[var(--text-tertiary)]">{iface.label ?? iface.name}</span>
                  <span className="block text-[10px] text-[var(--text-tertiary)]">
                    {i18nT(
                      "settings.noTrustRangeForInterface",
                      { address: iface.address },
                      "No range can be derived for {address} — add an entry manually below.",
                    )}
                  </span>
                </div>
              ))}
            </div>
            </LayerPortal>
          )}
        </div>

        <input
          type="text"
          value={manualEntry}
          onChange={(e) => setManualEntry(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleManualAdd(); } }}
          placeholder={i18nT("common.ipWildcardOrCidr", undefined, "IP, wildcard, or CIDR")}
          className="flex-1 min-w-[160px] bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded px-2 py-1 text-xs font-mono text-[var(--text-primary)]"
          data-testid="trusted-networks-manual-input"
        />
        <button
          onClick={handleManualAdd}
          disabled={!manualEntry.trim()}
          className="text-xs px-2 py-1 rounded bg-[var(--bg-tertiary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          data-testid="trusted-networks-manual-add"
        >
          {t("common.add", undefined, "Add")}
        </button>
      </div>

      {shouldShowLegacyHint(legacyTrustedNetworks) && (
        <p
          className="text-xs text-[var(--text-tertiary)] mt-2"
          data-testid="trusted-networks-legacy-hint"
        >
          {legacyTrustedNetworks.length} {legacyTrustedNetworks.length === 1 ? "entry" : "entries"} from <code>config.json</code> → <code>{i18nT("common.trustednetworks", undefined, "trustedNetworks")}</code>
          {" "}{i18nT("common.areAlsoActiveEditThemDirectly", undefined, "are also active. Edit them directly in that file.")}
        </p>
      )}

      {!pair && !migrationShown && (
        <div role="status" data-testid="trusted-networks-warning" className={callout("warning")}>
          <Icon path={mdiAlertOutline} size={0.7} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            {t("settings.trustedNetworksWarning", undefined, "Anyone on a trusted network has full access to the dashboard without authentication. Only use on private networks you control.")}
          </p>
        </div>
      )}
    </Section>
  );
}
