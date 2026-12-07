/**
 * Open-PR dialog: editable title/body with an explicit "Suggest with AI" prefill
 * (never auto-submits, never auto-fires). Submit goes through the unchanged
 * `POST /api/git/worktree/pr` via `runWorktreeOpenPr`. A failed/unavailable
 * suggestion leaves manual entry fully usable.
 *
 * See change: add-ai-pr-description.
 */

import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import { useEffect, useRef, useState } from "react";
import { suggestPrText } from "../../lib/git/git-api.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { runWorktreeOpenPr, type WorktreeToast } from "./worktree-runners.js";

interface Props {
  cwd: string;
  onClose: () => void;
  /** Outcome of the create attempt (the caller surfaces it as a toast). */
  onResult?: (toast: WorktreeToast | null) => void;
}

export function PrDialog({ cwd, onClose, onResult }: Props) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const [suggestUnavailable, setSuggestUnavailable] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<WorktreeToast | null>(null);
  // The operator may type while a suggestion is pending: only fill fields that are still empty.
  const typed = useRef({ title: false, body: false });
  // Ignore async completions after this dialog instance was dismissed.
  const mounted = useRef(true);
  useEffect(() => () => { mounted.current = false; }, []);

  const onSuggest = async () => {
    setSuggesting(true);
    setSuggestUnavailable(false);
    const res = await suggestPrText({ cwd });
    if (!mounted.current) return;
    setSuggesting(false);
    if (!res.available) { setSuggestUnavailable(true); return; }
    if (!typed.current.title) setTitle(res.title);
    if (!typed.current.body) setBody(res.body);
  };

  const onSubmit = async () => {
    setSubmitting(true);
    setError(null);
    const toast = await runWorktreeOpenPr(cwd, { title: title.trim(), body: body.trim() });
    if (!mounted.current) { onResult?.(toast); return; } // dismissed meanwhile: still surface the outcome, touch no state
    setSubmitting(false);
    if (toast?.level === "error") { setError(toast); return; } // keep the draft so the operator can retry
    onResult?.(toast);
    onClose();
  };

  return (
    <Dialog open onClose={onClose} title={i18nT("worktree.prDialogTitle", undefined, "Open pull request")} size="lg" testId="pr-dialog">
      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <label htmlFor="pr-title" className="text-[11px] text-[var(--text-muted)]">{i18nT("worktree.prTitleLabel", undefined, "Title")}</label>
          <button
            type="button"
            data-testid="pr-ai-suggest"
            className="text-[11px] text-[var(--accent-blue-text)] hover:underline disabled:opacity-50"
            onClick={onSuggest}
            disabled={suggesting || submitting}
          >
            {suggesting ? i18nT("worktree.prSuggesting", undefined, "Suggesting…") : i18nT("worktree.prSuggestAi", undefined, "Suggest with AI")}
          </button>
        </div>
        <input
          id="pr-title"
          type="text"
          data-testid="pr-title"
          value={title}
          onChange={(e) => { typed.current.title = true; setTitle(e.target.value); }}
          placeholder={i18nT("worktree.prTitlePlaceholder", undefined, "Defaults to the latest commit subject")}
          maxLength={200}
          className="w-full px-2 py-1 text-xs rounded bg-[var(--bg-tertiary)] border border-[var(--border-subtle)]"
        />
        <label htmlFor="pr-body" className="text-[11px] text-[var(--text-muted)]">{i18nT("worktree.prBodyLabel", undefined, "Description")}</label>
        <textarea
          id="pr-body"
          data-testid="pr-body"
          value={body}
          onChange={(e) => { typed.current.body = true; setBody(e.target.value); }}
          rows={8}
          className="w-full px-2 py-1 text-xs rounded bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] resize-y"
        />
        {suggestUnavailable && (
          <p role="status" className="text-[10px] text-[var(--text-muted)]" data-testid="pr-suggest-unavailable">
            {i18nT("worktree.prSuggestUnavailable", undefined, "AI suggestion unavailable — enter the title and description manually.")}
          </p>
        )}
        {error && (
          <div role="alert" className="text-xs text-[var(--severity-error-fg)] space-y-1" data-testid="pr-error">
            <div>{error.text}</div>
            {error.stderr && (
              <details>
                <summary className="cursor-pointer text-[var(--text-muted)]">{i18nT("terminal.showStderr", undefined, "Show stderr")}</summary>
                <pre className="mt-1 text-[10px] bg-[var(--bg-tertiary)] p-2 rounded whitespace-pre-wrap">{error.stderr}</pre>
              </details>
            )}
          </div>
        )}
      </div>
      <Dialog.Footer>
        <Dialog.Cancel onClick={onClose} testId="pr-cancel" />
        <Dialog.Action onClick={onSubmit} disabled={submitting} testId="pr-submit">
          {submitting ? i18nT("worktree.prOpening", undefined, "Opening…") : i18nT("worktree.openPr", undefined, "Open PR")}
        </Dialog.Action>
      </Dialog.Footer>
    </Dialog>
  );
}
