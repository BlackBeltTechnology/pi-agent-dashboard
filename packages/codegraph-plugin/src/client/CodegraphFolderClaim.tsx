/**
 * CodegraphFolderClaim — `shell-overlay-route` claim for `/folder/:encodedCwd/codegraph`. Takes the host-decoded folder
 * path (`cwd` prop) and renders the per-folder dialog body. Lazy (`module`). Mirrors `KbSettingsClaim`.
 *
 * See change: add-codegraph-code-plane (task 5.5).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { CodegraphFolderPanel } from "./CodegraphFolderPanel.js";

interface CodegraphFolderClaimProps {
  params: Record<string, string>;
  /** Decoded folder path of the route (host-provided). */
  cwd?: string;
  onBack: () => void;
}

export function CodegraphFolderClaim({ cwd: routeCwd, onBack }: CodegraphFolderClaimProps): React.ReactElement {
  const t = useT();
  const cwd = routeCwd ?? "";
  if (!cwd) {
    return (
      <div className="p-4 text-xs text-[var(--severity-error-fg)]" role="alert" data-testid="codegraph-bad-cwd">
        {t("invalidFolderPath", undefined, "Invalid folder path.")}
      </div>
    );
  }
  return <CodegraphFolderPanel cwd={cwd} onBack={onBack} />;
}
