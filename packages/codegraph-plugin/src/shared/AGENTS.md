# DOX — packages/codegraph-plugin/src/shared

Files in this directory. One row per file. See change: add-codegraph-code-plane.

| File | Purpose |
|------|---------|
| `codegraph-plugin-types.ts` | Wire types. Two scopes: HOST-global `CodegraphBinaryState` (`available` ± path/rung/version/installHint/rejected), `CodegraphInstallResponse`; PER-WORKTREE `CodegraphStatus` (`index`, `indexError`, `indexing`, `jobStatus`, `lastError`), `CodegraphIndexSummary`, `CodegraphJobAck`. Rungs: `override\|path\|npm-prefix` (no bundled rung). Errors = lowercase machine codes. |
