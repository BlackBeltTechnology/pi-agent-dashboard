# Proposal

## Why

The dashboard server does avoidable work: repeated log output, repeated disk reads, and whole-transcript parses on the main thread. Its `slow turn` warnings also give no way to tell why a turn was slow.

Measured on one machine, read-only. Counts come from `server.log` (since 2026-08-03); timings come from standalone replicas of the code's reads on the same data:

| Area | Measured | Kind of cost |
|---|---|---|
| Automation refresh | Runs every ~15.5 s under session activity. Scan file reads over 15 scope bases: 0.15 ms median, 1.8 ms first run (YAML parse excluded). Its "armed" lines are ~25% of `server.log` lines. | Log volume only |
| Automation orphan reaper | 201 parent + 201 child `run.json` files re-read every 60 s. One pass over the 201 parents: 302 ms wall, async. Remote server: 404 `run.json` (reported). | Disk I/O load, **not** main-thread CPU |
| Transcript lookup routes | Parse of a 171 MB transcript: 259 ms, +176 MB heap. 70 MB: 191 ms. | Main-thread block, on user action |
| `openspec-poll` slow turns | 393 `tickOpen` (median 324 ms, max 14.1 s), 97 `dirPollPre` (median 549 ms, max 7.0 s). | Main thread; **cause unknown** |

## What Changes

- Automation scheduler logs only when the armed set changes. Scanning and re-arming stay as they are.
- The periodic orphan sweep stops re-reading run records already seen as finished.
- `GET /api/session-change/:sessionId/:toolCallId` and `GET /api/sessions/:sessionId/entry/:entryId` parse the transcript in the existing session-load worker, one lookup at a time.
- The `openspec-poll` slow-turn warning reports thread CPU time and per-step time, so the cause can be profiled before any fix.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `automation-trigger-registry`: scheduler logging reports only changes.
- `automation-run-lifecycle`: periodic orphan sweeps skip settled run records.
- `custom-entry-rendering`: the entry payload lookup runs off the main event loop.
- `session-diff-extraction`: the on-demand full-payload lookup runs off the main event loop.
- `server-openspec-polling`: the slow-turn warning carries CPU time and step times.

## Impact

- Code: `packages/automation-plugin/src/server/{scheduler,engine,run-store}.ts`; `packages/server/src/{routes/session-routes.ts,session/session-load-worker.ts,directory-service.ts}`.
- No API, data-format, config, or dependency change.
- Docs: none - internal server performance and logging; no UI, setting, or CLI change.

## Success Measures

- Per item: repeated arming lines gone; a steady-state sweep reads no settled `run.json`; lookups do not parse on the main thread.
- `/api/health` `eventLoopSpikes` and `slow turn` warnings are recorded before and after as a guard. They are **not** expected to drop materially: none of the first three items was shown to cause them.

## Non-Goals

- Gating the rescan or re-arm on change. The scan's file reads cost 0.15 ms, and the periodic re-arm repairs file watches and timers.
- Fork-from-message parsing (one-off user action that writes a file).
- Session stats extraction: boot scan runs before listen; the runtime path reads only transcripts without a sidecar (1 of 4582 locally).
- Fixing the slow turns. This change only attributes them.
- The remote server's ~1.44 GB heap exhaustion. Its cause is unknown.

## Discipline Skills

- `performance-optimization`: large-data parse path and disk-read budget.
- `systematic-debugging`, `node-inspect-debugger`: attribute the slow turns before fixing.
- `security-hardening`: lookup routes take untrusted ids; the owner gate and id check stay ahead of worker dispatch.
- `review-code`: before commit.
