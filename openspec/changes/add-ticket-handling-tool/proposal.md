## Why

Once a repository carries `tickets/` (format: `add-ticket-common-format`), agents need to find tickets and ask about ticket state. The earlier requirements T1 to T9 in `docs/ticket-common.md` built this on the project's kb index; that part (T2, T9 and the importer's kb-source gate) is superseded by the ticket index of `add-ticket-api`. `kb_search` may also index ticket files but stays deliberately unchanged: measured on judo-ng (6,322 tickets, [`docs/ticket-common.md`](../../../docs/ticket-common.md) "Measurements"), tickets average 1.4 of a default top 10 and 90% of the docs that ranked top 5 without tickets stay in the top 10, so weighting inside `kb_search` would buy only a few points of doc recall and harsh factors cost ticket findability. What agents lack is a ticket-shaped search: tickets only, one hit per ticket instead of per file, filters on ticket state (including for hits in `comments.md`), and closed tickets ordered below open ones. `add-ticket-api` provides that search as a library call; this change gives it to agents as a tool.

## What Changes

- **New agent tool `ticket_handling`** (ticket-only, grows by submodules). A call is `{ submodule, args }`; an unknown submodule fails with the list of known ones. Submodules reach tickets only through the ticket API, `@blackbelt-technology/tix-api/api` (`add-ticket-api`).
- **First submodule `ticket_search`**, a thin wrapper over `tickets.search` (requirements T1–T9 of [`docs/ticket-common.md`](../../../docs/ticket-common.md)). The tool owns:
  - registration, parameter schema and dispatch by submodule;
  - the explicit inputs of the API: an absolute root and a mode, from `TIX_ROOT` or the session cwd (a submodule cwd works too), and the abort signal;
  - the `limit` default of 10 and its clamp to 1–50; query required (listing stays with `tix list`);
  - the result: one entry per ticket (key, title, status, status category, assignee, rank, matching field, snippet) as condensed text or JSON, with notices, warnings and `details`;
  - ticket text marked untrusted (description, data footer, `details.untrusted`), and cleaned for output: no escape sequences or invisible characters, one line per field, title and snippet cut;
  - helpful results instead of thrown errors, for example "not a ticket repository" or "tickets config invalid … run `tix validate`".
- **The API owns the search itself**: root resolution, folder listing, `tickets/config.yaml`, filter validation, ticket state, damaged tickets, `search_weights`, one result per ticket, the order, and its own ticket index. The tool gets the same tickets in the same order as `tix search`.
- **Filters**: the tool's schema offers the fields and operators of `ticket-api` "Search filters" and passes them on unchanged.
- **Config (T6)** satisfied; kb facet keys not used: weights live in `tickets/config.yaml`, `tix` writes no kb config, and the search does not use kb.
- **Doctrine (T7)**: the tool's prompt snippet and guideline route "find a ticket / ask about ticket state" to `ticket_handling` (`ticket_search`) before `kb_search`; the `tickets/AGENTS.md` guide template's matching row is owned by `add-ticket-common-format` (this change only checks it); the consumer repo's root `AGENTS.md` row is the consumer's change (judo-ng).
- **New package** `packages/ticket-cycle-extension` → `@blackbelt-technology/pi-dashboard-ticket-cycle-extension` (pi extension; depends on `@blackbelt-technology/tix-api`, bumped in lockstep by the release tooling). Naming per `package-naming-convention` rule 2; decided in the `add-ticket-common-format` doubt review (the source said "shipped by the `ticket-cycle` package").
- **No change** to `packages/kb`, `packages/kb-plugin`, the kb extension or `kb_search`.

## Capabilities

### New Capabilities

- `ticket-handling-tool`: the `ticket_handling` agent tool, its submodule dispatch, the `ticket_search` submodule as a wrapper over the ticket API (inputs, limit, result format, untrusted marking, notices and errors), and doctrine.

### Modified Capabilities

None. (`ticket-common-format` from `add-ticket-common-format` is consumed, not modified; its guide template's `ticket_handling` routing row is required by that capability's "Guide warns about DOX" requirement.)

## Discipline Skills

- `security-hardening` — filter values and the query are agent-supplied (schema check in the tool, value check in the API); ticket text is untrusted (imported public Jira content) and is returned to the model as data.
- `observability-instrumentation` — new tool path: root and mode, notices, warnings and skipped tickets are surfaced in the result details.

## Shipping

Shipped as one batch with the `ship-batch` skill over the board group **Ticketing** (`ticketing`), which holds six ticket changes. Order comes from the `dependencies.yaml` `blocked_by` edges, not the group's column order: wave 1 `add-ticket-common-format` → wave 2 `add-ticket-api` → wave 3 `add-ticket-api-board-reads` → wave 4 `ticket-handler-cli` + `add-ticket-handling-tool` + `add-ticket-boardui`. This change: wave 4, after `add-ticket-common-format`, `add-ticket-api` and `add-ticket-api-board-reads` (declared `blocked_by`); may run alongside `ticket-handler-cli` and `add-ticket-boardui`. A blocker that ends unshipped makes the runner skip its dependents.

```bash
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing --dry-run   # must list the waits above
nohup npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --group ticketing > /tmp/ship-batch-ticketing.log 2>&1 &
npx tsx .pi/skills/ship-batch/scripts/ship-batch.ts --status --group ticketing
```

Before launch: clean `develop` (no conflict or staged foreign work), dashboard reachable with `spawnStrategy: "headless"`, init hook trusted. Questions from the `ship-it` sessions go to the dashboard's question stack; the runner never answers them.

## Impact

- New `packages/ticket-cycle-extension/` (extension entry, `ticket_handling` registration, `ticket_search` module, tests, `AGENTS.md`, README); release wiring (root vitest `projects`; `publish.yml` `PACKAGES`).
- `packages/tix-api/`: one test cross-checking the routing row in `templates/tickets-guide.md`; no other change.
- Users enable the extension through pi `packages[]`; repos without `tickets/` get a clear "not a ticket repository" result. No kb setup is needed.
- Downstream gate (T9): judo-ng `import-jira-tickets` merges only after a release containing this tool.
- Migration: none; the package is new. Rollback: remove it from pi `packages[]` or revert.
- Docs: none - the tool is documented in its package README and its own prompt text; no dashboard page or setting changes.
