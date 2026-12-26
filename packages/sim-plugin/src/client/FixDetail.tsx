/**
 * One fix, readable from top to bottom: problem, cause, what the agent changed, then "Did it work?". The
 * current try is shown in full; the others are below it, and one that waits for a sharing decision is open.
 * See change: redesign-sim-page-and-agent-checks.
 */
import { SelectField, SettingsActionError, SettingsNotice, SettingsOverflowMenu, type SettingsOverflowMenuItem } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiArrowLeft } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useState } from "react";
import type { SimAttempt, SimProblemDetail, SimProblemSummary } from "../shared/types.js";
import { attemptStatus, day, problemTitle, StatusPill } from "./labels.js";
import { type CheckActions, PredictionCheck } from "./PredictionCheck.js";
import { useSimT } from "./page-i18n.js";
import { BUTTON, BUTTON_PRIMARY, CARD, HEADING } from "./ui.js";

export interface FixActions extends CheckActions {
  /** Share a web-derived note with agents, or keep it from them. */
  review: (attempt: string, decision: "approve" | "decline") => Promise<void>;
  merge: (from: string, into: string) => Promise<void>;
}

/** "All fixes": the way back to the list on a narrow screen. */
export function BackToList({ onBack }: { onBack: () => void }): React.ReactElement {
  const t = useSimT();
  return (
    <button type="button" onClick={onBack} data-testid="sim-all-fixes" className="focus-ring flex min-h-[44px] items-center gap-1 text-[13px] text-[var(--text-secondary)] md:hidden">
      <Icon path={mdiArrowLeft} size={0.65} aria-hidden="true" /> {t("allFixes", undefined, "All fixes")}
    </button>
  );
}

function Part({ title, children }: { title: string; children: React.ReactNode }): React.ReactElement {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-1">
      <h3 className={HEADING}>{title}</h3>
      <div className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)] [overflow-wrap:anywhere]">{children}</div>
    </section>
  );
}

/** A state worth knowing that asks nothing, so it isn't a coloured notice. */
function StateLine({ testId, action, children }: { testId: string; action?: React.ReactNode; children: React.ReactNode }): React.ReactElement {
  return (
    <div className={`${CARD} justify-items-start text-[13px] text-[var(--text-secondary)]`} role="status" data-testid={testId}>
      <p className="[overflow-wrap:anywhere]">{children}</p>
      {action}
    </div>
  );
}

/** What the user has to know, or decide, before reading the note. */
function SharingNotice({ a, busy, onReview }: { a: SimAttempt; busy: boolean; onReview: (d: "approve" | "decline") => void }): React.ReactElement | null {
  const t = useSimT();
  if (a.status === "reverted")
    return <StateLine testId="sim-undone-notice">{t("undoneNotice", undefined, "You marked this change as undone. Your files were not touched.")}</StateLine>;
  if (a.withheldKind === "screen")
    return (
      <StateLine testId="sim-hidden-notice">
        {t("hiddenNotice", { reason: a.withheldReason ?? "" }, `This note is hidden and agents don't get it, because it may contain something unsafe (${a.withheldReason ?? ""}).`)}
      </StateLine>
    );
  const share = (
    <button type="button" className={a.withheldKind === "unreviewed" ? BUTTON_PRIMARY : BUTTON} disabled={busy} data-testid="sim-approve" onClick={() => onReview("approve")}>
      {t("share", undefined, "Share with agents")}
    </button>
  );
  if (a.withheldKind === "unreviewed")
    return (
      <SettingsNotice
        tone="warning"
        testId="sim-decision"
        actions={
          <>
            {share}
            <button type="button" className={BUTTON} disabled={busy} data-testid="sim-decline" onClick={() => onReview("decline")}>
              {t("dontShare", undefined, "Don't share")}
            </button>
          </>
        }
      >
        {t("decisionNotice", undefined, "The agent read web pages before writing this note. Read it below, then decide if later agents may see it.")}
      </SettingsNotice>
    );
  if (a.withheldKind === "declined")
    return (
      <StateLine testId="sim-declined-notice" action={share}>
        {t("declinedNotice", undefined, "You keep this note from agents.")}
      </StateLine>
    );
  return null;
}

function AttemptBody({ a, description, project, agentBusy, busy, actions, onReview }: {
  a: SimAttempt;
  description?: string;
  project: boolean;
  agentBusy: boolean;
  busy: boolean;
  actions: FixActions;
  onReview: (d: "approve" | "decline") => void;
}): React.ReactElement {
  const t = useSimT();
  const hidden = a.withheldKind === "screen";
  return (
    <>
      <SharingNotice a={a} busy={busy} onReview={onReview} />
      {!hidden && (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {description && <Part title={t("partProblem", undefined, "Problem")}>{description}</Part>}
          <Part title={t("partCause", undefined, "Cause")}>{a.rationale}</Part>
          <Part title={t("partChange", undefined, "What the agent changed")}>
            {a.what}
            <ul className="m-0 mt-1.5 grid list-none gap-0.5 p-0">
              {a.files.map((f) => (
                <li key={f}>
                  <code className="break-all text-[12px] text-[var(--text-primary)]">{f}</code>
                </li>
              ))}
            </ul>
          </Part>
          <section className="grid grid-cols-[minmax(0,1fr)] gap-2">
            <h3 className={HEADING}>{t("didItWork", undefined, "Did it work?")}</h3>
            <ol className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0">
              {a.predictions.map((p, i) => (
                <PredictionCheck key={i} attempt={a} p={p} index={i} project={project} agentBusy={agentBusy} actions={actions} />
              ))}
            </ol>
          </section>
        </div>
      )}
    </>
  );
}

function MergePanel({ targets, busy, onMerge, onCancel }: { targets: SimProblemSummary[]; busy: boolean; onMerge: (into: string) => void; onCancel: () => void }): React.ReactElement {
  const t = useSimT();
  const [into, setInto] = useState("");
  return (
    <div className={CARD} data-testid="sim-merge">
      <SelectField
        label={t("mergeWith", undefined, "Fix with the same problem")}
        hint={null}
        value={into}
        options={[{ value: "", label: t("mergeChoose", undefined, "Choose the other fix") }, ...targets.map((o) => ({ value: o.id, label: problemTitle(t, o) }))]}
        onChange={setInto}
        testIds={{ control: "sim-merge-select" }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} disabled={!into || busy} data-testid="sim-merge-apply" onClick={() => onMerge(into)}>
          {t("combine", undefined, "Combine")}
        </button>
        <button type="button" className={BUTTON} onClick={onCancel}>
          {t("cancel", undefined, "Cancel")}
        </button>
      </div>
      <p className="text-[12px] text-[var(--text-secondary)]">{t("mergeNote", undefined, "Both fixes stay, listed under one problem. This can't be undone.")}</p>
    </div>
  );
}

function AttemptMeta({ a, project }: { a: SimAttempt; project: boolean }): React.ReactElement {
  const t = useSimT();
  const { model, projectName } = a.provenance;
  const date = day(a.at);
  return (
    <p className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]" data-testid="sim-attempt-meta">
      <StatusPill t={t} s={attemptStatus(a)} />
      <span>{model ? t("changedBy", { model, date }, `Changed by ${model} on ${date}`) : t("changedOn", { date }, `Changed on ${date}`)}</span>
      {!project && a.withheldKind !== "screen" && <span>{t("inProject", { name: projectName }, `in ${projectName}`)}</span>}
      {a.trust === "user" && <span>{t("noteByUser", undefined, "You wrote this note.")}</span>}
    </p>
  );
}

export function FixDetail({ problem, others, project, actions, onBack }: {
  problem: SimProblemDetail;
  others: SimProblemSummary[];
  project: boolean;
  actions: FixActions;
  onBack: () => void;
}): React.ReactElement {
  const t = useSimT();
  const [merging, setMerging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = (fn: () => Promise<unknown>): void => {
    setBusy(true);
    setError(undefined);
    fn()
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(false));
  };
  const current = problem.timeline.find((a) => a.id === problem.current) ?? problem.timeline[problem.timeline.length - 1];
  const rest = problem.timeline.filter((a) => a !== current).reverse();
  const agentBusy = problem.timeline.some((a) => a.predictions.some((p) => p.agent?.phase === "running"));
  const targets = others.filter((o) => o.id !== problem.id);
  const title = problemTitle(t, problem);

  const attemptItems = (a: SimAttempt): SettingsOverflowMenuItem[] => [
    ...(a.trust === "web-derived" && a.reviewed && a.withheldKind !== "screen"
      ? [{ label: t("stopSharing", undefined, "Stop sharing with agents"), onSelect: () => run(() => actions.review(a.id, "decline")), testId: "sim-stop-sharing" }]
      : []),
    { label: t("undidChange", undefined, "I undid this change"), onSelect: () => run(() => actions.revert(a.id)), disabled: a.status === "reverted", testId: "sim-revert" },
  ];
  const body = (a: SimAttempt, description?: string) => (
    <AttemptBody a={a} description={description} project={project} agentBusy={agentBusy} busy={busy} actions={actions} onReview={(d) => run(() => actions.review(a.id, d))} />
  );

  return (
    <article className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-5" data-testid="sim-problem-detail" data-problem-id={problem.id}>
      <header className="grid gap-1.5">
        <BackToList onBack={onBack} />
        <div className="flex items-start gap-2">
          <h2 className="min-w-0 flex-1 text-lg font-semibold leading-snug text-[var(--text-primary)] [overflow-wrap:anywhere]">{title}</h2>
          <SettingsOverflowMenu
            label={title}
            testId="sim-fix-menu"
            items={[
              { label: t("sameProblem", undefined, "Same problem as another fix…"), onSelect: () => setMerging(true), disabled: targets.length === 0, testId: "sim-merge-open" },
              ...attemptItems(current),
            ]}
          />
        </div>
        <AttemptMeta a={current} project={project} />
      </header>
      {error && (
        <SettingsActionError id="sim-detail-error" testId="sim-detail-error">
          {error}
        </SettingsActionError>
      )}
      {merging && targets.length > 0 && (
        <MergePanel targets={targets} busy={busy} onCancel={() => setMerging(false)} onMerge={(into) => run(async () => {
          await actions.merge(problem.id, into);
          setMerging(false);
        })} />
      )}
      <section className="grid grid-cols-[minmax(0,1fr)] gap-5" data-testid="sim-attempt" data-attempt-id={current.id} data-status={current.status} data-current="true">
        {body(current, problem.description)}
      </section>
      {rest.length > 0 && (
        <section className="grid grid-cols-[minmax(0,1fr)] gap-2 border-t border-[var(--border-secondary)] pt-4">
          <h3 className={HEADING}>{t("otherTries", { n: rest.length }, `Other tries (${rest.length})`)}</h3>
          {rest.map((a) => (
            <OtherTry key={a.id} a={a} open={a.status !== "reverted" && a.withheldKind === "unreviewed"} title={title}>
              <AttemptMeta a={a} project={project} />
              {body(a)}
              <div className="flex flex-wrap gap-2">
                {attemptItems(a).filter((i) => !i.disabled).map((i) => (
                  <button key={i.label} type="button" className={BUTTON} disabled={busy} data-testid={i.testId} onClick={i.onSelect}>
                    {i.label}
                  </button>
                ))}
              </div>
            </OtherTry>
          ))}
        </section>
      )}
    </article>
  );
}

/** `open` is only the first state, so a refresh never closes what the user opened. */
function OtherTry({ a, open, title, children }: { a: SimAttempt; open: boolean; title: string; children: React.ReactNode }): React.ReactElement {
  const t = useSimT();
  const [shown, setShown] = useState(open);
  return (
    <details className="rounded-md border border-[var(--border-secondary)]" open={shown} onToggle={(e) => setShown(e.currentTarget.open)} data-testid="sim-attempt" data-attempt-id={a.id} data-status={a.status}>
      <summary aria-label={`${title}, ${day(a.at)}`} className="focus-ring flex min-h-[44px] cursor-pointer flex-wrap items-center gap-2 rounded-md px-3 text-[13px] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]">
        <time dateTime={a.at}>{day(a.at)}</time>
        <StatusPill t={t} s={attemptStatus(a)} />
      </summary>
      {shown && <div className="grid grid-cols-[minmax(0,1fr)] gap-4 border-t border-[var(--border-secondary)] p-3">{children}</div>}
    </details>
  );
}
