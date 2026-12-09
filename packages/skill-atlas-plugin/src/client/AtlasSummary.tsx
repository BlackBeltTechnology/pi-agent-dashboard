/**
 * Compact atlas row: title over "N skills · M links · <scope>", a refresh action and one
 * "Open atlas →" action. No legend, chips or scope badge (those live in the atlas view). Empty
 * scope renders nothing; degraded → warning line; error → alert + Retry. Rendered by the
 * plugin's Library settings section.
 * See changes: add-skill-atlas-screen (ui-plan S1), settings-hotfix (item 8).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useLocation } from "wouter";
import type { SkillAtlasScope } from "../shared/types.js";
import { atlasUrl } from "./atlas-api.js";
import { useSkillGraph } from "./useSkillGraph.js";

export function AtlasSummary({ scope, cwd }: { scope: SkillAtlasScope; cwd?: string }): React.ReactElement | null {
  const t = useT();
  const [, navigate] = useLocation();
  const { graph, loading, error, refetch } = useSkillGraph(scope, cwd);
  // Rendered inside the host's "Skill Atlas" section, so no heading or box of its own.
  if (loading && !graph) {
    return (
      <div aria-busy="true" aria-label={t("title", undefined, "Skill Atlas")} data-testid="skill-atlas-summary-loading">
        <div className="h-3 w-3/5 rounded bg-[var(--bg-hover)] motion-safe:animate-pulse" />
      </div>
    );
  }
  if (error && !graph) {
    return (
      <div className="flex flex-wrap items-center gap-3" data-testid="skill-atlas-summary-error">
        <div role="alert" className="flex-1 min-w-0 rounded-md border px-3 py-2 text-[12px] bg-[var(--severity-error-bg)] border-[var(--severity-error-border)] text-[var(--severity-error-fg)]">
          {t("loadError", { error }, `Could not build the skill graph: ${error}`)}
        </div>
        <button type="button" onClick={refetch} className="focus-ring rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 min-h-[44px] sm:min-h-[36px] text-[12px] font-semibold text-[var(--text-primary)]">
          {t("retry", undefined, "Retry")}
        </button>
      </div>
    );
  }
  if (!graph) return null;
  // Marker: the host collapses its section title too (spec: Empty scope renders nothing).
  if (graph.skills.length === 0) return <div hidden data-section-empty="" />;

  const local = graph.skills.filter((s) => s.origin === "project").length;
  const countsLine =
    scope === "project"
      ? t("countsProject", { skills: graph.skills.length, links: graph.links.length, local }, `${graph.skills.length} skills · ${graph.links.length} links · ${local} from this folder`)
      : t("countsScope", { skills: graph.skills.length, links: graph.links.length, scope: t("scopeWordGlobal", undefined, "global") }, `${graph.skills.length} skills · ${graph.links.length} links · ${t("scopeWordGlobal", undefined, "global")}`);
  const btn = "focus-ring rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 min-h-[44px] sm:min-h-[36px] text-[12px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";
  return (
    <section className="grid gap-2" data-testid="skill-atlas-summary">
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold text-[var(--text-primary)]">{t("rowTitle", undefined, "Every skill pi loads, as a relation graph")}</div>
          <div className="text-[12px] text-[var(--text-secondary)]">{countsLine}</div>
        </div>
        <button type="button" aria-label={t("refresh", undefined, "Refresh")} title={t("refresh", undefined, "Refresh")} onClick={refetch} className={btn}>
          ↻
        </button>
        <button type="button" data-testid="skill-atlas-open" onClick={() => navigate(atlasUrl(scope, cwd))} className={btn}>
          {t("openAtlas", undefined, "Open atlas →")}
        </button>
      </div>
      {graph.degraded && (
        <div className="rounded-md border px-3 py-2 text-[12px] bg-[var(--severity-warning-bg)] border-[var(--severity-warning-border)] text-[var(--severity-warning-fg)]" data-testid="skill-atlas-degraded">
          {t("degraded", undefined, "pi's resolver was unavailable, so the list comes from a directory walk. It may differ from what pi loads.")}
        </div>
      )}
    </section>
  );
}
