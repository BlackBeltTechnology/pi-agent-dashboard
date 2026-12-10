# OAuthFlowView.tsx — index

Generic OAuth flow body extracted from `SignInPane`: authUrl link, device code + countdown (`useDeviceCodeRemaining`), `manual_code`/`text` paste field, `select` options, Cancel; one-answer-per-step latch. Props `UiOAuthFlowViewProps` `{flow,onSendInput,onCancel}`; renders only while `phase` starting/waiting. Registered as `ui:oauth-flow`; test ids `dialog-flow-waiting`, `dialog-input-field`, `dialog-input-submit`, `dialog-cancel`. See change: expose-plugin-credential-and-oauth-seams. Copy via `copyText` (non-secure LAN origin safe). See change: add-lan-knock-pairing. Provider `authUrl` / `verificationUri` render via `SafeLink`; the open button uses `openExternalUrl`. See change: harden-client-sinks.

`secret` pending → `type=password autocomplete=off` input. Renders `status.authInstructions` as plain text and `status.links` via `SafeLink`. See change: settings-fixes-r2 (D17).
