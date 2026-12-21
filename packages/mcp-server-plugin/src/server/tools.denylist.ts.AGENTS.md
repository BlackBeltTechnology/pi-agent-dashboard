
Denylists `/api/paired-devices/rotate` (browser bearer rotation; bearer-only credential plumbing). See change: harden-auth-credentials.
Denies verbs `prompt_response` + `extension_ui_response` and route `/api/session/:id/extension-ui-response` (agent prompt answers stay human-in-the-loop; chat gateway answers via its chat-local tier). See change: close-security-map-high-findings.

`remove_steering_entry`, `clear_steering_entries` denylisted (UI-only). See change: bridge-owned-cancellable-steer.
- No flows/subagents entry; `isDenylisted` = static `DENYLIST` + workspace manifests' `mcpDenylist` + loaded plugins' registered entries (`allDenylistEntries`). See change: externalize-flows-and-subagents (phase 7).

## add-welcome-tutorial

- Denylist `/api/folder-home` and `/api/home/:dirId/*` (UI-only: home frame marker read + file fetch).
- Denylists `/api/package-providers/:id/registration` and `/api/package-providers/:id/credential`. See change: package-provider-setup.

P7: `request_roles` / `role_*` rows dropped (verbs deleted from core). See change: extract-roles-from-core (P7, D6).
