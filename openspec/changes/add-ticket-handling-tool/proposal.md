## Why

Once a repository carries `tickets/` (format: `add-ticket-common-format`), agents need to find tickets and ask about ticket state. `kb_search` indexes the ticket files but stays deliberately unchanged: measured on judo-ng (6,322 tickets, [`docs/ticket-common.md`](../../../docs/ticket-common.md) "Measurements"), tickets average 1.4 of a default top 10 and 90% of the docs that ranked top 5 without tickets stay in the top 10, so weighting inside `kb_search` would buy only a few points of doc recall and harsh factors cost ticket findability. What agents lack is a ticket-shaped search: tickets only, one hit per ticket instead of per file, filters on ticket state (including for hits in `comments.md`), and closed tickets ordered below open ones.

## What Changes

- **New agent tool `ticket_handling`** (ticket-only, grows by submodules). A call is `{ submodule, args }`; an unknown submodule fails with the list of known ones. Submodules share one implementation of index access, folder state and conditions, taken from the `pi-dashboard-ticket-cycle` format core (the code `tix list` uses).
- **First submodule `ticket_search`** (requirements T1–T9 of [`docs/ticket-common.md`](../../../docs/ticket-common.md)):
  - query required (listing stays with `tix list`);
  - opens the project's existing kb index through the kb library and refreshes it the same way `kb_search` does (bounded freshness wait); no second index;
  - searches only ticket folders (`pathPrefix`), collapses hits from `ticket.md` / `comments.md` / `relations.md` / `attachments.md` into one result per ticket (key, title, status, assignee, rank, best file + section, snippet);
  - filters `eq | in | gte | lte | exists` (values match current names; a `formerly` value maps to its current name with a warning) on `status`, `status_category`, `type`, `priority`, `assignee`, `reporter`, `components`, `labels`, `referenced_modules`, `rank`, `changes`, `created`, `updated`, `resolved`, evaluated on the ticket's folder state, so a `comments.md` hit is filtered by its ticket's state;
  - weighting: kb score × the first matching `tickets/config.yaml` `search_weights` factor (template default: `done`-category tickets — `done`, `not-planned`, `duplicate` — 0.6 with a linked change, 0.8 without; open 1.0);
  - resolves the tickets root and folders with `tix`'s own functions (from a submodule cwd too, and `TIX_ROOT` root mode without git): this change extracts them from `tix`'s CLI code into `pi-dashboard-ticket-cycle` (`./repo` export) and switches `tix` to them;
  - query runs on kb's shared query worker host, imported from the kb package with no kb change (Stop and timeout apply); when the worker is unavailable the host falls back to an in-process query like `kb_search`; its own reindex state on a separate connection refreshes an existing index like `kb_search`, but does not itself start a first build or a forced rebuild;
  - hits under `<KEY>/attachments/` (LFS files) are ignored; search options are a fixed set (the tool's own query plan) so user kb ranking config cannot change the candidate pool;
  - a ticket whose folder state cannot be read is omitted with a per-ticket diagnostic and one warning line, as `tix list` skips it;
  - checks the kb index gate first; a stale gate (e.g. after a kb config change) or a missing index is reported with a rebuild hint instead of triggering a rebuild (a stale gate still searches the existing index with the stale line; an old index schema is not queried);
  - ticket text marked untrusted (description, data footer, `details.untrusted`).
- **Config (T6)** satisfied; kb facet keys not used: weights live in `tickets/config.yaml`, `tix` writes no kb config, and filters run on folder state, so no ticket facet keys are written to kb config.
- **Doctrine (T7)**: the tool's prompt snippet and guideline route "find a ticket / ask about ticket state" to `ticket_handling` (`ticket_search`); the `tickets/AGENTS.md` guide template's matching row is owned by `add-ticket-common-format` (this change only checks it); the consumer repo's root `AGENTS.md` row is the consumer's change (judo-ng).
- **Tests from the measurement (T8)**: a new seeded sample regenerated with the measurement's method (anonymous JNG fetch, written through the format core, people pseudonymised) stored as one NDJSON bundle (plus 10 synthetic docs); 30/30 closed tickets by title in the top 10, filter cases per field, comment-hit filtering, unknown submodule; an opt-in eval runs the tool's own query plan on a full corpus, with the measurement's kb-CLI method as a reference column.
- **New package** `packages/ticket-cycle-extension` → `@blackbelt-technology/pi-dashboard-ticket-cycle-extension` (pi extension; depends on `pi-dashboard-ticket-cycle`, `pi-dashboard-kb`, `pi-dashboard-kb-extension`, bumped in lockstep by the release tooling). Naming per `package-naming-convention` rule 2; decided in the `add-ticket-common-format` doubt review (the source said "shipped by the `ticket-cycle` package").
- **No change** to `packages/kb`, `packages/kb-extension`, `packages/kb-plugin` or `kb_search`.

## Capabilities

### New Capabilities

- `ticket-handling-tool`: the `ticket_handling` agent tool, its submodule dispatch, the `ticket_search` submodule (index access, freshness, ticket-folder scoping, per-ticket collapse, filters, weighting, root resolution), doctrine, and the measurement-derived tests.

### Modified Capabilities

None. (`ticket-common-format` from `add-ticket-common-format` is consumed, not modified; its guide template's `ticket_handling` routing row is required by that capability's "Guide warns about DOX" requirement.)

## Discipline Skills

- `performance-optimization` — ticket search runs over ~6.3k tickets / ~11k indexed files and reads folder state from disk; the change sets and tests a latency budget.
- `doubt-driven-review` — the concurrency claim (two reindex states on one database) is verified by a test before it stands.
- `security-hardening` — filter values and the query are agent-supplied (validated per field type); ticket text is untrusted (imported public Jira content) and is returned to the model as data.
- `observability-instrumentation` — new tool path: freshness outcome, candidate counts and truncation are surfaced in the result details.

## Shipping

Shipped as one batch with the `ship-batch` skill over the board group **Ticketing** (`ticketing`), which holds exactly the four ticket changes. Order comes from the `dependencies.yaml` `blocked_by` edges, not the group's column order: wave 1 `add-ticket-common-format` → wave 2 `ticket-handler-cli` → wave 3 `add-ticket-handling-tool` + `add-ticket-boardui`. This change: wave 3, after `add-ticket-common-format` and `ticket-handler-cli` (declared `blocked_by`); may run alongside `add-ticket-boardui`. A blocker that ends unshipped makes the runner skip its dependents.

```bash
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing --dry-run   # must list the waits above
nohup npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing > /tmp/ship-batch-ticketing.log 2>&1 &
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --status --group ticketing
```

Before launch: clean `develop` (no conflict or staged foreign work), dashboard reachable with `spawnStrategy: "headless"`, init hook trusted. Questions from the `ship-it` sessions go to the dashboard's question stack; the runner never answers them.

## Impact

- New `packages/ticket-cycle-extension/` (extension entry, `ticket_handling` registration, `ticket_search` module, `tickets/config.yaml` reader validated via `yaml` + the format core's `compileRepoSchema` (repo schemas carry no regex; the meta-schema rejects one) against the repo's unversioned `tickets/.schema/config.json` after the bundled meta-schema check, tests, fixtures, eval script, `AGENTS.md`, README); release wiring (root vitest `projects`; `publish.yml` `PACKAGES` pending design Open Question 1, release wiring).
- `packages/ticket-cycle/`: new `src/repo/` (root resolution + tracked-folder enumeration extracted from `src/cli/`, exported as `./repo`); a test cross-checking the routing row in `templates/tickets-guide.md`.
- Users enable the extension through pi `packages[]`; repos without `tickets/` get a clear "no tickets tree" result.
- Downstream gate (T9): judo-ng `import-jira-tickets` merges only after a release containing this tool and after the repo's kb sources cover `tickets/`.
