/**
 * REST routes for pi runtime discovery + selection.
 *
 *   GET    /api/pi/installs      → every discoverable + user-added pi install + per-consumer state
 *   POST   /api/pi/installs      → add ONE path; the server derives both entries
 *   DELETE /api/pi/installs/:id  → remove a user-added install (never the selection)
 *   POST   /api/pi/runtime       → set BOTH consumers in one atomic transaction
 *
 * Guarded by the same `networkGuard` as `/api/tools`.
 *
 * The selection is ONE request on purpose (design D7): two sequential PUTs can
 * fail between them, leaving the spawn consumer pinned and the import consumer
 * not — exactly the mismatch the picker forbids while linked. An invariant a
 * crash can break is not an invariant.
 *
 * See change: select-pi-runtime-install.
 * Registry endpoints, id-or-path selection and the floor refusal:
 * See change: pi-runtime-install-registry.
 */

import { realpathSync } from "node:fs";
import path from "node:path";
import {
	derivePiInstall,
	expandHome,
	invalidatePiCandidatesCache,
	isBelow,
	samePackageDir,
	validatePiOverridePath,
} from "@blackbelt-technology/pi-dashboard-shared/pi-installs/index.js";
import type {
	AddPiInstallRequest,
	AddPiInstallResponse,
	PiInstallEntry,
	PiInstallsResponse,
	SetPiRuntimeRequest,
} from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import type { ToolRegistry } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import type { ApiResponse } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { FastifyInstance } from "fastify";
import { type PiInstallRecord, PiInstallRegistryStore } from "../pi/pi-install-registry.js";
import {
	consumerDivergenceMessage,
	PI_MODULE_TOOL,
	PI_SPAWN_TOOL,
	type PiRuntimeDeps,
	piRuntimeFloor,
	piRuntimeSnapshot,
} from "../pi/pi-runtime.js";
import type { NetworkGuard } from "./route-deps.js";

export interface PiRuntimeRoutesDeps {
	registry: ToolRegistry;
	networkGuard: NetworkGuard;
	/** Test seam: overrides the enumeration inputs. */
	runtimeDeps?: PiRuntimeDeps;
	/** User-added installs; defaults to `~/.pi/dashboard/pi-installs.json`. */
	installsStore?: PiInstallRegistryStore;
}

function canonicalDir(p: string): string {
	try {
		return realpathSync(p);
	} catch {
		return p;
	}
}

function buildInstallsResponse(
	deps: PiRuntimeDeps = {},
): PiInstallsResponse {
	const snap = piRuntimeSnapshot(deps);
	return {
		installs: snap.candidates.map((c) => ({
			key: c.key,
			label: c.label,
			// Canonical (realpath'd) so the picker's one-row-per-package-dir
			// merge sees a symlinked prefix and its real path as one install.
			pkgDir: c.pkgDir ? canonicalDir(c.pkgDir) : null,
			spawnEntry: c.spawnEntry,
			moduleEntry: c.moduleEntry,
			version: c.version,
			meetsFloor: c.meetsFloor,
			floorUnknown: c.floorUnknown,
			readOnly: c.readOnly ?? false,
			usedBy: {
				spawn: snap.spawn.candidateKey === c.key,
				module: snap.module.candidateKey === c.key,
			},
			id: c.addedId ?? null,
			addedPath: c.addedPath ?? null,
			removable: c.addedId !== undefined,
			tooOld: !c.meetsFloor,
			missing: c.missing ?? false,
		})),
		spawn: snap.spawn,
		module: snap.module,
		inSync: snap.inSync,
		consumerDiverged: snap.consumerDiverged,
		divergenceMessage: consumerDivergenceMessage(snap),
		installSetDiverged: snap.installSetDiverged,
		installSetVersions: snap.installSetVersions,
		floor: snap.floor,
	};
}

/**
 * Validate ONE consumer's selection. `null` is Built-in (clears the pin in the
 * same transaction). A string is a registry id or a path — folder, either
 * entry file, or `~/…` — and must survive `validatePiOverridePath` for this
 * lane, which maps it to the lane's entry. A KNOWN version below the floor is
 * refused: such an install may be listed but never selected.
 */
function resolveSelection(
	field: "spawn" | "module",
	value: string | null | undefined,
	added: PiInstallRecord[],
	floor: string,
): { value: string | null } | { error: string } {
	if (value === null) return { value: null };
	if (typeof value !== "string" || !value.trim()) {
		return { error: `body.${field} must be a registry id, an absolute path or null` };
	}
	const raw = value.trim();
	const rec = added.find((r) => r.id === raw || `added:${r.id}` === raw);
	const candidate = rec ? (field === "spawn" ? rec.spawnEntry : rec.moduleEntry) : expandHome(raw);
	if (!path.isAbsolute(candidate)) {
		return { error: `${field}: use an absolute path or one starting with ~/` };
	}
	const check = validatePiOverridePath(candidate, {}, field);
	if (!check.ok) {
		return {
			error: `${field}: ${check.reason} (failed check: ${check.failedCheck})`,
		};
	}
	if (check.version && isBelow(check.version, floor)) {
		return { error: `${field}: pi ${check.version} is too old (needs ${floor}+)` };
	}
	return { value: check.resolvedPath ?? candidate };
}

export function registerPiRuntimeRoutes(
	fastify: FastifyInstance,
	{ registry, networkGuard, runtimeDeps, installsStore }: PiRuntimeRoutesDeps,
): void {
	const store = installsStore ?? new PiInstallRegistryStore();
	// The registry is re-read on every call so a second tab's add is visible.
	const currentDeps = (): PiRuntimeDeps => ({
		registry,
		...(runtimeDeps ?? {}),
		addedInstalls: store.list(),
	});

	// ── GET /api/pi/installs ───────────────────────────────────────────
	fastify.get(
		"/api/pi/installs",
		{ preHandler: networkGuard },
		async () =>
			({
				success: true,
				data: buildInstallsResponse(currentDeps()),
			}) satisfies ApiResponse<PiInstallsResponse>,
	);

	// ── POST /api/pi/installs ──────────────────────────────────────────
	// ONE path in; the server derives both entries. A below-floor install is
	// accepted into the list (listed as tooOld, refused on selection). An
	// install already found on this computer is not duplicated: its existing
	// row is returned as `added`.
	fastify.post<{ Body: AddPiInstallRequest }>(
		"/api/pi/installs",
		{ preHandler: networkGuard },
		async (request, reply) => {
			const input = request.body?.path;
			if (typeof input !== "string" || !input.trim()) {
				reply.status(400);
				return { success: false, error: "body.path is required" } satisfies ApiResponse;
			}
			const derived = derivePiInstall(input);
			if (!derived.ok) {
				reply.status(400);
				return { success: false, error: derived.reason } satisfies ApiResponse;
			}
			// Fresh discovery: a cached row could predate this package's entries.
			invalidatePiCandidatesCache();
			const before = buildInstallsResponse(currentDeps());
			const found = before.installs.find((i) => !i.readOnly && !i.missing && samePackageDir(i.pkgDir, derived.pkgDir));
			if (found) {
				return { success: true, data: { added: found, state: before } } satisfies ApiResponse<AddPiInstallResponse>;
			}
			const record = store.add({
				path: expandHome(input.trim()),
				spawnEntry: derived.spawnEntry,
				moduleEntry: derived.moduleEntry,
			});
			// Audit line: a network-reachable write of a path later executed as pi.
			fastify.log.info(
				{ action: "add", id: record.id, path: derived.pkgDir, version: derived.version },
				"pi install registry changed",
			);
			const state = buildInstallsResponse(currentDeps());
			const added = state.installs.find((i) => i.id === record.id) as PiInstallEntry;
			return { success: true, data: { added, state } } satisfies ApiResponse<AddPiInstallResponse>;
		},
	);

	// ── DELETE /api/pi/installs/:id ────────────────────────────────────
	// Edits the list only. The selection is a separate, Save-bar-committed
	// write, so a removed install that was selected stays pinned until Save.
	fastify.delete<{ Params: { id: string } }>(
		"/api/pi/installs/:id",
		{ preHandler: networkGuard },
		async (request, reply) => {
			const removed = store.remove(request.params.id);
			if (!removed) {
				reply.status(404);
				return { success: false, error: "no such pi install" } satisfies ApiResponse;
			}
			fastify.log.info(
				{ action: "remove", id: removed.id, path: removed.spawnEntry },
				"pi install registry changed",
			);
			return {
				success: true,
				data: buildInstallsResponse(currentDeps()),
			} satisfies ApiResponse<PiInstallsResponse>;
		},
	);

	// ── POST /api/pi/runtime ───────────────────────────────────────────
	fastify.post<{ Body: SetPiRuntimeRequest }>(
		"/api/pi/runtime",
		{ preHandler: networkGuard },
		async (request, reply) => {
			const body = request.body ?? {};
			const changes: Record<string, string | null> = {};
			const added = store.list();
			const floor = piRuntimeFloor(runtimeDeps);

			for (const [field, tool] of [
				["spawn", PI_SPAWN_TOOL],
				["module", PI_MODULE_TOOL],
			] as const) {
				if (!(field in body)) continue;
				const resolved = resolveSelection(field, body[field], added, floor);
				if ("error" in resolved) {
					reply.status(400);
					return { success: false, error: resolved.error } satisfies ApiResponse;
				}
				changes[tool] = resolved.value;
			}

			if (Object.keys(changes).length === 0) {
				reply.status(400);
				return {
					success: false,
					error: "body must name at least one of `spawn` or `module`",
				} satisfies ApiResponse;
			}

			// One persist. A throwing persist leaves BOTH the file and the
			// in-memory cache untouched (OverridesStore.setMany). Caught here so
			// the failure returns this route's own envelope instead of Fastify's
			// default handler echoing the raw error text to the caller.
			try {
				registry.setOverrides(changes);
			} catch (err) {
				request.log.error({ err }, "pi runtime selection failed to persist");
				reply.status(500);
				return {
					success: false,
					error: "failed to persist the pi runtime selection",
				} satisfies ApiResponse;
			}

			// Audit line: which pi each consumer was pointed at, and when. The
			// runtime choice is a security-relevant, network-reachable change
			// whose effect (a different executed binary) shows up much later and
			// nowhere else in the logs — without this, "why is this box running
			// a different pi than yesterday" has no answer.
			// See change: select-pi-runtime-install.
			fastify.log.info(
				{
					spawn: PI_SPAWN_TOOL in changes ? (changes[PI_SPAWN_TOOL] ?? "built-in") : "unchanged",
					module: PI_MODULE_TOOL in changes ? (changes[PI_MODULE_TOOL] ?? "built-in") : "unchanged",
				},
				"pi runtime selection applied",
			);

			// `setOverrides` bypasses `setOverride`, so the registry's cached
			// Resolution must be dropped explicitly or the very next spawn would
			// use the OLD binary while the UI showed the new selection.
			registry.rescan(PI_SPAWN_TOOL);
			registry.rescan(PI_MODULE_TOOL);

			return {
				success: true,
				data: buildInstallsResponse(currentDeps()),
			} satisfies ApiResponse<PiInstallsResponse>;
		},
	);
}
