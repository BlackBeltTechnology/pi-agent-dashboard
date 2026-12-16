/**
 * Registry store for user-added pi installs (task 2.1).
 * See change: pi-runtime-install-registry.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PiInstallRegistryStore } from "../pi/pi-install-registry.js";

let root: string;
let file: string;
beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), "pi-install-registry-"));
	file = path.join(root, "dashboard", "pi-installs.json");
});
afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
});

const entry = (name: string) => ({
	path: `/x/${name}`,
	spawnEntry: `/x/${name}/dist/cli.js`,
	moduleEntry: `/x/${name}/dist/index.js`,
});

describe("PiInstallRegistryStore", () => {
	it("add, list and remove survive a new store instance", () => {
		const a = new PiInstallRegistryStore({ filePath: file });
		const one = a.add(entry("one"));
		const two = a.add(entry("two"));
		expect(one.id).not.toBe(two.id);
		expect(typeof one.addedAt).toBe("string");

		const b = new PiInstallRegistryStore({ filePath: file });
		expect(b.list().map((r) => r.path)).toEqual(["/x/one", "/x/two"]);

		expect(b.remove(one.id)?.path).toBe("/x/one");
		expect(new PiInstallRegistryStore({ filePath: file }).list().map((r) => r.id)).toEqual([two.id]);
	});

	it("re-adding the same install returns the existing record, not a duplicate", () => {
		const s = new PiInstallRegistryStore({ filePath: file });
		const first = s.add(entry("one"));
		const again = s.add({ ...entry("one"), path: "/x/one/dist/cli.js" });
		expect(again.id).toBe(first.id);
		expect(s.list()).toHaveLength(1);
	});

	it("removing an unknown id returns null and changes nothing", () => {
		const s = new PiInstallRegistryStore({ filePath: file });
		s.add(entry("one"));
		expect(s.remove("nope")).toBeNull();
		expect(s.list()).toHaveLength(1);
	});

	it("a corrupt file reads as an empty list and leaves no tmp file behind on write", () => {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, "{ not json");
		const s = new PiInstallRegistryStore({ filePath: file });
		expect(s.list()).toEqual([]);
		s.add(entry("one"));
		expect(fs.existsSync(`${file}.tmp`)).toBe(false);
		expect(JSON.parse(fs.readFileSync(file, "utf8")).installs).toHaveLength(1);
	});
});
