# kb-semantic-annotation Specification

## Purpose
Typed semantic annotation for the markdown knowledge base: a frontmatter `kb:` block declares entities and typed relations; a deterministic, zero-LLM indexer emits them into the graph under a curated open-world ontology; an opt-in, human-reviewed annotator (`kb annotate`) is the only model caller.

## Requirements

### Requirement: Two-plane split with frontmatter as the contract

The system SHALL provide an optional LLM annotation plane, separate from the
deterministic indexer, that writes only a machine-managed `kb:` frontmatter
block. The indexer SHALL derive graph rows from frontmatter and structure only
and SHALL NOT call any LLM or embedding model. With annotation not enabled,
`kb annotate` SHALL make no model call and write nothing.

#### Scenario: Indexer never calls an LLM

- **WHEN** `kb index` runs, with or without `kb:` annotation blocks present
- **THEN** it SHALL NOT invoke any LLM or embedding model
- **AND** it SHALL derive graph edges only from parsed frontmatter and structure

#### Scenario: Annotation is opt-in and no-op by default

- **GIVEN** `annotation.enabled` is unset in every config layer
- **WHEN** `kb annotate docs/a.md` runs with a model spy
- **THEN** the spy SHALL be called 0 times and `docs/a.md` SHALL be byte-identical afterwards

### Requirement: Deterministic Tier-1a provenance edges (no LLM)

The indexer SHALL emit `kb:changedBy`, `kb:partOf` and `kb:realizes` edges from
repository conventions without any model call, review or promotion. Each edge
SHALL be declared by exactly one file, from that file's own path and content,
so it changes only when that file is re-indexed. Change entities SHALL use the
canonical id `change:<id>`. They SHALL be emitted only for files of a filesystem
source inside the project working tree, never from git, npm or https sources.

#### Scenario: `See change:` yields a changedBy edge

- **WHEN** an indexed file contains `See change: fix-restart-bridge-auto-start-race`
- **THEN** the indexer SHALL emit a `kb:changedBy` edge from that file to entity `change:fix-restart-bridge-auto-start-race`
- **AND** it SHALL do so without invoking any LLM or embedding model

#### Scenario: Package membership uses the repo-relative path

- **GIVEN** a filesystem source whose dir is `packages/kb` (so the file's source-relative name is `src/AGENTS.md`)
- **WHEN** `packages/kb/src/AGENTS.md` is indexed
- **THEN** the indexer SHALL emit a `kb:partOf` edge from that file node to entity `kb:Package/kb`

#### Scenario: Proposal capabilities yield realizes edges from the proposal

- **WHEN** `openspec/changes/add-x/proposal.md` lists `kb-fts5-search-store` under `### Modified Capabilities`
- **THEN** the indexer SHALL emit `change:add-x` `kb:realizes` `kb:Capability/kb-fts5-search-store`, declared by that proposal file

#### Scenario: Archived change directories keep the canonical id

- **WHEN** `openspec/changes/archive/2026-10-11-add-x/specs/foo/spec.md` is indexed
- **THEN** the edge SHALL be `change:add-x` `kb:realizes` `kb:Capability/foo`, without the date prefix

#### Scenario: Remote source mints no Tier-1a edge

- **GIVEN** a trusted git source whose tree holds `packages/kb/x.md` (containing `See change: add-x`) and `openspec/changes/add-x/proposal.md` listing `foo` under `### New Capabilities`
- **WHEN** `kb index` runs
- **THEN** no `kb:partOf`, `kb:changedBy` or `kb:realizes` edge SHALL be written for any file of that source and no node `kb:Package/kb` or `change:add-x` SHALL be created by it
- **AND** the files' chunks and built-in edges SHALL be indexed as before

#### Scenario: Spec-only addition and deletion match a fresh index

- **GIVEN** an indexed tree with `openspec/changes/add-x/proposal.md` unchanged
- **WHEN** `openspec/changes/add-x/specs/bar/spec.md` is added and an incremental reindex runs, and later it is deleted and another incremental reindex runs
- **THEN** after the addition the graph SHALL contain `change:add-x` `kb:realizes` `kb:Capability/bar` and equal a first index of that tree
- **AND** after the deletion that edge SHALL be gone (unless the proposal also lists `bar`) and the graph SHALL equal a first index of the final tree

### Requirement: Ontology-constrained candidate extraction

The annotation plane SHALL be constrained by a controlled vocabulary: a project
ontology file plus vendored schema.org and SKOS subsets. The annotator SHALL be
given the allowed types and predicates as CURIEs. A deterministic validator
between model output and disk SHALL normalize aliases to canonical CURIEs and
drop candidates whose ids do not parse; it SHALL NOT approve any candidate.

#### Scenario: Alias normalization

- **WHEN** the model emits `depends on` as a predicate and the ontology aliases it to `kb:dependsOn`
- **THEN** the validator SHALL write `predicate: kb:dependsOn`

#### Scenario: Known vocabulary is still staged

- **GIVEN** a model stub returning relation `<self>` `kb:dependsOn` `[[heartbeat]]` (known vocabulary) for `docs/a.md`
- **WHEN** `kb annotate docs/a.md` runs and then `kb index`
- **THEN** the written item SHALL have `status: proposed`
- **AND** no `kb:dependsOn` edge SHALL exist from `docs/a.md`
- **AND** `kb:dependsOn` SHALL NOT be added to the review queue

### Requirement: Model assertions stay staged until a human approves

Every `source: llm` item the annotator writes SHALL carry `status: proposed`.
Only a human review action SHALL set `approved` or `rejected`: a hand edit, or
`kb annotate approve|reject`, per file or per term. Review actions SHALL change
only `proposed` items and SHALL be frontmatter edits visible as a git diff.

#### Scenario: Approve one file

- **GIVEN** `docs/a.md` holds two `proposed` llm relations and one `rejected` llm relation
- **WHEN** `kb annotate approve docs/a.md` runs
- **THEN** both proposed relations SHALL become `approved`, the rejected one SHALL stay `rejected`, and no other file SHALL change

#### Scenario: Approve one term across files

- **GIVEN** `docs/a.md` and `docs/b.md` each hold a `proposed` item with predicate `kb:dependsOn` and one with `skos:broader`
- **WHEN** `kb annotate approve --term kb:dependsOn docs/a.md docs/b.md` runs
- **THEN** only the `kb:dependsOn` items SHALL become `approved`

#### Scenario: The annotator never writes approved for a new assertion

- **WHEN** `kb annotate` writes any item whose identity has no prior `approved` item in the file
- **THEN** that item SHALL carry `status: proposed`

### Requirement: Effective emission state is derived per pass

The indexer SHALL derive each `kb:` item's effective state from review status,
reserved-predicate, id-grammar, producer-tier, domain/range, lesson
authorization and vocabulary checks against the pass's ontology snapshot. Only
`emitted` items SHALL produce typed edges or `kb:mentions` rows; every item of
any state SHALL produce its `kb:cites` rows. Invalid items SHALL print one
diagnostic each.

#### Scenario: Staged item emits nothing

- **WHEN** an llm relation with known vocabulary has `status: proposed`
- **THEN** `kb index` SHALL write only its `kb:cites` rows and no typed edge

#### Scenario: Approved item with known vocabulary is emitted

- **WHEN** an llm relation `<self>` `kb:dependsOn` `[[heartbeat]]` has `status: approved` and both endpoints satisfy the predicate's domain and range
- **THEN** `kb index` SHALL write a `kb:dependsOn` edge from the file node to the `heartbeat.md` file node

#### Scenario: Approved item with unknown vocabulary is vocabulary-blocked

- **WHEN** an llm relation with predicate `schema:isPartOf` (not in the ontology) has `status: approved`
- **THEN** `kb index` SHALL write no `schema:isPartOf` edge and SHALL print no diagnostic for it

#### Scenario: Range is revalidated at emission

- **WHEN** an approved llm relation `<self>` `kb:about` `kb:Component/bridge` is indexed in `docs/a.md`
- **THEN** no `kb:about` edge SHALL be written
- **AND** `kb index` SHALL print `kb index: rejected kb: item in docs/a.md:<line>: kb:about object kb:Component/bridge is not in range skos:Concept`

#### Scenario: Producer tier is revalidated at emission

- **WHEN** an approved `source: llm` relation uses `kb:anchoredTo` (tier `deterministic:lesson`) or `kb:changedBy` (indexer tier)
- **THEN** no edge SHALL be written for it and `kb index` SHALL print `kb index: rejected kb: item in <path>:<line>: tier llm not allowed for <predicate>`

#### Scenario: Human-authored item cannot use a deterministic-tier predicate

- **WHEN** an approved `source: human` relation uses `kb:anchoredTo` (tier `deterministic:lesson`), in an ordinary doc and in an authorized lesson file
- **THEN** no edge SHALL be written for it and `kb index` SHALL print `kb index: rejected kb: item in <path>:<line>: tier human not allowed for kb:anchoredTo`
- **AND** a `source: deterministic` `kb:anchoredTo` item in that authorized lesson file SHALL still emit its edge

#### Scenario: Reserved predicates are refused

- **WHEN** a `kb:` relation of any status uses `kb:cites`, `kb:mentions`, `kb:type` or `kb:identifiedAs`
- **THEN** no row SHALL be written for that item and `kb index` SHALL print `kb index: rejected kb: item in <path>:<line>: reserved predicate <predicate>`

#### Scenario: Approved standalone entity is kept

- **WHEN** `docs/a.md` holds an approved entity `kb:Component/bridge` of type `kb:Component` that no relation uses
- **THEN** `kb index` SHALL write a `kb:mentions` edge from `docs/a.md` to entity `kb:Component/bridge`, and the entity node SHALL survive the end-of-pass sweep

### Requirement: Open-world vocabulary with a review queue and promotion

Unknown CURIEs from non-rejected items SHALL be mirrored to a review queue.
`kb ontology promote <curie>` SHALL add the term, bump the ontology version
and re-index exactly the `(root, path)` files citing it, with no model call
and no full walk. Promotion SHALL NOT change any item's review status: it
SHALL unblock only vocabulary-blocked items. `reject` SHALL re-index nothing.

#### Scenario: Unknown vocabulary is queued

- **WHEN** `kb annotate` writes a `proposed` relation with predicate `schema:isPartOf` (not in the ontology)
- **THEN** `schema:isPartOf` SHALL appear once in `review-queue.jsonl` and in `kb ontology review`

#### Scenario: Promotion unblocks only approved items

- **GIVEN** `a.md` holds `schema:isPartOf` relations with `status: approved`, `status: proposed` and `status: rejected`
- **WHEN** `kb ontology promote schema:isPartOf` runs
- **THEN** exactly one `schema:isPartOf` edge SHALL exist from `a.md` (the approved item's)
- **AND** the proposed and rejected items SHALL keep their status in the file and emit no edge
- **AND** no model SHALL be called

#### Scenario: Promotion re-indexes only the citing files

- **GIVEN** an indexed tree where `a.md` and `b.md` carry an approved relation with predicate `schema:isPartOf` and `c.md` carries none
- **WHEN** `kb ontology promote schema:isPartOf` runs
- **THEN** it SHALL re-index exactly `a.md` and `b.md` and print `promoted schema:isPartOf: re-indexed 2 file(s)`
- **AND** `c.md`'s chunk rowids, `files` row, properties and graph rows SHALL be unchanged
- **AND** the resulting graph SHALL equal a first index of the same tree under the new ontology

#### Scenario: Promotion is source-qualified

- **GIVEN** sources `docs` and `extra` both contain `x.md`, and only `docs`'s `x.md` cites `schema:isPartOf`
- **WHEN** `kb ontology promote schema:isPartOf` runs
- **THEN** it SHALL print `re-indexed 1 file(s)` and only the `(docs, x.md)` row SHALL be re-chunked
- **AND** `(extra, x.md)`'s chunk rowids, properties and `files` row SHALL be unchanged

#### Scenario: Promotion without a kb database updates the ontology only

- **WHEN** `kb ontology promote <curie>` runs and no kb database exists for the project
- **THEN** the ontology SHALL be updated, the queue entry removed, and no database file SHALL be created

#### Scenario: Rejection stops re-proposal

- **WHEN** a curator runs `kb ontology reject <curie>`
- **THEN** the term SHALL be recorded on a stop-list
- **AND** subsequent `kb annotate` runs SHALL be instructed not to propose it
- **AND** no file SHALL be re-indexed

### Requirement: Inert citation rows locate a term's citing files

For every `kb:` item of any status, the indexer SHALL write one inert
`kb:cites` row per vocabulary CURIE the item uses (predicate, entity type, and
the type of each entity-id endpoint), with a `graph_decls` row naming the
declaring `(root, path)`. Promotion SHALL select its targets from those
declaration rows.

#### Scenario: Every status writes citation rows

- **WHEN** `a.md` carries relations `kb:dependsOn` (approved), `schema:isPartOf` (proposed) and `kb:extends` (rejected), each between file endpoints
- **THEN** `kb index` SHALL write three `kb:cites` rows from `a.md`, one per predicate CURIE, each with a `graph_decls` row for `a.md`'s root and path
- **AND** a typed edge SHALL exist only for `kb:dependsOn`

#### Scenario: Endpoint types are cited

- **WHEN** an approved relation `<self>` `kb:about` `kb:Widget/x` is indexed and `kb:Widget` is not in the ontology
- **THEN** `kb:cites` rows SHALL exist to `kb:about` and to `kb:Widget`
- **AND** promoting `kb:Widget` SHALL re-index that file

### Requirement: The `kb:` block is parsed by a pure, total, bounded sub-parser

`parseKbBlock` (`packages/kb/src/kb-block.ts`) SHALL receive the `kb:` key-line
right-hand side, the subtree lines capped at 65,536 UTF-8 bytes, and the key's
file line. It SHALL never throw, SHALL accept only block maps, block lists and
scalars within depth 4 and 500 items per list, and SHALL reject the whole block
on any error with a typed code and a 1-based file line.

#### Scenario: Valid nested block parses

- **WHEN** a `kb:` block holds `annotator` (map) and `relations` (list of block maps with `predicate`, `object`, `status`, `source`)
- **THEN** `parseKbBlock` SHALL return `ok: true` with each relation's fields as written

#### Scenario: Flow map invalidates the block, not the file

- **GIVEN** `x.md` whose `kb:` key is on file line 4 and whose line 7 is `    - { predicate: kb:dependsOn, object: "[[x]]" }`, with `tags: [transport]`
- **WHEN** `kb index` runs
- **THEN** it SHALL write no row from the block and print `kb index: ignored kb: block in x.md:7: flow-collection`
- **AND** `x.md` SHALL still get its `has_tag` edge to `transport`

#### Scenario: Inline value and duplicate kb keys reject the block

- **WHEN** frontmatter holds `kb: {relations: []}`, or two top-level `kb:` keys
- **THEN** `parseFrontmatter` SHALL report `kbBlock` as `ok: false` with code `inline-value` or `duplicate-kb-key` respectively, and no row SHALL come from either block

#### Scenario: Duplicate keys and schema errors reject the block

- **WHEN** a relation map repeats `predicate:`, or a relation has `status: maybe`, or lacks `object`
- **THEN** `parseKbBlock` SHALL return `ok: false` with code `duplicate-key`, `schema` or `schema` and the offending file line

#### Scenario: Depth, list and byte bounds

- **WHEN** a `kb:` block nests 5 levels deep, or a list holds 501 items, or the subtree is 65,537 UTF-8 bytes
- **THEN** `parseKbBlock` SHALL return `ok: false` with code `depth`, `list-size` or `byte-size`
- **AND** a block at exactly depth 4 with 500 items and 65,536 bytes SHALL parse

#### Scenario: Byte bound counts UTF-8 bytes, not characters

- **WHEN** a subtree of 65,535 ASCII bytes is followed by `é` (2 bytes), and separately a subtree whose 65,536th byte completes a 2-byte character
- **THEN** the first SHALL return code `byte-size` and the second SHALL parse

#### Scenario: Tabs and flow sequences are invalid

- **WHEN** a `kb:` block holds a tab-indented line, or a value `[a, b]`
- **THEN** `parseKbBlock` SHALL return `ok: false` with code `tab-indentation` or `flow-collection` and the 1-based file line

#### Scenario: Never throws

- **WHEN** `parseKbBlock` is called with arbitrary inputs (random bytes, unbalanced quotes, a lone `-`, tabs, 1 MiB of text with `oversize: true`)
- **THEN** it SHALL return a result object for every input and SHALL NOT throw

#### Scenario: Files without a `kb:` block keep their built-in rows

- **WHEN** a file without a `kb:` key is indexed before and after this change
- **THEN** its parsed `fm`, chunks, properties, and its `child_of`, `links_to`, `references` and `has_tag` rows SHALL be identical

#### Scenario: Sub-parser is a row-producing engine file

- **WHEN** the engine fingerprint's row-producing file list is read
- **THEN** it SHALL contain `src/kb-block.ts`, and the indexer import-closure guard SHALL pass without a non-row exception for it

### Requirement: Deterministic lesson edges come only from authorized lesson files

The indexer SHALL emit a non-rejected `source: deterministic` item as a typed
edge without review only when its file is an authorized lesson (realpath under
`<project>/.pi/lessons/` or `~/.pi/agent/lessons/`, read from a filesystem
source, top-level `type: kb:Lesson`) and the item satisfies the closed lesson
subject/object rules. `kb:about` SHALL stay the LLM-tier `skos:Concept` edge.

#### Scenario: Seeded ontology tiers

- **WHEN** the default ontology is loaded
- **THEN** `kb:anchoredTo`, `kb:fixes`, `kb:decidedIn` and `kb:replacedBy` SHALL have tier `deterministic:lesson`, `kb:supersedes` SHALL have `llm` and `deterministic:lesson`, `kb:about` SHALL have `llm` only, and the types SHALL include `kb:Lesson`

#### Scenario: Lesson anchor is emitted without review

- **WHEN** `<project>/.pi/lessons/l1.md` (`type: kb:Lesson`) carries `kb:anchoredTo` → `path:packages/kb/src/indexer.ts`, `source: deterministic`, `status: proposed`
- **THEN** `kb index` SHALL emit a `kb:anchoredTo` edge from the lesson file node to the path-less entity `path:packages/kb/src/indexer.ts`
- **AND** nothing SHALL be written to the review queue and no model SHALL be called

#### Scenario: Authorization holds for nested source roots

- **WHEN** the same lesson is indexed once through a source rooted at the repo and once through a source rooted at `.pi/lessons`
- **THEN** both indexes SHALL emit the same `kb:anchoredTo` edge to `path:packages/kb/src/indexer.ts`

#### Scenario: Ordinary doc claiming deterministic status is refused

- **WHEN** `docs/guide.md` with `type: kb:Lesson` carries `kb:anchoredTo` → `path:a.ts`, `source: deterministic`
- **THEN** no `kb:anchoredTo` edge SHALL be emitted and `kb index` SHALL print `kb index: rejected kb: item in docs/guide.md:<line>: deterministic item outside a lesson root`

#### Scenario: Remote source cannot carry lessons

- **WHEN** a git source's cached checkout contains `.pi/lessons/l9.md` with a deterministic `kb:anchoredTo` item
- **THEN** no `kb:anchoredTo` edge SHALL be emitted from it

#### Scenario: Symbol anchor is file-qualified

- **WHEN** a lesson relation is `kb:anchoredTo` → `symbol:packages/kb/src/frontmatter.ts#parseFrontmatter`, `source: deterministic`
- **THEN** the edge SHALL target the path-less entity named `symbol:packages/kb/src/frontmatter.ts#parseFrontmatter`

#### Scenario: Global lesson cannot anchor to a project path

- **WHEN** `~/.pi/agent/lessons/g1.md` carries `kb:anchoredTo` → `path:src/a.ts`, `source: deterministic`
- **THEN** no edge SHALL be emitted and `kb index` SHALL print a `rejected kb: item` diagnostic naming `path: object in a global lesson`

#### Scenario: Non-lesson subjects follow the closed rules

- **WHEN** an authorized lesson carries `subject: "err:ENOENT open"` `kb:fixes` `cmd:pnpm install`, and another item `subject: "err:ENOENT open"` `kb:anchoredTo` `path:a.ts`
- **THEN** the `kb:fixes` edge SHALL go from entity `err:ENOENT open` to entity `cmd:pnpm install`
- **AND** the `kb:anchoredTo` item SHALL emit nothing and print a `rejected kb: item` diagnostic (subject must be `<self>`)

#### Scenario: Change ids join Tier-1a and lessons

- **WHEN** an authorized lesson carries `kb:decidedIn` → `change:add-x` and a doc contains `See change: add-x`
- **THEN** both edges SHALL target the single entity node `change:add-x`

#### Scenario: Supersession joins lesson files

- **WHEN** authorized lessons `l1.md` (`id: l1`) and `l2.md` (`id: l2`, `kb:supersedes` → `lesson:l1`) are indexed
- **THEN** `l1.md` SHALL have a `kb:identifiedAs` edge to `lesson:l1` and `l2.md` a `kb:supersedes` edge to `lesson:l1`

#### Scenario: `kb:about` is not accepted as deterministic

- **WHEN** an authorized lesson carries `predicate: kb:about`, `source: deterministic`
- **THEN** no `kb:about` edge SHALL be emitted
- **AND** `kb index` SHALL print `kb index: rejected kb: item in <path>:<line>: tier deterministic not allowed for kb:about`

#### Scenario: Rejected deterministic item is inert

- **WHEN** a `kb:anchoredTo` relation in an authorized lesson has `source: deterministic` and `status: rejected`
- **THEN** no typed edge SHALL be emitted for it

### Requirement: Provenance and idempotent, merge-preserving regeneration

The `kb:` block SHALL carry annotator provenance when it holds llm items.
Re-annotation SHALL be hash-gated on body hash and ontology version. A
regeneration SHALL keep `source: human`, `source: deterministic` and pinned
items verbatim, keep review decisions by item identity, and rewrite only the
`kb:` subtree lines of the file.

#### Scenario: Unchanged file is skipped without a model call

- **WHEN** `kb annotate` re-runs on a file whose body hash and the ontology version both match the recorded provenance
- **THEN** it SHALL NOT invoke the model and SHALL leave the file byte-identical

#### Scenario: Human, deterministic and pinned items survive regeneration

- **WHEN** `kb annotate` regenerates a file holding a `source: human` item, a `source: deterministic` item and a pinned llm item
- **THEN** those three items SHALL be preserved verbatim
- **AND** only unpinned `source: llm` items SHALL be replaced

#### Scenario: Review decisions survive by identity

- **GIVEN** a file with an approved llm relation R1 and a rejected llm relation R2
- **WHEN** a regeneration's candidates contain R1 and R2 again plus a new R3
- **THEN** R1 SHALL stay `approved`, R2 SHALL stay `rejected` (once), and R3 SHALL be `proposed`

#### Scenario: Regeneration preserves every byte outside `kb:`

- **GIVEN** a CRLF file whose frontmatter holds `title`, `tags`, a custom facet key `area` and a comment line
- **WHEN** `kb annotate` rewrites its `kb:` block
- **THEN** every line outside the `kb:` subtree, and every body byte, SHALL be byte-identical, with CRLF line endings kept

#### Scenario: Ontology version bump forces re-evaluation

- **WHEN** the ontology version changes and `kb annotate` re-runs on an otherwise unchanged file
- **THEN** the hash-gate SHALL NOT skip the file (version mismatch)

### Requirement: Annotation is authorized per file and configured by layers

`annotation` and `ontology` config groups SHALL merge field by field across
global and project layers. With annotation enabled, `kb annotate` SHALL send a
body to a model, or edit a file, only for files read from a filesystem source
inside the project tree, matched by `annotation.paths`, and outside lesson
roots. Indexing and background jobs SHALL never run the annotator.

#### Scenario: Partial project override keeps inherited fields

- **GIVEN** global `annotation: {enabled: true, paths: ["docs/**"], batchSize: 8}` and project `annotation: {batchSize: 4}`
- **WHEN** the config resolves
- **THEN** the effective group SHALL be `{enabled: true, paths: ["docs/**"], batchSize: 4}` plus defaults for other fields

#### Scenario: Remote and unlisted files are not sent

- **GIVEN** annotation enabled with `paths: ["docs/**"]`, a git source holding `README.md`, and a local `notes/n.md`
- **WHEN** `kb annotate` runs over all sources with a model spy
- **THEN** the spy SHALL receive neither body, neither file SHALL change, and stdout SHALL report `skipped 2 unauthorized file(s)`

#### Scenario: Lesson roots are never annotated

- **WHEN** `kb annotate .pi/lessons/l1.md` runs with annotation enabled and `paths: ["**"]`
- **THEN** the model spy SHALL be called 0 times and the file SHALL be byte-identical

#### Scenario: No model configured

- **WHEN** annotation is enabled but no model port is supplied and `annotation.model` does not resolve
- **THEN** `kb annotate` SHALL exit 2 printing `kb annotate: no model configured` and write nothing

### Requirement: Typed-predicate graph traversal

`kb neighbors <node> --rel <rel>` and `kb backlinks <node> --rel <rel>` SHALL
restrict results to edges of that relation, where `<rel>` is a built-in
relation or a CURIE. Any other `--rel` value SHALL be refused.

#### Scenario: Filter traversal by predicate

- **WHEN** `kb neighbors "<node>" --rel kb:dependsOn` runs
- **THEN** only nodes reachable via `kb:dependsOn` edges SHALL be returned
- **AND** edges of other predicates SHALL be excluded

#### Scenario: Invalid relation is refused

- **WHEN** `kb backlinks a.md --rel "not a rel"` runs
- **THEN** it SHALL exit 2 with a message naming the accepted forms

### Requirement: OKF type production is explicit and non-clobbering

`kb annotate --okf` SHALL write a top-level `type` only when the file has none,
taking it from the file's single `primary: true` entity whose effective state
is emitted. It SHALL never write `tags`, `timestamp`, `title`, `resource` or
any other top-level key. Typed-graph data SHALL stay under the `kb:` extension
key, which OKF permits as an unrecognized producer field.

#### Scenario: Absent type is written from the approved primary entity

- **GIVEN** `docs/a.md` has no top-level `type` and an approved, eligible entity `kb:Component/bridge` with `primary: true`
- **WHEN** `kb annotate --okf docs/a.md` runs
- **THEN** the frontmatter SHALL gain `type: kb:Component` and no other top-level key SHALL change

#### Scenario: Human keys and facets are never written

- **GIVEN** `docs/b.md` with `type: guide`, `tags: [x]` and a configured facet `area: transport`
- **WHEN** `kb annotate --okf docs/b.md` runs and the file is re-indexed
- **THEN** its top-level lines SHALL be byte-identical and its `has_tag` edges and property rows SHALL equal those before the run

#### Scenario: No approved primary entity means no write

- **WHEN** `docs/c.md` has no `type` and its only primary entity is `proposed`
- **THEN** `kb annotate --okf docs/c.md` SHALL not add `type`, and `kb okf lint` SHALL report `docs/c.md` as missing `type`

#### Scenario: Ontology types satisfy OKF's open type vocabulary

- **WHEN** the top-level `type` is a project ontology CURIE (e.g. `kb:Component`)
- **THEN** it SHALL satisfy OKF's `type` requirement (OKF does not centrally register type values)
- **AND** an OKF consumer that does not know the CURIE SHALL treat it as a generic concept without error

### Requirement: Top-level type maps to a non-colliding entity

For a file with a non-empty top-level `type` value `v`, the indexer SHALL write
one `kb:type` edge from the file node to entity `t(v)`, where `t(v) = v` when
`v` is a CURIE and otherwise `okf:` followed by the percent-encoded `v`.

#### Scenario: CURIE and plain type values

- **WHEN** `a.md` has `type: kb:Component` and `b.md` has `type: How To`
- **THEN** `a.md` SHALL have a `kb:type` edge to entity `kb:Component` and `b.md` one to entity `okf:How%20To`

#### Scenario: Type entity does not collide with a same-named file

- **GIVEN** an indexed file whose source-relative name is `okf:guide` and a doc with `type: guide`
- **WHEN** both are indexed in either order
- **THEN** the `kb:type` edge SHALL target the `entity` node `okf:guide`, and the `file` node `okf:guide` SHALL keep only its own edges

### Requirement: OKF bundle consumption with reserved-file conventions

The system SHALL index OKF bundles as an ordinary markdown source, SHALL treat
markdown links between concepts as graph edges as today, SHALL recognize
`index.md` as a directory listing and `log.md` as change history, and SHALL
tolerate broken cross-links.

#### Scenario: OKF bundle indexes without new plumbing

- **WHEN** a filesystem/git/npm/https source points at an OKF bundle directory
- **THEN** the indexer SHALL index its markdown and build link edges as for any markdown source
- **AND** each concept's top-level `type` SHALL produce a `kb:type` edge

#### Scenario: Reserved files are recognized

- **WHEN** an indexed OKF bundle contains `index.md` and `log.md`
- **THEN** `index.md` SHALL be treated as a progressive-disclosure listing for its directory scope
- **AND** `log.md` date-grouped entries SHALL be available as change history

#### Scenario: Broken cross-link is tolerated

- **WHEN** a concept links to a path that does not exist in the bundle
- **THEN** the system SHALL NOT treat it as malformed
- **AND** it MAY record the target as an unresolved node (not-yet-written knowledge)

### Requirement: Determinism guardrails on the annotator

The single model invocation per file SHALL run at temperature 0 against a fixed
structured-output schema constrained by the ontology whitelist. Model output
SHALL NOT be graph truth: an llm item reaches the graph only after a human
approves it and it passes every emission check under the current ontology.

#### Scenario: Model output is not graph truth until approved

- **WHEN** the annotator writes candidate items to a `kb:` block and `kb index` runs
- **THEN** no typed edge SHALL exist for any of them
- **AND** after `kb annotate approve` and `kb index`, edges SHALL exist only for approved items whose effective state is emitted
