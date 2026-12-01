# automation-writer.ts — index

`writeAutomation` writes automation.yaml (+prompt.md for prompt action). Gains intent "create"\|"update"; create rejects existing-name collision; update requires existing + overwrites. `isValidAutomationName` rejects traversal + `runs`. `deleteAutomation`. See change: add-automation-plugin. See change: redesign-automation-editor-and-board. Serializes the `actions:` fan-out form + per-entry `count`; single `action:` prompt normalization guards the now-optional `config.action`. See change: add-automation-concurrent-spawn.
