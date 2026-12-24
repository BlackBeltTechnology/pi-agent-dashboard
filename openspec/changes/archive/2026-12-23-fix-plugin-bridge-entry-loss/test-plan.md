# Test Plan — fix-plugin-bridge-entry-loss

| id | requirement | level | disposition | input | trigger | expected observable |
|----|-------------|-------|-------------|-------|---------|---------------------|
| E1 | Plugin bridges survive; missing file removed | L1 | automated | existing bridge file, missing bridge file, npm entry | `registerBridgeExtension` | npm entry and existing bridge kept, missing one removed, extension added |
| E2 | Install writes from current settings | L1 | automated | real pi package manager, cached by a listing; entry added on disk afterwards | install a local package | both entries in `packages[]` |
| E3 | Move writes from current settings | L1 | automated | as E2 | move a package from project to global | both entries in `packages[]` |
