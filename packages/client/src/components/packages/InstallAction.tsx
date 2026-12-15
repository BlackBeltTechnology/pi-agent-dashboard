/**
 * One install control (one line, never wraps): Install / Queued + Cancel / Installing… + the latest
 * progress line / Installed + Manage / Failed + Retry. Used by the Browse rows (`PackageCard`).
 * See change: rework-addons-browse-tab (D6).
 */

import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiCheck, mdiLoading } from "@mdi/js";
import { Icon } from "@mdi/react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { BTN } from "../settings/kit/index.js";

export type InstallActionState = "idle" | "queued" | "running" | "done" | "error";

const NOWRAP = { whiteSpace: "nowrap" } as const;
const BTN_NOWRAP = `${BTN} whitespace-nowrap`;

function Label({ children }: { children: React.ReactNode }) {
	return (
		<span className="whitespace-nowrap" style={NOWRAP} data-testid="install-action-label">
			{children}
		</span>
	);
}

export function InstallAction({
	state,
	name,
	progress,
	idleLabel,
	runningLabel,
	buttonTestId,
	onInstall,
	onCancel,
	onManage,
}: {
	state: InstallActionState;
	/** Package name, for accessible button names. */
	name: string;
	/** Latest progress line while running. */
	progress?: string;
	/** Replaces "Install" (e.g. "Activate" for a package that is on disk but not registered). */
	idleLabel?: string;
	/** Replaces "Installing…" (e.g. "Removing…"). */
	runningLabel?: string;
	/** `data-testid` of the primary (idle) button. */
	buttonTestId?: string;
	onInstall: () => void;
	onCancel?: () => void;
	onManage?: () => void;
}) {
	if (state === "queued") {
		return (
			<span className="flex items-center gap-1.5" data-testid="install-action" data-state="queued">
				<button type="button" disabled className={`${BTN_NOWRAP} opacity-70`} aria-label={i18nT("packages.queuedName", { name }, `Queued: ${name}`)}>
					<Label>{i18nT("status.queued", undefined, "Queued")}</Label>
				</button>
				{onCancel && (
					<button type="button" className={BTN_NOWRAP} onClick={onCancel} aria-label={i18nT("packages.cancelName", { name }, `Cancel ${name}`)} data-testid="install-action-cancel">
						<Label>{i18nT("common.cancel", undefined, "Cancel")}</Label>
					</button>
				)}
			</span>
		);
	}
	if (state === "running") {
		return (
			<span className="flex items-center gap-1.5" data-testid="install-action" data-state="running">
				{progress && (
					<span className="max-w-[12rem] truncate text-[12px] text-[var(--text-secondary)] max-sm:hidden" data-testid="install-action-progress" role="status">
						{progress}
					</span>
				)}
				<button type="button" disabled className={`${BTN_NOWRAP} opacity-90`} aria-label={i18nT("packages.installingName", { name }, `Installing ${name}`)}>
					<Icon path={mdiLoading} size={0.55} className="animate-spin motion-reduce:animate-none" aria-hidden />
					<Label>{runningLabel ?? i18nT("packages.installingShort", undefined, "Installing…")}</Label>
				</button>
			</span>
		);
	}
	if (state === "done") {
		return (
			<span className="flex items-center gap-1.5" data-testid="install-action" data-state="done">
				<Label><SettingsStatusPill tone="success" icon={mdiCheck}>{i18nT("packages.installedShort", undefined, "Installed")}</SettingsStatusPill></Label>
				{onManage && (
					<button type="button" className={BTN_NOWRAP} onClick={onManage} aria-label={i18nT("packages.manageName", { name }, `Manage ${name}`)}>
						<Label>{i18nT("packages.manage", undefined, "Manage")}</Label>
					</button>
				)}
			</span>
		);
	}
	if (state === "error") {
		return (
			<span className="flex items-center gap-1.5" data-testid="install-action" data-state="error">
				<Label><SettingsStatusPill tone="error">{i18nT("packages.failed", undefined, "Failed")}</SettingsStatusPill></Label>
				<button type="button" className={BTN_NOWRAP} onClick={onInstall} aria-label={i18nT("packages.retryName", { name }, `Retry ${name}`)}>
					<Label>{i18nT("common.retry", undefined, "Retry")}</Label>
				</button>
			</span>
		);
	}
	return (
		<span data-testid="install-action" data-state="idle">
			<button type="button" className={BTN_NOWRAP} onClick={onInstall} data-testid={buttonTestId} aria-label={`${idleLabel ?? i18nT("common.install2", undefined, "Install")} ${name}`}>
				<Label>{idleLabel ?? i18nT("common.install2", undefined, "Install")}</Label>
			</button>
		</span>
	);
}
