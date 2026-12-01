## Context

Input: judo-ng `docs/ticket-common.md` sections "Rank and search weighting", "`ticket_handling` requirements" (T1–T9) and "Measurements (kb crowding)". The data format and the format core come from `add-ticket-common-format` (this change is blocked by it).

Existing code this change builds on, unchanged:

- `KbStore.search(query, opts)` (`packages/kb/src/sqlite-store.ts:566`) is synchronous. `opts.limit` is clamped to `[1, 1000]` (`:579`); the BM25 pool is `min(4000, limit × 6)` with source dedup on (`:584`). `opts.pathPrefix` adds `path LIKE '<prefix>%'` alternatives to the SQL WHERE (`:597-602`; declared at `types.ts:149-153`, used today by the git scope, `git-scope/scope.ts:79`). `opts.filters` (`types.ts:96-102`, ops `eq | in | gte | lte`, no `exists`) become `EXISTS` subqueries correlated on the hit's own `(root, path)` (`sqlite-store.ts:64-91`, `:604-606`) — so a facet of `ticket.md` cannot filter a hit in `comments.md`.
- An explicit `docType` disables the agents lane quota (`sqlite-store.ts:633`); ticket files are `doc` (`indexer.ts:154-160`). Scores are negative, lower = better (`types.ts:74`).
- Stored paths are relative to the source directory (`indexer.ts:186`); sources come from `.pi/dashboard/knowledge_base.json` (`config.ts:402-427`). judo-ng configures one filesystem source `.`, so ticket paths start with `tickets/`.
- `kb_search` refreshes before a query with `awaitFreshness(state, cwd, {start: "always", budgetMs, signal})` (`packages/kb-extension/src/extension.ts:129-132`, `:322`; `reindex.ts:346`), then opens the store with `getKb` / `getKbOrEmpty` (`reindex.ts:210-238`) and runs the query through `queryWorkerHost().run` with an in-process fallback (`extension.ts:107-119`). The reindex state is created per extension instance (`extension.ts:140`). `createReindexState`, `awaitFreshness`, `freshnessStatus`, `getKb`, `resolveFreshnessBudgetMs`, `STALE_LINE`, `BUILDING_LINE` are exported from the package root (`packages/kb-extension/src/index.ts:2`). `searchOptsFromConfig` is exported by kb (`kb-extension/src/extension.ts:32`).
- `kb_search` tools declare `promptSnippet` + `promptGuidelines` (`extension.ts:268-272`); `kb-doctrine-injection` requires that for kb's own tools only.

## Goals / Non-Goals

**Goals:** T1–T8 of the source; T9 is satisfied by publishing the extension in a release.

**Non-Goals:** `tix` commands; any change to kb / kb-extension / `kb_search`; more submodules than `ticket_search`; a ticket board UI; semantic/embedding search.

## Decisions

### D1 — Package `packages/ticket-cycle-extension`
`@blackbelt-technology/pi-dashboard-ticket-cycle-extension`, `pi.extensions: ["./src/index.ts"]` (loaded by pi's TS loader like `kb-extension`). Dependencies: `pi-dashboard-ticket-cycle` (format core), `pi-dashboard-kb` (store, config, search options), `pi-dashboard-kb-extension` (freshness API). Keeps `tix`'s package free of kb/sqlite (decided in `add-ticket-common-format` D1).

### D2 — Tool surface
```
ticket_handling({ submodule: "ticket_search", args: { query, filters?, limit?, format? } })
```
- `submodule` is a free string; unknown → error result `unknown submodule "<x>"; known: ticket_search`. `args` is validated per submodule (TypeBox schema per submodule), so later submodules add their own `args` without colliding.
- `filters`: list of `{ field, op: "eq"|"in"|"gte"|"lte"|"exists", value?, values? }`; `field` limited to the T4 set; violations are a validation error naming the field. Mapped 1:1 onto the format core's condition evaluator (`exists` → `{exists: value !== false}`).
- `limit` default 10, clamped `[1, 50]`. `format`: `condensed` (default) | `json`.
- Ticket text in results is untrusted data: the tool description says so, as `kb_search` does for the git scope.

### D3 — Tickets root and index
- Tickets root: `git rev-parse --show-superproject-working-tree` from the session cwd; non-empty → that dir, else `git rev-parse --show-toplevel`, else cwd (bounded `execFile`, 5 s timeout). No `tickets/` there → result `no tickets/ tree at <root>`.
- The tool opens the kb index **of the tickets root** (`loadConfig(root)`), not of a submodule cwd, because tickets live only in the root.
- Ticket scope: for each resolved filesystem source whose directory contains `<root>/tickets`, prefix = `relative(source.dir, <root>/tickets) + "/"` with `root = source.id`. No source covers `tickets/` → result telling the user to add a kb source covering it.

### D4 — Freshness like `kb_search`, own state
The extension holds its own `createReindexState()` and calls `awaitFreshness(state, root, {start: "always", budgetMs: resolveFreshnessBudgetMs(env.KB_FRESHNESS_BUDGET_MS), signal})` and `freshnessStatus`, reporting `STALE_LINE` / `BUILDING_LINE` exactly as `kb_search`. Two reindex states can start two passes on the same database in one process; the incremental pass is hash-gated and kb tolerates a busy writer (`reindex.ts:326-332` logs and drops). Accepted; sharing kb-extension's state would need a kb-extension change (out of scope).

### D5 — Query plan: candidate set, prefix push-down, collapse, filter, weight
1. **Folder state** for every ticket folder is read from disk with the format core's folder-state reader (`ticket.md` + `relations.md` frontmatter), cached per process by `(path, mtimeMs, size)`; this is the same reader `tix list` uses.
2. **Filters** evaluate on folder state → matching key set `K` (all keys when no filter). `K` empty → empty result.
3. **Prefix push-down**: if `|K| ≤ 400`, `pathPrefix = K.map(k => "tickets/<k>/")` (exact scope, page fills from SQL); otherwise `pathPrefix = ["tickets/"]` and non-matching hits are dropped after the query. In both cases `docType: "doc"`, `limit: 1000` (pool 4000 files, `sqlite-store.ts:579-584`), the rest of the options from `searchOptsFromConfig(cfg, {overrides: {expandGraph: false, rerank: false}})`.
4. **Collapse**: hits whose path is `tickets/<KEY>/<file>` with a known key group by key; the best (lowest) score represents the ticket, its file/heading/snippet become "best match". `tickets/AGENTS.md`, `tickets/index.md` and unknown paths are dropped.
5. **Weight**: `score × searchWeight(state, config.search_weights)` (format core), then sort ascending, cut to `limit`.
6. **Truncation flag**: when step 3 used the broad prefix and the pool was full, `details.truncated = true` (a matching ticket ranked beyond the pool may be missing); the condensed output says so on its first line.

Query runs through `queryWorkerHost().run` with the in-process fallback, like `kb_search`, so Stop and the query timeout apply. Empty/whitespace query → error result `query required — use \`tix list\` to list tickets without a query`.

### D6 — Result shape
Per ticket: `key`, `title`, `status`, `status_category`, `assignee`, `rank`, `file` (e.g. `comments.md`), `section` (heading path), `snippet`, `score` (weighted), `factor`. Condensed: `<n>  <KEY>  [status] title  · assignee · rank` then `↳ <file> :: <section>` and the snippet. JSON: the array.

### D7 — kb facet configuration helper (T6)
`packages/ticket-cycle/src/init/kb-config.ts` `mergeKbFacetConfig(repoRoot)`: reads `.pi/dashboard/knowledge_base.json` (absent → `{}`), sets `frontmatter = kbFrontmatterConfig(config, existing.frontmatter?.facetKeys)` (format core), keeps every other key and their order, writes atomically (temp + rename) with 2-space JSON and a trailing newline; idempotent. Lives outside the pure format core. `ticket_search` does not need facets (filters run on folder state), so a repo without the facet config still searches; facets serve kb's own facet consumers.

### D8 — Doctrine (T7)
`promptSnippet`: "Search tickets (one hit per ticket, filters on ticket state)". Guideline: "Find a ticket or ask about ticket state → `ticket_handling` with `submodule: \"ticket_search\"` (query required); use `kb_search` for how things work; list without a query with `tix list`." The guide template (`templates/tickets-guide.md`) gains the row. The consumer's root `AGENTS.md` row is written by the consumer (judo-ng) — reported back.

### D9 — Tests from the measurement (T8)
- **Committed fixture corpus** `packages/ticket-cycle-extension/fixtures/corpus/`: generated once by `scripts/gen-fixtures.ts` from a judo-ng checkout with the imported tree (or from the anonymous Jira fetch the measurement used), sampling the 30 closed tickets of the measurement plus ≥ 300 distractor tickets with overlapping vocabulary and ~200 docs; text is public Jira content, reduced to title + first 2 KiB of description + up to 3 comments. The generator is deterministic (seeded sample, sorted output) and documented in the package README with the measurement's procedure.
- CI tests index the fixture with the kb library into a temp db and assert: 30/30 closed tickets found in the top 10 by their own title; one case per T4 field; a `comments.md` hit filtered by its ticket's state; unknown submodule; empty query; submodule-cwd root resolution; no `tickets/`.
- **Opt-in eval** `eval/run-measurement.ts` (`TICKET_EVAL_CORPUS=<dir>`): reproduces the measurement table on a full regenerated corpus (tickets in top 10 of `kb_search`, doc keep@10, closed-by-title 30/30) — not in CI.

### D10 — Budget
On the 6.3k-ticket corpus: `ticket_search` p95 ≤ 1.5 s excluding the freshness wait; folder-state cold read ≤ 1 s, warm ≤ 100 ms. Measured by the opt-in eval, asserted loosely (×3) on the fixture in CI.

## Risks / Trade-offs

- [Broad-prefix pool of 4000 files can miss a matching ticket for very common query words with a loose filter] → push-down when `|K| ≤ 400`; `truncated` flag otherwise.
- [Second reindex state] → D4; hash-gated passes, busy writer tolerated.
- [Disk folder-state read per process] → mtime cache; budget D10.
- [Fixture content from public Jira] → reduced excerpt, no attachments, run through the importer's redaction if available; documented provenance.
- [kb lowercases facet values; evaluator is case-insensitive] → consistent with `tix list`.

## Migration Plan

New package; users add it to pi `packages[]`. No data migration.

## Open Questions

None blocking.
