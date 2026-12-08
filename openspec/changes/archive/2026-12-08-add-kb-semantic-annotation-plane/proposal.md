# Add a Tier-2 LLM semantic-annotation plane to the knowledge base

> Scope note: the shipped Tier-1 knowledge graph is **deterministic and
> zero-LLM** — every KG requirement in `markdown-knowledge-base` states *"No LLM
> extraction SHALL be performed."* This change does **not** relax that. It adds a
> **separate, opt-in, write-time enrichment pass** whose only output is
> reviewable frontmatter. The indexer keeps building the graph deterministically
> from frontmatter; the LLM never runs inside it. Frontmatter is the contract
> between the two planes.

## Why

The Tier-1 graph derives edges from structure it can see for free: heading
nesting (`child_of`), `[[wikilinks]]` (`links_to`), markdown links
(`references`), and `frontmatter.tags` (`has_tag`). The `nodes.type` union
already declares an **`entity`** kind and `edges.rel` is a free-text column — but
nothing populates typed entities or typed relations today. The graph therefore
cannot answer questions that need *typed* joins/traversal:

- "Every doc that **`dependsOn`** component X" — `references` cannot say *why* one
  doc points at another.
- "Concepts **broader than** X, and the docs about them" — no SKOS concept graph.
- "All docs **authored by** person P across the repo" — no entity join.

The only way to populate that at scale, over prose that carries no structured
markup, is to *read the content* — which a deterministic parser cannot do. An LLM
can. The risk is that LLM extraction is noisy and non-deterministic, and the KB's
whole design DNA is "single SQLite file, no server, zero tokens, reproducible
reindex." So the LLM must be quarantined **upstream of the frontmatter**, never
inside the graph builder, and every model assertion must stay inert until a
human reviewer approves it (a git diff) before it becomes graph truth.

This change adds that quarantined plane, hosted inside the `kb` plugin
(`packages/kb`), open-world (the annotator may propose new vocabulary, which
lands in a review queue rather than the graph), with a provenance/regen protocol
that keeps machine-authored frontmatter separate from human intent and
idempotent across re-runs.

## What Changes

- **Two-plane split, frontmatter as contract.** A new **enrichment plane** (LLM,
  write-time, opt-in, batched, `@fast`) reads document body content, classifies
  it against an ontology, and writes a machine-managed `kb:` frontmatter block.
  The existing **indexing plane** (deterministic, zero-LLM) is extended to emit
  `entity` nodes and typed edges **from that block** — it still never calls an
  LLM.

- **New CLI surface in the kb plugin.**
  - `kb annotate [paths…]` — the enrichment pass. Hash-gated (only changed
    files), ontology-guided, writes/merges the `kb:` block with every model
    item `status: proposed`. Requires opt-in (`annotation.enabled`) AND
    per-file authorization (filesystem source, `annotation.paths`, not a
    lesson root); no-op otherwise (design §10 D7).
  - `kb annotate approve|reject <paths…> [--term <curie>]` — the human review
    step: flips staged items per file or per term (design §10 D5).
  - `kb ontology …` — manage the controlled vocabulary and the open-world review
    queue (`review`, `promote <curie>`, `reject <curie>`, `show`).

- **Ontology binding (schema.org core + SKOS subset).** A vendored static
  vocabulary subset ships in the package. A project ontology file
  (`.pi/dashboard/kb-ontology/ontology.json`) declares the allowed entity **types**
  and relation **predicates** (as CURIEs), plus an alias map for normalization.
  The annotator is *constrained* to this vocabulary; the deterministic validator
  enforces it. schema.org supplies concrete entity kinds (Person, Organization,
  SoftwareSourceCode…); SKOS supplies the topical concept graph
  (`skos:broader` / `skos:related`) that is the highest-value slice for a docs KB.

- **Every model assertion is staged; a human approves.** The annotator writes
  all items `status: proposed` (inert). Review status is separate from
  vocabulary eligibility: the indexer emits an item only when a human approved
  it AND its predicate, producer tier, domain/range and every CURIE are valid
  under the current ontology (truth table, design §10 D5).
- **Open-world vocabulary with a review queue (not silent growth).** Unknown
  types / predicates are mirrored to
  `.pi/dashboard/kb-ontology/review-queue.jsonl`. `kb ontology promote` adds a
  term and unblocks only the *vocabulary-blocked* class (approved items whose
  only failing check was that term) through a targeted, checkpointed reindex of
  the `(root, path)` files citing it; staged and rejected items stay as they
  are (design §10 D2).

- **Bounded `kb:` sub-parser.** A separate pure, total parser
  (`packages/kb/src/kb-block.ts`) gets the raw key-line RHS, the byte-capped
  subtree and its file line: block maps/lists and scalars, depth ≤ 4, no flow
  maps, never throws; an inline value, a duplicate key, or a schema error
  rejects the whole block with a file-line diagnostic (design §10 D1).

- **Order-independent entities; deterministic lesson edges.** Edges resolve
  endpoints by `(type, name)`; entity nodes are path-less and every kb-plane
  edge is owned per `(root, path)` declaring file (endpoints stored as typed
  keys, not rowids), so edits, deletions and root drops prune it and
  unreferenced entities are collected (design §10 D3). Tier-1a provenance edges
  are emitted only for filesystem sources inside the project tree, so a remote
  bundle cannot mint edges onto project entity nodes (design §10 D4).
  Authorized lesson files (`unify-context-manager` D4, under the lesson roots)
  anchor with `kb:anchoredTo` as `source: deterministic` graph truth under
  closed subject/object rules; `kb:about` stays the LLM-sourced concept edge
  (design §10 D4).

- **Provenance + regen protocol.** The `kb:` block carries
  `annotator {model, ontologyVersion, contentHash, annotatedAt}` and, per item,
  `status`, `confidence`, `source (llm|human|deterministic)`, `pinned?`.
  Re-annotation is hash-gated (unchanged body + unchanged ontologyVersion ⇒
  skip, no LLM call) and **merge-preserving**: `source: human`,
  `source: deterministic` and `pinned: true` items survive verbatim, review
  decisions survive by item identity; only unreviewed machine items are
  replaced. Human edits are never clobbered.

- **Determinism guardrails.** Indexer stays zero-LLM (unchanged invariant). The
  annotator runs at temperature 0 against a fixed structured-output schema,
  constrained by the ontology whitelist, hash-gated for idempotence, and gated by
  human review. Three independent leashes on hallucination: vocabulary
  whitelist → human approval → emission-time revalidation (vocab, tier,
  domain/range).

- **OKF v0.1 conformance + interop.** An explicit, non-clobbering conversion
  (`kb annotate --okf`) writes an absent top-level `type` from the file's
  approved primary entity — never `tags`, `timestamp` or other human keys —
  and carries the typed graph under a `kb:` extension key OKF permits. KB
  docs thus form a valid OKF bundle readable by third-party OKF tooling (e.g.
  Google's static graph visualizer); conversely kb consumes external OKF bundles
  as an ordinary markdown source, recognizing the `index.md`/`log.md` reserved
  files. OKF is a strict base; our typed predicates + ontology are the extension
  superset. See design §9. (Grounded in `GoogleCloudPlatform/knowledge-catalog/okf/SPEC.md`.)

- **Search consumes typed edges.** `kb neighbors` already takes `--rel`, limited
  to `child_of|links_to|references|has_tag` (`packages/kb/src/cli.ts:341`); it
  widens to CURIE predicates, and `kb backlinks` (no filter today,
  `sqlite-store.ts:816`) gains the same optional `--rel <curie>`, so callers can
  traverse a specific predicate (`dependsOn`, `skos:broader`). The change is
  CLI/store traversal only: `kb_search`, `kb_get`, `SearchOpts` and graph
  expansion are unchanged; reserved `kb:cites` rows are filtered before
  recursion and in backlinks (design §10 D6).

## Discipline Skills

- **security-hardening** — the annotator ingests untrusted document content and
  emits data that becomes graph truth; opt-in + per-file authorization for
  model egress and edits, human-only approval, lesson-root authorization for
  deterministic items, and emission-time revalidation are the security
  boundary.
- **doubt-driven-review** — the two-plane invariant boundary (LLM upstream of
  frontmatter, never in the indexer) and the regen/merge protocol are
  irreversible-ish design commitments; stress-test them before they stand.
- **observability-instrumentation** — annotation runs (files touched, tokens,
  proposed-vs-approved counts, skip-on-hash) need to be visible to justify cost
  and catch drift.
- **performance-optimization** — batched fan-out over potentially hundreds of
  files on a budget; hash-gating and changed-files-only scoping are the perf
  contract.

## Capabilities

### New Capabilities
- `kb-semantic-annotation` — the enrichment plane, ontology binding, open-world
  review queue, provenance/regen protocol, and the typed-entity/typed-edge graph
  emission the indexer performs from the `kb:` block.

### Modified Capabilities
- `markdown-knowledge-base` — the Tier-1 graph requirement is clarified (not
  relaxed): "No LLM extraction in the indexer" is retained and scoped; typed
  `entity` nodes and typed edges are added to the graph model, sourced
  deterministically from the machine-managed `kb:` frontmatter block for items
  whose effective state is emitted; endpoints are typed, entity nodes
  path-less, every kb-plane edge decl-owned (design §10 D3, D5).
- `kb-indexing-pipeline` — "Chunk and Tier-1 graph extraction" no longer limits
  the frontmatter graph emit to `tags → has_tag`: the `kb:` block feeds the graph
  (never meta chunks or properties), and a file's owned rows include its
  `graph_decls` rows; "Orphan removal for deleted files" deletes them and sweeps
  unreferenced entity nodes; "Engine fingerprint covers only row-producing
  sources" names the `kb:` sub-parser, ontology loading and kb-plane emission
  as row-producing. ADDED: the shared selected-file replace routine, the
  ontology snapshot + promotion checkpoint (design §10 D2), and the in-place
  schema upgrade (D7).
- `kb-fts5-search-store` — "Graph neighbors and backlinks" gains a relation
  filter on backlinks and hides reserved `kb:cites` rows (before recursion and
  in backlinks) unless asked for; search and fetch are unchanged.

## Impact

- **New**: `packages/kb/src/annotator.ts`, `packages/kb/src/ontology.ts`,
  `packages/kb/src/kb-emit.ts` (effective state + emission),
  `packages/kb/src/kb-block.ts` (the `kb:` sub-parser, D1),
  vendored `packages/kb/ontology/{schema-core,skos}.json`, a `kb-annotate` SKILL
  under `packages/kb/skill/`, config schema additions
  (`annotation`, `ontology` blocks in `knowledge_base.json`, both in
  `NESTED_KEYS` for field-level layering, design §10 D7).
- **Modified**: `indexer.ts` (extract `indexOneFile`, add `reindexSelected`;
  emit `entity` nodes + typed edges from `kb:` per the effective-state table),
  `config.ts` (ontology snapshot in `loadConfig`, its hash in
  `indexOptionsHash`), `index-gate.ts` (gate carries the ontology hash), `types.ts` (widen `GraphNode.type` usage + `GraphEdge.rel` to
  CURIE predicates; add annotation types), `cli.ts` (`annotate`, `ontology`
  subcommands, CURIE values for `neighbors --rel`, `backlinks --rel`),
  `frontmatter.ts` (forward the `kb:` key-line RHS, the byte-capped subtree
  and its file line that `parseFrontmatter` consumes and discards today,
  `frontmatter.ts:94`, to `kb-block.ts`; its own YAML-subset grammar stays
  unchanged; `chunker.ts:76` calls it),
  `sqlite-store.ts` (typed `addEdge` endpoints; new owned table `graph_decls`
  for every kb-plane edge, D3 — a DDL change: `SCHEMA_VERSION` 4 → 5;
  `deleteByPath` restricts its name-keyed edge delete to built-in rels;
  `neighbors`/`backlinks` rel filter + `kb:cites` exclusion), `kb ontology
  promote` (checkpointed targeted reindex, D2).
- **Engine fingerprint**: `indexer.ts` and `frontmatter.ts` are in
  `ROW_PRODUCING_FILES` (`packages/kb/bin/lib/engine-fingerprint.mjs:70`,
  change `throttle-kb-reindex`), so this change bumps `rowsHash` once and every
  db re-chunks on upgrade. The new modules the indexer imports (`kb-block.ts`,
  `ontology.ts`) join `ROW_PRODUCING_FILES` in the same commit, so the closure
  guard (`packages/kb/src/__tests__/engine-row-closure.test.ts`) stays green and
  `rowsHash` bumps once. The `graph_decls` DDL bumps `SCHEMA_VERSION` in the same
  release: `init()` adds the table in place and the first gated pass forces
  each source once (no rebuild on open). Rollback: stop the dashboard and pi
  sessions, delete the db and its `-wal`/`-shm`/`.tmp-*` sidecars, reindex
  with the previous engine; ontology and frontmatter files are untouched
  (design §10 D7).
- **Unchanged invariant**: the indexer performs no LLM/embedding calls. The
  Phase-2 reindex extension and `kb dox` tooling are untouched.
- **Opt-in**: with `annotation.enabled` unset, `kb annotate` makes no model call
  and writes nothing. For files without a `kb:` key the built-in rows (chunks,
  properties, `child_of`/`links_to`/`references`/`has_tag`) are unchanged; the
  deterministic Tier-1a and `kb:type` rows are additive (design §10 D5).
