# DOX — packages/server/src/welcome

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `__tests__/welcome-seed.test.ts` | Boot copy (first/upgrade/same-version noop/shots replaced on every upgrade/atomic replace/failed copy keeps old/missing shipped noop) + first-party trust tier. Explicit tmp dirs only. See change: add-welcome-tutorial. |
| `welcome-seed.ts` | Welcome tutorial boot copy + trust. `syncWelcome({shippedDir,targetDir})` copies shipped dir → `~/.pi/dashboard/welcome` when `version.json` differs (tmp sibling + rename, leftovers swept, never throws). Shipped dir = `packages/server/welcome/` (`resolveShippedWelcomeDir`); absent → silent `skipped`. `syncShippedWelcome` = boot entry. `isWelcomeDir(cwd)` (realpath). `isFirstPartyWelcome(cwd)` = welcome dir AND every non-`shots/` shipped file byte-identical (stat-signature cached). `readWelcomeVersion`. See change: add-welcome-tutorial. `shots/` replaced with the rest on upgrade (no runtime refresh, nothing to preserve). |
