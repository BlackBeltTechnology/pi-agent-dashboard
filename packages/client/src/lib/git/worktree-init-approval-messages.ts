/** Why approving a setup script did not go through, in one plain sentence. See change: worktree-init-confirm-over-ws (D10). */
import { t as i18nT } from "../i18n/i18n.js";
import type { ConfirmFailureCode } from "./worktree-init-confirm.js";

export function approvalFailureSentence(code: ConfirmFailureCode): string {
  switch (code) {
    case "not_operator":
      return i18nT("worktree.approvalNotOperator", undefined, "This page can't approve scripts. Open the dashboard at its own address and try again.");
    case "confirm_timeout":
      return i18nT("worktree.approvalTimeout", undefined, "The dashboard didn't answer, so your approval may not be saved. Your account may not be allowed to approve scripts. Retry checks it.");
    case "connection_lost":
      return i18nT("worktree.approvalConnectionLost", undefined, "The connection dropped before the dashboard answered. The script did not run. Retry checks whether your approval was saved.");
    case "trust_not_recorded":
      return i18nT("worktree.approvalNotSaved", undefined, "The dashboard couldn't save your approval. The script did not run.");
    case "cwd_not_admitted":
      return i18nT("worktree.approvalUnknownFolder", undefined, "The dashboard doesn't know this folder. Pin it, then try again.");
    case "cwd_admission_unavailable":
      return i18nT("err.cwd_admission_unavailable", undefined, "This folder could not be checked right now. Try again in a moment.");
    case "no_hook":
      return i18nT("worktree.approvalNoScript", undefined, "This folder no longer has a setup script.");
    default:
      return i18nT("worktree.approvalFailed", undefined, "Something went wrong while approving the script.");
  }
}
