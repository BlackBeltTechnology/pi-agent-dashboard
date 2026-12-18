import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PiCorePackage } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PackageManagerWrapper } from "../package/package-manager-wrapper.js";
import { defaultRunNpmUpdate, PiCoreUpdater, runPiSelfUpdate } from "../pi/pi-core-updater.js";

// Pi PM is mocked in other tests via vi.mock; we don't need it here because
// we never call the install/remove/update methods — only runExclusive().
vi.mock("@earendil-works/pi-coding-agent", () => ({
	DefaultPackageManager: function () {
		return {};
	},
	SettingsManager: { create: () => ({}) },
}));

function pkg(name: string, source: "global" | "managed" = "global"): PiCorePackage {
	return {
		name,
		displayName: name,
		currentVersion: "0.1.0",
		latestVersion: "0.2.0",
		updateAvailable: true,
		installSource: source,
	};
}

describe("PiCoreUpdater", () => {
	let wrapper: PackageManagerWrapper;

	beforeEach(() => {
		wrapper = new PackageManagerWrapper();
	});

	it("updates packages sequentially and emits start/output/complete events", async () => {
		const events: Array<{ name: string; phase: string; message?: string }> = [];
		const updater = new PiCoreUpdater({
			packageManagerWrapper: wrapper,
			runNpmUpdate: async (p, onOutput) => {
				onOutput("added 1 package");
			},
		});
		updater.setProgressListener((e) => events.push(e));

		const out = await updater.update([pkg("pi-foo"), pkg("pi-bar")]);

		expect(out.results).toEqual([
			{ name: "pi-foo", success: true },
			{ name: "pi-bar", success: true },
		]);
		// Per-package: start, output, complete
		const phases = events.map((e) => `${e.name}:${e.phase}`);
		expect(phases).toEqual([
			"pi-foo:start",
			"pi-foo:output",
			"pi-foo:complete",
			"pi-bar:start",
			"pi-bar:output",
			"pi-bar:complete",
		]);
	});

	it("continues after a failure and reports per-package errors", async () => {
		const updater = new PiCoreUpdater({
			packageManagerWrapper: wrapper,
			runNpmUpdate: async (p) => {
				if (p.name === "pi-bad") throw new Error("npm update exited with code 1");
			},
		});
		const events: Array<{ phase: string }> = [];
		updater.setProgressListener((e) => events.push({ phase: e.phase }));

		const out = await updater.update([pkg("pi-bad"), pkg("pi-good")]);

		expect(out.results).toEqual([
			{ name: "pi-bad", success: false, error: "npm update exited with code 1" },
			{ name: "pi-good", success: true },
		]);
		// First package emits start + error; second emits start + complete
		expect(events.map((e) => e.phase)).toEqual(["start", "error", "start", "complete"]);
	});

	it("never respawns inside the job: sessionsReloaded is 0 after a success", async () => {
		const updater = new PiCoreUpdater({
			packageManagerWrapper: wrapper,
			runNpmUpdate: async () => {
				/* success */
			},
		});
		const out = await updater.update([pkg("pi-foo")]);
		expect(out.sessionsReloaded).toBe(0);
		expect(out.results[0].success).toBe(true);
	});

	describe("#E4 run outcome of a pi-core job", () => {
		it("(a) 1 of 2 ok counts as succeeded and records the pi-core action", async () => {
			const updater = new PiCoreUpdater({
				packageManagerWrapper: wrapper,
				runNpmUpdate: async (p) => {
					if (p.name === "pi-bad") throw new Error("boom");
				},
			});
			await updater.update([pkg("pi-foo"), pkg("pi-bad")]);
			const run = wrapper.queueState().run!;
			expect(run).toMatchObject({ succeeded: 1, failedCount: 0, succeededActions: ["pi-core"] });
		});

		it("(b) 0 of 2 ok counts as failed", async () => {
			const updater = new PiCoreUpdater({
				packageManagerWrapper: wrapper,
				runNpmUpdate: async () => {
					throw new Error("boom");
				},
			});
			await updater.update([pkg("pi-foo"), pkg("pi-bar")]);
			const run = wrapper.queueState().run!;
			expect(run).toMatchObject({ succeeded: 0, failedCount: 1 });
			expect(run.failed[0]).toMatchObject({ action: "pi-core", label: "pi" });
		});

		it("(c) a rejected job counts as failed", async () => {
			const seam = vi.spyOn(wrapper, "runExclusive");
			const updater = new PiCoreUpdater({ packageManagerWrapper: wrapper, runNpmUpdate: async () => {} });
			// Force the job body to reject through the real counted path.
			const real = seam.getMockImplementation();
			seam.mockImplementation((fn, opts) => (real ?? PackageManagerWrapper.prototype.runExclusive.bind(wrapper))(
				async () => {
					await fn();
					throw new Error("kaput");
				},
				opts,
			) as never);
			await expect(updater.update([pkg("pi-foo")])).rejects.toThrow("kaput");
			expect(wrapper.queueState().run).toMatchObject({ succeeded: 0, failedCount: 1 });
		});
	});

	it("waits in the shared queue behind a running exclusive job (no busy error)", async () => {
		let release!: () => void;
		const held = new Promise<void>((r) => {
			release = r;
		});
		const locked = wrapper.runExclusive(() => held);
		const runNpmUpdate = vi.fn(async () => {});
		const updater = new PiCoreUpdater({ packageManagerWrapper: wrapper, runNpmUpdate });

		const pending = updater.update([pkg("pi-foo")]);
		await Promise.resolve();
		expect(runNpmUpdate).not.toHaveBeenCalled();

		release();
		await locked;
		const out = await pending;
		expect(out.results[0].success).toBe(true);
	});

	it("releases the busy-lock after update completes (success path)", async () => {
		const updater = new PiCoreUpdater({
			packageManagerWrapper: wrapper,
			runNpmUpdate: async () => {
				/* success */
			},
		});
		await updater.update([pkg("pi-foo")]);
		expect(wrapper.isBusy()).toBe(false);
		// Second call should be immediately permitted.
		const out = await updater.update([pkg("pi-bar")]);
		expect(out.results[0].success).toBe(true);
	});

	it("releases the busy-lock even when every package fails", async () => {
		const updater = new PiCoreUpdater({
			packageManagerWrapper: wrapper,
			runNpmUpdate: async () => {
				throw new Error("nope");
			},
		});
		await updater.update([pkg("pi-foo")]);
		expect(wrapper.isBusy()).toBe(false);
	});

	it("passes install-source-aware args & cwd to runNpmUpdate", async () => {
		const seen: Array<{ name: string; source: "global" | "managed" }> = [];
		const updater = new PiCoreUpdater({
			packageManagerWrapper: wrapper,
			runNpmUpdate: async (p) => {
				seen.push({ name: p.name, source: p.installSource });
			},
		});
		await updater.update([pkg("pi-foo", "global"), pkg("pi-bar", "managed")]);
		expect(seen).toEqual([
			{ name: "pi-foo", source: "global" },
			{ name: "pi-bar", source: "managed" },
		]);
	});

	it("swallows progress-listener exceptions without failing the update", async () => {
		const updater = new PiCoreUpdater({
			packageManagerWrapper: wrapper,
			runNpmUpdate: async () => {
				/* success */
			},
		});
		updater.setProgressListener(() => {
			throw new Error("listener explosion");
		});
		// Silence the console.error emitted by the safe-emit guard
		const err = vi.spyOn(console, "error").mockImplementation(() => {});
		const out = await updater.update([pkg("pi-foo")]);
		expect(out.results[0].success).toBe(true);
		err.mockRestore();
	});
});

// ── runPiSelfUpdate (change: rework-addons-browse-tab, D11) ──────────────────
// Fixture outputs follow the spike run (pi 1.8.0 → 1.10.0, output as the server pipes it).

const PI = "@earendil-works/pi-coding-agent";
const piPkg = (over: Partial<PiCorePackage> = {}): PiCorePackage => ({ ...pkg(PI), currentVersion: "1.8.0", latestVersion: "1.10.0", ...over });

const FIXTURES = {
	updated: { out: ["Updating pi with npm install -g @earendil-works/pi-coding-agent@1.10.0...", "Updated pi from 1.8.0 to 1.10.0"], writes: "1.10.0" },
	upToDate: { out: ["pi is already up to date (v1.8.0)"] },
	offline: { out: ["Error: Could not determine latest pi version: fetch failed (ECONNREFUSED)"], code: 1 },
	notWritable: { out: ["The global npm prefix is not writable.", "Run: sudo npm install -g @earendil-works/pi-coding-agent@1.10.0"], code: 1 },
	wsl: { out: ["This is the Windows installation of pi, run from WSL. Update it from Windows."], code: 1 },
	pnpm: { out: ["Updating pi with npm install -g @earendil-works/pi-coding-agent@1.10.0...", "Updated pi from 1.8.0 to 1.10.0"] },
	ran: { out: ["Ran mise use -g npm:@earendil-works/pi-coding-agent@1.10.0, but `pi --version` reports 1.8.0, not 1.10.0."], code: 1 },
	unknown: { out: ["line one", "line two", "line three", "line four"] },
	userCmdUpdated: { out: ["Updated pi from 1.8.0 to 1.10.0"] },
} as const;
type Fixture = { out: readonly string[]; writes?: string; code?: number };

function setupSelfUpdate(fx: Fixture, over: { userCommand?: boolean } = {}) {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-self-update-"));
	fs.mkdirSync(path.join(dir, "dist"), { recursive: true });
	fs.writeFileSync(path.join(dir, "dist", "cli.js"), "// stub\n");
	fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: PI, version: "1.8.0" }));
	const spawned: Array<{ cmd: string; args: readonly string[] }> = [];
	const _spawn = ((cmd: string, args: readonly string[]) => {
		spawned.push({ cmd, args });
		const child = new EventEmitter() as any;
		child.stdout = new EventEmitter();
		child.stderr = new EventEmitter();
		child.kill = () => {};
		setImmediate(() => {
			if (fx.writes) fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: PI, version: fx.writes }));
			child.stdout.emit("data", Buffer.from(`${fx.out.join("\n")}\n`));
			child.emit("close", fx.code ?? 0);
		});
		return child;
	}) as any;
	const npm = vi.fn(async (_p: PiCorePackage, _o: (l: string) => void) => {});
	const seams = { _spawn, _piPackageDir: () => dir, _userCommandConfigured: () => over.userCommand === true, _envBuilder: () => ({}), _runNpmUpdate: npm };
	return { dir, spawned, npm, seams };
}

describe("runPiSelfUpdate", () => {
	// test-plan #E12
	it.each([
		["updated", FIXTURES.updated, "ok", 0],
		["up-to-date", FIXTURES.upToDate, "ok", 0],
		["offline", FIXTURES.offline, "ok", 1],
		["not-writable", FIXTURES.notWritable, "ok", 1],
		["WSL-refused", FIXTURES.wsl, "ok", 1],
	] as const)("%s → success; npm called %i time(s)", async (_n, fx, _r, npmCalls) => {
		const t = setupSelfUpdate(fx);
		const lines: string[] = [];
		await runPiSelfUpdate(piPkg(), (l) => lines.push(l), t.seams);
		expect(t.npm).toHaveBeenCalledTimes(npmCalls);
		expect(t.spawned).toHaveLength(1);
		expect(t.spawned[0].args).toEqual([path.join(t.dir, "dist", "cli.js"), "update"]);
		expect(lines.length).toBeGreaterThan(0); // pi's output is piped through
		if (npmCalls) expect(lines).toContain("pi's own update was unavailable; using npm");
	});

	it("pnpm-misdetected ('Updated' line but version unchanged) → failed, no npm", async () => {
		const t = setupSelfUpdate(FIXTURES.pnpm);
		await expect(runPiSelfUpdate(piPkg(), () => {}, t.seams)).rejects.toThrow(/pi update failed/);
		expect(t.npm).not.toHaveBeenCalled();
	});

	it("'Ran …, but pi --version reports …' → failed, no npm", async () => {
		const t = setupSelfUpdate(FIXTURES.ran);
		await expect(runPiSelfUpdate(piPkg(), () => {}, t.seams)).rejects.toThrow(/reports 1\.8\.0/);
		expect(t.npm).not.toHaveBeenCalled();
	});

	it("exit 0 with no known verdict → failed with the last 3 lines, no npm", async () => {
		const t = setupSelfUpdate(FIXTURES.unknown);
		const err = await runPiSelfUpdate(piPkg(), () => {}, t.seams).catch((e: Error) => e);
		expect((err as Error).message).toContain("line two | line three | line four");
		expect((err as Error).message).not.toContain("line one");
		expect(t.npm).not.toHaveBeenCalled();
	});

	it("with a user command configured, pi's 'Updated' line is trusted", async () => {
		const t = setupSelfUpdate(FIXTURES.userCmdUpdated, { userCommand: true });
		await runPiSelfUpdate(piPkg(), () => {}, t.seams);
		expect(t.npm).not.toHaveBeenCalled();
	});

	// test-plan #E13
	it.each([
		["unavailable (not writable)", FIXTURES.notWritable],
		["offline", FIXTURES.offline],
		["failed", FIXTURES.ran],
	])("user command configured + %s → npm never spawned, result failed with pi's output", async (_n, fx) => {
		const t = setupSelfUpdate(fx, { userCommand: true });
		const err = await runPiSelfUpdate(piPkg(), () => {}, t.seams).catch((e: Error) => e);
		expect(err).toBeInstanceOf(Error);
		expect(t.npm).not.toHaveBeenCalled();
		expect((err as Error).message).toContain(fx.out[fx.out.length - 1].slice(0, 20));
	});
});

describe("PiCoreUpdater: who uses pi update", () => {
	// test-plan #E14
	const run = async (p: PiCorePackage, launch: "electron" | "standalone") => {
		const t = setupSelfUpdate(FIXTURES.updated);
		const npm = vi.fn(async () => {});
		const updater = new PiCoreUpdater({
			packageManagerWrapper: new PackageManagerWrapper(),
			runNpmUpdate: npm,
			launchSource: () => launch,
			selfUpdate: { ...t.seams, _runNpmUpdate: undefined },
		});
		const out = await updater.update([p]);
		return { spawned: t.spawned.length, npm: npm.mock.calls.length, out };
	};

	it("pi global + standalone → pi update, no npm", async () => {
		expect(await run(piPkg(), "standalone")).toMatchObject({ spawned: 1, npm: 0 });
	});
	it("pi managed → npm directly", async () => {
		expect(await run(piPkg({ installSource: "managed" }), "standalone")).toMatchObject({ spawned: 0, npm: 1 });
	});
	it("pi-agent-dashboard global → npm directly", async () => {
		expect(await run(pkg("@blackbelt-technology/pi-agent-dashboard"), "standalone")).toMatchObject({ spawned: 0, npm: 1 });
	});
	it("electron never spawns `cli.js update`", async () => {
		expect(await run(piPkg(), "electron")).toMatchObject({ spawned: 0, npm: 1 });
	});
});

describe("npm fallback permission hint", () => {
	// test-plan #E16
	it("EACCES stderr → `sudo npm install -g <pkg>@latest`, never `npm update -g`", async () => {
		const spawnFn = (() => {
			const child = new EventEmitter() as any;
			child.stdout = new EventEmitter();
			child.stderr = new EventEmitter();
			child.kill = () => {};
			setImmediate(() => {
				child.stderr.emit("data", Buffer.from("npm ERR! EACCES: permission denied"));
				child.emit("close", 243);
			});
			return child;
		}) as any;
		const err = await defaultRunNpmUpdate(piPkg(), () => {}, {
			_resolveNpm: () => ({ ok: true, argv: ["/usr/bin/npm"] }),
			_spawn: spawnFn,
			_envBuilder: () => ({}),
		}).catch((e: Error) => e);
		expect((err as Error).message).toContain(`sudo npm install -g ${PI}@latest`);
		expect((err as Error).message).not.toContain("npm update -g");
	});
});
