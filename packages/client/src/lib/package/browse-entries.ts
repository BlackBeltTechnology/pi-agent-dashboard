/**
 * Browse tab data: one entry shape for recommended and npm results, plus the client-side merge
 * (recommended matches first, then npm, deduped by source). The server gains no route.
 * See change: rework-addons-browse-tab (D8).
 */
import type { EnrichedRecommendedExtension } from "@blackbelt-technology/pi-dashboard-shared/recommended-extensions.js";
import type { NpmPackageResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { sourcesMatch } from "@blackbelt-technology/pi-dashboard-shared/source-matching.js";

/** Type chips after "All". */
export const BROWSE_TYPES = ["extension", "skill", "theme", "prompt", "dashboard-plugin"] as const;

export interface BrowseEntry {
	source: string;
	name: string;
	description: string;
	types: string[];
	/** Weekly npm downloads: from the npm hit, also for a recommended entry with a matching hit. */
	weekly?: number;
	rec?: EnrichedRecommendedExtension;
	npm?: NpmPackageResult;
}

export function recToEntry(rec: EnrichedRecommendedExtension, weekly?: number): BrowseEntry {
	return {
		source: rec.source,
		name: rec.displayName,
		description: rec.description || rec.fallbackDescription || "",
		types: [rec.dashboardPlugin ? "dashboard-plugin" : "extension"],
		weekly,
		rec,
	};
}

export function npmToEntry(pkg: NpmPackageResult): BrowseEntry {
	return {
		source: `npm:${pkg.name}`,
		name: pkg.name,
		description: pkg.description ?? "",
		types: pkg.types.length > 0 ? pkg.types : ["extension"],
		weekly: pkg.downloads?.weekly,
		npm: pkg,
	};
}

/** `167k/wk`, `4.2k/wk`, `380/wk`. */
export function fmtWeekly(n: number): string {
	if (n >= 1000) return `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k/wk`;
	return `${n}/wk`;
}

const recMatches = (rec: EnrichedRecommendedExtension, q: string) =>
	[rec.displayName, rec.id, rec.source, rec.description, rec.fallbackDescription].some((s) => s?.toLowerCase().includes(q));

/** The npm name of an `npm:` source (version suffix dropped), else null. */
export function npmNameOfSource(source: string): string | null {
	if (!source.startsWith("npm:")) return null;
	const spec = source.slice(4);
	const at = spec.lastIndexOf("@");
	return at > 0 ? spec.slice(0, at) : spec;
}

/**
 * Recommended entries matching `query` (by name or description) first, then npm hits, deduped
 * by source. An empty query matches every recommended entry.
 */
export function mergeBrowse(
	query: string,
	recommended: readonly EnrichedRecommendedExtension[],
	npm: readonly NpmPackageResult[],
): BrowseEntry[] {
	const q = query.trim().toLowerCase();
	const npmEntries = npm.map(npmToEntry);
	const out: BrowseEntry[] = [];
	const seen: string[] = [];
	for (const rec of recommended) {
		if (q && !recMatches(rec, q)) continue;
		const hit = npmEntries.find((e) => sourcesMatch(e.source, rec.source));
		out.push(recToEntry(rec, hit?.weekly));
		seen.push(rec.source);
	}
	for (const e of npmEntries) {
		if (seen.some((s) => sourcesMatch(s, e.source))) continue;
		out.push(e);
	}
	return out;
}
