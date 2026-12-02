## Why

Once a repository carries `tickets/` (format: `add-ticket-common-format`), agents need to find tickets and ask about ticket state. `kb_search` indexes the ticket files but stays deliberately unchanged: measured on judo-ng (6,322 tickets, judo-ng `docs/ticket-common.md` "Measurements"), tickets average 1.4 of a default top 10 and 90% of the docs that ranked top 5 without tickets stay in the top 10, so weighting inside `kb_search` would buy only a few points of doc recall and harsh factors cost ticket findability. What agents lack is a ticket-shaped search: tickets only, one hit per ticket instead of per file, filters on ticket state (including for hits in `comments.md`), and closed tickets ordered below open ones.

## What Changes

- **New agent tool `ticket_handling`** (ticket-only, grows by submodules). A call is `{ submodule, args }`; an unknown submodule fails with the list of known ones. Submodules share one implementation of index access, folder state and conditions, taken from the `pi-dashboard-ticket-cycle` format core (the code `tix list` uses).
- **First submodule `ticket_search`** (requirements T1–T9 of judo-ng `docs/ticket-common.md`):
  - query required (listing stays with `tix list`);
  - opens the project's existing kb index through the kb library and refreshes it the same way `kb_search` does (bounded freshness wait); no second index;
  - searches only ticket folders (`pathPrefix`), collapses hits from `ticket.md` / `comments.md` / `relations.md` / `attachments.md` into one result per ticket (key, title, status, assignee, rank, best file + section, snippet);
  - filters `eq | in | gte | lte | exists` on `status`, `status_category`, `type`, `priority`, `assignee`, `reporter`, `components`, `labels`, `referenced_modules`, `rank`, `changes`, `created`, `updated`, `resolved`, evaluated on the ticket's folder state, so a `comments.md` hit is filtered by its ticket's state;
  - weighting: kb score × the first matching `tickets/config.yaml` `search_weights` factor (default 0.6 done + change, 0.8 done, 1.0 open);
  - resolves `tickets/` in the root repository also from a submodule cwd.
- **kb facet configuration helper**: a function in `pi-dashboard-ticket-cycle` that merges the ticket `facetKeys` (from the format core's `kbFrontmatterConfig`) into `.pi/dashboard/knowledge_base.json` without touching other entries — what `tix init` calls (T6); `tix` itself is out of scope.
- **Doctrine (T7)**: the tool's prompt snippet and guideline route "find a ticket / ask about ticket state" to `ticket_handling` (`ticket_search`); the `tickets/AGENTS.md` guide template gains the same row; the consumer repo's root `AGENTS.md` row is the consumer's change (judo-ng).
- **Tests from the measurement (T8)**: committed fixture corpus with the 30 closed-ticket title queries (30/30 in top 10), filter cases per field, comment-hit filtering, unknown submodule; an opt-in eval reproduces the measurement on a regenerated real corpus.
- **New package** `packages/ticket-cycle-extension` → `@blackbelt-technology/pi-dashboard-ticket-cycle-extension` (pi extension; depends on `pi-dashboard-ticket-cycle`, `pi-dashboard-kb`, `pi-dashboard-kb-extension`). Naming per `package-naming-convention` rule 2; decided in the `add-ticket-common-format` doubt review (the source said "shipped by the `ticket-cycle` package").
- **No change** to `packages/kb`, `packages/kb-extension`, `packages/kb-plugin` or `kb_search`.

## Capabilities

### New Capabilities

- `ticket-handling-tool`: the `ticket_handling` agent tool, its submodule dispatch, the `ticket_search` submodule (index access, freshness, ticket-folder scoping, per-ticket collapse, filters, weighting, root resolution), the kb facet-config merge helper, doctrine, and the measurement-derived tests.

### Modified Capabilities

None. (`ticket-common-format` from `add-ticket-common-format` is consumed, not modified; its guide template gains a doctrine row as an implementation edit within that capability's existing requirement "Guide warns about DOX", which does not constrain other guide content.)

## Discipline Skills

- `performance-optimization` — ticket search runs over ~6.3k tickets / ~11k indexed files and reads folder state from disk; the change sets and tests a latency budget.
- `security-hardening` — filter values and the query are agent-supplied; ticket text is untrusted (imported public Jira content) and is returned to the model as data.
- `observability-instrumentation` — new tool path: freshness outcome, candidate counts and truncation are surfaced in the result details.

## Impact

- New `packages/ticket-cycle-extension/` (extension entry, `ticket_handling` registration, `ticket_search` module, tests, fixtures, eval script, `AGENTS.md`, README); release wiring (`publish.yml` `PACKAGES`, root vitest `projects`).
- `packages/ticket-cycle/`: new `src/init/kb-config.ts` (fs helper outside the pure format core), guide template row.
- Users enable the extension through pi `packages[]`; repos without `tickets/` get a clear "no tickets tree" result.
- Downstream gate (T9): judo-ng `import-jira-tickets` merges only after a release containing this tool and after `tix init` wrote the facet config.
