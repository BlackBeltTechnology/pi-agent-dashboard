# Design

## Context

See `proposal.md` — Why. Both `packages/server/src/session/session-discovery.ts:24-79` (`readSessionHeader`) and `packages/server/src/session/session-scanner.ts:578-614` (`readJsonlHeaderSync`) duplicate the same `readFileSync(filePath, "utf-8")` + `.split("\n")` loop that breaks on `header && firstMessage`. In `session-discovery.ts` (folder pin, startup discovery, first register) this is the only file read per transcript; in `session-scanner.ts:524-527`, `extractSessionStats(sessionFile)` still reads uncached files once for token/model stats, so chunking `readJsonlHeaderSync` cuts cold-start full reads on uncached files from 2× to 1× and cuts discovery reads from full-file to 64 KB.

## Goals / Non-Goals

**Goals:**
- Deduplicate `session-discovery.ts` and `session-scanner.ts` onto one exported `readJsonlHeaderSync` helper in `packages/server/src/session/jsonl-header-reader.ts`.
- Read at most 64 KB in the common case, with O(N) newline scanning, UTF-8 boundary safety (`StringDecoder("utf8")` + `.end()`), and guaranteed `closeSync(fd)` in `finally`.
- Preserve exact `condenseForFirstMessage(…, 200)` and `session_info` behavior.

**Non-Goals:**
- Streaming/rewriting `extractSessionStats` (`packages/server/src/session/session-stats-reader.ts`) — separate scope because stats require scanning to EOF.
- Changing `.meta.json` sidecar schema or making `scanAllSessions` async.

## Decisions

1. **Extract `packages/server/src/session/jsonl-header-reader.ts` exporting `readJsonlHeaderSync`**
   - Rationale: Eliminates the duplicate implementation across `session-discovery.ts` and `session-scanner.ts` and provides a clean, directly unit-testable module boundary without exposing a private symbol from `session-scanner.ts`.

2. **64 KB chunk loop + `StringDecoder("utf8")` + O(N) `indexOf("\n")` scanning**
   - Rationale: On each `readSync(fd, buf, 0, chunkSize, null)`, decode `buf.subarray(0, bytesRead)` via `decoder.write(...)`, scan only the new `chunk` string with `indexOf("\n")`, prepend any `leftover` fragment to the first completed line, and append the tail after the last `\n` to `leftover` (or array of fragments joined on `\n` completion). This avoids O(N²) rescanning on >64 KB single lines and calls `decoder.end()` at EOF before processing any trailing non-newline-terminated line.

## Risks / Trade-offs

- [Risk] `session-discovery.ts` and `session-scanner.ts` might have a subtle difference in returned fields (e.g. `session-discovery.ts` checks `entry.timestamp` or `condenseForFirstMessage` options) → Mitigation: diff `session-discovery.ts:24-79` and `session-scanner.ts:578-614` line by line in Task 1.1 and preserve any caller-specific field in the shared return type.
- [Risk] Leaked file descriptor on exception → Mitigation: `let fd: number | null = null; try { fd = openSync(...); ... } finally { if (fd !== null) closeSync(fd); }`.

## Migration Plan

Internal server refactor in `packages/server/src/session/`. Rollback is reverting the commit and restarting the server (`restart-server.ts`).

## Benchmark

Synthetic ~5.2 MB `.jsonl` (header + first user message in the first bytes, 5200 filler lines), mean of 200 warm-cache runs: old `readFileSync` + `split("\n")` ≈ 1.53 ms/call (reads the full 5.2 MB); new `readJsonlHeaderSync` ≈ 0.02 ms/call (one 64 KB `readSync`, ≤65 536 bytes — asserted by test S1). Cold-disk / many-file scans widen the gap further, since I/O drops from full-file to one chunk.
