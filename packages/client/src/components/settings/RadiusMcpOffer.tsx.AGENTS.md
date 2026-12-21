# RadiusMcpOffer.tsx — index

Post-sign-in "Configure Radius MCP?" inline offer (`InlineMessage`, info). Exports `RadiusMcpOffer`, `fetchRadiusMcpOffer()` (GET `/api/provider-auth/radius/mcp` → `{name,path}` or null), `radiusMcpErrorMessage(body)` (known `provider_auth.radius_mcp_*` codes → i18n, else server `error`). Accept = one POST; decline = no request. See change: add-radius-provider-login.

`onDone({reloaded, deferred})`: `deferred` read from the POST body (0 when absent). See change: fix-reload-during-run.
