# markdown-knowledge-base — delta

## MODIFIED Requirements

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

