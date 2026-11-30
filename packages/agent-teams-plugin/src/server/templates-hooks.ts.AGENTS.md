# templates-hooks.ts — index

Composition root: `registerTemplatesHooks(deps)` runs `REGISTRARS` in order (templates, agents, hooks, hook-trust, plans, start, spawn-resolve); `TemplatesHooksDeps`, `LeadSpawner`, `PluginCounters` (`createPluginCounters`). See change: add-agent-teams-templates-hooks.

Also: `TemplatesHooksHost.listActiveSessions?` (resident-session check of the OpenSpec launcher; absent ⇒ check skipped with a note). See change: add-agent-teams-openspec.
