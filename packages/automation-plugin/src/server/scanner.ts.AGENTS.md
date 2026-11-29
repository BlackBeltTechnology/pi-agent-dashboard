# scanner.ts — index

`scanAutomations({repoRoot,homeDir,scanFolder,scanGlobal}, knownKinds)`. Dual-scope scan `.pi/automation/<name>/automation.yaml`. Scope tagging. Invalid isolated. Ignores `runs/`. See change: add-automation-plugin. scanScope/scanAutomations thread `knownActionIds` into parseAutomationYaml. See change: register-plugin-automation-events. Adds trailing `knownSourceIds` param threaded into parseAutomationYaml (validates `on.source`). See change: automation-work-source-fanout.
