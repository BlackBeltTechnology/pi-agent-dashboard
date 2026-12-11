# OAuthFlowView.tsx — index

Generic OAuth flow body extracted from `SignInPane`: authUrl link, device code + countdown (`useDeviceCodeRemaining`), `manual_code`/`text` paste field, `select` options, Cancel; one-answer-per-step latch. Props `UiOAuthFlowViewProps` `{flow,onSendInput,onCancel}`; renders only while `phase` starting/waiting. Registered as `ui:oauth-flow`; test ids `dialog-flow-waiting`, `dialog-input-field`, `dialog-input-submit`, `dialog-cancel`. See change: expose-plugin-credential-and-oauth-seams. Copy via `copyText` (non-secure LAN origin safe). See change: add-lan-knock-pairing. Provider `authUrl` / `verificationUri` render via `SafeLink`; the open button uses `openExternalUrl`. See change: harden-client-sinks.

`secret` pending → `type=password autocomplete=off` input. Renders `status.authInstructions` as plain text and `status.links` via `SafeLink`. See change: settings-fixes-r2 (D17).

D6/D7: a question (`text`/`secret`/`manual_code`/`select`) shows field/options + Continue (`providers.flowInputContinue`, disabled when empty unless `pending.optional`) + Cancel side by side, no spinner. Waiting states (authUrl w/o prompt, device_code, progress `message`, starting) → ONE `dialog-flow-status` line with spinner; `messageKind:"info"` message shows without spinner; absent kind = progress. Optional text prompt shows hint "Optional. Leave empty to skip." and posts `""`. Root `dialog-flow-waiting` + `dialog-input-*`/`dialog-cancel`/`dialog-option-*`/`dialog-flow-links` ids kept. See change: package-provider-setup.

Review: device_code shows progress message in the single status line; authUrl+info message → no spinner line; `dialog-flow-info` is role=status aria-live=polite. See change: package-provider-setup (review)
