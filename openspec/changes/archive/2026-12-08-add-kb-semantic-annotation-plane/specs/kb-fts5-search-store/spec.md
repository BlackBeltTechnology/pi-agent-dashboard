# kb-fts5-search-store — delta

## MODIFIED Requirements

### Requirement: Graph neighbors and backlinks
The store SHALL expose graph traversal from a named node and reverse lookup of nodes linking to it, and SHALL expose chunk retrieval by path that never silently discards matching sections. A node argument SHALL resolve to the node with exactly that name; when no node has that exact name and the argument contains no `#`, it SHALL resolve to every heading node whose heading path equals the argument exactly (no pattern matching), across files. Traversal and reverse lookup SHALL start from the whole resolved set and SHALL exclude every node of that set from the result. Both traversal and reverse lookup SHALL accept an optional relation filter (a built-in relation or a CURIE predicate). Reserved inert `kb:cites` rows SHALL be excluded inside the traversal's recursive step and from reverse lookup unless the relation filter is exactly `kb:cites`. Search and chunk fetch options and results SHALL be unaffected by these rows.

#### Scenario: Neighbors within depth
- **WHEN** the caller requests neighbors of a node with a depth
- **THEN** nodes reachable within that depth are returned, excluding the origin node

#### Scenario: Neighbors filtered by relation
- **WHEN** a relation type is supplied
- **THEN** traversal follows only edges of that relation

#### Scenario: Backlinks
- **WHEN** the caller requests backlinks for a node
- **THEN** the distinct nodes with an edge pointing at it are returned, excluding `kb:cites` rows

#### Scenario: Backlinks filtered by relation
- **WHEN** the caller requests backlinks for a node with relation `kb:dependsOn`
- **THEN** only nodes with a `kb:dependsOn` edge pointing at it are returned

#### Scenario: Traversal does not pass through citation rows
- **GIVEN** `a.md` cites the vocabulary node `kb:dependsOn`, and `b.md` also cites it
- **WHEN** the caller requests neighbors of `a.md` with depth 3 and no relation filter
- **THEN** neither the `kb:dependsOn` vocabulary node nor `b.md` is returned through it

#### Scenario: Self-edge does not return the origin
- **GIVEN** an emitted relation `skos:Concept/x` `skos:related` `skos:Concept/x`
- **WHEN** the caller requests neighbors and backlinks of `skos:Concept/x`
- **THEN** `skos:Concept/x` is not in either result

#### Scenario: Search and fetch are unchanged
- **GIVEN** an index holding `kb:cites` rows and typed edges
- **WHEN** `kb_search` and `kb_get` run (including a `kb_get` for a missing section)
- **THEN** the search options posted to the query worker are structured-cloneable with the same key set as before this change, and results and fetch markers (including `section-missing`) equal those of the same index without `kb:` blocks

#### Scenario: Citation rows are hidden unless asked for

- **GIVEN** `a.md` carries a `kb:` relation whose predicate is `schema:isPartOf`, still proposed
- **WHEN** the caller requests backlinks of `schema:isPartOf` without a relation filter, and then with relation `kb:cites`
- **THEN** the first call returns no node and the second returns `a.md`

#### Scenario: File-qualified heading resolves to one file
- **GIVEN** `a.md` and `b.md` both contain a heading `Why`
- **WHEN** the caller requests neighbors of `a.md#Why`
- **THEN** only traversal from `a.md`'s heading is returned

#### Scenario: Bare heading path resolves across files
- **GIVEN** `a.md` and `b.md` both contain a heading `Why`
- **WHEN** the caller requests neighbors of `Why`
- **THEN** traversal starts from both files' `Why` headings and the origin nodes are excluded from the result

#### Scenario: Chunk fetch by path and section
- **WHEN** the caller requests a chunk by path and heading path
- **THEN** the chunk matching that heading path within that file is returned

#### Scenario: Chunk fetch by path alone reports suppressed sections
- **WHEN** the caller requests a chunk by path without a heading path and the file has more than one chunk
- **THEN** the response SHALL indicate that further sections exist and how many
- **AND** the caller SHALL NOT receive an arbitrary single section with no indication that others were omitted
