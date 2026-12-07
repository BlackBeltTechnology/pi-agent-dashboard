# git-scope.test.ts — index

Git scope parity, fusion, default (E36): single git scope text+`details` equal `kb_search` (condensed+json, `untrusted:true`, `outcomes {git:ok}`); `[docs,git]` fused: `[docs]`/`[git]` marks, `details.untrusted`, footer last, json `scope`/`untrusted`; no scope → no git hit, `gitSearch` spy never called, `kind` ignored. Task 9.9. See change: context-manager-kernel.
