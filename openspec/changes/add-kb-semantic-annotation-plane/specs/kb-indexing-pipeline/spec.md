# kb-indexing-pipeline — delta

## MODIFIED Requirements

### Requirement: Chunk and Tier-1 graph extraction
The indexer SHALL split each changed file into structural chunks and extract
Tier-1 graph nodes and edges for headings, wikilinks, Markdown links, and
frontmatter tags. For each changed file it SHALL additionally emit a synthetic
searchable meta chunk when configured searchable frontmatter is present, and write
structured property rows for configured facet keys. The frontmatter graph emit
SHALL be `tags → has_tag` plus the rows the `kb-semantic-annotation` capability
derives from a valid top-level `kb:` block: typed edges with a CURIE `rel`,
path-less `entity` nodes keyed by CURIE, inert `kb:cites` rows, and deterministic
lesson edges. The `edges.rel` union SHALL therefore accept CURIE predicates and
`kb:cites`, and the `entity` node type SHALL be populated.

A heading node SHALL be identified by its file and heading path together
(`<file path>#<heading path>`), so headings with the same text in different files
are distinct nodes. Re-chunking a changed file SHALL replace only what that file
owns: its chunks, its heading nodes, its property rows, the edges whose source
is its file node or one of its heading nodes for the built-in relations
(outbound edges), and its `graph_decls` rows (its declarations of kb-plane
edges, whatever their source endpoint; a kb-plane edge SHALL be removed when
its last declaring row is gone and never by the name-keyed outbound delete). The file's own
`file` node SHALL persist across the re-chunk, so edges owned by other files that
point at it (inbound edges) SHALL survive unchanged. Path-less nodes that no edge
references SHALL be removed after each pass.

#### Scenario: Structural chunking with heading hierarchy
- **WHEN** a changed file is chunked
- **THEN** each chunk is inserted with its heading breadcrumb path and level
- **AND** each heading chunk produces a heading node linked to its parent by a
  `child_of` edge

#### Scenario: Link and tag edges extracted
- **WHEN** a changed file contains wikilinks, relative Markdown links, or
  frontmatter tags
- **THEN** wikilinks yield `links_to` edges to normalized target file nodes
- **AND** relative Markdown links yield `references` edges to path-normalized
  target nodes
- **AND** frontmatter tags yield `has_tag` edges to `tag:<name>` nodes

#### Scenario: Synthetic meta chunk and property rows
- **WHEN** a changed file carries configured searchable or facet frontmatter keys
- **THEN** a synthetic meta chunk is inserted for the searchable values, and one
  property row per facet key/value (one per element for arrays) is written
- **AND** `docType` is mirrored into the properties store so it is uniformly
  facetable
- **AND** any top-level `kb:` block is excluded from all of the above

#### Scenario: `kb:` block feeds only the graph
- **GIVEN** config `frontmatter.facetKeys` includes `area`, and `y.md` has `area: transport`, `title: Y` and a valid `kb:` block with an approved, valid relation `<self>` `kb:dependsOn` `[[z]]`
- **WHEN** `y.md` is indexed
- **THEN** a `kb:dependsOn` edge and a `kb:cites` row are written from the file node
- **AND** `y.md`'s property rows are exactly `area=transport` and the generated `docType`
- **AND** no meta chunk text contains `kb:dependsOn` or `relations`

#### Scenario: Re-chunk keeps another declarer's kb-plane edge
- **GIVEN** `a.md` and `b.md` both declare `kb:Component/x` `kb:dependsOn` `[[c]]`
- **WHEN** only `a.md` is edited to drop that relation and is re-chunked
- **THEN** the edge remains with exactly one `graph_decls` row, for `b.md`

#### Scenario: Same heading text in two files yields two nodes
- **GIVEN** `a.md` and `b.md` both contain a top-level heading `Why`
- **WHEN** both are indexed
- **THEN** there are two heading nodes, `a.md#Why` and `b.md#Why`, each with a `child_of` edge to its own file node

#### Scenario: Re-chunking one file leaves another file's headings intact
- **GIVEN** `a.md` and `b.md` both contain a heading `Why` and both are indexed
- **WHEN** only `a.md` changes and is re-chunked
- **THEN** `b.md#Why` and its `child_of` edge are unchanged

#### Scenario: Inbound edges survive re-chunking the target
- **GIVEN** an indexed file `a.md` containing a relative Markdown link to `b.md`, and an indexed `b.md`
- **WHEN** only `b.md` changes and is re-chunked
- **THEN** the `references` edge from `a.md` to `b.md` is still present
- **AND** a backlinks query for `b.md` still returns `a.md`

#### Scenario: Outbound edges are replaced on re-chunk
- **GIVEN** an indexed `a.md` linking to `b.md`
- **WHEN** `a.md` is edited to link to `c.md` instead and is re-chunked
- **THEN** `a.md` has a `references` edge to `c.md` and none to `b.md`

#### Scenario: Entity-to-entity declarations are owned per file
- **GIVEN** `a.md` and `b.md` both declare the approved relation `skos:Concept/reconnection` `skos:broader` `skos:Concept/transport`
- **WHEN** `a.md` is re-chunked without that relation
- **THEN** the `skos:broader` edge remains, owned by `b.md`'s `graph_decls` row

### Requirement: Engine fingerprint covers only row-producing sources
The kb engine fingerprint recorded per source and compared by the staleness gate and the worktree seed gate SHALL be `rowsHash` of `engine-fingerprint.json`: a digest of the row-producing source files (chunkers, indexer, frontmatter extraction including the `kb:` sub-parser, ontology loading, kb-plane emission, gitignore filter). Other files under `packages/kb/src/` SHALL NOT affect it. Ontology data (project and vendored terms) SHALL reach the gate through the ontology snapshot hash, not through `rowsHash`. `srcHash`, `tsconfigHash` and `distHash` SHALL remain for the build-freshness gate.

#### Scenario: Non-row edit does not force a reindex
- **GIVEN** a docs database whose source `docs` records the running engine fingerprint
- **WHEN** a file outside the row-producing set (for example `render.ts`) is edited, the fingerprint regenerated, and a pass runs
- **THEN** `rowsHash` is unchanged and `docs` is not forced; unchanged files are not re-chunked

#### Scenario: Row-producing edit forces a reindex
- **WHEN** `chunker.ts` (or any other row-producing file) is edited and the fingerprint regenerated
- **THEN** `rowsHash` changes and the next pass forces every source once

#### Scenario: New row-producing import is caught
- **WHEN** `indexer.ts` (transitively) imports a module that is neither in the row-producing set nor in the declared non-row list
- **THEN** the guard test fails

#### Scenario: Store DDL edit without a schema bump is caught
- **WHEN** the `sqlite-store.ts` table definitions change while `SCHEMA_VERSION` is unchanged
- **THEN** the golden test pinning `{SCHEMA_VERSION, digest of the definitions}` fails and tells the author to bump `SCHEMA_VERSION`

#### Scenario: Missing rowsHash disables engine gating
- **WHEN** `engine-fingerprint.json` lacks `rowsHash`
- **THEN** the running engine is `null` and no engine record is kept or required

#### Scenario: kb-plane modules are row-producing
- **WHEN** `src/kb-block.ts`, `src/ontology.ts` or `src/kb-emit.ts` is edited and the fingerprint regenerated
- **THEN** `rowsHash` changes and the next pass forces every source once

### Requirement: Orphan removal for deleted files
The indexer SHALL remove stored files whose paths were not seen during the walk,
deleting their chunks, heading nodes, outbound edges, `graph_decls` rows (an
entity-to-entity edge goes with its last declaring row), property rows, synthetic
meta chunk, and file state. The deleted file's `file` node SHALL be demoted to an
unindexed placeholder (no owning path) rather than removed, so edges owned by
other files that still point at it are kept, exactly as for a link to a file that
was never indexed. At the end of each walk, every node without an owning path
(file placeholders, tag nodes and entity nodes) that no edge references SHALL be removed. A file that disappears between enumeration and being
read SHALL be treated as deleted rather than failing the pass.

#### Scenario: Deleted file pruned
- **WHEN** a path recorded in the store for a source is not present on disk during
  the walk
- **THEN** that path's chunks (including its synthetic meta chunk), heading nodes,
  outbound edges, property rows, and file-state row are deleted and the deletion is
  counted

#### Scenario: Links to a deleted file are kept as placeholder links
- **GIVEN** an indexed `a.md` linking to an indexed `b.md`
- **WHEN** `b.md` is deleted and the walk prunes it
- **THEN** the `references` edge from `a.md` still exists and now targets a placeholder `b.md` node with no owning path

#### Scenario: Unreferenced placeholders are swept
- **GIVEN** a placeholder node that no edge references
- **WHEN** a walk completes
- **THEN** the placeholder node no longer exists

#### Scenario: Tag removed from its last file is swept
- **GIVEN** `a.md` is the only file with frontmatter tag `x`
- **WHEN** the tag is removed from `a.md` and the walk completes
- **THEN** no `tag:x` node remains

#### Scenario: File vanishing mid-walk is treated as deleted
- **WHEN** a file enumerated by the walk no longer exists when the indexer stats or reads it
- **THEN** the pass continues with the remaining files
- **AND** the vanished file's stored rows are removed as for a deleted file

#### Scenario: Reindex does not duplicate property rows
- **WHEN** a changed file is re-indexed
- **THEN** its prior property rows and synthetic meta chunk are removed before the
  new ones are written, so no duplicate property rows accumulate

#### Scenario: Entity cited only by a deleted file is swept
- **GIVEN** `a.md` is the only file whose `kb:` block cites `skos:Concept/reconnection`
- **WHEN** `a.md` is deleted and the walk completes
- **THEN** no `skos:Concept/reconnection` node and no `graph_decls` row of `a.md` remains

## ADDED Requirements

### Requirement: Selected files are re-indexed through the shared per-file routine
The indexer SHALL expose a selected-file re-index that runs the walk's
per-file routine, bypassing the unchanged-file skip only for the selected
files. It SHALL apply the walk's source, trust, gitignore and filters,
reconcile the chunk-row record first, batch in `BEGIN IMMEDIATE`, sweep
placeholders at the end, honour the walk's abort signal and progress callback,
and SHALL NOT enumerate the source or prune any unselected path.

#### Scenario: Unchanged target is re-chunked, bystander untouched
- **GIVEN** an indexed source holding unchanged `a.md` and `c.md`
- **WHEN** a selected-file re-index of `a.md` runs
- **THEN** `a.md` is re-chunked (new chunk rowids)
- **AND** `c.md`'s chunk rowids, properties, `files` row and graph rows are unchanged

#### Scenario: Ignored target is removed as the walk would
- **GIVEN** an indexed `a.md` that a newly added `.gitignore` rule now excludes
- **WHEN** a selected-file re-index of `a.md` runs
- **THEN** `a.md`'s rows are removed and its file node demoted, exactly as the next walk would do

#### Scenario: Selected re-index aborts and reports progress
- **GIVEN** a selected-file re-index of 4 files in batches of 1, with a progress callback and an abort signal
- **WHEN** the signal fires after the second committed file
- **THEN** the run SHALL throw the index-abort error, files 3 and 4 SHALL be unchanged, files 1 and 2 SHALL be fully re-chunked
- **AND** the callback SHALL have received `done` 1 and 2 with `total` 4

#### Scenario: Untrusted or unresolved root is not read
- **WHEN** a selected-file re-index targets a root that is no longer configured or whose remote source is untrusted
- **THEN** no file of that root is read and that root's `gate:<root>` record is deleted so its next pass is forced

### Requirement: Every docs writer indexes against a frozen ontology snapshot
Config resolution SHALL load the effective ontology (project file merged with
vendored imports) once per writer pass and pass it to every docs writer (CLI
index, auto-index, background reindex, dashboard job, seed). The snapshot hash
SHALL be part of the per-source options hash, so an ontology change outside
`kb ontology` forces each source once and makes a seed with another hash
unseedable.

#### Scenario: Out-of-band ontology edit forces a heal
- **GIVEN** an indexed tree whose `a.md` holds an approved relation with predicate `schema:isPartOf` (vocabulary-blocked)
- **WHEN** `ontology.json` is edited by hand to add `schema:isPartOf` and a normal pass runs
- **THEN** every source is forced once, the `schema:isPartOf` edge exists, and the graph equals a first index under the edited ontology

#### Scenario: Writers agree
- **WHEN** the same tree and ontology are indexed by `kb index`, by a first index through the atomic install path, and by the kb-extension background reindex
- **THEN** the three databases hold equal graphs and equal `gate:<root>` records

#### Scenario: Seed with another ontology is not seedable
- **WHEN** a main-worktree database stamped under ontology hash H0 is offered as a seed to a worktree whose ontology hash is H1
- **THEN** `sourceIsSeedable` returns false for its sources

### Requirement: Ontology promotion is checkpointed and recoverable
`kb ontology promote` SHALL open only an existing store, record a durable
checkpoint of the promoted term, both ontology hashes and the `(root, path)`
targets in the same transaction that writes the ontology file, re-index the
targets, and only then restamp gates, clear the checkpoint, dequeue the term
and report success. Any docs writer SHALL resume a pending checkpoint that
matches its snapshot before its own pass.

#### Scenario: Interrupted promotion resumes
- **GIVEN** a promote of `schema:isPartOf` killed after its checkpoint committed and before its targets were re-indexed
- **WHEN** the next `kb index` runs
- **THEN** it re-indexes exactly the checkpoint's targets first, clears the checkpoint, removes the term from the review queue, and the graph equals a first index under the new ontology

#### Scenario: Concurrent pass with the old snapshot aborts
- **GIVEN** a pass that loaded the ontology before a promote committed its checkpoint
- **WHEN** that pass begins its next batch
- **THEN** it aborts with `kb index: ontology promotion in progress; retry` before writing any row with the old snapshot

#### Scenario: Two promotes serialize
- **WHEN** `kb ontology promote schema:isPartOf` and `kb ontology promote kb:extends` run concurrently over one database
- **THEN** both terms end in the ontology, both checkpoints are cleared, and the graph equals a first index under the final ontology

#### Scenario: Promote on a store behind the engine
- **GIVEN** a database whose `SCHEMA_VERSION` is older than the running engine
- **WHEN** `kb ontology promote schema:isPartOf` runs
- **THEN** it updates the ontology and queue, re-indexes nothing, prints `promoted schema:isPartOf: index rebuild pending; re-indexed 0 file(s)`, and does not create or rebuild the database

### Requirement: The graph declaration schema upgrades in place
Adding `graph_decls` SHALL bump `SCHEMA_VERSION`. Opening an existing database
SHALL only add the table; the first completed gated pass SHALL force each
source once and the next pass SHALL change nothing. An interrupted first pass
SHALL leave its source unstamped. Downgrade SHALL be: drain readers and
writers, delete the database and its sidecars, reindex with the old engine.

#### Scenario: First gated pass over an existing store
- **GIVEN** a populated database at the previous `SCHEMA_VERSION`
- **WHEN** the new engine opens it and runs one pass, then a second pass
- **THEN** opening alone re-chunks nothing; the first pass forces every source and the graph equals a first index; the second pass reports 0 changed files

#### Scenario: Interrupted upgrade pass
- **GIVEN** a populated database at the previous `SCHEMA_VERSION`
- **WHEN** the first gated pass is aborted after its first committed batch, and a pass runs again
- **THEN** the source was not stamped by the aborted pass, and the second pass forces it and ends equal to a first index

#### Scenario: Clean downgrade keeps user files
- **WHEN** the downgrade procedure deletes `index.db` with its `-wal`, `-shm` and `.tmp-*` sidecars
- **THEN** no database file remains, and `ontology.json`, `review-queue.jsonl` and every markdown file are byte-identical

