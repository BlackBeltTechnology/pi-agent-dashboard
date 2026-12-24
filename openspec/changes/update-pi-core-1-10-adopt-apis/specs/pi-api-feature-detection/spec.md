## ADDED Requirements

### Requirement: pi 1.9.0 to 1.10.0 changes SHALL be recorded as adopted, not consumed, or no-ops

The adoption record SHALL classify every pi 1.9.0, 1.9.1 and 1.10.0 change that reaches a dashboard surface as adopted, audited but not consumed, or a documented no-op, and SHALL give the reason for each. The scenarios below list the items.

#### Scenario: Adopted items are recorded
- **WHEN** the change is archived
- **THEN** the record SHALL name as adopted the floor raise to 1.10.0 (`pi-core-version-check`, `provider-auth-server`)
- **AND** the `google-ai-ultra` OAuth provider, derived from the runtime with an `auth_code` hint (`provider-auth-server`)
- **AND** an `info` message staying in the flow status beside a `manual_code` prompt, so Google's terms notice is shown (`provider-auth-server`)
- **AND** no unconfigured API-key row for a sign-in-only provider (`provider-auth-server`), and `pi-agent-core` joining the governed pins (`pi-core-version-check`)
- **AND** the `codemode.inlineBudget` default of `0` (was `3000`) in the settings schema

#### Scenario: Items audited but not consumed are recorded
- **WHEN** the change is archived
- **THEN** the record SHALL name `pi.registerPendingNamespace()` / `pi.getPendingNamespaces()`, `outputSchema` in `pi.getAllTools()`, model `label` / `rank` and OAuth `signedInLabel` as available with no dashboard caller
- **AND** the `google-interactions` API as not offered for custom endpoints and not vetted for tests against a custom Base URL

#### Scenario: Documented no-ops are recorded with reasons
- **WHEN** the change is archived
- **THEN** the record SHALL state that `reachesTools` of `codemode` returning no tools has no dashboard caller
- **AND** that the system prompt's new `model` section, and connected MCP servers moving from `mcp_servers` to a `codemode` section, need no change because dashboard code rewrites only its own, the `docs` and the `skills` sections, and the context breakdown lists every section by name
- **AND** that header-only OAuth (`google-ai-ultra`) works through the model proxy because the proxy drops its own key and pi's runtime resolves the provider's headers when it sends the request
- **AND** that `project-trust.js`, `trust-manager.js`, `utils/shell.js`, `core/mcp-servers.js`, `extensions/mcp/config.js`, `config.js` and `core/compaction/*.js` are byte-identical between 1.8.0 and 1.10.0, and `settings-manager.js` changed only by the `radiusIntroShown` accessors
- **AND** that a stored `radiusIntroShown` key shows only in the JSON tab
- **AND** that these changes reach the dashboard through existing paths or stay inside pi: project `autoload: false` entries over a global package no longer updated or reported as outdated, symlinked context and extension files loaded once, ranked fuzzy model matches, the new Radius default model, AI Ultra allowance errors classed as final, and the cache-statistics, HTML export, llama.cpp, TUI and MCP stdio shutdown fixes
