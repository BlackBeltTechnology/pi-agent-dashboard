# Proposal

## Why

`POST /api/git/worktree/init` records worktree-init trust for any `networkGuard` caller that echoes `confirmHash` (`packages/server/src/routes/git-routes.ts:628-706`). There is no prompt-capability check, so an agent can approve its own hook trust. An HTTP header gate would break the cross-origin shell and zrok, because the client attaches `X-Pi-Grant-Channel` only to same-origin `/api/*` (`packages/client/src/lib/access-grants/grant-channel.ts:60-67`). Split out of `dashboard-grant-pipeline-trust` (doubt-review cycle 2) to keep that change focused.

## What Changes

- New WebSocket message `worktree_init_confirm { cwd, hash, scope?, piTrust?, requestId }`. The server accepts it only from a socket that holds a live prompt capability and is operate-tier, the same gate as `provision_response`. It answers the asking socket with `worktree_init_confirm_result { requestId, ok, code? }`.
- The handler admits `cwd`, keeps today's strict `scope` rule (omitted means `project`, anything unknown is `bad_request`) and today's pi-trust-mirror behaviour. It records trust and never runs the hook.
- **BREAKING** `POST /api/git/worktree/init` with `confirmHash` present answers 400 `confirm_over_ws` and records nothing. This also closes the MCP tool `git_worktree_init`, which forwards its body to that route.
- **BREAKING** confirming needs operate tier; over HTTP it needed control. A control-tier user can still run a hook that is already trusted.
- The setup prompt confirms over WebSocket, then requests the run. A refused, lost or unanswered confirm shows as a retryable failure, and a confirm is never queued for a later connection.
- A refused approval reads "Script not approved", and an unanswered one "Approval not confirmed", each with one plain reason instead of "Init failed" and a raw code.
- Mockup: mockups/2026-12-22-setup-script-approval-refused (in this change)
- The setup prompt is rendered once for the whole app, so approving works from the compact folder chip. Today the banner collapses on the click and the prompt never opens.
- `init_untrusted` keeps carrying `{ hook, hash }`.
- `tests/e2e/pi-trust-mirror.spec.ts` seeds trust over WebSocket instead of HTTP. `tests/e2e/worktree-init-feedback.spec.ts` gets the prompt's current test ids; it still looks for removed ones.

## Capabilities

### New Capabilities

### Modified Capabilities

- `worktree-init-hook`: trust is recorded over an operator WebSocket only; the prompt runs the hook after the trust is recorded.
- `git-operations-api`: the worktree init endpoint refuses `confirmHash` and never records trust.
- `folder-action-banner`: a refused or unanswered approval has its own title and the shield glyph instead of "Init failed".

## Discipline Skills

- `security-hardening`: closes an agent self-approval path.
- `doubt-driven-review`: the breaking HTTP contract change.
- `observability-instrumentation`: one log line per confirm outcome.
- `review-code`: before commit.

## Impact

- `packages/shared`: `browser-protocol.ts`, `ws-message-tiers.ts`.
- `packages/server`: `routes/git-routes.ts`, new `git-worktree/worktree-init-confirm.ts`, `git-worktree/start-worktree-init.ts` (comment only), `server.ts`, `identity/ws-message-scope.ts`, `identity/ws-road-classification.ts`. `pairing/browser-gateway.ts` only classifies the result frame; its gate functions are reused as they are.
- `packages/client`: `components/worktree/WorktreeInitButton.tsx`, `components/worktree/WorktreeInitChip.tsx`, `components/worktree/WorktreeInitStack.tsx`, new `components/worktree/WorktreeInitPromptHost.tsx`, `components/folder/FolderActionBanner.tsx`, `lib/git/worktree-init-store.ts`, new `lib/git/worktree-init-approval.ts`, `lib/git/git-api.ts`, new `lib/git/worktree-init-confirm.ts`, `hooks/useWebSocket.ts`, `App.tsx`, i18n strings for the new failures.
- `packages/mcp-server-plugin`: `tools.denylist.ts`.
- `tests/e2e`: `pi-trust-mirror.spec.ts`, `worktree-init-feedback.spec.ts`.
- `docs/architecture.md` and `docs/security/` rows that describe the HTTP confirm.
- Docs: packages/docs-site/src/content/docs/git/worktree-dialogs.mdx (who can approve a setup script, and what to do when approval is refused)
