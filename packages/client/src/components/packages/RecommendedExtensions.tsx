/**
 * Recommended rows for the Browse tab (settings-kit `ItemRow`): `RecommendedRow` is one entry
 * (status mark, scope, companion-plugin mark, one meta line with the weekly downloads, ONE
 * `InstallAction`; Remove in the ⋮ menu); `RecommendedExtensions` is the compact no-query section
 * (6 rows, "Show all N", "Install N suggested", "Install all missing" under Show all).
 *
 * Install / Activate / Remove by state:
 *   activeInPi === true                             → Installed (Remove in ⋮)
 *   activeInPi === false, installed.scope !== null  → Activate (settings-only op)
 *   activeInPi === false, installed.scope === null  → Install
 *
 * See change: rework-addons-browse-tab (D6, D7, D8).
 */

import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import type {
  EnrichedRecommendedExtension,
  RecommendedExtensionStatus,
} from "@blackbelt-technology/pi-dashboard-shared/recommended-extensions.js";
import { sourcesMatch } from "@blackbelt-technology/pi-dashboard-shared/source-matching.js";
import { mdiChevronDown, mdiChevronRight, mdiLoading, mdiPackageVariantClosed, mdiStar } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useCallback, useState } from "react";
import { usePackageOperations } from "../../hooks/usePackageOperations.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { fmtWeekly } from "../../lib/package/browse-entries.js";
import { BTN, ItemRow, Section } from "../settings/kit/index.js";
import { InstallAction, type InstallActionState } from "./InstallAction.js";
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

export function RecommendedRow({
  entry,
  ops,
  weekly,
  type,
}: {
  entry: EnrichedRecommendedExtension;
  ops: Pick<Ops, "statusFor" | "messageFor" | "install" | "remove" | "cancel">;
  weekly?: number;
  /** Search results: the entry's type (`extension` / `dashboard-plugin`); a non-extension type shows as a mark. */
  type?: string;
}) {
  const sourceStatus = ops.statusFor(entry.source);
  const message = ops.messageFor(entry.source);
  const onDisk = entry.installed.scope !== null;
  const showActivate = !entry.activeInPi && onDisk;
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
  const mark = statusMark(entry.status);
  const scopeLabel = scopePillLabel(entry.installed.scope);
  const install = () => ops.install(entry.source, targetScope(entry));

  return (
    <div data-testid={`rec-row-${entry.id}`} data-state={state} data-type={type ?? "extension"}>
      <ItemRow
        icon={mdiPackageVariantClosed}
        title={entry.displayName}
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
            idleLabel={showActivate ? i18nT("common.activate", undefined, "Activate") : undefined}
            buttonTestId={showActivate ? `rec-activate-${entry.id}` : `rec-install-${entry.id}`}
            onInstall={install}
            onCancel={() => void ops.cancel(entry.source)}
          />
        }
        menu={
          entry.activeInPi && state === "done"
            ? [{ label: i18nT("common.remove2", undefined, "Remove"), danger: true, onSelect: () => ops.remove(entry.source, targetScope(entry)) }]
            : undefined
        }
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

interface Props {
  scope: "global" | "local";
  cwd?: string;
  recommended: EnrichedRecommendedExtension[];
  isLoading: boolean;
  error: string | null;
  /**
   * Global Add-ons page: an entry already shown as an installed row (installed at global scope
   * and active) is not repeated. A folder-only install keeps its row.
   * See change: addons-hub-declutter (D4).
   */
  hideGlobalInstalled?: boolean;
  /** Global package sources the hub turned off: such an entry gets no row here (the Installed tab shows it off). */
  hubOffSources?: readonly string[];
  /** Rows before "Show all N" (default 6). */
  limit?: number;
}

export function RecommendedExtensions({
  scope,
  cwd,
  recommended,
  isLoading,
  error,
  hideGlobalInstalled = false,
  hubOffSources = [],
  limit = RECOMMENDED_COMPACT_ROWS,
}: Props) {
  const ops = usePackageOperations(scope, cwd);
  const [showAll, setShowAll] = useState(false);

  const isHubOff = (e: EnrichedRecommendedExtension) => hubOffSources.some((s) => sourcesMatch(s, e.source));
  // Entries that need installing in the user's eyes ("missing").
  const missingEntries = recommended.filter((e) => !e.activeInPi && !isHubOff(e));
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

  // An on-disk-but-inactive global entry has no installed row, so it keeps its Activate row.
  // A row with a queue state (running / done / error) stays until the sticky state clears, so the install finishes visibly.
  const rows = hideGlobalInstalled
    ? recommended.filter((e) => ops.statusFor(e.source) !== "idle" || !(e.installed.scope === "global" && (e.activeInPi || isHubOff(e))))
    : recommended;
  const compact = rows.length > limit;
  const visible = compact && !showAll ? rows.slice(0, limit) : rows;
  const allScheduled =
    missingEntries.length > 0 && missingEntries.every((e) => ["queued", "running"].includes(ops.statusFor(e.source)));
  const suggestedScheduled =
    missingSuggested.length > 0 && missingSuggested.every((e) => ["queued", "running"].includes(ops.statusFor(e.source)));
  // "Install all missing" sits under Show all; a list that fits has no Show all, so it shows there too.
  const showInstallAll = (!compact || showAll) && missingEntries.length > 0;

  return (
    <Section
      title={i18nT("common.recommendedForThisDashboard", undefined, "Recommended for this dashboard")}
      testId="rec-section"
      actions={
        missingSuggested.length > 0 ? (
          <span className="flex items-center gap-2 text-[12px] text-[var(--text-secondary)]">
            <span className="max-sm:hidden">
              {i18nT("packages.suggestedMissing", { count: missingSuggested.length }, `${missingSuggested.length} suggested missing`)}
            </span>
            <button
              type="button"
              className={`${BTN} whitespace-nowrap disabled:opacity-50`}
              disabled={suggestedScheduled}
              onClick={() => installEntries(missingSuggested)}
              data-testid="rec-install-suggested"
            >
              {i18nT("packages.installSuggested", { count: missingSuggested.length }, `Install ${missingSuggested.length} suggested`)}
            </button>
          </span>
        ) : undefined
      }
    >
      {visible.length === 0 && (
        <p className="text-[13px] text-[var(--text-secondary)]" data-testid="rec-all-installed">
          {i18nT("packages.allRecommendedInstalled", undefined, "All recommended add-ons are installed.")}
        </p>
      )}
      {visible.map((entry) => (
        <RecommendedRow key={entry.id} entry={entry} ops={ops} />
      ))}
      {compact && (
        <button
          type="button"
          onClick={() => setShowAll(!showAll)}
          aria-expanded={showAll}
          className="focus-ring flex min-h-[36px] items-center gap-1 text-[13px] font-semibold text-[var(--accent-text)]"
          data-testid="rec-show-all"
        >
          <Icon path={showAll ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden />
          {showAll
            ? i18nT("packages.showFewer", undefined, "Show fewer")
            : i18nT("packages.showAllN", { count: rows.length }, `Show all ${rows.length}`)}
        </button>
      )}
      {showInstallAll && (
        <div>
          <button
            type="button"
            className={`${BTN} whitespace-nowrap disabled:opacity-50`}
            disabled={allScheduled}
            onClick={() => installEntries(missingEntries)}
            data-testid="rec-install-all-missing"
          >
            {i18nT("packages.installAllMissing", undefined, "Install all missing")}
            {!allScheduled && <span className="text-[12px] opacity-80">({missingEntries.length})</span>}
          </button>
        </div>
      )}
    </Section>
  );
}
