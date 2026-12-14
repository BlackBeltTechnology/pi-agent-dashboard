# plugin-activation-routes.ts — index

REST routes: `GET /api/plugins` (returns `PluginStatus[]` with `displayName`, `requirements`,… → see `plugin-activation-routes.ts.AGENTS.md` Flag/rollback read `getStoredStatus`; `GET /api/plugins` status carries the resolved `client` (with `sha256`). See change: decouple-plugins-from-core (task 6.7). `GET /api/plugins` rows carry validated manifest `searchEntries` when declared. See change: settings-hotfix.

- add-plugin-capability-routes: `onPluginsDisabled(listener)` → unsubscribe; `setPluginsEnabled` notifies listeners with the disabled ids (cascade included) on a disable, so the capability registry drops their prefixes without a restart.
