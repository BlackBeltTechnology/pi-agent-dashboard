/**
 * Picker rules: the saved selection is always a selected row (test-plan E7)
 * and split lanes open Advanced (test-plan F3).
 * See change: pi-runtime-install-registry.
 */
import { describe, expect, it } from "vitest";
import type { PiConsumerState, PiInstallEntry, PiInstallsResponse } from "../../../lib/api/pi-runtime-api.js";
import { BUILTIN_KEY, laneValue, resolvePickerState } from "../pi-runtime-state.js";

function entry(over: Partial<PiInstallEntry> & { key: string }): PiInstallEntry {
	return {
		label: over.key,
		pkgDir: null,
		spawnEntry: null,
		moduleEntry: null,
		version: null,
		meetsFloor: true,
		floorUnknown: false,
		readOnly: false,
		usedBy: { spawn: false, module: false },
		id: null,
		addedPath: null,
		removable: false,
		tooOld: false,
		missing: false,
		...over,
	};
}

const pkg = (dir: string) => ({ pkgDir: dir, spawnEntry: `${dir}/dist/cli.js`, moduleEntry: `${dir}/dist/index.js` });

const BUNDLED = entry({ key: "bare-import", version: "1.8.0", ...pkg("/app/node_modules/pi") });
const GLOBAL = entry({ key: "npm-global", label: "npm global", version: "1.10.0", ...pkg("/nvm/lib/pi") });
const ADDED = entry({
	key: "added:abc",
	label: "Added",
	version: "1.9.2",
	id: "abc",
	addedPath: "/dev/pi-fork",
	removable: true,
	...pkg("/dev/pi-fork"),
});

function consumer(over: Partial<PiConsumerState> = {}): PiConsumerState {
	return { path: null, pkgDir: null, version: null, candidateKey: null, pinned: false, storedOverride: null, ...over };
}

function response(over: Partial<PiInstallsResponse> = {}): PiInstallsResponse {
	return {
		installs: [BUNDLED, GLOBAL, ADDED],
		spawn: consumer({ path: BUNDLED.spawnEntry, pkgDir: BUNDLED.pkgDir, version: "1.8.0", candidateKey: "bare-import" }),
		module: consumer({ path: BUNDLED.moduleEntry, pkgDir: BUNDLED.pkgDir, version: "1.8.0", candidateKey: "bare-import" }),
		inSync: true,
		consumerDiverged: false,
		divergenceMessage: null,
		installSetDiverged: false,
		installSetVersions: [],
		floor: "1.8.0",
		...over,
	};
}

describe("resolvePickerState — E7: the saved selection is always a selected row", () => {
	it("a pin on an added install selects that row", () => {
		const pinned = consumer({ path: ADDED.spawnEntry, pkgDir: ADDED.pkgDir, candidateKey: "added:abc", pinned: true });
		const s = resolvePickerState(response({ spawn: pinned, module: { ...pinned, path: ADDED.moduleEntry } }));
		expect(s.savedSpawn).toBe("added:abc");
		expect(s.savedModule).toBe("added:abc");
		expect(s.split).toBe(false);
	});

	it("a pin matching no row selects a 'Current' row, never Built-in", () => {
		const pinned = consumer({ path: "/opt/odd/dist/cli.js", pkgDir: "/opt/odd", version: "1.9.0", pinned: true });
		const s = resolvePickerState(response({ spawn: pinned, module: { ...pinned, path: "/opt/odd/dist/index.js" } }));
		expect(s.savedSpawn).not.toBe(BUILTIN_KEY);
		const row = s.rows.find((r) => r.key === s.savedSpawn);
		expect(row?.kind).toBe("current");
		expect(row?.version).toBe("1.9.0");
		expect(row?.selectable).toBe(false);
		// Both lanes on the same unlisted install share the one row: not split.
		expect(s.savedModule).toBe(s.savedSpawn);
	});

	it("a stale pin (file gone, chain fell back) selects a missing row at its stored path, not Built-in", () => {
		const fellBack = consumer({
			path: BUNDLED.spawnEntry,
			pkgDir: BUNDLED.pkgDir,
			candidateKey: "bare-import",
			storedOverride: "/gone/pi/dist/cli.js",
		});
		const s = resolvePickerState(response({ spawn: fellBack, module: { ...fellBack, storedOverride: "/gone/pi/dist/index.js" } }));
		expect(s.savedSpawn).not.toBe(BUILTIN_KEY);
		const row = s.rows.find((r) => r.key === s.savedSpawn);
		expect(row).toMatchObject({ kind: "current", missing: true, selectable: false, location: "/gone/pi/dist/cli.js" });
		// Both lanes of the one stale install share the row: not split.
		expect(s.savedModule).toBe(s.savedSpawn);
	});

	it("a pin matched only by package directory selects that row", () => {
		const pinned = consumer({ path: "/nvm/lib/pi/dist/cli.js", pkgDir: "/nvm/lib/pi", pinned: true });
		const s = resolvePickerState(response({ spawn: pinned, module: pinned }));
		expect(s.savedSpawn).toBe("npm-global");
	});

	it("no pin selects Built-in; the bundled install is not listed twice", () => {
		const s = resolvePickerState(response());
		expect(s.savedSpawn).toBe(BUILTIN_KEY);
		expect(s.savedModule).toBe(BUILTIN_KEY);
		expect(s.rows.some((r) => r.key === "bare-import")).toBe(false);
		expect(s.rows[0]).toMatchObject({ key: BUILTIN_KEY, version: "1.8.0" });
	});

	it("too-old, missing and incomplete rows are listed but not selectable", () => {
		const s = resolvePickerState(
			response({
				installs: [
					BUNDLED,
					entry({ key: "added:old", id: "old", tooOld: true, version: "1.6.2", ...pkg("/opt/legacy") }),
					entry({ key: "added:gone", id: "gone", missing: true, addedPath: "/gone" }),
					entry({ key: "path", spawnEntry: "/usr/local/bin/pi" }),
				],
			}),
		);
		const sel = Object.fromEntries(s.rows.map((r) => [r.key, r.selectable]));
		expect(sel).toMatchObject({ "added:old": false, "added:gone": false, path: false, [BUILTIN_KEY]: true });
		expect(s.rows.find((r) => r.key === "added:gone")?.location).toBe("/gone");
	});
});

describe("resolvePickerState — one row per package dir", () => {
	it("an added install later also found merges into the found row, keeping its registry id", () => {
		const dup = entry({ ...ADDED, key: "added:dup", id: "dup", ...pkg("/nvm/lib/pi") });
		const pinned = consumer({ path: GLOBAL.spawnEntry, pkgDir: GLOBAL.pkgDir, candidateKey: "npm-global", pinned: true });
		const s = resolvePickerState(response({ installs: [BUNDLED, GLOBAL, dup], spawn: pinned, module: pinned }));
		const rows = s.rows.filter((r) => r.pkgDir === "/nvm/lib/pi");
		expect(rows).toHaveLength(1);
		expect(rows[0]).toMatchObject({ key: "npm-global", id: "dup", removable: true });
		expect(s.savedSpawn).toBe("npm-global");
	});
});

describe("resolvePickerState — F3: split lanes open Advanced", () => {
	it("spawn and import pinned to different installs → split, difference reported", () => {
		const s = resolvePickerState(
			response({
				spawn: consumer({ path: GLOBAL.spawnEntry, pkgDir: GLOBAL.pkgDir, candidateKey: "npm-global", pinned: true }),
				module: consumer({ path: ADDED.moduleEntry, pkgDir: ADDED.pkgDir, candidateKey: "added:abc", pinned: true }),
				inSync: false,
				consumerDiverged: true,
				divergenceMessage: "pi runtime mismatch: new sessions run pi 1.10.0 while the server imports pi 1.9.2.",
			}),
		);
		expect(s.split).toBe(true);
		expect(s.savedSpawn).toBe("npm-global");
		expect(s.savedModule).toBe("added:abc");
		expect(s.differenceMessage).toContain("1.10.0");
	});

	it("a single-consumer override opens split without overwriting either lane", () => {
		const s = resolvePickerState(
			response({ spawn: consumer({ path: GLOBAL.spawnEntry, pkgDir: GLOBAL.pkgDir, candidateKey: "npm-global", pinned: true }) }),
		);
		expect(s.split).toBe(true);
		expect(s.savedSpawn).toBe("npm-global");
		expect(s.savedModule).toBe(BUILTIN_KEY);
	});

	it("unconfigured chains that disagree open split", () => {
		expect(resolvePickerState(response({ consumerDiverged: true, inSync: false })).split).toBe(true);
	});
});

describe("laneValue", () => {
	it("Built-in clears, added rows go by id, found rows by lane entry", () => {
		const s = resolvePickerState(response());
		const row = (k: string) => s.rows.find((r) => r.key === k) as NonNullable<(typeof s.rows)[number]>;
		expect(laneValue(row(BUILTIN_KEY), "spawn")).toBeNull();
		expect(laneValue(row("added:abc"), "module")).toBe("abc");
		expect(laneValue(row("npm-global"), "module")).toBe("/nvm/lib/pi/dist/index.js");
	});
});
