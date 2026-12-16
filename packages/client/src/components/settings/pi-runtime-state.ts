/**
 * Pure picker rules for the Pi runtime list (no React, no fetch).
 *
 * One list — Built-in, found on this computer, added by the user — and the
 * SAVED selection mapped onto it per consumer:
 *   · an unpinned consumer → Built-in;
 *   · a pinned consumer → the row of its install, matched by the server's
 *     candidate key, else by package directory;
 *   · a pin that matches no row → its own "Current" row, NEVER Built-in.
 * Split (Advanced open) is DERIVED: the two consumers sit on different rows,
 * or the unconfigured chains already disagree. Nothing about it is stored.
 *
 * See change: pi-runtime-install-registry.
 */
import type { PiConsumerState, PiInstallEntry, PiInstallsResponse } from "../../lib/api/pi-runtime-api.js";

export const BUILTIN_KEY = "builtin";

type PickerRowKind = "builtin" | "found" | "added" | "current";

export interface PickerRow {
	key: string;
	kind: PickerRowKind;
	/** Source label for found rows ("npm global", "On PATH"…). */
	label: string;
	version: string | null;
	/** Path shown on the meta line. */
	location: string | null;
	pkgDir: string | null;
	spawnEntry: string | null;
	moduleEntry: string | null;
	/** Registry id of an added install. */
	id: string | null;
	removable: boolean;
	tooOld: boolean;
	missing: boolean;
	/** Can be picked: a complete install (both entries), not too old, present, not a read-only "Current" row. */
	selectable: boolean;
}

export interface PickerState {
	rows: PickerRow[];
	/** Row key of the saved selection, per consumer. */
	savedSpawn: string;
	savedModule: string;
	/** Advanced opens expanded: the consumers differ, or the chains already disagree. */
	split: boolean;
	/** Server message naming both versions, when the chains disagree. */
	differenceMessage: string | null;
}

function rowOf(i: PiInstallEntry): PickerRow {
	const kind: PickerRowKind = i.readOnly ? "current" : i.id ? "added" : "found";
	return {
		key: i.key,
		kind,
		label: i.label,
		version: i.version,
		location: i.addedPath ?? i.pkgDir ?? i.spawnEntry,
		pkgDir: i.pkgDir,
		spawnEntry: i.spawnEntry,
		moduleEntry: i.moduleEntry,
		id: i.id,
		removable: i.removable,
		tooOld: i.tooOld,
		missing: i.missing,
		selectable: !i.readOnly && !i.tooOld && !i.missing && i.spawnEntry !== null && i.moduleEntry !== null,
	};
}

function builtinRow(data: PiInstallsResponse): PickerRow {
	const bundled = data.installs.find((i) => i.key === "bare-import" && i.pkgDir);
	const unpinned = !data.spawn.pinned;
	return {
		key: BUILTIN_KEY,
		kind: "builtin",
		label: "Built-in",
		version: bundled?.version ?? (unpinned ? data.spawn.version : null),
		location: bundled?.pkgDir ?? (unpinned ? data.spawn.path : null),
		pkgDir: bundled?.pkgDir ?? null,
		spawnEntry: null,
		moduleEntry: null,
		id: null,
		removable: false,
		tooOld: false,
		missing: false,
		selectable: true,
	};
}

/**
 * Synthesised row for a pin that matches no listed install. A stale pin (its
 * file is gone, the chain fell back) is shown as `missing` at its stored path,
 * so Built-in differs from it and Save clears it.
 */
function currentRow(lane: "spawn" | "module", c: PiConsumerState): PickerRow {
	const stale = !c.pinned && !!c.storedOverride;
	return {
		key: `current-${lane}`,
		kind: "current",
		label: "Current",
		version: stale ? null : c.version,
		location: stale ? c.storedOverride : c.path,
		pkgDir: stale ? null : c.pkgDir,
		spawnEntry: null,
		moduleEntry: null,
		id: null,
		removable: false,
		tooOld: false,
		missing: stale,
		selectable: false,
	};
}

/** `<pkg>/dist/cli.js` or `<pkg>/dist/index.js` → `<pkg>`; anything else unchanged. */
function pkgOf(entryPath: string | null): string | null {
	return entryPath ? entryPath.replace(/[\\/]dist[\\/](?:cli|index)\.js$/, "") : null;
}

export function resolvePickerState(data: PiInstallsResponse): PickerState {
	const pinnedKeys = new Set(
		[data.spawn, data.module].filter((c) => c.pinned && c.candidateKey).map((c) => c.candidateKey as string),
	);
	const rows: PickerRow[] = [builtinRow(data)];
	const byDir = new Map<string, PickerRow>();
	for (const i of data.installs) {
		// Empty locations ("managed: not installed") are not choices.
		if (!i.pkgDir && !i.spawnEntry && !i.id) continue;
		// The bundled install IS Built-in; list it on its own only when pinned.
		if (i.key === "bare-import" && !pinnedKeys.has(i.key)) continue;
		// One row per install: locations resolving to one package dir collapse.
		// An added install that was later also found keeps the found row's key
		// (the one the server matches pins to) and lends it its registry id so
		// Remove still works.
		const twin = i.pkgDir ? byDir.get(i.pkgDir) : undefined;
		if (twin) {
			if (i.id && !twin.id) Object.assign(twin, { id: i.id, removable: i.removable });
			continue;
		}
		const row = rowOf(i);
		if (i.pkgDir) byDir.set(i.pkgDir, row);
		rows.push(row);
	}

	const savedFor = (lane: "spawn" | "module", c: PiConsumerState): string => {
		if (!c.pinned && !c.storedOverride) return BUILTIN_KEY;
		if (c.pinned) {
			const byKey = c.candidateKey ? rows.find((r) => r.key === c.candidateKey) : undefined;
			if (byKey) return byKey.key;
			const byDir = c.pkgDir ? rows.find((r) => r.kind !== "builtin" && r.pkgDir === c.pkgDir) : undefined;
			if (byDir) return byDir.key;
		}
		const synth = currentRow(lane, c);
		// Both lanes pinned to the same unlisted install share one "Current" row
		// (compared by package dir: the two lanes' entry files differ by design).
		const twin = rows.find((r) => r.key.startsWith("current-") && pkgOf(r.location) === pkgOf(synth.location));
		if (twin) return twin.key;
		rows.push(synth);
		return synth.key;
	};

	const savedSpawn = savedFor("spawn", data.spawn);
	const savedModule = savedFor("module", data.module);
	return {
		rows,
		savedSpawn,
		savedModule,
		split: savedSpawn !== savedModule || data.consumerDiverged,
		differenceMessage: data.divergenceMessage,
	};
}

/**
 * The `POST /api/pi/runtime` value for one lane: Built-in clears the override
 * (null); an added row is sent by registry id; a found row by its lane entry.
 */
export function laneValue(row: PickerRow, lane: "spawn" | "module"): string | null {
	if (row.kind === "builtin") return null;
	if (row.id) return row.id;
	return lane === "spawn" ? row.spawnEntry : row.moduleEntry;
}
