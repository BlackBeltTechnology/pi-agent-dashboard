/**
 * One path → both runtime entries (test-plan E1–E5).
 *
 * Hermetic tmp fixture trees; `homedir` is injected so the `~` case never
 * touches the real home directory.
 *
 * See change: pi-runtime-install-registry.
 */
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { derivePiInstall, expandHome, PI_MODULE_ENTRY, PI_SPAWN_ENTRY, validatePiOverridePath } from "../index.js";

const ALIAS = "@earendil-works/pi-coding-agent";

let root: string;
beforeEach(() => {
	root = realpathSync(mkdtempSync(path.join(tmpdir(), "pi-derive-")));
});
afterEach(() => {
	rmSync(root, { recursive: true, force: true });
});

function writePiInstall(pkgDir: string, version: string): string {
	mkdirSync(path.join(pkgDir, "dist"), { recursive: true });
	writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify({ name: ALIAS, version }));
	writeFileSync(path.join(pkgDir, PI_SPAWN_ENTRY), "#!/usr/bin/env node\n");
	writeFileSync(path.join(pkgDir, PI_MODULE_ENTRY), "export const pi = 1;\n");
	return pkgDir;
}

describe("derivePiInstall", () => {
	it("E1: a package folder yields both entries and the version", () => {
		const pkgDir = writePiInstall(path.join(root, "pi"), "1.10.1");
		const res = derivePiInstall(pkgDir);
		expect(res).toEqual({
			ok: true,
			pkgDir,
			spawnEntry: path.join(pkgDir, PI_SPAWN_ENTRY),
			moduleEntry: path.join(pkgDir, PI_MODULE_ENTRY),
			version: "1.10.1",
		});
	});

	it("E2: dist/index.js resolves to the same package and derives dist/cli.js", () => {
		const pkgDir = writePiInstall(path.join(root, "pi"), "1.9.2");
		const res = derivePiInstall(path.join(pkgDir, PI_MODULE_ENTRY));
		expect(res.ok).toBe(true);
		if (!res.ok) return;
		expect(res.pkgDir).toBe(pkgDir);
		expect(res.spawnEntry).toBe(path.join(pkgDir, PI_SPAWN_ENTRY));
		expect(res.moduleEntry).toBe(path.join(pkgDir, PI_MODULE_ENTRY));
	});

	it("E3: ~/ is expanded to the home directory before the exists check", () => {
		const pkgDir = writePiInstall(path.join(root, "x", "pi"), "1.10.0");
		const res = derivePiInstall("~/x/pi", { homedir: root });
		expect(res.ok).toBe(true);
		if (!res.ok) return;
		expect(res.pkgDir).toBe(pkgDir);
		expect(expandHome("~", root)).toBe(root);
		expect(expandHome("/abs/~/x", root)).toBe("/abs/~/x");
	});

	it("E4: a relative path is rejected, naming an absolute path or ~/", () => {
		const res = derivePiInstall("./rel/pi", { homedir: root });
		expect(res.ok).toBe(false);
		if (res.ok) return;
		expect(res.reason).toMatch(/absolute path/);
		expect(res.reason).toContain("~/");
	});

	it("E5: a folder without a pi package is rejected with 'No pi found there'", () => {
		const dir = path.join(root, "Downloads");
		mkdirSync(dir);
		writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "not-pi", version: "1.0.0" }));
		const res = derivePiInstall(dir);
		expect(res.ok).toBe(false);
		if (res.ok) return;
		expect(res.reason).toBe("No pi found there");
	});

	it("a missing path is rejected", () => {
		const res = derivePiInstall(path.join(root, "nope"));
		expect(res.ok).toBe(false);
	});

	it("a symlinked pi binary resolves into its package (npm global bin layout)", () => {
		const pkgDir = writePiInstall(path.join(root, "lib", "node_modules", ALIAS), "1.10.0");
		mkdirSync(path.join(root, "bin"));
		const bin = path.join(root, "bin", "pi");
		symlinkSync(path.join(pkgDir, PI_SPAWN_ENTRY), bin);
		const res = derivePiInstall(bin);
		expect(res.ok && res.pkgDir).toBe(pkgDir);
	});

	it("a Windows-style pi.cmd shim resolves to <prefix>/node_modules/<pkg>", () => {
		const pkgDir = writePiInstall(path.join(root, "npm", "node_modules", ALIAS), "1.10.0");
		const shim = path.join(root, "npm", "pi.cmd");
		writeFileSync(shim, "@node %~dp0\\node_modules\\pi\\dist\\cli.js %*\r\n");
		const res = derivePiInstall(shim);
		expect(res.ok && res.pkgDir).toBe(pkgDir);
	});

	it("a non-symlinked bin/pi resolves to <prefix>/lib/node_modules/<pkg>", () => {
		const pkgDir = writePiInstall(path.join(root, "prefix", "lib", "node_modules", ALIAS), "1.10.0");
		mkdirSync(path.join(root, "prefix", "bin"));
		const bin = path.join(root, "prefix", "bin", "pi");
		writeFileSync(bin, "#!/bin/sh\n");
		const res = derivePiInstall(bin);
		expect(res.ok && res.pkgDir).toBe(pkgDir);
	});
});

describe("validatePiOverridePath — folder and wrong-lane input", () => {
	it("accepts a pi package folder and returns the lane's entry", () => {
		const pkgDir = writePiInstall(path.join(root, "pi"), "1.10.1");
		const spawn = validatePiOverridePath(pkgDir, {}, "spawn");
		const mod = validatePiOverridePath(pkgDir, {}, "module");
		expect(spawn.ok && spawn.resolvedPath).toBe(path.join(pkgDir, PI_SPAWN_ENTRY));
		expect(mod.ok && mod.resolvedPath).toBe(path.join(pkgDir, PI_MODULE_ENTRY));
		expect(spawn.version).toBe("1.10.1");
	});

	it("maps a wrong-lane entry file to the right entry of the same package", () => {
		const pkgDir = writePiInstall(path.join(root, "pi"), "1.10.1");
		const mod = validatePiOverridePath(path.join(pkgDir, PI_SPAWN_ENTRY), {}, "module");
		const spawn = validatePiOverridePath(path.join(pkgDir, PI_MODULE_ENTRY), {}, "spawn");
		expect(mod.resolvedPath).toBe(path.join(pkgDir, PI_MODULE_ENTRY));
		expect(spawn.resolvedPath).toBe(path.join(pkgDir, PI_SPAWN_ENTRY));
	});

	it("still rejects a folder with no pi package as not-a-directory", () => {
		const dir = path.join(root, "empty");
		mkdirSync(dir);
		const res = validatePiOverridePath(dir, {}, "spawn");
		expect(res.ok).toBe(false);
		expect(res.failedCheck).toBe("not-a-directory");
		expect(res.reason).toContain("No pi found there");
	});
});
