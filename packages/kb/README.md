# Pi Dashboard KB

Directory-based SQLite/FTS5 knowledge base over markdown, queryable by LLM agents.

Structural heading chunking, a Tier-1 heading graph, content-hash incremental
indexing, near-duplicate dedup, and BM25F ranking. Zero runtime dependencies —
built on `node:sqlite`.

## Install

```bash
npm install -g @blackbelt-technology/pi-dashboard-kb
kb search "how does pairing work"
kb agents packages/server/src/index.ts
kb dox lint
```

Pair it with `@blackbelt-technology/pi-dashboard-kb-extension` to expose `kb_search`,
`kb_get` and `kb_neighbors` as pi tools.

## Sources

`.pi/dashboard/knowledge_base.json` lists `sources[]`. The kind comes from an
explicit `kind` or is inferred from `ref`:

```json
{ "sources": [
  { "ref": "docs" },
  { "ref": "https://github.com/owner/repo" },
  { "ref": "https://github.com/owner/repo/tree/dev", "subdir": "docs" },
  { "ref": "ssh://git@github.com/owner/private" },
  { "ref": "https://raw.githubusercontent.com/owner/repo/main/README.md" }
] }
```

A GitHub repository URL (optionally `.git`, `@<ref>` or `/tree/<ref>`) and an
`ssh://` URL are cloned as `git` sources. Raw file and archive URLs are fetched
as `https`; an https fetch that yields an HTML page or a file without an
indexable extension fails with a hint instead of indexing nothing. Remote
sources are indexed by `kb index` (they prompt for trust once); the live
extension auto-reindexes filesystem sources only.

`kb get <path>` / `kb_get` look in every indexed source. A path indexed in more
than one source returns a candidate list (`<source-id>:<path>`) instead of a
body; pass a candidate back, or qualify the path by its source directory.
`--section` / `section` accepts a full heading path or a unique last heading.
An unknown section in a found file prints
`(section not found: <section> in <path> — sections:)` followed by up to 50 of
the file's heading paths (then `(+K more sections)`); `(not found: <path>)`
means the path itself is not indexed.

## Evaluate retrieval (kb eval)

```bash
kb eval --golden golden.json [--limit N] [--doc-type doc|agents|source-md]
        [--allow-zero] [--verbose] [--json]
```

`--golden` accepts two fixture shapes:

- a **bare array** of `{"q": "...", "expect": "path-substring"}` items;
- an **object with an `items` array** (the bundled `eval/golden.*-intent.json`
  shape — its `intent`/`minedAt` provenance prints a stderr run header).

Anything else — including `eval/golden.provenance.json`, which is mining
metadata, not a fixture — is rejected with a diagnostic naming both accepted
shapes. Items must carry string `q` and `expect`; a bad item names the file and
array index instead of silently scoring zero.

Scoring normalizes repo-relative `expect` values against the configured roots:
an `expect` of `packages/foo/AGENTS.md` matches the indexed path
`foo/AGENTS.md` (longest prefix wins, separator-checked, so `packages` never
strips against `packages-x/`). Items whose `expect` lies under a directory no
root can reach are counted in the `unreachable` metric — reported, never
searched, excluded from every other metric (`n + unreachable` always sums to
the fixture size). Pass `--verbose` to list the unreachable paths on stderr.

A **vacuous run fails loudly**: zero scored items or zero recall exits non-zero
with a stderr diagnostic (an all-zero score is far more often a harness fault
than a retrieval fault), while still printing the metrics JSON on stdout.
Pass `--allow-zero` to measure a deliberately broken setup anyway.

`kb eval` scores the same `SearchOpts` the `kb_search` tool passes — both are
built by one shared `searchOptsFromConfig` helper.

## Dense retrieval and media (opt-in omni)

Off by default. `omni.enabled` defaults to `false`; lexical search is unchanged
while off. Needs the sidecar `@blackbelt-technology/pi-dashboard-omni-embed`
(`pi-omni-embed`; see `packages/omni-embed/README.md`) and ~11 GB weights
(`pi-omni-embed pull`, once).

Config, `.pi/dashboard/knowledge_base.json`. Block optional; missing keys take `DEFAULTS.omni`:

```json
{ "omni": {
  "enabled": false,
  "model": "ATH-MaaS/Ovis-Omni-Embedding-3B",
  "unit": "chunk",
  "candidateK": 50,
  "fusion": { "k": 60, "denseWeight": 1 },
  "queryTimeoutMs": 400,
  "idleMinutes": 15,
  "mediaRoots": [],
  "sidecarCommand": "pi-omni-embed serve"
} }
```

- `enabled`: gates `kb omni-search` and hybrid in `kb search`. `kb embed` is not gated.
- `unit`: `chunk | file | row | fused`. Default `chunk`.
- `candidateK`: dense candidates drawn before fusion.
- `fusion`: RRF `k`, `denseWeight`.
- `queryTimeoutMs`: one budget for query embed + kNN. Over budget falls back to BM25.
- `idleMinutes`: sidecar idle shutdown.
- `mediaRoots`: absolute or `~/` roots. `kb embed --media` refuses dirs outside.
- `sidecarCommand`: whitespace-split spawn command.

Vector plane: `<kbdb>.vec.db` beside the FTS db (default `.pi/dashboard/kb/index.db.vec.db`).
`kb index` never embeds. Schema of `index.db` unchanged.

```bash
kb embed                          # markdown units for omni.model; incremental, resumable
kb embed --unit row               # one unit kind: chunk | file | row | fused
kb embed --no-reindex             # skip index refresh before embedding
kb embed --media ~/Movies/clips --set clips   # images, PDF pages, audio, video under dir
                                  #   dir must sit under omni.mediaRoots
                                  #   only modalities validated for the model are embedded
                                  #   unchanged files skipped
kb search "query" --hybrid        # BM25 + dense RRF for this call
                                  #   also on when omni.enabled
                                  #   fallback prints `dense: fallback:<reason>` on stderr
                                  #   reasons: unreachable | timeout | error | unvalidated | vector-plane
kb omni-search "query" [--modality text|image|pdf-page|audio|video] [--set <name>] [--limit N] [--json]
                                  #   ranks md chunks + media together; needs omni.enabled
```

Sidecar state: `~/.pi/omni-embed/` (`run/` state, `hf/` weights, `eval/` private sets).

Rollback: set `"omni": { "enabled": false }` (or drop the block). Then delete
`<kbdb>.vec.db` and `~/.pi/omni-embed/`. Lexical index and search need no change.

## Engine freshness

The `kb` bin runs `bin/kb.mjs`, a committed shim. In a **development checkout**
it checks `engine-fingerprint.json` (committed by `npm run build`) against the
working tree and rebuilds stale source automatically, so the bin and the
extension always run the same engine. In an **installed package** a fingerprint
mismatch cannot self-heal: it is detected and printed as a loud warning while
the shipped `dist` runs unchanged, a malformed fingerprint hard-errors, and a
missing `dist` hard-errors. CI enforces commit discipline via
`scripts/check-kb-dist-fresh.mjs`, so the engines can only diverge if someone
edits `src` without rebuilding AND ignores CI.

## License

MIT — part of [pi-agent-dashboard](https://github.com/BlackBeltTechnology/pi-agent-dashboard).

## Semantic annotation plane (opt-in)

Typed entities and relations live in a machine-managed `kb:` frontmatter block (git-tracked, reviewable).
Two planes, one seam:

- **Enrichment (LLM, write-time, opt-in):** `kb annotate` stages `status: proposed` items through an injected model
  port (the `kb-annotate` skill supplies `@fast` subagents; `--dump-requests` / `--candidates` is the file handoff).
  It never approves. Off by default (`annotation.enabled: false`, `annotation.paths: []`); only filesystem-source files
  inside the project tree matching `annotation.paths` — and never lessons — are sent to a model.
- **Indexing (zero-LLM, unchanged invariant):** `kb index` revalidates every item per pass — vocabulary, tier,
  domain/range, authorization — and emits typed edges only for approved, eligible items. A proposed item is inert; an
  approved item with unknown vocabulary waits for `kb ontology promote <curie>` (a targeted, checkpointed re-index of the
  citing files). Every item also writes an inert `kb:cites` row, hidden from traversal unless `--rel kb:cites`.

Review: `kb annotate approve|reject <paths…>` or `--term <curie>`; vocabulary: `kb ontology review|show|promote|reject`;
OKF: `kb annotate --okf` (absent top-level `type` only) and `kb okf lint` (OKF v0.1).

### Upgrade and downgrade (SCHEMA_VERSION 4 → 5)

- **Upgrade.** `graph_decls` is created in place on open (`CREATE TABLE IF NOT EXISTS`); nothing is rebuilt on open. The
  first gated pass of any writer sees `gate:<root>` stale (schema, row-producing engine hash, ontology hash), forces each
  source once and stamps it only after its walk completed; an interrupted pass leaves the gate unstamped, so the next pass
  forces again. The second pass changes nothing. Stop background writers (`pi-dashboard` restart / `npm run reload`)
  before upgrading so an old-engine writer does not interleave. Old-engine readers on the new database are harmless.
- **Downgrade (rollback).** An old engine cannot delete kb-plane edges it does not know. Stop the dashboard and every pi
  session (drain readers and writers; Windows refuses to unlink an open database), run `kb db remove` (deletes
  `index.db` and its `-wal`, `-shm` and `.tmp-*` sidecars), then index with the old engine. `ontology.json`,
  `review-queue.jsonl` and all frontmatter are repo files and are untouched.
