# DOX — packages/client/src/lib/questions

Files in this directory. One row per source file. See change: add-pending-question-stack.

| File | Purpose |
|------|---------|
| `dialog-answer.ts` | `encodeDialogAnswer(result)` → answer string via shared `encodePromptAnswer`; strips `images` first (REST road is text-only; server rejects images). |
| `question-store.ts` | `QuestionStackStore` (external store, newest-first, `loaded` flag, notifies only on change), singleton `questionStore`, `setQuestions(rows)` (called by `useMessageHandler` on `questions_update`, full replacement), `useQuestionStack(store?)`. |
| `questions-api.ts` | `fetchQuestionDetail`, `answerQuestion({answer}\|{cancelled:true})`, `summarizeQuestion`. Never throws: `{ok:false,status,error,reason?}`. Uses `getApiBase()`. |
| `review-arrivals.ts` | `ReviewArrivalStore` (bounded `sessionId → unreadAt` pending map; `record`/`drop`/`reset`), singleton `reviewArrivals`, `useReviewArrivals(store?)`. Recorded by `useMessageHandler` `session_updated` for LOADED sessions only; `QuestionStack` rings once per `(id, unreadAt)` per mount. Reset on server switch (`App.tsx clearInMemoryState`). See change: add-review-rows-to-question-stack. |
| `review-entries.ts` | `deriveReviewEntries(sessions, {questionSessionIds, retrySessionIds})` → newest-first `ReviewEntry[]` (`sessionId`, `label` = `getSessionDisplayName`, `changeName?`, `reason` turn_end\|crash\|input, `at?` = `unreadAt`→`lastSettledAt`→`lastActivityAt`); explicit exclusion order (`isReviewCandidate`) (hidden/ended/read/working/retry/ask_user/tool/question row). See change: add-review-rows-to-question-stack. |
| `route-question.ts` | D10 routing. `decideQuestionRoute(row,session)` → `chat`\|`slot`\|`dialog` (visible = `filterSessions([s],false,false)`); `routeQuestion(row,{session,openSession,openDialog})`; polls (≤3 s) for `[data-pending-ask]`/`multi-ask-panel` (chat) or `[data-widget-bar-slot]` (slot), scrolls + focuses it. |
| `__tests__/` | `route-question.test.ts` (F1), `question-store.test.ts`, `dialog-answer.test.ts`, `review-entries.test.ts`. |
