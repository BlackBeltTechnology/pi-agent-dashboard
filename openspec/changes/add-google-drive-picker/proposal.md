## Why

Built-in Google accounts get Drive only at level "files" (`drive.file`): the agent sees files the user picked in Google's file picker or files it created. The picker is not wired. `gdrive_pick` raises a plain `input` prompt (`packages/google-plugin/src/bridge/tools/gdrive.ts:247`), so the session shows a free-text box nobody can answer and the resolved prompt shows raw JSON; `answerPickerPrompt` (`packages/google-plugin/src/client/picker.ts:24`) has no caller and no `PickerHost`; no Picker API key exists. Split out of `ship-google-builtin-app` (doubt-review cycle 1) so the built-in clients can ship without it.

## What Changes

- New `prompt-renderer` dashboard slot: a plugin renders its own interactive prompts, keyed by `_pluginMeta.kind`, own-plugin only, fallback to the built-in renderer.
- google-plugin picker card for `kind: "drive-picker"`: "Choose files in Google Drive" / Decline; resolved: a readable summary of the picked files; unavailable: the reason.
- `PickerHost` loading Google's picker with the shipped Picker API key, a leased token and the app id.
- `PICKER_API_KEY` constant next to `BUILT_IN` (null until the GCP key exists).
- **CSP decision (user, 2026-12-15):** add `https://apis.google.com` (and the origins the picker needs) to the dashboard-wide CSP `script-src` / `connect-src` and the Trusted Types script-URL allow-list — not an isolated page.
- Mockup: openspec/changes/add-google-drive-picker/mockups/2026-12-15-google-drive-picker (in this change; frames 2-3 of the accepted ship-google-builtin-app mock, open: needs Locate + stack/resolved frames)

## Open findings carried from ship-google-builtin-app doubt-review (cycle 1) — resolve in design

1. CSP + Trusted Types block `apis.google.com` (`packages/server/src/auth/csp.ts`, `packages/client/src/lib/security/trusted-types.ts` `isAllowedScriptUrl`, specs `baseline-content-security-policy` "no other script source", `client-trusted-types`); `scripts/check-client-sinks.mjs` scans plugin clients. Needs MODIFIED deltas; order against `enforce-strict-csp-default`.
2. `/picker-token` (`packages/google-plugin/src/server/routes.ts:202`) hands browser JS the account's full-grant token (incl. Gmail); archived add-google-connect D9 preferred a `drive.file`-only token.
3. Prompts render on three surfaces: `ChatView.tsx` (`InteractiveUiCard`), `MultiAskPanel.tsx` (pending free-floating prompts — `gdrive_pick` has no `toolCallId`), `QuestionDialog.tsx` (Pending Question Stack; `QuestionRecord`/`QuestionDetail` in `packages/shared/src/question-types.ts` drop `metadata.plugin`). Resolved prompts must render via the claim too.
4. Fallback vs "never a free-text input": plugin disabled / not loaded / crash → built-in `InputRenderer`. Decide which rule wins; `interactive-ui-dialogs` "Input renderer" needs a MODIFIED delta.
5. Unavailable lifecycle: no key / not built-in / remote tab → the tool waits 5 min (`PICKER_TIMEOUT_MS`); `answerPickerPrompt` turns a `show()` throw into `{ files: [] }`; Decline = `{ files: [] }`; a remote tab auto-answering races the local tab (first response wins). Decide server-side pre-check vs card behaviour.
6. `routes.ts:208` rejects `builtin-remote` accounts for the picker even in a local browser.
7. `PickerBuilder.setAppId(<project number>)` is required for `drive.file` access to picked files (unverified external behaviour).
8. Key referrers must cover every loopback the server treats as local (`::1`, `127.0.0.0/8`; `packages/google-plugin/src/shared/local.ts`) and use path wildcards.
9. Slot plumbing: `slot-props.ts` (`_AssertAllSlotsCovered`), `manifest-types.ts`, runtime `slot-registry.ts`, `manifest-validator.ts`, vite-plugin registry emit; add custom-entry-renderer-style scenarios (non-empty key, cross-plugin collision, `SlotPredicateInput` `never`).
10. Spoofing: `_pluginMeta.pluginId` is set by the bridge caller; another extension could forge it.
11. `ship-google-builtin-app` D7 makes `gdrive_pick` fail fast, refuses `/picker-token`, relabels the "files" level "Files the agent creates" and drops the `gdrive_pick` hint from `LEVEL_NOTE`; this change reverts those and its `google-drive-tools` delta must start from that change's "Drive file picking" text.
12. `site/privacy.html` §6 says tokens are "never sent to the browser UI"; a browser-side picker token contradicts it (policy + disclosure update, `DISCLOSURE_VERSION` bump).

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `google-drive-tools`: picking uses the shipped key and a plugin picker card instead of a free-text prompt.
- `dashboard-shell-slots`: new `prompt-renderer` slot.
- `ask-user-tool`: `InputRenderer` yields to a plugin `prompt-renderer` claim.

## Impact

- `packages/google-plugin/src/{client,server,shared,bridge}`, `packages/shared/src/dashboard-plugin/*`, `packages/dashboard-plugin-runtime/src/*`, `packages/client/src/components/{chat,questions,interactive-renderers}`, `packages/server/src/auth/csp.ts`, `packages/client/src/lib/security/trusted-types.ts`.
- Docs: packages/docs-site/src/content/docs/tools/connected-apps.mdx (picking Drive files; final page list decided when this change is planned)
- Blocked by `ship-google-builtin-app` (needs a shipped built-in local client for an end-to-end pick).

## Discipline Skills

- `security-hardening` — third-party script in the dashboard origin (CSP/TT relaxation), browser-side OAuth token, prompt spoofing.
- `doubt-driven-review` — CSP relaxation is hard to reverse once plugins depend on it.
- `observability-instrumentation` — picker failures (`picker_unavailable` reasons) logged.
