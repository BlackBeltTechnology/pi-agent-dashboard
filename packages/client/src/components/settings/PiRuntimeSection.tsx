/**
 * Pi runtime picker — ONE list of pi installs (Built-in, found on this
 * computer, added by the user). Picking a row sets BOTH consumers:
 *   · New sessions   → the `pi` executor
 *   · Server imports → the `pi-coding-agent` module
 * A collapsed "Advanced" lets the user choose the server-imports install
 * separately; it opens expanded only when the saved lanes already differ.
 *
 * Selecting is pending state only. The Settings page Save bar commits it
 * (`useSettingsDraftSource`, id `pi-runtime`) with ONE `POST /api/pi/runtime`
 * carrying both lanes (design D7 of select-pi-runtime-install). Discard resets.
 * "Add a pi" and Remove edit the LIST at once, never the selection.
 *
 * The row rules live in `pi-runtime-state.ts` (pure, unit-tested).
 *
 * See change: pi-runtime-install-registry (supersedes the two-column grid of
 * select-pi-runtime-install).
 */

import { useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiAlert, mdiRefresh } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLaunchSource } from "../../hooks/useLaunchSource.js";
import { getApiBase } from "../../lib/api/api-context.js";
import {
	addPiInstall,
	fetchPiInstalls,
	type PiInstallsResponse,
	removePiInstall,
	setPiRuntime,
} from "../../lib/api/pi-runtime-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { PathPickerDialog } from "../primitives/PathPickerDialog.js";
import { Advanced, BTN, CONTROL, ItemRow } from "./kit/index.js";
import { BUILTIN_KEY, laneValue, type PickerRow, resolvePickerState } from "./pi-runtime-state.js";

type Hint = { tone: "ok" | "warn"; text: string } | null;

function versionTitle(v: string | null): string {
	return v ? `pi ${v}` : i18nT("piRuntime.unknownVersion", undefined, "pi (version unknown)");
}

function rowMeta(row: PickerRow, floor: string): string {
	const where = row.location ?? "";
	if (row.kind === "builtin") return i18nT("piRuntime.builtIn", undefined, "Built-in");
	if (row.missing) return `${i18nT("piRuntime.notFound", undefined, "Not found")} · ${where}`;
	if (row.tooOld) return `${i18nT("piRuntime.tooOld", { minimum: floor }, `Too old (needs ${floor}+)`)} · ${where}`;
	if (row.kind === "current") return `${i18nT("piRuntime.current", undefined, "Current")} · ${where}`;
	if (row.kind === "added") return where;
	return `${row.label} · ${where}`;
}

export function PiRuntimeSection() {
	const [data, setData] = useState<PiInstallsResponse | null>(null);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	// Pending row keys. `undefined` = untouched (the saved selection).
	const [pendingSpawn, setPendingSpawn] = useState<string | undefined>();
	const [pendingModule, setPendingModule] = useState<string | undefined>();
	const [adding, setAdding] = useState(false);
	const [addPath, setAddPath] = useState("");
	const [addHint, setAddHint] = useState<Hint>(null);
	const [addBusy, setAddBusy] = useState(false);
	const [browsing, setBrowsing] = useState(false);
	const [restartOffer, setRestartOffer] = useState(false);
	const [sessionNote, setSessionNote] = useState<string | null>(null);
	const launchSource = useLaunchSource();
	// Bumped by Discard: an Add/Remove that resolves afterwards keeps its list
	// update but must not re-stage a pending pick the user just discarded.
	const draftGen = useRef(0);
	// Bumped by every successful Save: an Add/Remove response captured before it
	// carries an older saved baseline, so the picker re-reads instead.
	const saveSeq = useRef(0);

	const reload = useCallback(async () => {
		try {
			setLoading(true);
			setError(null);
			setData(await fetchPiInstalls());
			setPendingSpawn(undefined);
			setPendingModule(undefined);
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void reload();
	}, [reload]);

	const state = useMemo(() => (data ? resolvePickerState(data) : null), [data]);
	const spawnKey = pendingSpawn ?? state?.savedSpawn ?? BUILTIN_KEY;
	const moduleKey = pendingModule ?? state?.savedModule ?? BUILTIN_KEY;
	const rowByKey = useCallback((k: string) => state?.rows.find((r) => r.key === k), [state]);
	const spawnChanged = !!state && spawnKey !== state.savedSpawn;
	const moduleChanged = !!state && moduleKey !== state.savedModule;
	const isDirty = spawnChanged || moduleChanged;

	const commit = useCallback(async () => {
		const spawnRow = rowByKey(spawnKey);
		const moduleRow = rowByKey(moduleKey);
		if (!data || !spawnRow || !moduleRow) throw new Error("the selected pi install is no longer listed");
		// Only changed lanes are sent; both still land in ONE persist.
		const body: { spawn?: string | null; module?: string | null } = {};
		if (spawnChanged) body.spawn = laneValue(spawnRow, "spawn");
		if (moduleChanged) body.module = laneValue(moduleRow, "module");
		const previousVersion = data.spawn.version;
		try {
			const next = await setPiRuntime(body);
			saveSeq.current += 1;
			setError(null);
			setData(next);
			setPendingSpawn(undefined);
			setPendingModule(undefined);
			setRestartOffer(moduleChanged);
			// Advisory only: never hold the page Save on the sessions lookup.
			setSessionNote(null);
			if (spawnChanged) void describeRunningSessions(previousVersion).then(setSessionNote);
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
			throw e;
		}
	}, [data, moduleChanged, moduleKey, rowByKey, spawnChanged, spawnKey]);

	/**
	 * A list response is applied only when no Save landed since it was
	 * requested; otherwise re-read until the snapshot is newer than every Save.
	 */
	const latestState = useCallback(async (seq: number, snapshot: PiInstallsResponse): Promise<PiInstallsResponse> => {
		let next = snapshot;
		let at = seq;
		while (at !== saveSeq.current) {
			at = saveSeq.current;
			next = await fetchPiInstalls();
		}
		return next;
	}, []);

	const reset = useCallback(() => {
		draftGen.current += 1;
		setPendingSpawn(undefined);
		setPendingModule(undefined);
	}, []);

	useSettingsDraftSource({ id: "pi-runtime", page: "pi", isDirty, commit, reset });

	const pick = (row: PickerRow) => {
		// One pick sets BOTH lanes — splitting is only possible under Advanced.
		// A user edit supersedes any Add/Remove still in flight.
		draftGen.current += 1;
		setPendingSpawn(row.key);
		setPendingModule(row.key);
	};

	const onAdd = async () => {
		setAddBusy(true);
		const gen = draftGen.current;
		const seq = saveSeq.current;
		try {
			const res = await addPiInstall(addPath);
			setData(await latestState(seq, res.state));
			const { added } = res;
			// The bundled install IS Built-in; any other key must be a visible, selectable row.
			const rows = resolvePickerState(res.state).rows;
			const stageKey =
				added.key === "bare-import" && !rows.some((r) => r.key === added.key)
					? BUILTIN_KEY
					: rows.some((r) => r.key === added.key && r.selectable)
						? added.key
						: null;
			if (added.tooOld) {
				setAddHint({
					tone: "warn",
					text: i18nT("piRuntime.addTooOld", { version: added.version ?? "" }, `pi ${added.version} is too old`),
				});
			} else {
				setAddHint({ tone: "ok", text: versionTitle(added.version) });
				// A usable new install becomes the pending pick (Save commits it).
				if (stageKey && gen === draftGen.current) {
					// Staging is an edit too: an older Remove must not overwrite it.
					draftGen.current += 1;
					setPendingSpawn(stageKey);
					setPendingModule(stageKey);
				}
			}
		} catch (e) {
			setAddHint({ tone: "warn", text: e instanceof Error ? e.message : String(e) });
		} finally {
			setAddBusy(false);
		}
	};

	const onRemove = async (row: PickerRow) => {
		if (!row.id) return;
		const gen = draftGen.current;
		const seq = saveSeq.current;
		try {
			const next = await removePiInstall(row.id);
			setData(await latestState(seq, next));
			// A removed EFFECTIVE selection falls back to Built-in (Save commits it);
			// a different pending pick survives.
			if (gen !== draftGen.current) return;
			if (spawnKey === row.key) setPendingSpawn(BUILTIN_KEY);
			if (moduleKey === row.key) setPendingModule(BUILTIN_KEY);
		} catch (e) {
			setError(e instanceof Error ? e.message : String(e));
		}
	};

	const pendingSplit = spawnKey !== moduleKey;
	const floor = data?.floor ?? "";
	const selectableRows = state?.rows.filter((r) => r.selectable) ?? [];

	return (
		<div data-testid="pi-runtime-section">
			{loading && !data && (
				<div className="text-xs text-[var(--text-secondary)]">
					{i18nT("piRuntime.loading", undefined, "Loading pi installs…")}
				</div>
			)}

			{error && (
				// X13: the section degrades to an error state; the rest of
				// Settings keeps rendering because this is a leaf component.
				<div data-testid="pi-runtime-error" className="text-xs text-[var(--status-error)] flex items-center gap-1 py-2">
					<Icon path={mdiAlert} size={0.6} />
					{!data && i18nT("piRuntime.loadFailed", undefined, "Could not load pi installs.")} {error}
					{!data && (
						<button type="button" onClick={() => void reload()} className={`ml-2 ${BTN}`} aria-label={i18nT("common.retry", undefined, "Retry")}>
							<Icon path={mdiRefresh} size={0.6} />
						</button>
					)}
				</div>
			)}

			{state && (
				<div className="flex flex-col gap-3">
					<div role="radiogroup" aria-label={i18nT("piRuntime.listLabel", undefined, "Pi installs")} className="flex flex-col gap-1" data-testid="pi-install-list">
						{state.rows.map((row) => {
							const on = spawnKey === row.key;
							return (
								<div
									key={row.key}
									data-testid={`pi-row-${row.key}`}
									data-selected={on}
									className={`flex items-center gap-3 rounded-md px-2 ${on ? "bg-[var(--bg-tertiary)]" : ""} ${row.selectable ? "" : "opacity-60"}`}
								>
									<input
										type="radio"
										name="pi-runtime"
										data-testid={`pi-row-${row.key}-radio`}
										aria-label={`${versionTitle(row.version)} · ${rowMeta(row, floor)}`}
										checked={on}
										disabled={!row.selectable}
										onChange={() => pick(row)}
										className="size-4 shrink-0 accent-[var(--accent-primary)]"
									/>
									<div className="min-w-0 flex-1">
										<ItemRow
											title={versionTitle(row.version)}
											meta={rowMeta(row, floor)}
											status={
												row.kind === "builtin" ? (
													<span className="rounded-full border border-[var(--border-secondary)] px-1.5 text-[11px] text-[var(--text-secondary)]">
														{i18nT("piRuntime.default", undefined, "Default")}
													</span>
												) : undefined
											}
											menu={row.removable ? [{ label: i18nT("common.remove", undefined, "Remove"), danger: true, onSelect: () => void onRemove(row) }] : undefined}
										/>
									</div>
								</div>
							);
						})}
					</div>

					{adding ? (
						<div className="flex flex-col gap-1">
							<div className="flex gap-2">
								<input
									data-testid="pi-add-path"
									value={addPath}
									onChange={(e) => {
										setAddPath(e.target.value);
										setAddHint(null);
									}}
									onKeyDown={(e) => {
										if (e.key === "Enter" && addPath.trim()) void onAdd();
									}}
									placeholder={i18nT("piRuntime.addPlaceholder", undefined, "Folder, cli.js, index.js or the pi program")}
									aria-label={i18nT("piRuntime.addLabel", undefined, "Path to a pi install")}
									aria-invalid={addHint?.tone === "warn"}
									className={`${CONTROL} min-w-0 flex-1 font-mono`}
								/>
								<button type="button" className={BTN} data-testid="pi-add-browse" onClick={() => setBrowsing(true)}>
									{i18nT("piRuntime.browse", undefined, "Browse")}
								</button>
								<button type="button" className={BTN} data-testid="pi-add-submit" disabled={!addPath.trim() || addBusy} onClick={() => void onAdd()}>
									{i18nT("piRuntime.add", undefined, "Add")}
								</button>
							</div>
							{addHint && (
								<div
									role="status"
									data-testid="pi-add-hint"
									className={`text-[12px] ${addHint.tone === "ok" ? "text-[var(--severity-success-fg)]" : "text-[var(--severity-warning-fg)]"}`}
								>
									{addHint.text}
								</div>
							)}
						</div>
					) : (
						<div>
							<button type="button" className={BTN} data-testid="pi-add-open" onClick={() => setAdding(true)}>
								{i18nT("piRuntime.addOpen", undefined, "Add a pi…")}
							</button>
						</div>
					)}

					{launchSource === "electron" && spawnKey !== BUILTIN_KEY && spawnKey !== "bare-import" && (
						// Permitted but warned: the bundle stays the default and Built-in returns to it.
						<p data-testid="pi-electron-bundle-warning" className="text-[12px] text-[var(--severity-warning-fg)]">
							{i18nT(
								"piRuntime.outsideBundle",
								undefined,
								"This install is outside the app bundle. The bundled pi is the tested one; selecting another is permitted but unsupported.",
							)}
						</p>
					)}

					{/* key: re-mount so a saved split re-opens Advanced after reload. */}
					<Advanced key={state.split ? "split" : "linked"} open={state.split} label={i18nT("common.advanced", undefined, "Advanced")}>
						<label className="flex flex-col gap-1 text-[12px] text-[var(--text-secondary)]">
							{i18nT("piRuntime.importLane", undefined, "Server imports use")}
							<select
								data-testid="pi-module-select"
								value={moduleKey}
								onChange={(e) => {
									draftGen.current += 1;
									setPendingModule(e.target.value);
								}}
								className={CONTROL}
							>
								{[...new Set([moduleKey, ...selectableRows.map((r) => r.key)])].map((k) => {
									const r = rowByKey(k);
									return r ? (
										<option key={k} value={k} disabled={!r.selectable}>
											{`${versionTitle(r.version)} · ${rowMeta(r, floor)}`}
										</option>
									) : null;
								})}
							</select>
						</label>
						{(pendingSplit || data?.consumerDiverged) && (
							<p data-testid="pi-divergence-banner" role="status" className="text-[12px] text-[var(--severity-warning-fg)]">
								{!isDirty && state.differenceMessage
									? state.differenceMessage
									: i18nT(
											"piRuntime.lanesDiffer",
											undefined,
											"New sessions and server imports use different pi installs.",
										)}
							</p>
						)}
						<p className="text-[11px] text-[var(--text-tertiary)]">
							{i18nT(
								"piRuntime.applyNote",
								undefined,
								"A session-runtime change affects newly started sessions only. An import change needs a server restart.",
							)}{" "}
							{i18nT("piRuntime.wslNote", undefined, "WSL sessions resolve pi inside WSL and are not covered by this selection.")}
						</p>
					</Advanced>

					{sessionNote && (
						<p data-testid="pi-running-sessions" className="text-[11px] text-[var(--text-secondary)]">
							{sessionNote}
						</p>
					)}

					{restartOffer && (
						<button
							type="button"
							data-testid="pi-restart-offer"
							onClick={() => {
								void fetch(`${getApiBase()}/api/restart`, { method: "POST" });
								setRestartOffer(false);
							}}
							className={`${BTN} self-start`}
						>
							{i18nT("piRuntime.restartServer", undefined, "Restart the server to load the new pi")}
						</button>
					)}
				</div>
			)}

			{browsing && (
				<PathPickerDialog
					open
					mode="directory"
					title={i18nT("piRuntime.browseTitle", undefined, "Choose a pi folder")}
					onCancel={() => setBrowsing(false)}
					onSelect={(p) => {
						setAddPath(p);
						setAddHint(null);
						setBrowsing(false);
					}}
				/>
			)}
		</div>
	);
}

/**
 * Count running sessions still on the PREVIOUS pi version. Sessions whose
 * `piVersion` was never recorded are reported separately rather than folded
 * into the count — an unknown runtime is not evidence of the old one.
 */
async function describeRunningSessions(previousVersion: string | null): Promise<string | null> {
	try {
		const res = await fetch(`${getApiBase()}/api/sessions`);
		if (!res.ok) return null;
		const json = (await res.json()) as {
			data?: { sessions?: Array<{ piVersion?: string; status?: string }> };
		};
		const sessions = json.data?.sessions ?? [];
		const onPrevious = previousVersion ? sessions.filter((s) => s.piVersion === previousVersion).length : 0;
		const unknown = sessions.filter((s) => !s.piVersion).length;
		if (onPrevious === 0 && unknown === 0) return null;
		const parts: string[] = [];
		if (onPrevious > 0) {
			parts.push(
				i18nT(
					"piRuntime.sessionsOnPrevious",
					{ count: String(onPrevious), version: previousVersion ?? "" },
					`${onPrevious} running session(s) still on pi ${previousVersion}.`,
				),
			);
		}
		if (unknown > 0) {
			parts.push(
				i18nT(
					"piRuntime.sessionsUnknownRuntime",
					{ count: String(unknown) },
					`${unknown} running session(s) with an unknown pi runtime.`,
				),
			);
		}
		return parts.join(" ");
	} catch {
		return null;
	}
}
