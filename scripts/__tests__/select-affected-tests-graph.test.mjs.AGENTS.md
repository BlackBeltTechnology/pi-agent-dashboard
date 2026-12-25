# __tests__/select-affected-tests-graph.test.mjs — index

First vitest-Node-API test: builds the REAL index in a child process. `monaco-setup.ts` is a leaf error while `SettingsPanel.test.tsx` still reaches `SettingsPanel.tsx` (X1); `keeper.test.ts` phase `real-process`; `check-conventions.test.mjs` names `openspec`; setupFiles/globalSetup are global inputs (2.5); build < 60 s (P1). See change: speed-up-ci-affected-tests.

E26 (enforce-plugin-boundary-in-ci): real data + real index — `docs/architecture.md` diff selects none of the 4 boundary wrappers; `packages/server/src/server.ts` selects all 4.

E6/E7 (pool-satellite-ci-jobs): every `pytest-*.test.ts` wrapper has in-repo deps (never always-run); a music-production `.py` diff selects only the music wrapper; a `redact.ts` diff selects `footage-redaction.test.ts` through the import graph (port-skill-scripts-to-typescript); a docs diff selects none.
