# session-header-scanning Specification

## Purpose
Define shared bounded-chunk extraction of session metadata (`id`, `cwd`, `name`, and `condenseForFirstMessage`-condensed `firstMessage`) from `.jsonl` transcripts for both session discovery and cold-start scanning without loading entire multi-megabyte transcripts into memory.

## Requirements

### Requirement: Shared session header reader reads transcripts incrementally and stops early
Both `session-discovery.ts` and `session-scanner.ts` SHALL extract `{ id, cwd, name, firstMessage }` via a shared incremental reader that reads `.jsonl` transcripts in 64 KB chunks, stops reading as soon as both `header` and `firstMessage` are found, and closes the file descriptor on every exit path.

#### Scenario: Large transcript stops after prefix chunk
- **WHEN** a `.jsonl` transcript is ≥2 MB long and its `session` header and first user message appear within the first 64 KB
- **THEN** the reader SHALL return `{ id, cwd, name, firstMessage }` while reading at most 64 KB from disk
- **AND** the file descriptor SHALL be closed before returning

#### Scenario: Multi-byte UTF-8 character or skill envelope spans a chunk boundary
- **WHEN** a multi-byte UTF-8 character or a `<skill>…</skill>` user-message envelope straddles a 64 KB chunk boundary
- **THEN** the reader SHALL decode the line without UTF-8 corruption (flushing `StringDecoder.end()` at EOF)
- **AND** `firstMessage` SHALL be condensed identically to `condenseForFirstMessage(…, 200)` (preserving `skill-invocation-rendering` and `session-identity` contracts)

#### Scenario: Long line or late first user message continues across chunks in O(N) time
- **WHEN** a JSONL line exceeds 64 KB or the first user message appears after the first chunk
- **THEN** the reader SHALL scan only newly decoded chunk bytes for `\n` (avoiding O(N²) rescanning) and continue until `header` and `firstMessage` are found or EOF is reached
- **AND** a final line without a trailing newline SHALL still be parsed at EOF

#### Scenario: Malformed JSONL lines or unreadable files fail safely
- **WHEN** a transcript contains malformed JSON lines, lacks a `session` header, or cannot be opened
- **THEN** malformed lines SHALL be skipped without throwing
- **AND** missing-header or unreadable files SHALL return `null` with zero leaked file descriptors
