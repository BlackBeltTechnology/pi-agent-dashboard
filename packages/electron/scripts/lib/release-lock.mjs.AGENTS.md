# scripts/lib/release-lock.mjs — index

Plain-Node release-lock helpers: `parseReleaseLockArgs`, `readBundledWorkspaceDirs`/`readBundledWorkspaces`, `rebaseRuntimeLock` (D3 rules 1–6; first-party → workspace links, web/non-workspace plugins dropped, unmapped first-party / integrity-less / non-https third-party throw), `auditInstalledTree` (D4), `fetchPublishedLock` (D2, injectable deps). Dir watched by `bundle-watch-paths.mjs`. See change: pin-electron-bundle-dependency-tree.
