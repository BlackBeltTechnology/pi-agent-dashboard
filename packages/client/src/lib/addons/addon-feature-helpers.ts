/**
 * Pure helpers for the Add-ons feature list: origin badge, part chips,
 * grouping, filtering and the local-source predicate. No React, no fetch.
 *
 * See change: addons-hub-feature-catalog (spec: addons-feature-catalog,
 * addons-hub › installed list filter / local banner).
 */
import type {
	AddonFeature,
	AddonPackagePart,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { t as i18nT } from "../i18n/i18n.js";

type AddonPartKind = "dashboard-ui" | "extension" | "bridge" | "skills" | "prompts" | "themes";

export interface AddonPartChipSpec {
	kind: AddonPartKind;
	count?: number;
}

/** Chips a feature row shows, in display order. Counts only when > 1. */
export function featurePartChips(f: AddonFeature): AddonPartChipSpec[] {
	const chips: AddonPartChipSpec[] = [];
	if (f.plugin) chips.push({ kind: "dashboard-ui" });
	if (f.bridge) chips.push({ kind: "bridge" });
	const sum = (k: "extensions" | "skills" | "prompts" | "themes") =>
		f.packages.reduce((n, p) => n + p.contents[k], 0);
	const order = [
		["extension", sum("extensions")],
		["skills", sum("skills")],
		["prompts", sum("prompts")],
		["themes", sum("themes")],
	] as const;
	for (const [kind, n] of order) if (n > 0) chips.push({ kind, ...(n > 1 ? { count: n } : {}) });
	return chips;
}

export function originBadgeLabel(f: Pick<AddonFeature, "origin" | "authorLabels">): string {
	switch (f.origin) {
		case "first-party":
			return i18nT("addons.origin.firstParty", undefined, "pi-dashboard");
		case "mixed": {
			const author = f.authorLabels.join(", ");
			return i18nT("addons.origin.mixed", { author }, `dashboard UI · ext by ${author}`);
		}
		case "community":
			return i18nT("addons.origin.community", undefined, "community");
		case "upstream":
			return i18nT("addons.origin.upstream", undefined, "pi core");
	}
}

/** One predicate for the `Local source` chip, the banner count and the row badge. */
export function isLocalSourceFeature(f: AddonFeature): boolean {
	return f.packages.some((p) => p.sourceKind !== "npm");
}

export interface AddonFilter {
	text: string;
	localOnly: boolean;
	fromDashboard: boolean;
	community: boolean;
	hasDashboardUi: boolean;
	agentOnly: boolean;
	disabled: boolean;
}

export const EMPTY_ADDON_FILTER: AddonFilter = {
	text: "",
	localOnly: false,
	fromDashboard: false,
	community: false,
	hasDashboardUi: false,
	agentOnly: false,
	disabled: false,
};

export function isAddonFilterActive(f: AddonFilter): boolean {
	return f.text.trim() !== "" || (Object.keys(f) as Array<keyof AddonFilter>).some((k) => k !== "text" && f[k] === true);
}

function matchesText(f: AddonFeature, needle: string): boolean {
	const haystacks = [f.displayName, f.description, ...f.packages.map((p) => p.source)];
	return haystacks.some((s) => !!s && s.toLowerCase().includes(needle));
}

/** AND-combine the text filter (name, package sources, description) with the chips. */
export function filterFeatures(features: readonly AddonFeature[], filter: AddonFilter): AddonFeature[] {
	const needle = filter.text.trim().toLowerCase();
	return features.filter((f) => {
		if (filter.localOnly && !isLocalSourceFeature(f)) return false;
		if (filter.fromDashboard && f.origin !== "first-party" && f.origin !== "mixed") return false;
		if (filter.community && f.origin !== "community" && f.origin !== "mixed") return false;
		if (filter.hasDashboardUi && !f.plugin) return false;
		if (filter.agentOnly && f.kind !== "agent-only") return false;
		if (filter.disabled && f.state === "on") return false;
		return !needle || matchesText(f, needle);
	});
}

/** Package part → published-variant badge description (shared wording with PackageRow). */
export function partLocalDescription(p: AddonPackagePart): string | undefined {
	if (!p.publishedVariantSource) return undefined;
	return p.publishedVariantVersion
		? i18nT(
				"packages.localOverrideDescriptionVersion",
				{ target: p.publishedVariantSource, version: p.publishedVariantVersion },
				`Runs from local source. Published version: ${p.publishedVariantSource} ${p.publishedVariantVersion}.`,
			)
		: i18nT(
				"packages.localOverrideDescription",
				{ target: p.publishedVariantSource },
				`Runs from local source. Published version: ${p.publishedVariantSource}.`,
			);
}

/** Mock-style kind of a feature (Settings › Add-ons kind chips + group headings). */
export type AddonKindId = "package" | "extension" | "plugin" | "skill";

/** Group / chip order. */
export const ADDON_KIND_ORDER: readonly AddonKindId[] = ["package", "extension", "plugin", "skill"];

/** has a dashboard plugin → Dashboard plugin; bridge → pi extension; core → Package; bridge/extension parts → pi extension; skills → Skill; else Package. */
export function addonKindOf(f: AddonFeature): AddonKindId {
	if (f.plugin) return "plugin";
	if (f.bridge) return "extension";
	if (f.kind === "core") return "package";
	const sum = (k: "extensions" | "skills") => f.packages.reduce((n, p) => n + p.contents[k], 0);
	if (f.bridge || sum("extensions") > 0) return "extension";
	if (sum("skills") > 0) return "skill";
	return "package";
}

export function addonKindLabel(k: AddonKindId): string {
	switch (k) {
		case "package":
			return i18nT("addons.kind.package", undefined, "Package");
		case "extension":
			return i18nT("addons.kind.extension", undefined, "pi extension");
		case "plugin":
			return i18nT("addons.kind.plugin", undefined, "Dashboard plugin");
		case "skill":
			return i18nT("addons.kind.skill", undefined, "Skill");
	}
}
