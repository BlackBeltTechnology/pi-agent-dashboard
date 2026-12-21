# resources-api.ts — index

Fetch helpers for pi-resource activation (distinct from `packages-api`). Exports `toggleResource(args)` → POST `/api/resources/toggle`, returns `{ok,affectedSessions,status,error,trustRequired?,trustOptions?,implicitlyTrusted?}`; `submitResourceTrust(cwd, optionId)` → POST `/api/resources/trust`, returns `{ok,status,error}` — only the option id travels, the server re-derives the trust-store updates; `reloadResourceSessions(scope,cwd?)` → POST `/api/resources/reload`, returns `{ok,reloaded,...}`. Never throw on HTTP errors. Types `ResourceScope`/`ResourceType`/`ToggleResourceArgs`/`ResourceTrustOption`. See changes: folder-resource-activation-toggle, project-scope-disable-global-resources.
Toggle result carries `preselected`/`dashboardSource`. See change: mirror-dashboard-trust-to-pi.

`ReloadResourceSessionsResult.deferred` from `POST /api/resources/reload` data `{reloaded, deferred}`. See change: fix-reload-during-run.
