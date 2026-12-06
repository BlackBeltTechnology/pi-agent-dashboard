# DOX — packages/sim-extension/src/core/observe

Outcome observation (design D7). Never runs in a pi session. See change: add-self-improvement-memory.

| File | Purpose |
|------|---------|
| `cache.ts` | Signal cache `<agent>/sim/state/cache/sessions.json` (`version` 2, `files[path]` = `SessionSignals`), valid while size+mtime match. `readSignalCache`, `writeSignalCache`. VERSION 1→2: `OracleRun.ok` became `boolean \| null`. See change: add-session-step-table. |
| `oracle.ts` | `classifyOracleRun(command, ok, pattern, sessionCwd, insideProject)` → `no-match` / `ignored` / `run{ok}`. Splits `;` `&&` `\|\|` `\|`; drops env assignments + redirections; trailing `*` pattern allows args; ignores `;`/`\|\|` after, unpiped-fail without `set -o pipefail`, non-setup prefixes, failing run after `cd`, runs outside the project. |
| `recurrence.ts` | `windowCounts` (N finished sessions ended before / started after; spanning sessions in neither; finished = no entry for 1 h), `recurrenceResult` (pending until na ≥ N or 30 d; cb<2 / na=0 inconclusive; ca=0 fixed; ≤ half rate reduced; else missed), `pooledCounts` (global: projects with cb ≥ 1). |
| `run.ts` | `runObservation({agentDir, env, now, redo, windowN, signal, onProgress})` async: refresh cache (two passes for project `sessionDir`s; yields every 25 reads), group sessions by common dir (empty/vanished cwd dropped), write signature indexes, evaluate attempts of global + every seen toplevel store (dedupe by id). Recurrence frozen once resolved; oracle provisional (latest run wins) until 30 d; `redo` recomputes. Returns `{sessions, filesRead, attempts, changed, counts, durationMs}`. `Cancelled`. |
| `sessions.ts` | `sessionRoots(agent, env, toplevels)` (`<agent>/sessions`, `PI_CODING_AGENT_SESSION_DIR`, global + absolute project `sessionDir`), `listSessionFiles` (depth ≤ 3), `extractSignals(file)` via session-distiller readers: cwd, startedAt (file name), endedAt (last entry), `err:<tool>:<errorClass>` for every error result, bash oracle runs (`ok` = `isError` flag: true→false, false→true, absent→`null` = unknown, no outcome). See change: add-session-step-table. |
| `worker.mjs` | Worker-thread entry (`./observe-worker` export): registers shared native TS hooks, imports `run.ts`; posts `ready`/`load-failed`, `progress` (≥250 ms), then `result`/`error`/`cancelled`; `{kind:"cancel"}` aborts. |
