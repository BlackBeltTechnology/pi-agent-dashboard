/**
 * Pi core package updater.
 *
 * Global pi updates through its own `pi update` with an npm fallback
 * (`runPiSelfUpdate`). Otherwise runs `npm install -g <pkg>@latest` for globally-installed packages or
 * `npm install <pkg>@latest` in `~/.pi-dashboard/` for managed installs.
 * The `@latest` suffix is required because the consuming `package.json`
 * dependency range (e.g. `^0.70.0`) would otherwise pin updates to the
 * same minor — breaking cross-minor upgrades that pi now ships routinely
 * (0.71+ minors carry breaking changes per its CHANGELOG).
 * Runs as an exclusive job in PackageManagerWrapper's queue so extension
 * operations and core updates never run concurrently.
 *
 * See change: fix-pi-core-update-cross-minor.
 */
import { spawn } from "node:child_process"; // ban:child_process-ok npm-update streams stdout/stderr via pipe for progress events; refactor to platform/spawn Recipe is tracked tech debt
import path from "node:path";
import os from "node:os";
import { existsSync, readFileSync } from "node:fs";
import type { PiCorePackage, PiCoreUpdateResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { getDefaultRegistry } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import { normalizeEnvPathKey } from "@blackbelt-technology/pi-dashboard-shared/platform/env-path-key.js";
import { prependManagedNodeToPath } from "@blackbelt-technology/pi-dashboard-shared/platform/managed-node-path.js";
import type { LaunchSource } from "@blackbelt-technology/pi-dashboard-shared/dashboard-starter.js";
import type { PackageManagerWrapper } from "../package/package-manager-wrapper.js";
import { resolvePiPackageDir } from "./pi-package-dir.js";

const PI_PACKAGE_NAME = "@earendil-works/pi-coding-agent";

const UPDATE_TIMEOUT_MS = 5 * 60 * 1000; // 5 min per package

const MANAGED_DIR = path.join(os.homedir(), ".pi-dashboard");

export interface UpdateProgressEvent {
	name: string;
	phase: "start" | "output" | "complete" | "error";
	message?: string;
}

export type UpdateProgressListener = (event: UpdateProgressEvent) => void;

export interface PiCoreUpdaterOptions {
	packageManagerWrapper: PackageManagerWrapper;
	/** Test seam: override spawner. */
	runNpmUpdate?: (pkg: PiCorePackage, onOutput: (line: string) => void) => Promise<void>;
	/** Optional: called after successful update of at least one package. */
	onAllComplete?: () => Promise<number>;
	/** Launch source; `electron` never runs pi's own updater (read-only bundle). Default: not electron. */
	launchSource?: () => LaunchSource;
	/** Test seams for `runPiSelfUpdate`. */
	selfUpdate?: PiSelfUpdateSeams;
}

/**
 * Test seams for `defaultRunNpmUpdate`. Production callers omit
 * `_seams`; tests inject fakes to avoid real spawns.
 *
 * `_resolveNpm` defaults to `getDefaultRegistry().resolveExecutor("npm")`.
 * `_spawn` defaults to `node:child_process` `spawn`.
 * `_envBuilder` defaults to
 * `prependManagedNodeToPath(normalizeEnvPathKey(process.env))` — the win32
 * `Path` key is collapsed to `PATH` first so the prepend does not leave a
 * `Path`/`PATH` pair. See change: fix-windows-path-env-key-casing.
 */
export interface DefaultRunNpmUpdateSeams {
	_resolveNpm?: () =>
		| { ok: true; argv: string[] }
		| { ok: false; reason: string };
	_spawn?: typeof spawn;
	_envBuilder?: () => NodeJS.ProcessEnv;
}

/**
 * Default npm-update runner.
 *
 * After change `embed-managed-node-runtime`:
 *   - Resolves the `npm` binary via `ToolRegistry.resolve("npm")` so
 *     the managed-Node runtime (when installed) is preferred over the
 *     system PATH — the user-visible regression class this change
 *     exists to prevent (`npm update exited with code 1` on a fresh
 *     Windows install with no system Node).
 *   - Refuses to spawn a bare `"npm"` if the registry can't resolve
 *     it. Surfaces a clear `npm` unresolved error per the spec
 *     scenario "ToolRegistry resolution failure surfaces a clear
 *     error".
 *   - Prepends the managed Node directory to the spawned child's
 *     `PATH` via `prependManagedNodeToPath`, so any nested `node` /
 *     `npm` invocation inside the npm subprocess also resolves to the
 *     managed runtime.
 */
export function defaultRunNpmUpdate(
	pkg: PiCorePackage,
	onOutput: (line: string) => void,
	seams: DefaultRunNpmUpdateSeams = {},
): Promise<void> {
	return new Promise((resolve, reject) => {
		// Always target the npm `latest` dist-tag — bypasses the
		// consuming package.json range so cross-minor jumps work. See
		// change: fix-pi-core-update-cross-minor.
		const spec = `${pkg.name}@latest`;
		const args =
			pkg.installSource === "global"
				? ["install", "-g", spec]
				: ["install", spec];
		const cwd = pkg.installSource === "managed" ? MANAGED_DIR : process.cwd();

		if (pkg.installSource === "managed" && !existsSync(MANAGED_DIR)) {
			reject(new Error(`Managed install directory not found: ${MANAGED_DIR}`));
			return;
		}

		// Resolve npm via ToolRegistry: managed runtime > override > PATH.
		// On unresolved, refuse — do not fall back to bare spawn("npm").
		const resolveNpm =
			seams._resolveNpm ??
			(() => {
				const r = getDefaultRegistry().resolveExecutor("npm");
				return r.ok && r.path
					? { ok: true as const, argv: r.argv }
					: { ok: false as const, reason: "no override, no managed runtime, no npm on PATH" };
			});
		const npmRes = resolveNpm();
		if (!npmRes.ok) {
			reject(new Error(
				`npm could not be resolved (${npmRes.reason}). ` +
				"Install Node.js or run `pi-dashboard repair` to restore the managed Node runtime.",
			));
			return;
		}

		// `argv` is ready-to-spawn: on Windows + an npm-cli.js resolution
		// it is `[node.exe, npm-cli.js]` (bypasses the .cmd shim and the
		// cmd.exe console flash); elsewhere it is `[npm]`.
		const [cmd, ...argvPrefix] = npmRes.argv;
		const spawnFn = seams._spawn ?? spawn;
		const envFn = seams._envBuilder ?? (() => prependManagedNodeToPath(normalizeEnvPathKey(process.env)));
		const child = spawnFn(cmd, [...argvPrefix, ...args], {
			cwd,
			stdio: ["ignore", "pipe", "pipe"],
			env: envFn(),
			windowsHide: true,
		});

		const timer = setTimeout(() => {
			child.kill("SIGKILL");
			reject(new Error(`npm update timed out after ${UPDATE_TIMEOUT_MS / 1000}s`));
		}, UPDATE_TIMEOUT_MS);

		let stderrBuf = "";

		child.stdout?.on("data", (chunk: Buffer) => {
			const lines = chunk.toString().split("\n").filter((l) => l.trim());
			for (const line of lines) onOutput(line);
		});

		child.stderr?.on("data", (chunk: Buffer) => {
			const text = chunk.toString();
			stderrBuf += text;
			const lines = text.split("\n").filter((l) => l.trim());
			for (const line of lines) onOutput(line);
		});

		child.on("error", (err) => {
			clearTimeout(timer);
			reject(err);
		});

		child.on("close", (code) => {
			clearTimeout(timer);
			if (code === 0) {
				resolve();
			} else {
				const hint =
					pkg.installSource === "global" && /permission|EACCES|EPERM|EROFS/i.test(stderrBuf)
						? ` (permission error — try: sudo npm install -g ${pkg.name}@latest)`
						: "";
				reject(new Error(`npm install exited with code ${code}${hint}`));
			}
		});
	});
}

/** Test seams for `runPiSelfUpdate`; production callers omit them. */
export interface PiSelfUpdateSeams {
	_spawn?: typeof spawn;
	/** Package dir of the pi the server runs (default: tool-registry resolution). */
	_piPackageDir?: () => string | null;
	/** True when `PI_SELF_UPDATE_COMMAND` / `selfUpdateCommand` is configured. */
	_userCommandConfigured?: () => boolean;
	_envBuilder?: () => NodeJS.ProcessEnv;
	/** Fallback runner (default `defaultRunNpmUpdate`). */
	_runNpmUpdate?: (pkg: PiCorePackage, onOutput: (line: string) => void) => Promise<void>;
	/** Seams forwarded to the default npm fallback. */
	_npmSeams?: DefaultRunNpmUpdateSeams;
}

type PiSelfUpdateVerdict = "updated" | "up-to-date" | "offline" | "unavailable" | "failed";

// biome-ignore lint/suspicious/noControlCharactersInRegex: strips ANSI colour codes from pi's output
const ANSI_RE = /\u001b\[[0-9;]*m/g;

function readPkgVersion(dir: string): string | null {
	try {
		const v = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf-8"))?.version;
		return typeof v === "string" ? v : null;
	} catch {
		return null;
	}
}

/** True when the user told pi how to update itself (env or global `selfUpdateCommand` setting). */
function userSelfUpdateCommandConfigured(): boolean {
	if (process.env.PI_SELF_UPDATE_COMMAND) return true;
	try {
		const raw = JSON.parse(readFileSync(path.join(os.homedir(), ".pi", "agent", "settings.json"), "utf-8"));
		const cmd = raw?.selfUpdateCommand;
		return Array.isArray(cmd) ? cmd.length > 0 : typeof cmd === "string" && cmd.trim() !== "";
	} catch {
		return false;
	}
}

/**
 * Classify one `pi update` run from pi's verdict lines plus the installed
 * version (never the exit code). See change: rework-addons-browse-tab (D11).
 */
function classifyPiUpdate(
	lines: string[],
	before: string | null,
	after: string | null,
	userCommand: boolean,
): PiSelfUpdateVerdict {
	const text = lines.join("\n");
	if (/Ran .*, but .*--version.* reports/i.test(text)) return "failed";
	const updatedLine = /Updated \S+ from \S+ to (\S+)/.exec(text);
	const withTarget = /Updating \S+ with .*@([^\s@]+?)(?:\.\.\.)?(?:\s|$)/.exec(text);
	if (updatedLine) {
		// With a user command pi re-checked `pi --version` itself: trust the line.
		if (userCommand) return "updated";
		const target = updatedLine[1] ?? withTarget?.[1];
		// pi prints "Updated" after the child exits 0 without re-checking on its npm/pnpm path.
		return target && after === target && after !== before ? "updated" : "failed";
	}
	if (/already up to date/i.test(text)) return "up-to-date";
	if (/Could not determine latest/i.test(text)) return "offline";
	if (/not writable|PI_SELF_UPDATE_COMMAND|using the package manager|run from WSL/i.test(text)) return "unavailable";
	return "failed";
}

/**
 * Update pi through its own `pi update` (`node <pkg>/dist/cli.js update`), with
 * the npm path as fallback. Resolves on success, rejects on failure.
 *
 *   - updated / up-to-date → success, no fallback.
 *   - offline / unavailable → `defaultRunNpmUpdate`, unless the user configured
 *     their own update command (then the failure is final: npm would install a
 *     second global pi).
 *   - failed → reject with pi's last output lines, never falls back.
 *
 * See change: rework-addons-browse-tab (D11).
 */
export async function runPiSelfUpdate(
	pkg: PiCorePackage,
	onOutput: (line: string) => void,
	seams: PiSelfUpdateSeams = {},
): Promise<void> {
	const runNpm = seams._runNpmUpdate ?? ((p, o) => defaultRunNpmUpdate(p, o, seams._npmSeams));
	const pkgDir = (seams._piPackageDir ?? (() => resolvePiPackageDir()))();
	const cli = pkgDir ? path.join(pkgDir, "dist", "cli.js") : null;
	const userCommand = (seams._userCommandConfigured ?? userSelfUpdateCommandConfigured)();

	const fallback = async (reason: string, lines: string[]): Promise<void> => {
		if (userCommand) {
			throw new Error(`pi update failed (${reason}); your configured update command is used, npm is not: ${lines.slice(-3).join(" | ")}`);
		}
		onOutput("pi's own update was unavailable; using npm");
		await runNpm(pkg, onOutput);
	};

	if (!pkgDir || !cli || !existsSync(cli)) return fallback("pi package not found", []);

	const before = readPkgVersion(pkgDir);
	const lines: string[] = [];
	const spawnFn = seams._spawn ?? spawn;
	const env = (seams._envBuilder ?? (() => prependManagedNodeToPath(normalizeEnvPathKey(process.env))))();
	await new Promise<void>((resolve, reject) => {
		const child = spawnFn(process.execPath, [cli, "update"], {
			cwd: pkgDir,
			stdio: ["ignore", "pipe", "pipe"],
			env,
			windowsHide: true,
		});
		const timer = setTimeout(() => {
			child.kill("SIGKILL");
			reject(new Error(`pi update timed out after ${UPDATE_TIMEOUT_MS / 1000}s`));
		}, UPDATE_TIMEOUT_MS);
		const onData = (chunk: Buffer) => {
			for (const raw of chunk.toString().split("\n")) {
				const line = raw.replace(ANSI_RE, "").trim();
				if (!line) continue;
				lines.push(line);
				onOutput(line);
			}
		};
		child.stdout?.on("data", onData);
		child.stderr?.on("data", onData);
		child.on("error", (err) => {
			clearTimeout(timer);
			reject(err);
		});
		child.on("close", () => {
			clearTimeout(timer);
			resolve();
		});
	});

	const verdict = classifyPiUpdate(lines, before, readPkgVersion(pkgDir), userCommand);
	if (verdict === "updated" || verdict === "up-to-date") return;
	if (verdict === "offline" || verdict === "unavailable") return fallback(verdict, lines);
	throw new Error(`pi update failed: ${lines.slice(-3).join(" | ") || "no output"}`);
}

export class PiCoreUpdater {
	private listener: UpdateProgressListener | undefined;
	private readonly pmWrapper: PackageManagerWrapper;
	private readonly runNpmUpdate: (
		pkg: PiCorePackage,
		onOutput: (line: string) => void,
	) => Promise<void>;
	private readonly onAllComplete: (() => Promise<number>) | undefined;
	private readonly launchSource: () => LaunchSource;
	private readonly selfUpdate: PiSelfUpdateSeams;

	constructor(opts: PiCoreUpdaterOptions) {
		this.launchSource = opts.launchSource ?? (() => "standalone");
		this.selfUpdate = opts.selfUpdate ?? {};
		this.pmWrapper = opts.packageManagerWrapper;
		this.runNpmUpdate = opts.runNpmUpdate ?? defaultRunNpmUpdate;
		this.onAllComplete = opts.onAllComplete;
	}

	setProgressListener(listener: UpdateProgressListener | undefined): void {
		this.listener = listener;
	}

	/**
	 * Update a set of core packages sequentially as an exclusive queue job
	 * (waits FIFO behind running/queued jobs; never throws "busy"). The job key
	 * is the resolved package-name set, so an identical request joins the
	 * queued/running one. `opts.signal` drops this caller while still queued.
	 *
	 * Returns per-package results plus the count of sessions reloaded
	 * after a successful update.
	 */
	async update(
		packages: PiCorePackage[],
		opts: { signal?: AbortSignal } = {},
	): Promise<{ results: PiCoreUpdateResult[]; sessionsReloaded: number }> {
		const names = packages.map((p) => p.name).sort().join(",");
		return this.pmWrapper.runExclusive(async () => {
			const results: PiCoreUpdateResult[] = [];

			for (const pkg of packages) {
				this.emit({ name: pkg.name, phase: "start", message: `Updating ${pkg.name}...` });
				try {
					const onOutput = (line: string) => this.emit({ name: pkg.name, phase: "output", message: line });
					// pi's own updater: only the global pi row, never under Electron (read-only bundle).
					if (pkg.name === PI_PACKAGE_NAME && pkg.installSource === "global" && this.launchSource() !== "electron") {
						await runPiSelfUpdate(pkg, onOutput, { _runNpmUpdate: this.runNpmUpdate, ...this.selfUpdate });
					} else {
						await this.runNpmUpdate(pkg, onOutput);
					}
					results.push({ name: pkg.name, success: true });
					this.emit({ name: pkg.name, phase: "complete", message: `Updated ${pkg.name}` });
				} catch (err) {
					const msg = (err as Error).message ?? String(err);
					results.push({ name: pkg.name, success: false, error: msg });
					this.emit({ name: pkg.name, phase: "error", message: msg });
				}
			}

			let sessionsReloaded = 0;
			if (results.some((r) => r.success) && this.onAllComplete) {
				try {
					sessionsReloaded = await this.onAllComplete();
				} catch (err) {
					console.error("[pi-core-updater] session reload failed:", err);
				}
			}

			return { results, sessionsReloaded };
		}, { label: "pi-core update", source: `pi-core:${names}`, key: `pi-core:${names}`, signal: opts.signal });
	}

	private emit(event: UpdateProgressEvent): void {
		try {
			this.listener?.(event);
		} catch (err) {
			console.error("[pi-core-updater] progress listener error:", err);
		}
	}
}
