# DOX — packages/codegraph-driver/src

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `driver.ts` | `createDriver(opts)` → `Driver`. resolve (cached 30s ok / 5s fail), presence, status, explore, init, sync, index, unlock, install, invalidate, writerBusy. Three-way result `ok`/`unavailable`/`error`; never throws. Writers go through `WriterQueue`; lock-held → one stale-lock recovery then retry. init on an interrupted index uses `index` (re-`init` refuses). See change: add-codegraph-code-plane. |
| `index.ts` | Barrel. Re-exports driver, resolveBinary, install, lock, query, spawn, status, types, WriterQueue. |
| `install.ts` | `installViaNpm({pin,prefix,packaged})`. `npm install -g @colbymchenry/codegraph@<pin>`; packaged Electron → user prefix `~/.pi/dashboard/codegraph`, never the signed bundle. Typed failures: npm-absent, prefix-not-writable (EACCES), binary-not-found-after-install (re-probe via ladder), install-failed. Never false success. |
| `lock.ts` | `inspectLock(cwd)` reads `.codegraph/codegraph.lock` (pid). none/live/stale; empty file <10s old = live (mid-acquire). `pidAlive` signal-0. Driver only calls `unlock` on stale. |
| `query.ts` | `validateQuery`: string, no NUL, non-empty, ≤`MAX_QUERY_LENGTH` (2000). Driver also puts `--` before the query. |
| `resolve-binary.ts` | `resolveBinary(opts)` ladder: CODEGRAPH_BIN → PATH → npm global prefix (read directly, + user prefix) → none+`INSTALL_HINT`. Every candidate passes bounded `version` probe; impostors skipped, listed in `rejected`. 4 rungs; NO bundled rung (Electron bundling struck, spike 6.1: ~300MB/arch). `CODEGRAPH_PIN`=1.6.7. |
| `spawn.ts` | `run(bin,args,opts)` argv-only spawn (`shell:false`). `spawnEnv` pins `CODEGRAPH_NO_DAEMON=1` + `CODEGRAPH_TELEMETRY=0`. Wall-clock timeout OR idle-liveness watch (output + `.codegraph/codegraph.db*` mtime) for init/index. Returns typed `RawOutcome`; never throws. |
| `status.ts` | `parseStatus(json)` → `IndexStatus`. `ready` = initialized && `index.state==='complete'` && !rebuildInProgress. Sole readiness truth; never `.codegraph/` existence. |
| `types.ts` | `ResolvedBinary`, `ResolveOutcome`, `DriverResult<T>` (ok/unavailable/error + `ErrorCode`), `IndexStatus`, `Presence`. |
| `writer-queue.ts` | `WriterQueue.run(cwd,kind,fn)`. One serial lane per cwd (lock is per project dir, so cwds run concurrently). Queued `sync`s coalesce. Lane dropped when idle; a failed job does not poison the lane. |
| `__tests__/dependency-guard.test.ts` | kb-independence guard over ALL THREE codegraph packages (no `pi-dashboard-kb*` import); driver also free of `@earendil-works/*`. Proves the guard bites. test-plan E18. |
| `__tests__/driver.test.ts` | Real-subprocess tests vs fake `codegraph`: `--`/option-injection, metachar inertness, query bounds, spawn env pin, failure taxonomy, timeout, init liveness, writer serialization/coalescing, stale-lock recovery, install failure reasons. POSIX only. |
| `__tests__/fake-codegraph.ts` | Test helper. `makeFake(dir,cfg)` writes a node-script `codegraph` driven by sidecar JSON (version, status, exits, sleeps, failUntilUnlocked, JSONL call log). `statusJson()` mirrors real CLI shape. |
| `__tests__/resolve-binary.test.ts` | Ladder precedence table, npm-prefix rung with empty PATH, impostor rejection, `presence()` uses full ladder, readiness from status not dir existence. test-plan E6–E10. |
