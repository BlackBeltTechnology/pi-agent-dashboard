# review-rows.spec.ts — index

Playwright spec. Notification-center "To review" rows. Selectors: `pill-review`, `question-pill`, `question-panel`, `review-row-<sessionId>`.
- F10: faux session B finishes `[[faux:plain-text]]` (REST prompt) while page 1 views session A; second context lists `review-row-<B>`; page 1 opens B's card; row disappears ≤5 s.
- X3: B ends with `[[faux:model-error]]` (assistant `stopReason:"error"`); a fresh context that never opened B shows "Crashed" on its row.
Needs the docker harness (`docker/test-up.sh`; `PW_E2E_USE_RUNNING=1`). See change: add-review-rows-to-question-stack.
