/**
 * "In progress" of the notification center: every worktree setup run, one entry per folder.
 * A failed run stays until it is retried or dismissed. An approval that did not go through has a
 * title and a shield instead of a failure. Lazy: part of the panel chunk.
 * See changes: friendlier-worktree-init, worktree-init-confirm-over-ws, centralize-notification-center (D7, D12).
 */
import { mdiAlertCircleOutline, mdiCheckCircleOutline, mdiLoading, mdiShieldAlertOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { approvalFailureTitle } from "../../lib/git/worktree-init-approval.js";
import { type ClientInitRun, initStore, runFolderName } from "../../lib/git/worktree-init-store.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { CenterSection, EntryAction, EntryTitle, entryBox } from "./center-parts.js";

function summary(runs: readonly ClientInitRun[]): string {
  const count = (phase: ClientInitRun["phase"]) => runs.filter((r) => r.phase === phase).length;
  const running = count("running");
  const done = count("done");
  const failed = count("failed");
  return [
    running > 0 && i18nT("center.nRunning", { count: running }, "{count} running"),
    done > 0 && i18nT("status.nDone", { count: done }, "{count} done"),
    failed > 0 && i18nT("status.nFailed", { count: failed }, "{count} failed"),
  ]
    .filter(Boolean)
    .join(", ");
}

function RunState({ run, now }: { run: ClientInitRun; now: number }) {
  if (run.phase === "running") {
    return (
      <>
        <Icon path={mdiLoading} size={0.45} className="animate-spin motion-reduce:animate-none" />
        {Math.max(0, Math.round((now - run.startedAt) / 1000))}s
      </>
    );
  }
  if (run.phase === "done") {
    return (
      <span className="inline-flex items-center gap-0.5 text-[var(--accent-green-text)]">
        <Icon path={mdiCheckCircleOutline} size={0.5} />
        {i18nT("worktree.initialized", undefined, "Initialized")}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-0.5 text-[var(--severity-error-fg)]">
      <Icon path={run.approval ? mdiShieldAlertOutline : mdiAlertCircleOutline} size={0.5} />
      {run.approval ? approvalFailureTitle(run.approval) : i18nT("center.setupFailed", undefined, "Setup failed")}
    </span>
  );
}

function RunEntry({ run, now, mobile }: { run: ClientInitRun; now: number; mobile: boolean }) {
  const folder = runFolderName(run.cwd);
  const failed = run.phase === "failed";
  const dismiss = i18nT("common.dismiss", undefined, "Dismiss");
  return (
    <li className={`${entryBox} ${failed ? "bg-[var(--severity-error-bg)]" : "bg-[var(--bg-tertiary)]"}`}>
      <EntryTitle name={folder} side={<RunState run={run} now={now} />} />
      {failed ? (
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 break-words text-[12px] text-[var(--severity-error-fg)]">{run.message ?? run.code}</span>
          <EntryAction label={dismiss} name={`${dismiss}: ${folder}`} mobile={mobile} testId="setup-dismiss" onClick={() => initStore.dismiss(run.cwd)} />
        </span>
      ) : (
        run.lastLine && <span className="truncate font-mono text-[11px] text-[var(--text-secondary)]">{run.lastLine}</span>
      )}
    </li>
  );
}

export function InProgressSection({ runs, now, mobile }: { runs: readonly ClientInitRun[]; now: number; mobile: boolean }) {
  if (runs.length === 0) return null;
  return (
    <CenterSection testId="in-progress-section" title={i18nT("center.inProgress", { summary: summary(runs) }, "In progress · {summary}")}>
      {runs.map((run) => (
        <RunEntry key={run.cwd} run={run} now={now} mobile={mobile} />
      ))}
    </CenterSection>
  );
}
