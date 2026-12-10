# DOX — packages/server/src/welcome

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `__tests__/shot-refresh.test.ts` | Stub-runner tests: argv contract, ok / no-driver / crash / timeout / runaway output / busy / runner-missing / not-installed, allowlisted env, atomic reset (shipped restored, none shipped removes). See change: add-welcome-tutorial. |
| `__tests__/welcome-seed.test.ts` | Boot copy (first/upgrade/same-version noop/user shots kept unless shot-manifest version changed/atomic replace/failed copy keeps old/missing shipped noop) + first-party trust tier. Explicit tmp dirs only. See change: add-welcome-tutorial. |
| `shot-refresh.ts` | Runtime screenshot refresh + reset. `refreshWelcomeShots({lang,port})` runs the SHIPPED `welcome/capture/run.mjs --runtime --json` as a child process (via shared `platform/exec.js` `spawn`; allowlisted env, 5 min timeout, 256 KB output cap, single-flight) writing `~/.pi/dashboard/welcome/shots`; structured results (`no-driver`, `busy`, `runner-missing`, `timeout`, `failed`), never throws. `resetWelcomeShots()` swaps in the shipped `shots/` (tmp + rename; none shipped → removes). Types in `shared/welcome-shots.ts`. See change: add-welcome-tutorial. |
| `welcome-seed.ts` | Welcome tutorial boot copy + trust. `syncWelcome({shippedDir,targetDir})` copies shipped dir → `~/.pi/dashboard/welcome` when `version.json` differs (tmp sibling + rename, leftovers swept, never throws). Shipped dir = `packages/server/welcome/` (`resolveShippedWelcomeDir`); absent → silent `skipped`. `syncShippedWelcome` = boot entry. `isWelcomeDir(cwd)` (realpath). `isFirstPartyWelcome(cwd)` = welcome dir AND every non-`shots/` shipped file byte-identical (stat-signature cached). `readWelcomeVersion`. See change: add-welcome-tutorial. `swapIn` exported (reset reuses it). |
