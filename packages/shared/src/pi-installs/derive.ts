/**
 * One path → both pi runtime entries.
 *
 * The "Add a pi" field takes ONE path: a package folder, `dist/cli.js`,
 * `dist/index.js` or a `pi` executable (symlinked npm bin, plain bin, or a
 * Windows `pi.cmd` shim). This derives the package directory and BOTH
 * consumer entries from it, so the client never builds an entry path and a
 * wrong-lane file can no longer be pinned.
 *
 * Filesystem-only: no `pi --version` is spawned (same rule as enumeration).
 * Not a sandbox — see `validate.ts` for the trust model.
 *
 * See change: pi-runtime-install-registry.
 */

import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { isPiCodingAgentName, PI_MODULE_ENTRY, PI_PKG_ALIASES, PI_SPAWN_ENTRY } from "./candidates.js";

export interface DerivePiInstallDeps {
	/** Home directory for `~` expansion; defaults to `os.homedir()`. */
	homedir?: string;
}

export type DerivePiInstallResult =
	| { ok: true; pkgDir: string; spawnEntry: string; moduleEntry: string; version: string }
	| { ok: false; reason: string };

/** Short reason the UI shows verbatim for a path that holds no pi. */
export const NO_PI_FOUND = "No pi found there";

/** Expand a leading `~` / `~/` / `~\` to `home`. Any other path is returned unchanged. */
export function expandHome(input: string, home: string = os.homedir()): string {
	if (input === "~") return home;
	if (input.startsWith("~/") || input.startsWith("~\\")) return path.join(home, input.slice(2));
	return input;
}

function isDir(p: string): boolean {
	try {
		return statSync(p).isDirectory();
	} catch {
		return false;
	}
}

function isFile(p: string): boolean {
	try {
		return statSync(p).isFile();
	} catch {
		return false;
	}
}

function readPiManifest(pkgDir: string): { version: string | null } | null {
	try {
		const raw = JSON.parse(readFileSync(path.join(pkgDir, "package.json"), "utf8")) as { name?: string; version?: string };
		if (!isPiCodingAgentName(raw.name)) return null;
		return { version: typeof raw.version === "string" ? raw.version : null };
	} catch {
		return null;
	}
}

/** A complete pi package: pi manifest plus both entry files. */
function isPiPackage(pkgDir: string): boolean {
	return (
		readPiManifest(pkgDir) !== null &&
		isFile(path.join(pkgDir, PI_SPAWN_ENTRY)) &&
		isFile(path.join(pkgDir, PI_MODULE_ENTRY))
	);
}

/**
 * Package directories a FILE can belong to, most specific first:
 *   `<pkg>/dist/<entry>` → `<pkg>`;
 *   `<prefix>/pi.cmd` (Windows npm) → `<prefix>/node_modules/<alias>`;
 *   `<prefix>/bin/pi` (unix npm, not symlinked) → `<prefix>/lib/node_modules/<alias>`.
 */
function packageDirsForFile(real: string): string[] {
	const dir = path.dirname(real);
	const out = [path.dirname(dir)];
	for (const alias of PI_PKG_ALIASES) {
		out.push(path.join(dir, "node_modules", alias));
		out.push(path.join(path.dirname(dir), "lib", "node_modules", alias));
	}
	return out;
}

/** Resolve one user-supplied path to a pi package and both of its entries. */
export function derivePiInstall(input: string, deps: DerivePiInstallDeps = {}): DerivePiInstallResult {
	const trimmed = input.trim();
	if (!trimmed) return { ok: false, reason: "Enter the path to a pi folder or file" };
	const expanded = expandHome(trimmed, deps.homedir ?? os.homedir());
	if (!path.isAbsolute(expanded)) {
		return { ok: false, reason: "Use an absolute path or one starting with ~/" };
	}
	if (!existsSync(expanded)) return { ok: false, reason: "Path not found" };

	let real = expanded;
	try {
		real = realpathSync(expanded);
	} catch {
		/* keep the expanded path */
	}

	const pkgDir = isDir(real) ? (isPiPackage(real) ? real : null) : (packageDirsForFile(real).find(isPiPackage) ?? null);
	if (!pkgDir) return { ok: false, reason: NO_PI_FOUND };

	const version = readPiManifest(pkgDir)?.version ?? null;
	if (!version) return { ok: false, reason: "No pi version found there" };
	return {
		ok: true,
		pkgDir,
		spawnEntry: path.join(pkgDir, PI_SPAWN_ENTRY),
		moduleEntry: path.join(pkgDir, PI_MODULE_ENTRY),
		version,
	};
}
