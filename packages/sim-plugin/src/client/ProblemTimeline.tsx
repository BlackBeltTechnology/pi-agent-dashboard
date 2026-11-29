/**
 * Problem detail: header, merge control and the attempt timeline (edit,
 * predictions with effective outcome + source + counts, status, provenance
 * chips). Automatic outcomes are labelled "local evidence".
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useState } from "react";
import type { OutcomeResult, SimAttempt, SimPrediction, SimProblemDetail, SimProblemSummary } from "../shared/types.js";
import { BUTTON, Chip, HEADING, INPUT, resultTone } from "./chips.js";
import { formatHitRate } from "./sim-api.js";

export interface TimelineActions {
  mark: (attempt: string, prediction: number, result: OutcomeResult) => void;
  revert: (attempt: string) => void;
  approve: (attempt: string) => void;
  merge: (from: string, into: string) => void;
}

const RESULTS: OutcomeResult[] = ["fixed", "reduced", "missed", "inconclusive"];

function PredictionRow({ attempt, p, i, actions }: { attempt: SimAttempt; p: SimPrediction; i: number; actions: TimelineActions }): React.ReactElement {
  const t = useT();
  const source =
    p.source === "manual"
      ? t("sourceManual", undefined, "manual")
      : p.localEvidence
        ? t("sourceLocal", { source: p.source }, `${p.source} · local evidence`)
        : t("sourceNone", undefined, "no evidence yet");
  return (
    <li className="flex flex-wrap items-center gap-1.5 py-1" data-testid="sim-prediction">
      <code className="text-[11px] text-[var(--text-secondary)] break-all">{p.value}</code>
      <span className="text-[var(--text-faint)]" aria-hidden>
        →
      </span>
      <Chip tone={resultTone(p.result)} testId="sim-prediction-result">
        {p.result}
      </Chip>
      <span className="text-[11px] text-[var(--text-tertiary)]" data-testid="sim-outcome-source">
        {source}
      </span>
      {p.counts && (
        <span className="text-[11px] tabular-nums text-[var(--text-muted)]" title={t("countsTip", undefined, "sessions with the failure before → after")}>
          {p.counts.cb}/{p.counts.nb} → {p.counts.ca}/{p.counts.na}
        </span>
      )}
      {p.autoResult && p.autoResult !== p.result && (
        <span className="text-[11px] text-[var(--text-muted)]">{t("autoWas", { result: p.autoResult }, `(local evidence: ${p.autoResult})`)}</span>
      )}
      {attempt.status !== "reverted" && (
        <select
          aria-label={t("markOutcome", undefined, "Mark outcome")}
          data-testid="sim-mark-select"
          className={`${INPUT} ml-auto py-0.5`}
          value=""
          onChange={(e) => e.target.value && actions.mark(attempt.id, i, e.target.value as OutcomeResult)}
        >
          <option value="">{t("markOutcome", undefined, "Mark outcome")}</option>
          {RESULTS.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      )}
    </li>
  );
}

export function AttemptCard({ attempt, actions }: { attempt: SimAttempt; actions: TimelineActions }): React.ReactElement {
  const t = useT();
  const statusTone = attempt.status === "reverted" ? "warning" : attempt.status === "observed" ? "success" : "neutral";
  return (
    <li
      className="relative pl-4 border-l border-[var(--border-secondary)] pb-4 last:pb-0"
      data-testid="sim-attempt"
      data-attempt-id={attempt.id}
      data-status={attempt.status}
    >
      <span className="absolute -left-[5px] top-1.5 h-2 w-2 rounded-full bg-[var(--border-strong)]" aria-hidden />
      <div className="flex flex-wrap items-center gap-1.5">
        <time className="text-[11px] tabular-nums text-[var(--text-tertiary)]" dateTime={attempt.at}>
          {attempt.at.slice(0, 16).replace("T", " ")}
        </time>
        <Chip tone={statusTone} testId="sim-attempt-status">
          {attempt.status}
        </Chip>
        {attempt.provenance.model && (
          <Chip testId="sim-model-chip" title={attempt.provenance.provider}>
            {attempt.provenance.model}
          </Chip>
        )}
        <Chip testId="sim-project-chip">{attempt.provenance.projectName}</Chip>
        {attempt.trust !== "agent" && (
          <Chip tone={attempt.trust === "web-derived" && !attempt.reviewed ? "warning" : "info"} testId="sim-trust-chip">
            {attempt.trust === "web-derived"
              ? attempt.reviewed
                ? t("trustWebApproved", undefined, "web-derived · approved")
                : t("trustWeb", undefined, "web-derived")
              : t("trustUser", undefined, "linked by user")}
          </Chip>
        )}
        {!attempt.deliverable && attempt.withheldReason && (
          <Chip tone="warning" testId="sim-withheld-chip">
            {t("withheldReason", { reason: attempt.withheldReason }, `withheld: ${attempt.withheldReason}`)}
          </Chip>
        )}
      </div>
      <p className="mt-1 text-[13px] text-[var(--text-primary)]">{attempt.what}</p>
      <p className="mt-0.5 text-[12px] text-[var(--text-secondary)]">
        <span className="text-[var(--text-tertiary)]">{t("rootCause", undefined, "Root cause:")} </span>
        {attempt.rationale}
      </p>
      <p className="mt-0.5 text-[11px] text-[var(--text-muted)] break-all">{attempt.files.join(", ")}</p>
      <ul className="mt-1">
        {attempt.predictions.map((p, i) => (
          <PredictionRow key={`${attempt.id}-${i}`} attempt={attempt} p={p} i={i} actions={actions} />
        ))}
      </ul>
      <div className="mt-1 flex gap-2">
        {attempt.trust === "web-derived" && !attempt.reviewed && (
          <button type="button" className={BUTTON} data-testid="sim-approve" onClick={() => actions.approve(attempt.id)}>
            {t("approve", undefined, "Approve")}
          </button>
        )}
        {attempt.status !== "reverted" && (
          <button type="button" className={BUTTON} data-testid="sim-revert" onClick={() => actions.revert(attempt.id)}>
            {t("revert", undefined, "Mark reverted")}
          </button>
        )}
      </div>
    </li>
  );
}

export function ProblemDetailView({
  problem,
  others,
  actions,
}: {
  problem: SimProblemDetail;
  others: SimProblemSummary[];
  actions: TimelineActions;
}): React.ReactElement {
  const t = useT();
  const [into, setInto] = useState("");
  const targets = others.filter((o) => o.id !== problem.id);
  return (
    <section className="flex flex-col gap-3" data-testid="sim-problem-detail" data-problem-id={problem.id}>
      <header>
        <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
          {problem.withheld ? t("withheldProblem", undefined, "(withheld problem)") : problem.name}
        </h2>
        {problem.description && <p className="text-[12px] text-[var(--text-secondary)]">{problem.description}</p>}
        <p className="mt-1 text-[11px] text-[var(--text-tertiary)] tabular-nums">
          {t("detailCounts", { n: problem.attempts, rate: formatHitRate(problem.hitRate) }, `${problem.attempts} attempts · hit rate ${formatHitRate(problem.hitRate)}`)}
          <code className="ml-2 text-[var(--text-muted)]">{problem.id}</code>
        </p>
      </header>
      {targets.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className={HEADING}>{t("mergeInto", undefined, "Merge into")}</span>
          <select aria-label={t("mergeInto", undefined, "Merge into")} data-testid="sim-merge-select" className={INPUT} value={into} onChange={(e) => setInto(e.target.value)}>
            <option value="">{t("chooseProblem", undefined, "Choose a problem…")}</option>
            {targets.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <button type="button" className={BUTTON} data-testid="sim-merge-apply" disabled={!into} onClick={() => actions.merge(problem.id, into)}>
            {t("merge", undefined, "Merge")}
          </button>
        </div>
      )}
      <ol className="ml-1" data-testid="sim-timeline">
        {problem.timeline.map((a) => (
          <AttemptCard key={a.id} attempt={a} actions={actions} />
        ))}
      </ol>
    </section>
  );
}
