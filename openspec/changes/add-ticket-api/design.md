# Design

## Context

State of the drafts at commit `33a48a89a`, before the split below:

- `add-ticket-common-format` creates `packages/tix` (`@blackbelt-technology/tix`) with the pure format core as the root export, `schemas/` and `templates/`.
- `ticket-handler-cli` adds `src/cli/**` and the `tix` bin to that package. Its commands are already `run(args, ctx)` over injected `root`, `fs`, `exec`, `clock`, `env`, `rng` and `stdinIsTTY` (its D2). The seam exists; it is internal and takes command-line arguments.
- `add-ticket-handling-tool` extracts root resolution and folder listing from `src/cli/` into a `./repo` export (its D3) and reads `config.yaml` with its own reader (its D11).
- `add-ticket-boardui` runs `node bin/tix.mjs show KEY --json --root <cwd>` per detail request, with a timeout, an output cap and at most four processes (its D2, D10).
- The tree records no tool version, so any version of the library may read and write it (`ticket-handler-cli` D13).
- kb splits a file into sections, ranks sections that contain any of the query words, and matches whole words only. Its public export is TypeScript, which plain Node does not load from `node_modules`.
- `node:sqlite` with FTS5 was checked on Node 26 (this repo's floor), on the Node that the Electron app bundles, and on Electron's own runtime. The packages themselves keep `>=22.19.0`, like `packages/kb`.

## Goals / Non-Goals

**Goals:**

- One implementation of every ticket operation, callable in-process.
- `tix` contains no ticket logic.
- One index and one ranking behind `tix search`, `ticket_search` and any other caller.
- The drafts keep their behaviour; only the owner of the code changes.

**Non-Goals:**

- A server, daemon or remote API.
- A plugin interface inside the API, including a replaceable index.
- Semantic (embedding) search.

## Decisions

### A1. Two packages; the CLI keeps the name `tix` (durable)

**Context.** The name `@blackbelt-technology/tix` was chosen so that people can install and run `tix`. A published name cannot be taken back.

**Choice.** `@blackbelt-technology/tix-api` holds the format core (root export) and the operations (`./api`). `@blackbelt-technology/tix` holds the bin and depends on `tix-api` at the exact same version, so `npx -y -p @blackbelt-technology/tix@X tix` always runs matching code. Library users do not install a bin or the skill.

**Rejected.**
- Library in `tix`, CLI in `tix-cli`: fewer edits to the drafts, but the short name would install no command.
- One package with an `./api` export: simplest, and enough technically. Rejected because the user asked for a separate package, and because a package boundary makes "the CLI has no private access" checkable.
- A third package for the format core: no known caller needs the format without the operations, and the root export stays free of them anyway.

### A2. A handle with explicit inputs (durable)

```ts
import { openTickets, TicketError } from "@blackbelt-technology/tix-api/api";

const tickets = await openTickets({
  root: "/abs/repo",              // absolute; resolved to the tickets root as `tix` does
  mode: "git",                    // or "tree": no git, like `tix --root`
  identity: { login: "ada", sessionId },   // writes only; or { person: "Ada Lovelace" }
  baseRef: "origin/develop",      // optional
  lockTimeoutMs: 10_000,          // optional, checked by operations that wait for the lock
  lockedGitTimeoutMs: 60_000,     // optional, checked by operations that run git under the lock
});

const { ticket, warnings } = await tickets.move("JNG-42", "in-review", { signal });
```

- The handle holds options only: no lock, no open file or database, no cached ticket. It needs no `close`.
- Every method takes an optional `signal`. Cancelling works until the first byte is written; from then on the operation completes, so a tree is never left half-written by a cancel.
- Methods return exactly the object `tix … --json` prints as `result`, with exported types. In the `show` result, `title` and `description` are always present.
- The API implements the order of `ticket-handler-cli` D6 below the explicit person: login alias, git user name alias, raw name with a warning. It reads the git user name itself. The CLI passes `--as` / `TIX_PERSON` as `person`, `$USER` as `login` and `PI_SESSION_ID` as `sessionId` when it is a UUID; with none of them it passes an empty identity, so that the git user name still counts, so it needs no access to `config.yaml`.

**Rejected.** Free functions taking `root` each time: every call would repeat identity and timeouts. A handle that keeps the lock for several operations: a long-lived process that forgets it would block everyone, because a lock with a running heartbeat is never broken (D4 below).

**Operations.** Each takes its subject first, then its options, then `{ signal }`; option names are the flag names in camel case (`--confirm-done` → `confirmDone`), values are typed instead of text. `initTickets({ root, prefix, lfsUrl? })` stands alone, because there is no tree to open yet. The full type list is written as `src/api/types.ts` in task 1.4 and reviewed before group 2, since three consumers build on it.

### A3. Errors

`TicketError` has `code`, `message` and `details`, using the codes and `details` shapes of `ticket-handler-cli`. The CLI maps codes to exit codes and adds `usage` for bad arguments; an invalid API argument is also `usage`. `cancelled` is added for an aborted call; the CLI never sees it. New warnings and notices of the API have fixed codes: `person-unverified` `{person}`, `base-missing`, `filter-renamed` `{field, from, to}`, `filter-unknown-value` `{field, value}`, `ticket-unreadable` `{key, reason}`, `index-stale`; each also carries `message`. Those of moved operations keep their shape; one that its text describes only in words gets its code in `src/api/types.ts` (task 1.4). A search stopped by the config fails with the format core's diagnostics and `details.cause`, an optional addition to that error's schema. Anything else that is thrown is a bug.

### A4. Editing without an editor

`edit(key, changes, { expect })` takes a revision from `show`: a hash over `events.jsonl` and the static frontmatter and description of `ticket.md`. A changed ticket fails with `stale`. A new comment or attachment does not change the revision, because it cannot conflict with a field edit; this corrects D3, which compared only `events.jsonl` and missed hand edits. The revision covers the edited ticket; parents touched by `--parent` only receive an event and are checked for existence and cycles under the lock. The CLI reads the revision, runs `$EDITOR` outside the lock, and calls `edit`. The API never starts an editor.

### A5. A ticket-specific index inside the API (durable)

**Context.** `tix search` must work in a terminal, in CI and without pi, and must agree with the agent's `ticket_search`. People search for a ticket they half remember: a key, some words of the title, or a mix of title and description, sometimes with a word cut short.

**Choice.** The API keeps its own full-text index with one entry per ticket, in SQLite FTS5 through `node:sqlite`.

| Aspect | Decision |
|---|---|
| Entry | Key, title, description and comments as separate fields. Events, relations and attachments are not indexed. |
| Weights | Title 12, all other fields 1. Fixed in code; `search_weights` stays the only setting. Default limit 10 in the API, the command and the tool. |
| Text | Two FTS5 tables. `porter unicode61 remove_diacritics 2` matches English word forms; `unicode61 remove_diacritics 2`, without stored text, matches words as typed and beginnings of words. One stemmed table is not enough: it stores "validation" as "valid", so `validat` would not find it. Accents make no difference: `vevo` finds `Vevő`. |
| Place | `<git-dir>/tix/search.db`: per checkout, because branches hold different tickets, and never visible to git. In tree mode, or when no usable file can be opened, a temporary index in memory. |
| Update | At the start of each `search`. A ticket is re-indexed when the modification or change time (ns), size or inode of its `ticket.md` or `comments.md` changed. Entries belong to the folder name, so a renumbered folder is a new entry and the old one is deleted. Ticket state, weights and config are never stored; every search reads them from the files. Writes such as `move` do not touch the index, so they cannot fail because of it. |
| Concurrency | One SQLite write transaction per update, never `tickets/.lock`. Switching a new database to WAL is retried, because SQLite does not apply its busy timeout to it. When `<git-dir>/index` or the `tickets/` directory changed while the update read the files (a branch switch), it runs once more, and if that happens again the result carries `index-stale`. SQLite calls block the thread, so the connection has no busy timeout: a busy database is retried from a timer every 25 ms, and a cancelled search stops between tries. After 2 s of waiting, the search uses the index as it is and returns the notice `index-stale`; when there is none yet, it builds one in memory. |
| Damage | An unreadable index, or one with another layout version, is rebuilt. It is derived data. |

```ts
const { hits, notices, warnings } = await tickets.search("login timeout", {
  filters: [{ field: "status", op: "eq", value: "todo" }],
  limit: 10,
}, { signal });
// hit: { key, title, status, statusCategory, assignee, rank, field, snippet }
```

**Matching.** The query is split at spaces and each part is quoted, so FTS5 operators in it have no effect. A part with inner punctuation is one term: `JNG-50` does not match `JNG` and `50` apart. Parts without a letter or digit are dropped, because FTS5 finds nothing for `"&"`. A few English stop words are dropped unless nothing else is left. Results come in this order:

1. the ticket whose key is the query, then tickets whose whole title is the query, ignoring case, accents and repeated spaces;
2. tickets that contain all terms as typed, in any mix of fields;
3. tickets that contain all terms in another word form, then those where a term is the start of a word;
4. tickets that contain any term, only to fill the page, in the same order.

Within each of steps 2 to 4 the order is BM25 multiplied by the ticket's `search_weights` factor. BM25 scores are negative with lower as better, so a factor below 1 lowers a ticket. Ties are ordered by key, newest first. A closed ticket with all terms therefore ranks above an open one with some of them.

**Filters.** They are evaluated on the ticket's current files through the format core, and the matching keys are passed to the query as one JSON parameter. The page then fills without a candidate limit or a truncation notice. Tickets whose state cannot be read are skipped and named in `warnings`.

Result text is ticket content and therefore untrusted; the caller marks it when it goes to a model.

**Evidence.** Measured on 2026-12-22 on all 6,343 real JNG tickets (3,350 with a description, 1,034 with comments), fetched anonymously. Each query looks for one known ticket, from a random sample of 1,200. Share in the top 10 / ranked first:

| Query | Queries | kb engine | This index |
|---|---|---|---|
| Ticket key | 1,200 | 17% / 17% | 100% / 100% |
| Full title | 1,200 | 99.8% / 96% | 100% / 99% |
| Full title, closed tickets only | 1,063 | 99.6% / 96% | 100% / 99% |
| 3 title words | 879 | 98% / 82% | 99% / 86% |
| 2 title words | 1,084 | 89% / 54% | 92% / 64% |
| 3 title words, one cut short | 879 | 90% / 54% | 97% / 78% |
| 3 title words, two cut short | 879 | 41% / 17% | 98% / 83% |
| Title word and 2 description words | 590 | 90% / 59% | 98% / 82% |
| Title word and 2 comment words | 157 | 64% / 22% | 98% / 87% |
| First build / unchanged update | | 0.7 s / 0.15 s | 0.3 s / 0.04 s |
| Slowest 5% of queries, from | | 33 to 76 ms | up to 4 ms |

The database is 10 MB. The kb column is the former query plan of `add-ticket-handling-tool` on a private kb database. The queries are simulated and the files were cached. Reading the frontmatter of all tickets took 0.1 s without YAML parsing, which is the main cost of a filtered search.

**Rejected.**
- The kb engine with its own database: it misses keys and partial words, gives no credit for words spread over a ticket's sections, fails when a filter passes more than about 1,000 tickets, and needs a compiled kb export.
- The project's kb index (`add-ticket-handling-tool` T2 today): the same matching, and `tix search` would need a kb setup and an up-to-date index, which a terminal or CI does not have.
- A plain file scan: no index, but every search reads every file and ranking has to be written by hand.
- An index supplied by the caller: an interface with one implementation.

### A6. Boundary

The sources of `packages/tix` import only `@blackbelt-technology/tix-api` and its `./api`. Tests may use the shared fixtures in `packages/tix-api/test-support/`, which is not published. A test fails on any other path into the package, on `node:child_process` for anything but the editor and the update check, and on file access below `tickets/`. In `tix-api`, a test fails on `process.env`, `process.cwd`, `process.exit`, the standard streams, `console` and network modules. The one exception is `exec.ts`: it passes the process environment to `git`, without the variables that select a repository or its objects: those that `git rev-parse --local-env-vars` lists, except the `GIT_CONFIG*` ones and `GIT_NO_REPLACE_OBJECTS`, plus `GIT_NAMESPACE`. The list is fixed in code. `GIT_CONFIG*` stays, because CI systems pass credentials and safe directories through it and it selects no repository.

### A7. Heavy operations and event loops

`validate` over a full tree is synchronous work of up to a minute (`ticket-handler-cli` D17), because the format core's `checkTree` is synchronous. The API does not hide this behind a promise that still blocks: the README names the operations that belong in a worker thread for a server, and the API keeps no process-wide state, so it can run there. `search` needs no worker as measured: 0.04 s for an unchanged update and under 10 ms for a typical query. Its first build (0.3 s) runs in batches that yield to the event loop and check for cancellation. The board runs `show` in a second worker used only for details, with `terminate()` as the replacement for killing a process, so a stuck call never stops its index worker.

Terminating a worker runs no cleanup, and the lock names a process that still lives. The lock record therefore carries `worker: true` when it is taken outside the main thread, and such a lock counts as stale after 2 minutes without a heartbeat. A lock of a main thread counts as stale after 10 minutes without one, which covers a process id reused by another program. The lock on the key reservation file uses the same record and rules. (This extends D4.) The longest synchronous stretch, a full tree check, stays below that. The README says to cancel writes with their signal and to terminate only workers that read.

## Operation decisions (taken over from `ticket-handler-cli`)

The following decisions moved here unchanged, with their numbers, so that existing references stay valid. In this change, D3 to D5, D7 to D12, D14, D15 and D18 mean the sections below; D1, D2, D6, D13, D16 and D17, and every numbered Open Question they mention, are in `ticket-handler-cli/design.md`.

They describe operations by their `tix` command. Read them for the API like this:

- `tix <command> --flag` is the operation with that option; `src/api/` holds the code.
- An environment variable (`TIX_BASE`, `TIX_LOCK_TIMEOUT_MS`, `TIX_LOCKED_GIT_TIMEOUT_MS`) is an argument of the API; only the command reads the variable.
- stderr warnings are entries in the result's `warnings`; an exit code is the `TicketError` code it stands for.
- The editor steps of D3 and D11 belong to the command, which then calls `edit` with the revision it read (A4).
- The rules of `ticket-handler-cli` D2 for running `git` (argument arrays, no shell, `windowsHide`, time limit only under the lock) apply to `src/api/exec.ts`.

### D3. Write transaction
1. **Prepare outside the lock:**
   - The editor runs on a file in `os.tmpdir()/tix-<rand>/` (mode 0700, removed in `finally`; on Windows the mode has no effect and the directory is private through the user profile's ACL).
   - For `edit`, record the revision (A4) of the edited ticket.
   - For `attach`, copy and hash the file into its temp path (D12).
2. **Lock** (D4).
3. **Re-read and check:**
   - Re-read the folders and `config.yaml`.
   - `edit` fails with `stale` if a recorded folder changed. `attach` re-checks key existence, id uniqueness, that the target path is absent, and the newline and far-future checks below on its folder.
   - Preconditions, all before any write:
     - key and values known;
     - target an active state (any state, no transition graph; policy warnings computed against the observed `from`, D10);
     - not assigned to another person or claimed by another worktree (D4);
     - no parent cycle;
     - bodies contain no unfenced conflict-marker line;
     - every touched `events.jsonl` ends with a newline;
     - the newest instant in each touched folder is not more than one day ahead of now.

     A failed newline or far-future check is corrupt committed data: the command fails with `validation-failed`, its diagnostics name the file, and the message names the remedy for the cause: a complete last event without `\n` → `tix validate --fix-derived` (appends the `\n`); an unparseable last line → `tix validate --fix-derived --drop-torn-line <KEY>`; a far-future event → no automatic fix, check the local clock, and revert the commit that added the event in a PR (Open Question 25; no `tix` repair command). A 0-byte `events.jsonl` has no `create` and is corrupt in the same way. `validate --fix-derived` is the repair path and is not subject to these checks. `tix validate` reports any event more than one day ahead of now as an error, so the skill's base check (D13) rejects events written by a machine whose clock runs fast.
4. **Compute in memory:**
   - Build all event lines for every touched folder, each `move` carrying `from`. Each `ts` is clamped to max(now, newest instant in that folder + 1 ms).
   - Reserve keys (D4).
   - Compute all new bytes through the format core and the `tix` renderers (D9). A derived file that becomes empty (for example `relations.md` after the last `unlink`) is marked for deletion.
5. **Journal:** when more than one folder is touched, write `<git-common-dir>/tix/journal-<token>` holding each folder's event lines; in `--root` mode the journal goes to `<root>/.tix-journal-<token>`, outside `tickets/`. The journal names its checkout. Only a write in the same checkout looks at it, and because that write holds the checkout's lock, a journal it finds there is an abandoned one. A sibling worktree ignores it.
6. **Write, per folder:**
   - Re-check the lock token (fencing).
   - Append that folder's event lines in one `appendFile`.
   - Replace changed files through `.<name>.tix-tmp` + `rename`. On Windows a `rename` or unlink that fails with `EPERM`/`EBUSY`/`EACCES` because a lock-free reader has the file open is retried with backoff for up to 1 s before `io`; lock breaking does the same.
   - Delete emptied files.
7. **Clean up:** remove the journal, then unlock.

Derivation is folder-only (format D5), so no folder other than the touched ones changes.

**Failure handling:**
- **I/O error in step 6:** `tix` truncates appended `events.jsonl` files to their recorded length, restores deleted or replaced files from in-memory copies, removes temp files and fails with `io`. A burned reserved number is harmless.
- **Crash:**
  - A leftover journal makes the next write fail with `conflict` until `tix validate --fix-derived` runs. That command replays each folder's missing journal lines by event id, so a half-written relation pair is completed, never guessed. It then deletes the journal and `*.tix-tmp` files idle for 2 minutes (a younger one may belong to an in-flight `attach`), re-derives, and deletes emptied files.
  - A torn last line stays an error unless `--drop-torn-line <KEY>` names that folder.
- **Producer input contract for `--fix-derived`:** the producer writes `events.jsonl`, the static `ticket.md` frontmatter keys and description, and the comment and attachment entries. `tix` writes everything derived. The importer relies on exactly this.

**Tracked-file list for the tree check:**
- In git: `git ls-files --cached --others --exclude-standard -- tickets/`, so new untracked tickets count and ignored files (`.lock`, `*.tix-tmp`) do not.
- In `--root` mode: every file under `tickets/` except `.lock` and `*.tix-tmp`.

**Damaged tickets on read:** each command parses only its own sources. `show` parses every file of the folder. `list` and `next` read folder state (`ticket.md` frontmatter plus `relations.md`, format core) and `comments.md` frontmatter, never `events.jsonl`. A ticket whose sources do not parse makes `show` fail with `validation-failed` and its diagnostics. `list` and `next` skip it, write a warning to stderr, and name it in `result.warnings`; `list`'s result is `{tickets, warnings}`. `resolve` reads both sides and the merge base from blobs, so conflict markers in working-tree files are its normal input; it fails with `validation-failed` only when a side's or the base's blob does not parse. `tix validate` still fails on the damage.

**Reads:** `show`, `list`, `next`'s scan and plain `validate` take no lock. When `show` sees derived keys disagreeing with the fold, or any of these reads hits a file that does not parse, it re-reads once after 50 ms before reporting; this covers the window between append and rename in step 6. If the derived keys still disagree, `show` returns the fold's values and names the stale derived file in `result.warnings` (`--fix-derived` repairs it). Plain `validate` scans without the lock, then re-checks only the folders with errors once under a short lock (acquired like a writer's, waiting up to `TIX_LOCK_TIMEOUT_MS`; if the lock stays busy it reports the unconfirmed errors with a warning instead of `lock-busy`, so plain `validate` never exits 3) and reports the errors that persist, so a long check never blocks writers and a concurrent write is not reported as damage. `validate --fix-derived` holds the lock throughout.

### D4. Lock, heartbeat, reservation and claims
- **Symlinks:** before an operation opens `tickets/`, a ticket folder, a file in it, `config.yaml` or the lock, it checks each path component below the root with `lstat` and refuses a symlink; on Linux and macOS files are also opened with `O_NOFOLLOW`. (New with the API: its callers may point it at trees they do not control.)
- **Lock:** `tickets/.lock` (gitignored, so it is outside the tracked layout). It is created with `open(…,'wx')`, and the record `{pid, host, started, token}` is written in the same call.
- **Heartbeat:** holders refresh the mtime of the write lock and of the keys lock every 30 s. This covers long `validate --fix-derived` or `resolve` runs over thousands of tickets.
- **Unreadable record:** a missing or unparseable record counts as live until its mtime is 2 minutes old.
- **Waiting:** a writer polls every 100 ms up to `TIX_LOCK_TIMEOUT_MS` (an attempt at exactly the deadline still counts) (default 10000; the repo's `*_TIMEOUT_MS` convention), then fails with `lock-busy`. The wait is measured from the first lock attempt. `0` fails at the first busy attempt; an empty, non-integer or negative value is `usage`. Only commands that wait on the lock read the variable, so a bad inherited value never breaks a lock-free read.
- **Stale:** a lock is stale when its pid is dead on this host, or when the host differs (or the pid cannot be checked) and the mtime is 2 minutes old. A live same-host holder is never broken while its heartbeat runs: with `worker: true` the lock is stale after 2 minutes without one, otherwise after 10 minutes (A7).
- **Breaking:** rename the lock into `<git-common-dir>/tix/broken-<rand>`; on `EXDEV` or in `--root` mode, unlink it. Then retry `wx`. A writer whose lock was broken fails the per-folder fencing check in D3 step 6. `validate --fix-derived` prunes `broken-*` files older than 24 h under the lock. These lock moves, and creating and removing the locks, are the only "lock artefacts" a rejected command may leave.
- **Key reservation:** `<git-common-dir>/tix/keys`, under a `wx` lock in the same directory, records every number allocated by `new` and every `K′` allocated by `resolve`; a `resolve` entry also records `{mergeHead, createId}` so a re-run of the same merge reuses it (D8). Two worktrees of one clone therefore never allocate the same key.
- **Claims:** `<git-common-dir>/tix/claims` records `{key, worktree, person, ts}` for `claim` and `next`.
  - `next` skips keys claimed by another existing worktree less than 24 h ago (age < 24 h).
  - `claim` on such a key fails with `assigned-to-other` unless `--force`.
  - Entries of removed worktrees, or 24 h old or older, are pruned.
- **`--root` mode:** a scratch tree has a single writer, so there is no key reservation and no claims registry; keys come from the tree alone, `--base` on any command is `usage` naming `--root`, and an inherited `TIX_BASE` is ignored with a warning.

### D5. Ids, time, comment rendering
- **Ids and time:** ids come from `crypto.randomInt`, re-drawn on a clash. `ts` is clamped as in D3. Comment `created` is the clamped UTC minute.
- **Placement:** comment sections and attachment rows are inserted at their `(created, id)` position (`compareIds`), and existing bytes stay unchanged.
- **Comment bodies:** headings of level ≤ 3 are demoted to level 4 (format D10).
- **Themes:** a comment's themes are the format core's `comment_themes` matches plus the `--theme` values. A `--theme` that is no configured theme is `unknown-value`, nothing written (write-time only; the format treats an unconfigured theme in an existing comment as a warning, so history stays valid when themes change). Matching uses the core's literal-phrase matcher (format "Safe comment themes"): `|`-separated phrases, case-insensitive whole words after NFC normalisation and lowercasing, a word boundary being the text's start or end or a character outside `[\p{L}\p{N}_]`, ≤ 200 chars and ≤ 32 phrases per pattern, first 64 KiB, linear time. No regex runs, so no pattern is unsafe; a pattern over those limits is a `config.yaml` diagnostic from the core, and `note` fails with `validation-failed`.

### D7. Key allocation
- **Base ref:** `--base` > `TIX_BASE` > `origin/HEAD`. An explicitly given `--base` or `TIX_BASE` that does not resolve fails with `usage` naming it. Only a missing `origin/HEAD` falls back, with the warning "no base ref; allocating from the working tree and reservations only".
- **Next number:** max over the base's `tickets/` (empty when absent), the working tree and the reservation file, plus one. `tix` never fetches.

### D8. `tix resolve`
- **Supported flows:**
  - A merge of the default branch into a non-default branch: `HEAD`'s branch name differs from the base's branch name, `HEAD` is not an ancestor of the base, and `MERGE_HEAD` contains the base.
  - A rebase of a non-default branch onto it.
  - Anything else fails with `conflict` and names the supported flow.
- **Sides:**
  - Default side: `MERGE_HEAD` for a merge, or the rebase `onto` commit.
  - Branch side: `HEAD` for a merge, or `REBASE_HEAD` for a rebase.
  - **Branch-only** always means "id absent from the default side's version of that file".
- **Scope:** every ticket folder changed on either side since the merge base. Three-way bases come from the merge-base blobs, not only from index stage 1.
- **Lock:** `resolve` holds the lock (D4) for its whole run.
- **`config.yaml` changed on both sides** (Open Question 16): `resolve` merges ticket folders only. When both sides changed `tickets/config.yaml`, a file under `tickets/.schema/` or `tickets/.frontmatter.yaml` (the config and schema files; extended 2026-12-17) since the merge base and git left it unmerged in the index (under a merge or at a rebase step alike), `resolve` fails with `conflict` naming that file before writing anything (two sides renaming one entry differently, or a name reuse, is settled here by hand). The human resolves the git conflict, stages the file and re-runs; the re-run uses the staged `config.yaml`. A two-sided change git merged cleanly is used as merged; the core checks (Classification below) still report a `config.yaml` error in it: a `conflict` (`key` = `tickets/config.yaml`) only when the default side's `config.yaml` alone has no such error, else a warning.
- **Processing order** (every run starts again from the blobs):
  1. Union by id (below); id clashes are collected, not yet failing.
  2. `--reid` (Remedies) on the collected clashes.
  3. Renumbering (Collisions).
  4. `--drop-event` (Remedies); `KEY` is the key after renumbering, an old key is accepted and mapped to its new key.
  5. Former-name normalisation (below).
  6. Core checks over the scope against the default side.
  7. Classification into `conflicts` and `warnings`, and cleanup and judgement follow-ups.
  8. Write (re-derive, static fields, `paths`), only when `conflicts` is empty.
- **Conflicted files:** working-tree ticket files with conflict markers are expected; `resolve` never parses them, only the blobs (damaged-ticket rule, D3).
- **Union:**
  - `events.jsonl`, comment sections and attachment rows are unioned by id. The default side's `events.jsonl` is kept byte for byte and in order, and branch-only lines are appended after it (never sorted: format "Base events are immutable"); `comments.md` has no git merge driver, so concurrent comment appends always arrive here as a conflict.
  - The same id with different content (event line, comment section or attachment row; three separate id namespaces, format "Event id collisions", "Comment and attachment ids") is a clash. A clash between a branch-only and a default-side item not fixed by `--reid` is a `conflicts` entry (`event-id-collision` or `id-duplicate`, with `key` and the id). A clash between two default-side lines is a warning (question 21).
  - No event is dropped or rewritten for a rename or retirement: `events.jsonl` is never rewritten, and a branch event naming a former or retired name still resolves (format "Former names", "Event names resolve"). A rewritten line would also keep its id while a pushed copy of the branch holds the original, an id collision at the next union (format "Event id collisions").
  - **Former-name normalisation** (Open Question 27, 2026-12-17): after the union by id and before the three-way static merge, the merge-base, default-side and branch blobs of every file in scope (branch-only files too) are normalised through the `formerly` lists of the **merged** `tickets/.schema/` files and `config.yaml`: frontmatter keys and static values naming config entries become current names, except a former name of a retired entry, which stays (`name-retired`, a judgement follow-up; format "Current files use active names", as for `--fix`). A rename on one side and a value edit on the other then merge mechanically (base `sev: S3`, default `severity: S3`, branch `sev: S1` → `severity: S1`). The result is re-derived and checked against the merged schemas and config. Event lines are never touched (spec "Resolve across renames"). A ticket whose blob on one side holds a key and one of its former names (format `name-former-duplicate`; normalising that blob would yield the key twice) gets `tix edit KEY --unset <former key>` applied in the same run (user, 2026-12-17): the current key's value stays, one `edit` event is appended (fresh id each run), and a `former-key-unset` warning names the removed key and value for a human to restore with `--set` if needed; no conflict.
  - **Core checks and classification** (Open Question 21): after the union, renumbering, remedies and former-name normalisation, `resolve` runs the core's checks (format "Diagnostic rule catalogue") twice: over its merged scope with the merged `config.yaml` and the default side as comparison base, and over the default side alone with the default side's `config.yaml`. A merged-run diagnostic matches a default-only one when `(rule, key, eventId or target)` are equal (target = the relation pair, the field, or the `config.yaml` path).
    - Branch-caused (on a branch-only event, or with no match in the default-only run) → `conflicts` with `rule` and `key`, plus `eventId` only when the diagnostic concerns one event; folder-level diagnostics (`relation-asymmetric`, a folded retired value) carry no `eventId`. Examples: `move-from-stale` (a branch-only move whose `from` differs from the folded status, unless its `to` and `resolution` equal the folded ones; format "Move starts from the folded status"), `relation-asymmetric` (format "Merges not covered", incl. two branches re-parenting one ticket), `event-id-collision`.
    - Judgement cases (2026-12-17, replacing the cycle-8 retirement exception; relations by user decision U1): a branch-caused folded retired state, resolution or relation direction (`name-retired`, format "Retired values are not folded"), a retired static value, a value failing a changed schema type, or a required key missing after normalisation is a warning plus a `followUps` entry for an agent naming the fix: `tix move KEY <workflow.initial>` for a state (always the initial state, also for a retired `done`-category state such as a retired `closed`: the move reopens the ticket and clears its resolution; user decision 2026-12-17, documented in the skill), `tix move KEY <status> --resolution <active>` for a resolution, `tix unlink KEY --rel <retired> KEY2` for a link left under a retired direction (one entry per pair: `KEY` the lower key by `compareKeys` among the pair's folders that hold a side, `--rel` that folder's direction; D10), `tix edit KEY …` (incl. `--set`) for a static value or key. The event's `ts` does not matter (spec "Resolve judgement follow-ups").
    - Everything else (damage already on the default side: a dangling link, a hand-edited retired value, a `config.yaml` error, a default-side id clash) → `warnings`; it does not fail `resolve`, since the branch did not cause it and the default side owns it.
    - Exception: an unparseable blob on either side or the merge base is `validation-failed` before any check (damaged-ticket rule, D3), never a warning.
    - Moves in imported folders keep the core's `src` exemptions. Any entry in `conflicts` makes `resolve` fail with `conflict`.
  - Branch-only `assign` events that disagree with a default-side `assign` after the merge base are reported as warnings.
- **Re-derivation and static fields:**
  - Derived files are re-derived, and emptied ones are deleted.
  - Static fields are merged three-way per field. A two-sided different change keeps git's conflict file and fails with `conflict`.
- **Collisions** (a folder whose union holds two different `create` ids):
  - Under a rebase, `resolve` fails with `conflict` and asks for `git rebase --abort` followed by a merge.
  - Under a merge, colliding branch tickets are renumbered in key order from one cursor (`K′`, `K″`, …), reserved in the reservation file, until no collision remains. Only the colliding folders' default-side copies are restored from `MERGE_HEAD`.
  - **Re-runs are deterministic:** each reservation made by `resolve` records `{key, mergeHead, createId}` (D4). Before advancing the cursor, `resolve` reuses a reservation whose `mergeHead` equals the current `MERGE_HEAD` and whose `createId` is the colliding branch ticket's `create` id. A folder written by an earlier run of the same merge (a reused key, or a reservation of this `MERGE_HEAD` no longer needed) is rewritten from the blobs or removed, and listed in `paths`. The appended `unlink` / `link` lines get fresh ids on every run; a re-run replaces those of the earlier run, since it starts again from the blobs. In scope, for each branch-only link (incl. `parent`/`child`) that targets an old key, `resolve` appends to that folder an `unlink` of the old key followed by a `link` of the new key, with fresh ids (D5) and clamped `ts` (D3); no existing line changes (Open Question 17). Rewriting the line instead would keep its id while a pushed copy of the branch still holds the original, an id collision at the next union (format "Event id collisions"). Then everything is re-derived. Renumbering runs before the core checks above, so a key collision is never reported as a `conflict` (with a base, a branch `create` in a folder that exists on the base would otherwise be one).
- **Remedies** (open question 10, decided (a)): `resolve` re-reads both sides from blobs on every run, so remedies are flags, applied in the processing order above; every flag is repeated in the final run.
  - `--drop-event <KEY> <id>` (repeatable) removes one branch-only `events.jsonl` line in scope. `usage`, nothing written: a line on the default side, out of scope, a `create` event (collisions are renumbered instead), an `edit` event (the static fields in `ticket.md` follow the three-way static merge from the blobs, not the event, so dropping it would leave the field changed without its event), or a renumbering `unlink` / `link` line (fresh ids each run, so never addressable).
  - Dropping one half of a relation pair drops only that line; the resulting one-sided relation is branch-caused and reported as a `relation-asymmetric` `conflict` unless the other half is dropped too, so the remedy names both halves (`--drop-event T-2 <id> --drop-event T-3 <id>`).
  - `--reid <KEY> <id>` (repeatable; cycle 8, was `--reid-event`) gives a fresh id (D5) to the branch-only event line, comment section or attachment row with that id when it clashes with a different default-side item of the same kind (separate namespaces, see Union). An event line is otherwise byte-identical and still appended after the default side's lines; a comment section keeps its heading fields and body and an attachment row its cells, each re-placed at its `(created, id)` position (D5); an `a-` attachment's file name carries the id, so the file is renamed with it and both paths are listed in `paths`. An id with no such clash is `usage`.
  - `dropped` and `reIded` are optional properties within envelope version 1.
  - The intended change is redone after the merge through `tix` (e.g. `tix move T-1 review`), so it is recorded under the current names.
  - An older pushed copy of the branch can bring a dropped line back; the core checks report it again at the next `resolve`. Default-side lines are not droppable; diagnostics on them are only warnings (question 21).
  - The result (or `error.details`) carries `dropped` / `reIded` entries with `{key, id}` / `{key, id, newId}`; `key` is the key after renumbering.
- **Output:** `resolve` writes only under `tickets/` and never changes the git index (staging area). The result (or `error.details` on `conflict`) carries `paths`, `conflicts`, `warnings` and `followUps`.
  - Attachment files move with the renamed folder; their rows' relative `location` stays valid, so no attachment follow-up exists. `paths` lists both the old and the new attachment path, so `git add` records the move; the default side's files under the old key are restored from `MERGE_HEAD` and left alone.
  - Follow-ups: proposals with `ticket: K` (root repo and submodules), the branch name, the PR title and commit subjects, and the cleanup and judgement follow-ups above.
  - The skill tells the agent to `git add` exactly `paths` and to finish the follow-ups first (cleanup moves after the merge commit, through `tix`).
- **`validate --base`:** reports a folder whose `create` id differs from the base's folder with the same key. No CI runs in the consuming repo, so `resolve` is the primary guard and the skill's base check (D13) the second.

### D9. Producer rendering in `tix` (not exported)
- **`ticket.md`:** frontmatter with the static keys in schema order, through the core's kb-safe emitter, plus the derived keys. Body: `# <title>`, the core's facts and `Parent:` lines, a blank line, then the description.
- **Comment section:** per format, with demoted body headings (D5).
- **Attachment row:** per the format table.
- **Byte stability:** for a given repo schema, output is byte-stable across package versions, guarded by golden tests.

### D10. Workflow semantics from `config.yaml`
- **No transition graph** (decided 2026-12-16): `tix move` accepts any active state other than the current one; `config.yaml` has no `transitions` (a config carrying one is a schema error, format). A target that is not an active state is `unknown-value`. Policy rules are warnings in `result.warnings`, never errors, and `tix` alone emits them: `tix validate`, `tix resolve`, the tree check and imported (`src`) moves never report them.
- **Start and ready states:** `workflow.start` (an active `in-progress`-category state; template `in-progress`) and `workflow.ready` (an active `todo`-category state; template `todo`) are required `config.json` keys, validated by the format core. `claim` moves to `workflow.start`; `next` picks from `workflow.ready`.
- **Backward moves:** a move is backward when `stateRank(config, to) < stateRank(config, from)` (format core `stateRank`: index in `workflow.states`, every `done`-category state ranked as the first one, so closed states are equal). `tix move` performs it and adds `{code: "move-backward", key, from, to}` to `result.warnings` (e.g. reopen `done → todo`; `done → not-planned` is not backward).
- **Close reasons:** `--reason` is optional and recorded as a comment in the same transaction when not blank. A move into a `done`-category state other than the first (template `not-planned`, `duplicate`) without a non-blank reason adds `{code: "reason-missing", key, to}`; the move still succeeds.
- **Duplicates:** `tix move KEY duplicate --of OTHER` also writes the `duplicates` / `is_duplicated_by` link pair in the same transaction (D3; a link failure fails the whole command). Without `--of` the move adds `{code: "duplicate-target-missing", key}`. `--of` with another target is `usage`. `duplicate` and `duplicates` are fixed names (not resolved through `formerly`); a repo that renames or retires either disables `--of` (user decision 2026-12-17, documented in the skill).
- **Cleanup after a retirement:** a ticket that still folds to a retired state (e.g. a branch moved it there and was merged after the state was set `retired: true`; `tix resolve` reports it as a warning with this cleanup in `followUps`, D8; `tix validate` lists it) leaves it with any `tix move` to an active state; the follow-up names `workflow.initial` (format "Cleanup after a retirement", "Retired values are not folded"). The rule applies in imported folders too. Likewise `tix unlink --rel <retired direction>` removes a link left under a retired relation, writing an `unlink` in each folder that holds a side: `KEY2`'s under the inverse the retired pair keeps in `config.yaml` (format "Retirement flag"; Open Question 24). A target without a folder (a `--url` link to a missing local key) or an external target gets no `unlink`; a one-sided link gets one only on the side that holds it. No `move` to a retired state, and no `link` under a retired direction, is written. A ticket whose folded resolution is retired is repaired by the next two bullets (change in place, or leave the state).
- **Changing the resolution in place** (Open Question 22, superseded 2026-12-09): `tix move KEY <current status> --resolution <r>` on any ticket whose current status is `done`-category writes a `move` with `from` = `to` = the current status and resolution `r`, when `r` differs from the folded resolution (format "Same-status resolution change"); `resolved` keeps its date. "Close reasons" applies when the move writes an event. An equal resolution, or a non-`done` status, stays the idempotent same-status no-op: no event, no comment and no warning. This replaces the earlier precondition (folded resolution retired, or folder imported). A resolution set `retired: true` in `config.yaml` while tickets fold to it leaves them reported by `tix validate` until each is repaired by this change or by leaving the state (next bullet).
- **Leaving a state with a retired resolution** (Open Question 22, first decision, restored 2026-12-09; since 2026-12-16 an ordinary move): when the folded resolution is retired, any `tix move KEY <target>` to another active state repairs it (format "Leaving a state with a retired resolution"). The `move` folds like any move: a non-`done`-category target empties `resolution` and `resolved` (format "Resolution and resolved"); a `done`-category target sets the new resolution. A ticket in a retired state follows the cleanup above instead.
- **Imported folders:** `tix move` follows the same rules in an imported folder, writing a `move` without `src` from the folded status; the former imported-only exemption is moot.
- **`claim`:**
  - Assigns the ticket to the person and moves it from any status to `workflow.start` (no move when already there).
  - It is a no-op only for the person's own ticket already in `workflow.start`.
  - When `stateRank(current) > stateRank(workflow.start)` (e.g. `in-review`, `done`, `not-planned`) it fails with `move-backward` (details `{key, from, to}`), writing nothing, unless `--backward` is given; then it claims without a warning. `--force` keeps its meaning (D4) and does not imply `--backward`.
- **`release`:** on the person's own ticket it clears the assignee, moves the ticket back to `workflow.initial` when its current status is not `done`-category (else status unchanged), and removes the claims entry. It never warns (the backward move is intended).
- **`next`:** picks among `workflow.ready` tickets that are unassigned or the person's own and not claimed by another worktree, and moves the pick to `workflow.start`. When a config lists `workflow.ready` after `workflow.start` (the format sets no order) the move is backward: `next` fails with `move-backward` (details `{key, from, to}` of the pick), writing nothing (no claim, no claims entry), unless `--backward` is given; with `--backward` it claims and moves like `claim --backward`, no warning. `--backward` is the user's confirmation; the skill tells the agent to ask before adding it (user decision 2026-12-18, replaces the cycle-10 agent default). Order: `priorities` order with an empty priority last, then `rank` with empty last, then `compareKeys`.

### D11. `edit`, parents and links
- **Field flags:**
  - `--title`, `--type`, `--priority`, `--rank`: `--rank ""` clears; a negative or non-integer rank, or one above 9007199254740991 (the format's maximum), is `usage`.
  - `--parent K|""`: not a field flag; it writes the `parent`/`child` `link` / `unlink` events on the child, the old parent and the new parent; `parent` is derived from them, so no `edit` event lists it. Like a field flag it suppresses editor mode, and it may be combined with field flags in one command (one transaction, one `edit` event for the field flags). A self-parent, `K` already being `KEY`'s folded parent (nothing to change), or a cycle is `usage`: from the new parent, follow `parent` one ticket at a time; reaching `KEY` is a cycle; stop at a ticket without a local parent, a missing folder or a revisit (a cycle left by a merge, which the format accepts). A `tix` write rule only, not a format rule.
  - List flags replace the list, with `--add-*` / `--remove-*` variants.
  - `--body-file F|-` replaces the description.
  - `--set <key>=<value>` / `--unset <key>` (2026-12-17) change any static key of the repo's `ticket.json`, incl. keys a repo schema added or renamed, so an agent can fix every `tix validate` finding without an editor; the value is one YAML flow scalar or flow sequence of scalars, checked against the key's repo-schema type; core, derived and unknown keys are `usage`, as is a field flag whose key the repo schema no longer has (naming `--set`). `--unset` may name a property's former name (2026-12-17, Q7): it removes that key when the ticket holds it; an `--unset` of an absent key (former or current) warns `field-missing` ("key doesn't exist") and writes nothing when no field changes (exit 0); `--set` never removes a former key; a `--set` of a property whose former key the ticket holds, without `--unset <former key>`, is `usage` naming the remedy (user decision 2026-12-17).
- **Active names only** (2026-12-17): every name `tix` writes is active; a `formerly` name on the command line is `unknown-value` naming the current name, a retired one `unknown-value`; `unlink` under a retired direction is the only write naming a retired entry (spec "Writes use active names").
  - One `edit` event lists the changed keys, using `description` for the body.
- **Editor mode:** only on a TTY without `--json` and without field flags. `$EDITOR` (else `vi`; on Windows `EDITOR` must be set, else `usage` pointing to the field flags) is parsed with POSIX shell-word rules (quotes honoured), with no shell. Changed derived or unknown keys are `usage`. On Windows an editor that resolves to a `.cmd`/`.bat` shim (e.g. `code.cmd`) cannot start without a shell, so `edit` fails with `external-tool` naming the field flags as the alternative; an `.exe` editor works.
- **`link` / `unlink`:**
  - `--rel parent|child` is `usage`.
  - A repeated link recorded in both folders is a no-op. When a local relation is recorded in one folder only (e.g. written with `--url` before `KEY2` existed), `link` writes the missing side and leaves the recorded one alone (Open Question 18).
  - A local `KEY2` (prefix `prefix` or in `local_prefixes`) without a folder: `unknown-key` without `--url`; with `--url`, written in `KEY`'s folder only, with a warning (the format's link-target rule). Repeating the link while `KEY` already records it and `KEY2` still has no folder is a no-op (exit 0, no write, with or without `--url`) with the same warning. Other prefixes are external and need `--url`.
  - `--change <name>` links every active change directory with that name (root repo and submodules), or one chosen with `--path`.
  - `--change <name> --archived` relinks: for each linked path of that name whose directory has moved to `archive/<date>-<name>` (newest date wins), it writes `unlink` of the old path plus `link` of the archived path.
  - Only `https:` URLs are accepted (format "Untrusted URLs and paths").

### D12. Attachments (Git LFS)
- **Backend:** Git LFS only, on any LFS server: the git host's own LFS by default, or a separate LFS server (e.g. a self-hosted Gitea) named by `url` in the committed `.lfsconfig` `[lfs]` section (`tix init --lfs-url`, D14). git-lfs then sends every LFS object of the repo there; the git repo stays where it is. GCS bucket rejected in favour of Git LFS: one backend with the LFS server's access (no Google group, service account or IAM), integrity from the pointer oid, and clones get pointer files only.
- **Access and authentication:** attachments have the LFS server's access: the git host's (same as the repo) by default, the separate server's when `lfs.url` is set. `tix` stores no credentials; `fetch` and the `git push` after `attach` authenticate through the normal git credential helper for the LFS host (for a separate server e.g. a personal access token). Only `attach` (push) and `fetch` need it; `validate` never does, because it checks pointer files only. With a separate LFS server the git host's web UI shows only the pointer; `tix fetch` is the way to read a file.
- **`attach`:**
  - Outside the lock: in git mode check `git-lfs` is installed and the root `.gitattributes` tracks the path with `filter=lfs`, (a deterministic check). It also looks for `git lfs pre-push` in the effective hooks directory's `pre-push` (`core.hooksPath` honoured); this is a text heuristic, so a miss is only a warning naming `git lfs install`, or adding `git lfs pre-push "$@"` to the custom hook when `core.hooksPath` is set (without the hook a push sends pointers without objects; recovery is `git lfs push --all`); choose the path `tickets/<KEY>/attachments/<a-id>-<sanitizeFileName(base)>`; copy and hash the file into `.<name>.tix-tmp` beside it, so copying never holds the lock. In git mode it also requires `filter.lfs.clean` or `filter.lfs.process` to be configured (`git config --get`), else fails with `external-tool` naming `git lfs install` before anything is written. `--root` mode needs no `git-lfs`.
  - Under the lock: fail with `exists` if the path is present (files are never overwritten), rename the temp file into place and insert the row (attachments have no event; `updated` comes from the row, as for comments; one folder, so no journal, D3 step 5). A failure here removes the file and an `attachments/` directory the command created. Then release the lock. In `--root` mode the file is renamed into place without staging and the command ends here.
  - After the lock (cycle 8, Open Question 19): stage the file with `git add -- <path>` (the LFS clean filter re-hashes it and creates the object), then read the staged blob (`git cat-file`) and require an LFS pointer whose oid equals the computed `sha256`. Neither call holds the lock or has a `tix` time limit (D2), so a multi-GB clean filter never blocks other writers. A mismatch means the filter is not active: unstage (raw bytes must never be committed). On a failed `git add` or a mismatch the command fails with `external-tool`; the file and row stay, the file unstaged, and `error.details` carries `{location, retry}` with the exact `git add -- <path>` command (after `git lfs install` for a mismatch); when unstaging itself fails (e.g. `.git/index.lock` held), it also carries `git restore --staged <path>`.
  - State after a staging failure: the file is untracked and not ignored, so it is in the tracked-file list (D3) and `tix validate` hashes the smudged file against the row and reports nothing. If the user commits without staging it, `tix validate` on that commit reports `attachment-file-missing` for the row.
  - The bytes reach the LFS server with the normal `git push` of the branch. Pushed objects cannot practically be deleted from the git host's LFS (on a separate server deletion is the operator's choice); attachments are treated as permanent either way, so a file is content-scanned (secrets, personal data) before `attach`.
- **References:** `repo:` and `https:` references are recorded without a file and need no `git-lfs`.
- **`fetch`:** `git lfs pull --include "tickets/<KEY>/attachments/<file>" --exclude ""`, then verifies `sha256`; git-lfs already checks the bytes against the pointer oid, so a mismatch means the row's `sha256` is wrong: `fetch` fails naming both hashes and the row as the likely fault, and, only if `fetch` itself replaced the pointer, restores it from the stage-0 index entry (else `HEAD`). Whether the command-line include/exclude override the committed `fetchexclude` is **unverified** (`docs/local-ticket-cycle.md` leaves it to implementation); task 3.8 checks it, and the fallback is `git -c lfs.fetchexclude= lfs pull --include <path>`. The file appears in place in the working tree; `tix` keeps no cache of its own (git-lfs keeps its object store under `<git-common-dir>/lfs/`). `fetch` changes no staged content; git may refresh that path's index stat data. `<file>` comes from the row's untrusted `location`: its basename must match `<id>-[A-Za-z0-9._-]+` (the `sanitizeFileName` output set) inside `tickets/<KEY>/attachments/`, so no glob or comma reaches `--include`; otherwise `fetch` fails with `validation-failed` naming the row, and `tix validate` reports the same row. A `repo:` or URL row has no file: `fetch` fails with `usage`. Needs git, so not in `--root` mode.
- **`validate`:** the format core reads the pointer (or hashes a smudged file); no download and no `git-lfs` needed.

### D14. `tix init` re-runs
- **Files under `tickets/`** are created when missing and never overwritten. The repo schemas under `.schema/` are the repo's own once written, changed by hand edits (D13); a re-run never refreshes them from a newer package. `init` writes no tool version (D13).
- **`.gitignore`:** lines are appended when missing (`tickets/.lock`, `tickets/**/.*.tix-tmp`, `tickets/**/.DS_Store`, `tickets/**/Thumbs.db`), so OS noise never enters the tracked-file list.
- **Git LFS:** the root `.gitattributes` gains `tickets/*/events.jsonl merge=union` (required by the format's "Merge drivers"; the earlier plan forgot to install it) and `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text` and the root `.lfsconfig` gains `[lfs] fetchexclude = tickets/**` when missing, so clone and checkout get pointer files only. With `--lfs-url <url>` the `[lfs]` section also gains `url = <url>` next to `fetchexclude`; a newly created `.lfsconfig` without it holds only `fetchexclude`, and a re-run without `--lfs-url` leaves an existing `url` untouched. An existing `.lfsconfig` is merged, never clobbered: an existing `fetchexclude` whose comma list lacks the literal `tickets/**` is extended to `<old>,tickets/**`, and an existing `fetchinclude` is left alone (it is one comma-separated value; a second key would drop one of them). Values are written with `git config -f .lfsconfig`, which escapes them. `--lfs-url` accepts only an absolute `https` URL (plain `http` only when the host is exactly `127.0.0.1`, `[::1]` or `localhost`, for local tests; a credential must never travel in clear text; other `127.0.0.0/8` addresses are refused, Open Question 4) without whitespace, control characters or `#;"\` (else `usage`, exit 2); an existing different `url` fails with `conflict` naming both URLs (changing the LFS server is a deliberate hand edit), the same `url` is a no-op. Because `lfs.url` redirects every LFS object of the repo, `init --lfs-url` warns when `.gitattributes` already tracks LFS paths outside `tickets/`: objects already pushed for them become unfetchable unless copied to the new server. Before the LFS line, `.gitattributes` gains `tickets/** text eol=lf`, so Windows checkouts with `core.autocrlf` keep ticket files byte-identical; the attachment line's `-text` overrides it for attachments. The eol line is inserted before an existing LFS line, never appended after it. It is repo setup owned by `tix init`, not a format rule. `init` needs no `git-lfs`. `init` needs git (submodule check, root files), so it is not available in `--root` mode.
- **kb config:** `tix` never reads or writes `.pi/dashboard/knowledge_base.json`; kb indexes ticket markdown as text under the repo's own kb config, and ticket-field filtering is `ticket_search`'s (folder state).

### D15. Applying schema and config changes (no migration)
Decided 2026-12-17 (Open Question 27): no schema versioning, no format migration, no `tix migrate`. A contributor (D13) edits `tickets/.schema/` or `config.yaml` (add, rename via `formerly`, retype, retire via `retired: true`), `tix validate` lists every non-conforming file in one run, and an agent fixes them in the same change through the single write path, all affected files at once (no lazy normalisation). Event lines are never rewritten.
- **`tix validate --fix`** (one name; no separate `tix normalize` alias): does what `--fix-derived` does, then under the lock renames every frontmatter key listed in a repo schema property's `formerly` to the property's name at its schema position, and every static value naming a `config.yaml` entry by a `formerly` name to the entry's name, re-emitted through the kb-safe emitter (temp file + rename per file, D3); re-derives the rewritten folders and checks the tree; returns `paths`. It appends no events, so no journal: an interrupted run is completed by running it again, and a run on a fixed tree writes nothing. It never writes `events.jsonl`, `.schema/` or `.frontmatter.yaml`, and writes `config.yaml` only for a confirmed `--rename-key` (the `key_roles` entry and `search_weights` `when` keys, decision 28); other references inside `config.yaml` are fixed by the contributor's own edit.
- **Left to the agent:** a retired value (`tix edit`, `tix move`, `tix unlink`), a value failing a changed type and a missing required key (`tix edit`, incl. `--set`, D11), a key beside its former name (`name-former-duplicate`: `tix edit --unset`, a human picks the value) and an unconfirmed role-key rename (`key-role-unbound`: the user confirms `--rename-key` or reverts the schema edit).
- **Event shape** evolves additively only; a new `op` or field needs a newer `tix`; an older one reports `meta-schema` / `event-schema` (D13; format "Core invariants in code").
- **Open branches** pick a change up through `tix resolve` (D8: former-name normalisation, judgement follow-ups). A static enum value renamed on develop is normalised there; one retired meanwhile becomes a follow-up.

### D18. Config renames and retirements without commands
Decided 2026-12-17 (Open Question 27): `tix` has no `config rename-*` / `retire-*` commands and never writes `config.yaml` after `tix init`'s first scaffold (the removed design is archived in `ticket-migration-cli/ticket-handler-cli.md`). A contributor edits `config.yaml` by hand or through an agent, and `tix validate` checks the result through the core:
- **Rename:** keep the entry, change its name, append the old name to `formerly` (`inverse_formerly` for a pair's inverse), and update every reference (`workflow.initial`, `start`, `ready`, `workflow.category` keys, `labels` keys, `search_weights` conditions; for a self-inverse relation pair both `formerly` and `inverse_formerly`); a `formerly` name is never active again (format "Former names", "No name reuse").
- **Retire:** set `retired: true`; the entry keeps its attributes (a state its `category`, a pair both directions); `workflow.initial`, `start` and `ready` must stay active (format "Retirement flag", "Start and ready states"). Tickets left on retired values are listed by `tix validate` and fixed by ordinary writes (D10, D15).
- **Delete:** only when no event names the entry; otherwise `config-name-removed` / `name-unknown` (format "Configuration changes").

## Settled during implementation

Points the text above left open or stated in two ways, as the code does them:

- **Static conflicts in `resolve` (D8).** Step 8 writes only without conflicts; the bullet on static fields and test row E42 let the other folders be written. Both hold: a conflict from the ids or the core checks writes nothing, a static field that both sides changed keeps git's `ticket.md` and everything else is written. When a human has staged that `ticket.md`, a re-run takes the disputed field from it, as it does for `config.yaml`.
- **Deleted tickets in `resolve`.** A ticket that one side deleted and the other left alone stays deleted. When the other side changed it, it is kept, with the warning `ticket-restored`.
- **Remedies come before renumbered links are repointed** (D8 order), so a dropped link gets no new target.
- **Attachments an ignore rule covers (D12)** are staged with `git add -f`: the name is the caller's, the place is `tix`'s own.
- **Remedies in a rebase (D8).** Every stop starts from the blobs of its own `REBASE_HEAD`, so a `--drop-event` or `--reid` given at an earlier stop is repeated at the later ones. A merge needs it once.
- **Breaking a lock (D4).** The lock is judged again right before it is moved. A new lock that appears within that one rename is put back; if a third writer was faster, its owner stops at the next fencing check, as D3 accepts.
- **Journal (D3 step 5).** Besides the event lines it holds the new text of the other source files (`ticket.md`, comments, attachment rows), because an interrupted `new --parent` could not be completed from events alone.
- **Diagnostics of the API.** `event-future` and `key-collision` are rules next to the core's catalogue.
- **A resolution with a target outside the `done` category** is `usage` in `move`; on the current status it stays the no-op.
- **Damage while reading state (D3).** `list`, `next` and `search` skip a ticket whose frontmatter does not parse. One that parses but breaks the repo schema is listed; `validate` reports it.
- **Search groups (A5).** Between "word beginnings" and "some words" stands a group for tickets that hold every word partly in another form and partly as a beginning, since neither FTS table alone finds them.
- **`validate --base` during a merge** compares with the tip as soon as `MERGE_HEAD` is that tip, not only after the merge commit.
- **Measurement (task 6.4), 2026-12-23**, on all 6,343 public JNG tickets with the finished code: within 5 points of the evidence table for every kind of query; first search 1.0 s, then 0.13 s at p95, with and without filters. `list` 0.3 s, `show` of the largest ticket 0.02 s, `validate` 2.3 s.

## Split with sibling changes

Applied to the drafts together with this change (decided by the user on 2026-12-22):

| Change | After the split |
|---|---|
| `add-ticket-common-format` | Creates the package as `packages/tix-api` / `@blackbelt-technology/tix-api`; contents unchanged. |
| `ticket-handler-cli` | The `tix` command only: arguments, environment, editor, output, exit codes, `cli-schemas/`, outdated warning, process budgets, `tix search`, lifecycle skill. |
| `add-ticket-handling-tool` | The agent tool only: calls `tickets.search`; no kb index, no `./repo` extraction, no config reader. |
| `add-ticket-boardui` | Calls `show` in a worker thread of its own instead of starting `tix`. |
| `*-two-way-sync` | Pull, push and the compatibility check belong to this API; commands, message wording and display to the others. |

## Seams under test

- `openTickets` and its methods against real temporary git repositories: catches almost all behaviour. Misses how callers use it.
- `tix … --json` compared with the API result for the same tree: catches logic that crept into the CLI. Lives in `ticket-handler-cli`.
- Two processes and two in-process callers on one tree: catches lock and shared-state errors.
- `search` against real trees with a real database: catches indexing, freshness, filter, weight and merge errors. Misses ranking quality on real tickets, which the measurement in task 6.3 covers.
- Import checks on both packages: catch a broken boundary.

## Risks / Trade-offs

- [Moved decisions are written in command terms] → the reading rules above and at the top of `ticket-operations`; the CLI keeps a contract test per command.
- [A server passes untrusted values into operations] → the API validates keys, ids, paths and URLs itself; a caller is never trusted to have done it. It does no authorisation; a server must.
- [A wider public surface to keep stable] → before the first publish, only methods with a caller in the ticket changes are exported.
- [In-process calls lose the crash isolation of a process] → accepted for reads. The journal covers a crash during a write, as it does for the CLI.
- [Mixed versions on one tree] → already accepted by the drafts, which record no version in the tree.

- [A thread that sleeps for minutes between the lock check and the write to one folder could still write after another writer took over] → accepted, as before for locks of other hosts: the window is one append, and `tix validate` reports a resulting inconsistency.
- [Search code of our own to maintain] → it is one module with a small schema, and the rows of the evidence table become its regression tests.
- [Dashboard server and Electron need the package in the app bundle] → the first bundled consumer, `add-ticket-boardui`, adds `tix-api` to the workspace packages of `packages/electron/scripts/bundle-server.mjs`; an existing test fails when a dependency is missing there.
- [Two search engines in the repo] → they answer different questions: kb finds passages in documents, this index finds tickets.
- [Porter stemming is English only] → Hungarian words match by exact form or by their beginning, which steps 2 and 3 cover.
- [Tickets also in the project's kb index when its config covers `tickets/`] → harmless; the README recommends excluding them, which also keeps them out of `kb_search`.
- [Node prints an experimental warning for `node:sqlite` on some versions] → it goes to stderr; `--json` output on stdout is unaffected.

## Migration Plan

None. The packages are new. Before the first publish, a revert undoes the split.

## Open Questions

None.

- S1, the measurement on real tickets, is answered (A5, Evidence).
