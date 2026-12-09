/**
 * KbPageBadge — rail badge of the Knowledge base page in Folder settings (`badgeComponent` of the
 * `folder-settings-page` claim). Props `{ cwd }`. A warning pill with the stale-row count; nothing at 0.
 * The visible form is icon + number, the accessible text the localized "N stale".
 *
 * See change: redesign-kb-folder-page-and-stale-resolver (design D1).
 */
import { SettingsStatusPill, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useKbStats } from "./useKbStats.js";

export function KbPageBadge({ cwd }: { cwd: string }): React.ReactElement | null {
  const t = useT();
  const { stats } = useKbStats(cwd);
  const count = stats?.staleCount ?? 0;
  if (count <= 0) return null;
  return (
    <SettingsStatusPill tone="warning" testId="kb-page-badge">
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{t("labelStale", { count }, `${count} stale`)}</span>
    </SettingsStatusPill>
  );
}
