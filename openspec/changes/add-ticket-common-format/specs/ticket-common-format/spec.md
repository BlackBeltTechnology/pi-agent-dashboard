## ADDED Requirements

### Requirement: Published format package

`@blackbelt-technology/pi-dashboard-ticket-cycle` SHALL publish the ticket JSON Schemas under `schemas/`, the per-repo templates under `templates/`, and a compiled format core importable from the package root by plain Node. The format core SHALL perform no filesystem writes and no network access. The package SHALL ship no pi extension and SHALL NOT depend on kb packages.

#### Scenario: Schema resolvable from the package
- **WHEN** a consumer resolves `@blackbelt-technology/pi-dashboard-ticket-cycle/schemas/ticket@1.json`
- **THEN** it SHALL get a JSON Schema whose `$id` is `urn:ticket-common:ticket@1`

#### Scenario: Format core loads from node_modules
- **WHEN** the packed package is installed into a scratch project and imported with plain `node`
- **THEN** the import SHALL succeed without a TypeScript loader

#### Scenario: Packed tarball carries the templates
- **WHEN** the package is packed
- **THEN** the tarball SHALL contain every file under `schemas/`, `templates/` and `.pi/skills/`, and the compiled format core

### Requirement: Format core API

The package root SHALL export: `parseFrontmatter`, `emitFrontmatter`, `parseEvents`, `fold`, `derive` and `regenerate` (folder → derived files), `readFolderState`, `evaluateCondition`, `searchWeight(state, rules)`, `kbFrontmatterConfig(config, existing?)`, `migrate(kind, value, from, to)`, `compareKeys`, `compareIds`, `compareStrings`, `slug`, `sanitizeFileName`, and `getSchema(kind, version)` for the bundled schema registry.

#### Scenario: Exports present
- **WHEN** the package root is imported
- **THEN** every export named by this requirement SHALL be a function

### Requirement: Tree check API

The package root SHALL export `checkTree(adapter, trackedFiles, options)` returning `Diagnostic[]`, each `{severity: "error" | "warning", file, line?, rule, message}`, and the `ReadAdapter` interface: read a file's bytes and report an entry's type (file, directory or symlink). `options` SHALL carry the optional comparison base (a second `ReadAdapter` with its tracked-file list), `allowIndexChange` and the smudged-hash byte budget.

#### Scenario: Valid tree yields no diagnostics
- **WHEN** `checkTree` runs over a valid fixture tree through a `ReadAdapter`
- **THEN** it SHALL return an empty array

### Requirement: Published schemas are frozen

The format core SHALL validate only against its bundled schemas and SHALL never compile a tree-supplied schema. Once published, a `<kind>@<N>.json` schema file SHALL never change byte-for-byte. Every bundled schema SHALL compile under strict ajv 2020-12.

#### Scenario: Published schema unchanged
- **WHEN** the package is built
- **THEN** the hash of every published `@N` schema file SHALL equal its recorded hash

### Requirement: Schema copies

`tickets/.schema/` SHALL hold a copy of every schema version the binding lists, plus `binding@1.json` (always required). Each copy SHALL be compared only with the bundled file of the same name. A missing copy, a copy differing from its bundled file, a copy with no bundled file of that name, and an extra copy (a name listed by no binding rule) SHALL be errors. Downstream, `tix migrate` removes stale copies after a switch.

#### Scenario: Stale copy after a switch
- **WHEN** the binding lists only a synthetic `ticket@2.json` and `tickets/.schema/ticket@1.json` remains
- **THEN** validation SHALL report an error naming `ticket@1.json`

#### Scenario: Extra schema copy
- **WHEN** `tickets/.schema/ticket@7.json` exists and no bundled `ticket@7.json` exists
- **THEN** validation SHALL report an error

#### Scenario: Missing schema copy
- **WHEN** the binding lists `event@1.json` and `tickets/.schema/event@1.json` is absent
- **THEN** validation SHALL report an error

### Requirement: Tickets tree layout

A conforming tree SHALL live at `tickets/` in the repository root and SHALL contain, among tracked files, only `AGENTS.md`, `config.yaml`, `.frontmatter.yaml`, `.schema/` (a copy of every schema version the binding lists), optionally `index.md`, and one folder per ticket named by its key.

#### Scenario: Unexpected tracked root file
- **WHEN** a tracked `tickets/notes.txt` exists
- **THEN** validation SHALL report an error

#### Scenario: Untracked noise ignored
- **WHEN** an untracked `tickets/.DS_Store` or `tickets/.lock` exists
- **THEN** validation SHALL NOT report it

### Requirement: Ticket folder contents

Each ticket folder SHALL contain `ticket.md` and `events.jsonl`. It SHALL contain `relations.md` exactly when at least one relation, change, PR or commit link is active after the fold, `comments.md` exactly when it has at least one comment, and `attachments.md` exactly when it has at least one attachment. Besides these files and an `attachments/` directory holding the ticket's Git LFS attachment files, no other tracked file SHALL exist in a ticket folder.

#### Scenario: Missing events file
- **WHEN** a ticket folder has `ticket.md` but no `events.jsonl`
- **THEN** validation SHALL report an error naming the folder

#### Scenario: Empty optional file
- **WHEN** a ticket has no comments but its folder contains `comments.md`
- **THEN** validation SHALL report an error

#### Scenario: Binary in a ticket folder
- **WHEN** a tracked `tickets/JNG-10/screenshot.png` exists
- **THEN** validation SHALL report an error

#### Scenario: Attachment file in the attachments directory
- **WHEN** a tracked `tickets/JNG-10/attachments/58123-screenshot.png` exists and `attachments.md` has its row
- **THEN** validation SHALL NOT report it as an unexpected file

### Requirement: Ticket keys

A ticket key SHALL match `^[A-Z][A-Z0-9]*-[0-9]+$`. A key whose prefix equals `config.yaml` `prefix` or appears in `local_prefixes` SHALL be local; every other key external. The `key` of every file in a ticket folder SHALL equal the folder name. Comment ids SHALL be `c-<digits>` or `n-<6 Crockford base32>`; attachment ids `a-<6 Crockford base32>` or digits.

#### Scenario: Single-letter prefix
- **WHEN** a folder is named `T-12` and `prefix` is `T`
- **THEN** the key SHALL be valid and local

#### Scenario: Key does not match folder
- **WHEN** `JNG-10/ticket.md` carries `key: JNG-11`
- **THEN** validation SHALL report an error

### Requirement: Imported folders

An imported folder SHALL be a folder with no `create` event or whose `create` carries `src`. In any other folder a `move` carrying `src` SHALL be an error, with or without a comparison base. With a comparison base, a new `create` event in a folder that exists on the base SHALL be an error.

#### Scenario: Source move in a created folder
- **WHEN** a folder's `create` carries no `src` and a later `move` carries `"src": "jira"`, and no comparison base is given
- **THEN** validation SHALL report an error

#### Scenario: Create added to a base folder
- **WHEN** validation runs with a base on which `JNG-10` exists without a `create`, and the branch appends a `create` to `JNG-10/events.jsonl`
- **THEN** validation SHALL report an error

### Requirement: Folders on the base branch never move

A ticket folder present on the comparison base SHALL NOT be renamed or deleted. A ticket not on the base MAY be renumbered by its producer, which rewrites that folder and every reference to it. With a comparison base, a `move` event carrying `src` that is new relative to the base SHALL be an error in a folder that exists on the base (imported history is written only once, by the import that adds the folder).

#### Scenario: Imported move added later
- **WHEN** validation runs with a base on which `JNG-10` exists and the branch appends to `JNG-10/events.jsonl` a `move` with `"src": "jira"`
- **THEN** validation SHALL report an error

#### Scenario: Import PR adds new folders
- **WHEN** validation runs with a base without `tickets/JNG-10` and the branch adds `JNG-10` whose moves carry `"src": "jira"`
- **THEN** validation SHALL NOT report a `src` error

#### Scenario: Base folder renamed
- **WHEN** validation runs with a base on which `JNG-10` exists and the tree has no `JNG-10`
- **THEN** validation SHALL report an error

### Requirement: Ticket file keys

`ticket@1` SHALL hold, in order: `schema`, `key`, `title`, `type`, `priority`, `parent`, `components`, `referenced_modules`, `labels`, `tags`, `fix_versions`, `rank`, `reporter`, `created`, `status`, `status_category`, `resolution`, `assignee`, `updated`, `resolved`, then optional `imported_from` and `aliases`. Required keys SHALL be written empty or `[]` when unknown; optional keys omitted when empty.

#### Scenario: Source example validates
- **WHEN** the source example `JNG-6440/ticket.md` is validated
- **THEN** it SHALL pass

#### Scenario: Optional key present empty
- **WHEN** `ticket.md` contains `aliases: []`
- **THEN** validation SHALL report an error

### Requirement: Frontmatter key types

Key types across all kinds SHALL be: lists of strings = `components`, `referenced_modules`, `labels`, `tags`, `fix_versions`, `aliases`, `children`, `changes`, `prs`, `commits`, every relation direction, `authors`, `themes`, `mimes`; non-negative integers, empty-able where unknown = `rank`, `count`, `total_bytes`, `tickets`, `open`, `done`; dates `YYYY-MM-DD` = `created`, `updated`, `resolved`, `first`, `last`; URI = `imported_from`; every other key a string.

#### Scenario: Partial date rejected
- **WHEN** `ticket.md` contains `updated: 2026-11`
- **THEN** validation SHALL report an error

#### Scenario: Scalar where a list is required
- **WHEN** `ticket.md` contains `labels: backend`
- **THEN** validation SHALL report an error

### Requirement: Other file keys

Derived files SHALL hold, in order: `relations@1` `schema`, `key`, `parent`, `children`, `changes`, `prs`, `commits`, then one list key per relation direction present (ordered by `compareStrings`); `comments@1` `schema`, `key`, `title`, `count`, `authors`, `themes`, `tags`, `first`, `last`; `attachments@1` `schema`, `key`, `count`, `mimes`, `total_bytes`. `index@1` SHALL hold `schema`, `project`, `tickets`, `open`, `done`; `guide@1` `schema`, `title`.

#### Scenario: Source examples validate
- **WHEN** the source examples `JNG-6450/relations.md` (neighbour columns removed) and `JNG-3459/comments.md` are validated
- **THEN** each SHALL pass

### Requirement: Event lines

Each `events.jsonl` line SHALL be one JSON object conforming to a bound `ticket/event@N`, with the common fields `id` (6 Crockford base32, unique per file), `ts` (`YYYY-MM-DDTHH:MM:SS(.fff)?Z`, UTC), `actor`, `op`, optional `src` ∈ `jira | github`. `actor` SHALL be a person display name, a configured bot name, or a session id matching `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`.

#### Scenario: Duplicate event id
- **WHEN** two lines of one `events.jsonl` carry the same `id`
- **THEN** validation SHALL report an error

#### Scenario: Unparseable line
- **WHEN** a line is not valid JSON
- **THEN** validation SHALL report an error with file and line number and continue with the other files

#### Scenario: Email-like or malformed actor
- **WHEN** an event's `actor` is `jane@example.com`
- **THEN** validation SHALL report an error, while a lowercase UUID actor SHALL be valid

### Requirement: Event id collisions

The same `id` on two lines of one `events.jsonl` with different content (e.g. after a union merge) SHALL be an id collision error. The producer whose event collides SHALL resolve it by writing its own event again with a new `id`. The union invariant does not cover collisions.

#### Scenario: Collision after a union merge
- **WHEN** a union merge leaves two lines with `id` `7K2M9P`, one `assign` and one `move`
- **THEN** validation SHALL report an id collision error naming both lines

### Requirement: Event op fields

Each event line SHALL carry exactly the fields of its `op` besides `id, ts, actor, op, src?`:

| op | fields |
|---|---|
| `create` | `status` |
| `move` | `from`, `to`, optional `resolution` |
| `assign` | `assignee` (`""` = unassign) |
| `edit` | `fields` (static key names changed) |
| `link` / `unlink` | one target: `rel` + `key` (+ `url`), `change` + `path`, `pr` (URL), `commit` (`<repo>@<sha>`) + `url` |

#### Scenario: Commit link accepted
- **WHEN** a `link` event carries `commit: "judo-tatami@3f2a9c1"`, a `url` and `"src": "github"`
- **THEN** the line SHALL be valid

#### Scenario: Two link targets
- **WHEN** a `link` event carries both `pr` and `change`
- **THEN** validation SHALL report an error

### Requirement: Create event

A folder SHALL have at most one `create`; it SHALL carry only `status`, and a `create` whose `status` is a `done`-category state SHALL be an error. An initial assignee SHALL be an `assign` event at the creation instant.

#### Scenario: Two create events
- **WHEN** a folder has two `create` events
- **THEN** validation SHALL report an error

#### Scenario: Create into done
- **WHEN** a `create` event carries `status: done` and `done` is a `done`-category state
- **THEN** validation SHALL report an error

### Requirement: Event versions are disjoint

`event@1` SHALL admit no `v` key (every `op` branch is closed); every later `event@N` SHALL require `v: N` (const), so event versions are disjoint and `migrate` selects lines by `v`.

#### Scenario: Version key in event@1
- **WHEN** an event line carries `"v": 1` and the binding lists only `event@1.json`
- **THEN** validation SHALL report an error

### Requirement: Closed event branches

Every `op` branch of `event@N` SHALL be a closed object listing the common fields (`id`, `ts`, `actor`, `op`, `src`) plus its own fields, with `additionalProperties: false` per branch and no `unevaluatedProperties` (for validator interop); a top-level `additionalProperties` SHALL NOT be relied on, since it does not see `oneOf` branch properties.

#### Scenario: Foreign field in a move
- **WHEN** a `move` line carries an `assignee` field
- **THEN** validation against `event@1` SHALL report an error

### Requirement: Event order

Events SHALL be folded in order of parsed instant, then `id` by code unit, with the `create` event first (a same-instant event sorts after it regardless of id). `created` SHALL be static and equal the `create` date when one exists.

#### Scenario: Out-of-order lines
- **WHEN** a later `move` is written before an earlier one
- **THEN** the folded `status` SHALL be the `to` of the later instant

#### Scenario: Imported ticket without create
- **WHEN** an imported folder has no `create` event and its first move is from `todo`
- **THEN** the fold SHALL start from `workflow.initial` and `created` SHALL be taken from `ticket.md`

### Requirement: State is the fold of events

The fold SHALL be: `status` = `to` of the last `move`, else `create.status`, else `workflow.initial`; `status_category` = its configured category; `assignee` = the last `assign`, else empty; `parent` = the folded `parent` link, else empty; `updated` = the latest date among events, comment headings and attachment rows.

#### Scenario: Comment bumps updated
- **WHEN** the last event is dated 2026-11-01 and a comment is dated 2026-11-05
- **THEN** `updated` SHALL be `2026-11-05`

### Requirement: Resolution and resolved

`resolution` SHALL be the `resolution` of the latest `move` into a `done`-category state; `resolved` SHALL be the date of the latest `move` into a `done`-category state while the folded status before it was not `done`-category. Both SHALL be empty while the folded status is not `done`-category.

#### Scenario: Reopen clears resolved
- **WHEN** a ticket moved to `done` on 2026-11-20 and to `todo` on 2026-11-22
- **THEN** `resolved` SHALL be empty and `status_category` SHALL be `todo`

#### Scenario: Done to cancelled
- **WHEN** a `done` ticket (resolution `Fixed`) moves to `cancelled` with resolution `Duplicate`
- **THEN** `resolution` SHALL be `Duplicate` and `resolved` SHALL keep the date of entering `done`

### Requirement: Links fold as a set

Links SHALL fold as a set keyed by `(direction, target)` for relations, `path` for changes, `pr` for PRs and `commit` for commits: the last `link`/`unlink` of a key in fold order SHALL win. `parent` SHALL be single-valued: a newer `parent` link replaces the previous one.

#### Scenario: Duplicate link from two branches
- **WHEN** two branches each append a `link` `blocks JNG-20` with different ids and the files are unioned by id
- **THEN** the fold SHALL contain `blocks: [JNG-20]` once and the folder SHALL be valid

#### Scenario: Two parent links latest wins
- **WHEN** a folder links `parent JNG-1` and later `parent JNG-2` without an `unlink`
- **THEN** the folded `parent` SHALL be `JNG-2`

### Requirement: Union of valid branches

The union (by event `id`) of two valid branches' events SHALL fold to a valid state; the merged tree SHALL be valid after re-derivation (`regenerate`), which the merging producer runs. Conflicts in derived files SHALL be resolved by regeneration, never by hand. Not covered: concurrent static-field edits, two branches re-parenting one ticket (asymmetric `child` link → error, fixed by an `unlink`), id collisions. Terminality SHALL be a per-`move` transition property only.

#### Scenario: Union of two valid branches stays valid
- **WHEN** branch A appends `todo → in-progress` and branch B appends `todo → in-progress` with a different id, and the files are unioned by id
- **THEN** the merged folder SHALL be valid after re-derivation

#### Scenario: Derived conflict resolved by regeneration
- **WHEN** a merge conflicts in `ticket.md` derived keys and the producer runs `regenerate` on the merged events
- **THEN** the folder SHALL be valid and the derived keys SHALL equal the fold of the merged events

### Requirement: Merge drivers

The `gitattributes` template SHALL carry `tickets/*/events.jsonl merge=union` and `tickets/*/comments.md merge=union` (git's built-in union driver) next to the LFS line. Regeneration SHALL re-sort comment blocks into canonical order, preserving each block's bytes.

#### Scenario: Comments unioned out of order
- **WHEN** a union merge appends branch B's comment block after branch A's newer one
- **THEN** `regenerate` SHALL reorder the blocks by `(created, compareIds)` with each block byte-identical

### Requirement: Per-event workflow transitions

A `move` event without `src` SHALL be valid when `from → to` is a configured transition, independent of the other events. A `move` with `src` SHALL be exempt only in an imported folder (see "Imported folders").

#### Scenario: Invalid local transition
- **WHEN** a `move` without `src` has `from: todo, to: done` and no such transition exists
- **THEN** validation SHALL report an error

#### Scenario: Imported move exempt
- **WHEN** the same move carries `"src": "jira"` in a folder without a `create` event
- **THEN** validation SHALL NOT report a transition error

### Requirement: Derived files agree with their folder

The derived `ticket.md` keys, facts line and `Parent:` line, the whole `relations.md`, and the `comments.md` / `attachments.md` frontmatter SHALL equal what the format core derives from that folder alone plus `config.yaml`, without rendering any neighbour's title or status.

#### Scenario: Stale status
- **WHEN** the last `move` sets `in-review` but `ticket.md` says `status: in-progress`
- **THEN** validation SHALL report an error naming the key and both values

#### Scenario: Neighbour change does not invalidate
- **WHEN** `JNG-20` moves to `done` and `JNG-10/relations.md` links `JNG-20`
- **THEN** `JNG-10` SHALL remain valid without being rewritten

#### Scenario: Byte-deterministic derivation
- **WHEN** a folder is derived twice, once with its event lines shuffled
- **THEN** both outputs SHALL be byte-identical

### Requirement: Semantic agreement

Derived-value agreement SHALL be semantic: frontmatter compared as parsed values, derived body parts against the derived body grammar after normalising line endings to LF and the trailing newline only. Derived rendering SHALL be fixed per schema version `@N`; a rendering change SHALL be a new version plus a migration.

#### Scenario: Equivalent frontmatter accepted
- **WHEN** a producer writes a derived list as a block list where the emitter would write an inline list, with equal values
- **THEN** validation SHALL NOT report a derived-value disagreement

#### Scenario: CRLF body accepted
- **WHEN** a derived `relations.md` body matches the grammar except for CRLF line endings
- **THEN** validation SHALL NOT report a derived-value disagreement

### Requirement: Facts and Parent lines

After `# <title>` and one blank line the facts line SHALL be `Created <c>` then ` · Updated <ts>` then ` · Resolved <ts>`, each only when present; `<c>` = the `create` `ts`, else the date-only `created`; `Updated` = the latest instant among events, comments and attachments; `Resolved` = the `ts` of the move that set `resolved`. When `parent` is set, the next line SHALL be `Parent: [<KEY>](../<KEY>/ticket.md)`.

#### Scenario: Facts line without create
- **WHEN** an imported folder has no `create` event, `created: 2026-11-16` and its last event at `2026-11-23T14:22:18Z`
- **THEN** the facts line SHALL be `Created 2026-11-16 · Updated 2026-11-23T14:22:18Z`

### Requirement: Instant precision

Every `<ts>` on the facts line SHALL be UTC `YYYY-MM-DDTHH:MM:SSZ` (fractions dropped). A comment heading's instant SHALL be its minute with `:00` seconds; an attachment row's instant SHALL be its `created` cell.

#### Scenario: Comment sets Updated
- **WHEN** the last event is at `2026-11-23T14:22:18.500Z` and a comment heading reads `2026-11-23 14:30`
- **THEN** the facts line SHALL carry `Updated 2026-11-23T14:30:00Z`

### Requirement: Relations body grammar

The `relations.md` body SHALL be `# Relations of <KEY>`, then these non-empty sections in order, each after a blank line: `## Parent` (`[<KEY>](<link>)`); `## Children` (`- [<KEY>](<link>)` lines); `## Links` (table `| relation | key |`); `## Changes` (table `| change | proposal |`); `## Pull requests` (`- <url>`); `## Commits` (`- [<repo>@<sha>](<url>)`). `<link>` SHALL be `../<KEY>/ticket.md` if local, else the `url`.

#### Scenario: Empty sections omitted
- **WHEN** a folder has only a `blocks JNG-20` link
- **THEN** the body SHALL hold `# Relations of <KEY>` and `## Links` with the row `| blocks | [JNG-20](../JNG-20/ticket.md) |` and no other section

### Requirement: Relations body rows

`## Links` rows SHALL be ordered by `compareStrings` of the direction, then `compareKeys` of the target, independent of `config.yaml` order. A `## Changes` proposal cell SHALL be `[<path>/proposal.md](../../<path>/proposal.md)`.

#### Scenario: Links row order
- **WHEN** a folder links `relates_to JNG-3`, `blocks JNG-10` and `blocks JNG-9`
- **THEN** the rows SHALL be `blocks JNG-9`, `blocks JNG-10`, `relates_to JNG-3`

### Requirement: Derived comments and attachments frontmatter

`comments.md` frontmatter SHALL derive `title` = `Comments on <KEY>`, `count`, `authors` (unique comment authors), `themes` (union of the comments' `themes:` lines), `tags` (mirroring `themes`), `first` / `last` (dates of the oldest / newest comment); the `themes:` lines inside comments are static data written on append. `attachments.md` frontmatter SHALL derive `count`, `mimes` (unique `type` cells) and `total_bytes` (sum of `size` cells).

#### Scenario: Comment themes union
- **WHEN** one comment has `themes: decision` and another `themes: decision, test`
- **THEN** the `comments.md` frontmatter SHALL carry `themes: [decision, test]`

### Requirement: Symmetric relations

A relation between two local tickets SHALL be a `link` event in each folder with its own direction (config pair `name`/`inverse`, self-inverse pairs allowed; parent/child as the built-in `parent`/`child`, where direction `child` maps to the `children` key). `parent` SHALL be single-valued (latest `parent` link wins) and `ticket.md` `parent` SHALL equal the folded `parent`.

#### Scenario: Half-written pair
- **WHEN** `JNG-10` links `blocks JNG-20` but `JNG-20` has no `is_blocked_by JNG-10`
- **THEN** validation SHALL report an error

#### Scenario: Self-inverse relation
- **WHEN** `relates_to` is its own inverse and both folders link each other with `relates_to`
- **THEN** validation SHALL pass

#### Scenario: Asymmetry after re-parent
- **WHEN** two branches re-parent `JNG-30` to `JNG-1` and to `JNG-2`, the files are unioned, and `JNG-30` folds to `parent: JNG-2` while `JNG-1` still links `child JNG-30`
- **THEN** validation SHALL report an asymmetry error, resolved by an `unlink` of `child JNG-30` in `JNG-1`

### Requirement: Relation targets

A local relation target SHALL exist as a folder, unless its `link` carries `url`, in which case a missing folder SHALL be a warning. An external target SHALL carry `url`; its facet value SHALL be the foreign key and its body link the URL.

#### Scenario: Dangling local link
- **WHEN** a `link` targets `JNG-99999` without `url` and no such folder exists
- **THEN** validation SHALL report an error

#### Scenario: Unresolvable imported target
- **WHEN** a `link` targets a deleted `JNG-500` with `url` and `"src": "jira"`
- **THEN** validation SHALL report a warning and no error

#### Scenario: External target without url
- **WHEN** a `link` targets `OTHER-5` without `url`
- **THEN** validation SHALL report an error

### Requirement: Untrusted URLs and paths

`pr`, `url` and `imported_from` values SHALL be `https:` URLs; any other scheme SHALL be an error. A change `path` SHALL match `^(?:[a-z0-9._-]+/)*openspec/changes/(?:archive/[0-9]{4}-[0-9]{2}-[0-9]{2}-)?[a-z0-9][a-z0-9-]*$` and SHALL contain no `..` segment, no leading `/` and no backslash.

#### Scenario: javascript URL rejected
- **WHEN** a `link` event carries `url: "javascript:alert(1)"`
- **THEN** validation SHALL report an error

#### Scenario: Parent-directory change path rejected
- **WHEN** a change `link` carries `path: "../other/openspec/changes/x"`
- **THEN** validation SHALL report an error

### Requirement: Tickets link openspec changes

A change link SHALL be a `link` event with `change` and the repo-relative `path` of the change directory; change relations SHALL be identified by `path`. Archiving SHALL be an `unlink` of the old path plus a `link` of `openspec/changes/archive/<date>-<name>`. `relations.md` SHALL list the paths under `changes` and a `## Changes` row linking `<path>/proposal.md`. A recorded path that does not exist SHALL be a warning.

#### Scenario: Per-module changes with one name
- **WHEN** a ticket links `feature-x` at `openspec/changes/feature-x` and at `modules/judo-tatami/openspec/changes/feature-x`
- **THEN** both SHALL be listed, and archiving one SHALL leave the other unchanged

#### Scenario: Archived change relinked
- **WHEN** the unlink + link pair for the archived path is appended
- **THEN** the derived row SHALL link `…/archive/2026-12-01-fix-x/proposal.md`

#### Scenario: Missing change path warns
- **WHEN** the recorded path is absent (e.g. uninitialised submodule)
- **THEN** validation SHALL report a warning and no error, and derivation SHALL be unchanged

### Requirement: Pull request and commit links

PR and commit links SHALL be `link` events; `relations.md` SHALL list them as `prs` and `commits` and in `## Pull requests` / `## Commits` body sections.

#### Scenario: PR rendered
- **WHEN** a folder has a `link` event with `pr: https://github.com/o/r/pull/7`
- **THEN** `relations.md` SHALL list the URL under `prs` and in `## Pull requests`

### Requirement: Flat frontmatter

Every `.md` under `tickets/` SHALL start with frontmatter holding only scalars and lists of scalars, in the key order of its kind. Literal `null`/`~`, nested maps, lists of objects, anchors and aliases SHALL be errors.

#### Scenario: Literal null rejected
- **WHEN** `ticket.md` contains `parent: null`
- **THEN** validation SHALL report an error, while `parent:` SHALL be valid

#### Scenario: Nested map rejected
- **WHEN** a frontmatter value is a nested map
- **THEN** validation SHALL report an error

### Requirement: YAML scalar typing

Frontmatter SHALL be read as YAML 1.2 core; standard validation SHALL use a YAML 1.2 parser (PyYAML is YAML 1.1; a Python producer uses e.g. ruamel.yaml). Dates SHALL be bare `YYYY-MM-DD`. A string-typed key SHALL hold a string after parsing. Strings SHALL be NFC-normalised before any comparison (people names, keys, themes, condition values).

#### Scenario: Norway problem
- **WHEN** a label is `NO` unquoted
- **THEN** it SHALL be read as the string `NO`

#### Scenario: YAML 1.1 boolean word quoted
- **WHEN** the emitter writes the label `yes` or the resolution `Off`
- **THEN** it SHALL write them double-quoted

#### Scenario: Numeric title must be quoted
- **WHEN** `title: 1234` or `labels: [True]` is unquoted
- **THEN** validation SHALL report an error

#### Scenario: Quoted date rejected
- **WHEN** `created: "2026-11-16"`
- **THEN** validation SHALL report an error

#### Scenario: NFC-equal names match
- **WHEN** `assignee` is `Róbert` in decomposed form and `people` lists `Róbert` in composed form
- **THEN** no people warning SHALL be reported

### Requirement: Plain scalars resolve alike

A plain scalar SHALL resolve to the same value under kb's parser and YAML 1.2 core: only `true`, `false`, `-?\d+` and `-?\d+\.\d+` MAY resolve to non-strings; any other plain scalar that YAML 1.2 core resolves to null, bool, int or float (e.g. `Null`, `NULL`, `True`, `+5`, `0x1f`, `0o17`, `1e3`, `.inf`, `.nan`) SHALL be an error, and the emitter SHALL double-quote such string values and every YAML 1.1 boolean word (`yes`, `no`, `on`, `off`, `y`, `n`, any case) used as a string.

#### Scenario: Null-like plain scalar rejected
- **WHEN** `ticket.md` contains `resolution: NULL`
- **THEN** validation SHALL report an error, while `resolution: "NULL"` SHALL be the string `NULL`

### Requirement: kb-safe frontmatter

Frontmatter SHALL stay within the profile kb's parser reads identically to YAML 1.2: one line per key; string scalars plain or double-quoted without `"` or `\` inside; no single-quoted scalars; no ` #` inside a plain scalar; an inline list only when no item value contains `,`, `#`, `"` or `'` (double-quoted items such as `"component:esm"` are allowed, the quotes delimit), else a block list; no folded or multi-line scalars. The format core's emitter SHALL produce only this profile.

#### Scenario: Escaped quote rejected
- **WHEN** `title: "Say \"hi\""`
- **THEN** validation SHALL report an error

#### Scenario: Comma in list item
- **WHEN** a component is `Model, Editor`
- **THEN** the emitter SHALL write `components` as a block list and the inline form SHALL be an error

#### Scenario: Long title on one line
- **WHEN** the emitter writes a 150-character title
- **THEN** the title SHALL be on one line

### Requirement: kb-safe scalars and items

A list item value SHALL be non-empty and SHALL NOT begin or end with whitespace, `"` or `'`. A plain scalar SHALL NOT begin with `#` or a YAML indicator (`-?:,[]{}&*!|>'"%@` or backtick); the emitter SHALL double-quote such strings (which still contain no `"` or `\`). An empty value SHALL appear only for an empty-able key.

#### Scenario: Empty list item
- **WHEN** `labels: [a, , b]`
- **THEN** validation SHALL report an error

#### Scenario: Quote-edged block item
- **WHEN** a block list item is `- 'x`
- **THEN** validation SHALL report an error

#### Scenario: Leading hash quoted
- **WHEN** the emitter writes the title `#42 crash`
- **THEN** it SHALL write `title: "#42 crash"`

### Requirement: Canonical emitter

The format core's emitter SHALL write canonical bytes: `key: value`; inline lists `[a, b]` without inner padding; block lists (`- item`) only when the kb-safe profile requires them; every `tags` item double-quoted, other values double-quoted only when needed; LF line endings; a trailing newline. The `yaml` dependency SHALL be pinned to an exact version.

#### Scenario: Canonical list bytes
- **WHEN** the emitter writes `labels` with values `a` and `b`
- **THEN** the line SHALL be `labels: [a, b]`

### Requirement: Closed versioned schemas

Each kind SHALL validate against a closed JSON Schema 2020-12 `ticket/<kind>@<N>` that a standard validator applies to the plain YAML 1.2 parse. The kinds SHALL be `guide`, `index`, `ticket`, `relations`, `comments`, `attachments`, `event`, `config` and `binding`. Repo-configured values SHALL NOT be enumerated in schemas; the tree check SHALL verify them, and relation keys, against `config.yaml`.

#### Scenario: Unknown key fails
- **WHEN** `ticket.md` contains `summary:`
- **THEN** validation SHALL report an error naming `summary`

#### Scenario: Standard validator accepts a valid tree
- **WHEN** every file of a valid fixture tree is parsed with a YAML 1.2 parser and validated with ajv 2020-12 + ajv-formats against the published schemas
- **THEN** every file SHALL pass, including files with empty required keys

#### Scenario: Misspelt relation key
- **WHEN** `relations.md` contains `blcoks: [JNG-20]`
- **THEN** the tree check SHALL report an error

#### Scenario: Tampered schema copy
- **WHEN** `tickets/.schema/ticket@1.json` differs from the bundled `ticket@1.json`
- **THEN** validation SHALL report an error and SHALL still validate against the bundled schema

### Requirement: Relation key pattern

`relations@1` SHALL list its reserved keys under `properties`, admit relation keys via `additionalProperties: <array subschema>`, and constrain every key by `propertyNames: {pattern: "^[a-z][a-z0-9_]*$"}`. Schema patterns SHALL stay within JSON Schema's interoperable regex subset (no lookaround), so RE2-based validators accept them.

#### Scenario: Reserved key not matched by the relation subschema
- **WHEN** `relations.md` carries `parent: JNG-1`
- **THEN** `parent` SHALL be validated as a string only, not against the relation-list subschema

#### Scenario: Upper-case relation key
- **WHEN** `relations.md` carries `Blocks: [JNG-20]`
- **THEN** validation against `relations@1` SHALL report an error

### Requirement: Schema versioning

A new key or breaking change SHALL require `@<N+1>` and a migration in the format core covering frontmatter, event lines and `config.yaml`. A `.frontmatter.yaml` rule MAY list several schemas; a file or event line SHALL be valid when it validates against one listed schema (and, for frontmatter, its `schema:` names it).

#### Scenario: Two versions during a switch
- **WHEN** a rule lists `ticket@1.json` and a synthetic `ticket@2.json` and the tree mixes both
- **THEN** both kinds of file SHALL validate

#### Scenario: Mixed event versions
- **WHEN** the events rule lists `event@1.json` and a synthetic `event@2.json` (requiring `v: 2`) and one file holds lines of both
- **THEN** every line SHALL validate against exactly one of them

#### Scenario: Migration round trip
- **WHEN** the synthetic migration rewrites a `@1` file to `@2`
- **THEN** the result SHALL validate against `@2`

### Requirement: Double schema binding

`tickets/.frontmatter.yaml` SHALL validate against `ticket/binding@1` and SHALL bind globs (`.md` files, `*/events.jsonl`, `config.yaml`) to schema paths relative to `tickets/`. With `closed: true` a `.md` matched by no rule SHALL be invalid, and a file's `schema:` SHALL name a schema of its rule.

#### Scenario: Unbound markdown file
- **WHEN** `tickets/JNG-10/notes.md` exists and no rule matches
- **THEN** validation SHALL report an error

#### Scenario: Schema key disagrees with rule
- **WHEN** `JNG-10/relations.md` carries `schema: ticket/ticket@1`
- **THEN** validation SHALL report an error

#### Scenario: Unknown binding key
- **WHEN** `.frontmatter.yaml` contains a `checks:` block
- **THEN** validation against `binding@1` SHALL report an error

### Requirement: Kind fixed by path

The binding is untrusted: the format core SHALL fix each file's kind by its path (`AGENTS.md` → guide, `index.md` → index, `*/ticket.md` → ticket, `*/relations.md` → relations, `*/comments.md` → comments, `*/attachments.md` → attachments, `*/events.jsonl` → event per line, `config.yaml` → config). A rule SHALL only select which versions of that kind are accepted; a rule naming a schema of another kind SHALL be an error.

#### Scenario: Binding swaps a kind
- **WHEN** `.frontmatter.yaml` binds `*/ticket.md` to `.schema/guide@1.json`
- **THEN** validation SHALL report an error and SHALL validate `ticket.md` files as kind `ticket`

### Requirement: Tags mirror grouping keys

`tags` SHALL contain prefixed `slug`s of the grouping keys of its kind: in `ticket.md` `component:`, `module:`, `label:` from `components`, `referenced_modules`, `labels`; in `comments.md` `theme:` from `themes`. Groups SHALL be in that order, sorted within a group by `compareStrings`, deduplicated, empty slugs dropped.

#### Scenario: Tag mirror
- **WHEN** `components: [Model Editor, ESM]` and `referenced_modules: [judo-tatami]`
- **THEN** `tags` SHALL be `["component:esm", "component:model-editor", "module:judo-tatami"]`

#### Scenario: Unsluggable label
- **WHEN** a label is `🚀`
- **THEN** no `label:` tag SHALL be written for it

### Requirement: Relations visible to kb

Every relation SHALL appear as a frontmatter key in `relations.md` and as a body link to `../<KEY>/ticket.md` (local) or its URL. `ticket.md` SHALL carry `Parent: [<KEY>](../<KEY>/ticket.md)` when `parent` is set.

#### Scenario: Body link present
- **WHEN** `relations.md` has `blocks: [JNG-20]`
- **THEN** its body SHALL link `../JNG-20/ticket.md`

### Requirement: Configuration file

`config.yaml` SHALL validate against `ticket/config@1` and define the workflow (states, initial, transitions, category map onto `todo | in-progress | done`, optional `labels`), resolutions, types, priorities (ordered highest first), relation pairs, `comment_themes`, `modules`, `people`, `bots` and `search_weights`; it SHALL hold no attachment configuration. Status, type, priority, resolution and relation keys used in tickets SHALL be values defined there.

#### Scenario: Unknown status
- **WHEN** `ticket.md` says `status: wip` and `wip` is no state
- **THEN** validation SHALL report an error

#### Scenario: Reserved relation name
- **WHEN** `config.yaml` defines a relation named `status`
- **THEN** `config.yaml` validation SHALL report an error

### Requirement: Reserved relation names

A relation name or inverse SHALL NOT be a key of any kind's schema (`ticket@1`, `relations@1`, `comments@1`, `attachments@1`, `index@1`, `guide@1`), a kb default searchable or facet key (`title`, `description`, `aliases`, `keywords`, `tags`, `status`, `author`, `category`, `date`), or `kb`.

#### Scenario: kb as a relation name
- **WHEN** `config.yaml` defines a relation named `kb`
- **THEN** `config.yaml` validation SHALL report an error

#### Scenario: Comments key as a relation name
- **WHEN** `config.yaml` defines a relation whose inverse is `authors`
- **THEN** `config.yaml` validation SHALL report an error

### Requirement: Configuration changes

A change to `config.yaml` SHALL be accompanied by regeneration of every affected folder in the same PR; the tree check SHALL report every resulting derived-value mismatch. Rendering SHALL NOT depend on the order of entries in `config.yaml`.

#### Scenario: Relation pairs reordered
- **WHEN** only the order of `relations` entries in `config.yaml` changes
- **THEN** no derived file SHALL change

#### Scenario: State renamed without regeneration
- **WHEN** a PR renames state `in-review` to `review` and regenerates no folder
- **THEN** validation SHALL report an error for every folder whose derived `status` was `in-review`

#### Scenario: Template workflow
- **WHEN** the template `config.yaml` is loaded
- **THEN** `blocked` SHALL be reachable from and to every open state, every open state SHALL reach `cancelled`, `cancelled` SHALL be terminal, and `done → todo` SHALL be allowed

### Requirement: Workflow labels

`config@1` SHALL admit an optional `workflow.labels` map from state to display string; every key SHALL be a configured state and every value a kb-safe string. The template `config.yaml` SHALL omit it.

#### Scenario: Label for an unknown state
- **WHEN** `workflow.labels` has the key `wip` and `wip` is no state
- **THEN** `config.yaml` validation SHALL report an error

### Requirement: Safe comment themes

A `comment_themes` `pattern` SHALL be `|`-separated literal phrases, never a regular expression: at most 200 characters and at most 32 phrases. A theme SHALL match a comment when any phrase occurs as a whole word, case-insensitively, after NFC normalisation and lowercasing of phrase and text; a word boundary is the start or end of the text or a character outside `[\p{L}\p{N}_]`. The matcher SHALL run in linear time and SHALL read at most the first 64 KiB of a comment.

#### Scenario: Whole-word phrase match
- **WHEN** a theme pattern is `decided|decision` and a comment says `Decision: keep JNG`
- **THEN** the theme SHALL match, while a comment saying `undecided` SHALL NOT

#### Scenario: Regex syntax is literal
- **WHEN** a theme pattern is `(a+)+$`
- **THEN** it SHALL match only the literal text `(a+)+$` and SHALL run in linear time

#### Scenario: Too many phrases
- **WHEN** a theme pattern has 33 phrases
- **THEN** `config.yaml` validation SHALL report an error

### Requirement: People and modules

People values (`reporter`, `assignee`, comment authors, `authors`, person `actor`s) SHALL be display names, compared after NFC normalisation; a value containing `@` SHALL be an error; a name resolvable neither through `people` nor `bots` SHALL be a warning; session-id actors SHALL NOT be checked. `referenced_modules` SHALL be sorted, unique, `[]` when unknown; a value not in `modules` SHALL be a warning.

#### Scenario: Email as person
- **WHEN** `assignee: jane@example.com`
- **THEN** validation SHALL report an error

#### Scenario: Bot author
- **WHEN** a comment author is `pi-agent` and `bots` lists it
- **THEN** no people warning SHALL be reported

#### Scenario: Unknown module warns
- **WHEN** `referenced_modules: [old-repo]` and `old-repo` is not in `modules`
- **THEN** validation SHALL report a warning and no error

### Requirement: Rank

`ticket.md` SHALL carry `rank`, a non-negative integer, empty when unranked.

#### Scenario: Negative rank
- **WHEN** `rank: -5`
- **THEN** validation SHALL report an error

### Requirement: Condition evaluator

One evaluator SHALL serve `search_weights` and ticket filters over folder state (`ticket.md` frontmatter plus `relations.md` relation keys, `ticket.md` winning on shared keys); all conditions of a rule SHALL hold. On list fields eq/in SHALL match any element; values SHALL coerce by declared type; strings SHALL compare case-insensitively after trimming; an empty value SHALL match no eq/in/gte/lte.

#### Scenario: List field
- **WHEN** a filter is `{components: ESM}` and the ticket has `components: [ESM, Runtime]`
- **THEN** it SHALL match

#### Scenario: Numeric range
- **WHEN** a filter is `{rank: {lte: 3000}}` and `rank: 2000`
- **THEN** it SHALL match, and a ticket with empty `rank` SHALL NOT

#### Scenario: Case-insensitive match
- **WHEN** a condition tests `status_category: Done`
- **THEN** it SHALL match a ticket whose `status_category` is `done`

### Requirement: Condition grammar

A condition SHALL be exactly one of `{<field>: v}`, `{<field>: {in: [...]}}`, `{<field>: {gte: v}}`, `{<field>: {lte: v}}`, `{<field>: {exists: true|false}}`, `exists` meaning a non-empty value; any other shape SHALL be an error.

#### Scenario: Bare operator rejected
- **WHEN** a `search_weights` rule uses `changes: exists`
- **THEN** `config.yaml` validation SHALL report an error

### Requirement: Search weights

`search_weights` SHALL be ordered `{when, factor}` rules, first match wins, `factor` in `(0, 1]`, unmatched = 1.0. The template SHALL default to `{status_category: done, changes: {exists: true}} → 0.6`, then `{status_category: done} → 0.8`.

#### Scenario: First rule wins
- **WHEN** a `done` ticket links a change
- **THEN** its factor SHALL be 0.6; a `done` ticket without change 0.8; an open ticket 1.0

#### Scenario: Factor above one rejected
- **WHEN** a rule has `factor: 1.5`
- **THEN** `config.yaml` validation SHALL report an error

### Requirement: Comments

`comments.md` SHALL hold one heading per comment matching `^### YYYY-MM-DD HH:MM · <author> · <id>$` (UTC), ordered by `(created, id)` with numeric-aware ids, optionally followed by a `themes:` line; title `Comments on <KEY>`. Comment ids SHALL be unique per file. With a comparison base, a changed or removed existing comment SHALL be an error.

#### Scenario: Duplicate comment id
- **WHEN** two headings carry the same id
- **THEN** validation SHALL report an error

#### Scenario: Author containing the separator
- **WHEN** the author is `Anna · QA`
- **THEN** the heading SHALL parse with that author and the id after the last separator

#### Scenario: Edited comment
- **WHEN** an existing comment's body differs from the base
- **THEN** validation SHALL report an error

### Requirement: Comment headings outside fences

Comment headings SHALL be recognised, and headings of level ≤ 3 inside a comment body demoted to level 4, only outside fenced code blocks.

#### Scenario: Heading-shaped line inside a fence
- **WHEN** a comment body holds a fenced block containing `### 2026-01-01 10:00 · X · c-1`
- **THEN** it SHALL stay body text, neither parsed as a comment nor demoted

### Requirement: Attachments in Git LFS

`attachments.md` SHALL list `id | file | location | size | type | sha256 | author | created`, `location` being `attachments/<attachment id>-<sanitizeFileName(name)>`, `repo:<path>@<sha>` or a URL. A stored attachment SHALL live at `tickets/<KEY>/attachments/<attachment id>-<sanitizeFileName(name)>` and SHALL never be overwritten. Git LFS tracking of that path is a recommendation; the pointer-agreement rule applies whenever the file is an LFS pointer.

#### Scenario: Stored attachment row
- **WHEN** `attachments.md` of `JNG-6440` lists attachment `58123` with location `attachments/58123-screenshot.png`
- **THEN** the file SHALL be `tickets/JNG-6440/attachments/58123-screenshot.png`

### Requirement: Attachment table cells

Attachment table cells SHALL escape `|` as `\|`. The `created` cell SHALL be UTC `YYYY-MM-DDTHH:MM:SSZ`.

#### Scenario: Minute-precision created cell
- **WHEN** an attachment row's `created` is `2026-11-16 10:00`
- **THEN** validation SHALL report an error

### Requirement: Attachment location confined

A relative attachment `location` SHALL match `^attachments/<id>-<sanitizeFileName(file)>$` for its row and SHALL be in the tracked-file list.

#### Scenario: Location escapes the folder
- **WHEN** an attachment row's `location` is `attachments/../../JNG-11/ticket.md`
- **THEN** validation SHALL report an error and SHALL NOT read that path

### Requirement: LFS policy templates

The package SHALL ship templates for the root `.gitattributes` line `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text` and the root `.lfsconfig` entry `[lfs] fetchexclude = tickets/**`. The `.lfsconfig` template SHALL carry no `url`; an LFS server URL is added only by `tix init --lfs-url`.

#### Scenario: Templates carry the LFS lines
- **WHEN** the packed package's `templates/` is read
- **THEN** it SHALL contain the `.gitattributes` tracking line and the `.lfsconfig` `fetchexclude` entry, and the `.lfsconfig` template SHALL contain no `url` key

### Requirement: LFS policy recommendation

The LFS policy SHALL be documented as a recommendation only: tracking pattern, `.lfsconfig`, any LFS server (the git host's by default, a separate one via optional `lfs.url`), attachment access = the LFS server's access, files never overwritten, content scan before staging, quota owned by whoever runs the LFS server, and a separate LFS server backed up on its own because it holds the only copy of the bytes.

#### Scenario: Guide states the policy as a recommendation
- **WHEN** the packed package's `templates/tickets-guide.md` is read
- **THEN** it SHALL describe the LFS policy as a recommendation, including the optional `lfs.url` and the backup note for a separate LFS server

### Requirement: Attachment pointer agreement

For every `attachments/` row the file SHALL exist at the row's path (as LFS pointer or content), and the row's `sha256` and `size` SHALL equal the pointer's oid and size. The format core SHALL check this without downloading: it reads the pointer, or hashes a smudged file by streaming up to a byte budget (default 64 MiB, configurable); a smudged file above the budget SHALL be a warning "not verified".

#### Scenario: Pointer oid differs from the row
- **WHEN** an `attachments/` row's `sha256` differs from the `oid sha256:` of the LFS pointer at its path
- **THEN** validation SHALL report an error without downloading the object

#### Scenario: Smudged file is hashed
- **WHEN** the file at an `attachments/` row's path is the downloaded content, not a pointer
- **THEN** validation SHALL hash it and report an error when its sha256 or size differs from the row

#### Scenario: Smudged file above the budget
- **WHEN** a smudged attachment is 200 MiB and the budget is the default
- **THEN** validation SHALL report a "not verified" warning and no error

#### Scenario: Missing attachment file
- **WHEN** an `attachments/` row's path holds no file
- **THEN** validation SHALL report an error naming the row

### Requirement: Determinism

No file under `tickets/` SHALL contain a generation timestamp or tool version. All timestamps SHALL be UTC (comment headings `YYYY-MM-DD HH:MM` UTC). Orders SHALL be: events `(instant, id)` with `create` first; relation keys by `compareStrings`, their values by `compareKeys`; comments and attachments by `(created, compareIds)`; `tags` grouped as in "Tags mirror grouping keys"; every other set-valued list by `compareStrings`.

#### Scenario: Regenerate is a no-op
- **WHEN** every derived file of a valid tree is re-derived
- **THEN** no file SHALL change

#### Scenario: Numeric key order
- **WHEN** a ticket links `JNG-10` and `JNG-9`
- **THEN** `JNG-9` SHALL be listed first

### Requirement: Pinned comparison helpers

The format core SHALL expose and use, on NFC-normalised strings: `compareStrings` (UTF-16 code unit, never locale); `compareKeys` (prefix by `compareStrings`, then number numerically); `compareIds` (prefix, then digits numerically when both are digits, else `compareStrings`).

#### Scenario: compareKeys vectors
- **WHEN** `compareKeys` orders `JNG-10`, `JNG-9`, `ABC-100`
- **THEN** the order SHALL be `ABC-100`, `JNG-9`, `JNG-10`

#### Scenario: compareIds vectors
- **WHEN** `compareIds` orders `c-100000`, `c-99999`, `n-0000AB`
- **THEN** the order SHALL be `c-99999`, `c-100000`, `n-0000AB`

#### Scenario: compareStrings vectors
- **WHEN** `compareStrings` orders `b`, `B`, `ä`, `a`
- **THEN** the order SHALL be `B`, `a`, `b`, `ä`

### Requirement: Pinned name helpers

The format core SHALL expose and use `slug` (NFKD, drop combining marks, lowercase, each run of characters outside `[a-z0-9]` → `-`, trim `-`; an empty slug is dropped) and `sanitizeFileName` (each character outside `[A-Za-z0-9._-]` → `_`; see "sanitizeFileName edge cases").

#### Scenario: slug vectors
- **WHEN** `slug` is applied to `Model Editor`, `Café Crème`, `--ESM--`, `🚀`
- **THEN** the results SHALL be `model-editor`, `cafe-creme`, `esm` and empty (dropped)

#### Scenario: sanitizeFileName vectors
- **WHEN** `sanitizeFileName` is applied to `my file (1).png` and to a 150-character name ending in `.png`
- **THEN** the results SHALL be `my_file__1_.png` and a 100-character name ending in `.png`

### Requirement: sanitizeFileName edge cases

An empty, `.` or `..` result SHALL become `_`. The extension SHALL be the suffix after the last `.` when that dot is not at index 0 and the suffix is 1–16 characters; with an extension the stem SHALL be truncated so the whole is ≤ 100 characters, otherwise the whole SHALL be truncated to 100.

#### Scenario: Dotfile and dot names
- **WHEN** `sanitizeFileName` is applied to `.gitignore` and to `..`
- **THEN** the results SHALL be `.gitignore` and `_`

#### Scenario: Long name with extension
- **WHEN** it is applied to a 120-character name ending in `.png`
- **THEN** the result SHALL be the first 96 characters of the stem followed by `.png`

#### Scenario: Suffix too long to be an extension
- **WHEN** it is applied to a 90-character stem, a `.` and a 30-character suffix
- **THEN** the result SHALL be the first 100 characters of the whole name

### Requirement: Validation diagnostics

The format core SHALL check a tree, given a read adapter and the tracked-file list, and return diagnostics `{severity: error | warning, file, line?, rule, message}` without throwing. Conflict markers in `events.jsonl`, in frontmatter, or outside fenced code SHALL be errors.

#### Scenario: Conflict markers
- **WHEN** `events.jsonl` contains a `<<<<<<<` line
- **THEN** validation SHALL report an error

#### Scenario: Conflict text in a fenced block
- **WHEN** a ticket description quotes `<<<<<<< HEAD` inside a fenced code block
- **THEN** validation SHALL NOT report it

### Requirement: Bounded untrusted input

Frontmatter over 64 KiB, event lines over 16 KiB and any non-attachment file under `tickets/` over 8 MiB SHALL be errors. Every read SHALL go through the read adapter; the core SHALL open no path itself. The read adapter SHALL report each entry's type; symlinks SHALL never be followed, and a symlink under `tickets/` SHALL be an error.

#### Scenario: Hostile input
- **WHEN** a file carries a 1 MiB frontmatter block or a YAML alias bomb
- **THEN** the check SHALL return an error diagnostic within a bounded time and SHALL NOT throw

#### Scenario: Oversized ticket file
- **WHEN** a `comments.md` is 9 MiB
- **THEN** validation SHALL report an error without parsing it

#### Scenario: Symlink in the tree
- **WHEN** `tickets/JNG-10/comments.md` is a symlink
- **THEN** validation SHALL report an error and SHALL NOT read its target

### Requirement: Generated index

With a comparison base a changed (added, modified or deleted) `index.md` SHALL be an error unless the caller passes `allowIndexChange` (used only by the CI reindex job); adding `index.md` together with the initial `tickets/` tree (the base has no `tickets/`) SHALL be allowed without it. `index.md` content SHALL be checked by schema only.

#### Scenario: Reindex job changes index.md
- **WHEN** `index.md` differs from the base and the caller passes `allowIndexChange`
- **THEN** validation SHALL NOT report an `index.md` change error

#### Scenario: Initial tree with index.md
- **WHEN** the base has no `tickets/` and the branch adds the tree including `index.md`, without `allowIndexChange`
- **THEN** validation SHALL NOT report an `index.md` change error

#### Scenario: Deleted index.md
- **WHEN** the base has `tickets/index.md`, the branch deletes it, and no `allowIndexChange` is passed
- **THEN** validation SHALL report an error

### Requirement: Tree check performance

A full check of a tree of about 6,320 tickets with LFS pointers only (no smudged hashing) SHALL complete within 60 s on a CI runner.

#### Scenario: Performance budget
- **WHEN** a generated tree of 6,320 tickets with LFS pointer attachments is checked on a CI runner
- **THEN** the check SHALL complete within 60 s

### Requirement: kb facet configuration

The format core SHALL derive the `frontmatter` object (`searchableKeys`, `facetKeys`) of a ticket repo's kb config from `config.yaml`, unioned with an existing project list. `searchableKeys` SHALL be the kb defaults (`title`, `description`, `aliases`, `keywords`) ∪ `title`, `key`, `aliases`. When an existing entry has the same key with a different `type`, the ticket-declared type SHALL win.

#### Scenario: Existing facets kept
- **WHEN** the existing project list contains `{ key: "team" }`
- **THEN** the derived list SHALL still contain it, plus `tags`, `status`, `author`, `category`, `date`

#### Scenario: Ticket type wins
- **WHEN** the existing project list contains `{ key: "rank" }` without a type
- **THEN** the derived list SHALL contain `rank` once, typed `number`

### Requirement: Facet key list

`facetKeys` SHALL be exactly, in order: `tags`, `status`, `author`, `category`, `date` (`date`); `schema`, `key`, `type`, `status_category`, `resolution`, `priority`, `parent`, `children`, `components`, `referenced_modules`, `labels`, `themes`, `authors`, `assignee`, `reporter`; `created`, `updated`, `resolved`, `first`, `last` (`date`); `count`, `rank`, `total_bytes` (`number`); `changes`, `prs`, `commits`; each relation direction by `compareStrings`, once; then remaining existing entries.

#### Scenario: Relation directions included once
- **WHEN** `config.yaml` defines `blocks` / `is_blocked_by`
- **THEN** the derived `facetKeys` SHALL contain both exactly once

### Requirement: Keys that are not facets

`title`, `aliases`, `fix_versions`, `imported_from`, `mimes`, `project`, `tickets`, `open` and `done` SHALL NOT be derived facet keys.

#### Scenario: No facet for fix_versions
- **WHEN** `kbFrontmatterConfig` runs on the template `config.yaml` with no existing list
- **THEN** `facetKeys` SHALL contain no `fix_versions`, `title` or `imported_from` entry

### Requirement: Guide warns about DOX

The `tickets/AGENTS.md` guide template and the format skill SHALL state that DOX lint `--fix` must not run over `tickets/`, and the guide SHALL contain no `| File | Purpose |` table. The guide SHALL carry the routing row: find a ticket or ask about ticket state → `ticket_handling` (`ticket_search`).

#### Scenario: Guide content
- **WHEN** the guide template is read
- **THEN** it SHALL contain the DOX warning, the `ticket_handling` / `ticket_search` routing row and no `| File | Purpose |` header
