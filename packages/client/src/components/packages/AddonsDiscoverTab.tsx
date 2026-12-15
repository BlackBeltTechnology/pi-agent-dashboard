/**
 * Add-ons → Browse tab: the `PackageBrowser` layout (pinned search over recommended and npm,
 * type chips, compact Recommended, folded URL install), plus the install-confirm and README
 * dialogs this tab owns. The field of a URL install clears only once the user confirms.
 *
 * `hubOffSources` are global package sources the hub turned off (all-empty
 * filter form): their recommended card is not repeated because the Installed tab
 * shows them as an off row.
 *
 * See change: addons-hub-feature-catalog (test-plan #E26).
 */
import type { NpmPackageResult } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { useState } from "react";
import { useInstalledPackages } from "../../hooks/useInstalledPackages.js";
import { usePackageOperations } from "../../hooks/usePackageOperations.js";
import { PackageBrowser } from "./PackageBrowser.js";
import { PackageInstallConfirmDialog } from "./PackageInstallConfirmDialog.js";
import { PackageReadmeDialog } from "./PackageReadmeDialog.js";

export function AddonsDiscoverTab({ hubOffSources = [] }: { hubOffSources?: readonly string[] }) {
	const installed = useInstalledPackages("global");
	const operations = usePackageOperations("global", undefined, installed.refresh);
	const [confirmInstall, setConfirmInstall] = useState<{ source: string; pkg?: NpmPackageResult; onConfirmed?: () => void } | null>(null);
	const [readmePkg, setReadmePkg] = useState<NpmPackageResult | null>(null);

	const doInstall = () => {
		if (!confirmInstall) return;
		operations.install(confirmInstall.source);
		confirmInstall.onConfirmed?.();
		setConfirmInstall(null);
	};

	return (
		<div data-testid="addons-discover-tab">
			<PackageBrowser
				scope="global"
				onViewReadme={setReadmePkg}
				onConfirmInstall={(source, pkg, opts) => setConfirmInstall({ source, pkg, onConfirmed: opts?.onConfirmed })}
				showInstalledSection={false}
				hideGlobalInstalledRecommended
				hubOffSources={hubOffSources}
			/>
			{confirmInstall && (
				<PackageInstallConfirmDialog
					source={confirmInstall.source}
					packageName={confirmInstall.pkg?.name}
					scope="global"
					lockScope="global"
					onConfirm={doInstall}
					onCancel={() => setConfirmInstall(null)}
				/>
			)}
			{readmePkg && (
				<PackageReadmeDialog
					pkg={readmePkg}
					installed={installed.packages.some((p) => p.source === `npm:${readmePkg.name}`)}
					onInstall={() => {
						setConfirmInstall({ source: `npm:${readmePkg.name}`, pkg: readmePkg });
						setReadmePkg(null);
					}}
					onUninstall={() => {
						operations.remove(`npm:${readmePkg.name}`);
						setReadmePkg(null);
					}}
					onClose={() => setReadmePkg(null)}
				/>
			)}
		</div>
	);
}
