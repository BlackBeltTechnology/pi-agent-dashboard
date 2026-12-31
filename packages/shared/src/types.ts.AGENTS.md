# types.ts — index

Core dashboard shared type surface. Exports `DashboardSession`, `DashboardEvent`, `CommandInfo`,… → see `types.ts.AGENTS.md` Adds `OpenSpecData.hasOpenSpecSkills?: boolean` + `readiness?: OpenSpecReadiness` (`{state, reason?}`; 7-state precedence, reasons `missing-changes-dir|cli-failed|missing-skills|profile-stale`). Optional — undefined degrades clients to the legacy gate. See change: add-openspec-init-affordances. Adds `archived`, `archivedAt`, `restoredAt` to `DashboardSession`. See change: archive-sessions-lazy-load. Adds `DashboardSession.retainedTranscript?: "complete"\|"incomplete"\|"absent"` — how much of a REMOTE session's transcript this dashboard holds; absent for local sessions. Three values, not a boolean: an empty screen has two causes needing opposite responses. See change: serve-retained-remote-transcripts (task 2.2). `DashboardSession.pluginHidden?` — core-owned plugin hide intent. See change: fix-plugin-hidden-across-restart.

`OpenSpecChange.error?: {code, message}` (per-change CLI error from `status --all`; ≤500 chars one line / ≤64; `artifacts: []`). See change: use-openspec-status-all.

`OpenSpecData.workflowSchema?: OpenSpecWorkflowSchemaStatus` (`configured`, `generated: WorkflowSchemaGenerated`, `missing`, `unpinnedChanges`, `affectedChanges`, `projectSchemas` = project-authored schema dir names, excl. managed/staging/backup); successful-poll payloads only. `WorkflowSchemaGenerated` = `none|current|outdated|newer|incompatible|conflict|unmanaged`. See change: add-pi-spec-driven-schema.

`OpenSpecChange.dependencies?: ChangeDependencies` (`hasFile`, `blockedBy: DependencyEdge[]`, `blocks`, `related`, `overlaps`, `wave: number|null`, `issues: DependencyIssue[]`); `DependencyEdge {change, source declared|inferred-text|inferred-capability, reason?, state open|satisfied}`; `DependencyIssueCode`; `OpenSpecWorkflowSchemaStatus.undeclaredChanges?` (server fills it once the worker-safe status module lands). See change: add-openspec-change-dependencies.

`FlowInfo` removed (flows plugin owns `FlowCatalogEntry`). See change: flows-dock-chip-and-panel-actions.

`PidNamespace` interface `{platform, kind:"host"|"wsl", distro?, nsId?, hostId?}`; `DashboardSession.pidNamespace?: PidNamespace | null` — server-only (null = malformed report), never on the wire. See change: scope-pids-to-namespace.

`SteerEntryView{id,text,imageCount}`; `pendingQueues.steering: (SteerEntryView|string)[]`. See change: bridge-owned-cancellable-steer.

- `Architect*` types, `FlowRecentTool`, `FlowDetailEntry` removed (flows-plugin owns the last two). See change: externalize-flows-and-subagents (D8).

- `DashboardSession.capabilities?: {btw?:1}` — runtime copy of `session_register.capabilities`. See change: add-btw-side-thread.

**`CommandFeedbackData` (fix-reload-during-run):** `status` adds non-terminal `deferred`; `busy?: true` marks a bridge `/reload` error that pi refused as streaming/compacting (server re-queues). See change: fix-reload-during-run.

`hasOpenSpecSkills` doc: also `~/.agents/skills/`. See change: upgrade-openspec-cli-2.
