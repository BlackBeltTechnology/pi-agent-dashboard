/**
 * One row per Add-ons feature: name, origin badge, part chips, version/update
 * per package part, a switch-styled `role="checkbox"` (so a `partial` feature
 * can expose `aria-checked="mixed"`), a `⋮` menu with per-part actions (Update lives in Details) and an
 * expander showing "For the AI agent (pi)" / "For this dashboard".
 *
 * See change: addons-hub-feature-catalog (spec: addons-feature-catalog ›
 * The Installed tab SHALL render one row per feature).
 */
import { SettingsActionError } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { AddonFeature, AddonPackagePart } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import {
	mdiAlertCircle,
	mdiArrowUpBold,
	mdiClockOutline,
	mdiDotsVertical,
	mdiLoading,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useId, useRef, useState } from "react";
import { isLocalSourceFeature, originBadgeLabel, partLocalDescription } from "../../lib/addons/addon-feature-helpers.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { platformLabel } from "../../lib/plugin-platform-label.js";
import { ConfirmDialog, HelpTip } from "../settings/kit/index.js";
import { rowAnchorId } from "./AddonToggleConfirm.js";

export interface AddonFeatureRowProps {
	feature: AddonFeature;
	/** Package sources with an available update (client overlay). */
	updates: ReadonlySet<string>;
	/** Per-source operation state from the package queue. */
	statusFor: (source: string) => string;
	/** Per-source operation message; an errored op shows it under the row. */
	messageFor?: (source: string) => string;
	/** The switch is busy (dry run / toggle in flight). */
	toggling: boolean;
	error?: string;
	onToggle: () => void;
	onUpdate: (source: string) => void;
	onUninstall: (source: string) => void;
	onMove: (source: string) => void;
	onResetToPublished: (source: string) => void;
	/** Opens the read-only package details form for one package part. See change: addons-package-details-dialog. */
	onOpenDetails?: (part: AddonPackagePart) => void;
	onOpenSettings?: (pluginId: string) => void;
	/** Feature ids of requirements, to link from the dashboard panel. */
	featureName: (id: string) => string;
}

const PILL_INFO = "inline-flex items-center rounded-full border border-[var(--severity-info-border)] bg-[var(--severity-info-bg)] px-2 text-[11px] font-semibold text-[var(--severity-info-fg)]";
const PILL_WARN = "inline-flex items-center rounded-full border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] px-2 text-[11px] font-semibold text-[var(--severity-warning-fg)]";

const partName = (p: AddonPackagePart) => p.packageName ?? p.source.replace(/^npm:/, "").split(/[\\/]/).filter(Boolean).pop() ?? p.source;

export function AddonFeatureRow(props: AddonFeatureRowProps) {
	const { feature: f, updates, statusFor, toggling, error } = props;
	const [expanded, setExpanded] = useState(false);
	const [menuOpen, setMenuOpen] = useState(false);
	const [resetFor, setResetFor] = useState<AddonPackagePart | null>(null);
	const [uninstallFor, setUninstallFor] = useState<AddonPackagePart | null>(null);
	const menuRef = useRef<HTMLDivElement | null>(null);
	const menuButtonRef = useRef<HTMLButtonElement | null>(null);
	// Move / Reset queue on the server: disabled only while this part's own job is pending.
	const partPending = (p: AddonPackagePart) => {
		const s = statusFor(p.source);
		return s === "queued" || s === "running";
	};
	const panelId = useId();
	const descId = useId();

	useEffect(() => {
		if (!menuOpen) return;
		const onDown = (e: MouseEvent) => {
			if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
		};
		document.addEventListener("mousedown", onDown);
		return () => document.removeEventListener("mousedown", onDown);
	}, [menuOpen]);

	const toggleable = f.kind !== "core";
	const multi = f.packages.length > 1;
	const updatable = f.packages.filter((p) => updates.has(p.source));
	const anyBusy = f.packages.some((p) => ["running", "queued"].includes(statusFor(p.source)));
	const pkgItems = f.packages;
	const label = (base: string, p: AddonPackagePart) => (multi ? `${base} — ${partName(p)}` : base);
	const stateAttr = f.state === "partial" ? "mixed" : f.state === "on";
	const localDescriptions = f.packages.map(partLocalDescription).filter((d): d is string => !!d);

	return (
		<div id={rowAnchorId(f.id)} className="text-[13px]" data-testid={`addon-row-${f.id}`} data-state={f.state}>
			<div className="flex min-h-[44px] items-center gap-3">
				<div className="min-w-0 flex-1">
					<div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
						<span className="font-semibold text-[var(--text-primary)]">{f.displayName}</span>
						<HelpTip label={f.displayName}>
							<span data-testid={`addon-origin-${f.id}`}>
								{f.packages.map((p) => p.version).filter(Boolean).join(" · ")}
								{f.packages.some((p) => p.version) ? " · " : ""}
								{i18nT("addons.row.from", { origin: originBadgeLabel(f) }, `from ${originBadgeLabel(f)}`)}.
							</span>
						</HelpTip>
						{isLocalSourceFeature(f) && (
							<span
								className={PILL_INFO}
								title={localDescriptions.join(" ") || undefined}
								aria-describedby={localDescriptions.length ? descId : undefined}
								data-testid={`addon-local-${f.id}`}
							>
								{i18nT("addons.localSource", undefined, "Local source")}
							</span>
						)}
						{f.plugin?.unsupportedPlatform && (
							<span className={PILL_INFO} data-testid={`addon-unsupported-${f.id}`}>
								{i18nT("addons.notAvailableOn", { os: platformLabel(f.plugin.hostPlatform) }, `Not available on ${platformLabel(f.plugin.hostPlatform)}`)}
							</span>
						)}
						{!f.plugin?.unsupportedPlatform && (f.plugin?.missingRequirements.length ?? 0) > 0 && (
							<span className={PILL_WARN} data-testid={`addon-needs-setup-${f.id}`}>
								{i18nT("addons.needsSetup", undefined, "Needs setup")}
							</span>
						)}
						{localDescriptions.length > 0 && (
							<span id={descId} className="sr-only">
								{localDescriptions.join(" ")}
							</span>
						)}
						{anyBusy && (
							<span className="flex items-center gap-0.5 text-[11px] text-[var(--accent-primary)]" data-testid={`addon-queued-${f.id}`}>
								<Icon path={mdiClockOutline} size={0.4} />
								{i18nT("common.queued", undefined, "Queued")}
							</span>
						)}
						{f.state === "partial" && (
							<span className={PILL_WARN} data-testid={`addon-partial-${f.id}`}>
								{i18nT("addons.partlyOn", undefined, "partly on")}
							</span>
						)}
					</div>
					{f.description && <div className="mt-0.5 truncate text-[12px] text-[var(--text-secondary)]" title={f.description}>{f.description}</div>}
				</div>
				{/* Fixed-width slots: update · switch · ⋮ — every row, so the columns line up. */}
				<div className="flex shrink-0 items-center gap-1.5">
					{updatable.length > 0 && (
						<button
							type="button"
							onClick={() => {
								for (const p of updatable) props.onUpdate(p.source);
							}}
							disabled={anyBusy}
							className="focus-ring flex min-h-[28px] items-center gap-1 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2 text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:opacity-50"
							data-testid={`addon-update-${f.id}`}
						>
							<Icon path={anyBusy ? mdiLoading : mdiArrowUpBold} size={0.45} spin={anyBusy} />
							{i18nT("common.update", undefined, "Update")}
						</button>
					)}
					<div className="flex w-[68px] justify-end">
						{!toggleable && <span className="text-[12px] text-[var(--text-secondary)]">{i18nT("addons.alwaysOn", undefined, "Always on")}</span>}
						{toggleable && (
							<button
								type="button"
								role="checkbox"
								aria-checked={stateAttr}
								aria-label={f.displayName}
								disabled={toggling}
								onClick={props.onToggle}
								data-testid={`addon-switch-${f.id}`}
								className={`focus-ring relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
									f.state === "on" ? "bg-[var(--accent-blue)]" : f.state === "partial" ? "bg-[var(--severity-warning-fg)]" : "bg-[var(--border-secondary)]"
								}`}
							>
								<span
									className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow transition-transform ${
										f.state === "on" ? "translate-x-[18px]" : f.state === "partial" ? "translate-x-[11px]" : "translate-x-[3px]"
									}`}
								/>
							</button>
						)}
					</div>
					<div ref={menuRef} className="relative flex w-8 justify-center">
						<button
							ref={menuButtonRef}
							type="button"
							onClick={() => setMenuOpen((v) => !v)}
							aria-haspopup="menu"
							aria-expanded={menuOpen}
							className="focus-ring inline-flex size-8 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
							title={i18nT("common.moreActions", undefined, "More actions")}
							aria-label={i18nT("common.moreActions", undefined, "More actions")}
							data-testid={`addon-menu-${f.id}`}
						>
							<Icon path={mdiDotsVertical} size={0.65} />
						</button>
						{menuOpen && (
							<div
								role="menu"
								className="absolute right-0 top-full z-10 mt-1 min-w-[180px] rounded border border-[var(--border-secondary)] bg-[var(--bg-secondary)] py-1 text-xs shadow-lg"
							>
								{f.plugin?.hasSettings && props.onOpenSettings && (
									<MenuItem onClick={() => { setMenuOpen(false); props.onOpenSettings?.(f.plugin?.id as string); }}>
										{i18nT("addons.menu.settings", undefined, "Settings")}
									</MenuItem>
								)}
								<MenuItem testId={`addon-expand-${f.id}`} onClick={() => { setMenuOpen(false); setExpanded((v) => !v); }}>
									{expanded ? i18nT("addons.menu.hideDetails", undefined, "Hide details") : i18nT("addons.menu.details", undefined, "Details")}
								</MenuItem>
								{pkgItems.map((p) => {
										return (
											<div key={p.identity}>
												{props.onOpenDetails && (
													<MenuItem
														testId={`addon-package-details-${f.id}`}
														onClick={() => {
															setMenuOpen(false);
															// The menu item unmounts: the form returns focus to the ⋮ button.
															menuButtonRef.current?.focus();
															props.onOpenDetails?.(p);
														}}
													>
														{label(i18nT("packages.packageDetails", undefined, "Package details"), p)}
													</MenuItem>
												)}
												{f.kind !== "core" && (
												<MenuItem
													disabled={partPending(p)}
													testId={`addon-move-${f.id}`}
													onClick={() => { setMenuOpen(false); props.onMove(p.source); }}
												>
													{label(i18nT("addons.menu.moveLocal", undefined, "Move → Local"), p)}
												</MenuItem>
												)}
												{p.publishedVariantSource && (
													<MenuItem
														disabled={partPending(p)}
														testId={`addon-reset-${f.id}`}
														onClick={() => { setMenuOpen(false); setResetFor(p); }}
													>
														{label(
															p.publishedVariantVersion
																? i18nT("packages.resetToPublishedVersion", { version: p.publishedVariantVersion }, `Reset to published version (${p.publishedVariantVersion})`)
																: i18nT("packages.resetToPublished", undefined, "Reset to published version"),
															p,
														)}
													</MenuItem>
												)}
												{f.kind !== "core" && (
													<MenuItem danger onClick={() => { setMenuOpen(false); setUninstallFor(p); }}>
														{label(i18nT("packages.uninstall", undefined, "Uninstall"), p)}
													</MenuItem>
												)}
											</div>
										);
									})}
							</div>
						)}
					</div>
				</div>
			</div>
			{error && (
				<div role="alert" className="text-[10px] text-red-400 mt-0.5 flex items-start gap-1">
					<Icon path={mdiAlertCircle} size={0.4} className="flex-shrink-0 mt-0.5" />
					<span>{error}</span>
				</div>
			)}
			{f.packages.map((p) => {
				const msg = statusFor(p.source) === "error" ? props.messageFor?.(p.source) : undefined;
				return msg ? <SettingsActionError key={p.source} id={`addon-err-${f.id}`} testId="addon-action-error">{msg}</SettingsActionError> : null;
			})}
			{uninstallFor && (
				<ConfirmDialog
					title={`Uninstall ${multi ? partName(uninstallFor) : f.displayName}?`}
					body="It stops working right away and its files are removed. Install it again from Browse."
					confirmLabel="Uninstall"
					onCancel={() => setUninstallFor(null)}
					onConfirm={() => { const src = uninstallFor.source; setUninstallFor(null); props.onUninstall(src); }}
				/>
			)}
			{resetFor && (
				<div className="mt-1 px-2 py-1.5 rounded border border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-[11px]" data-testid={`addon-reset-confirm-${f.id}`}>
					<div className="text-[var(--text-primary)] mb-1">
						{i18nT(
							"packages.resetConfirmBody",
							undefined,
							"This discards your local checkout link and installs the published version. Your working-tree files are not deleted — only the packages[] link is removed. The published version installs first.",
						)}
					</div>
					<div className="font-mono text-[10px] text-[var(--text-muted)] mb-2 break-all">
						<span className="text-red-400">{resetFor.source}</span>
						{" → "}
						<span className="text-[var(--accent-primary)]">{resetFor.publishedVariantSource}</span>
					</div>
					<div className="flex items-center gap-2 justify-end">
						<button type="button" onClick={() => setResetFor(null)} className="px-2 py-0.5 rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]">
							{i18nT("common.cancel", undefined, "Cancel")}
						</button>
						<button
							type="button"
							onClick={() => { const s = resetFor.source; setResetFor(null); props.onResetToPublished(s); }}
							className="px-2 py-0.5 rounded bg-[var(--accent-primary)]/20 text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/30"
							data-testid={`addon-reset-accept-${f.id}`}
						>
							{i18nT("packages.resetToNpm", undefined, "Reset to npm")}
						</button>
					</div>
				</div>
			)}
			<div id={panelId} hidden={!expanded} className="mt-2 grid grid-cols-1 md:grid-cols-2 gap-2" data-testid={`addon-panels-${f.id}`}>
				{expanded && <FeaturePanels feature={f} featureName={props.featureName} updates={updates} onUpdatePart={(p) => props.onUpdate(p.source)} />}
			</div>
		</div>
	);
}

function MenuItem({
	children,
	onClick,
	disabled,
	title,
	danger,
	testId,
}: {
	children: React.ReactNode;
	onClick: () => void;
	disabled?: boolean;
	title?: string;
	danger?: boolean;
	testId?: string;
}) {
	return (
		<button
			type="button"
			role="menuitem"
			disabled={disabled}
			title={title}
			onClick={onClick}
			data-testid={testId}
			className={`block w-full text-left px-3 py-1.5 hover:bg-[var(--bg-hover)] disabled:opacity-50 disabled:cursor-not-allowed ${danger ? "text-red-400" : "text-[var(--text-primary)]"}`}
		>
			{children}
		</button>
	);
}

function FeaturePanels({
	feature: f,
	featureName,
	updates,
	onUpdatePart,
}: {
	feature: AddonFeature;
	featureName: (id: string) => string;
	updates: ReadonlySet<string>;
	onUpdatePart: (part: AddonPackagePart) => void;
}) {
	const delivered = originBadgeLabel(f);
	return (
		<>
			<section className="rounded border border-[var(--border-secondary)] p-2" data-testid={`addon-panel-agent-${f.id}`}>
				<h4 className="text-[11px] font-semibold text-[var(--text-primary)] mb-1">{i18nT("addons.panel.agent", undefined, "For the AI agent (pi)")}</h4>
				{f.packages.length === 0 && f.kind !== "core" ? (
					<p className="text-[11px] text-[var(--text-muted)]">{i18nT("addons.panel.noAgentPart", undefined, "Nothing for the AI agent.")}</p>
				) : (
					<ul className="space-y-1">
						{f.packages.map((p) => (
							<li key={p.identity} className="text-[11px] text-[var(--text-secondary)]">
								<code className="font-mono text-[10px] break-all">{p.source}</code>
								{updates.has(p.source) && (
									<button
										type="button"
										onClick={() => onUpdatePart(p)}
										className="focus-ring ml-2 inline-flex items-center gap-1 rounded border border-[var(--border-secondary)] px-1.5 text-[11px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
										data-testid={`addon-part-update-${p.source}`}
									>
										<Icon path={mdiArrowUpBold} size={0.4} />
										{i18nT("common.update", undefined, "Update")}
									</button>
								)}
								{p.publishedVariantSource && (
									<div className="text-[10px] text-[var(--text-muted)]">
										{i18nT("addons.panel.published", { target: p.publishedVariantSource }, `Published: ${p.publishedVariantSource}`)}
									</div>
								)}
								<div className="text-[10px] text-[var(--text-muted)]">
									{p.contents.extensions} {i18nT("addons.part.extension", undefined, "extension")} · {p.contents.skills}{" "}
									{i18nT("addons.part.skills", undefined, "skills")} · {p.contents.prompts} {i18nT("addons.part.prompts", undefined, "prompts")} · {p.contents.themes}{" "}
									{i18nT("addons.part.themes", undefined, "themes")}
								</div>
							</li>
						))}
					</ul>
				)}
				{f.bridge && (
					<p className="text-[10px] text-[var(--text-muted)] mt-1" data-testid={`addon-bridge-${f.id}`}>
						{i18nT("addons.panel.bridge", undefined, "bridge — managed by the dashboard")}:{" "}
						<code className="font-mono break-all">{f.bridge.path}</code>
					</p>
				)}
				<p className="text-[10px] text-[var(--text-muted)] mt-1">{i18nT("addons.panel.deliveredBy", { who: delivered }, `Delivered by: ${delivered}`)}</p>
			</section>
			<section className="rounded border border-[var(--border-secondary)] p-2" data-testid={`addon-panel-dashboard-${f.id}`}>
				<h4 className="text-[11px] font-semibold text-[var(--text-primary)] mb-1">{i18nT("addons.panel.dashboard", undefined, "For this dashboard")}</h4>
				{f.plugin ? (
					<div className="text-[11px] text-[var(--text-secondary)] space-y-0.5">
						<div>
							<code className="font-mono text-[10px]">{f.plugin.id}</code>{" "}
							<span className="text-[10px] text-[var(--text-muted)]">
								{f.plugin.error
									? f.plugin.error
									: f.plugin.unsupportedPlatform
										? i18nT("addons.notAvailableOn", { os: platformLabel(f.plugin.hostPlatform) }, `Not available on ${platformLabel(f.plugin.hostPlatform)}`)
										: f.plugin.enabled
											? f.plugin.loaded
												? i18nT("addons.panel.statusLoaded", undefined, "loaded")
												: i18nT("addons.panel.statusEnabled", undefined, "enabled")
											: i18nT("addons.panel.statusDisabled", undefined, "disabled")}
							</span>
						</div>
						{!f.plugin.unsupportedPlatform && f.plugin.missingRequirements.length > 0 && (
							<div className="text-amber-400 text-[10px]">
								{i18nT("addons.panel.missing", { names: f.plugin.missingRequirements.join(", ") }, `Missing: ${f.plugin.missingRequirements.join(", ")}`)}
							</div>
						)}
						{f.plugin.dependsOn.length > 0 && (
							<div className="text-[10px] text-[var(--text-muted)]">
								{i18nT("addons.panel.dependsOn", { names: f.plugin.dependsOn.join(", ") }, `Depends on: ${f.plugin.dependsOn.join(", ")}`)}
							</div>
						)}
					</div>
				) : (
					<p className="text-[11px] text-[var(--text-muted)]">{i18nT("addons.panel.noDashboardPart", undefined, "Nothing for the dashboard.")}</p>
				)}
				{f.requiredBy.length > 0 && (
					<p className="text-[10px] text-[var(--text-muted)] mt-1">
						{i18nT("addons.panel.requiredBy", { names: f.requiredBy.map(featureName).join(", ") }, `Required by: ${f.requiredBy.map(featureName).join(", ")}`)}
					</p>
				)}
				{f.requires.length > 0 && (
					<p className="text-[10px] text-[var(--text-muted)] mt-1">
						{i18nT("addons.panel.requires", { names: f.requires.map((r) => r.name).join(", ") }, `Uses: ${f.requires.map((r) => r.name).join(", ")}`)}
					</p>
				)}
			</section>
		</>
	);
}
