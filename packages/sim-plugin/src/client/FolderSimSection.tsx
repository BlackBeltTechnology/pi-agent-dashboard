/**
 * FolderSimSection — `sidebar-folder-section` slot: how many items need the user,
 * or the number of fixes when none do; hidden when the folder has no records or
 * drafts. The pill opens the folder's SIM page. See change: add-self-improvement-memory,
 * redesign-sim-page-and-agent-checks.
 */
import { SlotPill, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { FolderDescriptor } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { mdiHistory } from "@mdi/js";
import type React from "react";
import { useLocation } from "wouter";
import { simPageUrl } from "./sim-api.js";
import { useSimProblems } from "./useSimData.js";

function countText(t: ReturnType<typeof useT>, needsYou: number, fixes: number): string {
  if (needsYou === 1) return t("oneNeedsYou", undefined, "1 needs you");
  if (needsYou > 1) return t("needYou", { n: needsYou }, `${needsYou} need you`);
  return fixes === 1 ? t("oneFix", undefined, "1 fix") : t("fixes", { n: fixes }, `${fixes} fixes`);
}

export function FolderSimSection({ folder }: { folder: FolderDescriptor }): React.ReactElement | null {
  const t = useT();
  const cwd = folder?.cwd ?? "";
  const [, navigate] = useLocation();
  const { data } = useSimProblems("project", cwd);
  const s = data?.summary;
  if (!cwd || !s || (s.problems === 0 && s.unlinked === 0)) return null;
  return (
    <div data-testid="folder-sim-section" onClick={(e) => e.stopPropagation()}>
      <SlotPill
        glyph={mdiHistory}
        accent="purple"
        label={t("title", undefined, "Agent fixes")}
        activateTestId="folder-sim-open"
        activateTitle={t("openFixes", undefined, "Open agent fixes")}
        onActivate={() => navigate(simPageUrl(cwd))}
      >
        <span className="tabular-nums text-[12px]" data-testid="folder-sim-count">
          {countText(t, data.needsYou, s.problems)}
        </span>
      </SlotPill>
    </div>
  );
}
