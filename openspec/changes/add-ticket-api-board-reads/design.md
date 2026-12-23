# Design

## Context

Facts from the `os/add-ticket-api` branch (read 2026-12-23):
- `list` (`src/api/read.ts`) loads the rules with `loadRules`, reads `ticket.md` and `relations.md` of every key one after another, and `comments.md` only when a filter needs it. A damaged ticket is read a second time after a pause and then becomes a `ticket-unreadable` warning.
- `readStates` already takes a list of keys, but `list` does not offer it.
- The reader parses frontmatter but checks it against no repo schema, and `TicketSummary` carries `status`, `type` and `priority` as written, not mapped through `formerly`.
- `readBytes` refuses symlinks, non-files and files over the size limit before it reads. The file system seam reads synchronously.
- `loadRules` fails with `validation-failed` and `details.cause` when `config.yaml` or its schema cannot be used.

**Measured 2026-12-23** on 6,322 generated tickets (8 cores, NVMe, Node 26), reads including `comments.md`:

| Case | Time |
|---|---|
| Whole tree, file contents not in the page cache | 2.7–2.9 s |
| Whole tree, cached | 0.7–0.8 s |
| 1 ticket / 200 tickets | 2 ms / 23 ms (worst 169 ms) |
| 1 damaged ticket | 52 ms |
| Same files, uncached, 32 at a time, without the API and without parsing | about 0.3 s |

Limits of the measurement: only file contents were dropped from the cache, not directory entries and inodes, so a first load after a machine restart is slower. This has to be measured (task 1.2). `board` does no repo-schema check (D2), so nothing else is missing from the numbers.

**Second measurement 2026-12-23**, input for task 1.2, not a replacement: `list()` as a stand-in for `board()` (it reads the same three files, without the counts), 6,322 generated tickets, fresh process each time, i7-1165G7, NVMe, Node 26, other work running. Median (slowest):

| Case | One by one | 32 at a time, prototype |
|---|---|---|
| Cached | 0.69 s (0.88) | 0.91 s (1.16) |
| File contents dropped from the cache | 1.16 s (1.92) | 1.01 s (1.50) |
| 2 cores, cached | 0.88 s (1.09) | 1.22 s (1.95) |
| 2 cores, contents dropped | 1.41 s (1.88) | 1.27 s (2.49) |

- The uncached numbers are far below the 2.7–2.9 s above. That the cache was empty could not be checked, so the difference is unexplained.
- The prototype reads every file before it parses. It gained little, so task 1.2 should show that D4 is worth it before it is built.
- One ticket in a fresh process took about 0.2 s, nearly all of it the first `loadRules`; later calls took 2 to 14 ms. The 100 ms limit in B16 is therefore for a later call.

**Checked against the merged `add-ticket-api` (1cff55efa), task 1.1.** `loadRules`, `summaryOf` and `readBytes` behave as described above. Differences:
- `list` reads `comments.md` of every ticket, not only when a filter needs it: a damaged one makes the ticket damaged. `board` therefore reads no more files than `list`.
- A file that cannot be read for another reason than its content (`EACCES`) is no skipped ticket for `list`: the whole call rejects with `io`. `list` keeps that. `board` lists the ticket in `unreadable`, as its spec says, so B7's "the same keys that `list` skips" leaves `EACCES` out.
- Messages of the frontmatter parser quote keys and values of the file. `board` and `preview` therefore word their reasons by rule and line.

**Third measurement (task 1.2)**, 6,322 generated tickets, i7-1165G7, NVMe (ext4), Node 26, fresh process for each run, 5 runs. The cache was emptied without root: tree and runs lived in one cgroup, and `memory.reclaim` drops its file contents, directory entries and inodes. Checked: reclaimable kernel memory fell from 38 MB to 1 MB, and an uncached run read 58 MB from the disk, 9 MB of it for metadata.

| Case | Median (slowest) |
|---|---|
| One by one, cached | 0.82 s (0.90) |
| One by one, everything dropped | 1.57 s (2.03) |
| 32 at a time, asynchronous read, cached | 0.78 s (1.31) |
| 32 at a time, asynchronous read, everything dropped | 0.90 s (0.96) |
| 32 at a time, asynchronous `lstat` too, everything dropped | 0.90 s (0.94) |

- The board's 3 s are in reach with either reader.
- An asynchronous `lstat` gains nothing measurable. The checks before a read stay the existing synchronous ones, shared by both readers.

**The finished reader (task 4.1)**, same machine and method, both readers of the built package in turn, 7 runs each, load average 2–3 from other work. Whole tree, median (slowest):

| Case | One by one | 32 at a time (as built) |
|---|---|---|
| Everything dropped from the cache | 1.15 s (1.70) | 0.89 s (1.02) |
| Cached | 0.71 s (1.34) | 0.78 s (1.30) |
| 2 cores, cached | 0.69 s (0.87) | 0.74 s (1.03) |

- The prototype above promised more than the reader gives: a first load is about a fifth faster, a cached one about a tenth slower. The gain is in the case the budget is about, and grows with the latency of the disk. Opening, reading and closing the files by hand instead of with `readFile` gained nothing.
- With more work on the machine (load average 10) `board()` took 1.5–2.5 s uncached and 1.6–1.9 s cached: still under the board's 3 s, but B16's 2 s need a quiet runner. B16 is a budget test and runs in the nightly lane.
- `board({keys})` with one key took 5–17 ms in a later call.

## Goals / Non-Goals

**Goals:**
- The board needs no reading rule of its own.
- Whole-tree reads fit the board's 3 s first-load budget with a margin.
- Existing results stay the same.

**Non-Goals:** see the proposal.

## Decisions

### D1 — One operation `board`, not options on `list`
`board({keys?}, {signal})` returns config and tickets together:

```ts
interface BoardResult {
  config: BoardConfig;
  tickets: BoardTicket[];                       // in key order
  unreadable: { key: string; reason: string }[]; // tickets without a card
  missing: string[];                            // requested keys without a folder
}
interface BoardTicket extends TicketSummary { relationCount: number; commentCount: number }
interface BoardConfig {
  states: { name: string; category: string }[];  // active, in configured order
  initial: string; start: string; ready: string;
  labels?: Record<string, string>;
  stateRank: Record<string, number>;
  priorities: string[];                         // active, highest first
  formerNames: Record<"status" | "type" | "priority", Record<string, string>>;
}
```

- Config and tickets come from the same rules, so a card never names a state its config lacks.
- *Rejected:* options on `list`. The board needs the config and the tickets from one read, with counts, the reason for each unreadable ticket and the missing keys. As options they would give `list` two result shapes; as defaults they would change `tix list`.
- *Rejected:* separate calls for config and tickets, because the config could change between them.
- An unusable config fails with the base's `validation-failed` and `details.cause`, and no ticket is read.

### D2 — What a card record contains
- Fields come from the frontmatter of `ticket.md`, `relations.md` and `comments.md`. `events.jsonl` is never opened. Role fields follow `keyRoles`, as in `TicketSummary`.
- **A record says what `tix list` says** (decided 2026-12-23, user). Its summary fields equal the `list` entry of the same ticket: `status`, `type` and `priority` stay as written, also when they are a `formerly` or retired name, and no ticket is checked against its repo schema. `tix validate` finds such tickets and `tix validate --fix` renames former names. The caller uses `formerNames` to find the column of a former status.
  - *Rejected:* current names and a schema check in `board` only. The board and `tix list` would then disagree about the same ticket.
- A ticket has no record exactly when `list` skips it: a file cannot be read or parsed, or is a symlink or not a regular file. It is listed in `unreadable` with a plain-text reason that never quotes file content. A read or parse failure is retried once, as in the existing reader. A status without a column (unknown or retired) still gives a record; that the board has no place for it is the board's own rule.
- The done window, the payload limits and the cap on reported tickets stay in the board: they are display rules.

### D3 — `preview` for a ticket that is too large
`preview(key)` returns `{show: {description, relations, comments}, partial}`, read from `ticket.md`, `relations.md` and `comments.md`. The limits are those the board spec already fixed: the description cut at the last line break before 16,000 characters with an open code fence closed, and the latest 20 comments, each cut before 4,000 characters and marked `shortened`. `partial` holds shown and total counts and the omitted sections. The limits are constants, not options: there is one caller.

### D4 — Parallel reads, same checks
- The file system seam gains an asynchronous read. The whole-tree reader handles up to 32 tickets at a time and keeps results in key order.
- Each file keeps the checks for symlink, regular file and size before the read, and no-follow on open where the platform has it.
- `list` uses the same reader; its result and warnings do not change. Reads of up to 200 keys may stay sequential, since they take milliseconds.
- Cancelling is checked between tickets, and the reader yields to the event loop as today. A caller that must not block still runs it in a worker (`add-ticket-api` A7).
- *Rejected:* a cache in the package. It keeps no process-wide state (`add-ticket-api` A7), and the board already holds its cards.

### D5 — Search excerpt written down, one cut fixed
`add-ticket-api` promises only "the best matching text", but its `search` already returns an excerpt: up to 200 characters, starting at most 60 before the first located query word, whitespace collapsed. `ticket_search` and `tix search` cut the snippet at 300 characters, so they depend on this. It is a requirement of its own here, because `add-ticket-api` is finished. The 60 characters stay an implementation detail. One defect is fixed: `snippetOf` in `src/api/search.ts` cuts by UTF-16 unit, so an emoji at the limit becomes half a surrogate pair, which is shown as `�`. Removing escape sequences and invisible characters stays with the callers (user decision).

## Risks / Trade-offs

- [A first load after a restart is slower than measured] → measured first (task 1.2). If the budget is missed, the board cannot ship on this change as designed; the result goes back to the user.
- [32 parallel reads use many file handles] → a fixed limit, one tree at a time in the board.
- [Operations shaped by one consumer] → accepted; both specs were written together, and nothing prevents a later caller.

## Migration Plan

Additive minor version of `tix-api`. No data change. Rollback: revert the change before `add-ticket-boardui` ships.

## Open Questions

None.
