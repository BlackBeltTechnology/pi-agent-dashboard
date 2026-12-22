## MODIFIED Requirements

### Requirement: Worktree init endpoint

The server SHALL expose `POST /api/git/worktree/init` (localhost-only) running the declared hook for a checkout. Request body carries `cwd` and optional `requestId` for progress streaming. The endpoint SHALL NOT record trust: trust is recorded only over WebSocket (`worktree-init-hook`).

The endpoint SHALL:
1. Validate `cwd`. When `confirmHash` is present with any value, respond 400 `{ success: false, code: "confirm_over_ws" }` before hook lookup, recording and running nothing. Then `readInitHook(repoRoot)`. When no hook → `{ success: true, data: { ran: false, skippedReason: "no_hook" } }`.
2. Compute `hash(hook)`.
3. When `repoRoot + hash` is not trusted, respond `{ success: false, code: "init_untrusted", data: { hook, hash } }` WITHOUT executing.
4. When trusted, run the hook (script or detached agent), invalidate the gate cache for the checkout, stream `worktree_init_progress` to the requesting browser (when `requestId` + registry present), and respond with the run result.

Stable codes: `confirm_over_ws`, `init_untrusted`, `init_failed`, `no_hook`.

#### Scenario: Untrusted run returns confirm payload

- **WHEN** `POST /api/git/worktree/init` is called for an untrusted hook without `confirmHash`
- **THEN** the hook SHALL NOT execute
- **AND** the response SHALL be `{ success: false, code: "init_untrusted", data: { hook, hash } }`

#### Scenario: Confirm over HTTP is refused

- **WHEN** the request for a valid `cwd` includes `confirmHash`, whether it equals the current hook hash, differs from it, or is empty or `null`
- **THEN** the response SHALL be 400 with code `confirm_over_ws`
- **AND** no trust SHALL be recorded and no hook SHALL run, even when the hook is already trusted

#### Scenario: Confirm then run

- **GIVEN** the hook was trusted through `worktree_init_confirm`
- **WHEN** the endpoint is called without `confirmHash`
- **THEN** it SHALL execute the hook and respond with the run result

#### Scenario: Script hook success

- **WHEN** a trusted `script` hook exits `0`
- **THEN** the response SHALL be `{ success: true, data: { ran: true, durationMs } }`
- **AND** the gate cache for the checkout SHALL be invalidated

#### Scenario: Script hook failure surfaces stderr

- **WHEN** a trusted `script` hook exits non-zero
- **THEN** the response SHALL be `{ success: false, code: "init_failed", stderr }`

#### Scenario: No hook declared

- **WHEN** `init` is requested for a checkout whose repo declares no `worktreeInit`
- **THEN** the response SHALL be `{ success: true, data: { ran: false, skippedReason: "no_hook" } }`

#### Scenario: Localhost-only

- **WHEN** the request originates from a non-loopback address not in the trusted bypass set
- **THEN** the response SHALL be the standard auth-block envelope
