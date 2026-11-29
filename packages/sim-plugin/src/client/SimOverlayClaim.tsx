/**
 * SimOverlayClaim — `shell-overlay-route` claim for `/folder/:encodedCwd/sim`.
 * The host decodes the folder path into `cwd`. See change: add-self-improvement-memory.
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { SimPage } from "./SimPage.js";

interface Props {
  params: Record<string, string>;
  cwd?: string;
  onBack: () => void;
}

export function SimOverlayClaim({ cwd, onBack }: Props): React.ReactElement {
  const t = useT();
  if (!cwd) {
    return (
      <div className="p-4 text-xs text-[var(--severity-error-fg)]" data-testid="sim-bad-cwd">
        {t("invalidFolderPath", undefined, "Invalid folder path.")}
      </div>
    );
  }
  return <SimPage cwd={cwd} onBack={onBack} />;
}

export default SimOverlayClaim;
