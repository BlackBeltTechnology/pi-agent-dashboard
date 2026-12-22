# ticket-common-format Specification

## Purpose
Define the data format of a git-native `tickets/` tree (layout, events, derived files, schemas, configuration, validity rules) and the published package `@blackbelt-technology/tix-api` that holds its schemas, templates and format core.

## Requirements

### Requirement: Published format package

`@blackbelt-technology/tix-api` SHALL publish under `schemas/` the initial ticket JSON Schemas `<kind>.json` (one per kind, no version; the `tix init` templates for `tickets/.schema/`), the bundled meta-schema `meta.json` ("Bundled meta-schema") and the diagnostic rule catalogue `rules.json`, the per-repo templates under `templates/`, and a compiled format core importable from the package root by plain Node. The format core SHALL perform no filesystem writes and no network access. The package SHALL ship no pi extension and SHALL NOT depend on kb packages.

#### Scenario: Schema resolvable from the package
- **WHEN** a consumer resolves `@blackbelt-technology/tix-api/schemas/ticket.json`
- **THEN** it SHALL get a JSON Schema whose `$id` is `urn:ticket-common:ticket`

#### Scenario: Format core loads from node_modules
- **WHEN** the packed package is installed into a scratch project and imported with plain `node`
- **THEN** the import SHALL succeed without a TypeScript loader

#### Scenario: Packed tarball carries the templates
- **WHEN** the package is packed
- **THEN** the tarball SHALL contain every file under `schemas/`, `templates/` and `.pi/skills/`, and the compiled format core

### Requirement: Format core API

The package root SHALL export: `parseFrontmatter`, `emitFrontmatter`, `parseEvents`, `fold`, `derive` and `regenerate` (folder → derived files), `readFolderState`, `evaluateCondition`, and `searchWeight(state, rules)`. It SHALL export no `migrate`: schema and config changes are applied by rewriting files ("Schema changes are applied, not migrated").

#### Scenario: Exports present
- **WHEN** the package root is imported
- **THEN** every export named by this requirement SHALL be a function

### Requirement: Format helper exports

The package root SHALL also export `compareKeys`, `compareIds`, `compareStrings`, `slug`, `sanitizeFileName`, `matchThemes(text, comment_themes)`, `stateRank(config, state)` ("State order and backward moves"), `getSchema(kind)` for the bundled schemas (the template schema of one of the eight kinds, or the meta-schema for `meta`; nothing else, so `getSchema('rules')` SHALL return `undefined`), `compileRepoSchema(kind, schema)` ("One repo-schema compile path"), `keyRoles(config)` ("Key roles"), `demoteHeadings(body)` ("Comment headings outside fences"), and the `RULES` constant (the diagnostic rule catalogue, holding exactly the ids of `schemas/rules.json`).

#### Scenario: Helper exports present
- **WHEN** the package root is imported
- **THEN** every export named by this requirement except `RULES` SHALL be a function, and `RULES` SHALL hold exactly the ids of `schemas/rules.json`

### Requirement: Schema registry lookup

`getSchema` SHALL take a kind only, no version, and SHALL return `undefined`, without throwing and without reading outside the registry, for a kind it does not bundle.

#### Scenario: Unknown schema kind
- **WHEN** `getSchema('ticket@1')`, `getSchema('../ticket')`, `getSchema('rules')` or `getSchema('nope')` is called
- **THEN** it SHALL return `undefined` without throwing, while `getSchema('ticket')` SHALL return the bundled template schema whose `$id` is `urn:ticket-common:ticket` and `getSchema('meta')` the bundled meta-schema; the catalogue SHALL be read from `RULES` only

### Requirement: Which tree and which base

Choosing the checked tree and the bases SHALL be the caller's job (`tix validate`); the format core SHALL receive them only as read adapters (see "Tree check API"). With a comparison base, the checked tree SHALL be the tree that would land (the PR head merged into the base tip) and the comparison base SHALL be the base tip.

#### Scenario: Stale move found in the merged tree
- **WHEN** develop gained `todo → not-planned` at 10:00 after the branch was cut, the branch adds `todo → in-progress` at 11:00, and the merged tree is checked against the develop tip
- **THEN** validation SHALL report a `move-from-stale` error

#### Scenario: Develop event is not new
- **WHEN** develop gained `todo → not-planned` at 10:00, the branch adds `todo → in-progress` at 09:00, and the merged tree is checked against the develop tip
- **THEN** no error SHALL be reported for either move

### Requirement: Merge base semantics

The merge base SHALL be used only to tell a branch change from a branch that is merely behind (base-folder stability, base-event immutability): given both a comparison base and a merge base, an entry unchanged between the merge base and the checked tree SHALL NOT be reported for differing from the comparison base (a develop-only change). A merge base without a comparison base SHALL be ignored, with no diagnostic.

#### Scenario: Branch head against the develop tip with a merge base
- **WHEN** develop gained events in `T-3` and the folder `T-7` after the branch was cut, the branch changes only `T-4`, and the branch head is checked against the develop tip with the merge base supplied
- **THEN** no error SHALL be reported for `T-3` or `T-7`, while `T-4` SHALL still be checked

### Requirement: Comparison base choice

When the checked tree is a merge commit of the base, the comparison base SHALL be its first parent; when the checked tree is an unmerged branch, the comparison base SHALL be the merge base, accepting that develop-side events are not seen.

#### Scenario: Branch behind develop
- **WHEN** an unmerged branch is checked and develop gained events and folders after the branch was cut
- **THEN** no `base-event-changed` and no base-folder error SHALL be reported for them

### Requirement: Format core inputs

`parseEvents(text)` SHALL return events and diagnostics. `readFolderState(files, config)` SHALL read the committed derived keys (no fold). `derive(files, config)` and `regenerate(files, config)` SHALL fold the events, ignore derived keys in their input, and recover comment blocks by the heading grammar.

#### Scenario: Stale derived keys ignored
- **WHEN** `ticket.md` says `status: done` but the events fold to `todo`
- **THEN** `regenerate` SHALL write `status: todo`

### Requirement: Unparseable folder input

`derive` and `regenerate` SHALL report a static frontmatter block they cannot parse (e.g. conflict markers, a duplicate key) as a diagnostic instead of throwing; they SHALL emit no derived file for that folder. `readFolderState` SHALL likewise skip, with diagnostics, a folder whose committed keys it cannot read (an unparseable block, a value failing its schema).

#### Scenario: Conflict markers in a static block
- **WHEN** the static frontmatter of `ticket.md` holds `<<<<<<< HEAD`, `=======` and `>>>>>>> develop` lines
- **THEN** `derive` and `regenerate` SHALL return an error diagnostic and no derived file for that folder, without throwing

### Requirement: Tree check API

The package root SHALL export `checkTree(adapter, trackedFiles, options)` returning `Diagnostic[]` (shape in "Validation diagnostics"), and the `ReadAdapter` interface: read a file's bytes and report an entry's type (file, directory or symlink). `trackedFiles` entries SHALL be repo-relative paths, a `\` read as `/`.

#### Scenario: Valid tree yields no diagnostics
- **WHEN** `checkTree` runs over a valid fixture tree through a `ReadAdapter`
- **THEN** it SHALL return an empty array

### Requirement: Tree check options

The `checkTree` `options` SHALL carry the optional comparison base `base` (a second `ReadAdapter` with its tracked-file list), the optional merge base `mergeBase` (a third one), `allowImport` and the smudged-hash byte budget `hashBudgetBytes`.

#### Scenario: Merge base without a comparison base
- **WHEN** `options` carry `mergeBase` but no `base`
- **THEN** `checkTree` SHALL return the same diagnostics as without `options`

### Requirement: Unreadable tracked files

A read of the checked tree or a base that throws or rejects, and a tracked path the adapter reports missing, SHALL each yield one error whose `file` is that path, and the check SHALL go on with the other files.

#### Scenario: Unreadable tracked file
- **WHEN** the adapter's read of `tickets/JNG-10/ticket.md` throws
- **THEN** `checkTree` SHALL return an error whose `file` is `tickets/JNG-10/ticket.md`, SHALL NOT throw, and SHALL still check the other folders

### Requirement: Repo schemas

The format core SHALL validate every file against its repo's schema `tickets/.schema/<kind>.json` (JSON Schema 2020-12, one current schema per kind, no version) after that schema passes the bundled meta-schema ("Bundled meta-schema"). Anyone MAY change `tickets/.schema/`, `tickets/config.yaml` and `tickets/.frontmatter.yaml`; the format core SHALL NOT check who changed them, and repo schemas are trusted because the bundled meta-schema (which admits no regex) and the core invariants bound them. The core invariants ("Core invariants in code") SHALL apply whatever a repo schema says.

#### Scenario: Repo adds a key
- **WHEN** the repo's `ticket.json` adds an optional string property `team` and a `ticket.md` carries `team: core` at that position
- **THEN** validation SHALL report no diagnostic for it, while the same `ticket.md` checked against the bundled template `ticket.json` SHALL report `schema-unknown-key` naming `team`

#### Scenario: Templates are valid repo schemas
- **WHEN** every bundled `schemas/<kind>.json` is checked against the meta-schema and compiled under strict ajv 2020-12 with `ajv-formats`
- **THEN** each SHALL pass, and none SHALL hold `pattern`, `patternProperties` or a `propertyNames` `pattern` anywhere

### Requirement: Bundled meta-schema

The package SHALL bundle a meta-schema `schemas/meta.json`, and the format core SHALL check every repo schema against it before compiling it; a repo schema that is not JSON or fails it SHALL be a `meta-schema` error, and files of that kind SHALL then be checked against the core invariants only. A repo schema SHALL:
- close every object with `additionalProperties: false` (for `event`, on every `oneOf` branch), except the name-keyed maps, which SHALL use an `additionalProperties` subschema (never `true` or absent) and MAY add `propertyNames` without `pattern`: the relation keys of `relations` ("Relation key names") and, in `config` only, `workflow.category`, `workflow.labels`, `people`, each `search_weights` `when`, and maps a repo adds to `config` or `binding`; use no `unevaluatedProperties`, `patternProperties` or `dependentSchemas`;
- for the frontmatter kinds and `event`, give every property a scalar type (`string`, `integer`, `number`, `boolean`, `null`, an `anyOf` of these, or a `type` list of these such as `["string", "null"]`, equivalent to that `anyOf`) or an array of scalars (`type: array` alone, scalar `items`); a `type` list holding `object` or `array` SHALL be a `meta-schema` error; `config` and `binding` MAY nest closed objects and arrays of them;
- use only local `$ref`s (`#…`), never a remote `$ref`, a `$dynamicRef` or a foreign `$schema`;
- carry no regex keyword anywhere (`$defs` and nested subschemas included): no `pattern`, no `patternProperties`, no `propertyNames` holding `pattern`; a property merely named `pattern` (as in `comment_themes`) is allowed;
- carry `$id` `urn:ticket-common:<kind>` of the kind its file name names;
- compile under strict ajv 2020-12 with `ajv-formats` and the annotation keyword `formerly` ("Former names"), each `formerly` a non-empty list of unique, non-empty names (anything else SHALL be `meta-schema`).

A wrong repo schema SHALL fail loudly: no fallback to the bundled template, no auto-repair; the remedy is a human revert to the last good commit.

#### Scenario: Open object rejected
- **WHEN** the repo's `ticket.json` sets `additionalProperties: true`
- **THEN** validation SHALL report `meta-schema` for `tickets/.schema/ticket.json`, and every `ticket.md` SHALL still be checked against the core invariants

#### Scenario: Name-keyed config maps
- **WHEN** the repo's `config.json` admits the state-keyed `workflow.category` and `workflow.labels` maps and the `people` map through `additionalProperties` subschemas, and, separately, the repo's `ticket.json` sets `additionalProperties: {type: string}`
- **THEN** the first SHALL pass and the second SHALL be `meta-schema`

#### Scenario: Nested value rejected
- **WHEN** the repo's `ticket.json` gives a property `type: object`
- **THEN** validation SHALL report `meta-schema` for `tickets/.schema/ticket.json`

#### Scenario: Remote reference rejected
- **WHEN** a repo schema holds `$ref: "https://example.com/s.json"`
- **THEN** validation SHALL report `meta-schema` and SHALL NOT fetch the URL

#### Scenario: Pattern in a repo schema rejected
- **WHEN** the repo's `ticket.json` adds `pattern: "^[a-z]+$"` to a property; separately, the repo's `config.json` gives `people` `propertyNames: {pattern: "^[a-z]+$"}`; separately, the repo's `ticket.json` uses `patternProperties`
- **THEN** validation SHALL report `meta-schema` naming the schema file for each, files of that kind SHALL be checked against the core invariants only, and a property named `pattern` (as in `comment_themes`) SHALL pass

#### Scenario: Schema that does not compile
- **WHEN** a repo schema uses an unknown keyword (e.g. `maxLenght`) or an unknown `format`
- **THEN** validation SHALL report `meta-schema` without throwing

#### Scenario: Type list
- **WHEN** a repo `ticket.json` property has `type: ["string", "null"]`, and, separately, `type: ["string", "object"]` or `type: ["array", "null"]`
- **THEN** the first SHALL pass, and each of the others SHALL be `meta-schema`

### Requirement: One repo-schema compile path

The package root SHALL export `compileRepoSchema(kind, schema)`: it checks `schema` against the bundled meta-schema ("Bundled meta-schema"), then compiles it under strict ajv 2020-12 with `ajv-formats` and the annotation keyword `formerly`, returning `{validate}` or `{diagnostics}` holding `meta-schema` or `name-reused` ("Repo schema with a reused name"), without throwing. `checkTree`, `tix`, the board API and `ticket_handling` SHALL compile repo schemas only through it.

#### Scenario: One compile path
- **WHEN** `compileRepoSchema('config', s)` is called with an `s` holding a `pattern` keyword, and, separately, with the bundled template `config.json`
- **THEN** the first SHALL return `meta-schema` diagnostics and no `validate`, without throwing, and the second a `validate` function

### Requirement: Core invariants in code

The format core SHALL enforce in code, independent of the repo schemas: the core keys of each kind — `ticket`: `schema`, `key`, `title`, `created`, `parent`, `status`, `status_category`, `resolution`, `assignee`, `updated`, `resolved` and the optional `imported_from`; `relations`, `comments`, `attachments`: every key of "Other file keys"; `guide`: `schema`, `title` — present when required, in this relative order and with the types of "Frontmatter key types"; the kb-safe profile; derived agreement; the event envelope and op fields ("Event op fields"); append-only events and comments; the closed layout; the actor, URL and change-path rules; and the value shapes no schema may express as a regex: relation key names ("Relation key names"), ticket keys and event, comment and attachment ids. Core keys also exist for `event`: the envelope (`id`, `ts`, `actor`, `op`, `src`), the closed set of ops and every branch's fields ("Event op fields"); for `config`: `schema`, `prefix`, `local_prefixes`, `workflow` with `states`, `initial`, `start`, `ready`, `category` and `labels`, `resolutions`, `types`, `priorities`, `relations`, `comment_themes`, `modules`, `people`, `bots`, `search_weights`, `key_roles`, and the entry keys `name`, `formerly`, `retired`, `inverse`, `inverse_formerly`, `theme`, `pattern`, `when`, `factor`; for `binding`: `root`, `closed` and each rule's glob and `schema`. A repo schema that drops, renames or retypes a core key, re-orders the core keys of a frontmatter kind, or drops, renames or adds an op or an op field, SHALL be a `meta-schema` error; a repo MAY add keys to `config` and `binding`. A core key the template requires SHALL stay required: a repo schema that removes it from `required` (for `event`, from a branch's `required`) or makes it optional by an object-level combinator ("Core key subschemas") SHALL be `meta-schema`. Core keys and ops are compared with the running package's set, so an additive core change (a new op, op field or core key, design "Risks") SHALL be adopted by moving to the newer `tix` package version and updating the affected `tickets/.schema/` files in one commit (`ticket-handler-cli`): a newer core meeting the older repo schema, or an older core meeting the newer one, SHALL report `meta-schema`. Every other template key (`type`, `priority`, `components`, `referenced_modules`, `labels`, `tags`, `fix_versions`, `rank`, `reporter`, `aliases`) SHALL be repo-owned: a repo schema MAY rename, retype or drop it, and the rules naming it SHALL apply to the repo key bound to it ("Key roles"); a rename SHALL NOT drop them silently ("Unconfirmed key rename fails loudly").

#### Scenario: Schema drops a core key
- **WHEN** the repo's `ticket.json` removes `status` from `properties` and `required`
- **THEN** validation SHALL report `meta-schema` for the schema and `schema-missing-key` for every `ticket.md` without `status`

#### Scenario: Schema drops a template key
- **WHEN** the repo's `ticket.json` drops `fix_versions` and no `ticket.md` carries it
- **THEN** validation SHALL report no diagnostic

#### Scenario: Event schema changes an op
- **WHEN** the repo's `event.json` drops the `move` branch, adds a `close` branch, renames `assign`'s `assignee` to `owner`, retypes `ts` to integer, or adds a field `note` to `move`
- **THEN** validation SHALL report `meta-schema` for `tickets/.schema/event.json` in each case

#### Scenario: Config or binding schema drops a core key
- **WHEN** the repo's `config.json` drops `search_weights` or retypes `workflow.states` to a string, or `binding.json` drops `closed` or `root`; and, separately, `config.json` adds an optional key `team_lead`
- **THEN** each of the first SHALL be `meta-schema`, and the added key SHALL report no diagnostic

#### Scenario: Tool and repo schema out of step
- **WHEN** a package adding an op `close` runs over a repo `event.json` without `close`, and, separately, the previous package runs over a repo `event.json` with `close`
- **THEN** each SHALL report `meta-schema` for `tickets/.schema/event.json`, and in the second case an event line with `"op": "close"` SHALL be `event-schema`

#### Scenario: Core key made optional
- **WHEN** the repo's `ticket.json` removes `title` from `required` only, or `event.json` removes `actor` from the `move` branch's `required`
- **THEN** validation SHALL report `meta-schema` for that schema

### Requirement: Core key subschemas

A repo schema SHALL keep each core key's subschema deep-equal to the template's, key order and the annotations `title`, `description`, `$comment`, `examples` ignored; in `config` and `binding` a core object MAY add properties, except `workflow.transitions` / `retired_transitions` (free workflow). No object level SHALL use a combinator (`if`/`then`/`else`, `allOf`, `anyOf`, `oneOf`, `not`, `dependent*`) beyond `event`'s template `oneOf` by `op`. Else `meta-schema`.

#### Scenario: Tightened or widened core key
- **WHEN** the repo's `ticket.json` gives `title` `maxLength: 80`, and, separately, `status` `type: ["string", "null"]`
- **THEN** each SHALL be `meta-schema`

#### Scenario: Object-level combinator
- **WHEN** the repo's `ticket.json` adds a top-level `if`/`then` making `resolved` required only for some types, and, separately, the template `event.json` `oneOf` by `op` is used unchanged
- **THEN** the first SHALL be `meta-schema` and the second SHALL pass

#### Scenario: Allowed additions
- **WHEN** the repo's `config.json` adds `workflow.tones` inside `workflow`, and the repo's `ticket.json` adds a `description` to `title`
- **THEN** neither SHALL report a diagnostic

#### Scenario: Transition graph reserved
- **WHEN** the repo's `config.json` declares `workflow.transitions` or `workflow.retired_transitions`
- **THEN** validation SHALL report `meta-schema` for `tickets/.schema/config.json`, naming the free workflow

### Requirement: Key roles

The ten repo-owned template keys are roles. `config.yaml` MAY carry `key_roles`, a closed map from a role to a repo `ticket.json` property name; a role without an entry SHALL bind to the property of its own name. Every rule naming a role (active `types` / `priorities` and their order, the `tags` mirror groups with unchanged prefixes, `modules`, `rank`, people, list types) SHALL apply to its bound key. The package root SHALL export `keyRoles(config)`, returning every role's bound key.

#### Scenario: Confirmed rename keeps the rules
- **WHEN** the repo's `ticket.json` renames `priority` to `severity` (`formerly: [priority]`), `config.yaml` carries `key_roles: {priority: severity}`, and a `ticket.md` carries `severity: urgent` while `urgent` is not in `priorities`
- **THEN** validation SHALL report `name-unknown` for `severity`, and `keyRoles(config).priority` SHALL be `severity`

#### Scenario: Tags mirror follows a renamed key
- **WHEN** `labels` is renamed `topics` (`formerly: [labels]`) with `key_roles: {labels: topics}`, and a `ticket.md` carries `topics: [ui]`
- **THEN** its derived `tags` SHALL hold `label:ui`, and a `tags` without it SHALL be `derived-mismatch`

#### Scenario: Dropped role
- **WHEN** the repo's `ticket.json` drops `rank` and no property lists `rank` in `formerly`
- **THEN** validation SHALL report no role diagnostic, and no `rank` rule SHALL apply

### Requirement: Unconfirmed key rename fails loudly

A repo `ticket.json` property whose `formerly` holds a role's bound key, while that bound key is no property, SHALL be `key-role-unbound` on `tickets/.schema/ticket.json`, naming the role, both keys and the remedies: after asking the user, `tix validate --fix --rename-key <role>=<key>`; else revert the schema edit. A `key_roles` value that is no repo property and in no property's `formerly`, or two roles bound to one key, SHALL be `key-role-invalid`.

#### Scenario: Rename not confirmed
- **WHEN** the repo's `ticket.json` renames `priority` to `severity` (`formerly: [priority]`), `config.yaml` has no `key_roles`, and `T-1/ticket.md` still carries `priority`
- **THEN** validation SHALL report `key-role-unbound` naming `priority` and `severity`, and `name-former` for `T-1`

#### Scenario: Second rename of a bound key
- **WHEN** `config.yaml` carries `key_roles: {priority: severity}` and the repo's `ticket.json` renames `severity` to `urgency` (`formerly: [priority, severity]`)
- **THEN** validation SHALL report `key-role-unbound` naming `priority`, `severity` and `urgency`

#### Scenario: Invalid role binding
- **WHEN** `config.yaml` carries `key_roles: {priority: bogus}`, and, separately, `key_roles: {labels: topics, components: topics}`
- **THEN** each SHALL be `key-role-invalid`

#### Scenario: Search weight keyed by a former key
- **WHEN** a rename of `priority` to `severity` is confirmed and a `search_weights` rule still holds `when: {priority: high}`
- **THEN** validation SHALL report `name-former` for `tickets/config.yaml` naming `severity`

### Requirement: Repo schema files

`tickets/.schema/` SHALL hold exactly one `<kind>.json` per kind (`guide`, `ticket`, `relations`, `comments`, `attachments`, `event`, `config`, `binding`); `tix init` copies them from the package's `schemas/` (`ticket-handler-cli`). A missing file SHALL be a `schema-file-missing` error, also when `.frontmatter.yaml` binds a kind to it; the format core SHALL NOT fall back to the bundled template and offers no repair: files of that kind SHALL be checked against the core invariants only, and the remedy is a human revert to the last good commit. Any other tracked file under `.schema/` (e.g. a versioned `ticket@1.json`) SHALL be `layout-unexpected-file`. The format core SHALL NOT compare repo schemas with the bundled templates.

#### Scenario: Missing repo schema
- **WHEN** `tickets/.schema/event.json` is absent
- **THEN** validation SHALL report `schema-file-missing` naming it

#### Scenario: No fallback for a missing repo schema
- **WHEN** `.frontmatter.yaml` binds `*/ticket.md` to `.schema/ticket.json`, that file is not tracked, `T-1/ticket.md` carries `zz_extra: 1` and `T-2/ticket.md` lacks `status`
- **THEN** validation SHALL report `schema-file-missing` for `tickets/.schema/ticket.json`, `schema-missing-key` for `T-2`, and no `schema-unknown-key` for `T-1` (the bundled template is not used)

#### Scenario: Extra file in .schema
- **WHEN** `tickets/.schema/ticket@1.json` is tracked next to `ticket.json`
- **THEN** validation SHALL report `layout-unexpected-file` naming it

#### Scenario: Repo schema differs from the template
- **WHEN** `tickets/.schema/ticket.json` differs from the bundled `schemas/ticket.json` and passes the meta-schema
- **THEN** validation SHALL report no diagnostic for the difference

### Requirement: Tickets tree layout

A conforming tree SHALL live at `tickets/` in the repository root and SHALL contain, among tracked files, only `AGENTS.md`, `config.yaml`, `.frontmatter.yaml`, `.schema/` (one repo schema per kind, "Repo schema files"), and one folder per ticket named by its key. Names SHALL be compared case-sensitively. When no tracked file lies under `tickets/`, no layout rule SHALL apply.

#### Scenario: Unexpected tracked root file
- **WHEN** a tracked `tickets/notes.txt` exists
- **THEN** validation SHALL report an error

#### Scenario: Untracked noise ignored
- **WHEN** an untracked `tickets/.DS_Store` or `tickets/.lock` exists
- **THEN** validation SHALL NOT report it

### Requirement: Required root files

`tickets/AGENTS.md`, `tickets/config.yaml` and `tickets/.frontmatter.yaml` SHALL be present; each missing one SHALL be an error naming it.

#### Scenario: Required root file missing
- **WHEN** `tickets/` exists without `.frontmatter.yaml`
- **THEN** validation SHALL report an error naming `tickets/.frontmatter.yaml`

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

A local ticket key SHALL match `^[A-Z][A-Z0-9]*-[1-9][0-9]{0,14}$`, an external target key `^[A-Z][A-Z0-9_]*-[1-9][0-9]{0,14}$`. A key whose prefix equals `config.yaml` `prefix` or appears in `local_prefixes` SHALL be local; every other key external. Every ticket folder SHALL be named by a local key; a folder named by an external key SHALL be an error. The frontmatter `key` of every file in a ticket folder SHALL equal the folder name.

#### Scenario: Single-letter prefix
- **WHEN** a folder is named `T-12` and `prefix` is `T`
- **THEN** the key SHALL be valid and local

#### Scenario: Folder named by an external key
- **WHEN** `prefix` is `JNG`, `local_prefixes` is empty, and a folder is named `ABC-1`
- **THEN** validation SHALL report an error

#### Scenario: Key does not match folder
- **WHEN** `JNG-10/ticket.md` carries `key: JNG-11`
- **THEN** validation SHALL report an error

### Requirement: Comment and attachment ids

Comment ids SHALL be `c-<digits>` or `n-<6 Crockford base32>`; attachment ids `a-<6 Crockford base32>` or digits. The digits of a `c-` id and a digits-only attachment id SHALL match `[1-9][0-9]{0,14}` (no leading zero, at most 15 digits, a lone `0` invalid). Crockford base32 SHALL be uppercase `[0-9A-HJKMNP-TV-Z]`.

#### Scenario: Leading zero in a comment id
- **WHEN** a comment heading carries the id `c-007`
- **THEN** validation SHALL report an error

#### Scenario: Zero attachment id
- **WHEN** an `attachments.md` row carries the id `0`
- **THEN** validation SHALL report an error

### Requirement: Imported folders

An imported folder SHALL be a folder with no `create` event or whose `create` carries `src`; a folder without a `create` event SHALL carry `imported_from`. In any other folder a `move` carrying `src` SHALL be an error, with or without a comparison base; a non-`move` event carrying `src` SHALL NOT be an error by this rule.

#### Scenario: Source move in a created folder
- **WHEN** a folder's `create` carries no `src` and a later `move` carries `"src": "jira"`, and no comparison base is given
- **THEN** validation SHALL report an error

#### Scenario: Import-shaped folder passes
- **WHEN** no comparison base is given and a folder holds a `create` with `"src": "jira"`, `status: in-review`, followed by `src` moves `in-review → todo` and `todo → in-progress`
- **THEN** validation SHALL report no error for these events

#### Scenario: Source on a non-move event in a created folder
- **WHEN** no comparison base is given, a folder's `create` carries no `src`, and a later `assign` carries `"src": "jira"`
- **THEN** validation SHALL report no error for the `assign`

### Requirement: Imports against a base

With a comparison base, a new `create` event in a folder that exists on the base SHALL be an error, and a new imported folder SHALL be an error unless the caller passes `allowImport`.

#### Scenario: New create-less folder needs allowImport
- **WHEN** validation runs with a base without `T-900`, and the branch adds `T-900` with `imported_from`, no `create` and a plain `move` from `todo` to `done`, and `allowImport` is not passed
- **THEN** validation SHALL report an error for `T-900`

#### Scenario: Create added to a base folder
- **WHEN** validation runs with a base on which `JNG-10` exists without a `create`, and the branch appends a `create` to `JNG-10/events.jsonl`
- **THEN** validation SHALL report an error

### Requirement: Import runs alone

When the caller passes `allowImport`, a tree that also changes a folder present on the comparison base SHALL be an error, so the flag admits only a PR that adds new folders.

#### Scenario: Import flag on a mixed PR
- **WHEN** validation runs with a base and `allowImport`, and the branch adds `JNG-10` and also appends an event to `T-3`, which exists on the base
- **THEN** validation SHALL report an error naming `T-3`

### Requirement: Folders on the base branch never move

A ticket folder present on the comparison base SHALL NOT be renamed or deleted. A ticket not on the base MAY be renumbered by its producer, which rewrites that folder; other folders' references to it SHALL change only by appended `unlink` (old key) + `link` (new key) events. With a comparison base, any event carrying `src` that is new relative to the base SHALL be an error in a folder that exists on the base (imported history is written only once, by the import that adds the folder).

#### Scenario: Imported move added later
- **WHEN** validation runs with a base on which `JNG-10` exists and the branch appends to `JNG-10/events.jsonl` a `move` with `"src": "jira"`
- **THEN** validation SHALL report an error

#### Scenario: Import PR adds new folders
- **WHEN** validation runs with a base without `tickets/JNG-10`, the caller passes `allowImport`, and the branch adds `JNG-10` whose `create` and moves carry `"src": "jira"`
- **THEN** validation SHALL NOT report a `src` error, while the same run without `allowImport` SHALL report an error for `JNG-10`

#### Scenario: Imported link added later
- **WHEN** validation runs with a base on which `JNG-10` exists and the branch appends to `JNG-10/events.jsonl` an `assign` with `"src": "jira"`
- **THEN** validation SHALL report an error

#### Scenario: Base folder renamed
- **WHEN** validation runs with a base on which `JNG-10` exists and the tree has no `JNG-10`
- **THEN** validation SHALL report an error

### Requirement: Ticket file keys

The template `ticket.json` SHALL hold, in order: `schema`, `key`, `title`, `type`, `priority`, `components`, `referenced_modules`, `labels`, `tags`, `fix_versions`, `rank`, `reporter`, `created`, `parent`, `status`, `status_category`, `resolution`, `assignee`, `updated`, `resolved`, then optional `imported_from` and `aliases`. Required keys SHALL be written empty or `[]` when unknown; optional keys omitted when empty. The tree check SHALL report keys out of the order of the repo `ticket.json` `properties` as an error; core keys keep their relative order whatever the repo schema says ("Core invariants in code").

#### Scenario: Source example validates
- **WHEN** the source example `JNG-6440/ticket.md`, with `parent` moved to its template position, is validated
- **THEN** it SHALL pass

#### Scenario: Optional key present empty
- **WHEN** `ticket.md` contains `aliases: []`
- **THEN** validation SHALL report an error

#### Scenario: Keys out of order
- **WHEN** the source example `JNG-6440/ticket.md` is checked with `parent` in its original position
- **THEN** it SHALL pass schema validation, and the tree check SHALL report an error

### Requirement: Frontmatter key types

Key types across all kinds SHALL be: lists of strings = the keys named in "List key types"; non-negative integers written without a sign (`-0` SHALL be an error), empty-able where unknown = `rank`, `count`, `total_bytes`; dates `YYYY-MM-DD` = `created`, `updated`, `resolved`, `first`, `last`; URI = `imported_from`; every other key a string. These are the types of the template schemas; a repo schema sets the types of the keys it owns, and core keys keep these types ("Core invariants in code").

#### Scenario: Partial date rejected
- **WHEN** `ticket.md` contains `updated: 2026-11`
- **THEN** validation SHALL report an error

#### Scenario: Signed zero rejected
- **WHEN** `ticket.md` contains `rank: -0`
- **THEN** validation SHALL report an error

### Requirement: List key types

The keys holding lists of strings across all kinds SHALL be `components`, `referenced_modules`, `labels`, `tags`, `fix_versions`, `aliases`, `children`, `changes`, `prs`, `commits`, every relation direction, `authors`, `themes`, `mimes`.

#### Scenario: Scalar where a list is required
- **WHEN** `ticket.md` contains `labels: backend`
- **THEN** validation SHALL report an error

### Requirement: Integer maximum

Every integer frontmatter key SHALL be at most `9007199254740991` (2^53 − 1, schema `maximum`), so every reader holds it exactly as a JavaScript number.

#### Scenario: Integer above the maximum
- **WHEN** `ticket.md` contains `rank: 9007199254740992`
- **THEN** validation SHALL report an error, while `rank: 9007199254740991` SHALL NOT

### Requirement: Other file keys

Derived files SHALL hold, in order: `relations`: `schema`, `key`, `parent`, `children`, `changes`, `prs`, `commits`, then one list key per relation direction present (ordered by `compareStrings`); `comments`: `schema`, `key`, `title`, `count`, `authors`, `themes`, `tags`, `first`, `last`; `attachments`: `schema`, `key`, `count`, `mimes`, `total_bytes`. The tree check SHALL report keys or relation directions out of this order as an error.

#### Scenario: Source examples validate
- **WHEN** the source examples `JNG-6450/relations.md` (neighbour columns removed, empty `children`, `changes`, `prs`, `commits` added) and `JNG-3459/comments.md` are validated
- **THEN** each SHALL pass

### Requirement: Guide keys

`guide` SHALL hold `schema`, `title`.

#### Scenario: Guide keys
- **WHEN** `tickets/AGENTS.md` is validated
- **THEN** its frontmatter SHALL hold `schema`, `title`

### Requirement: Event lines

Each `events.jsonl` line SHALL be one JSON object conforming to the repo's `event.json`, with the common fields `id` (`[0-9A-HJKMNP-TV-Z]{6}`, unique per file up to identical duplicates), `ts` (see "Event timestamps and line ends"), `actor`, `op`, optional `src` ∈ `jira | github`. A line SHALL carry no version key: a line with `v` SHALL be an `event-schema` error, and readers SHALL never select a schema per line. The event shape SHALL evolve additively only: a new `op` or field ships in a newer format core and `tix`, chosen through npm (`ticket-handler-cli` "Repo-owned schemas and tool version"); an existing `op` or field SHALL never change meaning or be removed.

#### Scenario: Duplicate event id
- **WHEN** two lines of one `events.jsonl` carry the same `id` with different content
- **THEN** validation SHALL report an error

#### Scenario: Version key rejected
- **WHEN** an event line carries `"v": 1` or `"v": 2`
- **THEN** validation SHALL report `event-schema` for that line

#### Scenario: Op from a newer tool
- **WHEN** an event line carries `op: close`, which this format core does not know
- **THEN** validation SHALL report `event-schema` for that line and SHALL still check every other line

### Requirement: Event actor validity

An event `actor` SHALL be a person display name, a configured bot name, or a session id matching `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`; an empty or whitespace-only `actor`, or one matching that pattern case-insensitively but not exactly (e.g. an uppercase UUID), SHALL be an error.

#### Scenario: Email-like or malformed actor
- **WHEN** an event's `actor` is `jane@example.com`
- **THEN** validation SHALL report an error, while a lowercase UUID actor SHALL be valid

#### Scenario: Empty or uppercase-UUID actor
- **WHEN** an event's `actor` is `""` or `3F2A9C1E-0B1D-4C2E-9A3F-1234567890AB`
- **THEN** validation SHALL report an error for each

### Requirement: Unparseable event lines

An `events.jsonl` line that does not parse SHALL be reported with its line number; the remaining lines of that file SHALL still be checked, and the checks that need the folder's fold (derived agreement, move checks, `from`) SHALL be skipped for that folder.

#### Scenario: Unparseable line
- **WHEN** a line is not valid JSON
- **THEN** validation SHALL report an error with file and line number, SHALL report every other bad line of that file, SHALL skip that folder's fold-dependent checks, and SHALL continue with the other files

### Requirement: Event timestamps and line ends

An event `ts` SHALL be UTC `YYYY-MM-DDTHH:MM:SS(.fff)?Z`: a valid calendar instant, seconds `00`–`59`, exactly 0 or 3 fraction digits. Instants SHALL be compared as parsed instants, never as strings. Every `events.jsonl` line, the last included, SHALL end in `\n`, with no blank lines; every check SHALL read the file after replacing each `\r\n` with `\n`, so a CRLF line end SHALL be valid, while a `\r` not followed by `\n` SHALL be an error.

#### Scenario: Missing final newline
- **WHEN** the last line of `events.jsonl` has no trailing `\n`
- **THEN** validation SHALL report an error

#### Scenario: Impossible date
- **WHEN** an event's `ts` is `2026-02-30T10:00:00Z`
- **THEN** validation SHALL report an error

#### Scenario: CRLF line ends
- **WHEN** every line of `events.jsonl` ends in `\r\n` (e.g. a `core.autocrlf=true` checkout), and in a second file one line holds a `\r` not followed by `\n`
- **THEN** the first file SHALL be valid and fold to the same events as its LF form, and the second SHALL report an error on that line

### Requirement: Duplicate event member names

In an `events.jsonl` line, a JSON object with a duplicate member name SHALL be an error.

#### Scenario: Duplicate member name
- **WHEN** an `events.jsonl` line holds a JSON object with the member `op` twice
- **THEN** validation SHALL report an error

### Requirement: Base events are immutable

With a comparison base, every line of the base's `events.jsonl` SHALL be present in the checked file byte for byte, after both files' `\r\n` are replaced with `\n`, and in the same relative order (equal lines are one event and count once, at their first place); a missing, changed or reordered base line SHALL be an error, and a base line re-serialised to the same parsed JSON SHALL count as changed. New lines MAY appear anywhere.

#### Scenario: CRLF copy of a base line
- **WHEN** the base line `AAAAAA` ends in `\n` and the checked file holds the same bytes ending in `\r\n`, while another base line is re-serialised with different key order
- **THEN** validation SHALL report no error for `AAAAAA` and an error naming the re-serialised line

#### Scenario: Deleted base event
- **WHEN** the base holds `todo → not-planned` with id `AAAAAA` and the branch removes that line
- **THEN** validation SHALL report an error naming `AAAAAA`

### Requirement: Event id collisions

Two lines of one `events.jsonl` with the same `id` and equal content (deep equality of the parsed JSON after NFC normalisation) SHALL count as one event: the parser ignores the duplicate and nothing rewrites the file. The same `id` with different content (e.g. after a union merge) SHALL be an id collision error. The union invariant does not cover collisions.

#### Scenario: Collision after a union merge
- **WHEN** a union merge leaves two lines with `id` `7K2M9P`, one `assign` and one `move`
- **THEN** validation SHALL report an id collision error naming both lines

### Requirement: Resolving an id collision

The producer whose event collides SHALL resolve the collision by writing its own event again with a new `id`. Writing the event again SHALL NOT clear the collision: it SHALL stay an error while both lines remain, until a colliding line not on the comparison base is changed or removed.

#### Scenario: Collision persists after the re-write
- **WHEN** after that collision the producer appends its `move` again with id `9QRSTV` and leaves both `7K2M9P` lines
- **THEN** `9QRSTV` SHALL fold as a normal event and the id collision error on `7K2M9P` SHALL remain

### Requirement: Event op fields

Each event line SHALL carry exactly the fields of its `op` besides `id, ts, actor, op, src?`:

| op | fields |
|---|---|
| `create` | `status` |
| `move` | `from`, `to`, optional `resolution` |
| `assign` | `assignee` (`""` = unassign) |
| `edit` | `fields` (see "Edit fields") |
| `link` / `unlink` | one target: `rel` + `key` (+ `url`), `change` + `path`, `pr` (URL), `commit` (`^[A-Za-z0-9._-]+@[0-9a-f]{7,40}$`) + `url` |

#### Scenario: Commit link accepted
- **WHEN** a `link` event carries `commit: "judo-tatami@3f2a9c1"`, a `url` and `"src": "github"`
- **THEN** the line SHALL be valid

#### Scenario: Two link targets
- **WHEN** a `link` event carries both `pr` and `change`
- **THEN** validation SHALL report an error

### Requirement: Edit fields

An `edit` event's `fields` SHALL be non-empty and unique; each item SHALL be `description` or a key name matching `^[a-z_][a-z0-9_]*$`, and derived keys, `parent`, `schema`, `key`, `tags` and `created` SHALL NOT appear. Items SHALL NOT be checked against the repo `ticket.json`, so an `edit` of a key the repo later renames or drops stays valid.

#### Scenario: Description edit accepted
- **WHEN** an `edit` event carries `fields: [description]`
- **THEN** the line SHALL be valid

#### Scenario: Parent in an edit event
- **WHEN** an `edit` event carries `fields: [parent]`
- **THEN** validation SHALL report an error

### Requirement: Create event

A folder SHALL have at most one `create`, carrying only `status`. A `create` without `src` SHALL NOT be `done`-category and SHALL have `status` equal to `workflow.initial` of the tree or of the comparison base, after former-name mapping ("Former names"; an error when new against a comparison base, else a warning); a `create` with `src` MAY carry any other configured state, `done`-category included (imports are supervised; an imported ticket needs no resolution, "Resolution and resolved"). A producer SHALL record an initial assignee as an `assign` event at the creation instant; validation SHALL NOT check this.

#### Scenario: Late initial assign not validated
- **WHEN** a folder's `create` is dated `10:00:00Z` and its first `assign` `10:00:01Z`
- **THEN** validation SHALL report no diagnostic for it

#### Scenario: Two create events
- **WHEN** a folder has two `create` events
- **THEN** validation SHALL report an error

#### Scenario: Create outside the initial state
- **WHEN** a new `create` without `src` carries `status: in-progress` and `workflow.initial` is `backlog`
- **THEN** validation SHALL report an error

#### Scenario: Imported create in any state
- **WHEN** a `create` with `"src": "jira"` carries `status: in-review`
- **THEN** validation SHALL report no error for it

#### Scenario: Create in a done-category state
- **WHEN** a `create` without `src` carries `status: done`, a `done`-category state
- **THEN** validation SHALL report `create-status`

#### Scenario: Imported create in a done-category state
- **WHEN** a `create` with `"src": "jira"` dated `2027-01-03T10:00:00Z` carries `status: not-planned`, a `done`-category state, and no `move` follows
- **THEN** validation SHALL report no diagnostic for it, `resolution` and `resolved` SHALL be empty

#### Scenario: Initial state changed while a branch is open
- **WHEN** the base changes `workflow.initial` from `backlog` to `triage` and a branch's new `create` without `src` carries `backlog`
- **THEN** validation of the merged tree against the base SHALL report no error for that `create`

### Requirement: Closed event branches

Every `op` branch of `event.json` (the template and every repo schema, "Bundled meta-schema") SHALL be a closed object listing the common fields (`id`, `ts`, `actor`, `op`, `src`) plus its own fields, with `additionalProperties: false` per branch and no `unevaluatedProperties` (for validator interop); a top-level `additionalProperties` SHALL NOT be relied on, since it does not see `oneOf` branch properties.

#### Scenario: Foreign field in a move
- **WHEN** a `move` line carries an `assignee` field
- **THEN** validation SHALL report an error

### Requirement: Event order

Events SHALL be folded in order of parsed instant, then `id` by code unit, with the `create` event first; an event dated before its folder's `create` SHALL be an error. `created` SHALL be static and equal the UTC date of the `create` `ts` when one exists.

#### Scenario: Out-of-order lines
- **WHEN** a later `move` is written before an earlier one
- **THEN** the folded `status` SHALL be the `to` of the later instant

#### Scenario: Imported ticket without create
- **WHEN** an imported folder has no `create` event and its first move is from `todo`
- **THEN** the fold SHALL start from `workflow.initial` and `created` SHALL be taken from `ticket.md`

### Requirement: State is the fold of events

The fold SHALL map every state and relation name through its entry's `formerly` names first (see "Former names"). The fold SHALL be: `status` = `to` of the last `move`, else `create.status`, else `workflow.initial`; `status_category` = its configured category; `assignee` = the last `assign`, else empty; `parent` = the folded `parent` link, else empty; `updated` = the latest date among events, comment headings and attachment rows.

#### Scenario: Comment bumps updated
- **WHEN** the last event is dated 2026-11-01 and a comment is dated 2026-11-05
- **THEN** `updated` SHALL be `2026-11-05`

#### Scenario: Fold through a rename
- **WHEN** the last `move` of a folder has `to: in-review` and the state `review` carries `formerly: [in-review]`
- **THEN** the folded `status` SHALL be `review` and no new event SHALL be needed

### Requirement: Resolution and resolved

`resolution` SHALL be the `resolution` of the latest `move` into a `done`-category state, after former-name mapping; `resolved` SHALL be the date of the latest `move` into a `done`-category state while the folded status before it was not `done`-category; a `done`-category `src` `create` sets neither, so both stay empty until such a `move`. Both SHALL be empty while the folded status is not `done`-category. A retired state SHALL keep its `category` ("Retirement flag"), here and for `status_category`.

#### Scenario: Reopen clears resolved
- **WHEN** a ticket moved to `done` on 2026-11-20 and to `todo` on 2026-11-22
- **THEN** `resolved` SHALL be empty and `status_category` SHALL be `todo`

#### Scenario: Done to not-planned
- **WHEN** a `done` ticket (resolution `Fixed`) moves to `not-planned` with resolution `Duplicate`
- **THEN** `resolution` SHALL be `Duplicate` and `resolved` SHALL keep the date of entering `done`

#### Scenario: History through a retired done state
- **WHEN** state `closed` is `retired: true` with category `done`, and a ticket moved `in-review → closed` on 2027-01-03 and `closed → done` on 2027-02-01
- **THEN** `resolved` SHALL be `2027-01-03`, and with a base whose `config.yaml` had `closed` active in category `done` no `config-edit-dependent` error SHALL be reported

### Requirement: Optional resolution on move

`resolution` SHALL be optional on every `move`: a `move` into a `done`-category state without `resolution` SHALL fold `resolution` to `""`, and the fold SHALL ignore `resolution` on a `move` into any other state; the `resolution` name SHALL still resolve per "Event names resolve".

#### Scenario: Done without a resolution
- **WHEN** a ticket moves `in-review → done` on 2026-11-20 without `resolution`
- **THEN** the move SHALL be valid, `resolution` SHALL be empty and `resolved` SHALL be `2026-11-20`

### Requirement: Links fold as a set

Links SHALL fold as a set keyed by `(direction, target)` for relations (direction after former-name mapping), `path` for changes, `pr` for PRs and `commit` for commits: the last `link`/`unlink` of a key in fold order SHALL win. `parent` SHALL be single-valued: the target of the latest `parent` link, empty when a later `unlink` names that same target; an `unlink` of another target SHALL change nothing.

#### Scenario: Duplicate link from two branches
- **WHEN** two branches each append a `link` `blocks JNG-20` with different ids and the files are unioned by id
- **THEN** the fold SHALL contain `blocks: [JNG-20]` once and the folder SHALL be valid

#### Scenario: Two parent links latest wins
- **WHEN** a folder links `parent JNG-1` and later `parent JNG-2` without an `unlink`
- **THEN** the folded `parent` SHALL be `JNG-2`

### Requirement: Union of valid branches

The union (by event `id`) of two valid branches' events SHALL fold to a valid state; the merged tree SHALL be valid after re-derivation (`regenerate`), which the merging producer runs. Conflicts in derived files SHALL be resolved by regeneration, never by hand. Cases listed in "Merges not covered" are exempt from this guarantee.

#### Scenario: Union of two valid branches stays valid
- **WHEN** branch A appends `todo → in-progress` and branch B appends `todo → in-progress` with a different id, and the files are unioned by id
- **THEN** the merged folder SHALL be valid after re-derivation

#### Scenario: Derived conflict resolved by regeneration
- **WHEN** a merge conflicts in `ticket.md` derived keys and the producer runs `regenerate` on the merged events
- **THEN** the folder SHALL be valid and the derived keys SHALL equal the fold of the merged events

### Requirement: Merges not covered

Validation SHALL report each of these union results as an error for the merging author to fix: re-parenting one ticket on two branches; a `link` and an `unlink` of one pair (asymmetric relation); one key created on two branches (two `create`s); a ticket folding to a state, relation or resolution another branch retired, or an event naming an entry another branch removed; event, comment or attachment id collisions; `config.yaml` or `tickets/.schema/` edits on both branches whose combination breaks a config or schema rule (e.g. `config-reserved-relation`, `name-reused`, `name-former-claimed`); a new `move` whose `from` is stale after a concurrent move ("Move starts from the folded status"); a `config.yaml` or `tickets/.schema/` edit on one branch (a rename, a deletion, a retirement, a newly required key) and files written on another branch to the old names or shape (`name-former`, `name-unknown`, `name-retired`, `schema-missing-key`, `schema-unknown-key`). Concurrent static-field edits are git text conflicts, not validation errors.

#### Scenario: Link and unlink race is not covered
- **WHEN** the union leaves `JNG-1` folding `blocks JNG-2` as linked and `JNG-2` folding `is_blocked_by JNG-1` as unlinked
- **THEN** validation SHALL report an asymmetric relation error, cleared by one `link` or `unlink`

### Requirement: Merge drivers

The `gitattributes` template SHALL carry `tickets/*/events.jsonl merge=union` (git's built-in union driver) next to the LFS line, no `eol` attribute (CRLF is normalised on read, see "Event timestamps and line ends"; `tix init` adds its own `eol=lf` line), and no merge driver for `comments.md`: git's union is line-based and can drop or merge comment bodies, so a concurrent comment append conflicts and the producer unions comment blocks by id.

#### Scenario: Comments unioned out of order
- **WHEN** a producer unions two sides' comment blocks by id and branch B's block comes after branch A's newer one
- **THEN** `regenerate` SHALL reorder the blocks by `(created, compareIds)` with each block byte-identical

### Requirement: Comment block extent

A comment block SHALL span its heading line through its last non-blank line; the renderer emits one blank line between blocks.

#### Scenario: Block ends at last non-blank line
- **WHEN** a comment block's body is followed by blank lines and the next block's heading
- **THEN** the block SHALL span its heading line through its last non-blank line, and the renderer SHALL emit one blank line between the blocks

### Requirement: Per-event workflow moves

There SHALL be no transition graph. A `move` SHALL be valid when its `from` and `to`, after mapping former names to their entries ("Former names"), are configured states, independent of the other events, in any folder, imported or not (retired names: "Retired states"; same status: "Same-status resolution change"). Any active state MAY follow any other; no workflow diagnostic exists for a move between two configured states. The rules that report a `move` on other grounds still apply: "Move starts from the folded status" (`move-from-stale`), the `src` rules of "Imported folders" and "Imports against a base", `event-before-create`, and "Retired values are not folded" for the folded result. A backward move ("State order and backward moves") SHALL NOT be reported.

#### Scenario: Any-to-any move is valid
- **WHEN** a `move` without `src` has `from: backlog, to: done`, then another `from: done, to: in-progress`, in a folder whose `create` has no `src`
- **THEN** validation SHALL report no error for either move

#### Scenario: Move to an unknown state
- **WHEN** a `move` without `src` has `from: todo, to: wip` and `wip` is no configured state's name or former name
- **THEN** validation SHALL report `name-unknown`

#### Scenario: Imported move
- **WHEN** a move `from: todo, to: done` carries `"src": "jira"` in a folder without a `create` event whose `ticket.md` carries `imported_from`
- **THEN** validation SHALL report no error for it

#### Scenario: Correction in an imported folder
- **WHEN** an imported folder on the base folds to `not-planned`, and a branch adds a `move` without `src` from `not-planned` to `in-review`
- **THEN** validation SHALL report no error, and the same move in a folder whose `create` has no `src` SHALL also be valid

### Requirement: Move starts from the folded status

With a comparison base, a new `move` (its `id` absent from the base's file) SHALL be an error when its `from` differs from the folded status just before it in fold order, both compared after former-name mapping, unless its `to` equals that folded status and its `resolution` equals the folded one (a no-op). A `move` with `src` in an imported folder SHALL be exempt. Without a comparison base this check SHALL NOT run. It overrides "Union of valid branches": such a union MAY be invalid.

#### Scenario: Stale move after a cancel
- **WHEN** the base holds `todo → not-planned` at `10:00` and the branch adds a `move` `from: todo, to: in-progress` at `11:00`
- **THEN** validation SHALL report an error naming the folded status `not-planned`

#### Scenario: Earlier move stays valid
- **WHEN** the base holds `todo → not-planned` at `10:00` and the branch adds a `move` `from: todo, to: in-progress` at `09:00`
- **THEN** validation SHALL report no error for the new move, and the folded `status` SHALL be `not-planned`

#### Scenario: Duplicate move is a no-op
- **WHEN** the base holds `todo → in-progress` and the branch adds another `todo → in-progress` with a later `ts` and a different `id`
- **THEN** validation SHALL report no error

#### Scenario: Imported move exempt from the from check
- **WHEN** an imported folder gains a `move` with `"src": "jira"` whose `from` differs from the folded status
- **THEN** validation SHALL NOT report a `from` error

#### Scenario: From compared after a rename
- **WHEN** the base folds to `in-review`, `review` carries `formerly: [in-review]`, and the branch adds a `move` `from: review, to: done`
- **THEN** validation SHALL report no `from` error

### Requirement: Retired states

A `move` whose `from` or `to` names a retired state ("Retirement flag") SHALL resolve and fold, the state keeping its `category`; names SHALL be compared after former-name mapping. A folder whose folded `status` is a retired state SHALL be reported by "Retired values are not folded". A `move` matching several rules SHALL get one diagnostic per rule.

#### Scenario: Old move into a retired state
- **WHEN** state `blocked` is `retired: true` and a folder holds a `move` without `src` `in-progress → blocked` followed by `blocked → todo`
- **THEN** validation SHALL report no error for either move

#### Scenario: Move into a retired state
- **WHEN** state `blocked` is `retired: true` and a new `move` `in-progress → blocked` leaves the folder folding to `blocked`
- **THEN** validation SHALL report exactly one diagnostic, `name-retired`, for that folder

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

Derived-value agreement SHALL be semantic (key order is checked separately, by "Flat frontmatter"): frontmatter compared as parsed values, derived body parts against the derived body grammar after replacing each `\r\n` with `\n` and normalising the trailing newline only; frontmatter SHALL be parsed after the same replacement (see "kb-safe frontmatter"). Derived rendering SHALL be fixed by the format core; a rendering change SHALL ship in a new package version and be applied by running `regenerate` over every folder, never by a migration.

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

The `relations.md` body SHALL be `# Relations of <KEY>`, then these non-empty sections in order, each after a blank line: `## Parent` (`[<KEY>](<link>)`); `## Children` (`- [<KEY>](<link>)` lines); `## Links` (header `| relation | key |`, separator `|---|---|`, rows `| <direction> | [<KEY>](<link>) |`); `## Changes` (header `| change | proposal |`, separator `|---|---|`); `## Pull requests` (`- <url>`); `## Commits` (`- [<repo>@<sha>](<url>)`).

#### Scenario: Empty sections omitted
- **WHEN** a folder has only a `blocks JNG-20` link
- **THEN** the body SHALL hold `# Relations of <KEY>` and `## Links` with the row `| blocks | [JNG-20](../JNG-20/ticket.md) |` and no other section

### Requirement: Relation link targets

In the `relations.md` body, `<link>` SHALL be `../<KEY>/ticket.md` if local, else the `url`.

#### Scenario: Remote link target
- **WHEN** a folder links `blocks` to a non-local ticket with a `url`
- **THEN** the `## Links` row SHALL link that `url`, while a local target SHALL link `../<KEY>/ticket.md`

### Requirement: Relations body rows

`## Links` rows SHALL be ordered by `compareStrings` of the direction, then `compareKeys` of the target, independent of `config.yaml` order. `## Changes` SHALL hold one row per active `path`; its change cell SHALL be the `change` name of that path's latest `link`, control characters as spaces and every ASCII punctuation character except `-`, `_`, `.` and `/` escaped with `\`, and its proposal cell `[<path>/proposal.md](../../<path>/proposal.md)`.

#### Scenario: Links row order
- **WHEN** a folder links `relates_to JNG-3`, `blocks JNG-10` and `blocks JNG-9`
- **THEN** the rows SHALL be `blocks JNG-9`, `blocks JNG-10`, `relates_to JNG-3`

#### Scenario: Change row uses the latest name
- **WHEN** `openspec/changes/x` is linked twice, first with `change: a`, later with `change: b`
- **THEN** `## Changes` SHALL hold one row for that path, with change cell `b`

### Requirement: Derived comments and attachments frontmatter

`comments.md` frontmatter SHALL derive `title` = `Comments on <KEY>`, `count`, `authors` (unique comment authors), `themes` (union of the comments' `themes:` lines), `tags` (mirroring `themes`), `first` / `last` (dates of the oldest / newest comment); the `themes:` lines inside comments are static data written on append. Uniqueness and unions (`authors`, `themes`, `mimes`) SHALL compare strings after NFC only, case-sensitively.

#### Scenario: Comment themes union
- **WHEN** one comment has `themes: decision` and another `themes: decision, test`
- **THEN** the `comments.md` frontmatter SHALL carry `themes: [decision, test]`

#### Scenario: Themes union is case-sensitive
- **WHEN** one comment has `themes: Decision` and another `themes: decision`
- **THEN** `themes` SHALL carry both `Decision` and `decision`

### Requirement: Derived attachments frontmatter

`attachments.md` frontmatter SHALL derive `count`, `mimes` (unique `type` cells) and `total_bytes` (sum of the non-empty `size` cells; a row with an empty `size` still counts in `count`).

#### Scenario: Unsized rows excluded from total_bytes
- **WHEN** `attachments.md` holds a stored row with `size` `100` and a URL row with an empty `size`
- **THEN** the frontmatter SHALL carry `count: 2` and `total_bytes: 100`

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

### Requirement: Self-relations and parent cycles

A relation whose target is its own folder, including a `parent` naming the folder's own key, SHALL be an error. A parent cycle of any length SHALL be valid; fold and derivation SHALL NOT walk the parent chain.

#### Scenario: Self-relation rejected, parent cycle allowed
- **WHEN** `JNG-10` links `blocks JNG-10`, and separately `JNG-3`, `JNG-4`, `JNG-5` each have `parent` set to the next (`JNG-5` → `JNG-3`) with matching `child` links
- **THEN** validation SHALL report an error for `JNG-10` only, and fold and derivation of the cycle SHALL terminate with `parent` as folded

### Requirement: Relation targets

A local relation target SHALL exist as a folder, unless its `link` carries `url`, in which case a missing folder SHALL be a warning. An external target SHALL carry `url`; its frontmatter value SHALL be the foreign key and its body link the URL.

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

A `pr`, `url` or `imported_from` value SHALL be a raw string starting with `https://` (ASCII case-insensitive) that WHATWG-parses with a non-empty host; an attachment-row URL `location` SHALL satisfy the same rule with `http://` or `https://`. A URL containing whitespace, a control character or any of `|`, `(`, `)`, `[`, `]`, `<`, `>` SHALL be an error, as SHALL any other scheme; URLs SHALL never be escaped or re-encoded.

#### Scenario: javascript URL rejected
- **WHEN** a `link` event carries `url: "javascript:alert(1)"`
- **THEN** validation SHALL report an error

#### Scenario: URL spelling and markdown-breaking characters
- **WHEN** URLs are `HTTPS://x`, `https:x`, ` https://x` and `https://x.example/a|b)c](javascript:1)`, and an attachment `location` is `HTTP://x`
- **THEN** `HTTPS://x` and the `location` SHALL be valid and each other URL SHALL be an error

### Requirement: Change path shape

A change `path` SHALL match `^(?:[a-z0-9._-]+/)*openspec/changes/(?:archive/[0-9]{4}-[0-9]{2}-[0-9]{2}-)?[a-z0-9][a-z0-9-]*$` and SHALL contain no segment made only of dots (`.`, `..`, `...`), no leading `/` and no backslash; an archive date SHALL be a valid calendar date.

#### Scenario: Parent-directory change path rejected
- **WHEN** a change `link` carries `path: "../other/openspec/changes/x"`
- **THEN** validation SHALL report an error

#### Scenario: Dot segment and non-calendar archive date rejected
- **WHEN** change paths are `./openspec/changes/x` and `openspec/changes/archive/2026-13-45-x`
- **THEN** validation SHALL report an error for each

### Requirement: Tickets link openspec changes

A change link SHALL be a `link` event with `change` and the repo-relative `path` of the change directory; change relations SHALL be identified by `path`. Archiving SHALL be an `unlink` of the old path plus a `link` of `openspec/changes/archive/<date>-<name>`. `relations.md` SHALL list the paths under `changes` and a `## Changes` row linking `<path>/proposal.md`.

#### Scenario: Per-module changes with one name
- **WHEN** a ticket links `feature-x` at `openspec/changes/feature-x` and at `modules/judo-tatami/openspec/changes/feature-x`
- **THEN** both SHALL be listed, and archiving one SHALL leave the other unchanged

#### Scenario: Archived change relinked
- **WHEN** the unlink + link pair for the archived path is appended
- **THEN** the derived row SHALL link `…/archive/2026-12-01-fix-x/proposal.md`

### Requirement: Change path existence

A recorded change path SHALL exist when the tracked-file list holds at least one file under `<path>/` (a submodule gitlink alone does not count); a recorded path that does not exist SHALL be a warning.

#### Scenario: Missing change path warns
- **WHEN** the recorded path is absent (e.g. uninitialised submodule)
- **THEN** validation SHALL report a warning and no error, and derivation SHALL be unchanged

### Requirement: Pull request and commit links

PR and commit links SHALL be `link` events; `relations.md` SHALL list them as `prs` and `commits` and in `## Pull requests` / `## Commits` body sections.

#### Scenario: PR rendered
- **WHEN** a folder has a `link` event with `pr: https://github.com/o/r/pull/7`
- **THEN** `relations.md` SHALL list the URL under `prs` and in `## Pull requests`

### Requirement: Flat frontmatter

Every `.md` under `tickets/`, except files under a ticket's `attachments/` directory, SHALL start with frontmatter holding only scalars and lists of scalars, in the key order of its kind. Literal `null`/`~`, nested maps, lists of objects, anchors and aliases SHALL be errors.

#### Scenario: Literal null rejected
- **WHEN** `ticket.md` contains `parent: null`
- **THEN** validation SHALL report an error, while `parent:` SHALL be valid

#### Scenario: Nested map rejected
- **WHEN** a frontmatter value is a nested map
- **THEN** validation SHALL report an error

#### Scenario: Markdown attachment exempt
- **WHEN** a tracked `tickets/JNG-10/attachments/a-7K2M9P-notes.md` without frontmatter has its `attachments.md` row
- **THEN** validation SHALL NOT report a frontmatter error for it

### Requirement: YAML scalar typing

Frontmatter and `config.yaml` SHALL be read as YAML 1.2 core, with anchors and aliases an error; standard validation SHALL use a YAML 1.2 parser (PyYAML is YAML 1.1); a Python producer SHALL use a YAML 1.2 core loader without a timestamp resolver, so dates stay strings. Dates SHALL be bare `YYYY-MM-DD`. A string-typed key SHALL hold a string after parsing.

#### Scenario: Numeric title must be quoted
- **WHEN** `title: 1234` or `labels: [True]` is unquoted
- **THEN** validation SHALL report an error

#### Scenario: Quoted date rejected
- **WHEN** `created: "2026-11-16"`
- **THEN** validation SHALL report an error

### Requirement: YAML 1.1 boolean words

A hand-written plain YAML 1.1 boolean word (e.g. `yes`, `Off`, `NO`) SHALL be valid and read as a string; quoting such a word is an emitter rule only.

#### Scenario: Norway problem
- **WHEN** a label is `NO` unquoted
- **THEN** it SHALL be read as the string `NO` and validation SHALL report no diagnostic, as for hand-written `labels: [yes]` and `resolution: Off`

#### Scenario: YAML 1.1 boolean word quoted
- **WHEN** the emitter writes the label `yes` or the resolution `Off`
- **THEN** it SHALL write them double-quoted

### Requirement: NFC string comparison

Strings SHALL be NFC-normalised before any comparison (people names, keys, themes, condition values). A string with more than 30 combining marks in a row SHALL be compared as it is, because normalising it takes quadratic time.

#### Scenario: NFC-equal names match
- **WHEN** `assignee` is `Róbert` in decomposed form and `people` lists `Róbert` in composed form
- **THEN** no people warning SHALL be reported

### Requirement: Plain scalars resolve alike

A plain scalar SHALL resolve to the same value under kb's parser and YAML 1.2 core: only `true`, `false`, `-?\d+` and `-?\d+\.\d+` MAY resolve to non-strings, and a non-negative integer key SHALL carry no sign (`-0` SHALL be an error).

#### Scenario: Negative zero rejected
- **WHEN** `ticket.md` contains `rank: -0`
- **THEN** validation SHALL report an error, while `rank: 05` SHALL be the integer `5`

### Requirement: Non-core plain scalars

Any plain scalar other than `true`, `false`, `-?\d+` and `-?\d+\.\d+` that YAML 1.2 core resolves to null, bool, int or float (e.g. `Null`, `NULL`, `True`, `+5`, `0x1f`, `0o17`, `1e3`, `.inf`, `.nan`) SHALL be an error, and the emitter SHALL double-quote such string values and every YAML 1.1 boolean word (`yes`, `no`, `on`, `off`, `y`, `n`, any case) used as a string.

#### Scenario: Null-like plain scalar rejected
- **WHEN** `ticket.md` contains `resolution: NULL`
- **THEN** validation SHALL report an error, while `resolution: "NULL"` SHALL be the string `NULL`

### Requirement: kb-safe frontmatter

Frontmatter SHALL stay within the profile kb's parser reads identically to YAML 1.2: line shape per "Frontmatter line shape"; string scalars plain or double-quoted without `"` or `\` inside; no single-quoted scalars; no ` #` inside a plain scalar; an inline list only when no item value contains `,`, `#`, `"`, `'`, `[`, `]`, `{` or `}`, else a block list; no folded or multi-line scalars. The format core's emitter SHALL produce only this profile.

#### Scenario: Escaped quote rejected
- **WHEN** `title: "Say \"hi\""`
- **THEN** validation SHALL report an error

#### Scenario: Comma in list item
- **WHEN** a component is `Model, Editor`
- **THEN** the emitter SHALL write `components` as a block list and the inline form SHALL be an error

#### Scenario: Long title on one line
- **WHEN** the emitter writes a 150-character title
- **THEN** the title SHALL be on one line

### Requirement: CRLF in frontmatter

Every frontmatter check SHALL run on the text after replacing each `\r\n` with `\n`; a lone `\r` SHALL be an error.

#### Scenario: CRLF frontmatter accepted
- **WHEN** a valid tree is checked out with `core.autocrlf=true`, so frontmatter and body lines end in `\r\n`
- **THEN** validation SHALL report no diagnostic, while a lone `\r` inside a frontmatter line SHALL be an error

### Requirement: No tabs in frontmatter

A frontmatter line SHALL contain no tab, neither before a ` #` comment nor inside a scalar.

#### Scenario: Tab inside a title
- **WHEN** `ticket.md` contains `title: "a\tb"` with a literal tab character
- **THEN** validation SHALL report an error

### Requirement: Frontmatter line shape

Every frontmatter key line SHALL match `^[a-z_][a-z0-9_]*: ?` at column 0 and SHALL be followed only by its contiguous `  - ` item lines; blank and comment lines SHALL NOT appear inside frontmatter.

#### Scenario: Comment inside a block list
- **WHEN** `labels:` is followed by `  - a`, `  # note`, `  - b`
- **THEN** validation SHALL report an error (kb reads `[a]`, YAML `[a, b]`)

#### Scenario: Indented key
- **WHEN** a frontmatter line is `  title: foo`
- **THEN** validation SHALL report an error

### Requirement: kb-safe scalars and items

A list item value SHALL be non-empty and SHALL NOT begin or end with `"` or `'`. A plain scalar or plain list item SHALL NOT begin with `#` or a YAML indicator (`-?:,[]{}&*!|>'"%@` or backtick), contain `: ` or end with `:`; the emitter SHALL double-quote such strings (which still contain no `"` or `\`). An empty value SHALL appear only for an empty-able key: every scalar key except `schema` and `key`; an empty list SHALL be written `[]`, never as an empty value.

#### Scenario: Empty list item
- **WHEN** `labels: [a, , b]`
- **THEN** validation SHALL report an error

#### Scenario: Quote-edged block item
- **WHEN** a block list item is `- 'x`
- **THEN** validation SHALL report an error

#### Scenario: Colon in a title quoted
- **WHEN** the emitter writes the title `Zeta migration (JNG-6349): upstream issues`
- **THEN** it SHALL write it double-quoted, and the plain form SHALL be an error

#### Scenario: Leading hash quoted
- **WHEN** the emitter writes the title `#42 crash`
- **THEN** it SHALL write `title: "#42 crash"`

#### Scenario: Empty values
- **WHEN** `ticket.md` contains `schema:` or `labels:` with an empty value
- **THEN** validation SHALL report an error, while empty `title:` and `rank:` SHALL be valid

### Requirement: No edge whitespace

No plain scalar or list item SHALL begin or end with a character of the JS `String.prototype.trim` whitespace set, which includes U+00A0 and U+FEFF; producers in other languages SHALL use that set, not their own `strip`.

#### Scenario: Non-breaking space at a title edge
- **WHEN** `ticket.md` contains `title: abc` followed by U+00A0
- **THEN** validation SHALL report an error (kb reads `abc`, YAML keeps the U+00A0)

### Requirement: Emitter fallback for quotes and backslashes

Every frontmatter string SHALL be normalised before emission: `"` → `'`, `\` → `/`, tab and Unicode Cc, Zl, Zp → space; then edge whitespace and, for list items, edge `'` are trimmed until stable, and an empty item is dropped. A frontmatter value containing `"`, `\`, a tab or a Cc, Zl or Zp character SHALL fail validation. Derived values and `people` names SHALL be compared after this normalisation; the body heading keeps the original title.

#### Scenario: Backslash in a label
- **WHEN** a producer emits the label `C:\temp "x"`
- **THEN** the frontmatter SHALL carry the item `C:/temp 'x` (a list item ends in no quote) and validate, while the same string as a scalar SHALL be `C:/temp 'x'`

#### Scenario: Item reduced to a quote is dropped
- **WHEN** a producer emits the labels `ok` and `"`
- **THEN** the frontmatter SHALL carry `labels: [ok]`

#### Scenario: Quoted assignee agrees
- **WHEN** an `assign` event carries `Jane "JB" Brown`
- **THEN** `ticket.md` SHALL carry `assignee: Jane 'JB' Brown` and no derived-value disagreement SHALL be reported

### Requirement: Canonical emitter

The format core's emitter SHALL write canonical bytes: `key: value`; inline lists `[a, b]` without inner padding; block lists (`- item`) only when the kb-safe profile requires them; every `tags` item double-quoted, other values double-quoted only when needed; an empty scalar as `key:` without trailing space; an empty list as `key: []`; delimiter lines `---`; LF line endings; a trailing newline. The `yaml` dependency SHALL be pinned to an exact version.

#### Scenario: Canonical list bytes
- **WHEN** the emitter writes `labels` with values `a` and `b`
- **THEN** the line SHALL be `labels: [a, b]`

#### Scenario: Empty value bytes
- **WHEN** the emitter writes `ticket.md` with no `parent` and no `labels`
- **THEN** the lines SHALL be `parent:` and `labels: []`, the file SHALL start with `---\n` and contain no `\r`

### Requirement: Closed schemas

Each kind SHALL validate against its closed repo schema `tickets/.schema/<kind>.json` (JSON Schema 2020-12, "Repo schemas"), which a standard validator applies to the plain YAML 1.2 parse. The kinds SHALL be `guide`, `ticket`, `relations`, `comments`, `attachments`, `event`, `config` and `binding`. Repo-configured values SHALL NOT be enumerated in schemas; the tree check SHALL verify them, and relation keys, against `config.yaml`.

#### Scenario: Unknown key fails
- **WHEN** `ticket.md` contains `summary:`
- **THEN** validation SHALL report an error naming `summary`

#### Scenario: Standard validator accepts a valid tree
- **WHEN** every file of a valid fixture tree is parsed with a YAML 1.2 parser and validated with ajv 2020-12 + ajv-formats against the tree's `tickets/.schema/` files
- **THEN** every file SHALL pass, including files with empty required keys

#### Scenario: Misspelt relation key
- **WHEN** `relations.md` contains `blcoks: [JNG-20]`
- **THEN** the tree check SHALL report an error

### Requirement: Relation key names

The template `relations.json` SHALL list its reserved keys under `properties` and admit relation keys via `additionalProperties: <array subschema>`, with no key pattern. The format core SHALL check in code that every relation key of a `relations.md` matches `^[a-z][a-z0-9_]*$`, whatever the repo `relations.json` admits ("Core invariants in code").

#### Scenario: Reserved key not matched by the relation subschema
- **WHEN** `relations.md` carries `parent: JNG-1`
- **THEN** `parent` SHALL be validated as a string only, not against the relation-list subschema

#### Scenario: Upper-case relation key
- **WHEN** `relations.md` carries `Blocks: [JNG-20]`, under the template `relations.json` or a repo one admitting any key
- **THEN** validation SHALL report an error naming `Blocks`

### Requirement: Schema changes are applied, not migrated

A change to a repo schema or to `config.yaml` (add, rename, retype or retire a key or an entry) SHALL be applied by rewriting the affected files through the producer's single write path, never by a format migration: the tree check SHALL report every file that no longer conforms in one run, and every affected file SHALL be rewritten in the same change (no lazy normalisation). Event lines SHALL never be rewritten. A key or value still written under a `formerly` name SHALL be reported as `name-former` naming the current name, so a producer can apply the renames mechanically (`tix validate --fix`, `ticket-handler-cli`). Where a fix needs a human choice (a retired value, `name-former-duplicate`, a retyped value, a new required key, `key-role-unbound`), the change SHALL wait for it; no fixer guesses.

#### Scenario: Added required key
- **WHEN** the repo's `ticket.json` adds a required string key `team` and no `ticket.md` carries it
- **THEN** validation SHALL report `schema-missing-key` for every `ticket.md`, in one run

#### Scenario: Renamed key
- **WHEN** the repo's `ticket.json` renames `fix_versions` to `releases` with `formerly: [fix_versions]`, `key_roles: {fix_versions: releases}` and a `ticket.md` still carries `fix_versions`
- **THEN** validation SHALL report `name-former` for that file naming `releases`, and also `schema-unknown-key` for `fix_versions` and `schema-missing-key` for `releases` (those rules treat no `formerly` name as active)

#### Scenario: Retyped key
- **WHEN** the repo's `ticket.json` changes `rank` from integer to string and a `ticket.md` carries `rank: 5`
- **THEN** validation SHALL report `schema-value` for that file

### Requirement: Double schema binding

`tickets/.frontmatter.yaml` SHALL validate against the repo's `binding.json` and SHALL bind each glob (`.md` files, `*/events.jsonl`, `config.yaml`) to one schema path relative to `tickets/`, `.schema/<kind>.json`; a list of schemas SHALL be an error. With `closed: true` a `.md` matched by no rule SHALL be invalid, and a file's `schema:` SHALL name its kind without a version (`schema: ticket`).

#### Scenario: Unbound markdown file
- **WHEN** `tickets/JNG-10/notes.md` exists and no rule matches
- **THEN** validation SHALL report an error

#### Scenario: Schema key disagrees with rule
- **WHEN** `JNG-10/relations.md` carries `schema: ticket`, or `schema: ticket/relations@1`
- **THEN** validation SHALL report an error

#### Scenario: Unknown binding key
- **WHEN** `.frontmatter.yaml` contains a `checks:` block
- **THEN** validation against the repo's `binding.json` SHALL report an error, as for a rule whose `schema` is a list

### Requirement: Kind fixed by path

The binding is untrusted: the format core SHALL fix each file's kind by its path (`AGENTS.md` → guide, `*/ticket.md` → ticket, `*/relations.md` → relations, `*/comments.md` → comments, `*/attachments.md` → attachments, `*/events.jsonl` → event per line, `config.yaml` → config). A rule SHALL name the `.schema/<kind>.json` of that kind, matched as that exact string; a rule naming a schema of another kind, or the same file spelt otherwise (`./.schema/ticket.json`, `.schema//ticket.json`, `tickets/.schema/ticket.json`), SHALL be `schema-unbound`.

#### Scenario: Binding swaps a kind
- **WHEN** `.frontmatter.yaml` binds `*/ticket.md` to `.schema/guide.json`
- **THEN** validation SHALL report an error and SHALL validate `ticket.md` files as kind `ticket`

#### Scenario: Schema path spelt differently
- **WHEN** `.frontmatter.yaml` binds `*/ticket.md` to `./.schema/ticket.json` or `.schema//ticket.json`
- **THEN** validation SHALL report `schema-unbound` on `tickets/.frontmatter.yaml`, while a rule naming `.schema/ticket.json` SHALL report none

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

`config.yaml` SHALL validate against the repo's `config.json` and define the workflow (ordered states, initial, start, ready, category map onto `todo | in-progress | done`, optional `labels`; no transition graph), resolutions, types, priorities (ordered highest first), relation pairs, `comment_themes`, `modules`, `people`, `bots`, `search_weights`, and the optional `key_roles` ("Key roles"); it SHALL hold no attachment configuration and no tool version. Status, type, priority, resolution and relation keys used in tickets SHALL be active values defined there ("Current files use active names").

#### Scenario: Unknown status
- **WHEN** `ticket.md` says `status: wip` and `wip` is no state
- **THEN** validation SHALL report an error

#### Scenario: Reserved relation name
- **WHEN** `config.yaml` defines a relation named `status`
- **THEN** `config.yaml` validation SHALL report an error

#### Scenario: Config with transitions rejected
- **WHEN** `config.yaml` carries `workflow.transitions` or `workflow.retired_transitions` and the repo `config.json` is the bundled template
- **THEN** `config.yaml` validation SHALL report `schema-unknown-key`

### Requirement: Initial state

`workflow.initial` SHALL be an active state outside the `done` category.

#### Scenario: Initial state in a done category
- **WHEN** `config.yaml` sets `workflow.initial` to a `done`-category state, and, separately, to a retired state
- **THEN** `config.yaml` validation SHALL report `workflow-ref` for the first and `name-retired` for the second

### Requirement: Start and ready states

`config.yaml` SHALL require `workflow.start`, an active state of category `in-progress`, and `workflow.ready`, an active state of category `todo`; any other value SHALL be a `config.yaml` error. Retiring `workflow.initial`, `workflow.start` or `workflow.ready` SHALL therefore be an error; a rename of one SHALL update the key. `tix claim` moves to `workflow.start`, `tix next` picks from `workflow.ready` (`ticket-handler-cli`).

#### Scenario: Start state in the wrong category
- **WHEN** `config.yaml` sets `workflow.start` to a `todo`-category, `done`-category, retired or unknown state
- **THEN** `config.yaml` validation SHALL report `workflow-ref`, `workflow-ref`, `name-retired` and `name-unknown` respectively

#### Scenario: Ready state in the wrong category
- **WHEN** `config.yaml` sets `workflow.ready` to an `in-progress`-category, `done`-category, retired or unknown state
- **THEN** `config.yaml` validation SHALL report `workflow-ref`, `workflow-ref`, `name-retired` and `name-unknown` respectively

#### Scenario: Start or ready missing
- **WHEN** `config.yaml` omits `workflow.start` or `workflow.ready`
- **THEN** `config.yaml` validation SHALL report `schema-missing-key`

### Requirement: Template workflow

The template `templates/config.yaml` SHALL set `workflow.states` to `backlog`, `todo`, `in-progress`, `in-review`, `done`, `not-planned`, `duplicate` in this order; `workflow.category` backlog, todo → `todo`, in-progress, in-review → `in-progress`, done, not-planned, duplicate → `done`; `workflow.initial: backlog`, `workflow.start: in-progress`, `workflow.ready: todo`.

#### Scenario: Template config is valid
- **WHEN** the packed `templates/config.yaml` is validated against the template `config.json`
- **THEN** validation SHALL report no diagnostic, and `workflow.states`, `initial`, `start`, `ready` and `category` SHALL equal the values of this requirement

### Requirement: Template labels, relations and resolutions

The template `templates/config.yaml` SHALL set `workflow.labels` to Backlog, Todo, In progress, In review, Done, Not planned, Duplicate. Its relations SHALL include the pairs `blocks`/`is_blocked_by` and `duplicates`/`is_duplicated_by`; blocking SHALL be a relation (plus an optional `blocked` label), not a state. Its `resolutions` SHALL hold no entry that merely duplicates a state.

#### Scenario: Template labels and relations
- **WHEN** the packed `templates/config.yaml` is read
- **THEN** `workflow.labels` SHALL map the seven states to these display names, `relations` SHALL hold `duplicates`/`is_duplicated_by`, and `resolutions` SHALL hold no `Duplicate` or won't-do entry

### Requirement: State order and backward moves

`stateRank(config, state)` SHALL map `state` through `formerly` names first ("Former names") and SHALL return the index of the resulting state in `workflow.states` (retired states included, so ranks of active states MAY have gaps), or `undefined` when it names no state, except that every `done`-category state SHALL get the rank of the first `done`-category state; it SHALL be pure. A move SHALL be backward when `stateRank(to) < stateRank(from)`. Backward SHALL NOT be a validation diagnostic: the tree check, `tix validate`, `tix resolve` and `src` moves SHALL never report it; producers MAY warn at write time (`ticket-handler-cli`).

#### Scenario: Template ranks
- **WHEN** `stateRank` runs over the template config
- **THEN** `backlog`, `todo`, `in-progress`, `in-review` SHALL rank 0, 1, 2, 3, and `done`, `not-planned`, `duplicate` SHALL all rank 4

#### Scenario: Backward and forward moves
- **WHEN** moves `in-review → in-progress`, `done → todo`, `todo → backlog`, `not-planned → in-progress`, `done → not-planned` and `not-planned → duplicate` are ranked with the template config
- **THEN** the first four SHALL be backward and the last two SHALL NOT

#### Scenario: Rank of a former or unknown name
- **WHEN** `in-review` carries `formerly: [review]` and `stateRank` runs for `review` and for `nope`
- **THEN** `review` SHALL rank as `in-review`, and `nope` SHALL yield `undefined`

#### Scenario: Backward move is no diagnostic
- **WHEN** a folder holds a valid `move` `done → todo`
- **THEN** the tree check SHALL report no diagnostic for it

### Requirement: Reserved relation names

A relation name or inverse SHALL match `^[a-z][a-z0-9_]*$`, SHALL NOT be `parent` or `child` (built in), and SHALL NOT be a key of any kind's schema (the repo's `ticket.json`, `relations.json`, `comments.json`, `attachments.json`, `guide.json`), a kb default searchable or facet key (`title`, `description`, `aliases`, `keywords`, `tags`, `status`, `author`, `category`, `date`), or `kb`.

#### Scenario: kb as a relation name
- **WHEN** `config.yaml` defines a relation named `kb`
- **THEN** `config.yaml` validation SHALL report an error

#### Scenario: Comments key as a relation name
- **WHEN** `config.yaml` defines a relation whose inverse is `authors`
- **THEN** `config.yaml` validation SHALL report an error

### Requirement: Configuration changes

A change to `config.yaml` SHALL be accompanied by regeneration of every affected folder in the same PR; the tree check SHALL report every resulting derived-value mismatch. Rendering SHALL NOT depend on the order of entries in `config.yaml`. A state, relation direction or resolution name an event uses (an entry's name or a `formerly` name) removed from `config.yaml` SHALL be `config-name-removed` with a comparison base whose `config.yaml` had it, else `name-unknown`; an entry SHALL be deleted only when no event names it, else it stays as `retired: true`. A type or priority (or another entry a current file's static value names) deleted from `config.yaml` while a current file uses it SHALL be `config-name-removed` on `config.yaml` with a comparison base whose `config.yaml` had it, and in every case `name-unknown` on each current file using it (no suppression for current files; for events `config-name-removed` replaces `name-unknown`).

#### Scenario: Relation pairs reordered
- **WHEN** only the order of `relations` entries in `config.yaml` changes
- **THEN** no derived file SHALL change

#### Scenario: State renamed without regeneration
- **WHEN** a PR renames state `in-review` to `review` (`formerly: [in-review]`) and regenerates no folder
- **THEN** validation SHALL report an error for every folder whose derived `status` was `in-review`

#### Scenario: State removed while events use it
- **WHEN** a PR deletes state `in-review` from `workflow.states` keeping it neither as a retired entry nor in a `formerly` list, and an event uses `in-review`
- **THEN** validation with that base SHALL report a `config-name-removed` error for that event, naming `in-review` and the `retired: true` and `formerly` options, and validation without a base a `name-unknown` error instead

#### Scenario: Type removed while tickets use it
- **WHEN** a PR deletes type `Spike` from `types` and `T-1`, `T-2` carry `type: Spike`
- **THEN** validation with a base whose `config.yaml` had `Spike` SHALL report `config-name-removed` on `config.yaml` naming `Spike` and `name-unknown` on `T-1` and on `T-2`, and validation without a base the two `name-unknown` only

### Requirement: Config edits that history depends on

With a comparison base, a `config.yaml` edit (the tree's `config.yaml` against the base's) SHALL be an error, naming what depends on it, when it changes: the category of a state any event uses into or out of `done` (also via a `formerly` rename; `todo` ↔ `in-progress` is allowed); `prefix` or a `local_prefixes` entry a folder or a link without `url` uses; the `inverse` of a pair a link uses (except by a rename via `formerly`).

#### Scenario: Re-categorised state
- **WHEN** a `create` uses `triage` and a PR changes `triage` from category `todo` to `done`
- **THEN** validation SHALL report a `config.yaml` error naming `triage`

#### Scenario: Re-categorised intermediate state
- **WHEN** a folder moved `in-progress → qa` and later `qa → done`, so no `create` and no folded `status` uses `qa`, and a PR changes `qa` from category `in-progress` to `done`
- **THEN** validation with a base SHALL report a `config.yaml` error naming `qa`, and validation without a base SHALL NOT run this check

#### Scenario: Rename into another category
- **WHEN** a `move` uses `qa` (category `in-progress`) and a PR adds `qa` to the `formerly` list of `review`, a `done`-category state
- **THEN** validation with a base SHALL report a `config.yaml` error naming `qa`

#### Scenario: Category change between open categories
- **WHEN** a `move` uses `qa` (category `in-progress`), `T-5` folds to `qa`, and a PR changes `qa` to category `todo`
- **THEN** validation with a base SHALL report no `config.yaml` error, and `T-5/ticket.md` SHALL be `derived-mismatch` on `status_category` until it is regenerated

### Requirement: Config edits to initial state, types and priorities

With a comparison base, a `config.yaml` edit (the tree's `config.yaml` against the base's) SHALL be an error, naming what depends on it, when it changes `workflow.initial` to another state (a `formerly` rename is the same state, "Former names") while an imported folder without `create` or `move` folds from it. Removing a `type` or `priority` a ticket uses is `config-name-removed` ("Configuration changes").

#### Scenario: Initial state changed under an imported folder
- **WHEN** an imported folder has no `create` and no `move`, and a PR changes `workflow.initial`
- **THEN** validation SHALL report a `config.yaml` error naming that folder

### Requirement: Former names

Every `config.yaml` entry — a state, resolution, type or priority, written as a bare name or as `{name, formerly?, retired?}`, and a relation pair `{name, inverse, formerly?, inverse_formerly?, retired?}` — and every property of a repo schema (custom annotation keyword `formerly`) MAY carry `formerly: [old names]` (`inverse_formerly` for the inverse direction of a pair). `formerly` and `inverse_formerly` SHALL each be a non-empty list of unique, non-empty names; anything else (empty list, empty string, duplicate, scalar instead of list) SHALL be `schema-value` in `config.yaml` and `meta-schema` in a schema annotation. A self-inverse pair (`inverse` equals `name`) SHALL carry both lists or neither, holding the same names in any order (no exception: producers always write both); only one present, or differing lists, SHALL be `schema-value`. A rename SHALL keep the entry, change its name and append the old name to `formerly`, keeping earlier former names. A name in an event SHALL resolve when it equals an entry's name or one of its `formerly` names, and the fold SHALL map it to the entry's current name, so derived files show the current name after `regenerate` with no per-ticket event. A `formerly` rename of a state SHALL be the same state, `workflow.initial` included: wherever two state names are compared (a `create` status against `workflow.initial` of the tree or of the comparison base, the fold start of an imported folder, a `move` `from` against the folded status, a `config.yaml` edit against the base), both SHALL be mapped through `formerly` first, so renaming `workflow.initial` SHALL NOT invalidate an existing `create` or an imported folder. The templates carry no `formerly`.

#### Scenario: Old events survive a rename
- **WHEN** state `review` carries `formerly: [in-review]` and a `move` has `to: in-review`
- **THEN** validation SHALL report no error for that event and the folded `status` SHALL be `review`

#### Scenario: Resolution rename
- **WHEN** resolution `Won't do` carries `formerly: [Wont fix]` and an older `move` into `not-planned` carries `resolution: Wont fix`
- **THEN** the event SHALL be valid and `ticket.md` SHALL carry `resolution: Won't do`

#### Scenario: Relation rename
- **WHEN** the pair `blocks`/`blocked_by` carries `inverse_formerly: [is_blocked_by]` and an older `link` uses `rel: is_blocked_by`
- **THEN** the event SHALL be valid and `relations.md` SHALL list the target under `blocked_by`

#### Scenario: Repeated rename
- **WHEN** state `c` carries `formerly: [a, b]` and events use `a` and `b`
- **THEN** both SHALL fold to `c`

#### Scenario: Initial state renamed
- **WHEN** the base has `workflow.initial: backlog`, a PR renames it to `{name: open, formerly: [backlog]}` with `workflow.initial: open`, `T-1` has a `create` without `src` carrying `status: backlog`, and imported `T-3` has no `create` and no `move`
- **THEN** validation with the base SHALL report no error for `T-1`'s `create` and no `config.yaml` error, and `T-1` and `T-3` SHALL fold to `status: open`

#### Scenario: Malformed formerly list
- **WHEN** `config.yaml` entries carry `formerly: []`, `formerly: [""]`, `formerly: [a, a]` or `formerly: a`, and a repo schema property the annotation `formerly: []`
- **THEN** each `config.yaml` case SHALL be `schema-value` and the schema case `meta-schema`

#### Scenario: Self-inverse pair renamed
- **WHEN** the self-inverse pair `relates_to`/`relates_to` carries `formerly: [related]` and `inverse_formerly: [related]`; and, separately, only `formerly: [related]`, or `formerly: [a, b]` with `inverse_formerly: [a]`
- **THEN** the first SHALL report no diagnostic (no `name-former-claimed`), and each of the others `schema-value` on `config.yaml`

#### Scenario: Templates without formerly
- **WHEN** the packed `templates/config.yaml` and `schemas/*.json` are read
- **THEN** none SHALL carry `formerly`, `inverse_formerly` or `retired`

### Requirement: No name reuse

A name in any `formerly` list SHALL never be an active name again, so every name keeps one meaning and no rename date is needed. Within each name space — states, resolutions, types, priorities, relation directions (incl. the built-in `parent` and `child`) and the properties of each repo schema — every entry name and every `formerly` name SHALL be unique: a `formerly` name equal to an entry's name, active or retired, SHALL be `name-reused`, and one name in two entries' `formerly` lists SHALL be `name-former-claimed`; the identical `formerly` and `inverse_formerly` of a self-inverse pair are one claim. With a comparison base, a name an event uses SHALL resolve to the same entry as on the base (the entry of the same name, or the entry whose `formerly` holds the base entry's name), and no two base entries SHALL resolve to one tree entry, else `name-reused`: `formerly` records renames, never merges.

#### Scenario: Former name made active again
- **WHEN** state `review` carries `formerly: [in-review]` and `workflow.states` also lists `in-review`
- **THEN** `config.yaml` validation SHALL report `name-reused` naming `in-review`

#### Scenario: Former name claimed twice
- **WHEN** resolutions `Won't do` and `Rejected` both carry `formerly: [Wont fix]`
- **THEN** `config.yaml` validation SHALL report `name-former-claimed` naming `Wont fix`

#### Scenario: Name reused against the base
- **WHEN** on the base state `review` carries `formerly: [qa]` and an event uses `qa`, and the tree drops `qa` from that list and adds a new state `qa`
- **THEN** validation with that base SHALL report `name-reused` naming `qa`

#### Scenario: Property former name reused
- **WHEN** the repo's `ticket.json` has a property `releases` with `formerly: [fix_versions]` and also a property `fix_versions`
- **THEN** validation SHALL report `name-reused` for `tickets/.schema/ticket.json`, and every `ticket.md` SHALL then be checked against the core invariants only ("Repo schema with a reused name")

#### Scenario: Merge through formerly rejected
- **WHEN** the base has active states `qa` and `review`, an event uses `qa`, and the tree drops `qa` and adds it to `review`'s `formerly`
- **THEN** validation with that base SHALL report `name-reused` naming `qa`

### Requirement: Repo schema with a reused name

A repo schema reporting `name-reused` SHALL be treated as failing the meta-schema: files of its kind SHALL be checked against the core invariants only, as for `meta-schema` ("Bundled meta-schema").

#### Scenario: Reused name disables the repo schema
- **WHEN** the repo's `ticket.json` reports `name-reused` and also requires a repo key `team` that `T-1/ticket.md` lacks
- **THEN** validation SHALL report `name-reused` and no `schema-missing-key` for `team`

### Requirement: Retirement flag

Every `config.yaml` entry MAY carry `retired: true`. A retired entry SHALL keep its place and attributes (a retired state its `category`, a retired relation pair both directions and their inverse), so events naming it still resolve and fold. Retirement SHALL carry no date: current files and `config.yaml` references SHALL use active names only ("Current files use active names", "Retired values are not folded"). An entry SHALL be deleted only when no event names it ("Configuration changes"). The template holds no retired entry.

#### Scenario: Retired state keeps its category
- **WHEN** state `closed` is `retired: true` with category `done` and a folder holds a `move` `in-review → closed` followed by `closed → done`
- **THEN** both moves SHALL fold with `closed` in category `done` and no diagnostic SHALL be reported

#### Scenario: Retired state without its category
- **WHEN** state `blocked` is `retired: true` and `workflow.category` has no `blocked` key
- **THEN** `config.yaml` validation SHALL report `schema-missing-key`

#### Scenario: Retired relation pair
- **WHEN** the pair `blocks`/`is_blocked_by` is `retired: true` and each folder of a linked pair later holds its `unlink`
- **THEN** `config.yaml` validation SHALL report no error, the inverse of the retired `blocks` SHALL be `is_blocked_by`, and the unlinks SHALL be valid

#### Scenario: Old event with a retired resolution
- **WHEN** resolution `Duplicate` is `retired: true`, a `move` into `not-planned` carries `resolution: Duplicate`, and a later same-status move set `Won't do`
- **THEN** validation SHALL report no error and no warning for that ticket

### Requirement: Current files use active names

Every frontmatter key and static value of a current file, and every `config.yaml` reference to an entry (`workflow.initial`, `start`, `ready`, `workflow.category` keys, `workflow.labels` keys, the names in `search_weights` conditions; every map keyed by an entry name), SHALL use active names only: a retired name SHALL be `name-retired`, a `formerly` name `name-former` naming the current name, and validation SHALL list every offender. A `workflow.category` key of a retired state is required ("Retirement flag"), not an offence. A former name of a retired entry SHALL be `name-retired` only (no `name-former`), and a fixer (`tix validate --fix`) SHALL NOT change it: a human chooses a value or reverts. A frontmatter block holding a static key (a repo schema property) together with a key that is one of that property's `formerly` names SHALL be `name-former-duplicate`, whose message names both keys and the remedy `tix edit <KEY> --unset <former key>` (with `--set <key>=…` to keep the old value); that former key SHALL NOT also be reported as `name-former` (one error per pair), the pair SHALL NOT be a `frontmatter-parse` repeated key (the keys differ), equal values under both keys SHALL change nothing, and `tix validate --fix` SHALL NOT change either key: a human chooses the value. The one exception is a merge: `tix resolve` keeps the current key, applies `tix edit <KEY> --unset <former key>` itself and warns naming both values (`ticket-handler-cli`). No list value can hold a former and a current value, since no list-valued entry kind carries `formerly` (design Open Question 14). Derived values follow "Derived files agree with their folder" and "Retired values are not folded". The fix SHALL be an ordinary producer write (`tix move`, `tix unlink`, `tix edit`, or `tix validate --fix` applying the `formerly` renames; `ticket-handler-cli`).

#### Scenario: Retired type still used
- **WHEN** type `Story` is `retired: true` and two `ticket.md` files carry `type: Story`
- **THEN** validation SHALL report `name-retired` for each of them

#### Scenario: Former value still written
- **WHEN** priority `P1` carries `formerly: [High]` and a `ticket.md` carries `priority: High`
- **THEN** validation SHALL report `name-former` naming `P1`

#### Scenario: Config reference to a retired state
- **WHEN** `workflow.ready` names a retired state
- **THEN** `config.yaml` validation SHALL report `name-retired`

#### Scenario: Former name of a retired entry
- **WHEN** type `Feature` is `retired: true` with `formerly: [Story]` and a `ticket.md` carries `type: Story`
- **THEN** validation SHALL report `name-retired` for that file and no `name-former`

#### Scenario: Key and its former name in one file
- **WHEN** the repo's `ticket.json` property `fix_versions` carries `formerly: [releases]` and `T-1/ticket.md` carries `releases: [1.2]` and `fix_versions: [1.3]`
- **THEN** validation SHALL report one `name-former-duplicate` for that file naming `fix_versions` and `releases` and the remedy `tix edit T-1 --unset releases`, and no `name-former` and no `frontmatter-parse` for that pair

#### Scenario: Same value under a key and its former name
- **WHEN** the property `fix_versions` carries `formerly: [releases]` and `T-1/ticket.md` carries `releases: [1.3]` and `fix_versions: [1.3]`
- **THEN** validation SHALL report `name-former-duplicate` for that file, as for differing values

#### Scenario: Config map keyed by a former name
- **WHEN** state `review` carries `formerly: [in-review]`, and `workflow.category`, `workflow.labels` or a `search_weights` condition uses `in-review`
- **THEN** `config.yaml` validation SHALL report `name-former` naming `review` for each

### Requirement: Event names resolve

Every state, relation direction and resolution name in an event SHALL resolve ("Former names") to an active or retired entry, else `name-unknown`, naming the `formerly` and `retired: true` options (or `config-name-removed`, "Configuration changes"). Naming a former or retired name SHALL NOT by itself be an error, so branch events written before a rename or retirement stay valid and are never rewritten; only a folded value naming a retired entry is ("Retired values are not folded"). The check SHALL NOT depend on the event's `ts`.

#### Scenario: Old name used after the rename
- **WHEN** state `review` carries `formerly: [in-review]` and a new branch `move` has `to: in-review`
- **THEN** validation SHALL report no error and the folded `status` SHALL be `review`

#### Scenario: Unknown name
- **WHEN** a `move` has `to: wip` and no state's name or `formerly` list holds `wip`
- **THEN** validation SHALL report `name-unknown`, an error, with or without a comparison base

#### Scenario: Resolution used after its retirement
- **WHEN** resolution `Duplicate` is `retired: true` and a new `move` into `not-planned` carries `resolution: Duplicate`
- **THEN** validation SHALL report `name-retired` for that folder (its folded `resolution`) and no diagnostic for the event itself

### Requirement: Cleanup after a retirement

A `move` from a retired state to any active state, a "Same-status resolution change" or a `move` leaving a state with a retired resolution ("Leaving a state with a retired resolution"), and an `unlink` under a retired direction SHALL be valid; they repair a folder reported by "Retired values are not folded". These events name retired entries, which always resolve ("Event names resolve").

#### Scenario: Unlink under a retired relation
- **WHEN** the pair `blocks`/`is_blocked_by` is `retired: true`, `JNG-1` folds `blocks JNG-2`, and new `unlink` events of the pair are appended in both folders
- **THEN** validation SHALL report no error after them, while before them it SHALL report `name-retired` for both folders

### Requirement: Same-status resolution change

A `move` whose `from` and `to` both equal a `done`-category folded status SHALL be valid at any time, while "Event names resolve" still applies to its names. It SHALL replace the folded `resolution` with its own (after former-name mapping) and SHALL NOT change `resolved`. With a `resolution` equal to the folded one it is a no-op ("Move starts from the folded status").

#### Scenario: Resolution changed in place keeps the resolved date
- **WHEN** a ticket entered `not-planned` on 2027-01-03 with resolution `Duplicate` and gets a `not-planned → not-planned` move with resolution `Won't do` on 2027-06-01
- **THEN** validation SHALL report no error, `resolution` SHALL be `Won't do` and `resolved` SHALL stay `2027-01-03`

#### Scenario: Same-status move with a retired name
- **WHEN** resolution `Duplicate` is `retired: true`, the `done`-category state `closed` is `retired: true`, and new moves are `not-planned → not-planned` with `Duplicate` and, in a ticket folding to `closed`, `closed → closed` with `Fixed`
- **THEN** validation SHALL report `name-retired` for each of the two folders (folded resolution, folded status), while that ticket's `closed → todo` move SHALL repair it

### Requirement: Leaving a state with a retired resolution

When a folder's folded `resolution` is retired, a `move` whose `from` equals the folded status and whose `to` is another active state SHALL be valid and SHALL repair the folder ("Retired values are not folded"). It SHALL fold as any move ("Resolution and resolved"): a non-`done`-category `to` empties `resolution` and `resolved`.

#### Scenario: Closed ticket with a retired resolution reopened
- **WHEN** resolution `Duplicate` is `retired: true`, a ticket folds to `not-planned` with resolution `Duplicate`, and a `move` `not-planned → todo` is added
- **THEN** validation SHALL report no error, and `resolution` and `resolved` SHALL be empty

### Requirement: Retired values are not folded

A folded `status` in a retired state, a folded relation under a retired direction, or a folded `resolution` that is retired SHALL be an error (`name-retired`), and validation SHALL list every such folder; the fix is a cleanup event ("Cleanup after a retirement"), for a resolution a "Same-status resolution change" or a move out of the state ("Leaving a state with a retired resolution").

#### Scenario: Ticket left in a retired state is repaired
- **WHEN** state `blocked` is `retired: true`, `workflow.initial` is `backlog`, and a ticket folding to `blocked` gets a `move` from `blocked` to `backlog`
- **THEN** validation SHALL report no error for that move and none for the folder

#### Scenario: Retired state still folded
- **WHEN** state `blocked` is `retired: true` and a folder's folded `status` is `blocked`
- **THEN** validation SHALL report an error for that folder

#### Scenario: Retired resolution still folded
- **WHEN** resolution `Duplicate` is `retired: true` and a merged branch's `move` leaves a ticket folding to `not-planned` with resolution `Duplicate`
- **THEN** validation SHALL report a `name-retired` error for that folder, and none after a `not-planned → not-planned` move with resolution `Won't do`

### Requirement: Workflow labels

`config.yaml` SHALL admit an optional `workflow.labels` map from state to display string; every key SHALL be an active state (a retired state SHALL be `name-retired`, a `formerly` name `name-former`, any other non-state `workflow-label`) and every value a kb-safe string. The template `config.yaml` SHALL set it to display names ("Template workflow").

#### Scenario: Label for an unknown state
- **WHEN** `workflow.labels` has the key `wip` and `wip` is no state, or a key that is a retired state or a former name
- **THEN** `config.yaml` validation SHALL report an error

### Requirement: Safe comment themes

A `comment_themes` `pattern` SHALL be `|`-separated literal phrases, never a regular expression: at most 200 code points and at most 32 phrases. Each phrase SHALL be trimmed of surrounding spaces; an empty phrase (e.g. `a||b`, a trailing `|`) SHALL be a `config.yaml` error.

#### Scenario: Regex syntax is literal
- **WHEN** a theme pattern is `(a+)+$`
- **THEN** it SHALL match only the literal text `(a+)+$` and SHALL run in linear time

#### Scenario: Too many phrases
- **WHEN** a theme pattern has 33 phrases
- **THEN** `config.yaml` validation SHALL report an error

#### Scenario: Empty phrase
- **WHEN** a theme pattern is `decided||decision` or ends in `|`
- **THEN** `config.yaml` validation SHALL report an error

### Requirement: Comment theme matching

A theme SHALL match a comment when any phrase occurs as a whole word, case-insensitively, after NFC normalisation and lowercasing of phrase and text; a word boundary is the start or end of the text or a character outside `[\p{L}\p{N}_]`. The package root SHALL export the matcher as `matchThemes(text, comment_themes)`, returning the names of the matching themes.

#### Scenario: Whole-word phrase match
- **WHEN** a theme pattern is `decided|decision` and a comment says `Decision: keep JNG`
- **THEN** the theme SHALL match, while a comment saying `undecided` SHALL NOT

### Requirement: Theme matcher bounds

The matcher SHALL run in linear time and SHALL read at most the first 65 536 UTF-16 code units of a comment; a phrase crossing that limit SHALL NOT match.

#### Scenario: Phrase crossing the read limit
- **WHEN** a theme phrase starts before and ends after the first 65 536 UTF-16 code units of a comment
- **THEN** the theme SHALL NOT match on that phrase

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

### Requirement: Condition type checking

Conditions SHALL be type-checked against the field types of the repo's `ticket.json` and `relations.json`: an unknown field (no `ticket.json` or `relations.json` key and no configured relation direction), `gte`/`lte` on a field that is neither an integer nor a date, a value not of the field's type, a list as an eq value, `in: []` and an empty `when: {}` SHALL be errors.

#### Scenario: Type mismatch rejected
- **WHEN** a `search_weights` rule uses `status: {gte: done}`, `rank: {lte: abc}` or `when: {}`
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

`comments.md` SHALL hold one heading per comment matching `^### YYYY-MM-DD HH:MM · <author> · <id>$` (UTC, a valid calendar minute), ordered by `(created, id)` with numeric-aware ids, optionally followed by a `themes:` line; title `Comments on <KEY>`. A comment SHALL be its heading line, its optional `themes:` line and its body up to the next comment heading. Comment ids SHALL be unique per file.

#### Scenario: Duplicate comment id
- **WHEN** two headings carry the same id
- **THEN** validation SHALL report an error

#### Scenario: Author containing the separator
- **WHEN** the author is `Anna · QA`
- **THEN** the heading SHALL parse with that author and the id after the last separator

### Requirement: Comment heading strictness

Outside fenced code, an ATX heading of level ≤ 3 other than the title that does not match the comment-heading pattern SHALL be an error. Comments out of `(created, id)` order SHALL be an error.

#### Scenario: Near-miss comment heading
- **WHEN** a line outside fences reads `### 2026-01-01 10:00 • Ann • c-1` or `### 2026-01-01 24:00 · Ann · c-1`
- **THEN** validation SHALL report an error for that line and SHALL NOT treat it as a comment or as body text

#### Scenario: Comments out of order
- **WHEN** two comments dated `2026-01-01 10:00` appear as `c-10` before `c-9`
- **THEN** validation SHALL report an error

### Requirement: Append-only comments

With a comparison base, removing an existing comment SHALL be an error, and so SHALL changing it: any byte difference in its heading line, `themes:` line or body, compared after replacing each `\r\n` with `\n`. A comment's position SHALL NOT count as a change.

#### Scenario: Edited comment
- **WHEN** an existing comment's body differs from the base
- **THEN** validation SHALL report an error

#### Scenario: Reordered or CRLF comment is not changed
- **WHEN** compared with the base, existing comments `c-1` and `c-2` swap places, or `c-1` differs only by CRLF line ends
- **THEN** validation SHALL NOT report a changed comment; the swap SHALL be reported as an ordering error

### Requirement: Free-form comment themes

A comment's `themes:` value SHALL be free-form: a theme that, after NFC and lowercasing, is no `comment_themes` theme SHALL be a warning, never an error, so existing comments stay valid when themes are removed or renamed.

#### Scenario: Unconfigured theme
- **WHEN** a comment carries `themes: decision, legacy` and `comment_themes` defines only `decision`
- **THEN** validation SHALL report a warning naming `legacy` and no error

### Requirement: Comment headings outside fences

Comment headings SHALL be recognised, and headings of level ≤ 3 inside a comment body demoted to level 4, only outside fenced code blocks. Fenced code blocks SHALL follow CommonMark: an opening fence of ≥ 3 backticks or ≥ 3 tildes indented by ≤ 3 spaces, closed by a fence of the same character at least as long; an unclosed fence SHALL run to the end of the file.

#### Scenario: Heading-shaped line inside a fence
- **WHEN** a comment body holds a fenced block containing `### 2026-01-01 10:00 · X · c-1`
- **THEN** it SHALL stay body text, neither parsed as a comment nor demoted

#### Scenario: Unclosed fence runs to the end
- **WHEN** a comment body opens a ```` ``` ```` fence that is never closed and a later line reads `### 2026-01-02 10:00 · Y · c-2`
- **THEN** that line SHALL be body text, no comment `c-2` SHALL exist and validation SHALL report no diagnostic for it

### Requirement: Attachments in Git LFS

`attachments.md` SHALL list `id | file | location | size | type | sha256 | author | created`, `location` being `attachments/<attachment id>-<sanitizeFileName(name)>`, `repo:<path>@<sha>` or an `http://` or `https://` URL. The `size` and `sha256` cells MAY be empty for a `repo:` or URL row and SHALL be filled for a stored row. A stored attachment SHALL live at `tickets/<KEY>/attachments/<attachment id>-<sanitizeFileName(name)>`.

#### Scenario: Stored attachment row
- **WHEN** `attachments.md` of `JNG-6440` lists attachment `58123` with location `attachments/58123-screenshot.png`
- **THEN** the file SHALL be `tickets/JNG-6440/attachments/58123-screenshot.png`

### Requirement: Attachment immutability

A stored attachment SHALL never be overwritten: with a comparison base, a changed blob at a base attachment path, or a changed or removed base `attachments.md` row, SHALL be an error. Git LFS tracking of that path is a recommendation; the pointer-agreement rule applies whenever the file is an LFS pointer.

#### Scenario: Overwritten attachment
- **WHEN** the base holds row `58123` with a pointer of oid X, and the branch replaces the file at the same path with oid Y and updates the row's `sha256` to Y
- **THEN** validation SHALL report an error

### Requirement: Unreferenced attachment files

A file under a ticket's `attachments/` directory that no `attachments.md` row references SHALL be an error.

#### Scenario: Orphan attachment file
- **WHEN** `T-1/attachments/a-7K2M9P-log.txt` exists and no row has that `location`
- **THEN** validation SHALL report an error naming the file

### Requirement: Attachment table cells

Attachment table cells SHALL escape `|` as `\|`. The `created` cell SHALL be UTC `YYYY-MM-DDTHH:MM:SSZ`.

#### Scenario: Minute-precision created cell
- **WHEN** an attachment row's `created` is `2026-11-16 10:00`
- **THEN** validation SHALL report an error

### Requirement: Attachment location confined

A relative attachment `location` SHALL match `^attachments/<id>-<sanitizeFileName(file)>$` for its row and SHALL be in the tracked-file list. A URL `location` SHALL be an `http://` or `https://` URL under the rules of "Untrusted URLs and paths"; any other scheme SHALL be an error. A `location` that fails these rules SHALL NOT be read.

#### Scenario: Location escapes the folder
- **WHEN** an attachment row's `location` is `attachments/../../JNG-11/ticket.md`
- **THEN** validation SHALL report an error and SHALL NOT read that path

#### Scenario: File URL location
- **WHEN** an attachment row's `location` is `file:///etc/passwd`
- **THEN** validation SHALL report an error and SHALL NOT read `/etc/passwd`

### Requirement: LFS policy templates

The package SHALL ship templates for the root `.gitattributes` line `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text` and the root `.lfsconfig` entry `[lfs] fetchexclude = tickets/**`. The `.lfsconfig` template SHALL carry no `url`; an LFS server URL is added only by `tix init --lfs-url`. The `.gitattributes` template SHALL set no `eol` attribute.

#### Scenario: Templates carry the LFS lines
- **WHEN** the packed package's `templates/` is read
- **THEN** it SHALL contain the `.gitattributes` tracking line and the `.lfsconfig` `fetchexclude` entry, and the `.lfsconfig` template SHALL contain no `url` key

### Requirement: LFS policy recommendation

The LFS policy SHALL be documented as a recommendation only: tracking pattern, `.lfsconfig`, any LFS server (the git host's by default, a separate one via optional `lfs.url`), attachment access = the LFS server's access, files never overwritten, content scan before staging, quota owned by whoever runs the LFS server, and a separate LFS server backed up on its own because it holds the only copy of the bytes.

#### Scenario: Guide states the policy as a recommendation
- **WHEN** the packed package's `templates/tickets-guide.md` is read
- **THEN** it SHALL describe the LFS policy as a recommendation, including the optional `lfs.url` and the backup note for a separate LFS server

### Requirement: Attachment pointer agreement

For every `attachments/` row the file SHALL exist at the row's path (as LFS pointer or content), and the row's `sha256` and `size` SHALL equal the pointer's oid and size. A file SHALL be an LFS pointer when, after replacing each `\r\n` with `\n`, it is at most 1024 bytes and holds exactly the lines of the git-lfs pointer specification v1 (`version https://git-lfs.github.com/spec/v1`, optional `ext-` lines, `oid`, `size`); any other file SHALL be treated as content.

#### Scenario: Pointer oid differs from the row
- **WHEN** an `attachments/` row's `sha256` differs from the `oid sha256:` of the LFS pointer at its path
- **THEN** validation SHALL report an error without downloading the object

#### Scenario: Missing attachment file
- **WHEN** an `attachments/` row's path holds no file
- **THEN** validation SHALL report an error naming the row

#### Scenario: Pointer with CRLF line ends
- **WHEN** an LFS pointer has CRLF line ends and its oid and size equal the row
- **THEN** validation SHALL treat it as a pointer and report no error

### Requirement: Attachment hash budget

The format core SHALL check pointer agreement without downloading: it reads the pointer, or hashes a smudged file by streaming up to a byte budget (`options.hashBudgetBytes`, a byte count ≥ 0, default 67 108 864 = 64 MiB; `0` = never hash); a smudged file above the budget SHALL be a warning "not verified". A read that fails while hashing SHALL be an error, never a pass.

#### Scenario: Smudged file is hashed
- **WHEN** the file at an `attachments/` row's path is the downloaded content, not a pointer
- **THEN** validation SHALL hash it and report an error when its sha256 or size differs from the row

#### Scenario: Smudged file above the budget
- **WHEN** a smudged attachment is 200 MiB and the budget is the default
- **THEN** validation SHALL report a "not verified" warning and no error

#### Scenario: Read fails while hashing
- **WHEN** the read adapter's stream for a 2 KiB smudged attachment fails after 1 KiB
- **THEN** validation SHALL report an error on that file and SHALL NOT throw

### Requirement: Determinism

No file under `tickets/` SHALL contain a generation timestamp or tool version. All timestamps SHALL be UTC (comment headings `YYYY-MM-DD HH:MM` UTC). Orders SHALL be: events `(instant, id)` with `create` first; relation keys by `compareStrings`, their values by `compareKeys`; comments and attachments by `(created, compareIds)`; `tags` grouped as in "Tags mirror grouping keys"; every other set-valued list by `compareStrings`.

#### Scenario: Regenerate is a no-op
- **WHEN** every derived file of a valid tree is re-derived
- **THEN** no file SHALL change

#### Scenario: Numeric key order
- **WHEN** a ticket links `JNG-10` and `JNG-9`
- **THEN** `JNG-9` SHALL be listed first

### Requirement: Static lists are sets

The static lists of `ticket.md` (`components`, `referenced_modules`, `labels`, `fix_versions`, `aliases`, or the keys bound to them) SHALL be ordered by `compareStrings` without duplicates. `regenerate` SHALL write them so, and a list out of this form SHALL be `schema-value`.

#### Scenario: Unsorted labels
- **WHEN** a hand-written `ticket.md` holds `labels: [b, a]`
- **THEN** validation SHALL report `schema-value` naming `labels`, and `regenerate` SHALL write `labels: [a, b]`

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

The format core SHALL expose and use `slug` (NFKD, drop combining marks, lowercase, each run of characters outside `[a-z0-9]` → `-`, trim `-`; an empty slug is dropped) and `sanitizeFileName` (input NFC-normalised first, then each code point outside `[A-Za-z0-9._-]` → `_`; see "sanitizeFileName edge cases").

#### Scenario: slug vectors
- **WHEN** `slug` is applied to `Model Editor`, `Café Crème`, `--ESM--`, `🚀`
- **THEN** the results SHALL be `model-editor`, `cafe-creme`, `esm` and empty (dropped)

#### Scenario: sanitizeFileName vectors
- **WHEN** `sanitizeFileName` is applied to `my file (1).png` and to a 150-character name ending in `.png`
- **THEN** the results SHALL be `my_file__1_.png` and a 100-character name ending in `.png`

### Requirement: sanitizeFileName edge cases

An empty, `.` or `..` result SHALL become `_`. Windows-reserved names (`CON`, `aux`, …) and a trailing `.` SHALL get no special handling. The extension SHALL be the suffix after the last `.` when that dot is not at index 0 and the suffix is 1–16 characters; with an extension the stem SHALL be truncated so the whole is ≤ 100 characters, otherwise the whole SHALL be truncated to 100.

#### Scenario: Dotfile and dot names
- **WHEN** `sanitizeFileName` is applied to `.gitignore` and to `..`
- **THEN** the results SHALL be `.gitignore` and `_`

#### Scenario: Long name with extension
- **WHEN** it is applied to a 120-character name ending in `.png`
- **THEN** the result SHALL be the first 96 characters of the stem followed by `.png`

#### Scenario: Suffix too long to be an extension
- **WHEN** it is applied to a 90-character stem, a `.` and a 30-character suffix
- **THEN** the result SHALL be the first 100 characters of the whole name

#### Scenario: Non-ASCII code points
- **WHEN** `sanitizeFileName` is applied to `😀.png` and to `e\u0301.png`
- **THEN** both results SHALL be `_.png`

### Requirement: Validation diagnostics

The format core SHALL check a tree, given a read adapter and the tracked-file list, and return diagnostics `{severity: error | warning, file, line?, eventId?, relatedLines?, rule, message}` without throwing.

#### Scenario: Diagnostics without throwing
- **WHEN** the format core checks a tree whose `events.jsonl` holds a line that is not JSON
- **THEN** it SHALL return an error diagnostic carrying `severity`, `file`, `rule` and `message`, and SHALL NOT throw

### Requirement: Conflict marker detection

A conflict marker SHALL be only the full sequence of a line starting `<<<<<<< `, a later line exactly `=======` and a later line starting `>>>>>>> `, matched after replacing each `\r\n` with `\n`; in `events.jsonl`, in frontmatter, or outside fenced code (as in "Comment headings outside fences") it SHALL be an error.

#### Scenario: Conflict markers
- **WHEN** `events.jsonl` contains a `<<<<<<< HEAD` line, a `=======` line and a `>>>>>>> develop` line
- **THEN** validation SHALL report an error

#### Scenario: Conflict markers in a CRLF file
- **WHEN** a CRLF `comments.md` holds the full marker sequence outside fences
- **THEN** validation SHALL report a conflict-marker error

#### Scenario: Setext heading is no marker
- **WHEN** a description has a heading underlined with `=======` and no `<<<<<<< ` line
- **THEN** validation SHALL NOT report a conflict marker

#### Scenario: Quoted email reply is no marker
- **WHEN** a comment body has a line starting `>>>>>>> ` from a quoted email and no `<<<<<<< ` line
- **THEN** validation SHALL NOT report a conflict marker

#### Scenario: Conflict text in a fenced block
- **WHEN** a ticket description quotes `<<<<<<< HEAD` inside a fenced code block
- **THEN** validation SHALL NOT report it

### Requirement: Diagnostic rule catalogue

A diagnostic's `rule` SHALL be a stable identifier from the catalogue, which the package SHALL publish as the `RULES` constant exported from the package root and as `schemas/rules.json`; both SHALL hold exactly the ids of the scenario "Catalogue contents". Every diagnostic the format core emits SHALL carry one of them, with the severity given there. A rule about one event SHALL set `eventId`. "New" means new against a comparison base.

#### Scenario: Catalogue contents
- **WHEN** `RULES` or `schemas/rules.json` is read
- **THEN** it SHALL hold exactly these ids, each emitted with the severity given:

| rule | severity | when |
|---|---|---|
| `read-failed` | error | the read adapter (tree or base) throws, rejects, reports a tracked path missing, or its stream fails mid-read |
| `symlink` | error | a symlink entry under `tickets/` |
| `size-limit` | error | frontmatter over 64 KiB, an event line over 16 KiB, `config.yaml`, `.frontmatter.yaml` or a repo schema over 64 KiB, or another non-attachment file over 8 MiB |
| `conflict-marker` | error | a full conflict-marker sequence in `events.jsonl`, frontmatter, or outside fenced code |
| `layout-missing-entry` | error | `tickets/AGENTS.md`, `config.yaml` or `.frontmatter.yaml` absent while `tickets/` exists, or a ticket folder without `ticket.md` or `events.jsonl` |
| `layout-unexpected-file` | error | an entry outside the closed layout or folder contents (case-sensitive names, incl. a `.schema/` file other than the eight `<kind>.json`), or an unbound file |
| `schema-file-missing` | error | a kind's `tickets/.schema/<kind>.json` is absent (no fallback to the bundled template) |
| `meta-schema` | error | a repo schema that is not JSON, fails the bundled meta-schema, "Bounded repo schemas" or strict-ajv compilation (incl. a malformed `formerly` annotation), holds a regex keyword (`pattern`, `patternProperties`, `propertyNames` with `pattern`), drops, renames, retypes or re-orders a core key, makes a required core key optional, or drops, renames or adds an op or op field; also a core key subschema not deep-equal to the template's, or an object-level combinator ("Core key subschemas") |
| `schema-unbound` | error | a binding rule names no `.schema/<kind>.json` (exact string) of the kind its path fixes, or a file's `schema:` is not that kind's name |
| `schema-unknown-key` | error | a key outside the closed schema (any kind, incl. `config.yaml`) |
| `schema-missing-key` | error | a required key is absent |
| `schema-value` | error | a value fails its type, pattern, range, emptiness, canonical-integer or calendar rule (incl. a malformed `formerly` / `inverse_formerly` list in `config.yaml`, or a self-inverse pair whose lists differ or are not both present) |
| `key-order` | error | frontmatter keys or relation directions out of canonical order |
| `frontmatter-missing` | error | a `.md` file under `tickets/` (outside `*/attachments/`) without frontmatter |
| `frontmatter-parse` | error | an unparseable frontmatter block, or a repeated key |
| `yaml-profile` | error | a kb-safe profile violation: tab, lone `\r`, line shape, anchor or alias, edge whitespace, flow character |
| `key-invalid` | error | a folder name that is no valid ticket key |
| `key-mismatch` | error | a file's `key:` differs from its folder |
| `id-invalid` | error | an attachment id (or other non-heading id) fails its pattern |
| `id-duplicate` | error | a comment or attachment id used twice in one folder |
| `import-not-allowed` | error | a new imported folder while `allowImport` is not passed, or a changed base folder while it is ("Import runs alone") |
| `src-move-not-imported` | error | a `move` with `src` in a folder that is not imported |
| `create-in-base-folder` | error | a new `create` appended to a folder on the base |
| `src-in-base-folder` | error | a new `src` event appended to a folder on the base |
| `base-folder-removed` | error | a base folder renamed or deleted |
| `event-parse` | error | an event line that is not a JSON object |
| `event-line-end` | error | a lone `\r` in `events.jsonl`, or a missing final `\n` |
| `event-schema` | error | an event fails `event.json` or the core event shape: fields, `op` fields, edit fields, `ts`, actor shape, an unknown `op`, or any `v` key |
| `event-before-create` | error | an event ordered before the folder's `create` |
| `create-duplicate` | error | more than one `create` in a folder |
| `create-status` | error / warning | a `create` without `src` whose status ≠ `workflow.initial`, error when new, else warning; a `create` without `src` whose status is `done`-category, always an error (a `src` `create` MAY be `done`-category) |
| `event-id-collision` | error | two different lines share an event id |
| `base-event-changed` | error | a base line's bytes or position changed |
| `base-event-missing` | error | a base line deleted |
| `move-from-stale` | error | a new `move` whose `from` ≠ the folded status |
| `name-retired` | error | a folded value (status, relation direction, resolution), a current-file value or a `config.yaml` reference naming a retired entry |
| `name-former` | error | a current-file key or value, or a `config.yaml` reference, using a `formerly` name of an active entry instead of its current name (of a retired entry: `name-retired`; beside its current key: `name-former-duplicate`) |
| `name-former-duplicate` | error | a frontmatter block holding a repo schema property's key and one of its `formerly` names; message names both keys and the remedy `tix edit <KEY> --unset <former key>`; never fixed by a fixer (`tix resolve` applies the `--unset` itself during a merge) |
| `key-role-unbound` | error | a repo `ticket.json` property renames a role's bound key (`formerly`) without a matching `key_roles` entry; message names role, keys, the remedy `tix validate --fix --rename-key <role>=<key>` (after asking the user) and revert |
| `key-role-invalid` | error | a `key_roles` value that is no repo `ticket.json` property and in no property's `formerly`, or two roles bound to one key |
| `name-unknown` | error | an event name, a current-file value (state, type, priority, relation, resolution) or a `config.yaml` reference naming no entry name or `formerly` name; for an event not when `config-name-removed` applies (a current file gets both) |
| `derived-mismatch` | error | a derived value or body differs from the fold of its folder (incl. the `tags` mirror) |
| `relation-asymmetric` | error | a symmetric relation present on one side only |
| `relation-self` | error | a relation (incl. `parent`) whose target is its own folder |
| `relation-target-missing` | error / warning | a local relation target folder is absent; warning when the `link` carries `url`, else error; also an external target without `url` (error) |
| `url-invalid` | error | a URL breaks "Untrusted URLs and paths" (an attachment `location` may also be `http://`) |
| `change-path-invalid` | error | a change path fails its pattern, holds an all-dots segment, or has a non-calendar archive date |
| `change-path-missing` | warning | no tracked file under a change path |
| `config-reserved-relation` | error | a relation name or inverse that is reserved or a schema/kb key |
| `name-reused` | error | a `formerly` name equal to an entry's name in the same name space, or, with a comparison base, an event's name resolving to another entry than on the base; also two base entries resolving to one tree entry (a merge through `formerly`); a repo schema reporting it is checked like a `meta-schema` failure |
| `name-former-claimed` | error | one name in the `formerly` lists of two entries of the same name space |
| `config-name-removed` | error | with a comparison base whose `config.yaml` had it, an entry name or `formerly` name an event or a current file uses removed from `config.yaml` (without such a base: `name-unknown`) |
| `config-edit-dependent` | error | a `config.yaml` edit that history depends on |
| `workflow-ref` | error | `workflow.initial` in the `done` category, `workflow.start` outside `in-progress` or `workflow.ready` outside `todo` (retired: `name-retired`, former: `name-former`, unknown: `name-unknown`) |
| `workflow-label` | error | a `workflow.labels` key that names no state (retired: `name-retired`, former: `name-former`), or an unsafe label |
| `theme-pattern` | error | a theme pattern over its bounds or with an empty phrase |
| `condition-shape` | error | a `when` condition outside the grammar or ill-typed |
| `search-weight-factor` | error | a search weight factor out of range |
| `person-email` | error | a people value or person actor containing `@` |
| `person-unknown` | warning | a display name resolvable neither via `people` nor `bots` |
| `module-unknown` | warning | a `referenced_modules` value not in `modules` |
| `theme-unconfigured` | warning | a comment theme that is no `comment_themes` theme |
| `comment-heading-invalid` | error | an ATX heading of level ≤ 3 outside fences that fails the comment-heading pattern |
| `comment-order` | error | comments out of `(created, id)` order |
| `comment-changed` | error | a base comment removed or changed |
| `attachment-row` | error | a malformed `attachments.md` row or cell |
| `attachment-location` | error | a relative `location` that does not match its row, or is untracked |
| `attachment-file-missing` | error | a row whose file is absent |
| `attachment-orphan` | error | a file under `attachments/` that no row references |
| `attachment-pointer-mismatch` | error | a row's `sha256` or `size` differs from the pointer or the hashed content |
| `attachment-not-verified` | warning | a smudged file above the hash budget, not hashed |
| `attachment-overwritten` | error | a base attachment path's blob, or a base row, changed or removed |

#### Scenario: Stale move carries its id
- **WHEN** a new move `7K2M9P` starts from a stale status
- **THEN** the diagnostic SHALL have `rule: move-from-stale` and `eventId: 7K2M9P`

#### Scenario: Every rule is catalogued
- **WHEN** the package root's `RULES` and the packed `schemas/rules.json` are read, and every diagnostic of the test fixtures is collected
- **THEN** both SHALL hold exactly the ids of the catalogue table, and every emitted `rule` SHALL be one of them

### Requirement: Bounded untrusted input

Frontmatter over 64 KiB, event lines over 16 KiB and any non-attachment file under `tickets/` over 8 MiB SHALL be errors. Sizes SHALL count the UTF-8 bytes of content: frontmatter = the bytes between the `---` delimiter lines (exclusive), an event line = its bytes excluding the terminating `\n`; 1 KiB = 1024 bytes, 1 MiB = 1024 KiB. The number of events in a file SHALL NOT be capped. A file of a comparison base over its limit SHALL be a `size-limit` error too and SHALL NOT be compared, attachments excepted.

#### Scenario: Size limits at the boundary
- **WHEN** a frontmatter block holds 65 536 bytes and an event line 16 384 bytes, and in a variant 65 537 and 16 385 bytes
- **THEN** the first SHALL get no size error and each oversized one SHALL be an error

#### Scenario: Oversized ticket file
- **WHEN** a `comments.md` is 9 MiB
- **THEN** validation SHALL report an error without parsing it

### Requirement: Config and schema file size

`config.yaml`, `.frontmatter.yaml` and each `tickets/.schema/<kind>.json` over 64 KiB SHALL be a `size-limit` error and SHALL NOT be parsed: their parsers are too slow for more within the 1 s of "Read adapter isolation".

#### Scenario: Oversized config
- **WHEN** `tickets/config.yaml` holds 65 537 bytes
- **THEN** validation SHALL report `size-limit` for it without parsing it, while a valid one of 65 536 bytes SHALL get no size error

### Requirement: Bounded repo schemas

A repo schema SHALL hold at most 2,000 subschemas and `enum` values, counted with every `$ref` written out, at most 50 branches in one `anyOf` and 64 `anyOf` and `oneOf` branches in one top-level property (again with every `$ref` written out), and no circular, percent-encoded or dangling `$ref`; a `$ref` SHALL lead to a subschema, never to a value such as one in `examples`, `const` or `enum`; `format` SHALL be a format of `ajv-formats` other than `url` (quadratic) and `regex` (compiles tree content); `uniqueItems` SHALL be used only on items with a scalar `type`. Anything else SHALL be `meta-schema`. A `.frontmatter.yaml` SHALL hold at most 100 rules, whose globs know `*` (within one path segment) and `**` only.

#### Scenario: Schema that doubles at every level
- **WHEN** a 2 KiB repo `ticket.json` holds 27 `$defs`, each an `anyOf` of two `$ref`s to the previous one
- **THEN** validation SHALL report `meta-schema` within 1 s and SHALL NOT compile it

#### Scenario: Pattern hidden in an annotation
- **WHEN** a repo `ticket.json` keeps `{type: string, pattern: "^(a+)+$"}` in the `examples` of one property and another property points to it by `$ref`
- **THEN** validation SHALL report `meta-schema` and SHALL NOT compile it

### Requirement: Bounded diagnostics

`checkTree` SHALL return at most 1,000 errors and 1,000 warnings per file, and the parser of `events.jsonl` MAY stop at the thousandth bad line, since the folder is not folded any more.

#### Scenario: File of blank lines
- **WHEN** `events.jsonl` holds 8 MiB of blank lines
- **THEN** validation SHALL return 1,000 `event-parse` errors for it within 1 s

### Requirement: Paths handed to the adapter

A tracked path under `tickets/` with an empty, `.` or `..` segment, after reading `\` as `/`, SHALL be `layout-unexpected-file` and SHALL NOT reach the read adapter. No path at or below a symlink SHALL be read, in the checked tree or in a base.

#### Scenario: Backslashes in a file name
- **WHEN** a tracked file is named `tickets/T-1/attachments/..\..\..\etc\passwd`
- **THEN** validation SHALL report `layout-unexpected-file` and SHALL ask the adapter for no path holding `..`

### Requirement: Read adapter isolation

The check of any single file SHALL return within 1 s on the CI runner, whatever its content. Every read SHALL go through the read adapter; the core SHALL open no path itself. The read adapter SHALL report each entry's type; symlinks SHALL never be followed, and a symlink under `tickets/` SHALL be an error.

#### Scenario: Hostile input
- **WHEN** a file carries a 1 MiB frontmatter block or a YAML alias bomb
- **THEN** the check SHALL return an error diagnostic within 1 s and SHALL NOT throw

#### Scenario: Symlink in the tree
- **WHEN** `tickets/JNG-10/comments.md` is a symlink
- **THEN** validation SHALL report an error and SHALL NOT read its target

### Requirement: Tree check performance

A full check of a generated tree of 6,320 tickets, each with 20 events, 5 comments and 2 attachments stored as LFS pointers (no smudged hashing), SHALL complete within 60 s on a GitHub `ubuntu-latest` runner, both without and with a comparison base. The benchmark SHALL run as a CI job, not in the default test run; memory SHALL NOT be asserted.

#### Scenario: Performance budget
- **WHEN** a generated tree of 6,320 tickets with LFS pointer attachments is checked on a CI runner
- **THEN** the check SHALL complete within 60 s

#### Scenario: Performance budget with a base
- **WHEN** the same generated tree is checked against a comparison base that differs in 10 tickets
- **THEN** the check SHALL complete within 60 s

### Requirement: Guide warns about DOX

The `tickets/AGENTS.md` guide template (`templates/tickets-guide.md`) and the format skill (`.pi/skills/ticket-cycle/SKILL.md`, started in this package and moved to the `tix` package by `ticket-handler-cli`) SHALL state that DOX lint `--fix` must not run over `tickets/`, and the guide SHALL contain no `| File | Purpose |` table. The guide SHALL carry the routing row: find a ticket or ask about ticket state → `ticket_handling` (`ticket_search`).

#### Scenario: Guide content
- **WHEN** the packed `templates/tickets-guide.md` and `.pi/skills/ticket-cycle/SKILL.md` are read
- **THEN** the guide SHALL contain the DOX warning, the `ticket_handling` / `ticket_search` routing row and no `| File | Purpose |` header, and the skill SHALL contain the DOX warning
