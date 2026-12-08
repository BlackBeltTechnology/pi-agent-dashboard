/**
 * FolderKbSection — `sidebar-folder-section` slot claim.
 *
 * Sibling of the Goals / Automations folder rows: shows the folder's KB entry
 * count in one of five states derived from the KB stats (design §5). The `→`
 * opens the per-folder KB settings page. Plugin-local navigation via wouter;
 * no core/shell edit.
 *
 * The pill is STATE-ONLY. The former three state-variant controls (`retry` /
 * `index now` / `reindex`) fold into ONE declarative `MAINTENANCE` item in the
 * folder actions menu, whose label, badge and disabled state vary by KB state.
 * It stays distinct from the menu's plain refresh — rebuilding an index is not
 * refetching a view — and carries its own glyph for the same reason. The
 * worktree-card placement has no folder actions menu, so it registers nothing.
 * See change: move-slot-actions-to-menu.
 *
 * Because that placement has no menu, the CARD placement instead renders ONE
 * compact reindex control as a SIBLING of the pill — outside the pill's
 * `role="button"` root, so no interactive element nests inside it and the pill's
 * Enter/Space handler can never swallow the control's activation. Its accessible
 * name varies with the KB state exactly like the menu item (Retry / Index now /
 * Reindex now) and lives on a wrapping `span`'s `title` as well, because a
 * disabled button swallows the mouse events a tooltip needs. The sidebar
 * placement renders no such sibling — its actions stay in the folder menu.
 * See change: fix-kb-card-refresh-and-shared-stats.
 *
 * State derivation is ORDERED — `error` (failed job) wins over `not-indexed`
 * (chunks:0, never run), so a failed first index shows `Retry`, not
 * `Index now`. `indexing` outranks the count states.
 *
 * The `KB ·` label opens the per-folder settings page in EVERY state (via the
 * `→`) — including `not-indexed` / `error` — so a fresh worktree can always
 * reach Create-config / Copy-from-parent to define `sources[]`; without that
 * path `Index now` over empty sources is a perpetual no-op. See change:
 * add-kb-folder-slot.
 *
 * Colour: every state word is `--text-secondary` with an icon (never an identity
 * teal or a palette class); "index failed" and the stale marker are severity pills; the
 * card control uses the secondary-button colours. SlotPill's own accent glyph
 * classes are the only palette classes (shared; follow-up).
 * See change: retro-ux-plugin-settings-forms.
 *
 * Overflow (fix-slot-pill-legend-and-stale-overflow): the stale marker is a compact
 * MDI alert icon + bare count (`shrink-0`; full "N stale" in an `sr-only` span + `title`).
 * Numbers (`shrink-0 tabular-nums`) never truncate; unit words and state/error text
 * sit in inner `min-w-0 truncate` spans. The sidebar root is `min-w-0` (grid item) and
 * `folder-kb-count` has no `overflow-hidden`, so nothing clips the marker.
 *
 * Cwd refusal / folder presence (design D3–D6, D11). Full precedence:
 * `denied` (sub-state `pinning`) > `missing` > `error` > `indexing` (pending or
 * polled) > `loading` > `no-sources` > `not-indexed` > `stale` > `populated`.
 * `denied` offers ONE action, **Pin folder** (`pin_directory` WS verb, only
 * while connected); while denied a `PinnedDirsWatcher` child refetches on ANY
 * `pinned_dirs_updated` (no path matching — a still-refused refetch is
 * self-correcting). `missing` offers a disabled action. Zero configured sources
 * overrides the action with **Configure sources** (opens settings) — never a
 * dead `Index now` / `Retry` that can only 409.
 * See change: kb-denied-folder-pin-state.
 */

import { SlotPill, useFolderMenuItem, usePluginMessage, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { FolderDescriptor, SlotPlacement } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { mdiAlertOutline, mdiDatabaseOutline, mdiInformationOutline, mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useMemo } from "react";
import { useLocation } from "wouter";
import type { KbStats } from "../shared/kb-plugin-types.js";
import { kbSettingsUrl } from "./kb-api.js";
import { type KbSectionState, useKbAction } from "./useKbAction.js";
import { useKbResolve } from "./useKbResolve.js";

type SectionState = KbSectionState;
type T = ReturnType<typeof useT>;

/** State word + icon in `--text-secondary` (informational; never a palette class). */
function StateWord({ spin, children }: { spin?: boolean; children: React.ReactNode }): React.ReactElement {
  return (
    <span className="inline-flex items-center gap-1 min-w-0 whitespace-nowrap text-[11px] font-semibold text-[var(--text-secondary)]">
      <Icon path={spin ? mdiLoading : mdiInformationOutline} size={0.5} className={`shrink-0${spin ? " animate-spin" : ""}`} aria-hidden="true" />
      <span className="min-w-0 truncate">{children}</span>
    </span>
  );
}

const PILL = "inline-flex items-center min-w-0 whitespace-nowrap rounded-full border px-1.5 py-px text-[11px] font-semibold";
const UNIT = "text-[11px] font-semibold text-[var(--text-secondary)]";

/** Single-span pill labels. Denied / pinning / missing / no-sources / not-indexed are
 *  informational state words; only "index failed" is a severity pill (design D6). */
const SIMPLE_LABEL: Partial<Record<SectionState, { render: (t: T) => string; spin?: boolean }>> = {
  denied: { render: (t) => t("labelNotAllowedShort", undefined, "not allowed") },
  pinning: { render: (t) => t("labelPinningShort", undefined, "pinning\u2026"), spin: true },
  missing: { render: (t) => t("labelFolderMissingShort", undefined, "folder missing") },
  "no-sources": { render: (t) => t("labelNoSourcesShort", undefined, "no sources") },
  "not-indexed": { render: (t) => t("labelNotIndexedShort", undefined, "not indexed") },
};

function KbCount({ state, stats, t, placement }: { state: SectionState; stats: KbStats | null; t: T; placement: SlotPlacement }): React.ReactElement {
  if (state === "error") {
    return (
      <span className={`${PILL} border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)]`}>
        <span className="min-w-0 truncate">{t("labelIndexFailedShort", undefined, "index failed")}</span>
      </span>
    );
  }
  const simple = SIMPLE_LABEL[state];
  if (simple) return <StateWord spin={simple.spin}>{simple.render(t)}</StateWord>;
  const files = stats?.files ?? 0;
  if (state === "indexing") {
    return (
      <>
        <StateWord spin>{t("labelIndexingShort", undefined, "indexing…")}</StateWord>
        <span className={`inline-flex items-baseline gap-1 min-w-0 ${UNIT}`}>
          <span className="shrink-0 tabular-nums">{files.toLocaleString()}</span>
          <span className="min-w-0 truncate">{t("labelFiles", undefined, "files")}</span>
        </span>
      </>
    );
  }
  const staleCount = stats?.staleCount ?? 0;
  const staleLabel = t("labelStale", { count: staleCount }, `${staleCount} stale`);
  return (
    <>
      <span data-testid="folder-kb-chunks" className="shrink-0 tabular-nums">{(stats?.chunks ?? 0).toLocaleString()}</span>
      <span className={`min-w-0 truncate ${UNIT}`}>{t("labelChunks", undefined, "chunks")}</span>
      {state === "stale" && placement === "card" && <span className="sr-only">{staleLabel}</span>}
      {state === "stale" && placement !== "card" && (
        <span
          className={`${PILL} shrink-0 gap-0.5 border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]`}
          data-testid="folder-kb-stale"
          title={staleLabel}
        >
          <Icon path={mdiAlertOutline} size={0.5} aria-hidden="true" />
          <span aria-hidden="true">{staleCount}</span>
          <span className="sr-only">{staleLabel}</span>
        </span>
      )}
    </>
  );
}

/** The pill is ALWAYS the settings link; state drives its tooltip. The denied
 *  tooltip is localized — the server's constant English `reason` is never shown. */
function pillTitle(state: SectionState, stats: KbStats | null, clientError: string | null, t: T): string {
  if (state === "denied" || state === "pinning") return t("titleDenied", undefined, "Folder not admitted — pin it to enable the knowledge base");
  if (state === "missing") return t("folderMissingAction", undefined, "Folder missing");
  if (state === "error") return clientError ?? stats?.lastError ?? t("titleErrorFallback", undefined, "Reindex failed — open KB settings");
  if (state === "not-indexed" || state === "no-sources") return t("titleNotIndexed", undefined, "Not indexed — open KB settings to define sources");
  const files = stats?.files ?? 0;
  const chunks = stats?.chunks ?? 0;
  const count = t("countTip", { files, chunks }, `${files} files · ${chunks} chunks`);
  const staleCount = stats?.staleCount ?? 0;
  const tip = staleCount > 0 ? `${count} · ${t("labelStale", { count: staleCount }, `${staleCount} stale`)}` : count;
  return t("titlePopulated", { tip }, `${tip} — open KB settings`);
}

/** Card-only `kb-stale-resolve` sibling: the stale count as its own button (design D3). Mounted only for the
 *  card placement in the KB `stale` state (or populated while a resolver runs). */
const STALE_BTN =
  "focus-ring shrink-0 inline-flex items-center justify-center gap-0.5 h-11 min-w-11 sm:h-8 sm:min-w-8 px-1.5 rounded-md border text-[12px] font-semibold tabular-nums border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-70 cursor-pointer";

function CardStaleButton({ cwd, stats, t }: { cwd: string; stats: KbStats | null; t: T }): React.ReactElement {
  const { running, starting, activate, dialog } = useKbResolve(cwd, stats);
  const count = stats?.staleCount ?? 0;
  const label = starting
    ? t("resolveStartingLabel", undefined, "Starting…")
    : running
      ? t("resolvingOpenSession", undefined, "Resolving stale rows - open the session")
      : t("resolveCount", { count }, `Resolve ${count} stale rows`);
  return (
    <>
      <span title={label} className="shrink-0 flex items-center">
        <button
          type="button"
          data-testid="kb-stale-resolve"
          aria-label={label}
          disabled={starting}
          onClick={(e) => {
            e.stopPropagation();
            activate();
          }}
          className={STALE_BTN}
        >
          <Icon path={running ? mdiLoading : mdiAlertOutline} size={0.55} aria-hidden="true" className={running ? "motion-safe:animate-spin" : undefined} />
          <span aria-hidden="true">{count}</span>
        </button>
      </span>
      {dialog}
    </>
  );
}

/** Mounted ONLY while denied, so admitted folders attach no `ws` listener
 *  (`usePluginMessage` parses every frame). See change: kb-denied-folder-pin-state (D5). */
function PinnedDirsWatcher({ onUpdate }: { onUpdate: () => void }): null {
  usePluginMessage("pinned_dirs_updated", onUpdate);
  return null;
}

export function FolderKbSection({ folder, placement = "sidebar" }: { folder: FolderDescriptor; placement?: SlotPlacement }): React.ReactElement | null {
  const t = useT();
  const cwd = folder?.cwd;
  const [, navigate] = useLocation();
  // ONE action for every state (menu item in the sidebar, sibling control on the card).
  const action = useKbAction(cwd);
  const { stats, state, clientError, kind, refetch, label: actionLabel, disabled: actionDisabled, icon: actionIcon, offline: offlinePin, run: runAction } = action;

  // The worktree-card placement is scoped to the worktree cwd, which has no
  // folder actions menu — registering there would strand items in a scope with
  // nothing to render them.
  const menuScope = placement === "card" ? null : cwd;
  useFolderMenuItem(
    menuScope,
    useMemo(
      () => ({
        id: "kb-reindex",
        group: "maintenance" as const,
        label: actionLabel,
        icon: actionIcon,
        badge: action.badge,
        disabled: actionDisabled,
        tone: action.tone,
        // The Knowledge base page renders this same action, so Folder settings omits it from its generic
        // maintenance block. See change: redesign-kb-folder-page-and-stale-resolver (D9).
        homePage: true,
        onSelect: runAction,
      }),
      [actionLabel, actionIcon, action.badge, actionDisabled, action.tone, runAction],
    ),
  );

  // The stale count is its own card button in the KB `stale` state, or while a resolver runs (count may be 0
  // mid-run). Never in denied / missing / error / indexing, even with retained stats.
  const showStale = placement === "card" && (state === "stale" || (state === "populated" && stats?.resolver?.running === true));

  if (!cwd) return null;

  return (
    <div
      data-testid="folder-kb-section"
      data-state={state}
      onClick={(e) => e.stopPropagation()}
      className={placement === "card" ? "flex items-center gap-1.5 min-w-0 [&>[role=button]]:flex-1 [&>[role=button]]:min-w-0" : "min-w-0"}
    >
      <SlotPill
        surface={placement === "card" ? "flat" : "raised"}
        glyph={mdiDatabaseOutline}
        accent={state === "error" ? "red" : "cyan"}
        label={t("labelKbShort", undefined, "Knowledge base")}
        activateTestId="folder-kb-open-settings"
        activateTitle={pillTitle(state, stats, clientError, t)}
        onActivate={() => navigate(kbSettingsUrl(cwd))}
      >
        <span data-testid="folder-kb-count" className="flex items-baseline gap-1.5 min-w-0">
          <KbCount state={state} stats={stats} t={t} placement={placement} />
        </span>
      </SlotPill>
      {kind === "pin" && <PinnedDirsWatcher onUpdate={refetch} />}
      {showStale && <CardStaleButton cwd={cwd} stats={stats} t={t} />}
      {placement === "card" && (
        // Wrapper carries the tooltip: a disabled <button> swallows mouse
        // events, so a `title` on the button itself vanishes exactly in the
        // `indexing` window where the label matters most.
        <span title={offlinePin ? t("pinOffline", undefined, "Pin folder — offline") : actionLabel} className="shrink-0 flex items-center">
          <button
            type="button"
            data-testid="folder-kb-card-reindex"
            aria-label={actionLabel}
            disabled={actionDisabled}
            onClick={(e) => {
              e.stopPropagation();
              runAction();
            }}
            className="focus-ring shrink-0 h-11 w-11 sm:h-8 sm:w-8 rounded-md flex items-center justify-center border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <Icon path={actionIcon} size={0.7} />
          </button>
        </span>
      )}
    </div>
  );
}
