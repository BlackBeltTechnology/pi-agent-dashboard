/**
 * **Ask session** state + button, split from `FlowQuestionBlock` so the eager
 * session-card bar (`SessionFlowActions`) does not pull the Question block into
 * the index chunk. See change: adopt-flow-parent-mailbox (D5).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiCheck, mdiSend } from "@mdi/js";
import { Icon } from "@mdi/react";
import { createContext, type ReactNode, useContext } from "react";
import { type AskView, useAskSession } from "./ask-session-store.js";

/** Ask session state + action shared by every block / header of one session. */
export interface AskSessionApi {
  view: (questionId: string) => AskView;
  ask: (questionIds: readonly string[]) => void;
  unsent: (questionIds: readonly string[]) => string[];
}

const AskSessionContext = createContext<AskSessionApi | null>(null);

/** Provide one Ask session store binding for `sessionId` to the subtree.
 *  `openIds`: every open question of the session's runs (prunes the rest). */
export function AskSessionProvider({
  sessionId,
  openIds,
  children,
}: {
  sessionId: string | undefined;
  openIds: readonly string[];
  children?: ReactNode;
}) {
  const api = useAskSession(sessionId, openIds);
  return <AskSessionContext.Provider value={api}>{children}</AskSessionContext.Provider>;
}

export function useAskSessionApi(): AskSessionApi | null {
  return useContext(AskSessionContext);
}

/** **Ask session** / **Sent** button. `size="line"` for headers and the badge. */
export function AskSessionButton({
  view,
  onAsk,
  size = "card",
  testId,
}: {
  view: AskView | null;
  onAsk: () => void;
  size?: "card" | "line";
  testId?: string;
}) {
  const t = useT();
  const pad = size === "card" ? "min-h-6 px-2 py-0.5 text-[11px]" : "px-1.5 py-0.5 text-[11px]";
  if (view?.sent) {
    return (
      <button
        type="button"
        disabled
        data-testid={testId}
        className={`${pad} rounded inline-flex items-center gap-1 border border-[var(--tint-purple-border)] text-[var(--accent-purple-text)] flex-shrink-0`}
        title={t("askSessionSentTitle", undefined, "pi-flows posted this question into the session")}
      >
        <Icon path={mdiCheck} size={0.5} /> {t("askSessionSent", undefined, "Sent")}
      </button>
    );
  }
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={!view || view.disabled}
      onClick={(e) => {
        e.stopPropagation();
        onAsk();
      }}
      className={`${pad} focus-ring rounded inline-flex items-center gap-1 border tint-action-purple font-medium flex-shrink-0 disabled:opacity-50 disabled:cursor-not-allowed`}
      title={t("askSessionTitle", undefined, "Send this question to the session's model (follow-up prompt)")}
    >
      <Icon path={mdiSend} size={0.5} /> {t("askSession", undefined, "Ask session")}
    </button>
  );
}
