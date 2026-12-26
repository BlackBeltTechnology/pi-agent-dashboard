/**
 * One prediction of a note: what should happen, its result, the user's answers and the agent's part
 * (confirm → running → suggestion | stopped). Nothing starts without a click, and a suggestion takes
 * effect only when the user accepts it. See change: redesign-sim-page-and-agent-checks.
 */
import { SettingsActionError, SettingsFacts, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useEffect, useId, useState } from "react";
import { Link } from "wouter";
import type { OutcomeResult, SimAgent, SimAgentKind, SimAttempt, SimPrediction } from "../shared/types.js";
import { RESULTS, ResultPill, resultLabel, type T } from "./labels.js";
import { BUTTON, BUTTON_PRIMARY, CARD, LINK_BUTTON } from "./ui.js";

/** What a start can answer: the session started, or the shown content must be confirmed (again). */
export type StartResult = "started" | "confirm";

export interface CheckActions {
  /** Resolves once the answer is stored; rejects when it was refused. */
  mark: (attempt: string, prediction: number, result: OutcomeResult) => Promise<void>;
  revert: (attempt: string) => Promise<void>;
  startAgent: (kind: SimAgentKind, attempt: string, prediction: number, confirm?: string) => Promise<StartResult>;
  ignoreAgent: (job: string) => Promise<void>;
}

interface Confirming {
  kind: SimAgentKind;
  hash?: string;
  /** The hash the server refused because the content had changed. */
  refused?: string;
}

const TEXT = "text-[13px] text-[var(--text-primary)]";
const SOFT = "text-[13px] leading-relaxed text-[var(--text-secondary)] whitespace-pre-wrap [overflow-wrap:anywhere]";

function stoppedText(t: T, agent: SimAgent): string {
  if (agent.reason === "start-failed" || agent.reason === "no-session")
    return t("agentNoStart", undefined, "The session could not be started.");
  if (agent.reason === "no-extension")
    return t("agentNoExtension", undefined, "The session didn't load the self-improvement memory extension, so it got no task. Reload or update the extension.");
  if (agent.reason === "tool-removed")
    return t("agentToolRemoved", undefined, "A folder policy removed the tool the session needs, so it got no task.");
  return agent.kind === "fix"
    ? t("agentFixStopped", undefined, "The agent stopped without recording another fix. It may have changed files.")
    : t("agentCheckStopped", undefined, "The agent stopped without suggesting a result.");
}

function SessionLink({ id, t }: { id?: string; t: T }): React.ReactElement | null {
  if (!id) return null;
  return (
    <Link href={`/session/${encodeURIComponent(id)}`} className={BUTTON} data-testid="sim-agent-session">
      {t("openSession", undefined, "Open session")}
    </Link>
  );
}

function Suggestion({ agent, t, busy, onAccept, onFix, onUndo, onIgnore }: {
  agent: SimAgent & { suggestion: NonNullable<SimAgent["suggestion"]> };
  t: T;
  busy: boolean;
  onAccept: (r: OutcomeResult) => void;
  onFix: () => void;
  onUndo: () => void;
  onIgnore: () => void;
}): React.ReactElement {
  const { verdict, reason, next } = agent.suggestion;
  const canFix = verdict === "missed" && !!next;
  return (
    <div className="grid gap-2" data-testid="sim-agent-suggestion" data-verdict={verdict}>
      <p className={`${TEXT} font-semibold`}>
        {verdict === "outdated"
          ? t("suggestsOutdated", undefined, "The agent suggests: this note is out of date")
          : t("suggests", { result: resultLabel(t, verdict) }, `The agent suggests: ${resultLabel(t, verdict)}`)}
      </p>
      <p className={SOFT}>{reason}</p>
      {next && (
        <p className={SOFT}>
          <span className="font-semibold text-[var(--text-primary)]">{t("nextStep", undefined, "Next step:")} </span>
          {next}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {verdict === "outdated" ? (
          <button type="button" className={BUTTON_PRIMARY} disabled={busy} data-testid="sim-agent-outdated" onClick={onUndo}>
            {t("markUndone", undefined, "Mark as undone")}
          </button>
        ) : (
          <>
            {canFix && (
              <button type="button" className={BUTTON_PRIMARY} disabled={busy} data-testid="sim-agent-fix" onClick={onFix}>
                {t("agentFix", undefined, "Let an agent fix it")}
              </button>
            )}
            <button type="button" className={canFix ? BUTTON : BUTTON_PRIMARY} disabled={busy} data-testid="sim-agent-accept" onClick={() => onAccept(verdict)}>
              {t("saveResult", undefined, "Just save the result")}
            </button>
          </>
        )}
        <button type="button" className={BUTTON} disabled={busy} data-testid="sim-agent-ignore" onClick={onIgnore}>
          {t("ignore", undefined, "Ignore")}
        </button>
        <SessionLink id={agent.sessionId} t={t} />
      </div>
    </div>
  );
}

function Answers({ t, label, current, busy, onAnswer }: { t: T; label: string; current?: OutcomeResult; busy: boolean; onAnswer: (r: OutcomeResult) => void }): React.ReactElement {
  const id = useId();
  return (
    <>
      <span id={id} className="text-[12px] text-[var(--text-secondary)]">
        {label}
      </span>
      <div role="group" aria-labelledby={id} className="flex flex-wrap gap-1">
        {RESULTS.map((r) => (
          <button key={r} type="button" className={LINK_BUTTON} disabled={busy} aria-pressed={current === r} data-testid={`sim-answer-${r}`} onClick={() => onAnswer(r)}>
            {r === "fixed" ? t("answerFixed", undefined, "It worked") : resultLabel(t, r)}
          </button>
        ))}
      </div>
    </>
  );
}

export function PredictionCheck({ attempt, p, index, project, agentBusy, actions }: {
  attempt: SimAttempt;
  p: SimPrediction;
  index: number;
  /** Agent sessions exist for project fixes only. */
  project: boolean;
  /** Another agent session of this problem is running. */
  agentBusy: boolean;
  actions: CheckActions;
}): React.ReactElement {
  const t = useT();
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** The start waiting for a confirmation. `hash` = the content that was on screen when it was asked. */
  const [confirming, setConfirming] = useState<Confirming>();
  // After a refusal the question waits for the new content, then belongs to exactly that content.
  useEffect(() => {
    setConfirming((c) => (c?.refused && !c.hash && attempt.contentHash !== c.refused ? { ...c, hash: attempt.contentHash } : c));
  }, [attempt.contentHash, confirming]);
  const errorId = useId();
  const live = attempt.status !== "reverted";
  const agentAllowed = project && live && attempt.deliverable;
  const agent = live ? p.agent : undefined;
  const running = agent?.phase === "running";
  const suggestion = agent?.phase === "suggested" ? agent.suggestion : undefined;
  const result = p.result === "pending" ? undefined : p.result;
  const canCheck = agentAllowed && p.kind === "oracle" && !running && !suggestion && (!result || result === "inconclusive" || changing);
  const canFix = agentAllowed && result === "missed" && !running && !suggestion;

  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setError(undefined);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const start = async (kind: SimAgentKind, confirm?: string): Promise<void> => {
    if (!confirm && !attempt.recordedHere) {
      setConfirming({ kind, hash: attempt.contentHash });
      return;
    }
    const r = await actions.startAgent(kind, attempt.id, index, confirm);
    setConfirming(r === "confirm" ? { kind, refused: confirm ?? attempt.contentHash } : undefined);
  };
  const answer = (r: OutcomeResult) =>
    void run(async () => {
      await actions.mark(attempt.id, index, r);
      setChanging(false);
      setConfirming(undefined);
    });

  return (
    <li className={CARD} data-testid="sim-prediction" data-result={p.result}>
      <div className="grid gap-2">
        <p className="text-[12px] text-[var(--text-secondary)]">
          {p.kind === "oracle" ? t("commandShouldPass", undefined, "This command should pass:") : t("errorShouldStop", undefined, "This error should stop appearing:")}
        </p>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be reachable by keyboard. */}
        <code tabIndex={0} data-testid="sim-prediction-value" className={`${confirming ? "" : "max-h-24"} focus-ring block overflow-auto whitespace-pre-wrap rounded bg-[var(--bg-code)] px-2 py-1.5 text-[12px] text-[var(--text-primary)] [overflow-wrap:anywhere]`}>
          {p.value}
        </code>
      </div>

      {agent && running && (
        <div className="flex flex-wrap items-center gap-2" role="status" data-testid="sim-agent-running">
          <p className={`${TEXT} min-w-0 flex-1 basis-64`}>
            {agent.kind === "check"
              ? t("agentChecking", undefined, "An agent is checking this. It was told not to change your files.")
              : t("agentFixing", undefined, "An agent is working on another fix. It will show up here as another try.")}
          </p>
          <SessionLink id={agent.sessionId} t={t} />
        </div>
      )}
      {agent && suggestion && (
        <Suggestion
          agent={{ ...agent, suggestion }}
          t={t}
          busy={busy}
          onAccept={answer}
          onFix={() =>
            void run(async () => {
              // The result is saved first and stays saved when the start fails.
              await actions.mark(attempt.id, index, "missed");
              await start("fix");
            })
          }
          onUndo={() => void run(() => actions.revert(attempt.id))}
          onIgnore={() => void run(() => actions.ignoreAgent(agent.job))}
        />
      )}
      {agent?.phase === "stopped" && (
        <div className="flex flex-wrap items-center gap-2" role="status" data-testid="sim-agent-stopped" data-reason={agent.reason}>
          <p className={`${TEXT} min-w-0 flex-1 basis-64`}>{stoppedText(t, agent)}</p>
          <SessionLink id={agent.sessionId} t={t} />
        </div>
      )}

      {confirming && !running ? (
        <div className="grid gap-2" role="group" data-testid="sim-agent-confirm">
          <p className={TEXT} role={confirming.refused ? "alert" : undefined}>
            {confirming.refused
              ? t("confirmAgain", undefined, "This note changed after it was shown. Read it again before an agent works on it here.")
              : t("confirmOrigin", undefined, "This note wasn't saved on this computer, or it was changed since. Read it, and the command above, before an agent works on it here.")}
          </p>
          <SettingsFacts
            testId="sim-agent-confirm-facts"
            rows={[
              [t("partProblem", undefined, "Problem"), attempt.problemName],
              ...(attempt.problemDescription ? [[t("factDescription", undefined, "Description"), attempt.problemDescription] as const] : []),
              [t("factFolder", undefined, "Starts in"), <code key="dir">{attempt.startsIn ?? "."}</code>],
            ]}
          />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON_PRIMARY}
              disabled={busy || !confirming.hash}
              data-testid="sim-agent-confirm-run"
              onClick={() => void run(() => start(confirming.kind, confirming.hash))}
            >
              {confirming.kind === "check" ? t("confirmRun", undefined, "Run this command") : t("agentFix", undefined, "Let an agent fix it")}
            </button>
            <button type="button" className={BUTTON} onClick={() => setConfirming(undefined)}>
              {t("cancel", undefined, "Cancel")}
            </button>
          </div>
        </div>
      ) : (
        <>
          {result && (
            <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-secondary)]">
              <ResultPill t={t} result={result} />
              <span data-testid="sim-outcome-source" data-source={p.source}>
                {p.source === "manual"
                  ? t("sourceManual", undefined, "You decided this.")
                  : t("sourceLocal", undefined, "Found in later sessions on this computer.")}
              </span>
              {live && !changing && (
                <button type="button" className={LINK_BUTTON} data-testid="sim-answer-change" onClick={() => setChanging(true)}>
                  {t("change", undefined, "Change")}
                </button>
              )}
            </div>
          )}
          {!result && !live && <p className="text-[12px] text-[var(--text-secondary)]">{t("notChecked", undefined, "Not checked yet")}</p>}
          {canFix && (
            <div className="flex flex-wrap items-center gap-2" data-testid="sim-failed">
              <p className={`${TEXT} min-w-0 flex-1 basis-64`}>{t("fixOffer", undefined, "An agent can read this note, find out why it failed and try another fix.")}</p>
              <button type="button" className={BUTTON_PRIMARY} disabled={busy || agentBusy} data-testid="sim-agent-retry" onClick={() => void run(() => start("fix"))}>
                {t("agentFix", undefined, "Let an agent fix it")}
              </button>
            </div>
          )}
          {live && (canCheck || !result || changing) && (
            <div className="flex flex-wrap items-center gap-2">
              {canCheck && (
                <button type="button" className={BUTTON} disabled={busy || agentBusy} data-testid="sim-agent-check" onClick={() => void run(() => start("check"))}>
                  {t("agentCheck", undefined, "Ask an agent to check")}
                </button>
              )}
              {(!result || changing) && (
                <Answers t={t} busy={busy} current={result} label={canCheck || agent ? t("alreadyKnow", undefined, "Already know?") : t("yourAnswer", undefined, "Your answer:")} onAnswer={answer} />
              )}
            </div>
          )}
        </>
      )}
      {error && (
        <SettingsActionError id={errorId}>
          <span data-testid="sim-check-error">{error}</span>
        </SettingsActionError>
      )}
    </li>
  );
}
