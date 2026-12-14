# DOX — packages/client/src/lib/pipeline-trust

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `pipeline-trust-api.ts` | `fetchPipelineTrustStatus(cwd, signal?)` → `GET /api/pipeline-trust/status?cwd=` as `PipelineTrustStatus {hasConfig, valid, trusted, projectRoot, mainRoot}`, or `null` on refusal / unknown shape. `PIPELINE_TRUST_GRANT_COMMAND` = `openspec-pipeline trust --grant`. See change: dashboard-grant-pipeline-trust. |
| `pipeline-trust-store.ts` | Open-request queue + refusals + approved tick. `PipelineTrustStore` (`subscribe`, `getSnapshot`, `connect(onMessage, send)`, `apply`, `answer(id, decision, phrase)` — deny leaves queue, approve waits for the server; `dismiss(id)` local only; `open(cwd)` → `pipeline_trust_open` + `clientRequestId`; `clear()` on socket close). `pipeline_trust_state` removes the id, `approved` bumps `approvedTick`; `pipeline_trust_reply` ok removes, refused stores the code (per id / per `clientRequestId`). App singleton `pipelineTrustStore`, wired eagerly in `App.tsx` (lazy host reads it). Uses `randomUuid` (secure-context safe). See change: dashboard-grant-pipeline-trust. |
