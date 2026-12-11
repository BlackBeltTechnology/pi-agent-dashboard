# Proposal

## Why

Two session header readers currently load entire `.jsonl` transcript files synchronously via `readFileSync(filePath, "utf-8")` + `.split("\n")` even though they `break` as soon as the `session` header and first user message are found:

1. `readSessionHeader` in `packages/server/src/session/session-discovery.ts:24-79` — called at startup (`session-bootstrap.ts:31`), on folder pin, and on first session register for every `.jsonl` in a directory (never followed by `extractSessionStats`, so reading the full file is 100% wasted I/O and memory).
2. `readJsonlHeaderSync` in `packages/server/src/session/session-scanner.ts:578-614` — called during cold-start `scanAllSessions` on sessions without `.meta.json` (eliminates the first of two full-file reads; `extractSessionStats` at `:527` still scans the file once for token/model stats).

## What Changes

- Extract a single shared, exported helper `readJsonlHeaderSync(filePath, opts?)` (e.g. `packages/server/src/session/jsonl-header-reader.ts`) used by **both** `session-discovery.ts` and `session-scanner.ts`.
- Read `.jsonl` files incrementally in bounded 64 KB chunks (`openSync` / `readSync` / `closeSync` in `try`/`finally`) using `StringDecoder("utf8")` (with `decoder.end()` at EOF) and O(N) newline scanning (`chunk.indexOf("\n")`, never rescanning accumulated leftovers).
- Preserve exact existing extraction semantics, including `condenseForFirstMessage(…, 200)` (`skill-invocation-rendering` and `session-identity` contracts) and malformed-line tolerance.
- Add unit tests covering: large (>2 MB) transcripts stopping after the first 64 KB chunk (verified via injected/spied `readSync` byte count), lines >64 KB, multi-byte UTF-8 characters and `<skill>` envelopes spanning a 64 KB chunk boundary, final line without trailing newline, and missing/malformed files.
- Update `packages/server/src/session/AGENTS.md` rows for `jsonl-header-reader.ts`, `session-scanner.ts`, and `session-discovery.ts`.

## Capabilities

### New Capabilities
- `session-header-scanning`: shared bounded-chunk header and condensed first-message extraction from `.jsonl` transcripts used by both session discovery and cold-start scanning.

### Modified Capabilities
_(none)_

## Impact

- `packages/server/src/session/jsonl-header-reader.ts` (new shared helper)
- `packages/server/src/session/session-scanner.ts`
- `packages/server/src/session/session-discovery.ts`
- `packages/server/src/session/AGENTS.md`
- `packages/server/src/session/__tests__/jsonl-header-reader.test.ts` (new) and existing `packages/server/src/__tests__/session-discovery-skill-firstmessage.test.ts`
- Docs: none - internal server I/O optimization with no user-visible UI, API, settings, CLI, or workflow changes.

## Discipline Skills

- `performance-optimization`: benchmark `readJsonlHeaderSync` on a synthetic 5 MB `.jsonl` file (bytes read + wall time) before and after, verifying ≤64 KB read when header + first user message sit in the prefix.
- `review-code`: verify FD cleanup (`try`/`finally` `closeSync`), O(N) newline scanning, `decoder.end()` flush, and `condenseForFirstMessage` parity before commit.
