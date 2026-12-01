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
- **THEN** the tarball SHALL contain every file under `schemas/` and `templates/` and the compiled format core

### Requirement: Tickets tree layout

A conforming tree SHALL live at `tickets/` in the repository root and SHALL contain, among tracked files, only `AGENTS.md`, `config.yaml`, `.frontmatter.yaml`, `.schema/` (a copy of every published schema), optionally `index.md`, and one folder per ticket named by its key.

#### Scenario: Unexpected tracked root file
- **WHEN** a tracked `tickets/notes.txt` exists
- **THEN** validation SHALL report an error

#### Scenario: Untracked noise ignored
- **WHEN** an untracked `tickets/.DS_Store` or `tickets/.lock` exists
- **THEN** validation SHALL NOT report it

### Requirement: Ticket folder contents

Each ticket folder SHALL contain `ticket.md` and `events.jsonl`, and SHALL contain `relations.md`, `comments.md` or `attachments.md` exactly when the ticket has at least one relation, comment or attachment. No other tracked file SHALL exist in a ticket folder.

#### Scenario: Missing events file
- **WHEN** a ticket folder has `ticket.md` but no `events.jsonl`
- **THEN** validation SHALL report an error naming the folder

#### Scenario: Empty optional file
- **WHEN** a ticket has no comments but its folder contains `comments.md`
- **THEN** validation SHALL report an error

#### Scenario: Binary in a ticket folder
- **WHEN** a tracked `tickets/JNG-10/screenshot.png` exists
- **THEN** validation SHALL report an error

### Requirement: Ticket keys

A ticket key SHALL match `^[A-Z][A-Z0-9]*-[0-9]+$`. A key whose prefix equals `config.yaml` `prefix` or appears in `local_prefixes` SHALL be local; every other key external. The `key` of every file in a ticket folder SHALL equal the folder name. Comment ids SHALL be `c-<digits>` or `n-<6 Crockford base32>`; attachment ids `a-<6 Crockford base32>` or digits.

#### Scenario: Single-letter prefix
- **WHEN** a folder is named `T-12` and `prefix` is `T`
- **THEN** the key SHALL be valid and local

#### Scenario: Key does not match folder
- **WHEN** `JNG-10/ticket.md` carries `key: JNG-11`
- **THEN** validation SHALL report an error

### Requirement: Folders on the base branch never move

A ticket folder present on the comparison base SHALL NOT be renamed or deleted. A ticket not on the base MAY be renumbered by its producer, which rewrites that folder and every reference to it.

#### Scenario: Base folder renamed
- **WHEN** validation runs with a base on which `JNG-10` exists and the tree has no `JNG-10`
- **THEN** validation SHALL report an error

### Requirement: Ticket file keys

`ticket@1` SHALL hold, in order: `schema`, `key`, `title`, `type`, `priority`, `parent`, `components`, `referenced_modules`, `labels`, `tags`, `fix_versions`, `rank`, `reporter`, `created`, `status`, `status_category`, `resolution`, `assignee`, `updated`, `resolved`, then optional `imported_from` and `aliases`. Types are given in design D2. Required keys SHALL be written empty or `[]` when unknown; optional keys omitted when empty.

#### Scenario: Source example validates
- **WHEN** the source example `JNG-6440/ticket.md` is validated
- **THEN** it SHALL pass

#### Scenario: Optional key present empty
- **WHEN** `ticket.md` contains `aliases: []`
- **THEN** validation SHALL report an error

### Requirement: Other file keys

Derived files SHALL hold, in order: `relations@1` `schema`, `key`, `parent`, `children`, `changes`, `prs`, `commits`, then one list key per relation direction present; `comments@1` `schema`, `key`, `title`, `count`, `authors`, `themes`, `tags`, `first`, `last`; `attachments@1` `schema`, `key`, `count`, `mimes`, `total_bytes`. `index@1` SHALL hold `schema`, `project`, `tickets`, `open`, `done`; `guide@1` `schema`, `title`.

#### Scenario: Source examples validate
- **WHEN** the source examples `JNG-6450/relations.md` (neighbour columns removed) and `JNG-3459/comments.md` are validated
- **THEN** each SHALL pass

### Requirement: Event lines

Each `events.jsonl` line SHALL be one JSON object conforming to a bound `ticket/event@N`: `id` (6 Crockford base32, unique per file), `ts` (`YYYY-MM-DDTHH:MM:SS(.fff)?Z`), `actor`, `op` ∈ `create | move | assign | link | unlink | edit` with exactly that op's fields (`move` carries `from` and `to`), optional `src` ∈ `jira | github`. A `link`/`unlink` SHALL carry exactly one target: `rel`+`key` (+`url`), `change`+`path`, `pr`, or `commit`+`url`. A folder SHALL have at most one `create`.

#### Scenario: Duplicate event id
- **WHEN** two lines of one `events.jsonl` carry the same `id`
- **THEN** validation SHALL report an error

#### Scenario: Unparseable line
- **WHEN** a line is not valid JSON
- **THEN** validation SHALL report an error with file and line number and continue with the other files

#### Scenario: Commit link accepted
- **WHEN** a `link` event carries `commit: "judo-tatami@3f2a9c1"`, a `url` and `"src": "github"`
- **THEN** the line SHALL be valid

#### Scenario: Two create events
- **WHEN** a folder has two `create` events
- **THEN** validation SHALL report an error

### Requirement: State is the fold of events

State SHALL be the fold of a folder's events ordered by instant then `id`, `create` first, as defined in design D4: `status` from the last move (else `create`, else `workflow.initial`); `resolution` and `resolved` from moves into `done`-category states, empty while not `done`; `assignee` from the last `assign`; `updated` the latest date among events, comments and attachments. `created` SHALL be static and equal the `create` date when one exists.

#### Scenario: Out-of-order lines
- **WHEN** a later `move` is written before an earlier one
- **THEN** the folded `status` SHALL be the `to` of the later instant

#### Scenario: Reopen clears resolved
- **WHEN** a ticket moved to `done` on 2026-11-20 and to `todo` on 2026-11-22
- **THEN** `resolved` SHALL be empty and `status_category` SHALL be `todo`

#### Scenario: Done to cancelled
- **WHEN** a `done` ticket (resolution `Fixed`) moves to `cancelled` with resolution `Duplicate`
- **THEN** `resolution` SHALL be `Duplicate` and `resolved` SHALL keep the date of entering `done`

#### Scenario: Imported ticket without create
- **WHEN** an imported folder has no `create` event and its first move is from `todo`
- **THEN** the fold SHALL start from `workflow.initial` and `created` SHALL be taken from `ticket.md`

#### Scenario: Comment bumps updated
- **WHEN** the last event is dated 2026-11-01 and a comment is dated 2026-11-05
- **THEN** `updated` SHALL be `2026-11-05`

### Requirement: Per-event workflow transitions

A `move` event without `src` SHALL be valid when `from → to` is a configured transition, independent of the other events. Events with `src` SHALL be exempt.

#### Scenario: Invalid local transition
- **WHEN** a `move` without `src` has `from: todo, to: done` and no such transition exists
- **THEN** validation SHALL report an error

#### Scenario: Imported move exempt
- **WHEN** the same move carries `"src": "jira"`
- **THEN** validation SHALL NOT report a transition error

#### Scenario: Union of two valid branches stays valid
- **WHEN** branch A appends `todo → in-progress` and branch B appends `todo → in-progress` with a different id, and the files are unioned by id
- **THEN** the merged folder SHALL be valid after re-derivation

### Requirement: Derived files agree with their folder

The derived `ticket.md` keys, facts line and `Parent:` line, the whole `relations.md`, and the `comments.md` / `attachments.md` frontmatter SHALL equal what the format core derives from that folder alone plus `config.yaml`. No neighbour's title or status SHALL be rendered.

#### Scenario: Stale status
- **WHEN** the last `move` sets `in-review` but `ticket.md` says `status: in-progress`
- **THEN** validation SHALL report an error naming the key and both values

#### Scenario: Neighbour change does not invalidate
- **WHEN** `JNG-20` moves to `done` and `JNG-10/relations.md` links `JNG-20`
- **THEN** `JNG-10` SHALL remain valid without being rewritten

#### Scenario: Byte-deterministic derivation
- **WHEN** a folder is derived twice, once with its event lines shuffled
- **THEN** both outputs SHALL be byte-identical

### Requirement: Symmetric relations

A relation between two local tickets SHALL be a `link` event in each folder with its own direction (config pair `name`/`inverse`, self-inverse pairs allowed; parent/child as the built-in `parent`/`child`). `parent` SHALL be single-valued and `ticket.md` `parent` SHALL equal the folded `parent`.

#### Scenario: Half-written pair
- **WHEN** `JNG-10` links `blocks JNG-20` but `JNG-20` has no `is_blocked_by JNG-10`
- **THEN** validation SHALL report an error

#### Scenario: Self-inverse relation
- **WHEN** `relates_to` is its own inverse and both folders link each other with `relates_to`
- **THEN** validation SHALL pass

#### Scenario: Two parents
- **WHEN** a folder folds to two `parent` targets
- **THEN** validation SHALL report an error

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

Frontmatter SHALL be read as YAML 1.2 core. Dates SHALL be bare `YYYY-MM-DD`. A string-typed key SHALL hold a string after parsing.

#### Scenario: Norway problem
- **WHEN** a label is `NO` unquoted
- **THEN** it SHALL be read as the string `NO`

#### Scenario: Numeric title must be quoted
- **WHEN** `title: 1234` or `labels: [True]` is unquoted
- **THEN** validation SHALL report an error

#### Scenario: Quoted date rejected
- **WHEN** `created: "2026-11-16"`
- **THEN** validation SHALL report an error

### Requirement: kb-safe frontmatter

Frontmatter SHALL stay within the profile kb's parser reads identically to YAML 1.2: one line per key; string scalars plain or double-quoted without `"` or `\` inside; no single-quoted scalars; no ` #` inside a plain scalar; inline lists only when no item contains `,`, `#`, `"` or `'` (else block lists); no folded or multi-line scalars. The format core's emitter SHALL produce only this profile.

#### Scenario: Escaped quote rejected
- **WHEN** `title: "Say \"hi\""`
- **THEN** validation SHALL report an error

#### Scenario: Comma in list item
- **WHEN** a component is `Model, Editor`
- **THEN** the emitter SHALL write `components` as a block list and the inline form SHALL be an error

#### Scenario: Long title on one line
- **WHEN** the emitter writes a 150-character title
- **THEN** the title SHALL be on one line

### Requirement: Closed versioned schemas

Each kind SHALL validate against a closed JSON Schema 2020-12 `ticket/<kind>@<N>` (`additionalProperties: false`) that a standard validator applies to the plain YAML 1.2 parse. Repo-configured values SHALL NOT be enumerated in schemas; the tree check SHALL verify them, and relation keys, against `config.yaml`. The format core SHALL validate only against its bundled schemas.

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
- **WHEN** `tickets/.schema/ticket@1.json` differs from every bundled version
- **THEN** validation SHALL report an error and SHALL still validate against the bundled schema

### Requirement: Schema versioning

A new key or breaking change SHALL require `@<N+1>` and a migration in the format core covering frontmatter, event lines and `config.yaml`. A `.frontmatter.yaml` rule MAY list several schemas; a file or event line SHALL be valid when it validates against one listed schema (and, for frontmatter, its `schema:` names it).

#### Scenario: Two versions during a switch
- **WHEN** a rule lists `ticket@1.json` and a synthetic `ticket@2.json` and the tree mixes both
- **THEN** both kinds of file SHALL validate

#### Scenario: Mixed event versions
- **WHEN** the events rule lists `event@1.json` and a synthetic `event@2.json` and one file holds lines of both
- **THEN** every line SHALL validate

#### Scenario: Migration round trip
- **WHEN** the synthetic migration rewrites a `@1` file to `@2`
- **THEN** the result SHALL validate against `@2`

### Requirement: Double schema binding

`tickets/.frontmatter.yaml` SHALL bind globs (`.md` files, `*/events.jsonl`, `config.yaml`) to schema paths relative to `tickets/`. With `closed: true` a `.md` matched by no rule SHALL be invalid, and a file's `schema:` SHALL name a schema of its rule.

#### Scenario: Unbound markdown file
- **WHEN** `tickets/JNG-10/notes.md` exists and no rule matches
- **THEN** validation SHALL report an error

#### Scenario: Schema key disagrees with rule
- **WHEN** `JNG-10/relations.md` carries `schema: ticket/ticket@1`
- **THEN** validation SHALL report an error

### Requirement: Tags mirror grouping keys

`tags` SHALL contain, quoted, `component:`, `module:`, `label:`, `theme:` prefixed slugs of `components`, `referenced_modules`, `labels`, `themes`, grouped in that order, sorted within a group, deduplicated, empty slugs dropped.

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

`config.yaml` SHALL validate against `ticket/config@1` and define the workflow (states, initial, transitions, category map onto `todo | in-progress | done`), resolutions, types, priorities (ordered highest first), relation pairs (names not reserved keys), `comment_themes`, `modules`, `people`, `bots`, `search_weights` and `attachments`. Status, type, priority, resolution and relation keys used in tickets SHALL be values defined there.

#### Scenario: Unknown status
- **WHEN** `ticket.md` says `status: wip` and `wip` is no state
- **THEN** validation SHALL report an error

#### Scenario: Reserved relation name
- **WHEN** `config.yaml` defines a relation named `status`
- **THEN** `config.yaml` validation SHALL report an error

#### Scenario: Template workflow
- **WHEN** the template `config.yaml` is loaded
- **THEN** `blocked` SHALL be reachable from and to every open state, every open state SHALL reach `cancelled`, `cancelled` SHALL be terminal, and `done → todo` SHALL be allowed

### Requirement: Safe comment themes

`comment_themes` patterns SHALL be at most 200 characters, case-insensitive, without backreferences, lookaround or nested quantifiers, and SHALL be applied to at most the first 64 KiB of a comment.

#### Scenario: Catastrophic pattern rejected
- **WHEN** a theme pattern is `(a+)+$`
- **THEN** `config.yaml` validation SHALL report an error

### Requirement: People and modules

People values (`reporter`, `assignee`, comment authors, `authors`, person `actor`s) SHALL be display names; a value containing `@` SHALL be an error; a name resolvable neither through `people` nor `bots` SHALL be a warning; session-id actors SHALL NOT be checked. `referenced_modules` SHALL be sorted, unique, `[]` when unknown; a value not in `modules` SHALL be a warning.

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

One evaluator SHALL serve `search_weights` and ticket filters over folder state (`ticket.md` frontmatter plus `relations.md` relation keys, `ticket.md` winning on shared keys): `{field: v}`, `{field: {in: [...]}}`, `{gte: v}`, `{lte: v}`, `{exists: true|false}`. On list fields eq/in SHALL match any element; values SHALL coerce by declared type; strings SHALL compare case-insensitively after trimming; an empty value SHALL match no eq/in/gte/lte.

#### Scenario: List field
- **WHEN** a filter is `{components: ESM}` and the ticket has `components: [ESM, Runtime]`
- **THEN** it SHALL match

#### Scenario: Numeric range
- **WHEN** a filter is `{rank: {lte: 3000}}` and `rank: 2000`
- **THEN** it SHALL match, and a ticket with empty `rank` SHALL NOT

#### Scenario: Case-insensitive match
- **WHEN** a condition tests `status_category: Done`
- **THEN** it SHALL match a ticket whose `status_category` is `done`

### Requirement: Search weights

`search_weights` SHALL be ordered `{when, factor}` rules, first match wins, `factor` in `(0, 1]`, unmatched = 1.0. The template SHALL default to `{status_category: done, changes: {exists: true}} → 0.6`, then `{status_category: done} → 0.8`.

#### Scenario: First rule wins
- **WHEN** a `done` ticket links a change
- **THEN** its factor SHALL be 0.6; a `done` ticket without change 0.8; an open ticket 1.0

#### Scenario: Factor above one rejected
- **WHEN** a rule has `factor: 1.5`
- **THEN** `config.yaml` validation SHALL report an error

### Requirement: Comments

`comments.md` SHALL hold one heading per comment matching `^### YYYY-MM-DD HH:MM · <author> · <id>$` (UTC), ordered by `(created, id)` with numeric-aware ids, optionally followed by a `themes:` line; title `Comments on <KEY>`. Headings of level ≤ 3 inside a comment body SHALL be demoted to level 4. Comment ids SHALL be unique per file. With a comparison base, a changed or removed existing comment SHALL be an error.

#### Scenario: Duplicate comment id
- **WHEN** two headings carry the same id
- **THEN** validation SHALL report an error

#### Scenario: Author containing the separator
- **WHEN** the author is `Anna · QA`
- **THEN** the heading SHALL parse with that author and the id after the last separator

#### Scenario: Edited comment
- **WHEN** an existing comment's body differs from the base
- **THEN** validation SHALL report an error

### Requirement: Attachments are references

`attachments.md` SHALL list `id | file | location | size | type | sha256 | author | created` (cells escape `|` as `\|`), `location` being `gs://<bucket>/<object>`, `repo:<path>@<sha>` or a URL. A `gs://` object SHALL be named `<prefix>/<KEY>/<attachment id>-<sanitized name>` and carry a `sha256`. Bucket access policy SHALL be documented as a recommendation only.

#### Scenario: GCS row without sha256
- **WHEN** a `gs://` row has an empty `sha256`
- **THEN** validation SHALL report an error

### Requirement: Determinism

No file under `tickets/` SHALL contain a generation timestamp or tool version. Orderings SHALL be the pinned functions of the design (numeric-aware keys and ids, strings by code unit, never locale). All timestamps SHALL be UTC.

#### Scenario: Regenerate is a no-op
- **WHEN** every derived file of a valid tree is re-derived
- **THEN** no file SHALL change

#### Scenario: Numeric key order
- **WHEN** a ticket links `JNG-10` and `JNG-9`
- **THEN** `JNG-9` SHALL be listed first

### Requirement: Validation diagnostics

The format core SHALL check a tree, given a read adapter and the tracked-file list, and return diagnostics `{severity: error | warning, file, line?, rule, message}` without throwing. Conflict markers in `events.jsonl`, in frontmatter, or outside fenced code SHALL be errors; with a comparison base a changed `index.md` SHALL be an error. Frontmatter over 64 KiB and event lines over 16 KiB SHALL be errors.

#### Scenario: Conflict markers
- **WHEN** `events.jsonl` contains a `<<<<<<<` line
- **THEN** validation SHALL report an error

#### Scenario: Conflict text in a fenced block
- **WHEN** a ticket description quotes `<<<<<<< HEAD` inside a fenced code block
- **THEN** validation SHALL NOT report it

#### Scenario: Hostile input
- **WHEN** a file carries a 1 MiB frontmatter block or a YAML alias bomb
- **THEN** the check SHALL return an error diagnostic within a bounded time and SHALL NOT throw

### Requirement: kb facet configuration

The format core SHALL derive the `frontmatter` object (`searchableKeys`, `facetKeys`) of a ticket repo's kb config from `config.yaml`, unioned with an existing project list: kb defaults, every filterable ticket key (dates typed `date`, `count`/`rank`/`total_bytes` typed `number`), one key per relation direction, `prs`, `commits`.

#### Scenario: Relation directions included once
- **WHEN** `config.yaml` defines `blocks` / `is_blocked_by`
- **THEN** the derived `facetKeys` SHALL contain both exactly once

#### Scenario: Existing facets kept
- **WHEN** the existing project list contains `{ key: "team" }`
- **THEN** the derived list SHALL still contain it, plus `tags`, `status`, `author`, `category`, `date`

### Requirement: Guide warns about DOX

The `tickets/AGENTS.md` guide template and the format skill SHALL state that DOX lint `--fix` must not run over `tickets/`, and the guide SHALL contain no `| File | Purpose |` table.

#### Scenario: Guide content
- **WHEN** the guide template is read
- **THEN** it SHALL contain the DOX warning and no `| File | Purpose |` header
