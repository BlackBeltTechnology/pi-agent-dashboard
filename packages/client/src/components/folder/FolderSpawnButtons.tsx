/**
 * Detached spawn tray for folder groups in the sidebar.
 *
 * Renders two spawn buttons in a Create tray positioned OUTSIDE the directory
 * card's bordered surface (a sibling below the card — see
 * `SessionList.renderGroup`):
 *   - `+ New Session` (`--tint-green-*`) — always rendered.
 *   - `+ New Worktree` (`--tint-orange-*`) — rendered only when `showWorktree` holds.
 *
 * A responsive grid: two columns when the worktree button shows, collapsing to
 * a single column at the mobile breakpoint. Props + `data-testid`s unchanged.
 *
 * See change: elevate-folder-spawn-buttons; redesign-directory-card (D3);
 * align-ui-with-theme-tokens (identity tints, D2).
 */

import { mdiPlus, mdiSourceBranchPlus } from "@mdi/js";
import { Icon } from "@mdi/react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { AgentSpawnPicker } from "../AgentSpawnPicker.js";

interface Props {
  /** The folder this tray spawns into (keys the remembered agent). */
  cwd?: string;
  /** Disables `+ New Session` while a session is being spawned in this folder. */
  spawningDisabled?: boolean;
  /**
   * Whether to render `+ New Worktree`. Caller computes
   * `isGitRepo && gitWorktreeEnabled && !!onSpawnWorktree`.
   */
  showWorktree: boolean;
  /**
   * `agent` = configured ACP agent id; absent → pi. `choice` = the folder's
   * effective model · thinking for a pi spawn (omitted when empty).
   * See change: add-spawn-model-choice.
   */
  onSpawnSession: (agent?: string, choice?: { model?: string; thinkingLevel?: string }) => void;
  onSpawnWorktree?: () => void;
}

export function FolderSpawnButtons({
  cwd = "",
  spawningDisabled,
  showWorktree,
  onSpawnSession,
  onSpawnWorktree,
}: Props) {
  return (
    <div data-card-part="folder-create" className={`grid grid-cols-1 gap-2 ${showWorktree ? "sm:grid-cols-2" : ""}`}>
      {/* Split button: agent choice (when ACP agents exist) + model · thinking chip.
          See changes: add-acp-session-driver (D16), add-spawn-model-choice (D7). */}
      <AgentSpawnPicker
        cwd={cwd}
        onSpawn={onSpawnSession}
        disabled={spawningDisabled}
        testId="folder-spawn-session-btn"
        className={`focus-ring w-full text-[13px] font-bold px-3 py-2.5 min-h-[44px] sm:min-h-0 rounded-xl border flex items-center justify-center gap-1.5 ${
          spawningDisabled
            ? "border-[var(--border-secondary)] text-[var(--text-secondary)] opacity-50 cursor-not-allowed"
            : "tint-action-green"
        }`}
        title={i18nT("session.newPiSession", undefined, "New pi session")}
      >
        <Icon path={mdiPlus} size={0.6} /> {i18nT("session.newSession2", undefined, "New Session")}
      </AgentSpawnPicker>

      {showWorktree && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onSpawnWorktree!(); }}
          data-testid="folder-spawn-worktree-btn"
          className="focus-ring w-full text-[13px] font-bold px-3 py-2.5 min-h-[44px] sm:min-h-0 rounded-xl border flex items-center justify-center gap-1.5 tint-action-orange"
          title={i18nT("git.newPiSessionInAGit", undefined, "New pi session in a git worktree")}
        >
          <Icon path={mdiSourceBranchPlus} size={0.6} /> {i18nT("worktree.newWorktree2", undefined, "New Worktree")}
        </button>
      )}
    </div>
  );
}
