// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import type { TrustMode } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { useEffect, useState } from "react";
import { type BlockEvent, getBlockEvents } from "../../lib/gateway/gateway-api.js";
import { suggestTrustEntries } from "../../lib/gateway/gateway-config-ops.js";
import { t as i18nT, useI18n } from "../../lib/i18n/i18n.js";
import { canRequestAccess, PairRefusedPeer } from "./NetworkTrustParts.js";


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
            className="flex flex-wrap items-center gap-2 rounded border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-2.5 py-1.5"
            data-testid={`block-event-${ev.ip}`}
          >
            <span className="flex-1 text-xs text-[var(--text-secondary)]">
              <b className="font-mono text-[var(--severity-warning-fg)]">{ev.ip}</b> {i18nT("settings.ipRefusedNotTrusted", undefined, "refused — not trusted")}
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
                    ? "border-[var(--severity-warning-border)] text-[var(--severity-warning-fg)] hover:bg-[var(--severity-warning-bg)]"
                    : "border-[var(--severity-success-border)] bg-[var(--severity-success-bg)] text-[var(--severity-success-fg)]"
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
      className="mb-2 rounded border border-[var(--warn-border)] bg-[var(--warn-bg)] px-2.5 py-2"
    >
      <p className="text-xs text-[var(--warn-body)]">
        {t(
          "settings.unreachableTrustedNetworks",
          { host: pendingBindHost, entries: unreachable.join(", ") },
          `This dashboard listens on {host}, so devices in {entries} cannot reach it — these entries have no effect.`,
        )}
      </p>
      {shadowed && (
        <p className="mt-1.5 text-[11px] text-[var(--warn-body)]" data-testid="unreachable-advisory-shadowed">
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
            className="rounded border border-[var(--warn-border)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warn-fg)] hover:bg-[var(--warn-bg)] cursor-pointer"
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
