# pipeline-trust-routes.ts — index

`registerPipelineTrustRoutes(fastify, {networkGuard, registry, admission, log?})`: REST face of `PipelineTrustRegistry`. Narrow port `PipelineTrustRoutePort` = `create|get|status|nativePending|markNativeResult` only; routes never reach `approve`/`deny`.

## Routes
- `POST /api/pipeline-trust/requests` (operate, local proof via global guard). Reads ONLY `{cwd, commandsHash?, trustFile}`; other fields ignored, never echoed. Admit `cwd` (`admitRouteCwd`) → `registry.create({origin:"http"})`. Answer `{success, id, state, created}`.
- `GET /api/pipeline-trust/requests/:id` (observe). Answers only `{state}`; 404 `not_found`.
- `GET /api/pipeline-trust/status?cwd=` (operate). Admitted; bounded resolve; fail-closed git; no config command runs. Answer top-level `{hasConfig, valid, trusted, projectRoot, mainRoot}`.
- `GET /api/pipeline-trust/native/pending` (operate) → `{requests:[{id, projectRoot, mainRoot, commandsHash, lines, createdAt, expiresAt}]}`.
- `POST /api/pipeline-trust/requests/:id/native-result` `{result:"trusted"|"denied"}` (operate). Never writes trust.
- Both native routes: in-handler verified local proof (`credentialVerdict().kind === "proof"`) from loopback peer, no forwarding headers (`pi-trust-query-routes.ts` precedent). Else 403 `local_proof_required`.

## Contracts
- Refusal body `{success:false, code, error:code, lines?, retryAfterMs?}`; HTTP status from `HTTP_STATUS` (total over `PipelineTrustCode`). `rate_limited` → 429 + `Retry-After`; `config_invalid` carries `lines`; `git_unavailable` → 503.
- Admission: `indeterminate` or throw → shared 503 `cwd-admission-unavailable`; refuse → 403 `cwd_not_admitted`; token released in `finally`.
- POST bodies capped 8 KiB. `cwd` absolute, no NUL, ≤ 4096.
- Logs `[pipeline-trust] route-refused route=<name> reason=<code>`; never requester text.
- Tiers in `shared/src/route-tiers.ts`; family `pipeline-trust` → `access` in `identity/http-road-classification.ts`; denylisted from MCP (`/api/pipeline-trust/`).

See change: dashboard-grant-pipeline-trust.
