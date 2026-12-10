# Test Plan — `chunked-jsonl-header-scan`

Generated via `scenario-design` from `proposal.md`, `design.md`, and `specs/session-header-scanning/spec.md`.

| ID | Class | Level | Disposition | Input | Trigger | Expected Observable Outcome |
|---|---|---|---|---|---|---|
| S1 | performance | L1 | automated | Synthetic 3 MB `.jsonl` transcript whose `session` header and first user message lie in the first 2 KB | Call `readJsonlHeaderSync` with an instrumented/spied `readSync` (or small `chunkSize` option) | Returns `{ id, cwd, name, firstMessage }` with total bytes read ≤ 65536 (1 chunk read) and `closeSync` called once |
| S2 | edge-case | L1 | automated | `.jsonl` transcript with a 4-byte emoji / accented UTF-8 character and a `<skill>…</skill>` user-message envelope straddling a 64 KB chunk boundary | Call `readJsonlHeaderSync` | Decoded `name` has zero U+FFFD replacement characters; `firstMessage` matches `condenseForFirstMessage(…, 200)` identically to `readFileSync` |
| S3 | edge-case | L1 | automated | `.jsonl` transcript containing a 200 KB single-line entry before the first user message, and another transcript whose final line has no trailing `\n` | Call `readJsonlHeaderSync` on both | Both return the expected `{ id, cwd, firstMessage }` (trailing line flushed via `decoder.end()` at EOF) |
| S4 | error-handling | L1 | automated | Malformed JSON lines interspersed with valid lines; file without `session` header; nonexistent file path | Call `readJsonlHeaderSync` on each | Malformed lines are skipped without throwing; missing-header and nonexistent files return `null` with zero leaked FDs |
| S5 | edge-case | L1 | automated | Existing `session-discovery-skill-firstmessage.test.ts` and `session-scanner` tests | Run `npm test` on `packages/server` | Both `session-discovery.ts` and `session-scanner.ts` pass all existing skill-condensation and cold-start scan assertions via the shared reader |
