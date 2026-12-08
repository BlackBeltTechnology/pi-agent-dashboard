# Tasks

## 1. Ontology binding (deterministic, no LLM)

- [x] 1.1 Vendor MINIMAL corpus-grounded subsets (design §8): `schema-core.json`
      = **only** `schema:SoftwareSourceCode` + `schema:Person`; `skos.json` =
      `Concept` + `broader`/`narrower`/`related`. Seed the default
      `ontology.json` exactly as design §8.3: `kb:` types incl. the 7
      deterministic event types, list-valued domain/range with `file`, no
      `part of` alias.
- [x] 1.2 `ontology.ts`: load project `ontology.json`, merge vendored imports,
      expose `isKnownType`, `isKnownPredicate`, `tiersOf(curie)`,
      `normalize(alias)`, and `snapshot() → {terms, hash}` (sha256 of canonical
      merged JSON). → verify: unit tests for membership, alias normalization,
      hash change on a vendored-term change; task 8.21.
- [x] 1.3 Review-queue store: append-dedup unknown CURIEs from non-rejected
      items to `review-queue.jsonl`; `kb ontology review|show` with
      blocked/staged counts. → verify: task 8.77.
- [x] 1.4 Tier-1a extractors in the indexer (design §8.1, §10 D4), each declared
      by one file: `See change: <id>` → `change:<id>`; repo-relative
      `packages/<pkg>/` → `kb:Package/<pkg>`; `kb:realizes` from each
      `proposal.md` capability list and each `changes/<id>/specs/<cap>/spec.md`
      path, archive date prefix stripped. Emit only for files from a filesystem
      source inside the project tree; git/npm/https and out-of-tree files yield
      none. → verify: tasks 8.46–8.48, 8.56, 8.83.
- [x] 1.5 `kb ontology promote|reject` (design §10 D2): existing-store-only writable open (no
      create/first-index); no db ⇒ CAS write + dequeue; store behind engine ⇒
      ontology + dequeue only; else checkpoint (`kb_meta['ontology:promote']`)
      + CAS ontology write in one `BEGIN IMMEDIATE`, `reindexSelected` per
      root, final txn restamps gates, clears checkpoint, dequeues, prints.
      `reject`: stop-list + version + gate restamp, no reindex. → verify: tasks
      8.9–8.11, 8.27, 8.32, 8.35, 8.39, 8.76, 8.79–8.81.
- [x] 1.6 Seed the deterministic lesson tier (design §10 D4); `kb:about` stays
      `llm` only. → verify: task 8.21.

## 2. Provenance, parsing, merge (deterministic core, TDD-first)

- [x] 2.1 Types: `KbAnnotationBlock`, `KbEntity` (`primary?`), `KbRelation`
      (`subject?`), `status`/`confidence`/`source: llm|human|deterministic`/
      `pinned`, `KbBlockErrorCode` in `types.ts`. `GraphEdge` gains
      `srcType`/`dstType`; widen `rel` to CURIE strings.
- [x] 2.2 `kb-block.ts` `parseKbBlock({rhs, lines, firstLine, oversize})`
      (design §10 D1): grammar, quoting, bounds, typed codes, file-line
      `line`, whole-block rejection, never throws. `frontmatter.ts` `kb`
      branch collects RHS + subtree (UTF-8 byte cap 65,536, `oversize`) + key
      file line; detects a second top-level `kb:`; exposes `kbBlock`; keeps
      `"kb" in fm === false`. Add `src/kb-block.ts`, `src/ontology.ts`,
      `src/kb-emit.ts` to `ROW_PRODUCING_FILES` in the same commit. → verify:
      tasks 8.1–8.7, 8.58–8.60, 8.78.
- [x] 2.3 Merge (pure, no LLM, design §4): keep human/deterministic/pinned
      verbatim; keep rejected llm items; keep `approved` for a re-emitted
      identity; every other candidate `proposed`. → verify: tasks 8.64, 8.65.
- [x] 2.4 Hash-gate: skip when `contentHash` matches body sha256 AND
      `ontologyVersion` unchanged. → verify: second annotate over unchanged
      file makes zero model calls (injected spy).
- [x] 2.5 Block writer: replace only the `kb:` subtree lines (insert before the
      closing fence when absent), block style only, preserve every other byte
      and the file's line endings; output round-trips through `parseKbBlock`.
      → verify: task 8.66.

## 3. Enrichment plane — the annotator (the only LLM caller)

- [x] 3.1 `annotator.ts`: `kb annotate [paths…]` with opt-in + per-file
      authorization (design §10 D7: filesystem source, project tree,
      `annotation.paths`, not a lesson root); report `skipped <n> unauthorized
      file(s)`; changed files by default, `--force` for all; never invoked by
      indexing/background jobs. → verify: tasks 8.49, 8.73, 8.74.
- [x] 3.2 Model port (mirror `migrate-runner.ts`): candidates arrive through an
      injected port that the `kb-annotate` SKILL supplies via `@fast`
      subagents; temperature 0; fixed structured-output schema; ontology
      whitelist in the prompt; kb imports neither Roles nor Subagents; no port
      ⇒ exit 2 `kb annotate: no model configured`. → verify: task 8.75; prompt
      contains the whitelist.
- [x] 3.3 Validator between model and disk: normalize aliases, drop
      unparsable ids / below `minConfidence`; write EVERY item `proposed`;
      mirror unknown vocab to the queue. Never approves. → verify: tasks 8.24,
      8.77.
- [x] 3.4 `kb annotate approve|reject <paths…> [--term <curie>]` (design §10
      D5): flip only `proposed` llm items, per file or per term, within the
      authorized set; frontmatter edit via 2.5. The annotator and SKILL never
      call it. → verify: tasks 8.25, 8.26.
- [x] 3.5 `kb annotate --okf` (design §9.4): write top-level `type` only when
      absent, from the single emitted `primary: true` entity; never write any
      other top-level key. → verify: tasks 8.61–8.63.

## 4. Indexing plane — emit typed graph (STILL zero-LLM)

- [x] 4.1 `kb-emit.ts`: effective-state function (design §10 D5 truth table:
      review status × reserved × id grammar × tier × domain/range × lesson
      authorization × vocab; a `source: human` item uses llm-tier predicates
      only) over the pass's frozen snapshot; diagnostics
      `kb index: rejected kb: item in <path>:<line>: <reason>`. Emit typed
      edges, `kb:mentions` for emitted entities, `kb:type` for top-level
      `type`. → verify: tasks 8.28–8.31, 8.44, 8.50, 8.85.
- [x] 4.1a `kb:cites` rows for every item of any status: predicate, entity
      type and each entity-id endpoint type; each with a `graph_decls` row.
      → verify: tasks 8.8, 8.76.
- [x] 4.1b Typed endpoints + declaration ownership (design §10 D3): `addEdge`
      resolves `(type, name)` (built-in callers and `replaceItem` pass types);
      new table `graph_decls(root,path,src_type,src_name,dst_type,dst_name,rel)`
      (typed keys, not rowids) + indexes; every kb-plane
      edge gets a decl row; `deleteByPath` deletes decls then decl-less
      kb-plane edges and restricts its name-keyed outbound delete to built-in
      rels; `SCHEMA_VERSION` 4 → 5 + DDL golden. → verify: tasks 8.12–8.16,
      8.40–8.43, 8.45, 8.84.
- [x] 4.1c Authorized deterministic lesson edges (design §10 D4): realpath
      under a lesson root, filesystem source, `type: kb:Lesson`; closed
      subject/object rules; `kb:identifiedAs` from `id`; global lessons refuse
      `path:`/`symbol:`. → verify: tasks 8.17–8.20, 8.51–8.57.
- [x] 4.1d Extract `indexOneFile` from `indexSource` and add
      `reindexSelected(store, src, rels, opts)` (design §10 D2): same source
      resolution, trust, gitignore, filters, `reconcileChunkMap`, `BEGIN
      IMMEDIATE` batches, sweep; skip bypassed for targets only; no
      enumeration, no pruning of other paths; honours `IndexOptions.signal` and
      `onProgress` like `indexSource`. → verify: tasks 8.33–8.35, 8.86.
- [x] 4.1e Frozen ontology snapshot (design §10 D2): `loadConfig` attaches
      `cfg.ontology`; `indexOptionsFromConfig` forwards it; its hash joins
      `indexOptionsHash` / `IndexGateConfig`; every docs writer checks
      `ontology:promote` at pass start and per batch (resume / abort / clear).
      → verify: tasks 8.36–8.38, 8.80.
- [x] 4.2 Built-in-row invariant: annotator disabled / no `kb:` block ⇒
      built-in rows identical to today (Tier-1a and `kb:type` rows additive).
      → verify: task 8.6; existing kb graph tests pass unchanged.
- [x] 4.3 `neighbors|backlinks` rel filter (built-in or CURIE; CLI exit 2
      otherwise); `kb:cites` excluded inside the recursive step and in
      backlinks unless `--rel kb:cites`; origin excluded incl. self-edges; no
      `SearchOpts`/`kb_search`/`kb_get` change. → verify: tasks 8.23,
      8.68–8.71.

## 4b. OKF conformance + interop (design §9)

- [x] 4b.1 Producer: covered by 3.5 (non-clobbering `type` only).
- [x] 4b.2 Consumer: top-level `type` → `kb:type` edge to `t(v)` (CURIE or
      `okf:`+percent-encoding); recognize `index.md` + `log.md`; tolerate
      broken links. → verify: task 8.50; index a small OKF fixture bundle with
      a dangling link, no error.
- [x] 4b.3 `kb okf lint`: parseable frontmatter + non-empty `type`;
      reserved-file shape; pinned to OKF v0.1. → verify: task 8.63; fails
      (exit non-zero) on a `type`-less doc.

## 5. Config, SKILL, docs, migration

- [x] 5.1 Config: `annotation { enabled, model, paths, minConfidence,
      batchSize }`, `ontology { path, imports }`; add both to `NESTED_KEYS`;
      validate in `validateConfig`; defaults `enabled:false`, `paths:[]`.
      → verify: task 8.72.
- [x] 5.2 `kb-annotate` SKILL under `packages/kb/skill/`: supplies the model
      port via `@fast`; procedure `kb annotate` → hand the diff to the user for
      `kb annotate approve` → `kb ontology promote` → `kb index`; never runs
      `approve` itself.
- [x] 5.3 DOX rows for new files (`annotator.ts`, `ontology.ts`,
      `kb-block.ts`, `kb-emit.ts`, vendored JSON) in `packages/kb/src/AGENTS.md`
      / `packages/kb/AGENTS.md`; delegate any `docs/` prose per the
      caveman-style rule.
- [x] 5.4 Upgrade/downgrade note (design §10 D7) in the kb package docs:
      stop background writers before upgrade; downgrade = drain readers and
      writers, delete db + `-wal`/`-shm`/`.tmp-*`, reindex with the old engine;
      ship the removal helper used by task 8.67.

## 6. Discipline checkpoints

- [x] 6.1 `security-hardening` pass on opt-in + per-file authorization,
      human-only approval, lesson-root authorization and emission-time
      revalidation (untrusted content → graph truth).
- [x] 6.2 `doubt-driven-review` on the two-plane boundary, the effective-state
      table, the promotion checkpoint and the migration before they stand.
- [x] 6.3 `observability-instrumentation`: annotate run summary (files
      touched, skipped-on-hash, skipped-unauthorized, staged vs approved vs
      blocked counts, model calls/tokens); promote prints re-indexed counts.

## 7. Validate

- [x] 7.1 `openspec validate add-kb-semantic-annotation-plane --strict` passes.
- [x] 7.2 End-to-end on a fixture doc set: annotate → approve → promote →
      index → `kb neighbors --rel skos:broader` returns expected concept hops.
- [x] 7.3 Regression: full `npm test` green; kb graph determinism tests unchanged.
      (2026-12-08, ship-it: on this host every remaining failure is a load-sensitive timing test that also fails
      on a clean `origin/develop` worktree or passes in isolation; graph determinism tests pass. Ticked by the
      user's decision; the PR's CI on clean runners is the full-suite gate.)
- [x] 7.4 OKF interop round-trip: annotate `--okf` a fixture → `kb okf lint`
      passes → the bundle opens in an OKF-conformant consumer (the reference
      static visualizer) with the `kb:` extension ignored, no error.

## 8. Tests folded from test-plan.md (L1 — vitest, `packages/kb/src/__tests__/` unless noted)

All rows are `automated`. Harness exemplars are existing sibling tests.

- [x] 8.1 Valid nested block: input with `annotator` map + 2 block-map relations, `firstLine 4` · `parseKbBlock(input)` · `ok:true`, fields as written. See `frontmatter.test.ts`. (test-plan #E1)
- [x] 8.2 Depth bound: block at depth 4 and at depth 5 · `parseKbBlock` each · 4 parses, 5 → `code:"depth"`. See `frontmatter.test.ts`. (test-plan #E2)
- [x] 8.3 List/size bounds: 500 vs 501 items; 65,536 vs 65,537 bytes · `parseKbBlock` each · lower values parse, upper → `list-size` / `byte-size`. See `frontmatter.test.ts`. (test-plan #E3)
- [x] 8.4 Flow collections/tabs: flow-map item; `[a, b]`; tab-indented line; `firstLine 4` · `parseKbBlock` each · codes `flow-collection`/`flow-collection`/`tab-indentation`, `line` a file line. See `frontmatter.test.ts`. (test-plan #E4)
- [x] 8.5 Invalid block ignored, file indexed: `x.md` with `tags: [transport]`, `kb:` on line 4, flow map on line 7 · `kb index` on a tmp tree · no typed edge, no `kb:cites`, `has_tag` present, stderr `kb index: ignored kb: block in x.md:7: flow-collection`. See `frontmatter-indexing.test.ts`. (test-plan #E5)
- [x] 8.6 No-`kb:` files keep built-in rows: 5 fixtures without `kb:`, pre-change golden · `parseFrontmatter` + `kb index` · `fm`, chunks, properties, `child_of`/`links_to`/`references`/`has_tag` equal golden; E8 passes. See `frontmatter.test.ts`. (test-plan #E6)
- [x] 8.7 Row-producing classification: `ROW_PRODUCING_FILES` after change · closure S12 + presence check · contains `src/kb-block.ts`, `src/ontology.ts`, `src/kb-emit.ts`; guard green, no non-row exception; editing each changes `rowsHash`. See `engine-row-closure.test.ts` + `engine-fingerprint.test.ts`. (test-plan #E7)
- [x] 8.8 Inert `kb:cites`: `a.md` with approved `kb:dependsOn`, proposed `schema:isPartOf`, rejected `kb:extends` · index, `neighbors a.md`, `--rel kb:cites` · 3 cites rows each with a `graph_decls` row, typed edge only for dependsOn, default hides cites, `--rel kb:cites` returns 3 vocabulary nodes. See `kb.test.ts` ("graph: child_of neighbors"). (test-plan #E8)
- [x] 8.9 Targeted promote: `a.md`,`b.md` with approved `schema:isPartOf`, `c.md` none, model spy · `kb ontology promote schema:isPartOf` · prints `re-indexed 2 file(s)`, edges from a/b, `c.md` rowids/`files`/properties/graph unchanged, graph equals first index, spy 0, version bumped, queue entry gone, no checkpoint. See `index-integrity-graph.test.ts` (E13, `graphOf`). (test-plan #E9)
- [x] 8.10 Promote without db: `ontology.json` + queued term, no db · `kb ontology promote schema:isPartOf` · term added, version bumped, queue entry gone, no db or `.tmp-*` created. See `open-existing.test.ts`. (test-plan #E10)
- [x] 8.11 Reject re-indexes nothing: tree as 8.9 · `kb ontology reject schema:isPartOf` · stop-list entry, rowids/`files` unchanged, no new typed edge. See `index-integrity-graph.test.ts`. (test-plan #E11)
- [x] 8.12 First citer deleted: `a.md` then `b.md` cite `skos:Concept/reconnection` · delete `a.md`, reindex · node present with `path` NULL, `b.md` edge present, graph equals first index of `{b.md}`. See `index-integrity-graph.test.ts` (E13). (test-plan #E12)
- [x] 8.13 Last citer deleted: only `b.md` cites the concept · delete `b.md`, reindex · node gone. See `index-integrity-graph.test.ts`. (test-plan #E13)
- [x] 8.14 Shared entity→entity edge: `a.md`,`b.md` both declare `skos:broader` reconnection→transport · delete `a.md`+reindex, then `b.md`+reindex · edge + 1 decl after step 1; edge, both nodes, all decls gone after step 2. See `index-integrity-graph.test.ts`. (test-plan #E14)
- [x] 8.15 Processing-order permutations: 3 files (overlapping entities, shared entity→entity and entity→file relations), order-recording store wrapper · per order: fresh db, one file per incremental pass · recorded order equals the permutation; typed node/edge sets identical across 6 and equal first index. See `index-integrity-graph.test.ts` (`graphOf`). (test-plan #E15)
- [x] 8.16 First gated pass over existing store: db at `SCHEMA_VERSION` 4 · open; pass 1; pass 2 · open adds `graph_decls`, no rowid change; pass 1 forces all, equals first index, gate `5:`; pass 2 `changed: 0`; DDL golden has `graph_decls`. See `index-integrity-gate.test.ts`. (test-plan #E16)
- [x] 8.17 Lesson anchor: `<proj>/.pi/lessons/l1.md` `type: kb:Lesson`, `kb:anchoredTo` → `path:packages/kb/src/indexer.ts`, deterministic, `proposed`, model spy · `kb index` · edge to `(entity, path:…)` with `path` NULL, queue unchanged, spy 0. See `frontmatter-indexing.test.ts`. (test-plan #E17)
- [x] 8.18 Symbol anchor: `kb:anchoredTo` → `symbol:packages/kb/src/frontmatter.ts#parseFrontmatter` · `kb index` · edge to that path-less entity. See `frontmatter-indexing.test.ts`. (test-plan #E18)
- [x] 8.19 `kb:about` not deterministic: authorized lesson `kb:about` → `skos:Concept/transport`, deterministic · `kb index` · no edge, stderr `tier deterministic not allowed for kb:about`. See `frontmatter-indexing.test.ts`. (test-plan #E19)
- [x] 8.20 Rejected deterministic: authorized `kb:anchoredTo`, `status: rejected` · `kb index` · no typed edge, only `kb:cites`. See `frontmatter-indexing.test.ts`. (test-plan #E20)
- [x] 8.21 Seeded tiers: default `ontology.json` · `ontology.ts` load · lesson set `deterministic:lesson`, supersedes both, about `llm` only, types incl. `kb:Lesson` + 7 event types. See `config-doctrine.test.ts`. (test-plan #E21)
- [x] 8.22 `kb:` feeds only the graph: facet `area` configured, `y.md` `area: transport`, `title: Y`, approved `kb:dependsOn` → `[[z]]` · `kb index` · dependsOn + `kb:cites`, properties exactly `area` + generated `docType`, meta chunk free of `kb:dependsOn`/`relations`. See `frontmatter-indexing.test.ts`. (test-plan #E22)
- [x] 8.23 Backlinks hide `kb:cites`: `a.md` with proposed `schema:isPartOf` · `store.backlinks("schema:isPartOf")` then rel `kb:cites` · `[]` then `[a.md]`. See `kb.test.ts` ("graph: child_of neighbors"). (test-plan #E23)
- [x] 8.24 Known-vocab hallucination staged: stub returns `<self>` `kb:dependsOn` `[[heartbeat]]` · `kb annotate docs/a.md`; `kb index` · item `proposed`, no edge, not queued. See `migrate-runner.test.ts` (injected port). (test-plan #E24)
- [x] 8.25 Approve one file: `docs/a.md` 2 proposed + 1 rejected, `docs/b.md` 1 proposed · `kb annotate approve docs/a.md` · 2 approved, rejected kept, `docs/b.md` byte-identical. See `frontmatter-indexing.test.ts`. (test-plan #E25)
- [x] 8.26 Approve one term: a/b each proposed `kb:dependsOn` + `skos:broader` · `approve --term kb:dependsOn` · only dependsOn items approved. See `frontmatter-indexing.test.ts`. (test-plan #E26)
- [x] 8.27 Promote unblocks only approved: `a.md` `schema:isPartOf` approved/proposed/rejected to p/q/r, spy · `kb ontology promote schema:isPartOf` · one edge `a.md`→`p.md`, `a.md` byte-identical, spy 0. See `index-integrity-graph.test.ts`. (test-plan #E27)
- [x] 8.28 Range revalidation: approved `<self>` `kb:about` `kb:Component/bridge` · `kb index` · no edge, `… is not in range skos:Concept` diagnostic. See `frontmatter-indexing.test.ts`. (test-plan #E28)
- [x] 8.29 Tier revalidation: approved llm over `kb:anchoredTo` and `kb:changedBy` · `kb index` · no edges, two `tier llm not allowed for …` diagnostics. See `frontmatter-indexing.test.ts`. (test-plan #E29)
- [x] 8.30 Reserved predicates: approved items using `kb:cites`/`kb:mentions`/`kb:type`/`kb:identifiedAs` · `kb index` · no row from them, 4 `reserved predicate` diagnostics. See `frontmatter-indexing.test.ts`. (test-plan #E30)
- [x] 8.31 Truth table: one fixture per D5 row 1–8 · `kb index` · rows 5/7 edge + cites; 1–4, 6, 8 cites only; diagnostics exactly rows 3 and 6. See `frontmatter-indexing.test.ts`. (test-plan #E31)
- [x] 8.32 Source-qualified promote: `docs/x.md` (cites) + `extra/x.md` (not) · promote · `re-indexed 1 file(s)`, only `(docs,x.md)` re-chunked, `(extra,x.md)` rows unchanged. See `eval-roots.test.ts` (multi-root fixture) + `index-integrity-graph.test.ts`. (test-plan #E32)
- [x] 8.33 Selected reindex keeps bystander: unchanged `a.md`, `c.md` · `reindexSelected([a.md])` · `a.md` rowids change; `c.md` rows unchanged; no deletion sweep. See `sweep-rows.test.ts`. (test-plan #E33)
- [x] 8.34 Ignored target: `.gitignore` gains `a.md` · `reindexSelected([a.md])` vs walk on a copy · rows removed, node demoted, dbs equal. See `gitignore.test.ts`. (test-plan #E34)
- [x] 8.35 Unresolved target root: checkpoint target in dropped root `gone`, read spy · promote · no read in `gone`, `gate:gone` deleted, promote completes. See `trust.test.ts`. (test-plan #E35)
- [x] 8.36 Out-of-band ontology heal: vocabulary-blocked approved `schema:isPartOf`; hand-edit ontology · `kb index` · all files forced once, edge present, equals first index. See `index-integrity-gate.test.ts`. (test-plan #E36)
- [x] 8.37 Writers agree: one tree + ontology · `kb index`, `runIndexAtomic`, kb-extension background reindex · equal graphs + `gate:<root>`. See `packages/kb-extension/src/__tests__/index-integrity-reindex.test.ts`. (test-plan #E37)
- [x] 8.38 Seed ontology mismatch: main db under H0, worktree H1 · `sourceIsSeedable` · `false`. See `seed-worktree.test.ts`. (test-plan #E38)
- [x] 8.39 Promote on store behind engine: db at v4 · promote · `index rebuild pending; re-indexed 0 file(s)`, ontology + queue updated, no rowid change, no `graph_decls` created by promote. See `open-existing.test.ts`. (test-plan #E39)
- [x] 8.40 Entity→file edge pruned: only `a.md` declares `kb:Component/bridge` `kb:dependsOn` `[[b]]` · delete `a.md`, reindex · edge gone, equals first index. See `index-integrity-graph.test.ts`. (test-plan #E40)
- [x] 8.41 Two declarers, both deletion orders: a/b declare same entity→file edge · delete one per pass, both orders · edge + 1 decl, then gone, in both orders. See `index-integrity-graph.test.ts`. (test-plan #E41)
- [x] 8.42 Cross-kind name collision: file `kb:Component/a.md` + `d.md` → entity `kb:Component/a.md` · index both orders · edge targets the entity; file node has no inbound `kb:dependsOn`; orders equal. See `index-integrity-graph.test.ts`. (test-plan #E42)
- [x] 8.43 `dropRoot` prunes decls: `extra` only declarer of `skos:broader` a→b · `store.dropRoot("extra")` · no `extra` decls, edge gone, nodes swept. See `seed-worktree.test.ts` (seed drops stale roots via `dropRoot`, `seed.ts:201`). (test-plan #E43)
- [x] 8.44 Standalone entity kept: approved entity `kb:Component/bridge`, no relation · `kb index` · `kb:mentions` edge; node survives sweep. See `frontmatter-indexing.test.ts`. (test-plan #E44)
- [x] 8.45 Re-chunk keeps other declarer: a/b declare `kb:Component/x` `kb:dependsOn` `[[c]]` · edit `a.md` dropping it · edge + 1 decl (`b.md`). See `index-integrity-graph.test.ts`. (test-plan #E45)
- [x] 8.46 Spec-only add/delete: proposal lists `foo` · add then delete `specs/bar/spec.md`, reindex each · realizes `bar` appears then goes; equals first index both times. See `index-integrity-graph.test.ts`. (test-plan #E46)
- [x] 8.47 partOf repo-relative: source dir `packages/kb`, file `packages/kb/src/AGENTS.md` · `kb index` · `kb:partOf` from `src/AGENTS.md` to `kb:Package/kb`. See `frontmatter-indexing.test.ts`. (test-plan #E47)
- [x] 8.48 Archived change id: `archive/2026-10-11-add-x/specs/foo/spec.md` · `kb index` · `change:add-x` realizes `kb:Capability/foo`, no date-prefixed node. See `frontmatter-indexing.test.ts`. (test-plan #E48)
- [x] 8.49 Annotate no-op by default: enabled unset, spy · `kb annotate docs/a.md` · spy 0, file byte-identical, exit 0. See `migrate-runner.test.ts`. (test-plan #E49)
- [x] 8.50 Top-level type mapping: `kb:Component`, `How To`, `guide`, file `okf:guide` · `kb index` both orders · `kb:type` to `kb:Component`, `okf:How%20To`, `okf:guide` entities; file node untouched. See `frontmatter-indexing.test.ts`. (test-plan #E50)
- [x] 8.51 Nested lesson roots: E17 lesson via repo-root source and `.pi/lessons` source · `kb index` each · same anchor edge. See `frontmatter-indexing.test.ts`. (test-plan #E51)
- [x] 8.52 Forged deterministic in a doc: `docs/guide.md` deterministic `kb:anchoredTo` · `kb index` · no edge, `deterministic item outside a lesson root`. See `frontmatter-indexing.test.ts`. (test-plan #E52)
- [x] 8.53 Remote lessons refused: git source cache with `.pi/lessons/l9.md` · `kb index` · no anchor edge. See `sources-git-guard.test.ts`. (test-plan #E53)
- [x] 8.54 Global lesson path anchor: tmp HOME `~/.pi/agent/lessons/g1.md` → `path:src/a.ts` · `kb index` · no edge, `path: object in a global lesson`. See `frontmatter-indexing.test.ts`. (test-plan #E54)
- [x] 8.55 Non-lesson subjects: `err:` `kb:fixes` `cmd:`; `err:` `kb:anchoredTo` `path:` · `kb index` · fixes edge err→cmd; anchoredTo refused `subject must be <self>`. See `frontmatter-indexing.test.ts`. (test-plan #E55)
- [x] 8.56 Change id join: lesson `kb:decidedIn` `change:add-x` + doc `See change: add-x` · `kb index` · one `change:add-x` node, both inbound. See `frontmatter-indexing.test.ts`. (test-plan #E56)
- [x] 8.57 Supersession join: `l1` and `l2` (`kb:supersedes` `lesson:l1`) · `kb index` · `l1.md` identifiedAs `lesson:l1`; `l2.md` supersedes `lesson:l1`. See `frontmatter-indexing.test.ts`. (test-plan #E57)
- [x] 8.58 Inline/duplicate `kb:` keys: `kb: {relations: []}`; two `kb:` keys · `parseFrontmatter`; `kb index` · `inline-value` / `duplicate-kb-key`, no rows. See `frontmatter.test.ts`. (test-plan #E58)
- [x] 8.59 Duplicate keys/schema: repeated `predicate:`; `status: maybe`; missing `object` · `parseKbBlock` · `duplicate-key`, `schema`, `schema` with file lines. See `frontmatter.test.ts`. (test-plan #E59)
- [x] 8.60 UTF-8 byte bound: 65,535 ASCII + `é`; boundary-completing `é` · collector + `parseKbBlock` · `byte-size`; `ok:true`. See `unicode-tokenizer.test.ts` (multibyte fixtures) + `frontmatter.test.ts`. (test-plan #E60)
- [x] 8.61 `--okf` absent type: no `type`, approved primary `kb:Component/bridge` · `kb annotate --okf` · `type: kb:Component` added, other top-level lines identical. See `frontmatter-indexing.test.ts`. (test-plan #E61)
- [x] 8.62 Human keys/facets kept: `type: guide`, `tags: [x]`, `area: transport` · `--okf` + index · top-level identical; `has_tag` + properties equal. See `frontmatter-indexing.test.ts`. (test-plan #E62)
- [x] 8.63 No approved primary: only primary `proposed` · `--okf`; `kb okf lint` · no `type`; lint non-zero naming the file. See `frontmatter-indexing.test.ts`. (test-plan #E63)
- [x] 8.64 Regen keeps human/deterministic/pinned: 4 items, changed body, stub · `kb annotate` · 3 byte-identical, unpinned llm replaced. See `migrate-runner.test.ts`. (test-plan #E64)
- [x] 8.65 Review decisions by identity: approved R1, rejected R2; stub R1,R2,R3 · `kb annotate` · R1 approved, R2 rejected once, R3 proposed. See `migrate-runner.test.ts`. (test-plan #E65)
- [x] 8.66 Bytes outside `kb:` kept: CRLF file with title/tags/area/comment/body · `kb annotate` · non-`kb:` bytes identical, CRLF kept. See `frontmatter.test.ts`. (test-plan #E66)
- [x] 8.67 Clean downgrade: db + `-wal`/`-shm`/`.tmp-1`, 5 user files · removal helper · no db files; user files byte-identical. See `index-integrity-install.test.ts`. (test-plan #E67)
- [x] 8.68 No traversal through cites: a/b cite `kb:dependsOn` · `store.neighbors("a.md", 3)` · neither vocabulary node nor `b.md`. See `kb.test.ts` ("graph: child_of neighbors"). (test-plan #E68)
- [x] 8.69 Self-edge origin excluded: `skos:Concept/x` related to itself · neighbors + backlinks · origin absent. See `kb.test.ts`. (test-plan #E69)
- [x] 8.70 Search/fetch unchanged: index with kb rows + stripped twin · `kb_search` via worker; `kb_get` incl. missing section · opts cloneable, key set unchanged; hits and markers (incl. `section-missing`) equal twin. See `packages/kb-extension/src/__tests__/query-worker-host.test.ts` + `kb-get-tool.test.ts`. (test-plan #E70)
- [x] 8.71 Invalid `--rel`: · `kb backlinks a.md --rel "not a rel"` · exit 2, message names accepted forms. See `kb.test.ts`. (test-plan #E71)
- [x] 8.72 Partial override: global `{enabled,paths,batchSize:8}`, project `{batchSize:4}` · `loadConfig` · merged group with inherited fields. See `git-scope-config.test.ts` (layered nested group). (test-plan #E72)
- [x] 8.73 Remote/unlisted not sent: git `README.md`, local `notes/n.md`, `docs/a.md`, spy · `kb annotate` · spy only `docs/a.md`; others identical; `skipped 2 unauthorized file(s)`. See `sources-git-guard.test.ts` + `migrate-runner.test.ts`. (test-plan #E73)
- [x] 8.74 Lesson root not annotated: `paths:["**"]`, `.pi/lessons/l1.md` · `kb annotate` · spy 0, identical. See `migrate-runner.test.ts`. (test-plan #E74)
- [x] 8.75 No model configured: no port, unresolvable model · `kb annotate docs/a.md` · exit 2, `kb annotate: no model configured`, identical. See `migrate-runner.test.ts`. (test-plan #E75)
- [x] 8.76 Endpoint types cited: approved `kb:about` `kb:Widget/x`, `kb:Widget` unknown · index; promote `kb:Widget` · cites to `kb:about` and `kb:Widget`; `re-indexed 1 file(s)`. See `index-integrity-graph.test.ts`. (test-plan #E76)
- [x] 8.77 Unknown vocab queued once: stub proposes `schema:isPartOf` in two files · annotate both; `kb ontology review` · one queue line; count 2. See `migrate-runner.test.ts`. (test-plan #E77)
- [x] 8.78 Sub-parser totality: 10,000 seeded-PRNG inputs + a 1 MiB `oversize` line · `parseKbBlock` each · `{ok:boolean}` always, zero throws, 1 MiB → `byte-size`. See `frontmatter.test.ts`. (test-plan #X1)
- [x] 8.79 Interrupted promotion resumes: seam throws after checkpoint commit · promote; then `kb index` · term in ontology + checkpoint + queue after throw; after index: targets first, checkpoint cleared, queue entry gone, equals first index. See `index-abort.test.ts`. (test-plan #X2)
- [x] 8.80 Old-snapshot pass aborts: P loads H0; other connection commits checkpoint H0→H1 · P's next batch · throws `ontology promotion in progress; retry`, no row written after the commit. See `concurrent-writer.test.ts`. (test-plan #X3)
- [x] 8.81 Two promotes serialize: concurrent `promote schema:isPartOf` + `promote kb:extends` · both complete · both terms, no checkpoint, equals first index. See `concurrent-writer.test.ts`. (test-plan #X4)
- [x] 8.82 Interrupted upgrade: db at v4, abort after first committed batch · pass 1, pass 2 · gate not stamped `5:` after pass 1; pass 2 forces and equals first index. See `index-abort.test.ts`. (test-plan #X5)
- [x] 8.83 Remote source mints no Tier-1a: git source with `packages/kb/x.md` (`See change: add-x`) + `openspec/changes/add-x/proposal.md` listing `foo` · `kb index` · no `kb:partOf`/`kb:changedBy`/`kb:realizes` edge, no `kb:Package/kb` or `change:add-x` node; chunks indexed. See `sources-git-guard.test.ts`. (test-plan #E78)
- [x] 8.84 Decl endpoints are typed keys: `a.md` declares approved `kb:Component/x` `kb:dependsOn` `[[c]]`; `c.md` deleted and recreated (new node rowid) · reindex; `deleteByPath(a.md)` · decl row stores `(kb:Component, x)`/`(file, c.md)` strings and still matches; edge removed with its last decl; promote target SQL needs no `nodes` join. See `index-integrity-graph.test.ts`. (test-plan #E79)
- [x] 8.85 Human item cannot use deterministic predicate: approved `source: human` `kb:anchoredTo` in `docs/a.md` and in an authorized lesson; deterministic anchor in the lesson · `kb index` · no edge for the human items, two `tier human not allowed for kb:anchoredTo` diagnostics; lesson's deterministic edge emitted. See `frontmatter-indexing.test.ts`. (test-plan #E80)
- [x] 8.86 Selected reindex abort + progress: 4 targets, batch size 1, abort signal fired after the second commit, progress spy · `reindexSelected` · throws index-abort; files 1–2 re-chunked, 3–4 unchanged; progress `done` 1, 2 with `total` 4. See `index-abort.test.ts`. (test-plan #X6)
