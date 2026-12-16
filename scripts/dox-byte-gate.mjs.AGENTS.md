# dox-byte-gate.mjs — index

AGENTS.md byte-cap gate for `ship-it` step 4.4. Filters `kb dox lint --json` to `kind:"over-threshold"` + `arm:"bytes"` and recomputes nothing — `packages/kb/src/dox.ts` owns `AGENTS_BYTE_CAP`. Must filter: raw `kb dox lint` exits 1 on any of 7 issue kinds and the tree carries 57 non-gating issues, so wiring it directly could never land green. Exports `byteArmIssues`. Fix a breach with `split-large-agents.mjs --write`. See change: wire-local-review-gate.
Reads the report via exported `captureStdout(cmd)` (stdout → temp FILE, not a pipe): `kb` exits before a >64 KB piped report flushes, which truncated the JSON (`could not parse`). Test: `__tests__/dox-byte-gate.test.mjs` (>64 KB + exit 1). See change: bound-client-session-memory.
