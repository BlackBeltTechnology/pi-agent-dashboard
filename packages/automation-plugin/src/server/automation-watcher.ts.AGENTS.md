# automation-watcher.ts — index

`createAutomationWatcher`. fs.watch `<scopeBase>/.pi/automation/` recursive, 300ms debounce, filter `<name>/automation.yaml\|prompt.md`. Cloned from openspec-change-watcher. See change: add-automation-plugin. Adds `attachedBases()` + exported `reconcileWatchers(watcher, wantBases)` — detach not-wanted / attach newly-wanted, no-op in steady state (replaces detachAll+re-attach-all churn on ~300 recursive FSEvents handles). See change: fix-automation-watcher-rearm-churn.
