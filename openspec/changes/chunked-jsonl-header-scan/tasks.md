# Tasks

## 1. Extract shared chunked `jsonl-header-reader.ts`
Blocked by: none

- [ ] 1.1 Diff `readSessionHeader` (`packages/server/src/session/session-discovery.ts:24-79`) and `readJsonlHeaderSync` (`packages/server/src/session/session-scanner.ts:578-614`) to verify exact field/behavior parity (including `condenseForFirstMessage(…, 200)` and any optional fields).
- [ ] 1.2 Create `packages/server/src/session/jsonl-header-reader.ts` exporting `readJsonlHeaderSync(filePath, opts?)` using 64 KB `openSync`/`readSync`/`closeSync` (in `try`/`finally`), `StringDecoder("utf8")` (+ `decoder.end()` at EOF), and O(N) `indexOf("\n")` line assembly.
- [ ] 1.3 Wire both `packages/server/src/session/session-scanner.ts` and `packages/server/src/session/session-discovery.ts` to call the shared `readJsonlHeaderSync`.

## 2. Unit tests, benchmark, and docs closeout
Blocked by: 1

- [ ] 2.1 Add `packages/server/src/session/__tests__/jsonl-header-reader.test.ts` (exemplar: `packages/server/src/__tests__/session-discovery-skill-firstmessage.test.ts`) testing prefix-only read on a 3 MB transcript (Triple: 3 MB `.jsonl` with header + first user message in first 2 KB · call `readJsonlHeaderSync` with spied `readSync`/`closeSync` · returns expected header with total bytes read ≤ 65536 and `closeSync` called once) (test-plan #S1).
- [ ] 2.2 Add boundary tests in `jsonl-header-reader.test.ts` for UTF-8 multi-byte character and `<skill>` envelope straddling a 64 KB boundary (exemplar: `packages/server/src/__tests__/session-discovery-skill-firstmessage.test.ts`; Triple: `.jsonl` with 4-byte UTF-8 and `<skill>` block crossing 64 KB · call `readJsonlHeaderSync` · zero U+FFFD corruption and `firstMessage` equals `condenseForFirstMessage(…, 200)`) (test-plan #S2).
- [ ] 2.3 Add tests in `jsonl-header-reader.test.ts` for >64 KB single line and final line without trailing newline (exemplar: `packages/server/src/__tests__/session-discovery-skill-firstmessage.test.ts`; Triple: 200 KB pre-message line and no-trailing-newline EOF line · call `readJsonlHeaderSync` · both extract `{ id, cwd, firstMessage }` cleanly) (test-plan #S3).
- [ ] 2.4 Add fault-handling tests in `jsonl-header-reader.test.ts` for malformed JSON lines, missing `session` header, and nonexistent file (exemplar: `packages/server/src/__tests__/session-discovery-skill-firstmessage.test.ts`; Triple: malformed/headerless/missing files · call `readJsonlHeaderSync` · malformed lines skipped, missing/headerless return `null`, zero leaked FDs) (test-plan #S4).
- [ ] 2.5 Update `packages/server/src/session/AGENTS.md` rows for `jsonl-header-reader.ts`, `session-scanner.ts`, and `session-discovery.ts`, then run `npm test` (verifying `session-discovery-skill-firstmessage.test.ts` and all scanner tests) + `npm run quality:changed` (exemplar: `packages/server/src/__tests__/session-discovery-skill-firstmessage.test.ts`; Triple: existing discovery + scanner suites · run `npm test` · all tests pass via shared reader) (test-plan #S5).
