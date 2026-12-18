/**
 * Recommended rows for the Browse tab (settings-kit `ItemRow`): `RecommendedRow` is one entry
 * (status mark, scope, companion-plugin mark, one meta line with the weekly downloads, ONE
 * `InstallAction`; Remove in the ⋮ menu); `RecommendedExtensions` is the compact no-query section
 * (6 rows, "Show all N", one header `[Install ▾]` menu: "Install suggested N" / "Install all missing N").
 *
 * Install / Activate / Remove by state:
 *   activeInPi === true                             → Installed (Remove in ⋮)
 *   activeInPi === false, installed.scope !== null  → Activate (settings-only op)
 *   activeInPi === false, installed.scope === null  → Install
 *
 * See change: rework-addons-browse-tab (D6, D7, D8).
 * See change: fix-addons-browse-schema-drift (Install menu, neutral Show all).
 */

import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import type {
  EnrichedRecommendedExtension,
  RecommendedExtensionStatus,
} from "@blackbelt-technology/pi-dashboard-shared/recommended-extensions.js";
import { mdiChevronDown, mdiChevronRight, mdiLoading, mdiPackageVariantClosed, mdiStar } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type KeyboardEvent, useCallback, useEffect, useId, useRef, useState } from "react";
import { usePackageOperations } from "../../hooks/usePackageOperations.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { fmtWeekly } from "../../lib/package/browse-entries.js";
import { isInstalledOnSurface } from "../../lib/package/installed-list-helpers.js";
import { packageQueue } from "../../lib/package/package-queue.js";
import { BTN, ItemRow, Section } from "../settings/kit/index.js";
import { InstallAction, type InstallActionState } from "./InstallAction.js";
import type { DetailsAction } from "./PackageDetailsDialog.js";
import { PartChip } from "./PartChip.js";

/** Rows shown before "Show all N". */
const RECOMMENDED_COMPACT_ROWS = 6;

type Ops = ReturnType<typeof usePackageOperations>;

function statusMark(status: RecommendedExtensionStatus): { tone: "error" | "warning" | "neutral"; label: string } {
  switch (status) {
    case "required":
      return { tone: "error", label: i18nT("packages.statusRequired", undefined, "Required") };
    case "strongly-suggested":
      return { tone: "warning", label: i18nT("packages.statusSuggested", undefined, "Suggested") };
    default:
      return { tone: "neutral", label: i18nT("packages.statusRecommended", undefined, "Recommended") };
  }
}

function scopePillLabel(scope: "global" | "local" | null): string | null {
  if (scope === "global") return i18nT("packages.scopeGlobal", undefined, "Global");
  if (scope === "local") return i18nT("packages.scopeLocal", undefined, "Local");
  return null;
}

const targetScope = (entry: EnrichedRecommendedExtension) =>
  entry.installed.scope === "global" || entry.installed.scope === "local" ? entry.installed.scope : undefined;

/**
 * A recommended row's install control: state, labels and its own closures. Shared by the row and the
 * package details form opened from it, so both always show the same control.
 * See change: addons-package-details-dialog (design D4).
 */
export function recommendedAction(
  entry: EnrichedRecommendedExtension,
  ops: Pick<Ops, "statusFor" | "messageFor" | "install" | "remove" | "cancel">,
): DetailsAction {
  const sourceStatus = ops.statusFor(entry.source);
  const showActivate = !entry.activeInPi && entry.installed.scope !== null;
  const state: InstallActionState =
    sourceStatus === "queued"
      ? "queued"
      : sourceStatus === "running"
        ? "running"
        : sourceStatus === "error"
          ? "error"
          : entry.activeInPi || sourceStatus === "success"
            ? "done"
            : "idle";
  return {
    state,
    progress: ops.messageFor(entry.source),
    idleLabel: showActivate ? i18nT("common.activate", undefined, "Activate") : undefined,
    // A failed Remove retries the removal, not an install.
    onInstall:
      sourceStatus === "error" && packageQueue.getSourceOp(entry.source)?.action === "remove"
        ? () => ops.remove(entry.source, targetScope(entry))
        : () => ops.install(entry.source, targetScope(entry)),
    onCancel: () => void ops.cancel(entry.source),
    onRemove: entry.activeInPi && state === "done" ? () => ops.remove(entry.source, targetScope(entry)) : undefined,
  };
}

export function RecommendedRow({
  entry,
  ops,
  weekly,
  type,
  onOpenDetails,
}: {
  entry: EnrichedRecommendedExtension;
  ops: Pick<Ops, "statusFor" | "messageFor" | "install" | "remove" | "cancel">;
  weekly?: number;
  /** Search results: the entry's type (`extension` / `dashboard-plugin`); a non-extension type shows as a mark. */
  type?: string;
  /** Opens the package details form (a click anywhere on the row line, or Enter on the title). */
  onOpenDetails?: () => void;
}) {
  const act = recommendedAction(entry, ops);
  const { state } = act;
  const message = act.progress;
  const showActivate = act.idleLabel !== undefined;
  const mark = statusMark(entry.status);
  const scopeLabel = scopePillLabel(entry.installed.scope);

  return (
    <div data-testid={`rec-row-${entry.id}`} data-state={state} data-type={type ?? "extension"}>
      <ItemRow
        icon={mdiPackageVariantClosed}
        title={entry.displayName}
        onOpen={onOpenDetails}
        status={
          <>
            {type && type !== "extension" && <SettingsStatusPill tone="info" icon={null}>{type}</SettingsStatusPill>}
            {!entry.activeInPi && (
              <SettingsStatusPill tone={mark.tone} icon={entry.status === "optional" ? mdiStar : undefined}>{mark.label}</SettingsStatusPill>
            )}
            {scopeLabel && <SettingsStatusPill tone="neutral" icon={null}>{scopeLabel}</SettingsStatusPill>}
            {entry.dashboardPlugin && (
              <span data-testid={`recommended-companion-plugin-${entry.id}`}>
                <SettingsStatusPill tone={entry.dashboardPluginInstalled ? "success" : "neutral"} icon={null}>
                  {i18nT("packages.companionPlugin", { id: entry.dashboardPlugin }, `+plugin: ${entry.dashboardPlugin}`)}
                </SettingsStatusPill>
              </span>
            )}
          </>
        }
        meta={
          state === "error" && message ? (
            <span className="text-[var(--severity-error-fg)]">{message}</span>
          ) : (
            <>
              {entry.description}
              {weekly != null && <span className="text-[var(--text-muted)]"> · {fmtWeekly(weekly)}</span>}
            </>
          )
        }
        action={
          <InstallAction
            state={state}
            name={entry.displayName}
            progress={message}
            idleLabel={act.idleLabel}
            buttonTestId={showActivate ? `rec-activate-${entry.id}` : `rec-install-${entry.id}`}
            onInstall={act.onInstall}
            onCancel={act.onCancel}
          />
        }
        menu={act.onRemove ? [{ label: i18nT("common.remove2", undefined, "Remove"), danger: true, onSelect: act.onRemove }] : undefined}
      />
      {((entry.skillsRegistered && entry.skillsRegistered.length > 0) || entry.requirements) && (
        <div className="flex flex-wrap gap-1 pl-8 pt-1">
          {entry.skillsRegistered && entry.skillsRegistered.length > 0 && (
            <span className="flex flex-wrap gap-1" data-testid={`recommended-skills-${entry.id}`}>
              {entry.skillsRegistered.map((s) => (
                <PartChip key={s} kind="skills" testId={`part-chip-skills-${s}`}>
                  skill: {s}
                </PartChip>
              ))}
            </span>
          )}
          {entry.requirements && (
            <span className="flex flex-wrap gap-1" data-testid={`recommended-requires-${entry.id}`}>
              {[...entry.requirements.piExtensions, ...entry.requirements.binaries, ...entry.requirements.services].map((r) => (
                <SettingsStatusPill key={r.name} tone={r.satisfied ? "success" : "warning"} icon={null}>
                  {r.name}
                </SettingsStatusPill>
              ))}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

interface BulkItem {
  which: "suggested" | "all-missing";
  label: string;
  /** Missing entries the item covers; none → disabled ("None missing"). */
  entries: readonly unknown[];
  /** Every covered entry is queued or running → disabled ("Already queued"). */
  scheduled: boolean;
  onSelect: () => void;
}

const MENU_ITEM =
  "focus-ring flex w-full items-center gap-2 min-h-[36px] max-sm:min-h-[44px] px-3 text-left text-sm text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

/**
 * Header `[Install ▾]` menu (ui-contract menu recipe, WAI-ARIA menu button). Opening focuses the first item;
 * ArrowUp/ArrowDown cycle items; Esc or a selection closes it and refocuses the trigger; an outside press closes it.
 */
function BulkInstallMenu({ items }: { items: BulkItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLSpanElement>(null);
  const reasonId = useId();
  const menuItems = () => [...(menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  const onMenuKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const all = menuItems();
    const i = all.indexOf(document.activeElement as HTMLElement);
    all[(i + (e.key === "ArrowDown" ? 1 : -1) + all.length) % all.length]?.focus();
  };
  useEffect(() => {
    if (open) menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const label = i18nT("packages.installMenu", undefined, "Install");
  return (
    <span ref={ref} className="relative inline-flex">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`${BTN} whitespace-nowrap`}
        data-testid="rec-bulk-install"
      >
        {label}
        <Icon path={mdiChevronDown} size={0.6} aria-hidden />
      </button>
      {open && (
        <span
          ref={menuRef}
          role="menu"
          aria-label={label}
          onKeyDown={onMenuKeyDown}
          data-testid="rec-bulk-install-menu"
          className="absolute right-0 top-full z-40 mt-1 flex min-w-[220px] max-w-[320px] flex-col overflow-y-auto rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] py-1 shadow-lg"
        >
          {items.map((it) => {
            const disabled = it.entries.length === 0 || it.scheduled;
            const emphasis = it.which === "suggested" && !disabled;
            return (
              <span key={it.which} className="flex flex-col">
                <button
                  type="button"
                  role="menuitem"
                  aria-disabled={disabled || undefined}
                  aria-describedby={disabled ? `${reasonId}-${it.which}` : undefined}
                  onClick={() => {
                    if (disabled) return;
                    close();
                    it.onSelect();
                  }}
                  className={`${MENU_ITEM} ${emphasis ? "font-semibold bg-[var(--accent-soft)]" : ""} ${disabled ? "cursor-default text-[var(--text-secondary)]" : ""}`}
                  data-testid={`rec-bulk-install-${it.which}`}
                >
                  {it.label}
                  <span className="ml-auto text-xs font-normal text-[var(--text-secondary)]">{it.entries.length}</span>
                </button>
                {disabled && (
                  <span id={`${reasonId}-${it.which}`} className="px-3 pb-1 text-xs text-[var(--text-secondary)]">
                    {it.entries.length === 0
                      ? i18nT("packages.installNoneMissingReason", undefined, "None missing")
                      : i18nT("packages.installQueuedReason", undefined, "Already queued")}
                  </span>
                )}
              </span>
            );
          })}
        </span>
      )}
    </span>
  );
}

interface Props {
  scope: "global" | "local";
  cwd?: string;
  recommended: EnrichedRecommendedExtension[];
  isLoading: boolean;
  error: string | null;
  /** Visible installed rows of the surface: an entry they cover (or a global server install) is not listed. See change: addons-browse-hide-installed. */
  installedRows?: readonly { source: string; packageName?: string }[];
  /** Rows before "Show all N" (default 6). */
  limit?: number;
  /** A row's click / title button opens the package details form. See change: addons-package-details-dialog. */
  onOpenDetails?: (entry: EnrichedRecommendedExtension) => void;
}

export function RecommendedExtensions({
  scope,
  cwd,
  recommended,
  isLoading,
  error,
  installedRows = [],
  limit = RECOMMENDED_COMPACT_ROWS,
  onOpenDetails,
}: Props) {
  const ops = usePackageOperations(scope, cwd);
  const [showAll, setShowAll] = useState(false);

  const isInstalled = (e: EnrichedRecommendedExtension) => isInstalledOnSurface({ source: e.source, rec: e }, installedRows);
  // Entries that need installing in the user's eyes ("missing").
  const missingEntries = recommended.filter((e) => !e.activeInPi && !isInstalled(e));
  const missingSuggested = missingEntries.filter((e) => e.status === "required" || e.status === "strongly-suggested");

  const installEntries = useCallback(
    (entries: EnrichedRecommendedExtension[]) => {
      for (const entry of entries) ops.install(entry.source, targetScope(entry));
    },
    [ops],
  );

  if (isLoading && recommended.length === 0) {
    return (
      <div className="mb-4 flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
        <Icon path={mdiLoading} size={0.8} spin className="inline" />
        {i18nT("packages.loadingRecommendedExtensions", undefined, "Loading recommended extensions…")}
      </div>
    );
  }
  if (error && recommended.length === 0) {
    return (
      <div className="mb-4 text-[13px] text-[var(--severity-error-fg)]" role="alert">
        {i18nT("packages.failedToLoadRecommendedExtensions", undefined, "Failed to load recommended extensions:")} {error}
      </div>
    );
  }
  if (recommended.length === 0) return null;

  // A row mid-install (queued / running / success) stays until its queue state clears; an error does not.
  const rows = recommended.filter((e) => ["queued", "running", "success"].includes(ops.statusFor(e.source)) || !isInstalled(e));
  const compact = rows.length > limit;
  const visible = compact && !showAll ? rows.slice(0, limit) : rows;
  const scheduled = (entries: EnrichedRecommendedExtension[]) =>
    entries.length > 0 && entries.every((e) => ["queued", "running"].includes(ops.statusFor(e.source)));

  return (
    <Section
      title={i18nT("common.recommendedForThisDashboard", undefined, "Recommended for this dashboard")}
      testId="rec-section"
      actions={
        missingEntries.length > 0 ? (
          <BulkInstallMenu
            items={[
              {
                which: "suggested",
                label: i18nT("packages.installSuggestedItem", undefined, "Install suggested"),
                entries: missingSuggested,
                scheduled: scheduled(missingSuggested),
                onSelect: () => installEntries(missingSuggested),
              },
              {
                which: "all-missing",
                label: i18nT("packages.installAllMissing", undefined, "Install all missing"),
                entries: missingEntries,
                scheduled: scheduled(missingEntries),
                onSelect: () => installEntries(missingEntries),
              },
            ]}
          />
        ) : undefined
      }
    >
      {visible.length === 0 && (
        <p className="text-[13px] text-[var(--text-secondary)]" data-testid="rec-all-installed">
          {i18nT("packages.allRecommendedInstalled", undefined, "All recommended add-ons are installed.")}
        </p>
      )}
      {visible.map((entry) => (
        <RecommendedRow key={entry.id} entry={entry} ops={ops} onOpenDetails={onOpenDetails ? () => onOpenDetails(entry) : undefined} />
      ))}
      {compact && (
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          aria-expanded={showAll}
          className="focus-ring flex min-h-[36px] items-center gap-2 text-[13px] font-semibold text-[var(--text-primary)]"
          data-testid="rec-show-all"
        >
          <Icon path={showAll ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden className="text-[var(--text-secondary)]" />
          {showAll
            ? i18nT("packages.showFewer", undefined, "Show fewer")
            : i18nT("packages.showAllN", { count: rows.length }, `Show all ${rows.length}`)}
        </button>
      )}
    </Section>
  );
}
