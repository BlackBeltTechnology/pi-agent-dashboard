## Context

Same shape as `update-pi-core-1-8-adopt-apis` (archived 2026-12-05). The delta is smaller: every mirrored trust, shell and MCP file is byte-identical, and the vendored compaction code is unchanged.

## Goals / Non-Goals

Goals: one coherent `1.10.0` pin; `google-ai-ultra` labelled correctly; settings schema in parity.

Non-goals: pi 1.11.0; dashboard UI for model labels or pending namespaces; changes to the model proxy.

## Decisions

### D1 - Floor equals pin
`minimum` and `recommended` both become `1.10.0`, as in earlier bumps and by the user's choice. Alternative: keep the minimum at 1.8.0. Rejected: CI tests one pi version, so the older floor would be unverified.

### D2 - Hint table, not flow detection
Add `google-ai-ultra: "auth_code"` to `FLOW_TYPE_HINT`. In the client the hint only picks the Add-provider subtitle: `device_code` shows "Sign in with a device code" (`packages/client/src/components/settings/ProviderAddDialog.tsx:205`), which would be wrong here. The dialog body follows the live prompts, not the hint. pi exposes no flow-type field to derive it from.

### D3 - Keep an info message across a `manual_code` prompt
The login emits `auth_url`, `info` with a link, then `manual_code`, back to back. The adapter keeps the URL and links but clears the message on every prompt (`packages/server/src/auth/provider-auth-adapter.ts:433-435`). It will skip the clear when the current message is `info` and the prompt is `manual_code`, and clear that message when the prompt settles (answered, aborted, cancelled) or the flow ends. A marker on the flow, reset by every later `notify` message, tells a kept notice from a newer message, so equal text is not confused. So a second `manual_code` prompt starts clean, and the browser step after the prompt shows its waiting line again. A `manual_code` prompt waits next to a browser sign-in, so the notice still applies; a later `progress` message replaces it. `OAuthFlowView.tsx` already renders an info message beside a prompt, and `toFlowStatus` scrubs package-flow messages at read time, so neither changes. Scrubbing keeps its present limits (raw values only; plugin-owned flows are not scrubbed); an info message was already readable until the next prompt.

Alternatives: never clear `info` (rejected: a stale notice would sit above unrelated questions in package logins); special-case the provider id (rejected: the adapter is generic).

### D4 - Leave `InternalAuthStorage` alone
It returns only the key for built-in providers (`packages/server/src/model-proxy/internal-auth-storage.ts:144`). `getStreamSimpleFn` drops the caller's `apiKey` before calling the runtime (`packages/server/src/model-proxy/registry-singleton.ts:391-396`), and pi's `ModelRuntime` merges the provider's headers itself. A test proves it for a header-only provider.

### D5 - No client code change
The provider list, picker, flow dialog and edit dialog work from the server's rows. Their few per-provider branches (`anthropic`, `radius`, `github-copilot`) do not concern this provider. `google-ai-ultra` is not in pi-ai's `builtinProviders()`; pi's `ModelRuntime` adds it with pi's own Google client (`dist/core/model-runtime.js:91`). Probing `ModelRuntime.create()` on 1.10.0 lists it with `isSubscription: true`. Client tests pin the picker row and the dialog.

### D6 - Sign-in-only providers get no unconfigured API-key row
Each registry entry gains `apiKeyLogin`, true when pi's provider defines `auth.apiKey`. On pi 1.10.0 it is false for exactly `openai-codex` and `google-ai-ultra` (probed on `ModelRuntime.getProviders()`). `_buildAuthStatus` skips the catalogue row when the entry has `apiKeyLogin: false` and the row would be unconfigured. "Unconfigured" is the existing `rowConfigured` value, so a stored key, ambient evidence or any non-stored catalogue source keeps the row, and an unusable key saved earlier can still be removed. With no registry entry (registry unavailable) the present rule applies: the server cannot tell which providers are sign-in-only, and no sign-in works then anyway. No protocol or client change.

Alternative: a new `providers_list` field from the bridge. Rejected: older bridges would not send it, and the server's runtime already knows.

### D7 - Govern `pi-agent-core`
It gets a workspace override and an entry in `GOVERNED_PI_PACKAGES`, so its peer, devDependency and override are checked like the other three. The install smoke test checks its installed copies too.

## Risks / Trade-offs

- Google ends the sign-in after 7 days. The row shows the access token's expiry (about an hour, then "expired" until pi next renews it), not that limit, because the credential does not carry it. After 7 days the refresh fails with pi's sign-in-again error, and the user signs in again. A dedicated hint is out of scope.

- The Google sign-in cannot run in CI. A real sign-in is a manual check and needs an AI Ultra plan.
- `1.10` is the first two-digit minor. The shared `compareVersions` is numeric; the skew tests add `1.9.1` against `1.10.0` to pin it.

## Migration Plan

Land pins, lockfile, code and tests in one commit. Rollback is a revert plus `pnpm install`; sign out of `google-ai-ultra`, and publish a new release if the raised peers were already released.
