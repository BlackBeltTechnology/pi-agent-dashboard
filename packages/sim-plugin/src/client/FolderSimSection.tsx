/**
 * FolderSimSection — `sidebar-folder-section` slot: `<n> problems · <m>
 * pending · <k> unlinked`; hidden when the folder has no records or drafts.
 * The pill opens the folder's SIM page. See change: add-self-improvement-memory.
 */
import { SlotPill, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { FolderDescriptor } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import { mdiHistory } from "@mdi/js";
import type React from "react";
import { useLocation } from "wouter";
import { simPageUrl } from "./sim-api.js";
import { useSimProblems } from "./useSimData.js";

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
        label={t("slotLabel", undefined, "Harness memory")}
        activateTestId="folder-sim-open"
        activateTitle={t("openSim", undefined, "Open self-improvement memory")}
        onActivate={() => navigate(simPageUrl(cwd))}
      >
        <span className="tabular-nums text-[12px]" data-testid="folder-sim-count">
          {t("slotCounts", { p: s.problems, m: s.pending, k: s.unlinked }, `${s.problems} problems · ${s.pending} pending · ${s.unlinked} unlinked`)}
        </span>
      </SlotPill>
    </div>
  );
}
