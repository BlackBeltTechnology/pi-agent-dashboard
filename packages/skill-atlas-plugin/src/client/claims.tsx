/**
 * Thin slot-claim components. The generated registry imports these statically,
 * so they land in the client's COLD index chunk (capped by mdi-chunk-size.test):
 * everything heavy — the summary (+ hook + layout helpers) and the atlas page —
 * is `lazy()` behind its own Suspense; only these wrappers, the folder-menu
 * registration, URL helpers and the i18n catalog stay eager.
 *  - `SkillAtlasSection`  → `resource-page-section` (resourceType skill)
 *  - `SkillAtlasSettings` → `settings-section` placed on Settings › Library (embed): a one-line pointer
 *  - `FolderAtlasMenu`    → `sidebar-folder-section`: registers the folder
 *    actions menu item, renders nothing
 *  - `ProjectAtlasClaim` / `GlobalAtlasClaim` → `shell-overlay-route`
 * See change: add-skill-atlas-screen (design D6/D7).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { FolderDescriptor, SlotPlacement } from "@blackbelt-technology/pi-dashboard-shared/dashboard-plugin/slot-props.js";
import type React from "react";
import { lazy, Suspense } from "react";
import { useLocation } from "wouter";

const SkillAtlasPage = lazy(() => import("./SkillAtlasPage.js"));
const AtlasSummary = lazy(() => import("./AtlasSummary.js").then((m) => ({ default: m.AtlasSummary })));

/** Summary slot: renders nothing while its chunk loads (no layout jump on an empty scope). */
export function SkillAtlasSection({ scope }: { scope: "folder" | "global"; cwd?: string }): React.ReactElement | null {
  // Folder settings › Library offers no Skill Atlas; only the global Skills page carries the summary.
  if (scope === "folder") return null;
  return (
    <Suspense fallback={null}>
      <AtlasSummary scope="global" />
    </Suspense>
  );
}

/**
 * Settings section, placed on Settings › Library (manifest `placement: embed`). The atlas summary
 * card itself is the `resource-page-section` claim on the same Skills tab, so this section stays a
 * one-line pointer to the atlas instead of a second copy of the card.
 * See change: settings-plugin-page-placement-seam.
 */
export function SkillAtlasSettings(): React.ReactElement {
  const t = useT();
  const [, navigate] = useLocation();
  return (
    <div className="flex min-h-[32px] flex-wrap items-center gap-3" data-testid="skill-atlas-settings">
      <span className="min-w-0 flex-1 text-[13px] text-[var(--text-secondary)]">
        {t("settingsLine", undefined, "Every skill pi loads, as a relation graph.")}
      </span>
      <button
        type="button"
        data-testid="skill-atlas-settings-open"
        onClick={() => navigate("/atlas")}
        className="focus-ring rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 min-h-[44px] sm:min-h-[32px] text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
      >
        {t("openAtlas", undefined, "Open atlas →")}
      </button>
    </div>
  );
}

/**
 * Retired: the folder actions menu no longer offers Skill Atlas (the project atlas stays reachable at
 * `/folder/<cwd>/atlas`; the global one from Settings › Extend › Library › Skills). The claim is kept so the
 * generated registry still resolves; it registers nothing.
 * See change: redesign-settings-ux-and-onboarding (skill-atlas "Atlas entry points").
 */
export function FolderAtlasMenu(_props: { folder: FolderDescriptor; placement?: SlotPlacement }): null {
  return null;
}

function PageFallback(): React.ReactElement {
  const t = useT();
  return (
    <div className="p-4 text-[12px] text-[var(--text-secondary)]" aria-busy="true">
      {t("loading", undefined, "Loading skills…")}
    </div>
  );
}

export function ProjectAtlasClaim({ cwd, onBack }: { params?: Record<string, string>; cwd?: string; onBack: () => void }): React.ReactElement {
  const t = useT();
  if (!cwd) {
    return (
      <div role="alert" className="p-4 text-[12px] text-[var(--severity-error-fg)]">
        {t("badFolder", undefined, "Invalid folder path.")}
      </div>
    );
  }
  return (
    <Suspense fallback={<PageFallback />}>
      <SkillAtlasPage scope="project" cwd={cwd} onBack={onBack} />
    </Suspense>
  );
}

export function GlobalAtlasClaim({ onBack }: { onBack: () => void }): React.ReactElement {
  return (
    <Suspense fallback={<PageFallback />}>
      <SkillAtlasPage scope="global" onBack={onBack} />
    </Suspense>
  );
}
