/**
 * Installed-tab controls (mock `settings-add-ons`): kind chips + `?` glossary tip, search box and
 * one "Filter" popover (From, Status, Group by). Replaces the old legend, Delivered-by strip,
 * local-source banner and six filter chips.
 *
 * See change: redesign-settings-ux-and-onboarding.
 */
import { mdiFilterVariant, mdiMagnify } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useRef, useState } from "react";
import { type AddonKindId, addonKindLabel } from "../../lib/addons/addon-feature-helpers.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { BTN, HelpTip } from "../settings/kit/index.js";

export type AddonFrom = "any" | "first-party" | "community" | "local";
export type AddonStatus = "any" | "update" | "needs-setup" | "off";
export type AddonGroupMode = "kind" | "none";

const CHIP_ORDER: readonly AddonKindId[] = ["plugin", "extension", "skill", "package"];
const CHIP = "focus-ring inline-flex items-center gap-1 min-h-[32px] rounded-full border px-3 text-[12px] font-semibold cursor-pointer";
const chipCls = (on: boolean) =>
	`${CHIP} ${on ? "border-[var(--accent-primary)] bg-[var(--bg-tertiary)] text-[var(--text-primary)]" : "border-[var(--border-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`;
const SELECT = "focus-ring w-36 rounded border border-[var(--border-secondary)] bg-[var(--bg-secondary)] px-2 py-1 text-[13px] font-normal text-[var(--text-primary)]";

export function AddonKindChips({ kind, counts, total, onChange }: {
	kind: AddonKindId | "all";
	counts: Record<AddonKindId, number>;
	total: number;
	onChange: (k: AddonKindId | "all") => void;
}) {
	return (
		<div className="mb-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={i18nT("addons.kinds", undefined, "Kind")} data-testid="addons-kinds">
			<HelpTip label={i18nT("addons.kindsHelpLabel", undefined, "the difference between kinds")}>
				<span className="block">
					<b>{addonKindLabel("extension")}</b>: {i18nT("addons.glossary.extension", undefined, "runs inside pi, in every session. Adds tools and commands for the agent.")}
				</span>
				<span className="mt-1 block">
					<b>{addonKindLabel("skill")}</b>: {i18nT("addons.glossary.skill", undefined, "written know-how pi reads when a task matches. No code runs.")}
				</span>
				<span className="mt-1 block">
					<b>{addonKindLabel("plugin")}</b>: {i18nT("addons.glossary.plugin", undefined, "runs in this dashboard only. Adds screens, settings pages and card sections.")}
				</span>
				<span className="mt-1 block">
					<b>{addonKindLabel("package")}</b>: {i18nT("addons.glossary.package", undefined, "what you install, from npm, git or a folder. One package can hold any mix of the above.")}
				</span>
			</HelpTip>
			<button type="button" aria-pressed={kind === "all"} className={chipCls(kind === "all")} onClick={() => onChange("all")} data-testid="addons-kind-all">
				{i18nT("addons.kindAll", { count: total }, `All ${total}`)}
			</button>
			{CHIP_ORDER.map((k) => (
				<button key={k} type="button" aria-pressed={kind === k} className={chipCls(kind === k)} onClick={() => onChange(k)} data-testid={`addons-kind-${k}`}>
					{addonKindLabel(k)} {counts[k]}
				</button>
			))}
		</div>
	);
}

export function AddonSearchAndFilter({ text, onText, from, onFrom, status, onStatus, group, onGroup, counts }: {
	text: string;
	onText: (v: string) => void;
	from: AddonFrom;
	onFrom: (v: AddonFrom) => void;
	status: AddonStatus;
	onStatus: (v: AddonStatus) => void;
	group: AddonGroupMode;
	onGroup: (v: AddonGroupMode) => void;
	counts: { firstParty: number; community: number; local: number; update: number; needsSetup: number };
}) {
	const [open, setOpen] = useState(false);
	const ref = useRef<HTMLSpanElement | null>(null);
	useEffect(() => {
		if (!open) return;
		const onDown = (e: MouseEvent) => {
			if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
		};
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") setOpen(false);
		};
		document.addEventListener("mousedown", onDown);
		document.addEventListener("keydown", onKey);
		return () => {
			document.removeEventListener("mousedown", onDown);
			document.removeEventListener("keydown", onKey);
		};
	}, [open]);
	const label = i18nT("addons.filterAddons", undefined, "Filter add-ons");
	const active = from !== "any" || status !== "any";
	return (
		<div className="mb-3 flex flex-wrap items-center gap-2" data-testid="addons-filter">
			<label className="relative min-w-[160px] flex-1">
				<Icon path={mdiMagnify} size={0.6} aria-hidden className="absolute left-2 top-2 text-[var(--text-secondary)]" />
				<input
					type="search"
					value={text}
					onChange={(e) => onText(e.target.value)}
					placeholder={label}
					aria-label={label}
					data-testid="addons-filter-input"
					className="focus-ring min-h-[32px] w-full rounded border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] pl-7 pr-2 text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
				/>
			</label>
			<span ref={ref} className="relative inline-flex">
				<button type="button" aria-expanded={open} aria-haspopup="dialog" data-testid="addons-filter-button" onClick={() => setOpen(!open)} className={`${BTN} ${active ? "border-[var(--accent-primary)]" : ""}`}>
					<Icon path={mdiFilterVariant} size={0.6} aria-hidden />
					{i18nT("addons.filterButton", undefined, "Filter")}
				</button>
				{open && (
					<div role="dialog" aria-label={label} className="absolute right-0 top-full z-40 mt-1 flex w-[280px] flex-col gap-2 rounded-md border border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-3 shadow-lg">
						<label className="flex items-center justify-between gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
							{i18nT("addons.filterFrom", undefined, "From")}
							<select value={from} onChange={(e) => onFrom(e.target.value as AddonFrom)} className={SELECT} data-testid="addons-filter-from">
								<option value="any">{i18nT("addons.fromAnyone", undefined, "Anyone")}</option>
								<option value="first-party">{i18nT("addons.fromDashboard", { count: counts.firstParty }, `pi-dashboard (${counts.firstParty})`)}</option>
								<option value="community">{i18nT("addons.fromCommunity", { count: counts.community }, `Community (${counts.community})`)}</option>
								<option value="local">{i18nT("addons.fromLocal", { count: counts.local }, `Local source (${counts.local})`)}</option>
							</select>
						</label>
						<label className="flex items-center justify-between gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
							{i18nT("addons.filterStatus", undefined, "Status")}
							<select value={status} onChange={(e) => onStatus(e.target.value as AddonStatus)} className={SELECT} data-testid="addons-filter-status">
								<option value="any">{i18nT("addons.statusAny", undefined, "Any")}</option>
								<option value="update">{i18nT("addons.statusUpdate", { count: counts.update }, `Update available (${counts.update})`)}</option>
								<option value="needs-setup">{i18nT("addons.statusNeedsSetup", { count: counts.needsSetup }, `Needs setup (${counts.needsSetup})`)}</option>
								<option value="off">{i18nT("addons.statusOff", undefined, "Off")}</option>
							</select>
						</label>
						<label className="flex items-center justify-between gap-2 text-[13px] font-semibold text-[var(--text-primary)]">
							{i18nT("addons.groupBy", undefined, "Group by")}
							<select value={group} onChange={(e) => onGroup(e.target.value as AddonGroupMode)} className={SELECT} data-testid="addons-group-by">
								<option value="kind">{i18nT("addons.groupKindShort", undefined, "Kind")}</option>
								<option value="none">{i18nT("addons.groupNone", undefined, "None")}</option>
							</select>
						</label>
					</div>
				)}
			</span>
		</div>
	);
}
