# markdown-knowledge-base Specification

## Purpose
TBD - created by archiving change add-markdown-knowledge-base. Update Purpose after archive.

## Requirements

### Requirement: Directory-based SQLite/FTS5 index over markdown

The system SHALL build a single-file SQLite knowledge base over one or more
configured directory roots of markdown files, using an FTS5 virtual table with a
`porter unicode61` tokenizer for BM25 full-text search. The index SHALL be
directory-based (relative paths, portable), require no server and no Docker, and
SHALL NOT cap the number of indexed files by default.

#### Scenario: Index a directory of hundreds of markdown files

- **WHEN** `kb index` runs against a root containing 691 markdown files
- **THEN** all 691 files SHALL be indexed (no file-count cap applied by default)
- **AND** the index SHALL be a single SQLite file at the configured `dbPath`
- **AND** no external service or Docker container SHALL be required

#### Scenario: BM25 search returns ranked sections

- **WHEN** a caller runs `kb search "<query>"`
- **THEN** results SHALL be ranked by `bm25()` (most-relevant first)
- **AND** each result SHALL include path, heading breadcrumb, score, and a
  `snippet()` of the matched text

### Requirement: Structural (heading) chunking with breadcrumbs

The indexer SHALL split each markdown file at heading boundaries into section
chunks, SHALL carry the heading breadcrumb into the indexed body, and SHALL NOT
split inside fenced code blocks. Files with fewer than the configured minimum
headings SHALL fall back to one-row-per-file indexing.

#### Scenario: Multi-heading file splits into sections

- **WHEN** a file with multiple headings (e.g. `interceptors.md`, 26 headings)
  is indexed
- **THEN** it SHALL produce multiple section chunks, each tagged with its full
  heading breadcrumb (e.g. `Guide > Advanced Interceptor Patterns > Decoupled
  Service Creation`)

#### Scenario: Code fences are never split

- **WHEN** a section contains a fenced code block
- **THEN** the fenced block SHALL be kept intact within its section chunk
- **AND** a `#` line inside the fence SHALL NOT be treated as a heading

#### Scenario: Leaf section matches parent-only terms

- **WHEN** a leaf section's body does not contain a term present only in an
  ancestor heading
- **THEN** the chunk SHALL still match that term because the breadcrumb is
  included in the indexed body

### Requirement: Tier-1 deterministic knowledge graph

The indexer SHALL populate `nodes` and `edges` tables during the same parse
pass, deriving edges deterministically from heading nesting (`child_of`),
`[[wikilinks]]` (`links_to`), markdown links (`references`), and YAML
frontmatter. Frontmatter-derived nodes/edges SHALL include `has_tag` (from
`tags`) AND typed `entity` nodes and typed relation edges declared in a
machine-managed `kb:` frontmatter block, emitted **only** for items whose
effective state is `emitted` (human-approved and valid under the current
ontology; capability `kb-semantic-annotation`). Typed relation edges SHALL carry
a CURIE predicate as their `rel`. Every edge write SHALL resolve both endpoints
by `(type, name)`. Entity nodes SHALL be path-less (`path` NULL), keyed by
`(entity, <id>)`, and carry no per-file attribute; every kb-plane edge SHALL be
owned by per-`(root, path)` declaration rows (each naming both endpoints by typed `(type, name)` key, never by node rowid) and removed with its last one, and
an unreferenced entity node SHALL be garbage-collected, so the graph is
independent of processing order. The system SHALL expose graph traversal via recursive CTEs. The indexer
SHALL NOT call any LLM or embedding model to derive entities or relations; any
LLM-based enrichment SHALL occur out-of-band in the separate annotation plane
(capability `kb-semantic-annotation`) whose sole output is frontmatter the
indexer then reads deterministically.
Heading nodes SHALL be distinct per file. Incremental reindexing SHALL NOT lose
or rewrite graph rows owned by unchanged files: after any sequence of incremental
passes the graph SHALL equal the graph a first index of the same tree produces (for trees in
which no two sources contain the same relative path),
where equality compares nodes by `(type, name, path)` and edges by
`(source type, source name, target type, target name, relation)`, not by internal ids.

#### Scenario: Heading nesting produces child_of edges

- **WHEN** a file with nested headings is indexed
- **THEN** each subsection node SHALL have a `child_of` edge to its parent
  section or file node

#### Scenario: Neighbor traversal

- **WHEN** a caller runs `kb neighbors "<heading_path>" --depth 2`
- **THEN** the system SHALL return nodes reachable within 2 hops via recursive
  CTE traversal
- **AND** a bare heading path matching headings in several files SHALL traverse from every matching heading, while a file-qualified `<file>#<heading_path>` SHALL traverse from that file's heading only

#### Scenario: Backlinks

- **WHEN** a caller runs `kb backlinks "<file>"`
- **THEN** the system SHALL return nodes whose edges point at that file (inbound)

#### Scenario: Backlinks survive an edit of the target

- **GIVEN** `a.md` links to `b.md` and both are indexed
- **WHEN** `b.md` is edited and an incremental reindex runs
- **THEN** `kb backlinks "b.md"` SHALL still return `a.md`

#### Scenario: Incremental graph equals first-index graph

- **GIVEN** an indexed tree in which no two sources contain the same relative path
- **WHEN** a sequence of edits, additions and deletions is applied with an incremental reindex after each
- **THEN** the stored nodes and edges SHALL equal those of a first index of the final tree

#### Scenario: Entity node survives deletion of its first citing file

- **GIVEN** `a.md` then `b.md` are indexed, both citing entity `skos:Concept/reconnection`
- **WHEN** `a.md` is deleted and an incremental reindex runs
- **THEN** the entity node `skos:Concept/reconnection` SHALL remain, with `path` NULL, and `b.md`'s edge to it SHALL remain
- **AND** the graph SHALL equal a first index of the tree holding only `b.md`

#### Scenario: Entity node is collected when its last citer goes

- **GIVEN** only `b.md` cites `skos:Concept/reconnection`
- **WHEN** `b.md` is deleted and an incremental reindex runs
- **THEN** no node named `skos:Concept/reconnection` SHALL remain

#### Scenario: Shared entity-to-entity edge survives one declarer's deletion

- **GIVEN** `a.md` and `b.md` both declare the approved relation `skos:Concept/reconnection` `skos:broader` `skos:Concept/transport`
- **WHEN** `a.md` is deleted and an incremental reindex runs
- **THEN** the `skos:broader` edge SHALL remain while `b.md` declares it, and SHALL be gone after `b.md` is also deleted

#### Scenario: Index order does not change the graph

- **GIVEN** three files citing overlapping entities, one shared entity-to-entity relation and one entity-to-file relation
- **WHEN** they are indexed in each of the 6 processing orders (one file added per incremental pass, the recorded order of file-node writes asserted equal to the intended permutation)
- **THEN** the stored nodes and edges SHALL be identical across permutations and equal a first index, under `(type, name, path)` node equality and `(source type, source name, target type, target name, relation)` edge equality

#### Scenario: Entity-to-file edge goes with its declarer

- **GIVEN** only `a.md` declares the approved relation `kb:Component/bridge` `kb:dependsOn` `[[b]]`, and `b.md` is indexed
- **WHEN** `a.md` is deleted and an incremental reindex runs
- **THEN** no `kb:dependsOn` edge to `b.md` SHALL remain and the graph SHALL equal a first index of the tree without `a.md`

#### Scenario: Two declarers in either deletion order

- **GIVEN** `a.md` and `b.md` both declare `kb:Component/bridge` `kb:dependsOn` `[[c]]`
- **WHEN** they are deleted one at a time, in each order, with an incremental reindex after each deletion
- **THEN** after the first deletion the edge SHALL remain with one declaration row, and after the second it SHALL be gone, in both orders

#### Scenario: Same name in different node kinds stays distinct

- **GIVEN** a file whose source-relative name is `kb:Component/a.md` and a doc declaring an approved relation `<self>` `kb:dependsOn` `kb:Component/a.md` (an entity id)
- **WHEN** both are indexed in either order
- **THEN** the `kb:dependsOn` edge SHALL target the `entity` node, and the `file` node SHALL have no inbound `kb:dependsOn` edge

#### Scenario: Dropping a root prunes its declarations

- **GIVEN** root `extra` holds the only file declaring `skos:Concept/a` `skos:broader` `skos:Concept/b`
- **WHEN** root `extra` is dropped
- **THEN** no `graph_decls` row of `extra` remains, the `skos:broader` edge is gone and both concept nodes are swept

#### Scenario: Typed entity nodes and edges from emitted items only

- **WHEN** a file carries a `kb:` block with an approved, valid, known-vocabulary relation, a `proposed` relation and a `rejected` relation
- **THEN** the indexer SHALL emit a typed edge (with a CURIE `rel`) for the approved one only
- **AND** the other two SHALL produce only their inert `kb:cites` rows, which default traversal excludes

#### Scenario: No LLM extraction

- **WHEN** the indexer builds the graph
- **THEN** it SHALL NOT call any LLM or embedding model to derive entities or
  relations
- **AND** any LLM enrichment SHALL have already run out-of-band, leaving only
  frontmatter for the indexer to read

### Requirement: Content-hash incremental indexing

The indexer SHALL detect changed markdown via a layered check (mtime, then
sha256), reindex only changed files (replacing that file's chunks and edges),
purge rows for files removed from disk, and support a `--force` full rebuild.

#### Scenario: Unchanged file is skipped

- **WHEN** `kb index` re-runs and a file's mtime and sha256 are unchanged
- **THEN** that file SHALL NOT be re-read or re-chunked

#### Scenario: Changed file reindexes only itself

- **WHEN** a single markdown file's content changes and `kb index` re-runs
- **THEN** only that file's chunks and outbound edges SHALL be replaced
- **AND** inbound edges from other files SHALL be preserved

#### Scenario: Deleted file is purged

- **WHEN** a previously indexed file no longer exists on disk and `kb index`
  re-runs
- **THEN** its chunks, nodes-as-source, and edges SHALL be removed from the index

### Requirement: Near-duplicate dedup in results

The system SHALL collapse exact-content-duplicate chunks (same body hash) into a
single visible result carrying the alternates as `aka_paths`, and SHALL prefer
the higher-priority root when configured, so duplicated directory trees do not
flood top-N results.

#### Scenario: Duplicated tree returns once

- **WHEN** the same section exists under two roots (e.g. a specialized tree and a
  template tree) and a query matches it
- **THEN** a single result SHALL be returned from the higher-priority root
- **AND** the duplicate path SHALL be listed in that result's `aka_paths`

### Requirement: Lexical ranking quality (BM25F, proximity, diversity)

Search SHALL apply, by default and without any embedding model: BM25F-style
per-field weighting (heading breadcrumb and heading weighted above body),
proximity/in-order boosting, and lexical near-duplicate diversity (MMR) to
suppress redundant sections beyond exact-content dedup. Each SHALL be
individually configurable.

#### Scenario: Heading matches outrank body matches

- **WHEN** a query term appears in a section's heading and in another section's
  body only
- **THEN** the heading match SHALL rank higher (field-weighted BM25)

#### Scenario: Near-duplicate sections are diversified

- **WHEN** the top candidates include multiple highly-similar sections
- **THEN** lexical MMR SHALL reduce redundancy in the returned top-N while
  preserving the most relevant representative

### Requirement: Parent and graph context expansion

Search SHALL support returning a child hit together with its parent
section/file (small-to-big), using the stored `parent_chunk_id` and `child_of`
edges, and SHALL optionally expand results with graph neighbors/backlinks.
Parent expansion SHALL be on by default; graph expansion SHALL be opt-in.
The attached parent SHALL carry only `headingPath`, as display/context — NOT a
refetch key — and SHALL NOT include `root`, `path`, `docType`, `chunkId`, a
constant `score`, or a `snippet`. The parent chunk is, by construction of the
indexer's per-file heading stack, in the same file as the child, so the omitted
location fields are redundant. `KbHit.parent` is consequently non-recursive.
A hit whose chunk has no parent reference (top-level, preamble, or a section
whose direct enclosing section emitted no chunk) SHALL carry no parent, never a
substitute ancestor or sibling.

#### Scenario: Parent context returned with a section hit

- **WHEN** `kb search --expand-parent` (or default) returns a subsection hit whose chunk has a parent reference
- **THEN** the result SHALL include the parent section/file context
- **AND** the parent SHALL expose `headingPath` only

#### Scenario: Parent carries no fields duplicated from the child

- **WHEN** parent expansion attaches a parent to a hit
- **THEN** the parent object SHALL NOT include `root`, `path`, `docType`,
  `chunkId`, a constant `score`, or a `snippet` field

#### Scenario: Attached parent is an enclosing heading of the hit

- **WHEN** parent expansion attaches a parent to a hit in a file whose heading titles contain no ` > `
- **THEN** the parent's `headingPath` SHALL be the hit's `headingPath` with its last ` > `-separated segment removed

#### Scenario: No parent reference, no parent

- **WHEN** a hit's chunk has no parent reference
- **THEN** the hit SHALL carry no parent

### Requirement: Optional cross-encoder reranking and query expansion

The system SHALL provide optional, config-gated, default-OFF cross-encoder
reranking of BM25 top-k candidates and optional query expansion (lexical PRF or
agent reformulation). Cross-encoder reranking SHALL NOT require a vector index.
When disabled, search SHALL run the lexical pipeline unchanged and SHALL NOT
require any reranker model dependency.

#### Scenario: Rerank off by default

- **WHEN** no rerank configuration is set
- **THEN** search SHALL NOT load a reranker model AND SHALL return BM25-ranked
  results

#### Scenario: Rerank reorders candidates when enabled

- **WHEN** rerank is enabled (config or `--rerank`)
- **THEN** the system SHALL rescore the BM25 top-k with a cross-encoder and
  return the reranked top-N
- **AND** SHALL NOT build or require a vector index

### Requirement: Retrieval-quality evaluation via golden set

The system SHALL provide a `kb eval` command that scores search against a
golden `query -> expected-section` set, reporting Precision@K, Recall@K, MRR,
and nDCG@K, so ranking changes can be measured and regressions gated.

#### Scenario: Evaluate against a golden set

- **WHEN** `kb eval --golden <file>` runs over the configured sources
- **THEN** it SHALL report Precision@K, Recall@K, MRR, and nDCG@K for the golden
  queries

#### Scenario: Paraphrase set tracks the lexical ceiling

- **WHEN** `kb eval` runs a paraphrase golden set (queries with vocabulary
  disjoint from targets)
- **THEN** it SHALL report the same metrics so the paraphrase ceiling is tracked
- **AND** enabling query expansion SHALL be able to improve paraphrase recall
  without requiring an embedding model

### Requirement: Project and global configuration layering

Configuration SHALL be read from project-level
`.pi/dashboard/knowledge_base.json` when present, otherwise from a global
defaults file. When the project file is present but a field is absent, the global
value SHALL fill that field. The default configuration SHALL apply no file-count
cap.

#### Scenario: Project config overrides global

- **WHEN** a project `.pi/dashboard/knowledge_base.json` exists
- **THEN** its values SHALL be used for the project
- **AND** any field it omits SHALL fall back to the global default

#### Scenario: Global default used when no project config

- **WHEN** no project-level config exists
- **THEN** the global defaults file SHALL be used

#### Scenario: No cap by default

- **WHEN** neither config sets a file-count cap
- **THEN** the indexer SHALL index all matching files with no cap

### Requirement: Guided configuration setup via `kb init` and a setup SKILL

The system SHALL provide a `kb init` command that scaffolds and validates a
`knowledge_base.json` configuration. It SHALL target the project file
(`.pi/dashboard/knowledge_base.json`) by default and the global file
(`~/.pi/dashboard/knowledge_base.json`) with `--global`. It SHALL write
schema-valid defaults, accept `--source <ref>` to seed `sources[]`, ensure the
DB path is gitignored, refuse to overwrite an existing config unless `--force`,
and support `--dry-run` to print the planned file without writing. The system
SHALL also ship a `kb-setup` SKILL (packaged in `packages/kb`, separate from
`kb-search`) whose trigger-shaped description fires on setup intent and whose
procedure wraps `kb init` end-to-end: detect existing config, choose
project-vs-global scope and sources, run `kb init`, satisfy trust-on-first-use
for any remote source, then run an initial `kb index` and a smoke `kb search` to
verify the index is queryable.

#### Scenario: Scaffold a project config

- **WHEN** `kb init` runs in a project with no `.pi/dashboard/knowledge_base.json`
- **THEN** it SHALL write a schema-valid config with documented defaults
- **AND** it SHALL ensure the configured `dbPath` is gitignored

#### Scenario: Global scope

- **WHEN** `kb init --global` runs
- **THEN** it SHALL write `~/.pi/dashboard/knowledge_base.json` instead of the
  project file

#### Scenario: Existing config not clobbered

- **WHEN** `kb init` runs and the target config already exists
- **THEN** it SHALL NOT overwrite it unless `--force` is given
- **AND** `--dry-run` SHALL print the planned config and write nothing

#### Scenario: Setup SKILL drives end-to-end bring-up

- **WHEN** the `kb-setup` SKILL is active and the user asks to set up the
  knowledge base
- **THEN** the agent SHALL run `kb init`, satisfy trust for any remote source,
  run `kb index`, and run a smoke `kb search` to confirm the index responds

### Requirement: LLM-facing pull retrieval, not push injection

The knowledge base SHALL be exposed to LLM agents as a pull interface the agent
explicitly invokes (a SKILL-driven CLI in Phase 1, a registered native tool in
Phase 2). The system SHALL NOT auto-inject search results into the model context
via input or pre-tool hooks.

When the KB tools are registered for a cwd whose index has never been built,
each pull tool (`kb_search`, `kb_neighbors`, `kb_get`) SHALL self-populate the
index on first invocation before serving results, so an active-but-uninitialized
KB never returns a false-empty result. Self-population SHALL be started only when the
index is empty (a warm index with no indexing pass in flight is not re-walked on
the neighbors/get path; a call arriving while a pass is in flight joins that pass
under the freshness budget instead of starting one), and a
failed population SHALL degrade to the existing store rather than error. While the
index does not exist and another process is building it (a live first-index marker), the
pull tools SHALL NOT self-populate and SHALL return the index-is-being-built
indication. Self-population of a not-yet-existing index SHALL build through the atomic
first-index path (temporary file, then install), so an interrupted self-population
leaves no index behind.

Self-population SHALL be bounded by the freshness budget, and a bounded return
SHALL distinguish two cases in the tool's model-facing output. When the index
still holds no chunks for that cwd at the moment of answering and no indexing
pass for that cwd has yet completed, the tool SHALL
return an explicit index-is-being-built indication instead of a hit list, an
empty node list or a not-found marker, so an answer that is empty only because
indexing has not produced anything yet is never shaped like a complete result.
A pass that completed without producing chunks, or that failed, SHALL NOT
produce the index-is-being-built indication.
When the index holds chunks but the pass has not finished, the tool SHALL serve
those results and SHALL report that the answer may be stale. Both indications
SHALL appear in the model-facing output rather than only in the tool's
structured details. Population SHALL continue running after either return, so a
later invocation is served from the completed index. These rules SHALL hold for
`kb_search`, `kb_neighbors` and `kb_get` alike.

#### Scenario: Agent retrieves on demand via SKILL

- **WHEN** the `kb-search` SKILL is active and the agent encounters an unknown
  term or decision
- **THEN** the agent SHALL invoke the `kb` search interface to retrieve ranked
  sections before answering from memory or asking the user

#### Scenario: No push auto-injection

- **WHEN** a user message or tool call occurs
- **THEN** the system SHALL NOT automatically run a search and inject its results
  into the model context

#### Scenario: Cold KB self-populates on first neighbors/get

- **WHEN** the KB tools are active for a cwd whose index has never been built
  (`store.counts().chunks === 0`) and the agent invokes `kb_neighbors` or
  `kb_get`
- **THEN** the tool SHALL start building the index once and wait for it up to
  the freshness budget before serving results
- **AND** when population completes within the budget, the invocation SHALL
  return the populated graph node / section rather than an empty result or
  "(not found)"
- **AND** when it does not, the invocation SHALL return the index-is-being-built
  indication described below, never a bare empty result or "(not found)"

#### Scenario: Warm index is not re-walked on neighbors/get

- **WHEN** the index for a cwd is already populated, no indexing pass for that
  cwd is in flight, and the agent invokes `kb_neighbors` or `kb_get`
- **THEN** the tool SHALL serve results without running a reindex walk
  (an empty-check `COUNT` only)

#### Scenario: Warm index with a pass in flight joins it

- **WHEN** the index for a cwd is already populated, an indexing pass for that
  cwd is in flight, and the agent invokes `kb_neighbors` or `kb_get`
- **THEN** the tool SHALL wait on that pass for at most the freshness budget and
  SHALL NOT start a second walk
- **AND** if the budget elapses first, the answer SHALL carry the staleness report

#### Scenario: Failed cold-start population degrades, not errors

- **WHEN** the first `kb_neighbors` / `kb_get` on an empty index triggers a build
  that throws
- **THEN** the tool SHALL fall back to the existing (empty) store and still
  return a well-formed result rather than propagating the error

#### Scenario: Cold-start population slower than the budget is reported, not hidden

- **WHEN** population of a never-built index has not completed within the
  freshness budget, the index still holds no chunks, and no pass for that cwd
  has completed
- **THEN** the tool SHALL return an explicit index-is-being-built indication in
  its model-facing output instead of a hit list, an empty node list or a
  not-found marker
- **AND** population SHALL continue so a later invocation serves the completed
  index

#### Scenario: Partially built index serves results with a staleness report

- **WHEN** a pull tool answers while a population or freshness pass is still
  running and the index already holds chunks
- **THEN** the tool SHALL serve from the index as it stands and SHALL report in
  its model-facing output that the answer may be stale
- **AND** the report SHALL be present for `kb_neighbors` and `kb_get` as well as
  `kb_search`

#### Scenario: A never-waiting budget still reports the cold case

- **WHEN** the freshness budget is configured so the tool never waits, the
  index holds no chunks for that cwd, and no pass for that cwd has completed
- **THEN** the tool SHALL return the index-is-being-built indication rather than
  an empty result

#### Scenario: A completed pass with no indexable content is a normal empty result

- **WHEN** an indexing pass for a cwd has completed and produced no chunks (for
  example a missing source directory or no indexable files)
- **THEN** later pull-tool calls SHALL return their normal empty result without
  the index-is-being-built indication

#### Scenario: Pull tools defer to another process's first index

- **WHEN** the index for a cwd does not exist and another live process is building it, and the
  agent invokes `kb_search`, `kb_neighbors` or `kb_get`
- **THEN** the tool SHALL NOT build or create the index
- **AND** SHALL return `(index is still being built — no results available yet; retry shortly)`
  rather than an empty result or "(not found)"

### Requirement: Index AGENTS.md and source-level markdown

The indexer SHALL optionally include `AGENTS.md`/`CLAUDE.md` files
(`indexAgentsFiles`) and `*.md` files located in source directories rather than
dedicated doc roots (`includeSourceMarkdown`). Indexed chunks SHALL carry a
`doc_type` of `doc`, `agents`, or `source-md`, and search SHALL be filterable by
`doc_type`.

#### Scenario: AGENTS.md is searchable and tagged

- **WHEN** `indexAgentsFiles` is enabled and an `AGENTS.md` exists in the sources
- **THEN** its content SHALL be indexed with `doc_type = "agents"`
- **AND** `kb search --doc-type agents` SHALL return only agents-doc chunks

#### Scenario: Source-tree markdown is included

- **WHEN** `includeSourceMarkdown` is enabled
- **THEN** `*.md` files in source directories SHALL be indexed with
  `doc_type = "source-md"`

### Requirement: Optional directory-level AGENTS.md presentation

The system SHALL provide an opt-in, default-OFF capability
(`directoryLevelAgents`) that surfaces the nearest applicable `AGENTS.md` (and
optionally `CLAUDE.md`) for a given target path — the descendant docs that pi's
native cwd-upward context loading does not surface. It SHALL support a pull mode
(a `kb agents <path>` command returning the root-to-nearest chain) and an opt-in
push mode (surface nearest on a tool call). When no `AGENTS.md` exists on the
path and `fallbackManifest` is set, it SHALL emit the KB-generated routing
manifest instead.

#### Scenario: Disabled by default

- **WHEN** `directoryLevelAgents.enabled` is not set
- **THEN** the system SHALL NOT surface or inject directory-level AGENTS.md

#### Scenario: Pull the nearest AGENTS.md chain

- **WHEN** `directoryLevelAgents` is enabled and `kb agents <path>` runs
- **THEN** it SHALL return the applicable AGENTS.md chain from root to the
  nearest ancestor/descendant doc for that path

#### Scenario: Fallback manifest when no AGENTS.md

- **WHEN** a path has no applicable AGENTS.md and `fallbackManifest` is set
- **THEN** the system SHALL return the KB-generated routing manifest instead

### Requirement: Pluggable external doc sources

Configuration SHALL accept a `sources[]` list where each source declares a
`kind` of `filesystem`, `npm`, `git`, or `https`. A `SourceResolver` SHALL
resolve each source to a local directory before indexing, so the indexer always
operates on local directories. The system SHALL implement all four resolvers.
The legacy `roots[]` form SHALL be accepted as filesystem-source sugar. The KB
SHALL only read markdown from sources and SHALL NOT execute source code.

#### Scenario: Filesystem source

- **WHEN** a source `{kind:"filesystem", ref:"<dir>"}` is configured
- **THEN** that directory SHALL be indexed directly

#### Scenario: npm source

- **WHEN** a source `{kind:"npm", ref:"npm:<pkg>", subdir:"docs"}` is configured
- **THEN** the resolver SHALL locate the installed package directory and index
  its markdown under the given subdir (plus README)
- **AND** SHALL NOT execute the package's code

#### Scenario: git source with pin

- **WHEN** a source `{kind:"git", ref:"git:<repo>", pin:"<ref>"}` is configured
- **THEN** the resolver SHALL clone or pull into the source cache, checkout the
  pinned ref, and index its markdown

#### Scenario: https source

- **WHEN** a source `{kind:"https", ref:"https://..."}` is configured
- **THEN** the resolver SHALL fetch the file or tarball into the source cache and
  index its markdown

#### Scenario: remote source dedup and priority

- **WHEN** a remote source and a local source contain the same content
- **THEN** cross-source dedup and priority SHALL apply identically to the local
  multi-root case (one visible hit, duplicate in `aka_paths`)

### Requirement: Trust-on-first-use for remote sources

The system SHALL require trust confirmation before the first fetch of any remote
source (`npm`, `git`, `https`), and SHALL record granted trust keyed by a hash
of the source spec, mirroring the worktree-init trust store. Filesystem sources
SHALL NOT require trust.

#### Scenario: First remote fetch prompts for trust

- **WHEN** a remote source is indexed for the first time and is not yet trusted
- **THEN** the system SHALL require confirmation before fetching
- **AND** SHALL record trust so subsequent indexes do not re-prompt

#### Scenario: Filesystem source needs no trust

- **WHEN** a filesystem source is indexed
- **THEN** no trust prompt SHALL be required

### Requirement: Source pinning and refresh

Sources SHALL support an optional `pin` (git ref / npm version) for
reproducibility and a `refresh` policy of `on-index`, `manual`, or a TTL. A
`kb index --refresh` invocation SHALL re-resolve refreshable remote sources.

#### Scenario: Pinned source is reproducible

- **WHEN** a git source declares `pin`
- **THEN** repeated indexes SHALL resolve to that same ref until the pin changes

#### Scenario: Manual refresh

- **WHEN** a source declares `refresh:"manual"` and `kb index --refresh` runs
- **THEN** that source SHALL be re-pulled; without `--refresh` it SHALL use the
  cached copy

### Requirement: Pluggable storage backend via KbStore abstraction

The indexing, graph, search, and delivery layers SHALL access persistence only
through a `KbStore` interface, never via direct SQLite calls. The default
backend SHALL be `better-sqlite3` + FTS5. The interface SHALL be sufficient to
implement an alternative backend (e.g. Turso Database + Tantivy FTS) without
changing the markdown parser, chunker, graph extractor, CLI, or SKILL.

#### Scenario: Engine accessed only through KbStore

- **WHEN** the chunker, graph extractor, search formatter, CLI, or SKILL persist
  or query data
- **THEN** they SHALL call `KbStore` methods
- **AND** they SHALL NOT issue SQL or reference a specific SQLite binding directly

#### Scenario: Default backend is better-sqlite3 + FTS5

- **WHEN** no alternative backend is configured
- **THEN** the system SHALL use a `better-sqlite3` + FTS5 implementation of
  `KbStore`

#### Scenario: Alternative backend is swappable

- **WHEN** an alternative `KbStore` implementation (e.g. Turso + Tantivy FTS) is
  provided
- **THEN** it SHALL be usable without modifying the parser, chunker, graph
  extractor, CLI, or SKILL

### Requirement: Background reindex and DOX row enforcement (Phase 2)

The system SHALL provide a single isolated pi extension that subscribes to the
`tool_result` event and dispatches by edited file type — one hook, two jobs.
Job 1 (active whenever the extension loads): a `write`/`edit` modifying a `.md`
file triggers a debounced, hash-gated incremental reindex. Job 2 (opt-in,
default OFF via `doxEnforcement`): a `write`/`edit` modifying a non-markdown
source file SHALL cause the extension to locate the nearest `AGENTS.md` and, when
that file has no row for the edited path OR the row's tracked source-hash is
stale, emit a single bounded, deduplicated nudge naming the edited path and the
nearest `AGENTS.md` to update. Editing an `AGENTS.md` SHALL reindex it (Job 1)
and clear the staleness flags for the rows it touched. This extension SHALL NOT
be added to the dashboard bridge extension (`src/extension/bridge.ts`).

#### Scenario: Edit triggers reindex

- **WHEN** an agent edits a `.md` file via the `write` or `edit` tool in a
  session with the extension loaded
- **THEN** the index SHALL be updated for that file without a manual `kb index`
  invocation

#### Scenario: DOX enforcement disabled by default

- **WHEN** `doxEnforcement` is not set and a non-markdown source file is edited
- **THEN** the extension SHALL NOT emit any AGENTS.md row nudge

#### Scenario: Stale or missing row is nudged once

- **WHEN** `doxEnforcement` is enabled and a source file is edited whose nearest
  `AGENTS.md` has no row for it OR a row with a stale tracked source-hash
- **THEN** the extension SHALL emit one bounded nudge naming the edited path and
  the nearest `AGENTS.md` to update
- **AND** it SHALL NOT repeat that nudge until the row is updated

#### Scenario: Updating the AGENTS.md clears the flag

- **WHEN** the agent updates the nearest `AGENTS.md` row for the edited file
- **THEN** the staleness flag SHALL clear and no further nudge SHALL fire for
  that unchanged file

#### Scenario: Treeless project points at scaffolding

- **WHEN** `doxEnforcement` is enabled and a source file is edited in a project
  with no `AGENTS.md` on the path at all
- **THEN** the single nudge SHALL point the agent at `kb dox init` instead of
  naming a row to update

#### Scenario: Isolation from bridge

- **WHEN** the reindex extension is implemented
- **THEN** its code SHALL live in a standalone extension, separate from
  `src/extension/bridge.ts`

### Requirement: DOX tree scaffolding via `kb dox init`

The system SHALL provide an on-demand `kb dox init` command that scaffolds a
hierarchy of `AGENTS.md` files on a project that lacks one, using a deterministic
placement heuristic (a package-root `AGENTS.md` always; a deeper sub-area
`AGENTS.md` for a coherent concern past a documented-file threshold; a bounded
number of rows per file). It SHALL seed each row's path column and leave the
purpose column for the LLM to author, SHALL NOT overwrite an existing
`AGENTS.md`, and SHALL support `--dry-run` to print the planned tree without
writing.

#### Scenario: Treeless project scaffolds a tree

- **WHEN** `kb dox init` runs in a project with no `AGENTS.md`
- **THEN** it SHALL create one `AGENTS.md` per chosen sub-area per the placement
  heuristic
- **AND** each documented file SHALL appear as a row with its path filled and
  its purpose left for the LLM

#### Scenario: Idempotent rerun

- **WHEN** `kb dox init` runs again after a tree already exists
- **THEN** existing `AGENTS.md` files SHALL NOT be overwritten
- **AND** only missing files or rows SHALL be added

#### Scenario: Dry run writes nothing

- **WHEN** `kb dox init --dry-run` runs
- **THEN** the planned tree SHALL be printed
- **AND** no file SHALL be created or modified

### Requirement: DOX tree health-check via `kb dox lint`

The system SHALL provide an on-demand `kb dox lint` command that audits the DOX
`AGENTS.md` tree deterministically (no LLM extraction) and reports drift: stale
rows (a row whose tracked source-hash differs from the file on disk), orphan rows
(a row whose path no longer exists), missing rows (a documented-eligible source
file in an area with no row), missing companions (a file past the configured
size/LOC threshold lacking its `<file>.agent.md`), broken pointer-map links (a
root/area pointer whose target path does not resolve), and over-threshold areas
(an `AGENTS.md` whose row count exceeds the configured cap and should sub-split).

The command SHALL resolve each row's path **relative to the directory of the
`AGENTS.md` that declares the row** (per the DOX schema "path relative to that
`AGENTS.md`"), NOT relative to the project root. When the dir-relative target does
not exist, the command SHALL fall back to resolving the path **relative to the
project root** before classifying the row as an orphan (so a sub-directory
`AGENTS.md` — e.g. `docs/AGENTS.md` — may document a root-level config file that
lives at the project root); a row is an orphan only when the file exists at
neither location. The command SHALL treat a table row as a DOX file row **only
when it appears under a `# DOX —` heading**; rows in any other table (routing, QA,
prose) SHALL be ignored.

It SHALL support `--json` for machine consumption (CI gates) and SHALL exit
non-zero when issues are found. It SHALL support `--fix` that performs only the
deterministic subset — pruning orphan rows and inserting missing **path-only**
rows — and SHALL leave purpose authoring and prose to the LLM (the same
detect-don't-write rule as `kb dox init` and the Phase-2 hook). It SHALL NOT call
any LLM or embedding model.

#### Scenario: Row path resolves relative to its AGENTS.md

- **WHEN** `kb dox lint` audits a sub-directory `AGENTS.md` whose row
  `| \`api.ts\` |` names a file that exists in that same directory
- **THEN** the row SHALL NOT be reported as an orphan
- **AND** `kb dox lint --fix` SHALL NOT remove that row

#### Scenario: Root-level config documented in a sub-dir AGENTS.md

- **WHEN** `kb dox lint` audits `docs/AGENTS.md` whose row `| \`biome.json\` |`
  names a file that exists at the **project root** (not in `docs/`)
- **THEN** the row SHALL NOT be reported as an orphan (repo-root fallback)
- **AND** `kb dox lint --fix` SHALL NOT remove that row

#### Scenario: Non-DOX table rows are ignored

- **WHEN** `kb dox lint` audits an `AGENTS.md` containing a table under a
  non-`DOX —` heading (e.g. a routing table with `| \`Explore\` |`) or a glob
  cell (`| \`qa/packer/*.pkr.hcl\` |`)
- **THEN** those rows SHALL NOT be parsed as DOX file rows
- **AND** they SHALL NOT be reported as orphans

#### Scenario: Report drift

- **WHEN** `kb dox lint` runs over a project whose DOX tree has a stale row, an
  orphan row, and a missing row
- **THEN** it SHALL report each issue with its category, the AGENTS.md file, and
  the affected path
- **AND** it SHALL exit non-zero

#### Scenario: Clean tree passes

- **WHEN** `kb dox lint` runs over a DOX tree with no detected issues
- **THEN** it SHALL report no issues AND exit zero

#### Scenario: JSON output for CI

- **WHEN** `kb dox lint --json` runs
- **THEN** it SHALL emit the issue list as machine-readable JSON

#### Scenario: Deterministic fix only

- **WHEN** `kb dox lint --fix` runs on a tree with orphan rows and missing rows
- **THEN** it SHALL remove the orphan rows and insert missing rows with the path
  filled and the purpose left for the LLM
- **AND** it SHALL NOT author or alter any purpose text

#### Scenario: No LLM extraction

- **WHEN** `kb dox lint` runs
- **THEN** it SHALL NOT call any LLM or embedding model to derive its findings

### Requirement: kb index is atomic on failure

A `kb index` run SHALL NOT leave a committed database file at `dbPath` when the run fails
before completing successfully. A file present at `dbPath` after a successful `kb index`
SHALL hold that run's complete result, and a file at `dbPath` SHALL mean that some first index
completed successfully — every writer that creates the docs database creates it only through the
atomic first-index path — except as stated below.

The store is opened with `CREATE TABLE IF NOT EXISTS`, so merely opening it writes an empty
schema to disk. A run that had to create the database (no prior `dbPath`) SHALL build into a
temporary path (`<dbPath>.tmp-<pid>`) and install it onto `dbPath` only after the index
resolves — so a crash, OOM, or SIGKILL leaves only the temporary orphan and never a committed
`dbPath`. A create-then-`close()`+unlink()-on-failure variant SHALL NOT be used: its cleanup
does not run under uncatchable termination (OOM/SIGKILL), which would leave exactly the husk
this requirement eliminates. On a clean finalize the WAL SHALL be checkpointed and the temp
store closed before installing. Installing SHALL place the temp file at `dbPath` with an atomic
create-if-absent operation; when `dbPath` already exists (another process created it during the
build), installing SHALL copy the result into `dbPath` through the SQLite online backup API,
because replacing a database another process holds open lets that process's write-ahead log
overwrite the installed result. Exception: a run never removes a file it did not create, so when a
writer that does not honour the live-build marker created `dbPath` during the build and the run
then fails (the build throws, or the backup cannot complete within its bounded retry), the run
SHALL exit non-zero and `dbPath` SHALL remain that writer's database.

A run over an already-valid database SHALL index in place and leave that database valid and
queryable on failure (it may be partially updated by committed batches) — only a run that
itself created the file is responsible for removing it. A stale `<dbPath>.tmp-*` orphan from a
prior killed run SHALL be swept on the next index startup.

#### Scenario: Failed index leaves no artifact

- **WHEN** `kb index` is run and the index step throws before completion (missing source,
  interrupt, or error) on a checkout with no prior `dbPath`
- **THEN** the process SHALL exit non-zero
- **AND** there SHALL be no file at `dbPath` (no empty-schema husk)

#### Scenario: Failed incremental run preserves a valid prior index

- **WHEN** a valid populated index exists at `dbPath` and a subsequent `kb index` run fails
- **THEN** the prior index at `dbPath` SHALL remain valid and queryable (possibly partially
  updated by committed batches; a re-run completes it)

#### Scenario: Successful index commits the file

- **WHEN** `kb index` completes successfully over at least one non-empty source
- **THEN** a single SQLite file SHALL be present at `dbPath` with a non-zero chunk count

#### Scenario: Concurrent opener does not erase a successful first index

- **GIVEN** no `dbPath` exists and `kb index` starts a first index
- **WHEN** a writer that does not honour the live-build marker opens and writes `dbPath` while the build runs, and keeps it open
- **THEN** after `kb index` reports success, `dbPath` SHALL hold the reported file and chunk counts
- **AND** it SHALL keep them after that writer closes its connection

### Requirement: Missing source directory degrades, not aborts

`kb index` SHALL treat a *configured* source whose directory does not exist as a skip with a
warning, not a fatal error. A partial source set SHALL still produce a valid index over the
sources that do exist. A source supplied as an explicit `--source <dir>` argument that does
not exist SHALL still error (exit non-zero) — a missing explicit path is a user typo, not a
degrade case, and SHALL NOT silently yield an empty index.

#### Scenario: Explicit --source with a missing directory errors

- **WHEN** `kb index --source <dir>` is run and `<dir>` does not exist
- **THEN** the process SHALL exit non-zero
- **AND** there SHALL be no file left at `dbPath` (per the atomicity requirement)

#### Scenario: One missing source among several

- **WHEN** `kb index` runs with three configured sources and one source directory is absent
- **THEN** the two present sources SHALL be indexed
- **AND** a warning naming the missing source SHALL be emitted
- **AND** the process SHALL exit `0` with a non-zero chunk count

#### Scenario: All sources missing yields no husk

- **WHEN** every configured source directory is absent
- **THEN** the process SHALL exit non-zero
- **AND** there SHALL be no file left at `dbPath` (per the atomicity requirement)

### Requirement: Condensed default `kb_search` output with opt-in JSON

The `kb_search` native tool SHALL render results as a condensed, human/LLM-legible
text format by default, and SHALL accept a `format` parameter with values
`"condensed"` (default) and `"json"`. The `format` value SHALL be validated
against that allowlist; an unknown, malformed, or omitted value SHALL fall back
to `"condensed"` and SHALL NOT raise an error. The condensed format SHALL be
positional (no repeated field-name keys) and SHALL present a 1-based `rank`
ordinal in place of the raw BM25 score. The condensed format SHALL present the
**leaf heading** of a hit rather than its full heading-path breadcrumb, because
the breadcrumb is dominated by a prefix shared with sibling sections while the
leaf carries the discriminating text. The condensed format SHALL surface a
per-source suppressed-section count when source-level dedup has collapsed
further matching sections of that source. The `"json"` format SHALL return
compact (non-pretty-printed) JSON, SHALL retain the raw `score` field in
addition to `rank`, and SHALL retain the full `headingPath` so a caller can
address a section via `kb_get`. The condensed format SHALL surface the
`akaPaths` duplicate-count signal when present. The tool's own description SHALL
accurately describe the default output shape and SHALL state that `limit` bounds
distinct sources. The tool output format SHALL NOT be auto-parsed by any
consumer; `store.search()` remains the structured programmatic interface.

Any status line the tool prepends (for example an index-freshness notice, an
index-is-being-built notice, or a cancellation notice) SHALL precede the
entries, SHALL be a single line, and SHALL NOT alter the per-entry shape. In the
`"json"` format the hits SHALL remain a bare array with no wrapper object, and
any such status SHALL be emitted as a preceding line so the array is the final
line of the output, byte-identical to the array emitted without the status;
no consumer parses this output (per the rule above), and the status SHALL NOT be
carried only in the tool's structured details, which are a rendering channel
rather than a model-facing one.

#### Scenario: Condensed output by default

- **WHEN** `kb_search` is invoked without a `format` argument
- **THEN** the tool SHALL return condensed text: one entry per hit carrying
  `rank`, `path`, the hit's leaf heading, a `(+N dup)` marker when `akaPaths` is
  present, a suppressed-section marker when further sections of that source were
  collapsed, a parent-heading continuation when parent context exists, and a
  single-line bounded snippet
- **AND** the tool SHALL NOT emit the raw BM25 `score` in the condensed output
- **AND** the tool SHALL NOT emit the full heading-path breadcrumb in the
  condensed output

#### Scenario: Suppressed sections are reported per source

- **WHEN** source-level dedup has collapsed further matching sections of a
  returned source
- **THEN** that entry SHALL carry a marker naming how many further sections of
  that source matched
- **AND** an entry whose source matched exactly once SHALL carry no such marker

#### Scenario: One entry per source

- **WHEN** `kb_search` is invoked with `limit: N`
- **THEN** the condensed output SHALL contain at most `N` entries
- **AND** no two entries SHALL name the same `path`

#### Scenario: JSON output on request retains score and breadcrumb

- **WHEN** `kb_search` is invoked with `format: "json"`
- **THEN** the tool SHALL return compact JSON (no pretty-print indentation)
- **AND** each hit SHALL carry both `score` and `rank`
- **AND** each hit SHALL carry the full `headingPath`
- **AND** each hit SHALL carry the collapsed `parent` shape (`headingPath` only)
- **AND** each hit SHALL carry its suppressed-section count

#### Scenario: Unknown format falls back to condensed

- **WHEN** `kb_search` is invoked with a `format` value outside
  `{"condensed","json"}` (unknown string, wrong case, or null)
- **THEN** the tool SHALL render condensed output and SHALL NOT raise an error

#### Scenario: Empty query returns an explicit marker

- **WHEN** `kb_search` is invoked with an empty or whitespace-only `query`
- **THEN** the tool SHALL return an explicit empty indication (not an ambiguous
  blank string) consistently for the selected format

#### Scenario: Rank replaces raw score in condensed output

- **WHEN** the tool renders hits in condensed format
- **THEN** each entry SHALL carry a 1-based `rank` ordinal over the sorted results
- **AND** the negative unbounded BM25 `score` SHALL NOT appear in the condensed output

#### Scenario: Tool description matches the delivered shape

- **WHEN** the `kb_search` tool description is read
- **THEN** it SHALL describe the leaf-heading condensed shape, the
  suppressed-section marker, and that `limit` bounds distinct sources
- **AND** it SHALL NOT advise a query length that the ranking does not reward

#### Scenario: Freshness notice precedes condensed entries

- **WHEN** condensed output is rendered for a search whose index refresh did not
  complete
- **THEN** a single status line SHALL precede the entries
- **AND** each entry SHALL keep the shape it has without the notice

#### Scenario: JSON output stays a bare array

- **WHEN** `format: "json"` is rendered for a search whose index refresh did not
  complete
- **THEN** the hits SHALL remain an array with no wrapper object, emitted as the
  final line of the output
- **AND** the staleness indication SHALL appear as a line preceding that array
- **AND** that final line SHALL be byte-identical to the array emitted for the
  same hits without the staleness indication

#### Scenario: Cancelled search emits the marker and an empty array in JSON

- **WHEN** `format: "json"` is rendered for a search that was cancelled
- **THEN** the output SHALL be the cancellation line followed by an empty array
  as its final line

### Requirement: The `doc_type` lane trade-off SHALL be discoverable from the tool schema
`kb_search` SHALL describe its `doc_type` parameter in the tool schema and SHALL carry a prompt guideline stating which lane suits which question, because the correct value is query-dependent and measurably harmful when chosen wrongly.

#### Scenario: Parameter carries a description
- **WHEN** the `kb_search` tool schema is registered
- **THEN** the `doc_type` parameter SHALL carry a description naming the lane trade-off
- **AND** the description SHALL NOT recommend a single value unconditionally

#### Scenario: Guideline distinguishes the two lanes
- **WHEN** an agent reads the `kb_search` prompt guidelines
- **THEN** they SHALL state that a file or symbol lookup uses `doc_type` of `agents`
- **AND** they SHALL state that a conceptual or how-does-X query leaves `doc_type` unset

### Requirement: The reserved agents lane SHALL be able to contest rank 1
The lane interleave SHALL be able to place a reserved-lane candidate at the first result slot, not only earn share further down the page, so the per-file record can lead a file-lookup result set.

#### Scenario: Competitive agents candidate leads the page
- **WHEN** a query's best `agents` candidate is competitive with the best unrestricted candidate and the lane policy is enabled
- **THEN** the `agents` candidate MAY occupy result slot 1

#### Scenario: Lane policy is configurable
- **WHEN** the rank-1 lane policy is disabled in config
- **THEN** interleaving SHALL behave exactly as before the change

#### Scenario: An explicit doc_type still wins
- **WHEN** a caller passes an explicit `doc_type`
- **THEN** the reserved-lane policy SHALL NOT override that restriction

### Requirement: Lane changes SHALL be justified against both golden sets
A lane-composition default SHALL NOT be adopted on single-fixture evidence, because the two lanes trade off against each other.

#### Scenario: Both fixtures reported together
- **WHEN** a lane-composition default is proposed
- **THEN** source-intent and markdown-intent metrics SHALL both be recorded
- **AND** a gain in one lane paired with an unreported regression in the other SHALL NOT be accepted as evidence

### Requirement: DOX row recognition SHALL depend on the table, not on heading state
`kb dox lint` SHALL recognize a file row by the header of the table containing it, and SHALL NOT make recognition conditional on the document's heading structure, because a heading-state gate silently skips rows and reports the containing file as clean.

#### Scenario: Row under a subheading is scanned
- **WHEN** an `AGENTS.md` opens with a `# DOX` heading and its file table sits under a later `## Files` subheading
- **THEN** every row of that table SHALL be recognized as a file row

#### Scenario: File without a DOX heading is scanned
- **WHEN** an `AGENTS.md` contains a `| File | Purpose |` table but no `# DOX` heading
- **THEN** every row of that table SHALL be recognized as a file row

#### Scenario: Prose table is not scanned
- **WHEN** a table's header is not a file-row header and its cells contain backticked text
- **THEN** no row of that table SHALL be recognized as a file row
- **AND** no `orphan` finding SHALL be produced for those cells

#### Scenario: Every lint arm sees the same rows
- **WHEN** a row becomes recognizable under this requirement
- **THEN** the `stale`, `orphan`, `broken-ref` and `missing` arms SHALL all evaluate it

### Requirement: The md walk SHALL honour gitignore
`kb dox lint` SHALL exclude files ignored by git, including files ignored by a nested `.gitignore`, because a row cannot be authored for a file absent from a fresh clone. A file whose ancestor directory is ignored SHALL be excluded even when a `.gitignore` inside that directory negates it, matching git's rule that a file cannot be re-included once a parent directory is excluded.

#### Scenario: Vendored ignored file is not reported missing
- **WHEN** a markdown file is matched by a `.gitignore` rule in its own directory or any ancestor
- **THEN** `kb dox lint` SHALL NOT emit a `missing` finding for it

#### Scenario: Tracked file is still reported
- **WHEN** a markdown file is not ignored by git and has no row in any ancestor `AGENTS.md`
- **THEN** `kb dox lint` SHALL emit a `missing` finding for it

#### Scenario: Negation inside an ignored directory does not re-include
- **GIVEN** the root `.gitignore` contains `vendored/`
- **AND** `vendored/.gitignore` contains `!keep.md`
- **WHEN** `kb dox lint` runs
- **THEN** it SHALL NOT emit a `missing` finding for `vendored/keep.md` or `vendored/other.md`

### Requirement: Lint SHALL report its own scan coverage
`kb dox lint` SHALL report how many files and rows it scanned, so an empty finding list can be distinguished from an unread file.

#### Scenario: Coverage accompanies the findings
- **WHEN** `kb dox lint` completes
- **THEN** it SHALL report the number of `AGENTS.md` files scanned and the number of rows recognized

#### Scenario: A file-row table yielding no rows is a finding
- **WHEN** an `AGENTS.md` contains a file-row table from which zero rows are recognized
- **THEN** `kb dox lint` SHALL emit a finding naming that file

### Requirement: Section fetch resolves a path across every configured source
A section fetch by path (the `kb_get` tool and the `kb get` CLI) SHALL look for the path in every resolved source, not only the first. Both surfaces SHALL apply the same resolution rules. A path that matches in exactly one source SHALL return that source's section. A path that matches in no source SHALL return the not-found marker naming the requested path.

#### Scenario: Hit in a non-first source is fetchable
- **WHEN** the KB has sources A then B, `guide.md` is indexed only in B, and the agent calls `kb_get` with path `guide.md`
- **THEN** the tool SHALL return the first section of B's `guide.md`, not `(not found: guide.md)`

#### Scenario: Every kb_search path in a multi-source KB resolves
- **WHEN** a multi-source KB has no relative path indexed in more than one source, and the agent passes each path printed by `kb_search` to `kb_get`
- **THEN** every call SHALL return a section body and none SHALL return the not-found marker

#### Scenario: CLI and tool agree
- **WHEN** the same path is fetched via `kb get <path>` and via `kb_get`
- **THEN** both SHALL return the same section, the same collision list or the same not-found marker

#### Scenario: Unknown path still reports not found
- **WHEN** the path is indexed in no source
- **THEN** the result SHALL be `(not found: <path>)`

### Requirement: Section fetch accepts a source-qualified path
A fetch path MAY be qualified by a source. The qualifier is either the source's directory relative to the working directory (e.g. `.pi/docs/knowledge-base.md`) or the source id followed by `:` and the path. A qualified path SHALL resolve only within that source. When the literal reading and a qualified reading of the same argument both resolve to different sections, the fetch SHALL treat the argument as ambiguous.

#### Scenario: Directory-qualified path
- **WHEN** source `.pi/docs` indexes `knowledge-base.md` and the agent calls `kb_get` with `.pi/docs/knowledge-base.md`
- **THEN** the tool SHALL return that source's `knowledge-base.md` section

#### Scenario: Source-id-qualified path for a remote source
- **WHEN** a git source with id `git:https://github.com/o/r` indexes `README.md` and the agent calls `kb_get` with `git:https://github.com/o/r:README.md`
- **THEN** the tool SHALL return that source's `README.md` section

#### Scenario: Qualifier selects among colliding sources
- **WHEN** `README.md` is indexed in sources `docs` and `vendor` and the agent fetches `vendor/README.md`
- **THEN** the tool SHALL return the `vendor` source's section and no collision list

#### Scenario: Literal and qualified readings both resolve
- **WHEN** source `.` indexes `docs/a.md` and another source with directory `docs` indexes `a.md`, and the agent fetches `docs/a.md`
- **THEN** the fetch SHALL return the candidates `.:docs/a.md` and `docs:a.md` and no body

### Requirement: An ambiguous path returns candidates, never an arbitrary match
When an unqualified path is indexed in more than one source, a section fetch SHALL NOT return any section body. It SHALL return a list of candidates in the form `<source-id>:<path>`, each accepted unchanged by a follow-up fetch even when a source id itself contains `:`, and SHALL report `found: false` with the candidate count in its details.

#### Scenario: Same relative path in two sources
- **WHEN** `AGENTS.md` is indexed in sources `packages/a` and `packages/b` and the agent calls `kb_get` with `AGENTS.md`
- **THEN** the output SHALL name `packages/a:AGENTS.md` and `packages/b:AGENTS.md` as candidates and contain no section body

#### Scenario: Candidate round-trips
- **WHEN** the agent passes a listed candidate back to `kb_get`
- **THEN** the tool SHALL return that candidate's section

### Requirement: Section argument falls back to the last heading
A `section` argument SHALL first match a chunk's full heading path exactly. If nothing matches and the argument contains no ` > ` separator, it SHALL match chunks of that file whose last heading equals the argument. A single match SHALL return that section; several matches SHALL return their full heading paths as candidates and no body. When the path resolves to exactly one indexed file but no heading path or last heading matches, the fetch SHALL return a section-not-found marker that names the section and the path as the caller passed it, followed by the heading paths of the file's body sections in document order, each listed once and at most 50, with a count line for any further paths, and no body; when the file has no body sections the marker SHALL end `— no sections)` instead of listing any. The frontmatter title section SHALL NOT be listed. That marker SHALL differ from the path not-found marker, and the fetch SHALL report `found: false`.

#### Scenario: Exact heading path
- **WHEN** the agent calls `kb_get` with section `Guide > Setup > Files`
- **THEN** the tool SHALL return that exact section

#### Scenario: Unique last heading
- **WHEN** a file has exactly one section whose last heading is `Files` and the agent passes section `Files`
- **THEN** the tool SHALL return that section instead of not-found

#### Scenario: Ambiguous last heading
- **WHEN** a file has sections `A > Files` and `B > Files` and the agent passes section `Files`
- **THEN** the tool SHALL list both full heading paths and return no body

#### Scenario: Unknown section
- **WHEN** `guide.md` is indexed and no heading path or last heading of it matches the section `Guide > Nope`
- **THEN** the result SHALL be `(section not found: Guide > Nope in guide.md — sections:)` followed by one line per distinct body-section heading path of `guide.md` in document order
- **AND** the result SHALL NOT contain `(not found: guide.md)` or any section body
- **AND** the fetch SHALL report `found: false`

#### Scenario: Section list is capped
- **WHEN** an indexed file has 60 distinct body-section heading paths and the agent passes an unknown section
- **THEN** the marker SHALL list the first 50 heading paths in document order followed by `(+10 more sections)`
- **AND** with 51 paths the count line SHALL read `(+1 more section)`

#### Scenario: File without body sections
- **WHEN** an indexed file has frontmatter but no body sections and the agent passes an unknown section `Nope`
- **THEN** the result SHALL be `(section not found: Nope in <path> — no sections)`
- **AND** the fetch SHALL report `found: false`

#### Scenario: Listed heading path round-trips
- **WHEN** the agent passes any heading path listed by the section-not-found marker back to `kb_get` with the same path
- **THEN** the tool SHALL return a non-empty section body

#### Scenario: Unknown path still reports the path not-found marker
- **WHEN** the path is indexed in no source and a section is passed
- **THEN** the result SHALL be `(not found: <path>)` with no section list

#### Scenario: CLI and tool agree on an unknown section
- **WHEN** the same path and unknown section are fetched via `kb get <path> --section <s>` and via `kb_get`
- **THEN** both SHALL return the same section-not-found marker and the same heading-path list

### Requirement: Optional dense retrieval leg outside the indexer

The system SHALL permit an optional, config-gated, default-OFF dense retrieval leg whose vectors are produced by an explicit embed step separate from indexing. Indexing SHALL remain free of embedding-model calls. When the dense leg is disabled or unavailable, search SHALL run the lexical pipeline unchanged and SHALL NOT require any embedding dependency.

#### Scenario: Dense leg disabled
- **WHEN** no dense configuration is set
- **THEN** search SHALL NOT load an embedding model, open a vector store, or alter BM25 results

#### Scenario: Vectors persist behind their own interface
- **WHEN** the dense leg stores or queries vectors
- **THEN** it SHALL do so through a vector-store interface analogous to `KbStore`
- **AND** the parser, chunker, graph extractor, and lexical store SHALL remain unaware of vectors

#### Scenario: Indexing stays embedding-free
- **WHEN** `kb index` runs with the dense leg enabled
- **THEN** it SHALL NOT invoke any embedding model
