# Ticket common — openspec change `add-ticket-common-format`

Status: **openspec change proposed** — [`openspec/changes/add-ticket-common-format`](../openspec/changes/add-ticket-common-format/proposal.md) (format, schemas, templates, format core); the `ticket_handling` tool section (T1–T9) is [`openspec/changes/add-ticket-handling-tool`](../openspec/changes/add-ticket-handling-tool/proposal.md). This is the extended design of both changes: format rationale, measurements and decision history. Where details differ, the changes' `design.md` and specs win.

The data format of `tickets/`: the files, frontmatter, events, schemas and validity rules that every producer writes. Two producers write it:
- the one-time [Jira import](https://github.com/BlackBeltTechnology/judo-ng/blob/develop/docs/jira-ticket-mirror.md), which converts existing JNG tickets into this format;
- the [local ticket cycle](local-ticket-cycle.md) skill (`tix`), which runs the lifecycle afterwards.

Neither producer owns the format; both conform to it, and `tix validate` checks the result.

## Layout

```
tickets/
├── AGENTS.md                 format guide (schema: ticket/guide@1)
├── index.md                  generated cross-ticket table (schema: ticket/index@1); CI on develop only
├── config.yaml               prefix, workflow, types, priorities, relations, comment_themes, modules, search_weights
├── .frontmatter.yaml         validator binding: glob → schema
├── .schema/                  JSON Schemas, one per file kind (guide, index, ticket, relations, comments, attachments)
└── <KEY>/                    one flat folder per ticket; the path never changes, also when the ticket closes
    ├── ticket.md             always: static fields + description, plus state derived from events
    ├── events.jsonl          always: append-only lifecycle events
    ├── relations.md          generated from link events, when links exist
    ├── comments.md           when comments exist
    ├── attachments.md        when attachments exist
    └── attachments/          Git LFS-tracked files (`<attachment id>-<name>`), when file attachments exist
```

Outside `tickets/`, `tix init` writes (merges) two root files: `.gitattributes` (LFS tracking for `tickets/*/attachments/**`) and `.lfsconfig` (`fetchexclude = tickets/**`, plus `url = <url>` when `tix init --lfs-url <url>` names a separate LFS server); see [Attachments](#attachments-git-lfs).

- **Events are the source of truth** for dynamic state (status, assignee, links). One JSON object per line: `{id, ts, actor, op, …}` (`id` = 6 Crockford base32, unique per file, so merges can deduplicate by id), where `op` ∈ `create | move | assign | link | unlink | edit`. Current state = fold over events sorted by `(ts, id)`. Imported events additionally carry `"src": "jira"` (from the Jira changelog) or `"src": "github"` (PR links found at import); see the import design.
- **Static fields** (title, type, priority, parent, components, referenced modules, labels, description) live in `ticket.md`; a change records an `edit` event.
- **Root repo only:** `tickets/` lives in the root repo, never in submodules. One folder per key, one place to look, state current on root develop (no wait for a submodule pointer bump), no private ticket text in public submodules. The submodules a ticket touches are listed in `referenced_modules` (see [Referenced modules](#referenced-modules)).
- **Derived state:** the `ticket.md` frontmatter keys `status`, `status_category`, `assignee`, `updated`, `resolved` and the whole of `relations.md` are the fold of the events. Every producer (the `tix` CLI, the Jira importer) writes them together with the events. kb does not index `.jsonl`, so this is what makes ticket state searchable and filterable. A tree whose derived values disagree with its events is invalid.
- **Closed tickets stay in place.** No archive folder: moving a folder would break every relative link and kb graph edge pointing at it. "Archived" is the state (`done` / `cancelled`).
- **Keys:** imported tickets keep their Jira keys (`JNG-xxxx`). New keys keep the same `<PREFIX>-<number>` scheme: `tix new` takes the next number from develop, and a branch's ticket is renumbered on a collision before merge ([open question 1](#open-questions), decided; random base32 keys rejected).
- `actor` = pi session id or `$USER`; display names only, no emails.
- **People map:** `config.yaml` `people:` maps each canonical display name to its aliases (Jira display name, `$USER` logins, git author names). Every producer writes people (`actor` when it is a person, `reporter`, `assignee`, comment authors, `authors`) as the canonical display name, so filters by person match imported and new tickets alike. An unknown alias is written as is, and `tix validate` warns.
- **External relation targets:** a relation may point to a key that is not a folder in this tree (an issue in another Jira project). Its `link` event carries `url` next to `key`; the filter value is the foreign key; the body link points to the URL instead of `../<KEY>/ticket.md`. A key whose prefix is the repo's own (`config.yaml` `prefix`, plus `JNG` for imported tickets) is always local.

## Files and frontmatter
Every `.md` under `tickets/` carries frontmatter. Frontmatter holds **flat facts you query or filter on**; the body holds the **human rendering** (summaries, full timestamps, prose). Flat because the dashboard kb parser skips nested YAML; flat keys are filter fields for `ticket_search` / `tix list` (e.g. `is_blocked_by` answers "what blocks X").

Rules:
- Only scalars and lists of scalars. No nested maps, no lists of objects.
- `schema: ticket/<kind>@<N>` and `key:` first, then the remaining keys in schema order.
- `title`, not `summary` (kb default searchable key).
- **Dates in frontmatter are date-only `YYYY-MM-DD`, unquoted** (`created: 2026-11-16`). Only date-only values compare as dates in range filters such as "updated since 2026-11-01". Full ISO-8601 UTC timestamps live in the body (facts line). People by display name only.
- **Closed key set:** each schema lists every key and sets `additionalProperties: false`, so an unknown key fails validation. A new key means a new schema version (see [Validation](#validation)).
- **Empty, never `null`:** a schema-required key with no value is written empty (`parent:`, `resolved:`), lists as `[]`. A YAML 1.2 validator reads an empty value as null; the kb parser reads it as `""` and skips it. A literal `null` would be read as the string `"null"`. Optional keys are omitted when empty.
- **`tags` mirrors the grouping keys** with prefixes, lowercase kebab-case, quoted: `component:<name>`, `module:<name>`, `label:<name>`, `theme:<name>`. kb turns only `tags` into graph hub nodes (`has_tag` edges), so `kb_neighbors` on `tag:component:frontend` lists every Frontend ticket. The source keys (`components`, `labels`, `themes`) stay for filtering and display.
- **Relations go both ways on purpose:** frontmatter link keys (`blocks`, `is_blocked_by`, …) in `relations.md` are filter fields (`ticket_search`, `tix list`), not graph edges. Markdown links in the body (`../<KEY>/ticket.md`) are kb graph edges (untyped `references`), walkable with `kb_neighbors`. Every relation therefore appears in both places; the relation type is only available as a filter field.
- `status` is a workflow state from `config.yaml`; `status_category` (`todo | in-progress | done`) maps it for cross-project filtering (see [Workflow](#workflow-data-default-configyaml)). Type and priority are values from `config.yaml`.
- `parent` lives in both `ticket.md` (static field) and `relations.md` (generated relation) — deliberate.
- One `children:` key for sub-tasks and epic children alike; the kind follows from the ticket's `type`.
- No generation timestamps, no tool version.

| File | Frontmatter keys |
|---|---|
| `ticket.md` | `schema`, `key`, `title`, `type`, `priority`, `parent`, `components`, `referenced_modules`, `labels`, `tags`, `fix_versions`, `rank`, `reporter`, `created`; derived: `status`, `status_category`, `resolution`, `assignee`, `updated`, `resolved`; optional: `imported_from`, `aliases` |
| `relations.md` | `schema`, `key`, `parent`, `children`, `changes`, plus one key per relation direction (`blocks`, `is_blocked_by`, `contains`, `is_part_of`, …) — generated |
| `comments.md` | `schema`, `key`, `title` (`Comments on <KEY>`, no summary, so a summary search returns `ticket.md` only), `count`, `authors`, `themes`, `tags`, `first`, `last` |
| `attachments.md` | `schema`, `key`, `count`, `mimes`, `total_bytes` |
| `index.md` | `schema`, `project`, `tickets`, `open`, `done` |
| `AGENTS.md` | `schema`, `title` |

Ticket kb config: none. `tix` never reads or writes `.pi/dashboard/knowledge_base.json`. Ticket markdown indexes as plain text under the repo's own kb config; its sources must cover `tickets/`. `ticket_search` filters on folder state (`ticket.md`, `relations.md`), not on kb keys.

Example (`JNG-6440/ticket.md`, imported):

```markdown
---
schema: ticket/ticket@1
key: JNG-6440
title: "Zeta migration (JNG-6349): upstream issues found while moving rackinspect to the 2026-11-09 judo-versions develop"
type: Bug
priority: Moderate
parent: JNG-6349
components: [ESM, Runtime]
referenced_modules: [judo-meta-psm, judo-tatami, judo-tatami-client]
labels: []
tags: ["component:esm", "component:runtime", "module:judo-meta-psm", "module:judo-tatami", "module:judo-tatami-client"]
fix_versions: []
rank: 3000
reporter: Gábor Flórián
created: 2026-11-16
status: todo
status_category: todo
resolution:
assignee: Róbert Csákány
updated: 2026-11-23
resolved:
imported_from: https://blackbelt.atlassian.net/browse/JNG-6440
---
# Zeta migration (JNG-6349): upstream issues found while moving rackinspect to the 2026-11-09 judo-versions develop

Created 2026-11-16T09:47:28Z · Updated 2026-11-23T14:22:18Z
Parent: [JNG-6349](../JNG-6349/ticket.md)

<description>
```

(Illustrative values for `parent`, `components` and `referenced_modules`.)

Example (`JNG-6450/relations.md`, generated):

```markdown
---
schema: ticket/relations@1
key: JNG-6450
parent: JNG-6440
contains: [JNG-6451]
---
# Relations of JNG-6450

## Parent
[JNG-6440](../JNG-6440/ticket.md): Zeta migration (JNG-6349): upstream issues …

## Links
| relation | key | summary | status |
|---|---|---|---|
| contains | [JNG-6451](../JNG-6451/ticket.md) | YAML pipeline: model version placeholder is not replaced … | done |
```

Body conventions: `ticket.md` = `# <title>`, a facts line with full ISO-8601 UTC timestamps (`Created … · Updated … · Resolved …`, only the ones that exist), a `Parent: [<KEY>](../<KEY>/ticket.md)` line when a parent exists (so `kb_neighbors` from a ticket reaches its parent directly), then the description; `relations.md` = parent, children table (`key | type | summary | status`), links table; `comments.md` = `# Comments on <KEY>`, one `###` heading per comment, oldest first; `attachments.md` = reference table (see [Attachments](#attachments-git-lfs)). Ticket links always point to `../<KEY>/ticket.md`.

### Referenced modules
`referenced_modules` lists the repos a ticket touches, so an agent working in a submodule can find its tickets without tickets living there.

- **Values:** module `name`s from `project-meta.yml` (e.g. `judo-tatami`), plus `judo-ng` for the root repo itself. Sorted, no duplicates. `config.yaml` `modules:` holds the allowed values; judo-ng fills it from `project-meta.yml`.
- **`[]` = not known yet.** A ticket is often filed before anyone knows where the fix goes. A root-only ticket (docs, tooling, skills) lists `[judo-ng]`.
- **Static field:** set by `tix new --module`, changed by `tix edit` (records an `edit` event). Not derived from PR links: a PR shows where code landed, not every module the problem involves. Producers may propose values from PR links (the importer does; see the import design).
- **Not the same as `components`:** components are the 31 Jira grouping labels (ESM, Runtime, …); modules are repos. Both stay.
- **Lookup:** `tix list --module M`, `kb_neighbors tag:module:<name>`, or the `referenced_modules` filter (`ticket_search`). `tix` finds the root repo from inside a submodule (`git rev-parse --show-superproject-working-tree`), so it works from any submodule cwd.
- **Unknown names warn, never fail:** modules get renamed or removed; closed tickets keep the name they had.

### Rank and search weighting
One `rank` key in `ticket.md`; the ticket format stores nothing else for ordering or search.

- **`rank`:** static integer, the team's work order (lower = sooner). Required key, empty when unranked. Non-negative, at most 9007199254740991 (2^53 − 1, schema `maximum`); larger → error (`tix edit --rank` → `usage`). The importer seeds it from the Jira board order of open tickets (active sprint, next sprint, backlog, each by Rank) in steps of 1000, so a ticket fits between two others without renumbering; `tix edit` changes it. A closing ticket keeps its value; closed tickets are ignored by `tix next`.
- **`kb_search` stays unchanged.** Tickets are indexed like any other Markdown, without weighting. Measured: 1.4 ticket files in a default top 10, and 90% of the docs that ranked top 5 without tickets stay in the top 10 ([measurements](#measurements-kb-crowding)). No kb code changes.
- **Ticket search is a submodule of a separate agent tool, `ticket_handling`,** shipped by the `ticket-cycle` package and built on the kb library over the same index. `ticket_handling` is ticket-only and grows by submodules; `ticket_search` is the first. Filters and weighting live in `ticket_search`, not in kb ([requirements](#ticket_handling-requirements)).
- **Why the tool weights itself:** kb has no score weight. Its per-source `priority` only picks which copy survives when identical content appears in several sources (`packages/kb/src/sqlite-store.ts`, exact-content dedup), and its reranker hook (`SearchOpts.reranker`) runs after the result page is cut.

Weights in `tickets/config.yaml` (first matching rule wins, unmatched tickets keep 1.0; values from the [measurements](#measurements-kb-crowding), where the harsher 0.2 / 0.5 lost 8 of 30 closed tickets searched by their own title):

```yaml
search_weights:
  - when: { status_category: done, changes: exists }
    factor: 0.6    # the linked change carries the content
  - when: { status_category: done }
    factor: 0.8    # the ticket is the only record of the why
```

Open tickets keep 1.0, ranked or not: demoting unranked ones showed no measurable gain. `rank` stays available as a condition. Weights only demote: a closed ticket still comes first when nothing open matches better, and reopening needs no extra write (the weight follows `status_category`).

### `ticket_handling` requirements
- **T1 One tool, submodules.** `ticket_handling` is a single agent tool for tickets only. A call names its submodule (`submodule: "ticket_search"`) plus that submodule's parameters; later ticket submodules join the same tool without a new tool name. Submodules share one implementation of index access, folder state and filters, and reuse `tix` code rather than duplicating it.
- **T2 `ticket_search`: same index, same freshness.** Opens the project's kb index through the kb library (no second index) and refreshes it the way `kb_search` does before a query.
- **T3 `ticket_search`: tickets only, one hit per ticket.** A text query is required. Searches `tickets/` (the store's `pathPrefix`); hits in `ticket.md`, `comments.md`, `relations.md` or `attachments.md` of one folder collapse into one result carrying key, title, status, assignee, `rank`, the best-matching file and section, and a snippet. Listing without a query stays with `tix list`.
- **T4 `ticket_search`: filters on ticket fields.** Conditions `eq | in | gte | lte | exists` on `status`, `status_category`, `type`, `priority`, `assignee`, `reporter`, `components`, `labels`, `referenced_modules`, `rank`, `changes`, `created`, `updated`, `resolved`. State comes from the folder's `ticket.md` and `relations.md`, so a hit in `comments.md` is filtered by its ticket's state. The store's `SearchOpts.filters` covers `ticket.md`; the submodule resolves the folder for the other files. Same filter code as `tix list`.
- **T5 `ticket_search`: weighting.** kb score × `search_weights` factor (kb scores are negative, lower = better, so a factor below 1 moves a hit down).
- **T6 Config.** Weights in `tickets/config.yaml`; `tix` writes no kb config; `tix init` does not touch `.pi/dashboard/knowledge_base.json`.
- **T7 Doctrine.** The root `AGENTS.md` "kb first" table gains a row: find a ticket or ask about ticket state → `ticket_handling` (`ticket_search`). `tickets/AGENTS.md` says the same.
- **T8 Tests.** Fixtures from the measurement: every sampled closed ticket searched by its own title is in the `ticket_search` top 10 (30/30); filter cases for each T4 field; a hit in `comments.md` filtered by its ticket's state; an unknown submodule name fails with the list of known ones.
- **T9 Import gate.** `import-jira-tickets` merges only after a `ticket-cycle` release with `ticket_handling` (`ticket_search`), and after the repo's kb sources cover `tickets/`.
- **Not needed (measured):** kb code changes, a separate ticket lane, collapsing ticket files inside `kb_search` (36 ticket files in 25 top-10 lists came from 35 tickets), and special handling for `tickets/index.md` (never in a top 10).

### Measurements (kb crowding)
Run 2026-12-01 with the dashboard kb CLI (`kb index` / `kb search --json`) on three scratch copies of judo-ng's tracked Markdown: A = docs only (4,630 files), B = A + all 6,322 JNG tickets fetched anonymously and written in this format (6,322 `ticket.md`, 1,031 `comments.md`, 3,612 `relations.md`; 23 tickets link an archived change; no attachments), C = B + generated `index.md`. 25 natural doc queries ("how does the yaml pipeline run the generators", "release process for modules", …); "keep" = share of A's top-5 files still in the top 10. Weighting simulated by re-sorting kb's top 60 with the factors applied; the weighted rows show what weighting inside `kb_search` would have bought, which is why `kb_search` stays unweighted.

| Setting | Tickets in top 10 | Doc keep@10 | Closed ticket found by its title (top 10) |
|---|---|---|---|
| B, default search (agents lane quota on) | 1.44 | 0.90 | 30/30 |
| B, `doc_type: doc` (no quota), no weighting | 2.52 | 0.91 | 30/30 |
| B, `doc_type: doc`, first draft 0.2 / 0.5 / 0.8 | 1.08 | 0.95 | 22/30 |
| B, `doc_type: doc`, 0.5 / 0.7 / 0.9 | 1.40 | 0.95 | 29/30 |
| B, `doc_type: doc`, **0.6 / 0.8 / 1.0 (default)** | 1.72 | 0.94 | 30/30 |

- Crowding is moderate, not severe: tickets are 70% of the indexed files but average 1.4–2.5 of the top 10, and 90% of the docs that ranked top 5 without tickets stay in the top 10. The agents lane quota already shields default searches.
- Weighting inside `kb_search` would gain only a few points of doc recall, and harsh factors cost ticket findability; the gentle factors are used for ordering inside `ticket_search`.
- Index cost: 65 s → 145 s full index, 86 MB → 116 MB database.
- `index.md` with key, type, title and status of every ticket is 628 KB. The import reports its size and sets no budget for it (see the import design).
- Limits: queries written by hand (not a gold set), comments only as returned by Jira search (first page), no attachments, `referenced_modules` empty.

### Tickets point to openspec changes
New tickets carry the problem; the openspec change carries the design. The ticket stays short and points to the change, so kb searches about how something works land on the change (proposal, design, specs) rather than on a ticket that repeats it. This keeps new tickets from adding to the [kb crowding](#open-questions); for imported tickets the measured crowding is acceptable as is.

- **Ticket body = problem only:** background, problem, acceptance criteria, evidence (inline excerpts, attachments). Analysis, design options and decisions go into the change's `proposal.md` / `design.md`, not into the ticket body or comments.
- **Link to the change:** a ticket worked through openspec gets a `link` event with `change: <name>` (`tix link KEY --change <name>`, set by `openspec-propose` / `feature-propose`). The change's `proposal.md` carries `ticket: KEY` back. One ticket may link several changes (one per module of a feature); a change belongs to one ticket.
- **`relations.md` lists the changes:** frontmatter `changes: [<name>, …]` (filter field) and a `## Changes` table in the body with a Markdown link to each change's current `proposal.md` (a kb graph edge, walkable with `kb_neighbors`). The change may live in the root repo or a submodule (`../../<module path>/openspec/changes/<name>/proposal.md`).
- **Archiving moves the link target:** `openspec-archive-change` moves the change to `openspec/changes/archive/<date>-<name>/`. The archive step regenerates `relations.md` so the link points to the archived path, then adds a one-line `resolution` comment and closes the ticket (see the [local ticket cycle](local-ticket-cycle.md)). The full summary stays in the archived change.
- **Tickets without a change** (small fixes, cancelled tickets, ideas) keep their content in the ticket. The rule targets tickets that go through openspec.

### Comments
- **One `comments.md` per ticket folder**, present only when the ticket has at least one comment.
- **One heading per comment**, so kb can index each comment as its own section: `### <YYYY-MM-DD HH:MM> · <author> · <id>`, with id `c-<jira id>` (imported) or `n-<6 Crockford base32>` (new, collision-free across branches).
- Optional theme line directly under the heading: `themes: decision, test`. Themes come from `config.yaml` `comment_themes:`; each `pattern` is `|`-separated literal phrases, not regex (≤ 200 chars, ≤ 32 phrases), matched case-insensitively as whole words (e.g. `decision`, `test`, `resolution`, `evidence`, `question`, `pr`, `wontfix`); a producer may add themes on top (`tix note --theme`). No rule match → no theme line.
- **`themes:` value is free-form:** theme missing from `comment_themes` → warning, never error. Old comments stay valid when themes are removed or renamed. `tix note --theme X` with unconfigured `X` → `unknown-value`, nothing written (write-time rule only). Themes only feed kb retrieval (`theme:<name>` tag hubs via `tags`).
- **Append-only, immutable:** comments are never edited; to correct one, append a new one. That keeps every merge a union by id.
- Comments with less than 100 characters of body text are merged by kb into the previous section (`MIN_CHUNK_CHARS`), together with their heading, so they stay searchable (date, author, id included) without a hit of their own. Accepted as is.

Example (`JNG-3459/comments.md`):

```markdown
---
schema: ticket/comments@1
key: JNG-3459
title: "Comments on JNG-3459"
count: 10
authors: [Róbert Csákány, Gábor Flórián, pi-agent]
themes: [decision, resolution, test]
tags: ["theme:decision", "theme:resolution", "theme:test"]
first: 2021-03-02
last: 2026-11-24
---
# Comments on JNG-3459

### 2021-03-02 10:11 · Róbert Csákány · c-120901
themes: decision

<ADF → markdown>

### 2026-11-24 09:05 · pi-agent · n-4F9KQ2
themes: resolution

Archived openspec change `jsl-fix-x`; see `openspec/changes/archive/…`.
```

### Validation
- A **separate, generic dashboard skill** validates markdown frontmatter against JSON Schema per glob rule. It knows nothing about tickets and is reusable (openspec `proposal.md`, `SKILL.md`, …).
- The `ticket/<kind>@N` JSON Schemas are committed to `tickets/.schema/`, so CI validates without any tool installed. They are published by the `ticket-cycle` package in `pi-agent-dashboard` ([open question 5](#open-questions), decided).
- Binding is double: glob rules in `tickets/.frontmatter.yaml` (presence cannot be skipped) + the `schema:` key in each file (self-describing, versioned). The validator checks they agree.

```yaml
# tickets/.frontmatter.yaml
root: tickets
closed: true                      # any .md not matched below is an error
rules:
  - { glob: "AGENTS.md",          schema: .schema/guide@1.json }
  - { glob: "index.md",           schema: .schema/index@1.json }
  - { glob: "*/ticket.md",        schema: .schema/ticket@1.json }
  - { glob: "*/relations.md",     schema: .schema/relations@1.json }
  - { glob: "*/comments.md",      schema: .schema/comments@1.json }
  - { glob: "*/attachments.md",   schema: .schema/attachments@1.json }
checks:
  key_matches_folder: true        # frontmatter key == parent folder name
  schema_key_matches_rule: true   # `schema:` value == the rule's schema id
```

- Referenced local tickets must exist as folders: after the import every JNG ticket lives in `tickets/`, so a dangling `../<KEY>/ticket.md` link is an error. Exception: local target with `url` and no folder → warning (e.g. Jira ticket deleted or forbidden, 404/403). External targets (other prefixes) must carry a `url` instead (see [Layout](#layout)). Key format `^[A-Z][A-Z0-9]+-[0-9A-Z]+$`.
- Schemas are closed (`additionalProperties: false`): only listed keys are valid.
- Versioning: breaking change or new key → `@2`. Tickets can no longer be regenerated from Jira, so a schema bump ships with a migration step (`tix migrate`); the validator accepts both versions during the switch.
- YAML pitfalls: dates unquoted `YYYY-MM-DD`; keys, tags and strings with special characters quoted; no `null` (empty value instead). Validator parses YAML 1.2 (no `NO`/`ON` booleans, no implicit timestamps, so dates stay strings checked with `format: date`).

### Validity rules
A conforming `tickets/` tree satisfies all of the following; `tix validate` checks them in CI and pre-commit:
- frontmatter valid against the schema bound by `.frontmatter.yaml`, and `schema:` agrees with the rule;
- every `events.jsonl` line parses; ids unique per file; `move` events follow the `config.yaml` transitions, except events with `"src"` set (imported);
- derived values (`ticket.md` derived keys, `relations.md`, `comments.md` / `attachments.md` frontmatter) match their sources;
- comment and attachment ids unique per file; comments never edited;
- local target (prefix = `config.yaml` `prefix` or in `local_prefixes`) without folder → error without `url`, warning with `url` (e.g. Jira ticket deleted or forbidden, 404/403); external targets (other prefixes) carry a `url`; keys unique and matching their folder;
- every linked change resolves to `openspec/changes/<name>/` or `openspec/changes/archive/<date>-<name>/` in the root repo or a submodule (warning, not error: the submodule may be uninitialized);
- people resolve through the `config.yaml` `people:` map (warning, not error);
- `referenced_modules` values resolve through the `config.yaml` `modules:` list (warning, not error);
- comment `themes:` values stay within `comment_themes` (warning, not error);
- every `attachments/` row's `sha256` and `size` equal the LFS pointer's oid and size, and the file exists (as pointer or content) at the row's path; checked without downloading (reads the pointer; hashes the file if it is smudged);
- no conflict markers; `index.md` changed only by the CI reindex on develop.

### Determinism (clean diffs)
- No generation timestamps anywhere (incl. `index.md`).
- Stable ordering: events by `(ts, id)`, relations by relation then key, comments and attachments by `(created, id)`.
- UTC timestamps (date-only in frontmatter, full ISO-8601 in the body); display names only for people (never emails).

## Workflow data (default `config.yaml`)
`todo → in-progress → in-review → done`, plus `blocked` (from/to any open state) and `cancelled` (terminal). States and transitions are configurable per repo.

`status_category` mapping: `todo` → `todo`; `in-progress`, `in-review`, `blocked` → `in-progress`; `done`, `cancelled` → `done`.

The states, transitions and `status_category` map are data in `config.yaml`; the importer maps Jira statuses onto them, and `tix move` enforces the transitions.

## Attachments: Git LFS
**Files live in the ticket folder, tracked by Git LFS; clones and CI get pointer files only.** One backend for all file attachments, screen recordings included; any type.

| Artifact | Handling |
|---|---|
| Local file (screenshot, recording, log, archive, model export, …) | Copied to `tickets/<KEY>/attachments/`, tracked by Git LFS; recorded as a relative `attachments/…` path |
| File already in the monorepo (`.model`, `.java`, `.yaml`, …) | `repo:<path>@<sha>` reference — the commit pins the exact version; no upload |
| Small text evidence (log excerpt, stack trace, snippet) | Inline in the `ticket.md` body as a fenced code block |
| Something already published (GitHub PR/issue, release asset) | External URL reference |

- **No attachment config:** `config.yaml` has no attachments key. Tracking comes from the root `.gitattributes` line `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text`, written (merged) by `tix init`.
- **Path:** `tickets/<KEY>/attachments/<attachment id>-<sanitized file name>`, e.g. `tickets/JNG-6440/attachments/58123-screenshot.png`. Attachment id `a-<6 Crockford base32>` for new files, the Jira attachment id for imported ones. Stable, readable, collision-free across branches.
- **Pointer files only by default:** `tix init` also commits a root `.lfsconfig` with `[lfs] fetchexclude = tickets/**`, so clone, checkout and CI (`actions/checkout` has `lfs: false` by default anyway) never download attachment bytes. `tix fetch KEY <id>` pulls one file on demand.
- **LFS server:** plain Git LFS on any LFS server. Default: the git host's own LFS. Optional separate server: `tix init --lfs-url <url>` writes `url = <url>` into the same committed `.lfsconfig` `[lfs]` section, next to `fetchexclude = tickets/**`; git-lfs then sends every LFS object of the repo to that server (e.g. a self-hosted Gitea), while the git repo itself stays where it is. Without `--lfs-url`, `.lfsconfig` holds only `fetchexclude`.
- **Files are immutable:** an existing path is never overwritten; every file has its `sha256`, size and MIME type recorded. The LFS pointer carries `oid sha256:<hex>` and `size`, so integrity comes for free: `tix validate` compares the row with the pointer without downloading. Attach and fetch commands: see the [local ticket cycle](local-ticket-cycle.md#attachments).
- `attachments.md` table: `id | file | location | size | type | sha256 | author | created`. `location` is the relative path `attachments/<id>-<name>`, `repo:<path>@<sha>` or a URL. Frontmatter stays flat (`count`, `mimes`, `total_bytes`).
- Inline references in ticket or comment bodies are relative Markdown links `attachments/<id>-<name>` (same folder), not image embeds: a clone holds pointer files, so an embed would render broken locally. When the objects live on the git host, GitHub's web UI resolves the link for repo readers; with a separate LFS server the git host shows only the pointer, and `tix fetch` is the way to read the file.
- **Access:** attachments have the LFS server's access. By default that is the git host's, the same as the repo (the judo-ng root repo is private): read = repo read, write = repo push, no separate groups, service accounts or IAM. When `lfs.url` is set, the separate server's access applies; git-lfs authenticates through the normal git credential helper for that host (e.g. a personal access token), needed only for `tix attach` (push) and `tix fetch`. CI never needs it, because CI checks out pointers only.
- kb is unchanged: it indexes Markdown only; LFS files and pointers are not indexed.

### LFS policy
- LFS tracking pattern (`.gitattributes`) and `.lfsconfig` (`fetchexclude = tickets/**`, plus `url` for a separate LFS server) are committed by `tix init`.
- Files are immutable: never overwritten.
- **Every attachment is permanent.** LFS objects cannot practically be deleted from GitHub once pushed (removing the file from git does not free the object; deletion needs the repo deleted or GitHub support). On a separate LFS server deletion is the operator's choice, but the rule stays: treat every attachment as permanent. Content scan (secrets, personal data) happens **before** a file is staged or pushed.
- Quota and cost are owned by whoever runs the LFS server: the GitHub org admin by default (GitHub bills LFS storage and bandwidth per org plan), the separate server's operator otherwise. Volume: ~2.3 GB stored at import (1,223 files, max 73 MB; recordings 176 files / 1.86 GB) plus low growth (49 uploads in 2025, 10 in 2026); bandwidth only for on-demand `tix fetch` thanks to `fetchexclude`. GitHub's per-file limit is 2 GB (Free/Pro). The LFS server's quota/cost must be confirmed before the import.
- **Backup:** with a separate LFS server, that server holds the only copy of the attachment bytes (the git host has pointers only), so it needs its own backup.

## Open questions
1. ~~Key scheme for new tickets~~ — decided: keep `JNG-<number>`. The 90 submodule PR title checks, `feature/JNG-xxxx_*` branches, commit subjects and the `JNG-\d+` patterns in `judoctl` stay as they are. `tix new` takes the next number from develop; on a collision before merge the branch's ticket is renumbered. Random base32 keys rejected because every `\d+` pattern would have to change.
2. ~~Submodules~~ — decided: `tickets/` only in the root repo. Per-submodule tickets would hide behind uninitialized submodules, lag behind root develop until the pointer bump, give cross-module tickets no single home, need a global key lookup across ~100 repos and put private ticket text into public submodules. Each ticket lists the repos it touches in `referenced_modules` (see [Referenced modules](#referenced-modules)).
3. ~~Derived state in `ticket.md`~~ — decided: the fold of the events is written into the `ticket.md` frontmatter (and `relations.md`), so agents read ticket state through kb and the frontmatter. The keys are required by the schema, so they are present from creation or import on (empty when unknown); producers only update their values (see [Files and frontmatter](#files-and-frontmatter)).
4. ~~kb crowding~~ — decided after measuring (see [Measurements](#measurements-kb-crowding)): `kb_search` stays unchanged; ticket search, filters and weighting go into the `ticket_search` submodule of a separate `ticket_handling` tool built on the kb library ([requirements](#ticket_handling-requirements) T1–T9). Background: 6,322 tickets (~11k indexed files) share the kb `doc` lane with ~4,600 indexed docs. New tickets stay small by pointing to their openspec change (see [Tickets point to openspec changes](#tickets-point-to-openspec-changes)). That does not help the ~5,300 imported closed tickets: only 23 tickets link one of the 218 archived changes (all from 2025-12 on). For those, the measured crowding did not justify changing kb; `ticket_search` orders closed tickets below open ones.
5. ~~Where ticket common lives~~ — decided: in `pi-agent-dashboard`, as its own openspec change (schemas shipped with or next to the `ticket-cycle` package), so the format, `tix validate` and `tix migrate` version together. The change goes through the dashboard planning pipeline (`plan-proposal`: artifacts → doubt-driven-review → scenario-design fold) before any implementation; this document is its input. judo-ng consumes the published schemas (the importer validates against them).
6. ~~Backlog order~~ — decided: one static `rank` integer in `ticket.md`, seeded by the importer from the Jira board order and changed by `tix edit`; kb derives search weight from it and the state through configured rules, no separate search field (see [Rank and search weighting](#rank-and-search-weighting)). `tix next` orders by priority, then `rank`. Ties into [local ticket cycle](local-ticket-cycle.md#open-questions) open question 3.
7. ~~Attachment storage~~ — decided: Git LFS in the root repo, access = the LFS server's access (the git host's by default, a separate server's via `lfs.url`; see [Attachments](#attachments-git-lfs)); GCS bucket rejected in favour of Git LFS. Remaining check, not a design question: the LFS server's quota/cost covers ~2.3 GB plus growth.
