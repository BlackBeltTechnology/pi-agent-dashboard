/** Review tab: pending observations, unlinked edit drafts (link / dismiss), withheld attempts (approve). */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useState } from "react";
import type { SimDraft, SimProblemsResponse, SimProblemSummary } from "../shared/types.js";
import { BUTTON, BUTTON_PRIMARY, Chip, HEADING, INPUT } from "./chips.js";
import { type LinkBody, parsePredictionSpec } from "./sim-api.js";

export interface ReviewActions {
  link: (draft: string, body: LinkBody) => Promise<void>;
  dismiss: (draft: string) => void;
  approve: (attempt: string) => void;
  open: (problemId: string) => void;
}

function LinkForm({ draft, problems, onLink, onCancel }: { draft: SimDraft; problems: SimProblemSummary[]; onLink: (b: LinkBody) => Promise<void>; onCancel: () => void }): React.ReactElement {
  const t = useT();
  const [problem, setProblem] = useState("");
  const [rationale, setRationale] = useState("");
  const [predict, setPredict] = useState("");
  const [error, setError] = useState<string>();
  const existing = problems.find((p) => p.name === problem.trim());
  const ready = problem.trim() && rationale.trim() && predict.trim();
  return (
    <form
      className="mt-2 grid gap-2"
      data-testid="sim-link-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ready) return;
        const predicted = predict.split("\n").map((s) => s.trim()).filter(Boolean).map(parsePredictionSpec);
        onLink({ problem: existing ? { id: existing.id } : { name: problem.trim() }, rationale: rationale.trim(), predicted }).catch((err: unknown) =>
          setError(err instanceof Error ? err.message : String(err)),
        );
      }}
    >
      <label className="grid gap-0.5 text-[11px] text-[var(--text-tertiary)]">
        {t("problemField", undefined, "Problem (existing name or a new one)")}
        <input className={INPUT} list={`sim-problems-${draft.id}`} value={problem} onChange={(e) => setProblem(e.target.value)} data-testid="sim-link-problem" />
        <datalist id={`sim-problems-${draft.id}`}>
          {problems.map((p) => (
            <option key={p.id} value={p.name} />
          ))}
        </datalist>
      </label>
      <label className="grid gap-0.5 text-[11px] text-[var(--text-tertiary)]">
        {t("rationaleField", undefined, "Root cause the edit addresses")}
        <textarea className={INPUT} rows={2} value={rationale} onChange={(e) => setRationale(e.target.value)} data-testid="sim-link-rationale" />
      </label>
      <label className="grid gap-0.5 text-[11px] text-[var(--text-tertiary)]">
        {t("predictField", undefined, "Predictions, one per line (err:<tool>:<class> or an oracle command)")}
        <textarea className={`${INPUT} font-mono`} rows={2} value={predict} onChange={(e) => setPredict(e.target.value)} data-testid="sim-link-predict" />
      </label>
      {error && (
        <p role="alert" className="text-[12px] text-[var(--severity-error-fg)]" data-testid="sim-link-error">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className={BUTTON_PRIMARY} disabled={!ready} data-testid="sim-link-submit">
          {t("linkSubmit", undefined, "Record attempt")}
        </button>
        <button type="button" className={BUTTON} onClick={onCancel}>
          {t("cancel", undefined, "Cancel")}
        </button>
      </div>
    </form>
  );
}

export function ReviewQueues({ data, drafts, actions }: { data: SimProblemsResponse; drafts: SimDraft[]; actions: ReviewActions }): React.ReactElement {
  const t = useT();
  const [linking, setLinking] = useState<string>();
  const scoped = drafts.filter((d) => d.scope === data.scope);
  return (
    <div className="grid gap-5">
      <section data-testid="sim-unlinked-queue">
        <h3 className={HEADING}>{t("unlinkedHeading", { n: scoped.length }, `Unlinked harness edits (${scoped.length})`)}</h3>
        {scoped.length === 0 && <p className="mt-1 text-[12px] text-[var(--text-tertiary)]">{t("noUnlinked", undefined, "Every harness edit has a record.")}</p>}
        <ul className="mt-1 grid gap-2">
          {scoped.map((d) => (
            <li key={d.id} className="rounded border border-[var(--border-subtle)] bg-[var(--bg-secondary)] p-2" data-testid="sim-draft-row" data-draft-id={d.id}>
              <div className="flex flex-wrap items-center gap-2">
                <code className="text-[12px] text-[var(--text-primary)] break-all">{d.path}</code>
                <Chip>{d.tool}</Chip>
                {d.model && <Chip testId="sim-model-chip">{d.model}</Chip>}
                <time className="text-[11px] text-[var(--text-tertiary)] tabular-nums" dateTime={d.at}>
                  {d.at.slice(0, 16).replace("T", " ")}
                </time>
                <span className="ml-auto flex gap-2">
                  <button type="button" className={BUTTON} data-testid="sim-draft-link" onClick={() => setLinking(linking === d.id ? undefined : d.id)}>
                    {t("link", undefined, "Link…")}
                  </button>
                  <button type="button" className={BUTTON} data-testid="sim-draft-dismiss" onClick={() => actions.dismiss(d.id)}>
                    {t("dismiss", undefined, "Dismiss")}
                  </button>
                </span>
              </div>
              {linking === d.id && (
                <LinkForm
                  draft={d}
                  problems={data.problems}
                  onCancel={() => setLinking(undefined)}
                  onLink={async (b) => {
                    await actions.link(d.id, b);
                    setLinking(undefined);
                  }}
                />
              )}
            </li>
          ))}
        </ul>
      </section>
      <section data-testid="sim-withheld-queue">
        <h3 className={HEADING}>{t("withheldHeading", { n: data.withheldQueue.length }, `Withheld from agents (${data.withheldQueue.length})`)}</h3>
        {data.withheldQueue.length === 0 && <p className="mt-1 text-[12px] text-[var(--text-tertiary)]">{t("noWithheld", undefined, "Nothing withheld.")}</p>}
        <ul className="mt-1 grid gap-1">
          {data.withheldQueue.map((w) => (
            <li key={w.attempt} className="flex flex-wrap items-center gap-2 text-[12px]" data-testid="sim-withheld-row" data-attempt-id={w.attempt}>
              <button type="button" className="text-[var(--accent-text)] hover:underline" onClick={() => actions.open(w.problemId)}>
                <code>{w.attempt}</code>
              </button>
              <Chip tone="warning">{w.reason}</Chip>
              {w.trust === "web-derived" && w.reason.includes("web-derived") && (
                <button type="button" className={`${BUTTON} ml-auto`} data-testid="sim-approve" onClick={() => actions.approve(w.attempt)}>
                  {t("approve", undefined, "Approve")}
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
      <section data-testid="sim-pending-queue">
        <h3 className={HEADING}>{t("pendingHeading", { n: data.pendingQueue.length }, `Waiting for evidence (${data.pendingQueue.length})`)}</h3>
        <ul className="mt-1 grid gap-1">
          {data.pendingQueue.map((p) => (
            <li key={p.attempt} className="flex items-center gap-2 text-[12px]" data-testid="sim-pending-row">
              <button type="button" className="text-[var(--accent-text)] hover:underline truncate" onClick={() => actions.open(p.problemId)}>
                {p.what}
              </button>
              <time className="ml-auto text-[11px] text-[var(--text-tertiary)] tabular-nums" dateTime={p.at}>
                {p.at.slice(0, 10)}
              </time>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
