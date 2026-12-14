# pipeline-trust-registry.ts — index

`PipelineTrustRegistry`: memory-only registry of openspec-pipeline trust requests. Transport-free. Deps injected: ladder readers, `readmit`, trust core (default `@blackbelt-technology/pi-dashboard-openspec-pipeline/trust-core.js`), `realpath`, `electronInstance`, `bootParentAlive`, `log`, clock = `Date.now` (fake timers).

## API
- `create({origin:"http"|"ws", canonCwd, suppliedHash?, trustFile?})` async → `{ok,created,request}` | `{ok:false,code,lines?,retryAfterMs?}`. Caller admits cwd, passes `canonCwd`. Order: ladder → `other_trust_file` (HTTP requires `trustFile`) → bounded resolve (`no_config`|`config_invalid`+lines) → `findMainRootAsync` (`git_unavailable`) → `hash_mismatch` → `already_trusted` → same key = same id → slots (`slots_full`) → HTTP rate (`rate_limited`) → supersede older same-`projectRoot` → create.
- `get(id)`, `pendingSnapshot()` (payload, `nativeOnly` live), `approve(id, phrase, "ws")` async, `deny(id, via)`, `nativeOnly()`, `nativePending()`, `markNativeResult(id,"trusted"|"denied")`, `status(canonCwd)`, `onChange(listener)`, `checkEligibility(origin)`, `recordDroppedResponse()`, `stats()`, `dispose()`.
- Helper `pipelineTrustPhrase(hash)` = `trust <hash8>`. Constants `PIPELINE_TRUST_*`.

## Contracts
- Keys `projectRoot+commandsHash`; new hash for same `projectRoot` supersedes. HTTP pool 2 slots + 3 creates / 10 min / `projectRoot`; human (WS) pool 2 slots, no rate limit. TTL 10 min; terminal kept 10 min.
- Ladder: kill switch → prompting toggle (HTTP only) → host gate `enforce` → approver (operator socket count > 0 or `nativeOnly()`).
- `approve` D3 order: pending (`not_found`|`expired`|`not_pending`) → ladder → `native_only` → exact phrase → `readmit` (`cwd_not_admitted`) → re-resolve + same `mainRoot` (`hash_mismatch`|`git_unavailable`) → `recordTrust` (`write_failed` keeps pending). One approve in flight per id. First terminal transition wins.
- `nativeOnly` = `PI_DASHBOARD_ELECTRON_INSTANCE` set AND `computeBootParentAlive()`.
- Observer: one unref'd 2 s interval, only while pending; expires stale requests, moves trusted hashes to `approved` (D6).
- `markNativeResult` and the observer never write trust. Payloads carry server-derived fields only.
- Logs `[pipeline-trust] created|settled|refused …reason=`.

See change: dashboard-grant-pipeline-trust.
