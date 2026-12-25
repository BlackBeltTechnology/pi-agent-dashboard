/**
 * Renders the setup-script prompt for the whole app, mounted (lazily) once per shell in `App.tsx`.
 * The flow behind it is `lib/git/worktree-init-approval.ts`. See change: worktree-init-confirm-over-ws (D9).
 */
import { initApproval, useApprovalPrompt } from "../../lib/git/worktree-init-approval.js";
import { approvalFailureSentence } from "../../lib/git/worktree-init-approval-messages.js";
import { WorktreeInitScriptPrompt } from "./WorktreeInitScriptPrompt.js";

export function WorktreeInitPromptHost() {
  const prompt = useApprovalPrompt();
  if (!prompt) return null;
  return (
    <WorktreeInitScriptPrompt
      key={prompt.id}
      cwd={prompt.cwd}
      hook={prompt.hook}
      sending={prompt.sending}
      onClose={() => initApproval.close(prompt.id)}
      onChoose={(choice, trust) => initApproval.choose(prompt.id, choice, trust, approvalFailureSentence)}
    />
  );
}
