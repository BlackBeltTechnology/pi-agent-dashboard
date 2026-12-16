/**
 * One npm search result as a Browse row (settings-kit `ItemRow`): name (opens the README), type and
 * cross-scope marks, one meta line (description · weekly downloads, or the failure text), and ONE
 * install control (`InstallAction`). Update / check-update / uninstall live in the ⋮ menu.
 * See change: rework-addons-browse-tab (D6, D7).
 */

import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { NpmPackageResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { mdiPackageVariantClosed } from "@mdi/js";
import type { PackageOperationStatus } from "../../hooks/usePackageOperations.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { fmtWeekly } from "../../lib/package/browse-entries.js";
import { ItemRow, type MenuAction } from "../settings/kit/index.js";
import { InstallAction, type InstallActionState } from "./InstallAction.js";

interface PackageCardProps {
  pkg: NpmPackageResult;
  installed: boolean;
  /** Which scope(s) the package is installed in */
  installedScope?: "global" | "local" | "both";
  updateAvailable?: boolean;
  checkingUpdate?: boolean;
  operationStatus?: PackageOperationStatus;
  operationMessage?: string;
  onInstall: () => void;
  onCancel?: () => void;
  onUninstall: () => void;
  onUpdate: () => void;
  onCheckUpdate?: () => void;
  /** Opens the README (also the "Manage" action of an installed row). */
  onClick: () => void;
}

function scopeLabel(scope: "global" | "local" | "both"): string {
  if (scope === "both") return i18nT("packages.scopeBoth", undefined, "Global + Local");
  if (scope === "global") return i18nT("packages.scopeGlobal", undefined, "Global");
  return i18nT("packages.scopeLocal", undefined, "Local");
}

export function PackageCard({
  pkg,
  installed,
  installedScope,
  updateAvailable,
  checkingUpdate,
  operationStatus,
  operationMessage,
  onInstall,
  onCancel,
  onUninstall,
  onUpdate,
  onCheckUpdate,
  onClick,
}: PackageCardProps) {
  const state: InstallActionState =
    operationStatus === "queued"
      ? "queued"
      : operationStatus === "running"
        ? "running"
        : operationStatus === "error"
          ? "error"
          : installed || operationStatus === "success"
            ? "done"
            : "idle";
  const busy = state === "queued" || state === "running";
  const types = pkg.types.filter((t) => t !== "extension");

  const menu: MenuAction[] = [];
  if (installed && !busy) {
    if (updateAvailable) menu.push({ label: i18nT("common.update", undefined, "Update"), onSelect: onUpdate });
    else if (onCheckUpdate && !checkingUpdate) menu.push({ label: i18nT("common.checkForUpdate", undefined, "Check for update"), onSelect: onCheckUpdate });
    menu.push({ label: i18nT("packages.uninstall", undefined, "Uninstall"), danger: true, onSelect: onUninstall });
  }

  return (
    <div data-testid="package-card" data-name={pkg.name}>
      <ItemRow
        icon={mdiPackageVariantClosed}
        title={
          <button type="button" onClick={onClick} className="focus-ring text-left text-[13px] font-semibold text-[var(--text-primary)] hover:underline">
            {pkg.name}
          </button>
        }
        status={
          <>
            {types.map((t) => (
              <SettingsStatusPill key={t} tone="info" icon={null}>{t}</SettingsStatusPill>
            ))}
            {installed && installedScope && <SettingsStatusPill tone="neutral" icon={null}>{scopeLabel(installedScope)}</SettingsStatusPill>}
            {updateAvailable && <SettingsStatusPill tone="warning" icon={null}>{i18nT("packages.updateAvailable", undefined, "Update available")}</SettingsStatusPill>}
          </>
        }
        meta={
          state === "error" && operationMessage ? (
            <span className="text-[var(--severity-error-fg)]" data-testid="package-card-error">{operationMessage}</span>
          ) : (
            <>
              {pkg.description}
              {pkg.downloads && <span className="text-[var(--text-muted)]">{pkg.description ? " · " : ""}{fmtWeekly(pkg.downloads.weekly)}</span>}
            </>
          )
        }
        action={
          <InstallAction
            state={state}
            name={pkg.name}
            progress={operationMessage}
            onInstall={onInstall}
            onCancel={onCancel}
            onManage={onClick}
          />
        }
        menu={menu}
      />
    </div>
  );
}
