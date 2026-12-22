## MODIFIED Requirements

### Requirement: context_search searches docs by default and fuses named scopes with Reciprocal Rank Fusion
`context_search(query, scope?, limit?, format?, doc_type?, kind?)` SHALL:
- search each requested scope (default in this phase: `docs` only; `git` and `lessons` only when named);
- apply the scope's abstention floor;
- when more than one scope contributes, fuse the lists with Reciprocal Rank Fusion (`k = 60`), with ties going to `docs` and then to the lower within-scope rank, truncated to `limit` (default 10).

#### Scenario: Default call does not include lessons
- **WHEN** `context_search` is called without `scope` and `lessons.db` holds matching lessons
- **THEN** only `docs` results are returned

#### Scenario: Fusion across named scopes
- **WHEN** `scope` is `["docs", "lessons"]`, `docs` ranks A, B, and `lessons` ranks L1, L2
- **THEN** the order is A, L1, B, L2, each tagged with its scope

#### Scenario: Default call does not include git
- **WHEN** `context_search` is called without `scope` in a repository with an indexed git scope
- **THEN** no `git` hit is returned and the git provider is not called

#### Scenario: Warm latency
- **WHEN** 100 golden queries run over this repo's warm index with a populated, up-to-date `lessons.db` and `scope: ["docs", "lessons"]`, both scopes retrieved through the shared query worker with its worker already started
- **THEN** the p95 `context_search` latency on the nightly budget runner is below 400 ms
- **AND** the cold first-search time for `lessons.db` and the query worker's cold start time are reported in `measurements.md` (not budgeted)
