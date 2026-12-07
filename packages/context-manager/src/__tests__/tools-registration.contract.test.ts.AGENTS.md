# tools-registration.contract.test.ts — index

Tool registration (E4) on the real AgentSession: `active` registers + activates both tools; `disabled` (project file off) and `refused` (on-disk `context-mode` package via `extensionPaths`) neither register nor activate, no trace in requests or transcript. Task 3.4. See change: context-manager-kernel.
