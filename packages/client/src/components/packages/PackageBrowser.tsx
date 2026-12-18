/**
 * Browse surface (accepted variant A): a pinned search box over recommended AND npm packages, type
 * chips (All + 5), then either the merged results or the no-query view (compact Recommended +
 * Popular on npm). The queue line lives in the Add-ons strip, not here; the
 * URL install is a folded `<form>` at the bottom, in the kit `Advanced` disclosure. Built from the settings kit.
 *
 * A row's line (or its title button) opens the package details form, which this surface owns so the
 * form follows the row live (queue / install / Remove).
 *
 * See changes: rework-addons-browse-tab (D5-D9), addons-queue-strip-and-result-banners (D8),
 * addons-package-details-dialog (D4).
 */

import type { EnrichedRecommendedExtension } from "@blackbelt-technology/pi-dashboard-shared/recommended-extensions.js";
import type { NpmPackageResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { mdiLoading, mdiPackageVariantClosed } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInstalledPackages } from "../../hooks/useInstalledPackages.js";
import { usePackageOperations } from "../../hooks/usePackageOperations.js";
import { usePackageSearch } from "../../hooks/usePackageSearch.js";
import { useRecommendedExtensions } from "../../hooks/useRecommendedExtensions.js";
import { t as i18nT, useI18n } from "../../lib/i18n/i18n.js";
import { BROWSE_TYPES, mergeBrowse } from "../../lib/package/browse-entries.js";
import { ADDONS_NPM_SEARCH_EVENT, isInstalledOnSurface, visibleInstalledRows } from "../../lib/package/installed-list-helpers.js";
import { classifySource } from "../../lib/package/package-classifier.js";
import type { DetailsInput } from "../../lib/package/package-details.js";
import { packageQueue } from "../../lib/package/package-queue.js";
import { Advanced, BTN, CONTROL, Section } from "../settings/kit/index.js";
import { AddonsSearchInput } from "./AddonsSearchInput.js";
import { npmCardState, PackageCard } from "./PackageCard.js";
import { type DetailsAction, PackageDetailsDialog } from "./PackageDetailsDialog.js";
import { PackageInstallConfirmDialog } from "./PackageInstallConfirmDialog.js";
import { PackageRow } from "./PackageRow.js";
import { RecommendedExtensions, RecommendedRow, recommendedAction } from "./RecommendedExtensions.js";

/** Popular-on-npm rows in the no-query view. */
const POPULAR_ROWS = 8;
/** Results shown for a query. */
const RESULT_ROWS = 30;

interface PackageBrowserProps {
  scope: "global" | "local";
  cwd?: string;
  /**
   * A parent that owns the confirm dialog gets the source (and the npm hit, if any). For the URL form
   * it also gets `onConfirmed`: call it after the user confirms, and the field clears then (never before).
   */
  onConfirmInstall?: (source: string, pkg?: NpmPackageResult, opts?: { onConfirmed: () => void }) => void;
  /**
   * Render the "Installed Packages" section above search. Defaults to `true` for the workspace
   * surface (Pi Resources → Packages tab); Settings → Packages passes `false` because
   * `UnifiedPackagesSection` already is the manage surface. See change: unify-workspace-package-management.
   */
  showInstalledSection?: boolean;
}

const TYPE_LABEL: Record<string, () => string> = {
  extension: () => i18nT("packages.type.extensions", undefined, "Extensions"),
  skill: () => i18nT("packages.type.skills", undefined, "Skills"),
  theme: () => i18nT("packages.type.themes", undefined, "Themes"),
  prompt: () => i18nT("packages.type.prompts", undefined, "Prompts"),
  "dashboard-plugin": () => i18nT("packages.type.dashboardPlugins", undefined, "Dashboard plugins"),
};

export function PackageBrowser({
  scope,
  cwd,
  onConfirmInstall,
  showInstalledSection = true,
}: PackageBrowserProps) {
  const { t } = useI18n();
  const search = usePackageSearch();
  const rec = useRecommendedExtensions();
  const installedOwn = useInstalledPackages(scope, cwd);
  // Also fetch the other scope to show cross-scope badges
  const otherScope = scope === "global" ? "local" : "global";
  // The global surface lists global rows only; a folder surface also counts the global rows.
  // See change: addons-browse-hide-installed.
  const installedOther = useInstalledPackages(otherScope, scope === "local" ? cwd : undefined, scope === "local" && !!cwd);
  const operations = usePackageOperations(scope, cwd, installedOwn.refresh);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const { setQuery: setSearchQuery, setTypeFilter: setSearchType } = search;
  const [type, setTypeState] = useState<string>("");
  const setType = useCallback(
    (next: string) => {
      setTypeState(next);
      setSearchType(next || null);
    },
    [setSearchType],
  );

  // The Add-ons installed filter hands an unmatched query over to the npm search.
  // See change: addons-hub-declutter.
  useEffect(() => {
    const onHandoff = (e: Event) => {
      const query = (e as CustomEvent<{ query?: string }>).detail?.query;
      if (typeof query !== "string") return;
      setSearchQuery(query);
      searchInputRef.current?.scrollIntoView?.({ block: "center" });
      searchInputRef.current?.focus();
    };
    window.addEventListener(ADDONS_NPM_SEARCH_EVENT, onHandoff);
    return () => window.removeEventListener(ADDONS_NPM_SEARCH_EVENT, onHandoff);
  }, [setSearchQuery]);
  /** Visible installed rows of this surface: Browse hides what they cover. */
  const surfaceRows = useMemo(
    () => visibleInstalledRows([...installedOwn.packages, ...(scope === "local" && cwd ? installedOther.packages : [])]),
    [installedOwn.packages, installedOther.packages, scope, cwd],
  );

  /** Non-recommended installed packages (recommended ones live in the Recommended section). */
  const installedNonRecommended = useMemo(
    () => visibleInstalledRows(installedOwn.packages).filter((p) => !p.isRecommended),
    [installedOwn.packages],
  );
  const sourceTestId = (source: string) => source.replace(/[^a-z0-9]/gi, "-");

  const handleInstall = (pkg: NpmPackageResult) => {
    const source = `npm:${pkg.name}`;
    if (onConfirmInstall) onConfirmInstall(source, pkg);
    else operations.install(source);
  };

  // ── URL install: a folded <form>; the field clears only on confirm ──
  const [urlInput, setUrlInput] = useState("");
  const [urlConfirm, setUrlConfirm] = useState<string | null>(null);
  const submitUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const source = urlInput.trim();
    if (!source) return;
    if (onConfirmInstall) onConfirmInstall(source, undefined, { onConfirmed: () => setUrlInput("") });
    else setUrlConfirm(source);
  };
  const confirmUrl = () => {
    if (urlConfirm) operations.install(urlConfirm);
    setUrlConfirm(null);
    setUrlInput("");
  };

  // ── Data: one list over recommended and npm ──
  const query = search.query;
  const searching = query.trim() !== "" || type !== "";
  const merged = useMemo(() => {
    const all = mergeBrowse(query, rec.recommended, search.packages);
    return type ? all.filter((e) => e.types.includes(type)) : all;
  }, [query, type, rec.recommended, search.packages]);
  const recSources = useMemo(() => new Set(rec.recommended.map((r) => r.source)), [rec.recommended]);
  // An entry mid-install (queued / running / success) stays until its queue state clears; an error does not.
  // Read live outside the memos. See change: addons-browse-hide-installed.
  const isHidden = (e: Parameters<typeof isInstalledOnSurface>[0]) => {
    const st = operations.statusFor(e.source);
    if (st === "queued" || st === "running" || st === "success") return false;
    return isInstalledOnSurface(e, surfaceRows);
  };
  const shown = merged.filter((e) => !isHidden(e));
  const popular = search.packages
    .filter((p) => !recSources.has(`npm:${p.name}`) && !isHidden({ source: `npm:${p.name}` }))
    .slice(0, POPULAR_ROWS);

  // ── Package details form: keep the clicked row's input; re-resolve it and its action each render ──
  const [details, setDetails] = useState<DetailsInput | null>(null);
  const weeklyOf = (source: string) => search.packages.find((p) => `npm:${p.name}` === source)?.downloads?.weekly;
  const openRecDetails = (entry: EnrichedRecommendedExtension) =>
    setDetails({ kind: "recommended", entry, weekly: weeklyOf(entry.source) });
  /** The surface's installed row for an npm source, if any (its scope drives Remove). */
  const installedRowOf = (source: string) => surfaceRows.find((r) => isInstalledOnSurface({ source }, [r]));
  const npmAction = (pkg: NpmPackageResult): DetailsAction => {
    const source = `npm:${pkg.name}`;
    const status = operations.statusFor(source);
    const op = packageQueue.getSourceOp(source);
    const row = installedRowOf(source);
    const removeScope = row ? (row.scope === "user" ? "global" : "local") : undefined;
    // A finished Remove is not install evidence; a finished Install is (until the installed list refreshes).
    const removed = status === "success" && op?.action === "remove";
    const installed = !removed && (status === "success" || !!row);
    const busy = status === "queued" || status === "running";
    const failedRemove = status === "error" && op?.action === "remove";
    return {
      state: npmCardState(installed, status === "idle" || removed ? undefined : status),
      progress: status === "idle" ? undefined : operations.messageFor(source),
      onInstall: failedRemove
        ? () => operations.remove(source, removeScope)
        : () => {
            // The confirm dialog replaces the form.
            if (onConfirmInstall) setDetails(null);
            handleInstall(pkg);
          },
      // Cancel whichever job is queued for this source (install or remove).
      onCancel: () => void operations.cancel(source),
      onRemove: installed && !busy ? () => operations.remove(source, removeScope) : undefined,
    };
  };
  let liveDetails: { input: DetailsInput; action: DetailsAction } | null = null;
  if (details?.kind === "recommended") {
    const entry = rec.recommended.find((r) => r.source === details.entry.source) ?? details.entry;
    liveDetails = { input: { ...details, entry }, action: recommendedAction(entry, operations) };
  } else if (details?.kind === "npm") {
    const pkg = search.packages.find((p) => p.name === details.pkg.name) ?? details.pkg;
    liveDetails = { input: { kind: "npm", pkg }, action: npmAction(pkg) };
  }

  const renderNpmCard = (pkg: NpmPackageResult) => {
    const source = `npm:${pkg.name}`;
    const status = operations.statusFor(source);
    return (
      <PackageCard
        key={pkg.name}
        pkg={pkg}
        installed={status === "success"}
        operationStatus={status === "idle" ? undefined : status}
        operationMessage={status === "idle" ? undefined : operations.messageFor(source)}
        onInstall={() => handleInstall(pkg)}
        onCancel={() => void operations.cancel(source)}
        onUninstall={() => {
          const row = installedRowOf(source);
          operations.remove(source, row ? (row.scope === "user" ? "global" : "local") : undefined);
        }}
        onOpenDetails={() => setDetails({ kind: "npm", pkg })}
      />
    );
  };

  return (
    <div className="flex flex-col" data-testid="package-browser">
      {/* Pinned search + type chips (first control of the surface). */}
      <div className="sticky top-0 z-10 -mx-1 bg-[var(--settings-surface,var(--bg-primary))] px-1 pb-3 pt-1" data-testid="search-bar">
        {/* Same field as the Installed tab filter (shared AddonsSearchInput). */}
        <AddonsSearchInput
          inputRef={searchInputRef}
          value={search.query}
          onChange={search.setQuery}
          placeholder={t("packages.searchRecommendedAndNpm", undefined, "Search recommended and npm packages: name, keyword or feature")}
          ariaLabel={t("packages.searchLabel", undefined, "Search packages")}
          testId="package-search-input"
        />
        <div className="mt-2 flex flex-wrap gap-1.5" role="group" aria-label={t("packages.packageType", undefined, "Package type")} data-testid="type-chips">
          {["", ...BROWSE_TYPES].map((id) => (
            <button
              key={id || "all"}
              type="button"
              aria-pressed={type === id}
              onClick={() => setType(id)}
              data-testid={`type-chip-${id || "all"}`}
              className={`focus-ring min-h-[28px] rounded-full border px-2.5 text-[12px] font-medium ${
                type === id
                  ? "border-[var(--accent-primary)] bg-[var(--accent-soft)] text-[var(--accent-text)]"
                  : "border-[var(--border-secondary)] text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
              }`}
            >
              {id ? TYPE_LABEL[id]() : t("common.all", undefined, "All")}
            </button>
          ))}
        </div>
      </div>

      {/* Installed Packages — every source shape, uniform PackageRow (workspace tab only). */}
      {showInstalledSection && installedNonRecommended.length > 0 && (
        <Section title={t("packages.installed", undefined, "Installed Packages")} testId="installed-packages-section">
          {installedNonRecommended.map((pkg) => {
            // Non-recommended by construction: never a source override. See change: flag-package-source-overrides.
            const opSource = pkg.source;
            const busy = operations.runningSource === opSource;
            const opStatus = operations.statusFor(opSource);
            const opMessage = operations.messageFor(opSource);
            return (
              <PackageRow
                key={pkg.source}
                displayName={pkg.displayName ?? pkg.source}
                source={pkg.source}
                sourceType={classifySource(pkg.source)}
                isBundled={!!pkg.isBundled}
                currentVersion={pkg.version}
                busy={busy}
                queued={opStatus === "queued"}
                progress={busy ? opMessage : undefined}
                error={opStatus === "error" ? opMessage : undefined}
                canUpdate={true}
                canUninstall={true}
                onUpdate={() => operations.update(pkg.source)}
                onUninstall={() => operations.remove(pkg.source)}
                testId={`installed-row-${sourceTestId(pkg.source)}`}
              />
            );
          })}
        </Section>
      )}

      {searching ? (
        <Section
          title={
            query.trim()
              ? t("packages.resultsFor", { count: shown.length, query: query.trim() }, `${shown.length} results for “${query.trim()}”`)
              : t("packages.results", { count: shown.length }, `${shown.length} results`)
          }
          lead={t("packages.resultsLead", undefined, "One search over recommended and npm packages: recommended matches first, then npm by weekly downloads.")}
          testId="results"
        >
          {search.isLoading && shown.length === 0 && (
            <div className="flex items-center justify-center py-2">
              <Icon path={mdiLoading} size={0.8} className="animate-spin text-[var(--text-muted)]" />
            </div>
          )}
          {search.error && (
            <p className="text-[13px] text-[var(--severity-error-fg)]" role="alert">
              {search.error}
            </p>
          )}
          {!search.isLoading && shown.length === 0 && !search.error && (
            <p className="py-2 text-center text-[13px] text-[var(--text-muted)]">
              <Icon path={mdiPackageVariantClosed} size={1} className="mx-auto mb-1 opacity-30" aria-hidden />
              {t("packages.noPackages", undefined, "No packages found")}
            </p>
          )}
          {shown.slice(0, RESULT_ROWS).map((e) =>
            e.rec ? (
              <RecommendedRow
                key={e.source}
                entry={e.rec as EnrichedRecommendedExtension}
                ops={operations}
                weekly={e.weekly}
                type={e.types[0]}
                onOpenDetails={() => setDetails({ kind: "recommended", entry: e.rec as EnrichedRecommendedExtension, weekly: e.weekly })}
              />
            ) : (
              renderNpmCard(e.npm as NpmPackageResult)
            ),
          )}
        </Section>
      ) : (
        <>
          <RecommendedExtensions
            scope={scope}
            cwd={cwd}
            recommended={rec.recommended}
            isLoading={rec.isLoading}
            error={rec.error}
            installedRows={surfaceRows}
            onOpenDetails={openRecDetails}
          />
          {(popular.length > 0 || search.isLoading) && (
            <Section title={t("packages.popularOnNpm", undefined, "Popular on npm")} testId="popular-section">
              {search.isLoading && popular.length === 0 && (
                <div className="flex items-center justify-center py-2">
                  <Icon path={mdiLoading} size={0.8} className="animate-spin text-[var(--text-muted)]" />
                </div>
              )}
              {popular.map(renderNpmCard)}
            </Section>
          )}
        </>
      )}

      {/* URL install, folded away. Enter / Install… opens the confirm dialog; the text stays until confirmed. */}
      <Advanced label={t("packages.installFromUrl", undefined, "Install from a package name or git URL")} toggleTestId="url-install-toggle">
        <form className="flex gap-2" onSubmit={submitUrl} data-testid="url-install-form">
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder={i18nT("git.npmScopePkgOrGitGithub", undefined, "npm:@scope/pkg or git:github.com/user/repo")}
            aria-label={t("packages.packageNameOrUrl", undefined, "Package name or git URL")}
            className={`${CONTROL} min-h-[36px] flex-1 font-mono`}
            data-testid="package-url-input"
          />
          <button type="submit" disabled={!urlInput.trim()} className={`${BTN} whitespace-nowrap disabled:opacity-50`} data-testid="url-submit">
            {t("packages.installEllipsis", undefined, "Install…")}
          </button>
        </form>
      </Advanced>
      {liveDetails && (
        <PackageDetailsDialog
          input={liveDetails.input}
          action={liveDetails.action}
          onClose={() => setDetails(null)}
          fallbackFocus={() => searchInputRef.current}
        />
      )}
      {urlConfirm && (
        <PackageInstallConfirmDialog source={urlConfirm} scope={scope} lockScope={scope} onConfirm={confirmUrl} onCancel={() => setUrlConfirm(null)} />
      )}
    </div>
  );
}
