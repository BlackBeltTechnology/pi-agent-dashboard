# Proposal

## Why

`POST /api/git/worktree/init` records worktree-init trust for any `networkGuard` caller that echoes `confirmHash` (`packages/server/src/routes/git-routes.ts:602-665`). There is no prompt-capability check, so an agent can approve its own hook trust. An HTTP header gate would break the cross-origin shell and zrok, because the client attaches `X-Pi-Grant-Channel` only to same-origin `/api/*` (`packages/client/src/lib/access-grants/grant-channel.ts:56-62`). Split out of `dashboard-grant-pipeline-trust` (doubt-review cycle 2) to keep that change focused.

## What Changes

- Confirm moves to a WebSocket message `worktree_init_confirm { cwd, hash, scope, piTrust, requestId }`. The gateway accepts it only from a socket that holds a live capability and is operate-tier, the same gate as `provision_response`. The server answers with `worktree_init_confirm_result { requestId, ok, code? }`, so the client starts the HTTP run only after the trust is recorded.
- The WS handler admits `cwd` (`admitRouteCwd`), resolves `resolveConfigRoot`, validates `scope` exactly as today (`bad_request` with no coercion), and keeps the pi-trust-mirror wiring: `mirror.grant(..., { strict: true })` with `trust_not_recorded`, and `live.setChoice` for session scope.
- `POST /api/git/worktree/init` with a present `confirmHash` answers 400 `confirm_over_ws` before hook lookup and records nothing. **BREAKING** for HTTP confirm callers.
- `init_untrusted` keeps carrying `{ hook, hash }`.
- Client: `WorktreeInitButton.tsx` and `lib/git/git-api.ts` `runWorktreeInit` confirm over WS. Update `tests/e2e/pi-trust-mirror.spec.ts`, which seeds trust through HTTP `confirmHash`.

## Capabilities

### New Capabilities

### Modified Capabilities

- `worktree-init-hook`: "First-use trust (TOFU) gates hook execution".
- `git-operations-api`: "Worktree init endpoint".

## Discipline Skills

- `security-hardening`: closes an agent self-approval path.
- `doubt-driven-review`: the breaking HTTP contract change.

## Impact

- `packages/server` (`routes/git-routes.ts`, `pairing/browser-gateway.ts`), `packages/shared` (`browser-protocol.ts`, `ws-message-tiers.ts`), `packages/client` (`WorktreeInitButton.tsx`, `lib/git/git-api.ts`), `tests/e2e/pi-trust-mirror.spec.ts`.
- Docs: packages/docs-site/src/content/docs/git/worktree-dialogs.mdx (only if the confirm wording changes; otherwise none)

Status: stub. Draft the specs, design and tasks with `/plan-proposal worktree-init-confirm-over-ws`.
