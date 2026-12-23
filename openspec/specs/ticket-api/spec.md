# ticket-api Specification

## Purpose
Give every module the same programmatic access to a `tickets/` tree that the `tix` command has, with one implementation of the rules, the lock and the derived files.

## Requirements

### Requirement: Ticket operations are callable in-process

The API package SHALL offer every ticket operation of the `tix` command as an asynchronous function: list, show, new, claim, next, release, move, link, unlink, note, attach, fetch, edit, resolve, validate and init. An operation SHALL have the same effect on the tree and return the same result object as the corresponding command prints with `--json`. The package SHALL load in plain Node without a build step or loader.

#### Scenario: Same effect as the command
- **WHEN** a module moves `T-1` to `in-review` through the API and `tix move T-1 in-review` runs on an identical copy, with the same clock and event ids
- **THEN** both trees are byte-identical and both results are equal

#### Scenario: Plain Node
- **WHEN** a script in a project with only the API package installed imports it and lists tickets with plain `node`
- **THEN** it works without a TypeScript loader

### Requirement: The API uses only what it is given

Root, mode, identity, base ref and time limits SHALL be arguments. The API SHALL NOT read environment variables for them, use the current directory, write to the standard streams, prompt, start an editor, end the process or send a network request of its own. `git` and `git lfs`, which an operation runs, keep their own configuration and network access, but SHALL NOT inherit variables that point git at another repository, such as `GIT_DIR` or `GIT_INDEX_FILE`. Warnings that Node itself prints when a module loads are not output of the API.

#### Scenario: Environment ignored
- **WHEN** `TIX_PERSON`, `TIX_ROOT` and `PI_SESSION_ID` are set in the process and a caller claims a ticket with another person and root
- **THEN** the caller's person and root are used and none of the variables has an effect

#### Scenario: Write without identity
- **WHEN** a caller moves a ticket without giving an identity
- **THEN** the operation fails with `no-identity` and writes nothing

#### Scenario: Called from a git hook
- **WHEN** `GIT_DIR` names another repository and a caller moves a ticket
- **THEN** only the opened repository is read and changed

#### Scenario: Relative root
- **WHEN** a caller opens a relative root
- **THEN** opening fails with `usage`

### Requirement: Opening finds the tickets tree

In git mode, opening SHALL use the superproject's working tree when the given directory is inside a submodule, else the repository's top level. In tree mode it SHALL use the given directory and start no `git` process. Opening SHALL fail with `not-a-ticket-repo` when there is no `tickets/config.yaml`; only `init` works without one. The handle SHALL expose the root it resolved. In tree mode `init`, `resolve`, `fetch` and a base ref SHALL fail with `usage`.

#### Scenario: Directory inside a submodule
- **WHEN** the given directory is inside a submodule of a repository that has tickets
- **THEN** the superproject's tickets are opened

#### Scenario: Tree without git
- **WHEN** a directory outside git holds `tickets/config.yaml` and is opened in tree mode
- **THEN** listing, moving and validating work and no `git` process starts

### Requirement: Identity of a write

A write SHALL take an identity with an optional explicit person, login name and session id. Without an identity argument it SHALL fail with `no-identity` and look nothing up. The session id SHALL be a lowercase UUID, else `usage`. An explicit person SHALL be a canonical `people` name or a configured bot, else `unknown-value`. Without one, the person SHALL be the first of: the `people` entry with the login name as alias, the entry with the git user name as alias, the git user name or the login name as is, with a warning. A login name is not needed for the git steps. In tree mode the git steps are skipped. A missing person, or one containing `@`, SHALL fail with `no-identity`. The recorded actor SHALL be the session id when one is given without an explicit person, else the person.

#### Scenario: Session claims for a person
- **WHEN** a caller with a session id and the login name `levente`, an alias of `Levente Kiss`, claims `T-1`
- **THEN** the `assign` event carries the session id as `actor` and `assignee: "Levente Kiss"`

#### Scenario: Alias as explicit person
- **WHEN** the explicit person is the alias `levente`
- **THEN** the write fails with `unknown-value` and writes nothing

#### Scenario: Only a git user name
- **WHEN** the identity is empty and the git user name is an alias of `Levente Kiss`
- **THEN** the write is recorded for `Levente Kiss`

#### Scenario: Malformed session id
- **WHEN** the session id is empty or an uppercase UUID
- **THEN** the write fails with `usage` and writes nothing

#### Scenario: Email rejected
- **WHEN** no alias matches and the git user name is `anna@example.com`
- **THEN** the write fails with `no-identity` and writes nothing

### Requirement: Failures are typed

A failing operation SHALL reject with an error that carries a stable code, a message and the structured details defined for that code. Policy warnings SHALL be part of the successful result. Each entry in `warnings` and `notices` SHALL be an object with a stable `code`, or the `rule` of a diagnostic, and the fields its operation defines. A cancelled operation SHALL reject with the code `cancelled`.

#### Scenario: Busy lock
- **WHEN** another writer holds the lock longer than the given time limit
- **THEN** the operation rejects with code `lock-busy` and writes nothing

#### Scenario: Warning is not an error
- **WHEN** a caller moves a `done` ticket to `todo`
- **THEN** the operation succeeds and its result contains the warning `move-backward`

### Requirement: Inputs are checked by the API

The API SHALL validate keys, ids, values, paths and URLs before using them in a file path or a subprocess argument, whatever the caller has checked. It SHALL perform no authorisation, and its documentation SHALL say so.

#### Scenario: Path in a key
- **WHEN** a caller asks for the ticket `../../etc/passwd`
- **THEN** the operation rejects with `usage` and no file outside the tickets tree is opened

#### Scenario: Option in a value
- **WHEN** a caller passes the base ref `--upload-pack=x`
- **THEN** the operation rejects with `usage` and no `git` process receives the value as an option

### Requirement: Concurrent use in one process is safe

Several callers in one process SHALL be able to use the same or different trees, with different identities, at the same time. Writes to one tree SHALL be serialised by the same lock that separate processes use.

#### Scenario: Two claims at once
- **WHEN** two callers in one process claim the unassigned ticket `T-1` for different people at the same time
- **THEN** exactly one succeeds, the other rejects with `assigned-to-other`, and `T-1` has one assignee

#### Scenario: Two repositories
- **WHEN** one process writes to two repositories at the same time
- **THEN** neither waits for the other's lock and each write carries its own caller's identity

### Requirement: No operation leaves the lock behind

When an operation settles, whether it succeeded, failed or was cancelled, it SHALL have released the write lock. The API SHALL offer no way to hold the lock across operations.

#### Scenario: Failure during a write
- **WHEN** replacing a derived file fails in a process that keeps running
- **THEN** the operation rejects with `io`, the tree is as before, and another process can write at once

### Requirement: A stopped worker does not block writers

When a worker thread is terminated while it holds the write lock, other writers SHALL be able to continue after at most 2 minutes, although the process still runs. Reads and searches SHALL hold no lock, apart from the re-check of `validate`.

#### Scenario: Worker terminated during a write
- **WHEN** a worker thread is terminated while it holds the lock and the process keeps running
- **THEN** another process can take the lock once it was idle for 2 minutes; if the interrupted write touched one folder its write succeeds, and if it touched several it fails with `conflict` until `validate --fix-derived` has completed the interrupted one

### Requirement: Cancelling never leaves a partial change

An operation SHALL accept a cancellation signal. Cancelled before its first write, it SHALL reject and leave the tree unchanged. After its first write to a ticket file it SHALL complete; the search index does not count, and a cancelled index update SHALL be rolled back. A cancelled `attach` SHALL remove its temporary copy, and a cancelled `fetch` SHALL stop the download.

#### Scenario: Cancelled while waiting
- **WHEN** a caller cancels a move that is waiting for the lock
- **THEN** the operation rejects promptly and the tree is unchanged

#### Scenario: Cancelled while writing
- **WHEN** a caller cancels a link between two tickets after the first folder was written
- **THEN** both folders contain the link

### Requirement: Edits detect a changed ticket

`show` SHALL return a revision of the ticket that covers its events, its static fields and its description, and `edit` SHALL accept it. It covers the edited ticket only, not a parent that a change of `parent` also touches. Comments and attachments are not covered. When the ticket changed since that revision, `edit` SHALL reject with `stale` and write nothing.

#### Scenario: Ticket changed in between
- **WHEN** a caller reads `T-1`, another caller moves it or changes its description by hand, and the first caller edits it with the revision it read
- **THEN** the edit rejects with `stale`

#### Scenario: Comment in between
- **WHEN** a caller reads `T-1`, another caller adds a note, and the first caller edits it with the revision it read
- **THEN** the edit succeeds and the note is kept

### Requirement: Search needs no setup

The API SHALL search the tickets of a tree without a prepared index, a kb configuration or a running pi session. It SHALL create and update what it needs itself, SHALL NOT add a file that git reports, and SHALL NOT change the project's kb index.

#### Scenario: Fresh clone
- **WHEN** a caller searches in a fresh clone that has no kb configuration
- **THEN** it gets matching tickets and `git status` stays clean

#### Scenario: Index place not writable
- **WHEN** the git directory is read-only
- **THEN** the search returns the same tickets as with a writable one

#### Scenario: Damaged index
- **WHEN** the index file was truncated or written with another index layout
- **THEN** the search rebuilds it and returns correct results

### Requirement: Search sees the current files

A search SHALL reflect the ticket files as they are when it starts, including uncommitted edits, a branch switch and deleted tickets. When it cannot update the index in time, or the files keep changing while it reads them, it SHALL say so in the result.

#### Scenario: Edit then search
- **WHEN** a note containing "zebra" is added to `T-1` and "zebra" is searched next
- **THEN** `T-1` is found

#### Scenario: Branch switch
- **WHEN** the checkout switches to a branch without `T-9` and a word of `T-9` is searched
- **THEN** `T-9` is not in the result

#### Scenario: Update blocked
- **WHEN** another process holds the index for longer than the wait limit
- **THEN** the search answers from the existing index with the notice `index-stale`

### Requirement: Search results are tickets

A search SHALL return at most one result per ticket, with key, title, status, status category, assignee, rank and the best matching text. It SHALL apply the ticket filters to each ticket's current state and the repository's search weights to the order. Tickets with identical text SHALL all be returned, and a filter SHALL NOT shorten the page while more tickets match. `limit` SHALL be a positive integer, 10 when not given. An empty query or a bad `limit` SHALL be rejected with `usage`.

#### Scenario: Comment match filtered by ticket state
- **WHEN** a word occurs only in the comments of the `done` ticket `T-1` and the filter asks for `todo` tickets
- **THEN** `T-1` is not in the result

#### Scenario: Several matches, one result
- **WHEN** a word occurs in the description and in two comments of `T-2`
- **THEN** the result contains `T-2` once

#### Scenario: Closed ticket ranks lower
- **WHEN** an open and a closed ticket have the same text and the closed state has weight 0.8
- **THEN** the open ticket comes first

#### Scenario: Same answer everywhere
- **WHEN** two modules search the same tree with the same query and filters
- **THEN** they get the same tickets in the same order

### Requirement: Search filters

Search SHALL accept filters `{field, op, value}` with the operators `eq`, `in`, `gte`, `lte` and `exists` on `status`, `status_category`, `type`, `priority`, `assignee`, `reporter`, `components`, `labels`, `referenced_modules`, `rank`, `changes`, `created`, `updated`, `resolved`, `parent`, `has_comments` and `theme`. A ticket SHALL match every filter. `list` SHALL accept the same filters.

#### Scenario: Date range
- **WHEN** the filter is `updated gte 2026-11-01`
- **THEN** only tickets updated on or after that date are returned

#### Scenario: Linked change
- **WHEN** the filter is `changes exists true`
- **THEN** only tickets with at least one linked change are returned

### Requirement: Filter operators fit the field

`eq`, `in` and `exists` SHALL be allowed on every field, except that `has_comments` allows only `eq` and `theme` only `eq` and `in`. `gte` and `lte` SHALL be allowed only on `rank` and dates. An empty value SHALL count as absent. `rank` SHALL be numeric, a date `YYYY-MM-DD`, `in` a non-empty list, and `exists` and `has_comments` a boolean. Anything else SHALL be rejected with `usage` naming the field.

#### Scenario: Operator not allowed
- **WHEN** the filter is `status gte todo`
- **THEN** the search rejects with `usage` naming `status`

### Requirement: Filter names follow the repository's config

A former name in a filter value SHALL be replaced by the current name, and an alias in `assignee` or `reporter` by the person's name, each with a warning naming both. A retired name SHALL be accepted. A value that is not in the list `config.yaml` defines for that field SHALL give a warning; fields without such a list, for example `labels`, SHALL give none. A field with a key role SHALL read the key that the repository binds to that role.

#### Scenario: Renamed priority
- **WHEN** `P1` was formerly `High` and the filter is `priority eq High`
- **THEN** tickets with `P1` are returned, with a warning naming `High` and `P1`

#### Scenario: Renamed key
- **WHEN** the repository binds the role `priority` to the key `severity` and the filter is `priority eq P1`
- **THEN** tickets with `severity: P1` are returned

### Requirement: Invalid tickets config stops a search

When `config.yaml` or its schema cannot be used, search SHALL reject with `validation-failed`, with the format's diagnostics and a `details.cause` for the first problem in this order: `config-unparseable`, `config-schema-unusable`, `config-invalid`.

#### Scenario: Config is not valid YAML
- **WHEN** `tickets/config.yaml` does not parse
- **THEN** the search rejects with `validation-failed`, cause `config-unparseable`, and a diagnostic naming that file

#### Scenario: Factor out of range
- **WHEN** a `search_weights` rule has factor 1.5, which the config schema rejects
- **THEN** the search rejects with cause `config-invalid`

### Requirement: Only ticket text is searched

The tickets guide, attached files, folders whose name is not a ticket key and files outside `tickets/` SHALL NOT produce or change a result.

#### Scenario: Attached Markdown file
- **WHEN** a word occurs only in a Markdown file attached to `T-1`
- **THEN** `T-1` is not in the result

### Requirement: Search is fast and can be stopped

With an existing index on 6,300 tickets, search SHALL finish within 1.5 s at p95 without filters and within 3 s with a filter. A cancelled search SHALL reject within 500 ms, also while the index is built or held by another process. Waiting for the index SHALL NOT block the event loop.

#### Scenario: Cancelled during the first build
- **WHEN** a caller cancels a search while the index is built for the first time
- **THEN** the search rejects within 500 ms, and the next search returns correct results

### Requirement: All words before some words

Tickets that contain every word of the query, in any combination of title, description and comments, SHALL rank before tickets that contain only some of them. Tickets that contain the words as typed SHALL come first, then those that contain other forms or longer words that begin with them. Common English words such as "the" SHALL be ignored unless the query has no other word. Upper and lower case and accents SHALL make no difference. Characters with a meaning in the index's query language SHALL be treated as text, and a part of the query without a letter or digit SHALL be ignored. A query without any word is an empty query.

#### Scenario: Words spread over a ticket
- **WHEN** `T-5` has "timeout" in its title and "login" only in a comment, `T-6` has "login" in its title but no "timeout", and "login timeout" is searched
- **THEN** `T-5` ranks before `T-6`

#### Scenario: Word cut short
- **WHEN** "validat" is searched and `T-7` contains "validation"
- **THEN** `T-7` is found

#### Scenario: Accents
- **WHEN** "vevo" is searched and `T-8` contains "Vevő"
- **THEN** `T-8` is found

#### Scenario: Query syntax as text
- **WHEN** `a"b OR (` is searched
- **THEN** the search succeeds and treats the input as words

### Requirement: Search by key

When the query is exactly one existing ticket key, ignoring case, that ticket SHALL be the first result if it matches the filters, whatever its search weight.

#### Scenario: Closed ticket by key
- **WHEN** `t-9` is searched, `T-9` is closed, and open tickets mention `T-9` in their text
- **THEN** `T-9` is the first result

### Requirement: Search by full title

Tickets whose title equals the query, ignoring case, accents and repeated spaces, SHALL rank before every other ticket except a key match, whatever their search weight.

#### Scenario: Closed ticket with a generic title
- **WHEN** the closed ticket `T-10` is titled "Validate names", many open tickets mention validating names, and "validate names" is searched
- **THEN** `T-10` is the first result

### Requirement: Damaged tickets do not stop a search

A search SHALL leave out a ticket whose state cannot be read, return the warning `{code: "ticket-unreadable", message, key, reason}`, and return the other matches.

#### Scenario: One damaged ticket
- **WHEN** `T-3` has unreadable frontmatter and a word that occurs in `T-3` and `T-4` is searched
- **THEN** the result contains `T-4`, and its warnings name `T-3`

### Requirement: Search does not affect writes

Ticket writes SHALL NOT read, update or wait for the search index.

#### Scenario: Write during an index build
- **WHEN** one process builds the index and another moves a ticket
- **THEN** the move does not wait for the build

### Requirement: Reads change nothing and follow no symlink

`show`, `list` and `validate` without a fix option SHALL create, change or delete no file, except that `validate` MAY take the write lock for a moment to re-check folders with errors. No operation SHALL follow a symlink at or below `tickets/`; it SHALL fail with `validation-failed` naming the path, or skip the ticket as damaged where it reads many. Loading the API SHALL NOT load the search database module; the first search does.

#### Scenario: Symlinked events file
- **WHEN** `T-1/events.jsonl` is a symlink to a file outside the tree and `T-1` is shown
- **THEN** the operation rejects with `validation-failed` naming the path, and the target is not opened

#### Scenario: Reading leaves the tree alone
- **WHEN** `show`, `list` and `validate` run on a tree
- **THEN** no file below the root was created, changed or deleted

### Requirement: Board read
The handle SHALL offer the read operation `board({keys?})`, usable in tree mode and without an identity, which takes no lock and writes nothing. It SHALL return the board config, one record per ticket in key order, the tickets without a card and the missing keys. A record SHALL carry the fields of a ticket summary plus `relationCount` and `commentCount`, built from the frontmatter of `ticket.md`, `relations.md` and `comments.md`. `events.jsonl` SHALL NOT be opened.

#### Scenario: Counts on a record
- **WHEN** `T-1` has 2 relations and 3 comments and `board()` runs
- **THEN** the record of `T-1` SHALL carry `relationCount: 2` and `commentCount: 3`

#### Scenario: Events are not read
- **WHEN** `board()` runs on a tree with an `events.jsonl` in every ticket folder
- **THEN** no `events.jsonl` SHALL be opened

### Requirement: Board read agrees with list
The ticket summary fields of a `board` record SHALL equal those of the entry `list` returns for the same ticket. `status`, `type` and `priority` SHALL be as written, also when they are a `formerly`, retired or unknown name. `board` SHALL NOT check tickets against the repo's ticket schemas.

#### Scenario: Former status
- **WHEN** state `review` carries `formerly: [in-review]` and `T-1/ticket.md` says `status: in-review`
- **THEN** `board` and `list` SHALL both return `status: "in-review"` for `T-1`

#### Scenario: Ticket that breaks its schema
- **WHEN** `T-2/ticket.md` parses but carries a key the repo's `ticket.json` does not allow
- **THEN** `T-2` SHALL have a record equal to its `list` entry plus the counts, and SHALL NOT be in `unreadable`

### Requirement: Board config
`board` SHALL return the active states in configured order with their categories, `initial`, `start`, `ready`, `labels` when configured, `stateRank` per active state, the active `priorities` in configured order, and `formerNames` for status, type and priority (former name → current name of an active entry).

#### Scenario: Retired state left out
- **WHEN** the workflow lists `blocked` with `retired: true`
- **THEN** neither `states` nor `stateRank` SHALL contain `blocked`

### Requirement: Board read with an unusable config
When `config.yaml` or its schema cannot be used, `board` SHALL reject with `validation-failed`, the format's diagnostics and the `details.cause` that a search gives, and SHALL read no ticket.

#### Scenario: Unusable config
- **WHEN** `config.yaml` carries a key its schema does not allow
- **THEN** `board()` SHALL reject with `validation-failed` and `details.cause: "config-invalid"`

### Requirement: Unreadable tickets
A ticket SHALL be listed in `unreadable` with its key and a plain-text reason, and SHALL have no record, when one of the three files cannot be read or parsed, or is a symlink or no regular file. The reason SHALL contain no file content. Other tickets SHALL be returned. When the system is out of file handles or memory, no ticket is at fault and `board` SHALL reject with `io`.

#### Scenario: One damaged ticket
- **WHEN** the frontmatter of `T-4/ticket.md` does not parse
- **THEN** `T-4` SHALL be in `unreadable` and every other ticket SHALL have a record

#### Scenario: Symlinked file
- **WHEN** `T-1/ticket.md` is a symlink to a file outside the repository
- **THEN** the target SHALL NOT be opened and `T-1` SHALL be in `unreadable`

#### Scenario: Out of file handles
- **WHEN** opening a ticket file fails with `EMFILE`
- **THEN** `board()` SHALL reject with `io`, and SHALL NOT list the ticket in `unreadable`

#### Scenario: Retired status
- **WHEN** state `blocked` is retired and `T-2/ticket.md` says `status: blocked`
- **THEN** `T-2` SHALL have a record with `status: "blocked"` and SHALL NOT be in `unreadable`

### Requirement: Board read by keys
With `keys`, `board` SHALL read only those tickets and the config. A requested key without a folder SHALL be listed in `missing`. A value that is no ticket key SHALL be rejected with `usage`.

#### Scenario: Refresh of one ticket
- **WHEN** `board({keys: ["T-1"]})` runs on a tree of 100 tickets
- **THEN** only files of `T-1`, `config.yaml` and the repo schemas SHALL be opened

#### Scenario: Deleted ticket
- **WHEN** `tickets/T-2/` does not exist and `board({keys: ["T-2"]})` runs
- **THEN** `missing` SHALL be `["T-2"]` and `tickets` SHALL be empty

### Requirement: Ticket preview
The handle SHALL offer the read operation `preview(key)`, returning the description, relations and latest comments of a ticket from `ticket.md`, `relations.md` and `comments.md`, never opening `events.jsonl`, with `partial` naming the shown and total description characters when cut, the comments shown and total, and the omitted sections `history`, `changes`, `prs`, `commits` and `attachments`.

#### Scenario: Long ticket
- **WHEN** `T-1` has a 29,116-character description and 25 comments
- **THEN** `preview("T-1")` SHALL return a description of at most 16,000 characters, the latest 20 comments, and `partial` with `description.total: 29116` and `comments: {shown: 20, total: 25}`

### Requirement: Ticket preview limits
A preview description SHALL be cut at the last line break before 16,000 characters (at 16,000 when it has none), closing an open code fence. Only the latest 20 comments SHALL be included, each cut at the last line break before 4,000 characters (at 4,000 when none) and marked `shortened`.

#### Scenario: Cut inside a code fence
- **WHEN** the cut falls inside a fenced code block
- **THEN** the returned description SHALL end with a closing fence

### Requirement: Whole-tree reads run in parallel
`board` without `keys` and `list` SHALL read tickets concurrently with a fixed upper limit, keeping the checks for symlinks, regular files and size before each read, and SHALL return results in key order. The result of `list` SHALL be the same as with one-by-one reads. On a generated tree of 6,322 tickets, `board()` in a fresh process SHALL finish in under 2 s on the CI runner.

#### Scenario: Same list result
- **WHEN** `list` runs on a tree with valid, damaged and symlinked tickets
- **THEN** its tickets and warnings SHALL equal those of one-by-one reading, in the same order

#### Scenario: First read of a large tree
- **WHEN** `board()` runs in a fresh process on the generated 6,322-ticket tree
- **THEN** it SHALL finish in under 2 s on the CI runner

#### Scenario: Cancelled read
- **WHEN** the signal is aborted during `board()`
- **THEN** the call SHALL reject with `cancelled`

### Requirement: Search result excerpt
The `snippet` of a search hit SHALL be a one-line excerpt of the field named in `field`: at most 200 characters, each run of whitespace shown as one space, plus `…` at each end where text was left out. A cut SHALL NOT split a character. It SHALL include the place of the first query word located in that field; when none is located, it SHALL be the start of the title. Escape sequences and invisible characters SHALL be left for the caller to remove.

#### Scenario: Match deep in a long description
- **WHEN** the only match of `zebra` is after the first 500 characters of a long description
- **THEN** `field` SHALL be `description`, and `snippet` SHALL contain the matched word and start and end with `…`

#### Scenario: Match across line breaks
- **WHEN** the text around the match holds line breaks and tabs
- **THEN** `snippet` SHALL be one line

#### Scenario: Short text
- **WHEN** the matching comment text is `zebra`
- **THEN** `snippet` SHALL be `zebra`, without `…`

#### Scenario: Emoji at the cut
- **WHEN** the 200-character limit falls inside an emoji
- **THEN** `snippet` SHALL hold the whole emoji or none of it
