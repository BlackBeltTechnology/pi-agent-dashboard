/**
 * Generic row component used by every group of the unified packages
 * Settings section (Core, Recommended Extensions, Other Packages).
 *
 * Visual language is derived from the original PiCoreVersionsSection
 * row (display name, source caption, badge, version pill, optional
 * Update). Generalized to take an optional kebab menu with Uninstall /
 * View README / Reset actions.
 *
 * See change: consolidate-packages-settings-ui.
 */

import {
	mdiAlertCircle,
	mdiAlertCircleOutline,
	mdiArrowUpBold,
	mdiCheckCircle,
	mdiClockOutline,
	mdiContentCopy,
	mdiDotsVertical,
	mdiInformationOutline,
	mdiLoading,
	mdiRestore,
	mdiSwapHorizontal,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useEffect, useId, useRef, useState } from "react";
import { usePopoverFlip } from "../../hooks/usePopoverFlip.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import type { SourceType } from "../../lib/package/package-classifier.js";
import { usePopoverBoundary } from "../../lib/state/PopoverBoundaryContext.js";
import { copyText } from "../../lib/util/clipboard.js";

export interface PackageRowProps {
	displayName: string;
	source: string;
	sourceType: SourceType;
	isBundled?: boolean;
	isDev?: boolean;
	/**
	 * True when the row is a source override: a recommended (npm-identity)
	 * package actually installed from a local/git checkout. Renders a compact
	 * `override` pill with an explanatory tooltip. Purely informational — does
	 * NOT gate or alter the Update affordance.
	 * See change: flag-package-source-overrides.
	 */
	isOverride?: boolean;
	currentVersion?: string;
	latestVersion?: string | null;
	updateAvailable?: boolean;
	busy?: boolean;
	/**
	 * This row's operation is enqueued behind a running one. Renders a
	 * `queued` pill and a "Queued" action label so the click the user just
	 * made is visibly accounted for rather than silently swallowed.
	 * See change: unify-pi-core-into-package-queue (D9).
	 */
	queued?: boolean;
	/**
	 * Disables ONLY the moveTracker-backed controls (Move, Reset to
	 * published) while any package operation is running.
	 *
	 * Why these and nothing else: every other control enqueues onto the
	 * source-keyed `packageQueue`, so a mid-flight click is safe — it becomes
	 * a visible `queued` entry. Move and Reset-to-npm bypass that queue
	 * (`moveTracker`, `lib/nav/move-tracker.ts`): they are `moveId`-keyed and
	 * carry partial-success semantics (install OK / remove failed), which do
	 * not fit the source-keyed `statusFor(source)` contract, so they cannot be
	 * queued without a second identity axis. Until they are migrated they take
	 * the server busy lock directly with no retry, so leaving them enabled
	 * would produce exactly the silent 409 this change exists to remove.
	 * See change: unify-pi-core-into-package-queue (D9).
	 */
	locked?: boolean;
	/** Tooltip explaining why `locked` disabled a control. */
	lockedReason?: string;
	progress?: string;
	error?: string;
	canUpdate?: boolean;
	canUninstall?: boolean;
	onUpdate?: () => void;
	onUninstall?: () => void;
	onViewReadme?: () => void;
	onReset?: () => void;
	/**
	 * Canonical published spec (`npm:<name>` / git URL) this row can reset TO.
	 * When set (with `onResetToNpm`), the source badge gains an accessible
	 * description naming this target and the ⋮ menu gains a "Reset to published
	 * version" item. Distinct from the generic `onReset` ("Reset (reinstall)").
	 * See change: reset-override-to-npm, addons-hub-declutter.
	 */
	publishedVariantSource?: string;
	/** Available version of `publishedVariantSource`; shown in the badge description and reset item label. */
	publishedVariantVersion?: string;
	/** Fires AFTER the user confirms the reset dialog. */
	onResetToNpm?: () => void;
	/**
	 * Move → button. Caller supplies the destination scope this row
	 * should offer; the button label is computed from `currentScope`.
	 * When undefined, no Move button is rendered.
	 * See change: unify-package-management-ui.
	 */
	onMove?: () => void;
	/** The scope this row currently lives in. Used to label the Move button. */
	currentScope?: "global" | "local";
	/** Hint for the Move button label/tooltip. Defaults to the opposite of `currentScope`. */
	moveDestinationScope?: "global" | "local";
	/** When true, the Move button renders disabled with a tooltip. */
	moveDisabledReason?: string;
	/**
	 * Number of breaking changes between the row's currentVersion and
	 * latestVersion. Used for the breaking-state tooltip text. Hidden
	 * tooltip detail when undefined / 0.
	 * See change: pi-update-whats-new-panel.
	 */
	breakingChangeCount?: number;
	/**
	 * Drives the what's-new icon's visual state and visibility.
	 * - `"breaking"` — amber alert-circle, warning tooltip with count.
	 * - `"info"` — muted information-outline, neutral "View what's new" tooltip.
	 * - `undefined` — icon hidden.
	 * See change: improve-pi-update-detection.
	 */
	whatsNewKind?: "breaking" | "info";
	/**
	 * Click handler for the what's-new icon. Caller opens its
	 * `WhatsNewDialog` here. Required for the icon to render.
	 * See change: pi-update-whats-new-panel.
	 */
	onShowWhatsNew?: () => void;
	/**
	 * Add-ons rows (mock `settings-add-ons`): the right column is one fixed slot pair
	 * [status][⋮] like every feature row — `Always on` in the switch slot, the Update
	 * action and *What's new* live in the ⋮ menu, and an `Update available` pill sits
	 * next to the title. Default (Updates tab) keeps the inline Update button.
	 * See change: redesign-settings-ux-and-onboarding.
	 */
	rowActionsInMenu?: boolean;
	testId?: string;
}

const SOURCE_BADGE_STYLE: Record<SourceType, string> = {
	npm: "border-[var(--border-secondary)] text-[var(--text-muted)]",
	git: "border-purple-500/40 text-purple-400",
	local: "border-teal-500/40 text-teal-400",
	global: "border-blue-500/40 text-blue-400",
};

function Badge({ children, className = "" }: { children: React.ReactNode; className?: string }) {
	return (
		<span
			className={`text-[10px] px-1.5 py-0.5 rounded border ${className}`}
		>
			{children}
		</span>
	);
}

export function PackageRow({
	displayName,
	source,
	sourceType,
	isBundled,
	isDev,
	isOverride,
	currentVersion,
	latestVersion,
	updateAvailable,
	busy,
	queued,
	locked,
	lockedReason,
	progress,
	error,
	canUpdate = true,
	canUninstall = false,
	onUpdate,
	onUninstall,
	onViewReadme,
	onReset,
	publishedVariantSource,
	publishedVariantVersion,
	onResetToNpm,
	onMove,
	currentScope,
	moveDestinationScope,
	moveDisabledReason,
	breakingChangeCount,
	whatsNewKind,
	onShowWhatsNew,
	rowActionsInMenu,
	testId,
}: PackageRowProps) {
	const [menuOpen, setMenuOpen] = useState(false);
	const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
	const canResetToNpm = !!publishedVariantSource && !!onResetToNpm;
	const overrideDescId = useId();
	// One source line + badge; the published target and version live in the
	// badge's accessible description and the ⋮ reset item. Version omitted when
	// unknown. See change: addons-hub-declutter (D5).
	const overrideDescription = canResetToNpm
		? publishedVariantVersion
			? i18nT(
					"packages.localOverrideDescriptionVersion",
					{ target: publishedVariantSource, version: publishedVariantVersion },
					`Runs from local source. Published version: ${publishedVariantSource} ${publishedVariantVersion}.`,
				)
			: i18nT(
					"packages.localOverrideDescription",
					{ target: publishedVariantSource },
					`Runs from local source. Published version: ${publishedVariantSource}.`,
				)
		: undefined;
	const menuRef = useRef<HTMLDivElement | null>(null);
	const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
	// The `right-0` menu can render in a narrow pi-resources list pane; measure
	// against it when a provider supplies the pane (else viewport). See change:
	// fix-popover-container-clip.
	const boundaryRef = usePopoverBoundary();
	const {
		flipUp: menuFlipUp,
		maxHeight: menuMaxHeight,
		minHeight: menuMinHeight,
		anchorRight: menuAnchorRight,
		maxWidth: menuMaxWidth,
	} = usePopoverFlip(menuTriggerRef, { open: menuOpen, estimatedWidth: 160, boundaryRef });

	useEffect(() => {
		if (!menuOpen) return;
		const onDocClick = (e: MouseEvent) => {
			if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
				setMenuOpen(false);
			}
		};
		document.addEventListener("mousedown", onDocClick);
		return () => document.removeEventListener("mousedown", onDocClick);
	}, [menuOpen]);

	const destScope = moveDestinationScope ?? (currentScope === "global" ? "local" : "global");
	const showMove = !!onMove;
	const moveLabel = `Move → ${destScope === "global" ? "Global" : "Local"}`;

	const hasMenu =
		(canUninstall && !!onUninstall) ||
		!!onViewReadme ||
		!!onReset ||
		showMove ||
		canResetToNpm ||
		// Add-ons rows fold Update + What's new into the menu so the right column
		// stays one aligned slot pair. See change: redesign-settings-ux-and-onboarding.
		// Always true in Add-ons mode: the ⋮ must exist in every row so the action
		// column is one column (it also carries "Copy details").
		rowActionsInMenu;

	return (
		<div
			className="py-1.5 px-2 rounded hover:bg-[var(--bg-hover)] text-xs"
			data-testid={testId}
		>
			<div className="flex items-center justify-between gap-2">
				<div className="min-w-0 flex-1">
					<div className="flex items-center gap-2 flex-wrap">
						<span className="text-[var(--text-primary)] font-medium">{displayName}</span>
						{rowActionsInMenu && (
							<span
								className="text-[11px] text-[var(--text-secondary)]"
								title={`${source}${currentVersion ? ` · ${currentVersion}` : ""}${latestVersion ? ` → ${latestVersion}` : ""}`}
								aria-hidden
							>
								ⓘ
							</span>
						)}
						{/* Add-ons rows: the source moves into the ⓘ tip (mock shows only name + ⓘ + pill). */}
						{!rowActionsInMenu && (
							<span
								className={`text-[10px] px-1.5 py-0.5 rounded border ${SOURCE_BADGE_STYLE[sourceType]}`}
								title={overrideDescription}
								aria-describedby={overrideDescription ? overrideDescId : undefined}
								data-testid={testId ? `${testId}-source-badge` : undefined}
							>
								{sourceType}
							</span>
						)}
						{overrideDescription && (
							<span id={overrideDescId} className="sr-only">
								{overrideDescription}
							</span>
						)}
						{queued && (
							<Badge className="border-[var(--accent-primary)]/40 text-[var(--accent-primary)]">
								<span
									className="flex items-center gap-0.5"
									data-testid={testId ? `${testId}-queued` : undefined}
								>
									<Icon path={mdiClockOutline} size={0.4} />
									{i18nT("common.queued", undefined, "Queued")}
								</span>
							</Badge>
						)}
						{isBundled && (
							<Badge className="border-amber-500/40 text-amber-400">bundled</Badge>
						)}
						{/* Mock `settings-add-ons`: the update state is a pill beside the name, not text at the right edge. */}
						{rowActionsInMenu && updateAvailable && canUpdate && (
							<span
								className="inline-flex items-center gap-1 rounded-full border border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] px-2 text-[11px] font-semibold text-[var(--severity-info-fg)]"
								data-testid={testId ? `${testId}-update-pill` : undefined}
								title={
									currentVersion && latestVersion
										? `${currentVersion} → ${latestVersion}`
										: i18nT("common.updateAvailable", undefined, "Update available")
								}
							>
								<Icon path={mdiArrowUpBold} size={0.4} />
								{i18nT("common.updateAvailable", undefined, "Update available")}
							</span>
						)}
						{/* The Update action lives in the ⋮ menu in this mode, so the running
						    state stays visible on the row itself. */}
						{rowActionsInMenu && busy && (
							<span
								className="inline-flex items-center gap-1 rounded-full border border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] px-2 text-[11px] font-semibold text-[var(--severity-info-fg)]"
								data-testid={testId ? `${testId}-busy` : undefined}
							>
								<Icon path={mdiLoading} size={0.4} spin />
								{i18nT("common.updating", undefined, "Updating…")}
							</span>
						)}
						{isOverride && (
							<span
								className="text-[10px] px-1.5 py-0.5 rounded border border-amber-500/50 text-amber-400 bg-amber-500/10"
								title={`Declared as npm:${displayName} but installed from a ${sourceType} source`}
								aria-label={`Declared as npm:${displayName} but installed from a ${sourceType} source`}
								data-testid={testId ? `${testId}-override` : undefined}
							>
								override
							</span>
						)}
						{isDev && (
							<span className="text-[10px] italic text-[var(--text-muted)]">dev</span>
						)}
					</div>
					{/* Add-ons rows keep the mock's one-line anatomy: name + ⓘ + pill (the source
					    line moves into the ⓘ tip). See change: redesign-settings-ux-and-onboarding. */}
					{!rowActionsInMenu && (
						<code className="text-[10px] text-[var(--text-muted)] font-mono break-all">{source}</code>
					)}
				</div>
				<div className="flex shrink-0 items-center gap-1.5">
					{!rowActionsInMenu && updateAvailable && currentVersion && latestVersion ? (
						<span className="text-[10px] text-[var(--text-muted)]">
							<span className="text-[var(--text-secondary)]">{currentVersion}</span>
							{" → "}
							<span className="text-[var(--accent-primary)]">{latestVersion}</span>
						</span>
					) : !rowActionsInMenu && currentVersion ? (
						<span className="text-[10px] text-[var(--text-muted)] flex items-center gap-1">
							<Icon path={mdiCheckCircle} size={0.45} className="text-green-500" />
							{currentVersion}
							{latestVersion === null && (
								<span className="italic">{i18nT("providers.registryUnreachable", undefined, "(registry unreachable)")}</span>
							)}
						</span>
					) : null}
					{rowActionsInMenu && (
						<div className="flex w-[68px] justify-end">
							<span className="text-[12px] text-[var(--text-secondary)]">
								{i18nT("addons.alwaysOn", undefined, "Always on")}
							</span>
						</div>
					)}
					{!rowActionsInMenu && whatsNewKind && onShowWhatsNew && (
						<button
							onClick={onShowWhatsNew}
							title={
								whatsNewKind === "breaking"
									? `${breakingChangeCount ?? 1} breaking change${(breakingChangeCount ?? 1) === 1 ? "" : "s"} since your version`
									: "View what's new"
							}
							aria-label={
								whatsNewKind === "breaking"
									? "Breaking changes since your version \u2014 click for details"
									: "View what's new \u2014 click to see release notes"
							}
							className={
								whatsNewKind === "breaking"
									? "p-0.5 rounded text-amber-400 hover:bg-amber-500/10"
									: "p-0.5 rounded text-[var(--text-muted)] hover:text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
							}
							data-testid={testId ? `${testId}-whats-new` : undefined}
						>
							<Icon
								path={whatsNewKind === "breaking" ? mdiAlertCircleOutline : mdiInformationOutline}
								size={0.5}
							/>
						</button>
					)}
					{!rowActionsInMenu && updateAvailable && canUpdate && onUpdate && (
						// Disabled only while THIS row's own op is pending (running or
						// queued) — never because some other row is busy. A click during
						// another op enqueues and surfaces as `queued`, so the button
						// stays live. See change: unify-pi-core-into-package-queue (D9).
						<button
							onClick={onUpdate}
							disabled={busy || queued}
							title={queued ? i18nT("packages.queuedHint", undefined, "Waiting for the current operation to finish") : undefined}
							className="px-2 py-0.5 rounded bg-[var(--accent-primary)]/20 text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/30 disabled:opacity-50 flex items-center gap-1"
							data-testid={testId ? `${testId}-update` : undefined}
						>
							{busy ? (
								<Icon path={mdiLoading} size={0.45} spin />
							) : queued ? (
								<Icon path={mdiClockOutline} size={0.45} />
							) : (
								<Icon path={mdiArrowUpBold} size={0.45} />
							)}
							{queued
								? i18nT("common.queued", undefined, "Queued")
								: i18nT("common.update", undefined, "Update")}
						</button>
					)}
					{hasMenu && (
						<div ref={menuRef} className="relative flex w-8 justify-center">
							<button
								ref={menuTriggerRef}
								onClick={() => setMenuOpen((v) => !v)}
								className="p-1 rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
								title={i18nT("common.moreActions", undefined, "More actions")}
								data-testid={testId ? `${testId}-menu` : undefined}
							>
								<Icon path={mdiDotsVertical} size={0.55} />
							</button>
							{menuOpen && (
								<div
									style={{ maxHeight: menuMaxHeight, minHeight: menuMinHeight, maxWidth: menuMaxWidth }}
									className={`absolute z-10 min-w-[160px] overflow-y-auto rounded border border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-lg py-1 text-xs ${
										menuAnchorRight ? "right-0" : "left-0"
									} ${menuFlipUp ? "bottom-full mb-1" : "top-full mt-1"}`}
								>
									{rowActionsInMenu && (
										<button
											className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
											onClick={() => { setMenuOpen(false); void copyText(`${displayName} · ${source}${currentVersion ? ` · ${currentVersion}` : ""}`); }}
											data-testid={testId ? `${testId}-copy` : undefined}
										>
											<Icon path={mdiContentCopy} size={0.45} />
											{i18nT("providers.copyDetails", undefined, "Copy details")}
										</button>
									)}
									{/* Add-ons rows: the two actions that used to sit at the right edge are menu items. */}
									{rowActionsInMenu && updateAvailable && canUpdate && onUpdate && (
										<button
											className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
											disabled={busy || queued}
											onClick={() => { setMenuOpen(false); onUpdate(); }}
											data-testid={testId ? `${testId}-update` : undefined}
										>
											<Icon path={busy ? mdiLoading : mdiArrowUpBold} size={0.45} spin={busy} />
											{queued ? i18nT("common.queued", undefined, "Queued") : i18nT("common.update", undefined, "Update")}
										</button>
									)}
									{rowActionsInMenu && whatsNewKind && onShowWhatsNew && (
										<button
											className="flex w-full items-center gap-1.5 px-3 py-1.5 text-left text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
											onClick={() => { setMenuOpen(false); onShowWhatsNew(); }}
											data-testid={testId ? `${testId}-whats-new` : undefined}
										>
											<Icon path={whatsNewKind === "breaking" ? mdiAlertCircleOutline : mdiInformationOutline} size={0.45} />
											{i18nT("common.whatsNew", undefined, "What's new")}
										</button>
									)}
									{showMove && (
										<button
											className="block w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
											disabled={!!moveDisabledReason || busy || locked}
											title={moveDisabledReason ?? (locked ? lockedReason : undefined)}
											onClick={() => { setMenuOpen(false); onMove?.(); }}
											data-testid={testId ? `${testId}-move` : undefined}
										>
											<Icon path={mdiSwapHorizontal} size={0.45} />
											{moveLabel}
										</button>
									)}
									{onViewReadme && (
										<button
											className="block w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
											onClick={() => { setMenuOpen(false); onViewReadme(); }}
										>
											{i18nT("common.viewReadme", undefined, "View README")}
										</button>
									)}
									{canResetToNpm && (
										<button
											className="block w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-1.5"
											disabled={busy || locked}
											title={locked ? lockedReason : undefined}
											onClick={() => { setMenuOpen(false); setResetConfirmOpen(true); }}
											data-testid={testId ? `${testId}-reset-to-published` : undefined}
										>
											<Icon path={mdiRestore} size={0.45} />
											{publishedVariantVersion
												? i18nT(
														"packages.resetToPublishedVersion",
														{ version: publishedVariantVersion },
														`Reset to published version (${publishedVariantVersion})`,
													)
												: i18nT("packages.resetToPublished", undefined, "Reset to published version")}
										</button>
									)}
									{onReset && (
										<button
											className="block w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] text-[var(--text-primary)]"
											onClick={() => { setMenuOpen(false); onReset(); }}
										>
											{i18nT("packages.resetReinstall", undefined, "Reset (reinstall)")}
										</button>
									)}
									{canUninstall && onUninstall && (
										<button
											className="block w-full text-left px-3 py-1.5 hover:bg-red-400/10 text-red-400"
											onClick={() => { setMenuOpen(false); onUninstall(); }}
										>
											{i18nT("packages.uninstall", undefined, "Uninstall")}
										</button>
									)}
								</div>
							)}
						</div>
					)}
				</div>
			</div>
			{busy && progress && (
				<div className="text-[10px] text-[var(--text-muted)] font-mono mt-0.5 truncate" title={progress}>
					{progress}
				</div>
			)}
			{error && (
				<div className="text-[10px] text-red-400 mt-0.5 flex items-start gap-1">
					<Icon path={mdiAlertCircle} size={0.4} className="flex-shrink-0 mt-0.5" />
					<span>{error}</span>
				</div>
			)}
			{resetConfirmOpen && canResetToNpm && (
				<div
					className="mt-1 px-2 py-1.5 rounded border border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-[11px]"
					data-testid={testId ? `${testId}-reset-confirm` : undefined}
				>
					<div className="text-[var(--text-primary)] mb-1">
						{i18nT(
							"packages.resetConfirmBody",
							undefined,
							"This discards your local checkout link and installs the published version. Your working-tree files are not deleted \u2014 only the packages[] link is removed. The published version installs first.",
						)}
					</div>
					<div className="font-mono text-[10px] text-[var(--text-muted)] mb-2 break-all">
						<span className="text-red-400">{source}</span>
						{" \u2192 "}
						<span className="text-[var(--accent-primary)]">{publishedVariantSource}</span>
					</div>
					<div className="flex items-center gap-2 justify-end">
						<button
							onClick={() => setResetConfirmOpen(false)}
							className="px-2 py-0.5 rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
							data-testid={testId ? `${testId}-reset-confirm-cancel` : undefined}
						>
							{i18nT("common.cancel", undefined, "Cancel")}
						</button>
						<button
							onClick={() => { setResetConfirmOpen(false); onResetToNpm?.(); }}
							className="px-2 py-0.5 rounded bg-[var(--accent-primary)]/20 text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/30"
							data-testid={testId ? `${testId}-reset-confirm-accept` : undefined}
						>
							{i18nT("packages.resetToNpm", undefined, "Reset to npm")}
						</button>
					</div>
				</div>
			)}
		</div>
	);
}
