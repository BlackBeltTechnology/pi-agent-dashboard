/**
 * SIM folder page (presentational): header with observer status, Project /
 * Global toggle, Problems | Review | Settings tabs. All data and actions come
 * in through props, so the live-component mock renders the real view.
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiArrowLeft } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import type { SimDraft, SimProblemDetail, SimProblemsResponse, SimScope } from "../shared/types.js";
import { BUTTON, Chip, HEADING } from "./chips.js";
import { GlobsEditor } from "./GlobsEditor.js";
import { ProblemDetailView, type TimelineActions } from "./ProblemTimeline.js";
import { type ReviewActions, ReviewQueues } from "./ReviewQueues.js";
import { formatHitRate } from "./sim-api.js";

export type SimTab = "problems" | "review" | "settings";

export interface SimPageViewProps {
  folderName: string;
  scope: SimScope;
  onScope: (s: SimScope) => void;
  tab: SimTab;
  onTab: (t: SimTab) => void;
  data?: SimProblemsResponse;
  error?: string;
  selected?: SimProblemDetail;
  onSelect: (id: string) => void;
  drafts: SimDraft[];
  projectGlobs?: { custom: string[]; defaults: string[] };
  onSaveGlobs: (globs: string[]) => void;
  onObserve: () => void;
  onBack: () => void;
  timeline: TimelineActions;
  review: ReviewActions;
}

function Tabs({ tab, onTab, data, drafts, scope }: Pick<SimPageViewProps, "tab" | "onTab" | "data" | "drafts" | "scope">): React.ReactElement {
  const t = useT();
  const reviewCount = drafts.filter((d) => d.scope === scope).length + (data?.withheldQueue.length ?? 0);
  const items: Array<[SimTab, string]> = [
    ["problems", t("tabProblems", undefined, "Problems")],
    ["review", reviewCount ? t("tabReviewN", { n: reviewCount }, `Review (${reviewCount})`) : t("tabReview", undefined, "Review")],
    ...(scope === "project" ? ([["settings", t("tabSettings", undefined, "Settings")]] as Array<[SimTab, string]>) : []),
  ];
  return (
    <div role="tablist" className="flex gap-1 border-b border-[var(--border-subtle)] px-4">
      {items.map(([id, label]) => (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={tab === id}
          data-testid={`sim-tab-${id}`}
          onClick={() => onTab(id)}
          className={`px-2.5 py-1.5 text-[12px] border-b-2 -mb-px ${tab === id ? "border-[var(--accent-primary)] text-[var(--text-primary)]" : "border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

export function SimPageView(p: SimPageViewProps): React.ReactElement {
  const t = useT();
  const obs = p.data?.observer;
  return (
    <div className="flex flex-col h-full overflow-y-auto bg-[var(--bg-primary)]" data-testid="sim-page" data-scope={p.scope}>
      <div className="px-4 py-2 border-b border-[var(--border-primary)] bg-[var(--bg-primary)] flex flex-wrap items-center gap-2 sticky top-0 z-10">
        <button type="button" onClick={p.onBack} className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)]" title={t("back", undefined, "Back")} data-testid="sim-back">
          <Icon path={mdiArrowLeft} size={0.7} />
        </button>
        <span className="text-sm font-medium text-[var(--text-primary)] truncate">
          {t("pageTitle", { name: p.folderName }, `${p.folderName} · Self-Improvement Memory`)}
        </span>
        <div role="radiogroup" aria-label={t("scope", undefined, "Scope")} className="ml-auto flex rounded border border-[var(--border-subtle)] overflow-hidden">
          {(["project", "global"] as SimScope[]).map((s) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={p.scope === s}
              data-testid={`sim-scope-${s}`}
              onClick={() => p.onScope(s)}
              className={`px-2.5 py-1 text-[12px] ${p.scope === s ? "bg-[var(--bg-selected)] text-[var(--text-primary)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}
            >
              {s === "project" ? t("scopeProject", undefined, "Project") : t("scopeGlobal", undefined, "Global")}
            </button>
          ))}
        </div>
        <button type="button" className={BUTTON} onClick={p.onObserve} disabled={obs?.running} data-testid="sim-observe" title={t("observeTip", undefined, "Read later sessions and update automatic outcomes (local evidence)")}>
          {obs?.running
            ? t("observing", { done: obs.progress?.done ?? 0, total: obs.progress?.total ?? 0 }, `Observing… ${obs.progress?.done ?? 0}/${obs.progress?.total ?? 0}`)
            : t("observe", undefined, "Observe now")}
        </button>
      </div>
      <Tabs tab={p.tab} onTab={p.onTab} data={p.data} drafts={p.drafts} scope={p.scope} />
      {p.error && (
        <p role="alert" className="m-4 text-[12px] text-[var(--severity-error-fg)]" data-testid="sim-error">
          {p.error}
        </p>
      )}
      {!p.data && !p.error && <p className="m-4 text-[12px] text-[var(--text-tertiary)]">{t("loading", undefined, "Loading…")}</p>}
      {p.data && p.tab === "problems" && (
        <div className="grid gap-4 p-4 md:grid-cols-[minmax(220px,320px)_1fr]">
          <nav aria-label={t("problems", undefined, "Problems")}>
            <h3 className={HEADING}>{t("problemsHeading", { n: p.data.problems.length }, `Problems (${p.data.problems.length})`)}</h3>
            {p.data.problems.length === 0 && (
              <p className="mt-1 text-[12px] text-[var(--text-tertiary)]" data-testid="sim-empty">
                {t("empty", undefined, "No harness problems recorded in this scope yet. Agents record them with `sim record` after a harness edit.")}
              </p>
            )}
            <ul className="mt-1 grid gap-1">
              {p.data.problems.map((pr) => (
                <li key={pr.id}>
                  <button
                    type="button"
                    data-testid="sim-problem-row"
                    data-problem-id={pr.id}
                    aria-current={p.selected?.id === pr.id}
                    onClick={() => p.onSelect(pr.id)}
                    className={`w-full text-left rounded border px-2 py-1.5 ${p.selected?.id === pr.id ? "border-[var(--accent-primary)] bg-[var(--bg-selected)]" : "border-[var(--border-subtle)] bg-[var(--bg-secondary)] hover:border-[var(--border-strong)]"}`}
                  >
                    <span className="block text-[13px] text-[var(--text-primary)] truncate">{pr.withheld ? t("withheldProblem", undefined, "(withheld problem)") : pr.name}</span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-tertiary)] tabular-nums">
                      <span data-testid="sim-problem-attempts">{t("attemptsN", { n: pr.attempts }, `${pr.attempts} attempts`)}</span>
                      {pr.pending > 0 && <Chip>{t("pendingN", { n: pr.pending }, `${pr.pending} pending`)}</Chip>}
                      <span>{t("hitRate", { rate: formatHitRate(pr.hitRate) }, `hit rate ${formatHitRate(pr.hitRate)}`)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <div className="min-w-0">
            {p.selected ? (
              <ProblemDetailView problem={p.selected} others={p.data.problems} actions={p.timeline} />
            ) : (
              p.data.problems.length > 0 && <p className="text-[12px] text-[var(--text-tertiary)]">{t("selectProblem", undefined, "Select a problem to see its attempts.")}</p>
            )}
          </div>
        </div>
      )}
      {p.data && p.tab === "review" && (
        <div className="p-4">
          <ReviewQueues data={p.data} drafts={p.drafts} actions={p.review} />
        </div>
      )}
      {p.tab === "settings" && p.scope === "project" && (
        <div className="p-4 grid gap-3 max-w-2xl" data-testid="sim-settings">
          <h3 className={HEADING}>{t("harnessGlobs", undefined, "Extra harness paths for this project")}</h3>
          <p className="text-[12px] text-[var(--text-secondary)]">
            {t("globsHelp", undefined, "Edits to these paths count as harness edits. A glob needs a literal .pi/ segment or names one file at the repository root. Saved to .pi/sim/config.json (shared with the team).")}
          </p>
          <GlobsEditor globs={p.projectGlobs?.custom ?? []} onChange={p.onSaveGlobs} testId="sim-project-globs" />
          <h3 className={HEADING}>{t("defaultGlobs", undefined, "Always harness")}</h3>
          <ul className="grid gap-0.5">
            {(p.projectGlobs?.defaults ?? []).map((g) => (
              <li key={g}>
                <code className="text-[12px] text-[var(--text-tertiary)]">{g}</code>
              </li>
            ))}
          </ul>
        </div>
      )}
      {!!p.data?.unreadable && (
        <p className="px-4 py-1 text-[11px] text-[var(--severity-warning-fg)]" data-testid="sim-unreadable">
          {t("unreadable", { n: p.data.unreadable }, `${p.data.unreadable} record files could not be read and are skipped`)}
        </p>
      )}
      {obs?.lastRun && (
        <p className="mt-auto px-4 py-2 text-[11px] text-[var(--text-tertiary)] border-t border-[var(--border-subtle)]" data-testid="sim-observer-last">
          {obs.lastRun.error
            ? t("lastRunFailed", { error: obs.lastRun.error }, `Last observation failed: ${obs.lastRun.error}`)
            : t("lastRun", { at: obs.lastRun.at.slice(0, 16).replace("T", " "), n: obs.lastRun.changed, s: obs.lastRun.sessions }, `Last observation ${obs.lastRun.at.slice(0, 16).replace("T", " ")}: ${obs.lastRun.sessions} sessions, ${obs.lastRun.changed} outcomes changed`)}
        </p>
      )}
    </div>
  );
}
