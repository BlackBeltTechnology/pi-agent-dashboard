/**
 * One npm search result as a Browse row (settings-kit `ItemRow`): the row line opens the package
 * details form (see change: addons-package-details-dialog), type and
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
  operationStatus?: PackageOperationStatus;
  operationMessage?: string;
  onInstall: () => void;
  onCancel?: () => void;
  onUninstall: () => void;
  /** Opens the package details form: a click on the row line, Enter on the title, or "Manage". */
  onOpenDetails: () => void;
}

/** The npm row's install-control state (shared with the details form opened from it). */
export function npmCardState(installed: boolean, operationStatus?: PackageOperationStatus): InstallActionState {
  return operationStatus === "queued"
    ? "queued"
    : operationStatus === "running"
      ? "running"
      : operationStatus === "error"
        ? "error"
        : installed || operationStatus === "success"
          ? "done"
          : "idle";
}

export function PackageCard({
  pkg,
  installed,
  operationStatus,
  operationMessage,
  onInstall,
  onCancel,
  onUninstall,
  onOpenDetails,
}: PackageCardProps) {
  const state = npmCardState(installed, operationStatus);
  const busy = state === "queued" || state === "running";
  const types = pkg.types.filter((t) => t !== "extension");

  const menu: MenuAction[] = [];
  if (installed && !busy) {
    menu.push({ label: i18nT("packages.uninstall", undefined, "Uninstall"), danger: true, onSelect: onUninstall });
  }

  return (
    <div data-testid="package-card" data-name={pkg.name}>
      <ItemRow
        icon={mdiPackageVariantClosed}
        title={pkg.name}
        onOpen={onOpenDetails}
        status={
          <>
            {types.map((t) => (
              <SettingsStatusPill key={t} tone="info" icon={null}>{t}</SettingsStatusPill>
            ))}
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
            onManage={onOpenDetails}
          />
        }
        menu={menu}
      />
    </div>
  );
}
