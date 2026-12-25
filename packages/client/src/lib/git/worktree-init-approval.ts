/**
 * The run-and-approve flow of a folder's setup script, for the whole app (change:
 * worktree-init-confirm-over-ws, design D9-D11). `WorktreeInitButton` starts it, `WorktreeInitPromptHost`
 * renders its prompt; neither owns it, so a banner that collapses or unmounts cannot lose the prompt.
 *
 *   start → POST /init → `init_untrusted` → prompt → `worktree_init_confirm` → `ok` → POST /init
 *
 * Nothing runs, and nothing claims to be set to run, before the server answered that the trust is
 * recorded. Run state lives in `worktree-init-store`; a refused approval is a failed run there.
 */
import { useEffect, useSyncExternalStore } from "react";
import { t as i18nT } from "../i18n/i18n.js";
import { runWorktreeInit, type WorktreeInitHook, type WorktreeInitResult } from "./git-api.js";
import { type ConfirmFailureCode, worktreeInitConfirm } from "./worktree-init-confirm.js";
import { type ApprovalFailure, initStore } from "./worktree-init-store.js";

export type InitChoice = "session" | "always" | "never";

export interface ApprovalPrompt {
  /** New for every opening, so a reopened prompt starts with its switch off. */
  readonly id: number;
  readonly cwd: string;
  readonly hook: WorktreeInitHook;
  readonly hash: string;
  /** The approval was sent; the choices are disabled until it settles. */
  readonly sending: boolean;
  /** Closed by the user while sending: the approval still settles. */
  readonly hidden: boolean;
}

/**
 * One plain sentence for a failed approval. The lazy prompt host passes it in, so the copy stays out of
 * the size-capped entry chunk and is loaded before any approval can be sent.
 */
type DescribeFailure = (code: ConfirmFailureCode) => string;

const ALWAYS_NOTICE = "The setup script runs for new worktrees here. Change this in Folder settings.";
const NEVER_NOTICE = "Not run. Review it again any time.";

let prompts: readonly ApprovalPrompt[] = [];
const notices = new Map<string, string>();
/** Folders with a `POST /init` of this flow in flight. */
const requested = new Set<string>();
/** Status re-reads of the rows on screen, by folder. A row can remount while its prompt is open. */
const statusRefetches = new Map<string, Set<() => void>>();
/** Bumped by `reset`: an answer that belongs to an earlier server does nothing. */
let epoch = 0;
let nextId = 1;
const listeners = new Set<() => void>();

function notify(): void {
  for (const l of listeners) l();
}
function setPrompts(next: readonly ApprovalPrompt[]): void {
  prompts = next;
  notify();
}
function patchPrompt(id: number, patch: Partial<ApprovalPrompt>): void {
  setPrompts(prompts.map((p) => (p.id === id ? { ...p, ...patch } : p)));
}
function dropPrompt(id: number): void {
  setPrompts(prompts.filter((p) => p.id !== id));
}
function setNotice(cwd: string, notice: string | null): void {
  if (notice === null) notices.delete(cwd);
  else notices.set(cwd, notice);
  notify();
}

function refetchStatus(cwd: string): void {
  for (const refetch of statusRefetches.get(cwd) ?? []) refetch();
}

const isLive = (cwd: string): boolean => initStore.getRun(cwd)?.phase === "running";

/** Title of a failed run whose approval did not go through. */
export function approvalFailureTitle(approval: ApprovalFailure): string {
  return approval === "unconfirmed"
    ? i18nT("worktree.approvalUnconfirmed", undefined, "Approval not confirmed")
    : i18nT("worktree.approvalRefused", undefined, "Script not approved");
}

function applyRunResult(cwd: string, res: WorktreeInitResult): void {
  if (!res.ok && res.untrusted) {
    initStore.dismiss(cwd);
    notices.delete(cwd); // the script was changed again: it is not set to run
    setPrompts([...prompts, { id: nextId++, cwd, hook: res.hook, hash: res.hash, sending: false, hidden: false }]);
    return;
  }
  // ran:false (already_initialized / no_hook) has no ws terminal event: drop the optimistic run here.
  if (!res.ok) initStore.markFailed(cwd, res.code, res.error, res.stderr);
  else if (res.ran) initStore.markDone(cwd);
  else initStore.dismiss(cwd);
  refetchStatus(cwd);
}

async function requestRun(cwd: string): Promise<void> {
  const startedIn = epoch;
  initStore.startRun(cwd);
  requested.add(cwd);
  let res: WorktreeInitResult;
  try {
    res = await runWorktreeInit({ cwd });
  } catch (err) {
    res = { ok: false, code: "network_failure", error: err instanceof Error ? err.message : "init failed" };
  }
  if (startedIn !== epoch) return;
  requested.delete(cwd);
  applyRunResult(cwd, res);
}

async function sendApproval(
  prompt: ApprovalPrompt,
  choice: "session" | "always",
  trust: boolean,
  describeFailure: DescribeFailure,
): Promise<void> {
  const { id, cwd, hash } = prompt;
  const startedIn = epoch;
  patchPrompt(id, { sending: true });
  const outcome = await worktreeInitConfirm.confirm({
    cwd,
    hash,
    ...(choice === "always" ? { scope: "project", piTrust: trust } : { scope: "session" }),
  });
  if (startedIn !== epoch) return;
  dropPrompt(id);
  if (!outcome.ok && outcome.code !== "hash_mismatch") {
    console.warn(`[worktree-init] approval failed: ${outcome.code}`);
    // Another tab may have approved and started the script meanwhile: leave that run alone.
    if (!isLive(cwd)) {
      const unanswered = outcome.code === "confirm_timeout" || outcome.code === "connection_lost";
      initStore.markApprovalFailed(cwd, unanswered ? "unconfirmed" : "refused", describeFailure(outcome.code));
    }
    refetchStatus(cwd);
    return;
  }
  if (outcome.ok && choice === "always") setNotice(cwd, ALWAYS_NOTICE);
  // `hash_mismatch` starts over: the run answers `init_untrusted` with the current script.
  if (!isLive(cwd)) await requestRun(cwd);
}

export const initApproval = {
  /** A click on the folder's control, or Retry. Ignored while the folder has a live run or an open prompt. */
  start(cwd: string): void {
    const open = prompts.find((p) => p.cwd === cwd);
    if (open?.hidden) patchPrompt(open.id, { hidden: false });
    if (open || isLive(cwd)) return;
    setNotice(cwd, null);
    void requestRun(cwd);
  },

  choose(id: number, choice: InitChoice, trust: boolean, describeFailure: DescribeFailure): void {
    const prompt = prompts.find((p) => p.id === id);
    if (!prompt || prompt.sending) return;
    if (choice === "never") {
      dropPrompt(id);
      setNotice(prompt.cwd, NEVER_NOTICE);
      return;
    }
    void sendApproval(prompt, choice, trust, describeFailure);
  },

  close(id: number): void {
    const prompt = prompts.find((p) => p.id === id);
    if (prompt?.sending) patchPrompt(id, { hidden: true });
    else dropPrompt(id);
  },

  /** The app switched servers: nothing asked of the old one may open, run or approve anything on the new one. */
  reset(): void {
    epoch++;
    for (const cwd of requested) initStore.dismiss(cwd);
    for (const run of initStore.getAllSnapshot()) if (run.approval) initStore.dismiss(run.cwd);
    requested.clear();
    notices.clear();
    setPrompts([]);
  },
};

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The prompt to show: the oldest one the user has not closed. */
export function useApprovalPrompt(): ApprovalPrompt | undefined {
  return useSyncExternalStore(subscribe, () => prompts.find((p) => !p.hidden));
}

/** What the last choice for `cwd` led to, until the next start. */
export function useApprovalNotice(cwd: string): string | undefined {
  return useSyncExternalStore(subscribe, () => notices.get(cwd));
}

/** Re-read this row's init-status whenever the flow settles for `cwd`. */
export function useStatusRefetch(cwd: string, refetch: (() => void) | undefined): void {
  useEffect(() => {
    if (!refetch) return;
    const rows = statusRefetches.get(cwd) ?? new Set();
    statusRefetches.set(cwd, rows.add(refetch));
    return () => {
      rows.delete(refetch);
      if (rows.size === 0) statusRefetches.delete(cwd);
    };
  }, [cwd, refetch]);
}
