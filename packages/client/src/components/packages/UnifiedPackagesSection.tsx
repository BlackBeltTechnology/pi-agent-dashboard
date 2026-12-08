/**
 * Settings → Add-ons page. One "Add-ons" header, then three tabs:
 *
 *   - Installed — one row per catalog feature (`GET /api/addons/catalog`):
 *     dashboard plugin + bridge + pi packages joined, origin badge, part chips,
 *     one switch per feature, grouping and filter chips. Core pi rows keep their
 *     `usePackageOperations`-driven state.
 *   - Updates — every updatable package part + pi core, one "Update all".
 *   - Discover — recommended extensions, npm search, install from source.
 *
 * The component keeps its name and mount lifecycle (health fetch, update
 * auto-check on mount / every 30 min / after each package operation, Check now).
 * Core in-flight state is NOT component-local: pi-core updates ride the singleton
 * `packageQueue` (keyed `pi-core:<scoped-name>`) so a spinner survives this
 * component unmounting.
 *
 * See change: consolidate-packages-settings-ui, unify-pi-core-into-package-queue,
 * addons-hub-declutter, addons-hub-feature-catalog.
 */

import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import type {
	AddonFeature,
	AddonPackagePart,
	NpmPackageResult,
	PiCorePackage,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { mdiAlertCircle, mdiAlertOutline, mdiArrowUpBold, mdiLoading, mdiRefresh } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "wouter";
import { useAddonCatalog } from "../../hooks/useAddonCatalog.js";
import { useAddonIssues } from "../../hooks/useAddonIssues.js";
import { useLaunchSource } from "../../hooks/useLaunchSource.js";
import { usePackageOperations } from "../../hooks/usePackageOperations.js";
import { usePiChangelog } from "../../hooks/usePiChangelog.js";
import { usePiCoreVersions } from "../../hooks/usePiCoreVersions.js";
import {
	ADDON_KIND_ORDER,
	type AddonFilter,
	type AddonKindId,
	addonKindLabel,
	addonKindOf,
	EMPTY_ADDON_FILTER,
	filterFeatures,
	isAddonFilterActive,
	isLocalSourceFeature,
} from "../../lib/addons/addon-feature-helpers.js";
import { getApiBase } from "../../lib/api/api-context.js";
import { useI18n } from "../../lib/i18n/i18n.js";
import { ADDONS_NPM_SEARCH_EVENT } from "../../lib/package/installed-list-helpers.js";
import { classifySource } from "../../lib/package/package-classifier.js";
import { piCoreSource } from "../../lib/package/package-queue.js";
import { logRejection } from "../../lib/report-error.js";
import { useShowTestFixtures } from "../../lib/state/test-fixtures-pref.js";
import { Section } from "../settings/kit/index.js";
import { isTestFixturePlugin } from "../settings/pages/addon-pages.js";
import { PageActionsSlot } from "../settings/pages/page-context.js";
import { PinDirectoryDialog } from "../workspace/PinDirectoryDialog.js";
import { AddonFeatureRow } from "./AddonFeatureRow.js";
import { AddonsDiscoverTab } from "./AddonsDiscoverTab.js";
import {
	type AddonFrom,
	type AddonGroupMode,
	AddonKindChips,
	AddonSearchAndFilter,
	type AddonStatus,
} from "./AddonsInstalledControls.js";
import { AddonsIssuesTab } from "./AddonsIssuesTab.js";
import { AddonsUpdatesTab, type UpdatablePart, updatableParts } from "./AddonsUpdatesTab.js";
import { AddonReloadBanner, AddonToggleConfirm, useAddonToggle } from "./AddonToggleConfirm.js";
import { PackagePartialSuccessBanner } from "./PackagePartialSuccessBanner.js";
import { PackageReadmeDialog } from "./PackageReadmeDialog.js";
import { PackageRow, type PackageRowProps } from "./PackageRow.js";
import { WhatsNewDialog } from "./WhatsNewDialog.js";
import { WhatsNewPackageRow } from "./WhatsNewPackageRow.js";

/** Single core package the breaking-change icon is wired for. v1 scope. */
const PI_CORE_PKG = "@earendil-works/pi-coding-agent";

export type AddonsTab = "installed" | "updates" | "discover" | "issues";
const TABS: readonly AddonsTab[] = ["installed", "updates", "discover", "issues"];

/** `?tab=` → tab; an unknown value selects Installed. */
function parseAddonsTab(search: string): AddonsTab {
	const v = new URLSearchParams(search).get("tab");
	return TABS.includes(v as AddonsTab) ? (v as AddonsTab) : "installed";
}

/**
 * Extract the bare npm package name from an installed-package `source`
 * (`npm:<name>` or `npm:<name>@<version>`). Returns null for non-npm
 * sources (git/local) where a changelog query is not meaningful.
 */
function npmNameFromSource(source: string): string | null {
	if (!source.startsWith("npm:")) return null;
	const spec = source.slice(4);
	const at = spec.lastIndexOf("@");
	// at>0 strips a trailing @version while preserving a leading @scope.
	return at > 0 ? spec.slice(0, at) : spec;
}

function relativeTime(iso: string, t: ReturnType<typeof useI18n>["t"]): string {
	const then = new Date(iso).getTime();
	if (Number.isNaN(then)) return iso;
	const diff = Math.floor((Date.now() - then) / 1000);
	if (diff < 5) return t("time.justNow", undefined, "just now");
	if (diff < 60) return t("time.secondsAgo", { count: diff }, `${diff}s ago`);
	if (diff < 3600) {
		const count = Math.floor(diff / 60);
		return t("time.minutesAgo", { count }, `${count}m ago`);
	}
	if (diff < 86400) {
		const count = Math.floor(diff / 3600);
		return t("time.hoursAgo", { count }, `${count}h ago`);
	}
	const count = Math.floor(diff / 86400);
	return t("time.daysAgo", { count }, `${count}d ago`);
}

const partDisplayName = (f: AddonFeature, p: AddonPackagePart) =>
	f.packages.length > 1 ? `${f.displayName} — ${p.packageName ?? p.source}` : f.displayName;

export function UnifiedPackagesSection() {
	const { t } = useI18n();
	const [, navigate] = useLocation();
	// launchSource gates the Core pi rows. Under Electron, bundled node_modules/ is
	// read-only — pi-version upgrades flow via electron-updater whole-app replacement.
	// See change: eliminate-electron-runtime-install (task 3.3).
	const launchSource = useLaunchSource();
	const hideCoreGroup = launchSource === "electron";

	// ── Tab state, mirrored in `?tab=` so it survives reload ──
	const [tab, setTabState] = useState<AddonsTab>(() => parseAddonsTab(window.location.search));
	const setTab = useCallback((next: AddonsTab) => {
		setTabState(next);
		const url = new URL(window.location.href);
		url.searchParams.set("tab", next);
		window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}${url.hash}`);
	}, []);
	useEffect(() => {
		const onPop = () => setTabState(parseAddonsTab(window.location.search));
		window.addEventListener("popstate", onPop);
		return () => window.removeEventListener("popstate", onPop);
	}, []);

	// ── Core data (pi + pi-dashboard) ──
	const { status, isLoading, error, refresh } = usePiCoreVersions();
	const [, setTick] = useState(0);
	useEffect(() => {
		const id = setInterval(() => setTick((n) => n + 1), 30_000);
		return () => clearInterval(id);
	}, []);
	const corePackages: PiCorePackage[] = status?.packages ?? [];
	const updatableCore = useMemo(() => corePackages.filter((p) => p.updateAvailable), [corePackages]);

	// ── pi changelog (breaking-change icon + WhatsNewDialog). See change: pi-update-whats-new-panel.
	const piPkg = useMemo(() => corePackages.find((p) => p.name === PI_CORE_PKG), [corePackages]);
	const piChangelogEnabled =
		!!piPkg && !!piPkg.updateAvailable && !!piPkg.latestVersion && piPkg.latestVersion !== piPkg.currentVersion;
	const piChangelog = usePiChangelog(piPkg?.name ?? PI_CORE_PKG, piPkg?.currentVersion, piPkg?.latestVersion ?? undefined, {
		enabled: piChangelogEnabled,
	});
	const piBreakingCount = useMemo(() => {
		if (!piChangelog.data || !piChangelog.data.hasBreaking) return 0;
		return piChangelog.data.releases.reduce((s, r) => s + r.breaking.length, 0);
	}, [piChangelog.data]);
	const piWhatsNewKind = useMemo<"breaking" | "info" | undefined>(() => {
		if (!piChangelog.data) return undefined;
		if (piChangelog.data.hasBreaking) return "breaking";
		if (piChangelog.data.releases.length > 0) return "info";
		return undefined;
	}, [piChangelog.data]);
	const [whatsNewOpen, setWhatsNewOpen] = useState(false);

	// ── Feature catalog ──
	const catalog = useAddonCatalog();
	const operations = usePackageOperations("global", undefined, catalog.refresh);
	const toggle = useAddonToggle(catalog.features, catalog.refresh);
	const [updatesAvailable, setUpdatesAvailable] = useState<Set<string>>(new Set());
	const [updateCheckDone, setUpdateCheckDone] = useState(false);
	const [checkingUpdates, setCheckingUpdates] = useState(false);
	const [readmePkg, setReadmePkg] = useState<NpmPackageResult | null>(null);
	const [movePickerSource, setMovePickerSource] = useState<string | null>(null);

	// Installed-list filter + grouping + explainer disclosure.
	const [filter, setFilter] = useState<AddonFilter>(EMPTY_ADDON_FILTER);
	const [grouping, setGrouping] = useState<AddonGroupMode>("kind");
	const [kindFilter, setKindFilter] = useState<AddonKindId | "all">("all");
	const [from, setFromState] = useState<AddonFrom>("any");
	const [statusFilter, setStatusFilter] = useState<AddonStatus>("any");
	// The From / Status selects drive the existing AddonFilter flags (one source of truth for filterFeatures).
	const setFrom = (v: AddonFrom) => {
		setFromState(v);
		setFilter((f) => ({ ...f, localOnly: v === "local", fromDashboard: v === "first-party", community: v === "community" }));
	};
	const setStatus = (v: AddonStatus) => {
		setStatusFilter(v);
		setFilter((f) => ({ ...f, disabled: v === "off" }));
	};

	// ── Issues: plugin problems + packages[] health, one shared snapshot (also feeds the Settings rail badge).
	// See change: add-package-health-cleanup, addons-hub-folder-view.
	const issues = useAddonIssues();
	// Owned here (not by the tab) so the restart notice survives switching tabs.
	const [restartRequired, setRestartRequired] = useState(false);

	// Core "Update All" stays clickable while operations run: the queue's
	// (source, action) dedupe makes a repeat click idempotent.
	const coreUpdateAllSpinning = updatableCore.some((p) => {
		const s = operations.statusFor(piCoreSource(p.name));
		return s === "running" || s === "queued";
	});

	// Move / Reset-to-npm bypass `packageQueue` and take the server busy lock directly,
	// so they are the ONLY controls gated on "any op running".
	const moveLocked = operations.isAnyRunning;
	const moveLockedReason = t(
		"packages.moveLockedWhileBusy",
		undefined,
		"Unavailable while a package operation is running — move and reset can't be queued yet",
	);

	const checkInFlightRef = useRef(false);
	const handleCheckUpdates = useCallback(
		async (opts: { silent?: boolean } = {}) => {
			if (checkInFlightRef.current) return;
			checkInFlightRef.current = true;
			if (!opts.silent) setCheckingUpdates(true);
			try {
				const res = await fetch(`${getApiBase()}/api/packages/check-updates`, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: "{}",
				});
				const body = await res.json();
				if (body.success) {
					setUpdatesAvailable(new Set(body.data.map((u: { source: string }) => u.source)));
					setUpdateCheckDone(true);
				}
			} catch {
				/* swallow — next poll retries */
			}
			if (!opts.silent) setCheckingUpdates(false);
			checkInFlightRef.current = false;
			if (!opts.silent) void refresh(true).catch(logRejection("UnifiedPackagesSection.refresh"));
		},
		[refresh],
	);

	// Auto-check for updates: once after the catalog resolves, every 30 min, and after
	// every successful package operation (mirrors pi's startup check).
	// See change: improve-pi-update-detection.
	const initialCheckFiredRef = useRef(false);
	const hasPackages = catalog.features.some((f) => f.packages.length > 0);
	useEffect(() => {
		if (initialCheckFiredRef.current) return;
		if (catalog.isLoading || !hasPackages) return;
		initialCheckFiredRef.current = true;
		void handleCheckUpdates({ silent: true }).catch(logRejection("UnifiedPackagesSection.initialCheck"));
	}, [catalog.isLoading, hasPackages, handleCheckUpdates]);
	useEffect(() => {
		const id = setInterval(() => {
			void handleCheckUpdates({ silent: true }).catch(logRejection("UnifiedPackagesSection.poll"));
		}, 30 * 60 * 1000);
		return () => clearInterval(id);
	}, [handleCheckUpdates]);
	useEffect(() => {
		const handler = (e: Event) => {
			const msg = (e as CustomEvent).detail;
			if (msg?.type === "package_operation_complete" && msg.success) {
				void handleCheckUpdates({ silent: true }).catch(logRejection("UnifiedPackagesSection.packageEvent"));
			}
		};
		window.addEventListener("pi-package-event", handler);
		return () => window.removeEventListener("pi-package-event", handler);
	}, [handleCheckUpdates]);

	// The installed filter's "search npm" link moves the query to the Discover tab.
	useEffect(() => {
		const onHandoff = (e: Event) => {
			if (tab === "discover") return;
			const detail = (e as CustomEvent).detail;
			setTab("discover");
			setTimeout(() => window.dispatchEvent(new CustomEvent(ADDONS_NPM_SEARCH_EVENT, { detail })), 0);
		};
		window.addEventListener(ADDONS_NPM_SEARCH_EVENT, onHandoff);
		return () => window.removeEventListener(ADDONS_NPM_SEARCH_EVENT, onHandoff);
	}, [tab, setTab]);

	// ── Derived lists ──
	// `core:pi` is the pi core rows above (their own queue-driven state); every other
	// feature renders as an `AddonFeatureRow`.
	// Test fixtures stay out unless System › Developer › Show test fixtures is on. See change: redesign-settings-ux-and-onboarding.
	const [showFixtures] = useShowTestFixtures();
	const isFixtureFeature = (f: AddonFeature) => isTestFixturePlugin({ id: f.plugin?.id ?? f.id.replace(/^plugin:/, ""), displayName: f.displayName });
	const fixtureCount = useMemo(() => catalog.features.filter(isFixtureFeature).length, [catalog.features]);
	const rowFeatures = useMemo(
		() => catalog.features.filter((f) => f.id !== "core:pi" && (showFixtures || !isFixtureFeature(f))),
		[catalog.features, showFixtures],
	);
	const actionsSlot = useContext(PageActionsSlot);
	const filtering = isAddonFilterActive(filter) || kindFilter !== "all" || statusFilter !== "any";
	const updateCount = useMemo(
		() => updatableParts(catalog.features, updatesAvailable).length + updatableCore.length,
		[catalog.features, updatesAvailable, updatableCore.length],
	);
	const hubOffSources = useMemo(
		() => catalog.features.flatMap((f) => f.packages.filter((p) => p.entryOff).map((p) => p.source)),
		[catalog.features],
	);
	const needsSetup = (f: AddonFeature) => (f.plugin?.missingRequirements.length ?? 0) > 0;
	const shown = useMemo(
		() =>
			filterFeatures(rowFeatures, filter).filter(
				(f) =>
					(kindFilter === "all" || addonKindOf(f) === kindFilter) &&
					(statusFilter !== "update" || f.packages.some((p) => updatesAvailable.has(p.source))) &&
					(statusFilter !== "needs-setup" || needsSetup(f)),
			),
		[rowFeatures, filter, kindFilter, statusFilter, updatesAvailable],
	);
	const kindCounts = useMemo(() => {
		const out: Record<AddonKindId, number> = { package: 0, extension: 0, plugin: 0, skill: 0 };
		for (const f of rowFeatures) out[addonKindOf(f)]++;
		return out;
	}, [rowFeatures]);
	const filterCounts = useMemo(
		() => ({
			firstParty: rowFeatures.filter((f) => f.origin === "first-party" || f.origin === "mixed").length,
			community: rowFeatures.filter((f) => f.origin === "community" || f.origin === "mixed").length,
			local: rowFeatures.filter(isLocalSourceFeature).length,
			update: rowFeatures.filter((f) => f.packages.some((p) => updatesAvailable.has(p.source))).length,
			needsSetup: rowFeatures.filter(needsSetup).length,
		}),
		[rowFeatures, updatesAvailable],
	);
	const featureName = useCallback((id: string) => toggle.byId.get(id)?.displayName ?? id, [toggle.byId]);

	// Core pi rows under a filter: only the text filter can match them, any chip hides them.
	const chipActive = from !== "any" || statusFilter !== "any";
	const visibleCore = useMemo(() => {
		if (!filtering) return corePackages;
		if (chipActive) return [];
		const needle = filter.text.trim().toLowerCase();
		return corePackages.filter((p) => p.displayName.toLowerCase().includes(needle) || p.name.toLowerCase().includes(needle));
	}, [filtering, chipActive, corePackages, filter.text]);
	const coreRowsShown = !hideCoreGroup && (kindFilter === "all" || kindFilter === "package") && (!filtering || visibleCore.length > 0);
	const nothingMatches = filtering && shown.length === 0 && !coreRowsShown;
	const totalAll = rowFeatures.length + (hideCoreGroup ? 0 : corePackages.length);
	const kindChipCounts = { ...kindCounts, package: kindCounts.package + (hideCoreGroup ? 0 : corePackages.length) };
	const clearFilters = () => {
		setFilter(EMPTY_ADDON_FILTER);
		setKindFilter("all");
		setFromState("any");
		setStatusFilter("any");
	};

	// ── Row builders ──
	const buildPartRowProps = (f: AddonFeature, p: AddonPackagePart): PackageRowProps => {
		const opStatus = operations.statusFor(p.source);
		const moveState = operations.moveStateFor(p.source);
		const busy = operations.runningSource === p.source || moveState?.phase === "running";
		const changelogPkg = npmNameFromSource(p.source);
		return {
			displayName: partDisplayName(f, p),
			source: p.source,
			sourceType: classifySource(p.source),
			currentVersion: p.version,
			updateAvailable: updatesAvailable.has(p.source),
			busy,
			queued: opStatus === "queued",
			locked: moveLocked,
			lockedReason: moveLockedReason,
			progress: moveState?.phase === "running" ? moveState.message : busy ? operations.messageFor(p.source) : undefined,
			error: moveState?.phase === "error" ? moveState.message : opStatus === "error" ? operations.messageFor(p.source) : undefined,
			canUpdate: true,
			canUninstall: false,
			onUpdate: () => operations.update(p.source),
			onViewReadme: changelogPkg ? () => setReadmePkg({ name: changelogPkg } as NpmPackageResult) : undefined,
			testId: `pkg-row-${p.source.replace(/[^a-z0-9]/gi, "-")}`,
		};
	};

	const renderPartUpdateRow = ({ feature, part }: UpdatablePart) => {
		const rowProps = buildPartRowProps(feature, part);
		return (
			<WhatsNewPackageRow
				rowProps={rowProps}
				changelogPkg={npmNameFromSource(part.source)}
				currentVersion={part.version}
				enabled
				dialogDisplayName={rowProps.displayName}
				onUpdate={() => operations.update(part.source)}
			/>
		);
	};

	const renderCoreRow = (pkg: PiCorePackage) => {
		const isPi = pkg.name === PI_CORE_PKG;
		const opSource = piCoreSource(pkg.name);
		const busy = operations.runningSource === opSource;
		const opStatus = operations.statusFor(opSource);
		return (
			<PackageRow
				key={pkg.name}
				displayName={pkg.displayName}
				source={pkg.name}
				sourceType={pkg.installSource === "managed" ? "local" : "global"}
				currentVersion={pkg.currentVersion}
				latestVersion={pkg.latestVersion}
				updateAvailable={pkg.updateAvailable}
				busy={busy}
				queued={opStatus === "queued"}
				progress={busy ? operations.operation.message : undefined}
				error={opStatus === "error" ? operations.messageFor(opSource) : undefined}
				canUpdate={true}
				canUninstall={false}
				onUpdate={() => operations.coreUpdate(pkg.name)}
				breakingChangeCount={isPi ? piBreakingCount : undefined}
				whatsNewKind={isPi ? piWhatsNewKind : undefined}
				onShowWhatsNew={isPi && piWhatsNewKind ? () => setWhatsNewOpen(true) : undefined}
				rowActionsInMenu
				testId={`pi-core-row-${pkg.name}`}
			/>
		);
	};

	const renderFeatureRow = (f: AddonFeature) => {
		const moveStates = f.packages.map((p) => operations.moveStateFor(p.source)).filter(Boolean);
		return (
			<div key={f.id}>
				<AddonFeatureRow
					feature={f}
					updates={updatesAvailable}
					statusFor={operations.statusFor}
					messageFor={operations.messageFor}
					toggling={toggle.busyId === f.id}
					error={toggle.rowError?.featureId === f.id ? toggle.rowError.message : undefined}
					locked={moveLocked}
					lockedReason={moveLockedReason}
					onToggle={() => void toggle.request(f)}
					onUpdate={(source) => operations.update(source)}
					onUninstall={(source) => operations.remove(source)}
					onMove={(source) => setMovePickerSource(source)}
					onResetToPublished={(source) => operations.resetToNpm(source, { scope: "global" })}
					onViewReadme={(name) => setReadmePkg({ name } as NpmPackageResult)}
					onOpenSettings={(pluginId) => navigate(`/settings/plugins/${pluginId}`)}
					featureName={featureName}
				/>
				{moveStates.map(
					(ms) =>
						ms?.phase === "partial-success" && (
							<PackagePartialSuccessBanner
								key={ms.moveId}
								state={ms}
								onCleanup={() => operations.remove(ms.source)}
								onDismiss={() => operations.clearMove(ms.moveId)}
							/>
						),
				)}
			</div>
		);
	};

	// One card per kind (Package, pi extension, Dashboard plugin, Skill); "None" = a single card.
	// pi core rows lead the Package group. See change: redesign-settings-ux-and-onboarding.
	const renderCoreRows = () => (
		<>
			{updatableCore.length > 1 && (
				<div>
					<button
						type="button"
						onClick={() => updatableCore.forEach((p) => operations.coreUpdate(p.name))}
						className="text-xs px-3 py-1 rounded bg-[var(--accent-primary)]/20 text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/30 disabled:opacity-50 flex items-center gap-1"
						data-testid="pi-core-update-all"
					>
						<Icon path={coreUpdateAllSpinning ? mdiLoading : mdiArrowUpBold} size={0.55} spin={coreUpdateAllSpinning} className="fx-progress" />
						{t("common.updateAll", { count: updatableCore.length }, `Update All (${updatableCore.length})`)}
					</button>
				</div>
			)}
			{visibleCore.map((p) => (
				<div key={p.name} className="[&>div]:!px-0 [&>div]:!py-0 [&_.font-medium]:font-semibold pr-1">{renderCoreRow(p)}</div>
			))}
		</>
	);
	const renderGroups = () => {
		const sections =
			grouping === "kind"
				? ADDON_KIND_ORDER.map((k) => ({ key: k, title: addonKindLabel(k), features: shown.filter((f) => addonKindOf(f) === k), core: k === "package" && coreRowsShown }))
				: [{ key: "all", title: t("addons.group.all", undefined, "All add-ons"), features: shown, core: coreRowsShown }];
		return sections
			.filter((g) => g.features.length > 0 || g.core)
			.map((g) => {
				const count = g.features.length + (g.core ? visibleCore.length : 0);
				return (
					<Section key={g.key} title={`${g.title} ${count}`} testId={`addons-group-${g.key}`}>
						{g.core && renderCoreRows()}
						{g.features.map(renderFeatureRow)}
					</Section>
				);
			});
	};

	const tabLabel = (id: AddonsTab) => {
		switch (id) {
			case "installed":
				return t("addons.tab.installedPlain", undefined, "Installed");
			case "updates":
				return t("addons.tab.updates", { count: updateCount }, `Updates (${updateCount})`);
			case "discover":
				return t("addons.tab.browse", undefined, "Browse");
			case "issues":
				return issues.count > 0 ? `⚠ ${issues.count}` : "⚠";
		}
	};

	return (
		<div>
			{(() => {
				// "Check for updates" sits right of the page title (the shell's header slot); inline when mounted outside the shell.
				const actions = (
					<div className="flex items-center gap-2" data-testid="addons-header-actions">
						{status?.lastChecked && (
							<span className="text-[11px] font-normal text-[var(--text-secondary)]">
								{t("settings.lastChecked", { time: relativeTime(status.lastChecked, t) }, `Last checked: ${relativeTime(status.lastChecked, t)}`)}
							</span>
						)}
						<button
							type="button"
							onClick={() => {
								void refresh(true).catch(logRejection("UnifiedPackagesSection.refresh"));
								void handleCheckUpdates().catch(logRejection("UnifiedPackagesSection.checkNow"));
							}}
							disabled={isLoading || checkingUpdates}
							className="focus-ring inline-flex min-h-[32px] items-center gap-1.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
							data-testid="unified-pkg-check-now"
						>
							<Icon path={isLoading || checkingUpdates ? mdiLoading : mdiRefresh} size={0.55} spin={isLoading || checkingUpdates} className="fx-progress" />
							{isLoading || checkingUpdates ? t("common.checking", undefined, "Checking...") : t("addons.checkForUpdates", undefined, "Check for updates")}
						</button>
					</div>
				);
				return actionsSlot ? createPortal(actions, actionsSlot) : <div className="mb-3 flex justify-end">{actions}</div>;
			})()}

			{(error || catalog.error) && (
				<div className="mb-2 p-2 rounded border border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)] text-xs flex items-start gap-2">
					<Icon path={mdiAlertCircle} size={0.6} className="flex-shrink-0 mt-0.5" />
					<span>{error ?? catalog.error}</span>
				</div>
			)}

			{issues.count > 0 && (
				<SettingsNotice
					tone="warning"
					testId="addons-problems-notice"
					className="mb-3"
					actions={
						<button type="button" data-testid="addons-see-problems" onClick={() => setTab("issues")} className="focus-ring min-h-[32px] rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
							{t("addons.showThem", undefined, "Show them")}
						</button>
					}
				>
					{t("addons.needAttention", { count: issues.count }, `${issues.count} add-ons need attention.`)}
				</SettingsNotice>
			)}

			<div role="tablist" aria-label={t("addons.heading", undefined, "Add-ons")} className="mb-3 flex gap-1 border-b border-[var(--border-primary)]" data-testid="addons-tabs">
				{TABS.filter((id) => id !== "updates" || updateCount > 0 || tab === "updates").map((id) => (
					<button
						key={id}
						type="button"
						role="tab"
						id={`addons-tab-${id}`}
						aria-selected={tab === id}
						aria-label={id === "issues" && issues.count > 0 ? t("addons.needsAttentionTab", { count: issues.count }, `Needs attention: ${issues.count}`) : undefined}
						aria-controls={`addons-panel-${id}`}
						onClick={() => setTab(id)}
						data-testid={`addons-tab-${id}`}
						className={`focus-ring -mb-px flex min-h-[44px] items-center gap-1.5 border-b-2 px-3 text-[13px] cursor-pointer sm:min-h-[36px] ${
							tab === id
								? "border-[var(--accent-primary)] font-semibold text-[var(--text-primary)]"
								: "border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
						}`}
					>
						{id === "issues" && issues.count > 0 ? (
							<span className="inline-flex items-center gap-1 rounded-full border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-2 text-[11px] font-semibold text-[var(--severity-warning-fg)]">
								<Icon path={mdiAlertOutline} size={0.45} className="shrink-0" />
								{issues.count}
							</span>
						) : (
							tabLabel(id)
						)}
					</button>
				))}
			</div>

			{/* ── Installed ───────────────────────────────────────────── */}
			{tab === "installed" && (
				<div role="tabpanel" id="addons-panel-installed" aria-labelledby="addons-tab-installed">
					{toggle.reloadOffered && <AddonReloadBanner onDismiss={toggle.dismissReload} />}
					{toggle.pending && (
						<AddonToggleConfirm pending={toggle.pending} byId={toggle.byId} onConfirm={() => void toggle.confirm()} onCancel={toggle.cancel} />
					)}

					<AddonKindChips kind={kindFilter} counts={kindChipCounts} total={totalAll} onChange={setKindFilter} />
					<AddonSearchAndFilter
						text={filter.text}
						onText={(v) => setFilter((f) => ({ ...f, text: v }))}
						from={from}
						onFrom={setFrom}
						status={statusFilter}
						onStatus={setStatus}
						group={grouping}
						onGroup={setGrouping}
						counts={filterCounts}
					/>

					{nothingMatches && (
						<div className="mb-3 text-xs text-[var(--text-muted)]" data-testid="addons-no-match">
							<span>{t("addons.noMatch", undefined, "Nothing matches your filter.")}</span>{" "}
							<button type="button" onClick={clearFilters} className="text-[var(--accent-primary)] hover:underline cursor-pointer" data-testid="addons-clear-filter">
								{t("addons.clearFilter", undefined, "Clear filter")}
							</button>{" "}
							{filter.text.trim() !== "" && (
								<button
									type="button"
									onClick={() => window.dispatchEvent(new CustomEvent(ADDONS_NPM_SEARCH_EVENT, { detail: { query: filter.text.trim() } }))}
									className="text-[var(--accent-primary)] hover:underline cursor-pointer"
									data-testid="addons-npm-search-link"
								>
									{t("addons.searchNpm", { query: filter.text.trim() }, `Search npm for "${filter.text.trim()}"`)}
								</button>
							)}
						</div>
					)}

					{renderGroups()}
				</div>
			)}

			{tab === "installed" && fixtureCount > 0 && (
				<p data-testid="addons-fixtures-note" className="text-[12px] text-[var(--text-secondary)]">
					{showFixtures
						? t("addons.fixturesShown", undefined, "Test fixtures are shown because System › Developer › Show test fixtures is on.")
						: t("addons.fixturesHidden", { count: fixtureCount }, `${fixtureCount} test fixtures are hidden. Turn on System › Developer › Show test fixtures to list them.`)}
				</p>
			)}

			{/* ── Updates ─────────────────────────────────────────────── */}
			{tab === "updates" && (
				<div role="tabpanel" id="addons-panel-updates" aria-labelledby="addons-tab-updates">
					<AddonsUpdatesTab
						features={catalog.features}
						updates={updatesAvailable}
						checked={updateCheckDone}
						corePackages={hideCoreGroup ? [] : corePackages}
						statusFor={operations.statusFor}
						coreSource={piCoreSource}
						onUpdatePart={(source) => operations.update(source)}
						onUpdateCore={(name) => operations.coreUpdate(name)}
						renderPartRow={renderPartUpdateRow}
						renderCoreRow={renderCoreRow}
					/>
				</div>
			)}

			{/* ── Discover ────────────────────────────────────────────── */}
			{tab === "discover" && (
				<div role="tabpanel" id="addons-panel-discover" aria-labelledby="addons-tab-discover">
					<AddonsDiscoverTab hubOffSources={hubOffSources} />
				</div>
			)}

			{/* ── Issues ──────────────────────────────────────────────── */}
			{tab === "issues" && (
				<div role="tabpanel" id="addons-panel-issues" aria-labelledby="addons-tab-issues">
					<AddonsIssuesTab
						issues={issues}
						onCleaned={catalog.refresh}
						restartRequired={restartRequired}
						onRestartRequired={() => setRestartRequired(true)}
					/>
				</div>
			)}

			{readmePkg && (
				<PackageReadmeDialog
					pkg={readmePkg}
					installed={catalog.features.some((f) => f.packages.some((p) => p.source === `npm:${readmePkg.name}`))}
					onInstall={() => {
						operations.install(`npm:${readmePkg.name}`);
						setReadmePkg(null);
					}}
					onUninstall={() => {
						operations.remove(`npm:${readmePkg.name}`);
						setReadmePkg(null);
					}}
					onClose={() => setReadmePkg(null)}
				/>
			)}
			{movePickerSource && (
				<PinDirectoryDialog
					onPin={(targetCwd) => {
						const src = movePickerSource;
						setMovePickerSource(null);
						void operations
							.move(src, { fromScope: "global", toScope: "local", toCwd: targetCwd })
							.catch(logRejection("UnifiedPackagesSection.move"));
					}}
					onCancel={() => setMovePickerSource(null)}
				/>
			)}
			{whatsNewOpen && piChangelog.data && piPkg && (
				<WhatsNewDialog
					open={whatsNewOpen}
					response={piChangelog.data}
					displayName={piPkg.displayName}
					latestVersion={piPkg.latestVersion ?? piChangelog.data.to}
					onClose={() => setWhatsNewOpen(false)}
					onUpdate={() => operations.coreUpdate(piPkg?.name ?? PI_CORE_PKG)}
				/>
			)}
		</div>
	);
}
