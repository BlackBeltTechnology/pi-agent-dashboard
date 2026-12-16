/**
 * Tests for the pi runtime discovery + selection endpoints
 * (test-plan E14–E17, E22, X12).
 *
 * The atomicity case (E15) injects a THROWING persist via an OverridesStore
 * subclass: a per-write-atomic store is not the same as a pair-atomic one, and
 * the assertion checks BOTH the file and the in-memory cache — a `setMany`
 * that mutated the cache before persisting would pass a disk-only assertion.
 *
 * See change: select-pi-runtime-install.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { invalidatePiCandidatesCache } from "@blackbelt-technology/pi-dashboard-shared/pi-installs/index.js";
import {
	OverridesStore,
	type Strategy,
	ToolRegistry,
} from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PiInstallRegistryStore } from "../pi/pi-install-registry.js";
import { registerPiRuntimeRoutes } from "../routes/pi-runtime-routes.js";
import type { NetworkGuard } from "../routes/route-deps.js";

const noGuard = () => async () => {
	/* allow all */
};
const denyGuard =
	() =>
	async (_req: unknown, reply: { status(c: number): void; send(b: unknown): void }) => {
		reply.status(403);
		reply.send({ success: false, error: "blocked" });
	};

let root: string;
let overridesFile: string;

beforeEach(() => {
	// realpath: macOS resolves /tmp → /private/tmp, and the route persists the
	// realpath'd value the validator returns.
	root = fs.realpathSync(
		fs.mkdtempSync(path.join(os.tmpdir(), "pi-runtime-routes-")),
	);
	overridesFile = path.join(root, "tool-overrides.json");
	invalidatePiCandidatesCache();
});
afterEach(() => {
	fs.rmSync(root, { recursive: true, force: true });
	invalidatePiCandidatesCache();
});

/** A real pi install on disk; returns its two consumer entry files. */
function writeInstall(
	name: string,
	version: string,
): { pkgDir: string; spawn: string; module: string } {
	const pkgDir = path.join(root, name);
	fs.mkdirSync(path.join(pkgDir, "dist"), { recursive: true });
	fs.writeFileSync(
		path.join(pkgDir, "package.json"),
		JSON.stringify({ name: "@earendil-works/pi-coding-agent", version }),
	);
	const spawn = path.join(pkgDir, "dist", "cli.js");
	const module = path.join(pkgDir, "dist", "index.js");
	fs.writeFileSync(spawn, "#!/usr/bin/env node\n");
	fs.writeFileSync(module, "export const pi = 1;\n");
	return { pkgDir, spawn, module };
}

function overrideOnly(tool: string): Strategy[] {
	return [
		{
			name: "override",
			run: (ctx) =>
				ctx.overrides[tool]
					? { ok: true, path: ctx.overrides[tool] }
					: { ok: false, reason: "no override set" },
		},
	];
}

function buildRegistry(store?: OverridesStore): ToolRegistry {
	const overrides =
		store ?? new OverridesStore({ filePath: overridesFile, warn: () => {} });
	const r = new ToolRegistry({ overrides, platform: "linux" });
	r.register({ name: "pi", kind: "executor", strategies: overrideOnly("pi") });
	r.register({
		name: "pi-coding-agent",
		kind: "module",
		strategies: overrideOnly("pi-coding-agent"),
	});
	return r;
}

function installsStore(): PiInstallRegistryStore {
	return new PiInstallRegistryStore({ filePath: path.join(root, "pi-installs.json") });
}

function buildServer(
	registry: ToolRegistry,
	guard: () => unknown = noGuard,
	floorPath: string = path.join(root, "no-such-package.json"),
): FastifyInstance {
	const fastify = Fastify();
	registerPiRuntimeRoutes(fastify, {
		registry,
		networkGuard: guard() as NetworkGuard,
		installsStore: installsStore(),
		runtimeDeps: {
			// Hermetic: no PATH lookup, no `npm root -g`, no real MANAGED_DIR.
			managedDir: path.join(root, "managed"),
			repoRoot: path.join(root, "repo"),
			anchorDir: path.join(root, "anchor"),
			npmRootGlobal: () => "",
			which: () => null,
			floorPath,
		},
	});
	return fastify;
}

function readPersisted(): Record<string, { path: string }> {
	if (!fs.existsSync(overridesFile)) return {};
	return JSON.parse(fs.readFileSync(overridesFile, "utf8")).overrides;
}

describe("POST /api/pi/runtime — atomic dual write", () => {
	it("E14: both overrides are present after one call", async () => {
		const A = writeInstall("a", "0.84.1");
		const fastify = buildServer(buildRegistry());
		const res = await fastify.inject({
			method: "POST",
			url: "/api/pi/runtime",
			payload: { spawn: A.spawn, module: A.module },
		});
		expect(res.statusCode).toBe(200);
		const persisted = readPersisted();
		expect(persisted.pi.path).toContain("cli.js");
		expect(persisted["pi-coding-agent"].path).toContain("index.js");
		await fastify.close();
	});

	it("E15 / X1: a throwing persist leaves NEITHER the file NOR the cache changed", async () => {
		const A = writeInstall("a", "0.84.1");
		const B = writeInstall("b", "0.83.0");
		class ThrowingStore extends OverridesStore {
			armed = false;
			protected override persist(o: Record<string, string>): void {
				if (this.armed) throw new Error("disk full");
				super.persist(o);
			}
		}
		const store = new ThrowingStore({ filePath: overridesFile, warn: () => {} });
		// Seed a known-good pair through the normal path.
		store.setMany({ pi: B.spawn, "pi-coding-agent": B.module });
		store.armed = true;

		const registry = buildRegistry(store);
		const fastify = buildServer(registry);
		const res = await fastify.inject({
			method: "POST",
			url: "/api/pi/runtime",
			payload: { spawn: A.spawn, module: A.module },
		});
		expect(res.statusCode).toBe(500);

		// On disk …
		expect(readPersisted().pi.path).toBe(B.spawn);
		expect(readPersisted()["pi-coding-agent"].path).toBe(B.module);
		// … AND in the in-memory cache (the half a disk-only assertion misses).
		expect(store.list().pi).toBe(B.spawn);
		expect(store.list()["pi-coding-agent"]).toBe(B.module);
		await fastify.close();
	});

	it("E16: Automatic clears one consumer while the other is set, in ONE persist", async () => {
		const A = writeInstall("a", "0.84.1");
		const B = writeInstall("b", "0.83.0");
		const registry = buildRegistry();
		registry.setOverrides({ pi: B.spawn, "pi-coding-agent": B.module });
		const fastify = buildServer(registry);

		const res = await fastify.inject({
			method: "POST",
			url: "/api/pi/runtime",
			payload: { spawn: null, module: A.module },
		});
		expect(res.statusCode).toBe(200);
		const persisted = readPersisted();
		expect(persisted.pi).toBeUndefined();
		expect(persisted["pi-coding-agent"].path).toBe(A.module);
		await fastify.close();
	});

	it("E17: the new selection resolves immediately, with no explicit rescan", async () => {
		const A = writeInstall("a", "0.84.1");
		const B = writeInstall("b", "0.83.0");
		const registry = buildRegistry();
		registry.setOverrides({ pi: B.spawn });
		// Prime the registry cache with the OLD resolution.
		expect(registry.resolve("pi").path).toBe(B.spawn);

		const fastify = buildServer(registry);
		await fastify.inject({
			method: "POST",
			url: "/api/pi/runtime",
			payload: { spawn: A.spawn },
		});
		expect(registry.resolve("pi").path).toBe(A.spawn);
		await fastify.close();
	});

	it("rejects a non-pi directory selection with 400 and names the failed check", async () => {
		const dir = path.join(root, "not-pi");
		fs.mkdirSync(dir);
		const fastify = buildServer(buildRegistry());
		const res = await fastify.inject({
			method: "POST",
			url: "/api/pi/runtime",
			payload: { spawn: dir },
		});
		expect(res.statusCode).toBe(400);
		expect(res.json().error).toContain("not-a-directory");
		expect(readPersisted().pi).toBeUndefined();
		await fastify.close();
	});

	it("a package folder is accepted for both lanes and each gets its own entry", async () => {
		const A = writeInstall("a", "0.84.1");
		const fastify = buildServer(buildRegistry());
		const res = await fastify.inject({
			method: "POST",
			url: "/api/pi/runtime",
			payload: { spawn: A.pkgDir, module: A.spawn },
		});
		expect(res.statusCode).toBe(200);
		expect(readPersisted().pi.path).toBe(A.spawn);
		expect(readPersisted()["pi-coding-agent"].path).toBe(A.module);
		await fastify.close();
	});
});

describe("GET /api/pi/installs", () => {
	it("reports every location, and marks which candidate each consumer uses", async () => {
		const A = writeInstall("a", "0.84.1");
		const registry = buildRegistry();
		registry.setOverrides({ pi: A.spawn, "pi-coding-agent": A.module });
		const fastify = buildServer(registry);

		const body = (
			await fastify.inject({ method: "GET", url: "/api/pi/installs" })
		).json().data;
		// The four derived locations are always present, even when empty (E2).
		for (const key of ["bare-import", "managed", "npm-global", "repo-root"]) {
			expect(body.installs.some((i: { key: string }) => i.key === key)).toBe(
				true,
			);
		}
		expect(body.spawn.pinned).toBe(true);
		expect(body.module.pinned).toBe(true);
		await fastify.close();
	});

	it("X12: a corrupt tool-overrides.json is treated as no overrides, with no throw", async () => {
		fs.writeFileSync(overridesFile, "{ not json at all");
		const fastify = buildServer(buildRegistry());
		const res = await fastify.inject({
			method: "GET",
			url: "/api/pi/installs",
		});
		expect(res.statusCode).toBe(200);
		expect(res.json().data.spawn.pinned).toBe(false);
		await fastify.close();
	});
});

describe("E8: below-floor candidates are enumerated but unselectable", () => {
	const PI_DIR = path.join("node_modules", "@earendil-works", "pi-coding-agent");

	function writePiPkg(pkgDir: string, version: string | null): void {
		fs.mkdirSync(pkgDir, { recursive: true });
		const pkg: Record<string, unknown> = { name: "@earendil-works/pi-coding-agent" };
		if (version !== null) pkg.version = version;
		fs.writeFileSync(path.join(pkgDir, "package.json"), JSON.stringify(pkg));
	}

	it("0.84.4 is floor-failing, 0.85.1 selectable, unknown-version exempt", async () => {
		writePiPkg(path.join(root, PI_DIR), "0.84.4"); // bare-import
		writePiPkg(path.join(root, "repo", PI_DIR), "0.85.1"); // repo-root
		writePiPkg(path.join(root, "managed", PI_DIR), null); // managed, version unknown
		const floorPkg = path.join(root, "server-package.json");
		fs.writeFileSync(
			floorPkg,
			JSON.stringify({
				piCompatibility: { minimum: "0.85.1", recommended: "0.85.1", maximum: null },
			}),
		);
		invalidatePiCandidatesCache();

		const fastify = Fastify();
		registerPiRuntimeRoutes(fastify, {
			registry: buildRegistry(),
			networkGuard: noGuard() as NetworkGuard,
			runtimeDeps: {
				managedDir: path.join(root, "managed"),
				repoRoot: path.join(root, "repo"),
				anchorDir: path.join(root, "anchor"),
				npmRootGlobal: () => "",
				which: () => null,
				floorPath: floorPkg,
			},
		});

		const body = (
			await fastify.inject({ method: "GET", url: "/api/pi/installs" })
		).json().data;
		const byKey: Record<
			string,
			{ version: string | null; meetsFloor: boolean; floorUnknown: boolean }
		> = Object.fromEntries(body.installs.map((i: { key: string }) => [i.key, i]));

		// The previously-supported 0.84.4 install is still ENUMERATED (not omitted)
		// but is floor-failing — the picker disables it on this flag.
		expect(byKey["bare-import"].version).toBe("0.84.4");
		expect(byKey["bare-import"].meetsFloor).toBe(false);
		expect(byKey["bare-import"].floorUnknown).toBe(false);

		expect(byKey["repo-root"].version).toBe("0.85.1");
		expect(byKey["repo-root"].meetsFloor).toBe(true);

		// Unknown-version candidates are never floor-gated (E8 / D6).
		expect(byKey["managed"].version).toBeFalsy();
		expect(byKey["managed"].meetsFloor).toBe(true);
		expect(byKey["managed"].floorUnknown).toBe(true);

		await fastify.close();
	});
});

describe("E22: both endpoints are network-guarded", () => {
	it("the discovery and selection endpoints are rejected by the same guard", async () => {
		const fastify = buildServer(buildRegistry(), denyGuard);
		const get = await fastify.inject({
			method: "GET",
			url: "/api/pi/installs",
		});
		const post = await fastify.inject({
			method: "POST",
			url: "/api/pi/runtime",
			payload: { spawn: null },
		});
		expect(get.statusCode).toBe(403);
		expect(post.statusCode).toBe(403);
		await fastify.close();
	});
});

/** A server-package.json whose floor is `minimum`. */
function writeFloor(minimum: string): string {
	const p = path.join(root, "server-package.json");
	fs.writeFileSync(p, JSON.stringify({ piCompatibility: { minimum, recommended: minimum, maximum: null } }));
	return p;
}

describe("registry: POST/DELETE /api/pi/installs", () => {
	it("adds a package folder, derives both entries and lists it as removable", async () => {
		const A = writeInstall("a", "0.84.1");
		const fastify = buildServer(buildRegistry());
		const res = await fastify.inject({ method: "POST", url: "/api/pi/installs", payload: { path: A.pkgDir } });
		expect(res.statusCode).toBe(200);
		const { added, state } = res.json().data;
		expect(added.spawnEntry).toBe(A.spawn);
		expect(added.moduleEntry).toBe(A.module);
		expect(added.version).toBe("0.84.1");
		expect(added.removable).toBe(true);
		expect(state.installs.some((i: { key: string }) => i.key === added.key)).toBe(true);

		const listed = (await fastify.inject({ method: "GET", url: "/api/pi/installs" })).json().data;
		const row = listed.installs.find((i: { id: string | null }) => i.id === added.id);
		expect(row.removable).toBe(true);
		expect(listed.installs.find((i: { key: string }) => i.key === "managed").removable).toBe(false);
		await fastify.close();
	});

	it("rejects a folder with no pi with 'No pi found there' and leaves the list unchanged", async () => {
		const dir = path.join(root, "Downloads");
		fs.mkdirSync(dir);
		const fastify = buildServer(buildRegistry());
		const res = await fastify.inject({ method: "POST", url: "/api/pi/installs", payload: { path: dir } });
		expect(res.statusCode).toBe(400);
		expect(res.json().error).toBe("No pi found there");
		expect(installsStore().list()).toEqual([]);
		await fastify.close();
	});

	it("DELETE removes an added install; an unknown id is 404", async () => {
		const A = writeInstall("a", "0.84.1");
		const fastify = buildServer(buildRegistry());
		const { added } = (await fastify.inject({ method: "POST", url: "/api/pi/installs", payload: { path: A.spawn } })).json().data;
		const del = await fastify.inject({ method: "DELETE", url: `/api/pi/installs/${added.id}` });
		expect(del.statusCode).toBe(200);
		expect(installsStore().list()).toEqual([]);
		const again = await fastify.inject({ method: "DELETE", url: `/api/pi/installs/${added.id}` });
		expect(again.statusCode).toBe(404);
		await fastify.close();
	});

	it("selecting by registry id writes both derived entries in one call", async () => {
		const A = writeInstall("a", "0.84.1");
		const fastify = buildServer(buildRegistry());
		const { added } = (await fastify.inject({ method: "POST", url: "/api/pi/installs", payload: { path: A.pkgDir } })).json().data;
		const res = await fastify.inject({ method: "POST", url: "/api/pi/runtime", payload: { spawn: added.id, module: added.id } });
		expect(res.statusCode).toBe(200);
		expect(readPersisted().pi.path).toBe(A.spawn);
		expect(readPersisted()["pi-coding-agent"].path).toBe(A.module);
		// The saved pin is reported against the added row, not as an unknown install.
		const row = res.json().data.installs.find((i: { id: string | null }) => i.id === added.id);
		expect(row.usedBy).toEqual({ spawn: true, module: true });
		expect(res.json().data.installs.some((i: { key: string }) => i.key === "current")).toBe(false);
		await fastify.close();
	});

	it("E6: a below-floor install is listed as tooOld, and selecting it is a 400 that writes nothing", async () => {
		const old = writeInstall("legacy", "1.6.2");
		const fastify = buildServer(buildRegistry(), noGuard, writeFloor("1.8.0"));
		const res = await fastify.inject({ method: "POST", url: "/api/pi/installs", payload: { path: old.pkgDir } });
		expect(res.statusCode).toBe(200);
		const { added } = res.json().data;
		expect(added.tooOld).toBe(true);

		for (const payload of [{ spawn: added.id, module: added.id }, { spawn: old.spawn, module: old.module }]) {
			const sel = await fastify.inject({ method: "POST", url: "/api/pi/runtime", payload });
			expect(sel.statusCode).toBe(400);
			expect(sel.json().error).toContain("1.8.0");
		}
		expect(readPersisted().pi).toBeUndefined();
		expect(readPersisted()["pi-coding-agent"]).toBeUndefined();
		await fastify.close();
	});

	it("X2: the registry endpoints are rejected by the same guard as /api/pi/runtime", async () => {
		const fastify = buildServer(buildRegistry(), denyGuard);
		const add = await fastify.inject({ method: "POST", url: "/api/pi/installs", payload: { path: "/x" } });
		const del = await fastify.inject({ method: "DELETE", url: "/api/pi/installs/abc" });
		const sel = await fastify.inject({ method: "POST", url: "/api/pi/runtime", payload: { spawn: null } });
		expect(add.statusCode).toBe(403);
		expect(del.statusCode).toBe(403);
		expect(sel.statusCode).toBe(403);
		await fastify.close();
	});

	it("X3: an added install deleted from disk is listed as missing and cannot be selected", async () => {
		const A = writeInstall("a", "0.84.1");
		const fastify = buildServer(buildRegistry());
		const { added } = (await fastify.inject({ method: "POST", url: "/api/pi/installs", payload: { path: A.pkgDir } })).json().data;
		fs.rmSync(A.pkgDir, { recursive: true, force: true });

		const listed = (await fastify.inject({ method: "GET", url: "/api/pi/installs" })).json().data;
		const row = listed.installs.find((i: { id: string | null }) => i.id === added.id);
		expect(row.missing).toBe(true);

		const sel = await fastify.inject({ method: "POST", url: "/api/pi/runtime", payload: { spawn: added.id } });
		expect(sel.statusCode).toBe(400);
		expect(readPersisted().pi).toBeUndefined();
		await fastify.close();
	});
});

describe("stale pin: an override whose file is gone", () => {
	it("is reported as storedOverride (unpinned, chain fell back) so the picker can clear it", async () => {
		const A = writeInstall("a", "0.84.1");
		const overrides = new OverridesStore({ filePath: overridesFile, warn: () => {} });
		const registry = new ToolRegistry({ overrides, platform: "linux" });
		// Like the real override strategy: a missing file falls through.
		const existing = (tool: string): Strategy[] => [
			{
				name: "override",
				run: (ctx) =>
					ctx.overrides[tool] && fs.existsSync(ctx.overrides[tool])
						? { ok: true, path: ctx.overrides[tool] }
						: { ok: false, reason: "no usable override" },
			},
		];
		registry.register({ name: "pi", kind: "executor", strategies: existing("pi") });
		registry.register({ name: "pi-coding-agent", kind: "module", strategies: existing("pi-coding-agent") });
		registry.setOverrides({ pi: A.spawn, "pi-coding-agent": A.module });
		fs.rmSync(A.pkgDir, { recursive: true, force: true });
		registry.rescan();

		const fastify = buildServer(registry);
		const body = (await fastify.inject({ method: "GET", url: "/api/pi/installs" })).json().data;
		expect(body.spawn.pinned).toBe(false);
		expect(body.spawn.storedOverride).toBe(A.spawn);
		expect(body.module.storedOverride).toBe(A.module);

		// Saving Built-in clears the stale pins.
		await fastify.inject({ method: "POST", url: "/api/pi/runtime", payload: { spawn: null, module: null } });
		expect(readPersisted().pi).toBeUndefined();
		expect(readPersisted()["pi-coding-agent"]).toBeUndefined();
		await fastify.close();
	});
});
