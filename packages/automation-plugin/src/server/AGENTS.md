# DOX — packages/automation-plugin/src/server

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `action-registry.ts` | Extensible automation action registry. `ActionRegistry` register/get/has/ids/descriptorsForCwd. → see `action-registry.ts.AGENTS.md` |
| `automation-schema.ts` | `parseAutomationYaml(text, knownKinds)`. Validates on/action/model/mode/sandbox/concurrency/visibility. → see `automation-schema.ts.AGENTS.md` |
| `automation-watcher.ts` | `createAutomationWatcher`. fs.watch `<scopeBase>/.pi/automation/` recursive, 300ms debounce, filter… → see `automation-watcher.ts.AGENTS.md` |
| `automation-writer.ts` | `writeAutomation` writes automation.yaml (+prompt.md for prompt action). → see `automation-writer.ts.AGENTS.md` |
| `cron.ts` | Thin re-export of ../shared/cron.js (parseCron, nextFire, isValidCron). See change: add-automation-plugin. See change: redesign-automation-editor-and-board. |
| `engine.ts` | Wires registry+scheduler+runner+scanner+watcher+run-store+model-resolver. → see `engine.ts.AGENTS.md` |
| `folder-scope-contributions.ts` | Folder-scope contribution axis (mirrors `collectActionRegistry`). → see `folder-scope-contributions.ts.AGENTS.md` |
| `folder-work-source.ts` | `createFolderWorkSource({dir, visibilityTimeoutMs?, now?})` → `WorkSource<string>`. → see `folder-work-source.ts.AGENTS.md` |
| `index.ts` | registerPlugin. Mounts REST routes synchronously; defers engine init via queueMicrotask (avoids blocking boot… → see `index.ts.AGENTS.md` |
| `model-resolver.ts` | `resolveModel(model, {readRoles, defaultModel})`. `@role` → providers.json#roles; bare id passthrough;… → see `model-resolver.ts.AGENTS.md` |
| `resolve-children.ts` | Pure fan-out resolution. `resolveChildren(automation, bound) → {specs: ChildSpec[]; truncated}` expands… → see `resolve-children.ts.AGENTS.md` |
| `role-usage.ts` | `automationRoleUsage(discovered)` → entries for automations whose `model` is a role ref (feeds `registerUsage`). See change: add-role-aware-model-refs. |
| `routes.ts` | Mounts `/api/plugins/automation/{list,runs,result,create}` + DELETE. → see `routes.ts.AGENTS.md` |
| `run-store.ts` | Run records under `runs/<runId>/{result.md,run.json}`. `startRun`, `finishRun` (auto-archive empty, prune… → see `run-store.ts.AGENTS.md` |
| `stop-outcome.ts` | Honest-outcome helpers shared by engine live-stop + orphan pipeline (dependency-free). → see `stop-outcome.ts.AGENTS.md` |
| `stop-run.ts` | `createStopPipeline(deps)` → one Stop pipeline behind REST `/stop` + `plugin_action stop` (caller pre-admits… → see `stop-run.ts.AGENTS.md` |
| `runner.ts` | Concurrency state machine. `fire` applies skip (drop) \| queue (defer) \| parallel. `completeRun` drains queue. Delegates start to injected startRun. See change: add-automation-plugin. |
| `scanner.ts` | `scanAutomations({repoRoot,homeDir,scanFolder,scanGlobal}, knownKinds)`. → see `scanner.ts.AGENTS.md` |
| `schedule-batch-trigger.ts` | `scheduleBatchTrigger` (`kind: schedule.batch`) TriggerType. → see `schedule-batch-trigger.ts.AGENTS.md` |
| `schedule-trigger.ts` | `schedule` TriggerType. `parse` validates cron; `arm` self-reschedules per nextFire. Restart catch-up skip (next fire forward). See change: add-automation-plugin. |
| `scheduler.ts` | `createScheduler`. `armAll`/`rearmOne` dispose+arm valid automations via registry. → see `scheduler.ts.AGENTS.md` |
| `trigger-registry.ts` | `TriggerType` interface (kind/parse/arm→Disposable) + `TriggerRegistry`. → see `trigger-registry.ts.AGENTS.md` |
| `work-source-registry.ts` | `WorkSourceRegistry` — register/get/has/ids keyed by source id, mirroring `trigger-registry.ts`. Holds STABLE lease-stateful source instances. See change: automation-work-source-fanout. |
