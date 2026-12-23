# Test plan — add-ticket-api-board-reads

All rows are L1 (vitest) in `packages/tix-api/src/api/__tests__/`, on the seeded generator in `packages/tix-api/test-support/` with the recorded file system of `fakes.ts`. No new infrastructure.

| ID | Requirement | Technique | Input | Trigger | Observable |
|---|---|---|---|---|---|
| B1 | Board read | EP | `T-1` with 2 relations, 3 comments; `T-2` with neither file | `board()` | counts 2 and 3; 0 and 0; tickets in key order; no lock file; tree unchanged |
| B2 | Board read agrees with list | equivalence | `formerly` names for status, type, priority; a retired status, type and priority; an unknown status; a key the repo `ticket.json` does not allow | `board()`, `list()` | every record equals its `list` entry plus the counts; values as written; `unreadable` empty |
| B3 | Board read | EP | tree with events in every folder | `board()` | no `events.jsonl` among the recorded reads |
| B4 | Board read | EP | `priority` renamed to `severity` with `key_roles` | `board()` | `priority` read from `severity` |
| B5 | Board config | decision table | template config; with a retired state; with labels | `board()` | config as specified in each case |
| B6 | Board read with an unusable config | decision table | YAML that does not parse; missing repo config schema; schema with a `pattern`; config failing its schema | `board()` | `validation-failed` with the cause of a search; no ticket file read |
| B7 | Unreadable tickets | decision table | broken frontmatter in each of the 3 files; `EACCES`; symlinked file; symlinked folder; directory named `ticket.md` | `board()` | each key in `unreadable`; the same keys that `list` skips; no content in the reason; symlink targets never opened; the others returned |
| B8 | Unreadable tickets | state transition | file torn on the first read, whole on the second | `board()` | a record, nothing in `unreadable` |
| B9 | Unreadable tickets | EP | repo `ticket.json` fails the meta-schema, tickets valid | `board()` | every ticket has a record |
| B10 | Board read by keys | EP | existing, deleted, duplicate, empty list, malformed key | `board({keys})` | only those folders read; `missing`; one record per key; empty result; `usage` |
| B11 | Ticket preview; Ticket preview limits | BVA | descriptions of 15,999 and 16,001 characters; no line break; cut inside a fence; 20 and 25 comments; a comment of 3,999 and of 9,000 characters | `preview(key)` | cuts, fence, `shortened` and `partial` as specified; `events.jsonl` never opened |
| B12 | Ticket preview | EP | unknown key; symlinked `ticket.md` | `preview(key)` | `unknown-key`; `validation-failed`, target never opened |
| B13 | Whole-tree reads run in parallel | equivalence | generated tree with damaged and symlinked entries; reads finishing in random order | `list()` | deep-equal to a stored result of the one-by-one reader |
| B14 | Whole-tree reads run in parallel | invariant | 500 tickets, recorded reads | `board()` | more than 1 and never more than the limit open at once |
| B15 | Whole-tree reads run in parallel | cancel | abort after 100 tickets | `board()` | `cancelled`; no further reads start |
| B16 | Whole-tree reads run in parallel | performance | 6,322 generated tickets, fresh process | `board()` | under 2 s on the CI runner; 1 key under 100 ms in a later call of the same process |
| B17 | Search result excerpt | EP + BVA | a match after 500 characters of a description; line breaks and tabs around a match; a comment that is only `zebra`; fields of 200 and 201 characters; an emoji across the 200-character limit; a hit by key only | `search` | the matched word is in the excerpt; one line; at most 200 characters plus `…`; `…` only where text was left out; no split surrogate pair; start of the title for the key hit |
