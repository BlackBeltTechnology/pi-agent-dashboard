/**
 * Browse surface (accepted variant A): a pinned search box over recommended AND npm packages, type
 * chips (All + 5), then either the merged results or the no-query view (compact Recommended +
 * Popular on npm). A one-line queue summary and a short drain notice sit under the search box; the
 * URL install is a folded `<form>` at the bottom. Built from the settings kit.
 *
 * See change: rework-addons-browse-tab (D5-D9).
 */

import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { EnrichedRecommendedExtension } from "@blackbelt-technology/pi-dashboard-shared/recommended-extensions.js";
import type { NpmPackageResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { mdiChevronDown, mdiChevronRight, mdiLink, mdiLoading, mdiMagnify, mdiPackageVariantClosed } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useInstalledPackages } from "../../hooks/useInstalledPackages.js";
import { usePackageOperations } from "../../hooks/usePackageOperations.js";
import { usePackageSearch } from "../../hooks/usePackageSearch.js";
import { useRecommendedExtensions } from "../../hooks/useRecommendedExtensions.js";
import { getApiBase } from "../../lib/api/api-context.js";
import { t as i18nT, useI18n } from "../../lib/i18n/i18n.js";
import { BROWSE_TYPES, mergeBrowse } from "../../lib/package/browse-entries.js";
import { ADDONS_NPM_SEARCH_EVENT, visibleInstalledRows } from "../../lib/package/installed-list-helpers.js";
import { classifySource } from "../../lib/package/package-classifier.js";
import { BTN, CONTROL, Section } from "../settings/kit/index.js";
import { PackageCard } from "./PackageCard.js";
import { PackageInstallConfirmDialog } from "./PackageInstallConfirmDialog.js";
import { PackageRow } from "./PackageRow.js";
import { RecommendedExtensions, RecommendedRow } from "./RecommendedExtensions.js";

/** Popular-on-npm rows in the no-query view. */
const POPULAR_ROWS = 8;
/** Results shown for a query. */
const RESULT_ROWS = 30;

interface PackageBrowserProps {
  scope: "global" | "local";
  cwd?: string;
  onViewReadme?: (pkg: NpmPackageResult) => void;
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
  /** Global Add-ons page: recommended entries already installed globally are not repeated as rows. */
  hideGlobalInstalledRecommended?: boolean;
  /** Global sources the Add-ons hub turned off; their recommended row is not repeated. */
  hubOffSources?: readonly string[];
}

const TYPE_LABEL: Record<string, () => string> = {
  extension: () => i18nT("packages.type.extensions", undefined, "Extensions"),
  skill: () => i18nT("packages.type.skills", undefined, "Skills"),
  theme: () => i18nT("packages.type.themes", undefined, "Themes"),
  prompt: () => i18nT("packages.type.prompts", undefined, "Prompts"),
  "dashboard-plugin": () => i18nT("packages.type.dashboardPlugins", undefined, "Dashboard plugins"),
};

/** The verb of the running job, for the one-line summary. */
function summaryText(op: ReturnType<typeof usePackageOperations>["operation"], queued: number): string {
  const name = op.source.replace(/^npm:/, "");
  const head =
    op.action === "install"
      ? i18nT("packages.summary.installing", { name }, `Installing ${name}`)
      : op.action === "update"
        ? i18nT("packages.summary.updating", { name }, `Updating ${name}`)
        : op.action === "remove"
          ? i18nT("packages.summary.removing", { name }, `Removing ${name}`)
          : op.action === "move"
            ? i18nT("packages.summary.moving", { name }, `Moving ${name}`)
            : op.action === "reset"
              ? i18nT("packages.summary.resetting", { name }, `Resetting ${name}`)
              : (op.label ?? name);
  return queued > 0 ? `${head} · ${i18nT("common.queuedCount", { count: queued }, `${queued} queued`)}` : head;
}

export function PackageBrowser({
  scope,
  cwd,
  onViewReadme,
  onConfirmInstall,
  showInstalledSection = true,
  hideGlobalInstalledRecommended = false,
  hubOffSources,
}: PackageBrowserProps) {
  const { t } = useI18n();
  const search = usePackageSearch();
  const rec = useRecommendedExtensions();
  const installedOwn = useInstalledPackages(scope, cwd);
  // Also fetch the other scope to show cross-scope badges
  const otherScope = scope === "global" ? "local" : "global";
  const installedOther = useInstalledPackages(otherScope, scope === "local" ? cwd : undefined);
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
  const [updatesAvailable, setUpdatesAvailable] = useState<Set<string>>(new Set());
  const [checkingUpdateFor, setCheckingUpdateFor] = useState<Set<string>>(new Set());

  /**
   * Map `pkg.source` (canonical id from server) → which scope(s) it's installed in. Source-keyed so
   * cross-scope detection works for every source shape. See change: unify-workspace-package-management.
   */
  const installedInfo = useMemo(() => {
    const map = new Map<string, { own: boolean; other: boolean }>();
    for (const p of installedOwn.packages) map.set(p.source, { own: true, other: false });
    for (const p of installedOther.packages) {
      const e = map.get(p.source) ?? { own: false, other: false };
      e.other = true;
      map.set(p.source, e);
    }
    return map;
  }, [installedOwn.packages, installedOther.packages]);

  const lookupBySearchName = (name: string) => installedInfo.get(`npm:${name}`);
  const isInstalled = (name: string) => {
    const info = lookupBySearchName(name);
    return !!(info && (info.own || info.other));
  };
  const getInstalledScope = (name: string): "global" | "local" | "both" | undefined => {
    const info = lookupBySearchName(name);
    if (!info) return undefined;
    if (info.own && info.other) return "both";
    if (info.own) return scope;
    if (info.other) return otherScope;
    return undefined;
  };

  /** Non-recommended installed packages (recommended ones live in the Recommended section). */
  const installedNonRecommended = useMemo(
    () => visibleInstalledRows(installedOwn.packages).filter((p) => !p.isRecommended),
    [installedOwn.packages],
  );
  const sourceTestId = (source: string) => source.replace(/[^a-z0-9]/gi, "-");

  const handleCheckUpdate = useCallback(
    async (pkgName: string) => {
      setCheckingUpdateFor((prev) => new Set(prev).add(pkgName));
      try {
        const res = await fetch(`${getApiBase()}/api/packages/check-updates`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cwd }),
        });
        const body = await res.json();
        if (body.success) {
          const sources = new Set(body.data.map((u: any) => u.source));
          setUpdatesAvailable((prev) => {
            const next = new Set(prev);
            if (sources.has(`npm:${pkgName}`)) next.add(pkgName);
            return next;
          });
        }
      } catch {
        /* ignore */
      }
      setCheckingUpdateFor((prev) => {
        const next = new Set(prev);
        next.delete(pkgName);
        return next;
      });
    },
    [cwd],
  );

  const handleInstall = (pkg: NpmPackageResult) => {
    const source = `npm:${pkg.name}`;
    if (onConfirmInstall) onConfirmInstall(source, pkg);
    else operations.install(source);
  };

  // ── URL install: a folded <form>; the field clears only on confirm ──
  const [urlOpen, setUrlOpen] = useState(false);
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
  const popular = useMemo(
    () => search.packages.filter((p) => !recSources.has(`npm:${p.name}`)).slice(0, POPULAR_ROWS),
    [search.packages, recSources],
  );

  const renderNpmCard = (pkg: NpmPackageResult) => {
    const source = `npm:${pkg.name}`;
    const status = operations.statusFor(source);
    const pkgInstalled = isInstalled(pkg.name);
    return (
      <PackageCard
        key={pkg.name}
        pkg={pkg}
        installed={pkgInstalled}
        installedScope={getInstalledScope(pkg.name)}
        updateAvailable={updatesAvailable.has(pkg.name)}
        checkingUpdate={checkingUpdateFor.has(pkg.name)}
        operationStatus={status === "idle" ? undefined : status}
        operationMessage={status === "idle" ? undefined : operations.messageFor(source)}
        onInstall={() => handleInstall(pkg)}
        onCancel={() => void operations.cancel(source, "install")}
        onUninstall={() => operations.remove(source)}
        onUpdate={() => operations.update(source)}
        onCheckUpdate={pkgInstalled ? () => handleCheckUpdate(pkg.name) : undefined}
        onClick={() => onViewReadme?.(pkg)}
      />
    );
  };

  const running = operations.operation.status === "running";
  const drain = operations.drainNotice;

  return (
    <div className="flex flex-col" data-testid="package-browser">
      {/* Pinned search + type chips (first control of the surface). */}
      <div className="sticky top-0 z-10 -mx-1 bg-[var(--bg-primary)] px-1 pb-3 pt-1" data-testid="search-bar">
        <label className="relative block">
          <span className="sr-only">{t("packages.searchLabel", undefined, "Search packages")}</span>
          <Icon path={mdiMagnify} size={0.75} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-secondary)]" />
          <input
            type="search"
            ref={searchInputRef}
            value={search.query}
            onChange={(e) => search.setQuery(e.target.value)}
            placeholder={t("packages.searchRecommendedAndNpm", undefined, "Search recommended and npm packages: name, keyword or feature")}
            className="focus-ring min-h-[40px] w-full rounded-lg border border-[var(--border-strong)] bg-[var(--bg-primary)] pl-10 pr-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
            data-testid="package-search-input"
          />
        </label>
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
        {/* One-line queue summary + the drain notice (success tone; no info-tone notice). */}
        {running && (
          <p className="mt-2 flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]" role="status" data-testid="queue-summary">
            <Icon path={mdiLoading} size={0.5} className="animate-spin motion-reduce:animate-none" aria-hidden />
            {summaryText(operations.operation, operations.queueDepth)}
          </p>
        )}
        {drain && (
          <div className="mt-2">
            <SettingsNotice tone="success" testId="queue-drain-notice">
              {[
                t("packages.drain.reloaded", { count: drain.reloaded }, `${drain.reloaded} reloaded`),
                drain.deferred > 0 ? t("packages.drain.deferred", { count: drain.deferred }, `${drain.deferred} after its turn`) : null,
                drain.failed > 0 ? t("packages.drain.failed", { count: drain.failed }, `${drain.failed} failed`) : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </SettingsNotice>
          </div>
        )}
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
                updateAvailable={updatesAvailable.has(pkg.source)}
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
              ? t("packages.resultsFor", { count: merged.length, query: query.trim() }, `${merged.length} results for “${query.trim()}”`)
              : t("packages.results", { count: merged.length }, `${merged.length} results`)
          }
          lead={t("packages.resultsLead", undefined, "One search over recommended and npm packages: recommended matches first, then npm by weekly downloads.")}
          testId="results"
        >
          {search.isLoading && merged.length === 0 && (
            <div className="flex items-center justify-center py-2">
              <Icon path={mdiLoading} size={0.8} className="animate-spin text-[var(--text-muted)]" />
            </div>
          )}
          {search.error && (
            <p className="text-[13px] text-[var(--severity-error-fg)]" role="alert">
              {search.error}
            </p>
          )}
          {!search.isLoading && merged.length === 0 && !search.error && (
            <p className="py-2 text-center text-[13px] text-[var(--text-muted)]">
              <Icon path={mdiPackageVariantClosed} size={1} className="mx-auto mb-1 opacity-30" aria-hidden />
              {t("packages.noPackages", undefined, "No packages found")}
            </p>
          )}
          {merged.slice(0, RESULT_ROWS).map((e) =>
            e.rec ? (
              <RecommendedRow key={e.source} entry={e.rec as EnrichedRecommendedExtension} ops={operations} weekly={e.weekly} type={e.types[0]} />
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
            hideGlobalInstalled={hideGlobalInstalledRecommended}
            hubOffSources={hubOffSources}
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
      <div className="rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]" data-testid="url-install">
        <button
          type="button"
          aria-expanded={urlOpen}
          onClick={() => setUrlOpen(!urlOpen)}
          className="focus-ring flex min-h-[40px] w-full items-center gap-2 px-3 text-left text-[13px] font-semibold text-[var(--text-primary)]"
          data-testid="url-install-toggle"
        >
          <Icon path={urlOpen ? mdiChevronDown : mdiChevronRight} size={0.7} aria-hidden />
          <Icon path={mdiLink} size={0.6} aria-hidden className="text-[var(--text-secondary)]" />
          {t("packages.installFromUrl", undefined, "Install from a package name or git URL")}
        </button>
        {urlOpen && (
          <form className="flex gap-2 px-3 pb-3" onSubmit={submitUrl} data-testid="url-install-form">
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder={i18nT("git.npmScopePkgOrGitGithub", undefined, "npm:@scope/pkg or git:github.com/user/repo")}
              aria-label={t("packages.packageNameOrUrl", undefined, "Package name or git URL")}
              className={`${CONTROL} min-h-[36px] flex-1 bg-[var(--bg-primary)] font-mono`}
              data-testid="package-url-input"
            />
            <button type="submit" disabled={!urlInput.trim()} className={`${BTN} whitespace-nowrap disabled:opacity-50`} data-testid="url-submit">
              {t("packages.installEllipsis", undefined, "Install…")}
            </button>
          </form>
        )}
      </div>
      {urlConfirm && (
        <PackageInstallConfirmDialog source={urlConfirm} scope={scope} lockScope={scope} onConfirm={confirmUrl} onCancel={() => setUrlConfirm(null)} />
      )}
    </div>
  );
}
