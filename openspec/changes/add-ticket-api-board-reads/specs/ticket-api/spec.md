## ADDED Requirements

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
