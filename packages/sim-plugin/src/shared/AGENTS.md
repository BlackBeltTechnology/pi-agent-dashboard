# DOX — packages/sim-plugin/src/shared

| File | Purpose |
|------|---------|
| `types.ts` | `/api/sim/*` wire types: `SimProblemsResponse` (problems, pending/withheld queues, summary, observer), `SimProblemDetail` + `SimAttempt` + `SimPrediction` (`localEvidence`, counts, `autoResult`), `SimDraft`, `SimObserverStatus`, configs. See change: add-self-improvement-memory. `group`/`state`/`checked`/`total`/`result`, `needsYou`, `hiddenReason` (no `name` when screened), `withheldKind`, `recordedHere`, `contentHash`, `SimAgent` per prediction. See change: redesign-sim-page-and-agent-checks. |
