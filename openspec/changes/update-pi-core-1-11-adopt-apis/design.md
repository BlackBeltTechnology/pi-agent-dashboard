## Context

Same shape as `update-pi-core-1-8-adopt-apis` (archived 2026-12-05). The delta is smaller: every mirrored trust and MCP file is byte-identical, and the vendored compaction code is unchanged. The exception is pi's tool path rules, rewritten in 1.11.0 (D8).

## Goals / Non-Goals

Goals: one coherent `1.11.0` pin; `google-ai-ultra` labelled correctly; settings schema in parity; no guard judges a different file than pi opens.

Non-goals: dashboard UI for model labels or pending namespaces; changes to the model proxy; image and decision models in `models.json`.

## Decisions

### D1 - Floor equals pin
`minimum` and `recommended` both become `1.11.0`, as in earlier bumps and by the user's choice. Alternative: keep the minimum at 1.8.0. Rejected: CI tests one pi version, so the older floor would be unverified.

### D2 - Hint table, not flow detection
Add `google-ai-ultra: "auth_code"` to `FLOW_TYPE_HINT`. In the client the hint only picks the Add-provider subtitle: `device_code` shows "Sign in with a device code" (`packages/client/src/components/settings/ProviderAddDialog.tsx:205`), which would be wrong here. The dialog body follows the live prompts, not the hint. pi exposes no flow-type field to derive it from.

### D3 - Keep an info message across a `manual_code` prompt
The login emits `auth_url`, `info` with a link, then `manual_code`, back to back. The adapter keeps the URL and links but clears the message on every prompt (`packages/server/src/auth/provider-auth-adapter.ts:433-435`). It will skip the clear when the current message is `info` and the prompt is `manual_code`, and clear that message when the prompt settles (answered, aborted, cancelled) or the flow ends. A marker on the flow, reset by every later `notify` message, tells a kept notice from a newer message, so equal text is not confused. So a second `manual_code` prompt starts clean, and the browser step after the prompt shows its waiting line again. A `manual_code` prompt waits next to a browser sign-in, so the notice still applies; a later `progress` message replaces it. `OAuthFlowView.tsx` already renders an info message beside a prompt, and `toFlowStatus` scrubs package-flow messages at read time, so neither changes. Scrubbing keeps its present limits (raw values only; plugin-owned flows are not scrubbed); an info message was already readable until the next prompt.

Alternatives: never clear `info` (rejected: a stale notice would sit above unrelated questions in package logins); special-case the provider id (rejected: the adapter is generic).

### D4 - Leave `InternalAuthStorage` alone
It returns only the key for built-in providers (`packages/server/src/model-proxy/internal-auth-storage.ts:144`). `getStreamSimpleFn` drops the caller's `apiKey` before calling the runtime (`packages/server/src/model-proxy/registry-singleton.ts:391-396`), and pi's `ModelRuntime` merges the provider's headers itself. A test proves it for a header-only provider.

### D5 - No client code change for the sign-in
The provider list, picker, flow dialog and edit dialog work from the server's rows. Their few per-provider branches (`anthropic`, `radius`, `github-copilot`) do not concern this provider. `google-ai-ultra` is not in pi-ai's `builtinProviders()`; pi's `ModelRuntime` adds it with pi's own Google client (`dist/core/model-runtime.js:93`). Probing `ModelRuntime.create()` on 1.11.0 lists it with `isSubscription: true`. Client tests pin the picker row and the dialog.

### D6 - Sign-in-only providers get no unconfigured API-key row
Each registry entry gains `apiKeyLogin`, true when pi's provider defines `auth.apiKey`. On pi 1.11.0 it is false for exactly `openai-codex` and `google-ai-ultra` (probed on `ModelRuntime.getProviders()`). `_buildAuthStatus` skips the catalogue row when the entry has `apiKeyLogin: false` and the row would be unconfigured. "Unconfigured" is the existing `rowConfigured` value, so a stored key, ambient evidence or any non-stored catalogue source keeps the row, and an unusable key saved earlier can still be removed. With no registry entry (registry unavailable) the present rule applies: the server cannot tell which providers are sign-in-only, and no sign-in works then anyway. No protocol or client change.

Alternative: a new `providers_list` field from the bridge. Rejected: older bridges would not send it, and the server's runtime already knows.

### D7 - Govern `pi-agent-core`
It gets a workspace override and an entry in `GOVERNED_PI_PACKAGES`, so its peer, devDependency and override are checked like the other three. The install smoke test checks its installed copies too.

### D8 - Guards judge both path readings
`packages/shared/src/tool-path-resolve.ts` gains `resolveToolTargets(input, cwd, tool, env)`, returning the distinct paths a tool call may open:
- **pi 1.11.0:** the path as written for `write`; for `read`, `edit`, `ls`, `find` and `grep` the first of pi's `readCandidates` that `lstat` finds, else the path as written. A lookup error other than `ENOENT` stops there, as in pi, so that candidate is the one judged. `ResolveEnv` gets a three-way probe for this, because `lexists` reports every error as missing.
- **Older pi:** today's `resolveToolPath`, plus `resolveReadTarget` for `read`. `resolveToolPath` also replaces Unicode spaces in the working directory (`packages/shared/src/tool-path-resolve.ts:119`); pi never did (`resolvePath` in 1.8.0 `dist/utils/paths.js:124`), so that is removed. Without it every relative path in such a folder would prompt.

Every caller decides on each target and the stricter answer wins: `packages/extension/src/path-gate/decide.ts:116`, `packages/path-containment-guard/src/decide.ts:66`, `packages/extension/src/credential-guard.ts:234`, `packages/agent-teams-plugin/src/bridge/openspec-guard.ts:107`. Path gate: `packages/extension/src/path-gate/handler.ts` runs its existing flow once per distinct target, in order, and lets the call run only when all pass. The decision takes the tool name, because `edit` and `write` now resolve differently. The YOLO and recent-denial checks run for every target first, outside the per-session mutex as today, so a call that YOLO covers never queues. The targets that still need a prompt are then asked in ONE mutex slot, so no other call's prompt comes between them. One timer starts when the slot is taken and covers all prompts and confirmations; when it has run out, nothing more is asked and the call is blocked. Grants are read again between targets, and the in-root counter moves only when every target is in-root. Each pass keeps one canonical path, subject and suppression key, so grants, `Always allow`, YOLO, refusal reports and log lines work unchanged. Two prompts appear only when both readings lie outside.

Teammate guards (`packages/agent-teams-plugin/src/bridge/guard.ts:61`, `packages/team-plugin/src/extension/guard.ts:97`): the refusals stay as they are (the team guard refuses `~`, URL and NUL paths for every path tool; the agent-teams guard refuses them for a skill file), for both readings, and their other checks run on every target, protected segments included. The agent-teams skill check now looks at the real file behind each target, resolved against the session's working directory; a `~` or URL path whose real file is a `SKILL.md` stays refused, granted or not. Both registrations drop pi's `ctx` today (`packages/agent-teams-plugin/src/bridge/index.ts:430`, `inproc-child.ts:161`) and must pass it, or an in-process teammate is judged against the wrong directory. Today it looks at the given name first, so a link named `notes.md` or `file:///x/SKILL.m%64` passes; that gap exists before this change.

Most paths have one spelling, so both readings are equal and no extra file check runs. Names with `@`, an apostrophe, an accent, ` AM.`/` PM.` or a Unicode space add a few `lstat` calls; the 1 ms p95 budget is tested with them. A parity test compares the port with the installed pi's `dist/core/tools/path-utils.js`.

Alternatives: follow the running pi's version (rejected: the containment guard is a standalone package, and a wrong or missing version would fail open); drop the old reading (rejected: the floor is advisory, so older sessions still load the bridge and would open `/etc/hosts` for `@/etc/hosts`).

### D9 - Plain path from the composer
`selectFile` in `packages/client/src/components/chat/CommandInput.tsx` inserts a file's path without `@`, with `./` before a leading `!` or `@`. The second makes `@types/global.d.ts` work on every pi version, because an older pi would strip a bare `@`. In a `/view` command it keeps the `@`, which `parseViewCommand` (same file, line 53) requires, and adds no `./`. `extractAtQuery` (line 300) stops at the last `@`, so completion breaks inside folders such as `@types/`; it will look at the start of the token instead. pi drops the `@` for directories too, but its editor can reopen completion without it and the dashboard's cannot, so a directory keeps it.

## Risks / Trade-offs

- Google ends the sign-in after 7 days. The row shows the access token's expiry (about an hour, then "expired" until pi next renews it), not that limit, because the credential does not carry it. After 7 days the refresh fails with pi's sign-in-again error, and the user signs in again. A dedicated hint is out of scope.

- The Google sign-in cannot run in CI. A real sign-in is a manual check and needs an AI Ultra plan.
- Two-digit minors: the shared `compareVersions` is numeric; the skew tests add `1.9.1` against `1.11.0` to pin it.
- A guard checks before pi opens the file, so a file created in between can change which spelling pi picks. This window exists today.

## Migration Plan

Land pins, lockfile, code and tests in one commit. Rollback is a revert plus `pnpm install`; sign out of `google-ai-ultra`, and publish a new release if the raised peers were already released.
