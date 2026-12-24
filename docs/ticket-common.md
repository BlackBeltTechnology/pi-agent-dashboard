# Ticket common — openspec changes `add-ticket-common-format`, `add-ticket-api`, `ticket-handler-cli`, `add-ticket-handling-tool`, `add-ticket-boardui`

Status: **`add-ticket-common-format` implemented in `packages/tix-api`; `ticket-handler-cli` (`tix` CLI) built in `packages/tix`; `add-ticket-handling-tool` (`ticket_handling` agent tool) built in `packages/ticket-cycle-extension`; other changes still proposals** —
[`add-ticket-common-format`](../openspec/changes/archive/2026-12-22-add-ticket-common-format/proposal.md) (format, schemas, templates, format core),
[`add-ticket-api`](../openspec/changes/archive/2026-12-23-add-ticket-api/proposal.md) (operations + search, `@blackbelt-technology/tix-api`),
[`ticket-handler-cli`](../openspec/changes/archive/2026-12-23-ticket-handler-cli/proposal.md) (`tix` CLI),
[`add-ticket-handling-tool`](../openspec/changes/archive/2026-12-23-add-ticket-handling-tool/proposal.md) (`ticket_handling` agent tool),
[`add-ticket-boardui`](../openspec/changes/add-ticket-boardui/proposal.md) (read-only board).
This document is the extended design: format rationale, measurements and decision history. Where details differ, the changes' `design.md` and specs win.

Packages:
- `@blackbelt-technology/tix-api` (`packages/tix-api`): format core at root export (from `add-ticket-common-format`), operations + search at `./api` (from `add-ticket-api`). No kb dependency, no pi extension. Runtime deps `yaml`, `ajv`, `ajv-formats`. Manual npm publish.
- `@blackbelt-technology/tix` (`packages/tix`): CLI only, depends on the exact same version of `tix-api`.
- `@blackbelt-technology/pi-dashboard-ticket-cycle-extension` (`packages/ticket-cycle-extension`): `ticket_handling` tool, thin caller of `tickets.search`.
- `@blackbelt-technology/pi-dashboard-ticket-boardui-plugin` (`packages/ticket-boardui-plugin`): read-only board, thin caller of the API.
- `tix search`, `ticket_search` and the board share the API's index and ranking.

The data format of `tickets/`: the files, frontmatter, events, schemas and validity rules that every producer writes. Two producers write it:
- the one-time [Jira import](https://github.com/BlackBeltTechnology/judo-ng/blob/develop/docs/jira-ticket-mirror.md), which converts existing JNG tickets into this format;
- the [local ticket cycle](local-ticket-cycle.md) skill (`tix`), which runs the lifecycle afterwards.

Neither producer owns the format; both conform to it, and `tix validate` checks the result.

Importer expectations:
- emit `create` (status only) at Jira `created` when possible, plus `assign` at same instant for initial assignee;
- synthesize history so fold matches Jira end state;
- write both relation events (one per folder), `from` on every `move`;
- emit kb-safe frontmatter.

DOX follow-up: [issue #1379](https://github.com/BlackBeltTechnology/pi-agent-dashboard/issues/1379).

## Layout

```
tickets/
├── AGENTS.md                 format guide (schema: guide)
├── config.yaml               prefix, local_prefixes, workflow, resolutions, types, priorities, relations, comment_themes, modules, people, bots, search_weights, optional key_roles
├── .frontmatter.yaml         binding: glob → schema (also events.jsonl lines and config.yaml)
├── .schema/                  repo-owned JSON Schemas, one per kind: guide, ticket, relations, comments, attachments, event, config, binding
└── <KEY>/                    one flat folder per ticket; the path never changes, also when the ticket closes
    ├── ticket.md             always: static fields + description, plus state derived from events
    ├── events.jsonl          always: append-only lifecycle events
    ├── relations.md          generated from link events, when relation/change/PR/commit links exist
    ├── comments.md           when comments exist
    ├── attachments.md        when attachments exist
    └── attachments/          Git LFS-tracked files (`<attachment id>-<name>`), when file attachments exist
```

`tickets/index.md` is **not** part of the format (dropped 2026-12-18; no generated cross-ticket index, no `tix index`, no CI reindex).

Outside `tickets/`, `tix init` writes (merges) root files: `.gitignore` lines `tickets/.lock`, `tickets/**/.*.tix-tmp`, `tickets/**/.DS_Store`, `tickets/**/Thumbs.db`; `.gitattributes` lines `tickets/** text eol=lf`, `tickets/*/events.jsonl merge=union`, `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text`; `.lfsconfig` `[lfs] fetchexclude = tickets/**` plus `url = <url>` when `tix init --lfs-url <url>` names a separate LFS server; see [Attachments](#attachments-git-lfs).

- **Events are the source of truth** for dynamic state (status, assignee, links). One JSON object per line: `{id, ts, actor, op, …}` (`id` = 6 Crockford base32, unique per file, so merges can deduplicate by id), where `op` ∈ `create | move | assign | link | unlink | edit`. Event lines carry no version key. Current state = fold over events sorted by parsed instant, then `id`, `create` first. `create` carries only `status`; `move` carries `from`, `to`, optional `resolution`; `link` targets: relation + key (+ optional `url`), `change` + `path`, `pr`, `commit` + `url`. Imported events additionally carry `"src": "jira"` or `"src": "github"`. See [`add-ticket-common-format` spec](../openspec/specs/ticket-common-format/spec.md).
- **Static fields** (title, type, priority, components, referenced modules, labels, description) live in `ticket.md`; a change records an `edit` event. `parent` is derived from the folded `parent` link, never static.
- **Root repo only:** `tickets/` lives in the root repo, never in submodules. One folder per key, one place to look, state current on root develop (no wait for a submodule pointer bump), no private ticket text in public submodules. The submodules a ticket touches are listed in `referenced_modules` (see [Referenced modules](#referenced-modules)).
- **Derived state:** the `ticket.md` frontmatter keys `status`, `status_category`, `resolution`, `assignee`, `parent`, `updated`, `resolved` and the whole of `relations.md` are the fold of the events. Derivation reads only the ticket's own folder and `config.yaml`; `relations.md` renders no neighbour title or status. Every producer writes derived state together with the events. A tree whose derived values disagree with its events is invalid.
- **Closed tickets stay in place.** No archive folder: moving a folder would break every relative link and kb graph edge pointing at it. "Closed" is a `done`-category state (`done`, `not-planned`, `duplicate` in the template).
- **Keys:** imported tickets keep their Jira keys (`JNG-xxxx`). New keys keep `<PREFIX>-<number>`, matching `^[A-Z][A-Z0-9]*-[1-9][0-9]{0,14}$`; local when the prefix is `config.yaml` `prefix` or in `local_prefixes`. `tix new` takes max over the working tree, the base ref's `tickets/`, and the clone's key reservations, plus one. Renumbering applies only to tickets not on the base branch: the producer rewrites that folder, and references in other folders change only by appended `unlink` old + `link` new events. A folder on the base branch never moves. See [open question 1](#open-questions).
- **`actor`** = person display name, configured bot name, or lowercase-UUID session id (`PI_SESSION_ID`). Display names only, no emails.
- **People map:** `config.yaml` `people:` maps each canonical display name to its aliases (Jira display name, `$USER` logins, git author names); `bots:` lists non-person authors. Producers write people as the canonical display name. An unknown name warns, never fails; a value containing `@` is an error.
- **External relation targets:** a relation may point to a key that is not a folder in this tree. Its `link` event carries `url` next to `key`; the body link points to the URL instead of `../<KEY>/ticket.md`. A local-prefix target without a folder is valid only with `url` (warning); without `url` it is an error.

## Files and frontmatter
Every `.md` under `tickets/` carries frontmatter. Frontmatter holds **flat facts you query or filter on**; the body holds the **human rendering**. Flat because the dashboard kb parser skips nested YAML; flat keys are filter fields for `ticket_search` / `tix list` / `tix search`.

Rules (normative in the format spec):
- Only scalars and lists of scalars. No nested maps, no lists of objects.
- `schema: <kind>` and `key:` first (no `@N` version; e.g. `schema: ticket`), then remaining keys in the repo `ticket.json` property order.
- `title`, not `summary`.
- **Dates in frontmatter are date-only `YYYY-MM-DD`, unquoted** (`created: 2026-11-16`). Full ISO-8601 UTC timestamps live in the body facts line. People by display name only.
- **Closed key set:** each schema sets `additionalProperties: false`; unknown keys fail validation. Repo schemas are editable; core keys, order and types stay fixed by the format core.
- **Empty, never `null`:** required key with no value is written empty (`parent:`, `resolved:`), lists as `[]`. Optional keys omitted when empty. YAML `null`/`~`, anchors/aliases, nested maps, quoted dates and non-canonical plain scalars are errors.
- **kb-safe profile:** one line per key; no single quotes, no escaped quotes, no ` #` inside a plain scalar; inline lists only when item values contain no `,`, `#`, `"`, `'`; strings normalised (`"` → `'`, `\` → `/`, control chars → space, edge whitespace trimmed). Validator parses YAML 1.2 (no implicit timestamps; dates checked with `format: date`).
- **`tags` mirrors grouping keys** with prefixes, lowercase kebab-case, each item double-quoted: `component:<name>`, `module:<name>`, `label:<name>`, `theme:<name>`. Only `tags` become kb graph hub nodes; source keys stay for filtering.
- **Relations are two link events** (one per folder) and appear twice in the files: frontmatter link keys (`blocks`, `is_blocked_by`, …) in `relations.md` are filter fields; Markdown links in the body (`../<KEY>/ticket.md`) are kb graph edges. `parent`/`child` are built in; `parent` is single-valued.
- `status` is a workflow state from `config.yaml`; `status_category` (`todo | in-progress | done`) maps it for cross-project filtering. Type, priority, resolution are values from `config.yaml`.
- One `children:` key for sub-tasks and epic children alike; the kind follows from the ticket's `type`.
- No generation timestamps, no tool version, no generation tool name.
- Static lists of `ticket.md` (`components`, `referenced_modules`, `labels`, `fix_versions`, `aliases`): sorted by code unit, no duplicates; else `schema-value`.

| File | Frontmatter keys (in order) |
|---|---|
| `ticket.md` | `schema`, `key`, `title`, `type`, `priority`, `components`, `referenced_modules`, `labels`, `tags`, `fix_versions`, `rank`, `reporter`, `created`; derived: `parent`, `status`, `status_category`, `resolution`, `assignee`, `updated`, `resolved`; optional: `imported_from`, `aliases` |
| `relations.md` | `schema`, `key`, `parent`, `children`, `changes`, `prs`, `commits`, then one list key per active relation direction (ordered by `compareStrings`) — generated |
| `comments.md` | `schema`, `key`, `title` (`Comments on <KEY>`, no summary, so a summary search returns `ticket.md` only), `count`, `authors`, `themes`, `tags`, `first`, `last` |
| `attachments.md` | `schema`, `key`, `count`, `mimes`, `total_bytes` |
| `AGENTS.md` | `schema`, `title` |

Ticket kb config: none. `tix` never reads or writes `.pi/dashboard/knowledge_base.json`. Ticket markdown may be indexed by the repo's own kb config; `kb_search` stays unchanged. `ticket_search` / `tix search` filter on folder state (`ticket.md`, `relations.md`), not on kb keys, and search their own ticket index.

Example (`JNG-6440/ticket.md`, imported; illustrative values for `parent`, `components`, `referenced_modules`):

```markdown
---
schema: ticket
key: JNG-6440
title: "Zeta migration (JNG-6349): upstream issues found while moving rackinspect to the 2026-11-09 judo-versions develop"
type: Bug
priority: Moderate
components: [ESM, Runtime]
referenced_modules: [judo-meta-psm, judo-tatami, judo-tatami-client]
labels: []
tags: ["component:esm", "component:runtime", "module:judo-meta-psm", "module:judo-tatami", "module:judo-tatami-client"]
fix_versions: []
rank: 3000
reporter: Gábor Flórián
created: 2026-11-16
parent: JNG-6349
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

Example (`JNG-6450/relations.md`, generated):

```markdown
---
schema: relations
key: JNG-6450
parent: JNG-6440
children: []
changes: []
prs: [https://github.com/BlackBeltTechnology/judo-ng/pull/123]
commits: [judo-ng@3f2a9c1]
contains: [JNG-6451]
---
# Relations of JNG-6450

## Parent
[JNG-6440](../JNG-6440/ticket.md)

## Children
- [JNG-6451](../JNG-6451/ticket.md)

## Links
| relation | key |
|---|---|
| contains | [JNG-6451](../JNG-6451/ticket.md) |

## Pull requests
- https://github.com/BlackBeltTechnology/judo-ng/pull/123

## Commits
- [judo-ng@3f2a9c1](https://github.com/BlackBeltTechnology/judo-ng/commit/3f2a9c1)
```

Body conventions: `ticket.md` = `# <title>`, blank line, facts line (`Created <c> · Updated <ts> · Resolved <ts>`, only present ones; `<c>` = `create` `ts`, else date-only `created`), `Parent: [<KEY>](../<KEY>/ticket.md)` line when a parent exists, then description. `relations.md` = `## Parent`, `## Children`, `## Links`, `## Changes`, `## Pull requests`, `## Commits`, only non-empty sections, in that order. `comments.md` = `# Comments on <KEY>`, one `###` heading per comment, oldest first. `attachments.md` = reference table (see [Attachments](#attachments-git-lfs)). Ticket links always point to `../<KEY>/ticket.md`.

### Referenced modules
`referenced_modules` lists the repos a ticket touches, so an agent working in a submodule can find its tickets without tickets living there.

- **Values:** module `name`s from `project-meta.yml` (e.g. `judo-tatami`), plus `judo-ng` for the root repo itself. Sorted, no duplicates. `config.yaml` `modules:` holds the allowed values; judo-ng fills it from `project-meta.yml`.
- **`[]` = not known yet.** A ticket is often filed before anyone knows where the fix goes. A root-only ticket (docs, tooling, skills) lists `[judo-ng]`.
- **Static field:** set by `tix new --module`, changed by `tix edit` (records an `edit` event). Not derived from PR links; producers may propose values from PR links (the importer does).
- **Not the same as `components`:** components are the 31 Jira grouping labels (ESM, Runtime, …); modules are repos. Both stay.
- **Lookup:** `tix list --module M`, `ticket_search` / `tix search` filter `referenced_modules`, or `kb_neighbors tag:module:<name>` when kb indexes tickets. `tix` finds the root repo from inside a submodule (`git rev-parse --show-superproject-working-tree`), so it works from any submodule cwd.
- **Unknown names warn, never fail:** modules get renamed or removed; closed tickets keep the name they had.

### Rank and search weighting
One `rank` key in `ticket.md`; the ticket format stores nothing else for ordering or search.

- **`rank`:** static integer, the team's work order (lower = sooner). Required key, empty when unranked. Non-negative, at most 9007199254740991 (2^53 − 1); larger → error (`tix edit --rank` → `usage`). The importer seeds it from the Jira board order of open tickets (active sprint, next sprint, backlog, each by Rank) in steps of 1000; `tix edit` changes it. A closing ticket keeps its value; closed tickets are ignored by `tix next`.
- **`kb_search` stays unchanged.** Tickets are indexed like any other Markdown, without weighting. Measured for the earlier kb-based plan: 1.4 ticket files in a default top 10, and 90% of the docs that ranked top 5 without tickets stay in the top 10 ([measurements](#measurements-kb-crowding)). No kb code changes.
- **Ticket search is ticket-specific, in the API.** `tickets.search` in `@blackbelt-technology/tix-api/api` keeps a private SQLite FTS5 index at `<git-dir>/tix/search.db`, one entry per ticket (key, title, description, comments; events, relations, attachments not indexed). Updated at the start of each search; no setup, no kb index, no kb dependency. Tree mode or unusable file → temporary in-memory index. `tix search`, `ticket_search` and any other caller share it ([`add-ticket-api` A5](../openspec/changes/archive/2026-12-23-add-ticket-api/design.md)). Evidence: [`add-ticket-api` design A5 Evidence](../openspec/changes/archive/2026-12-23-add-ticket-api/design.md#a5-a-ticket-specific-index-inside-the-api-durable).
- **Weights:** BM25 × the ticket's `search_weights` factor (first matching rule wins, unmatched = 1.0); title weight 12, other fields 1, fixed in code. Default rules (values from the [measurements](#measurements-kb-crowding), where the harsher 0.2 / 0.5 lost 8 of 30 closed tickets searched by their own title):

```yaml
search_weights:
  - when: { status_category: done, changes: { exists: true } }
    factor: 0.6    # the linked change carries the content
  - when: { status_category: done }
    factor: 0.8    # the ticket is the only record of the why
```

Open tickets keep 1.0. `search_weights` uses the one condition evaluator shared with `tix list` / `ticket_search` filters. Weights only demote: a closed ticket still comes first when nothing open matches better, and reopening needs no extra write (the weight follows `status_category`).

### `ticket_handling` requirements
- **T1 One tool, submodules.** `ticket_handling` is a single agent tool for tickets only, shipped by `@blackbelt-technology/pi-dashboard-ticket-cycle-extension` (`packages/ticket-cycle-extension`). A call names its submodule (`{submodule: "ticket_search", args: {...}}`); later ticket submodules join the same tool without a new tool name. An unknown submodule fails with the list of known ones; `args` are checked against the submodule schema in `execute`. Submodules reach tickets only through `@blackbelt-technology/tix-api/api` (`tickets.search`), not kb and not files directly.
- **T2 `ticket_search`: API-owned ticket index.** Searches the ticket API's private SQLite FTS5 index (`<git-dir>/tix/search.db`, one entry per ticket), updated at the start of each search. No kb index, no kb setup, no separate index to manage. When the update cannot complete in time, returns the notice `index-stale`. (Supersedes the earlier kb-index plan; see [open question 4](#open-questions).)
- **T3 `ticket_search`: tickets only, one hit per ticket.** A non-empty query is required (empty query points to `tix list`). One result per ticket with `key`, `title`, `status`, `status_category`, `assignee`, `rank`, matching `field` and `snippet`. `limit` default 10, clamped to `[1, 50]` by the tool (never rejected). Damaged tickets are skipped and counted in one warning naming `tix validate`. Listing without a query stays with `tix list`.
- **T4 `ticket_search`: filters on ticket fields.** Filters `{field, op, value}` with `eq | in | gte | lte | exists` on `status`, `status_category`, `type`, `priority`, `assignee`, `reporter`, `components`, `labels`, `referenced_modules`, `rank`, `changes`, `created`, `updated`, `resolved`, `parent`, `has_comments`, `theme`. `gte`/`lte` only on `rank` and dates; `has_comments` only `eq`; `theme` only `eq` and `in`. Evaluated on each ticket's current folder state through the format core's condition evaluator; same filters as `tix list` and `tix search`. Former names and people aliases resolve with a warning; values outside configured lists warn. `changes` matches stored change paths.
- **T5 `ticket_search`: ordering.** Key match first, then full-title match, then tickets containing all query terms as typed, then other word forms/prefixes, then partial matches to fill the page; within steps 2–4 BM25 × `search_weights` factor. Fixed weights: title 12, other fields 1. Case- and accent-insensitive; FTS5 syntax in the query is treated as text.
- **T6 Config.** Weights in `tickets/config.yaml`; `tix` writes no kb config and derives no kb facet keys; `tix init` does not touch `.pi/dashboard/knowledge_base.json`.
- **T7 Doctrine.** `ticket_handling` declares a prompt snippet and guideline: find a ticket or ask about ticket state → `ticket_handling` (`ticket_search`), taking precedence over the generic "kb_search first" rule for ticket questions; `kb_search` stays for how things work. The `tickets/AGENTS.md` guide template carries the matching routing row (owned by `add-ticket-common-format`). The consumer root `AGENTS.md` row belongs to the consumer repo (judo-ng).
- **T8 Tests.** Measurement-derived search tests belong to the API: recall by title, key and mixed words on a real sample. Tool tests cover arguments, limit, root/mode (`TIX_ROOT` tree mode, else session cwd git mode), filters passed unchanged, result text/details, notices/warnings/errors, untrusted marking, doctrine.
- **T9 Import gate.** `import-jira-tickets` merges only after a release containing `@blackbelt-technology/pi-dashboard-ticket-cycle-extension` (and the ticket API/CLI packages it depends on). The earlier second condition ("kb sources cover `tickets/`") is dropped: the search no longer uses kb.
- **Not needed (measured):** kb code changes, a separate ticket lane, collapsing ticket files inside `kb_search` (36 ticket files in 25 top-10 lists came from 35 tickets), and special handling for a generated `index.md` (never in a top 10; `index.md` later dropped from the format).

### Measurements (kb crowding)
Measured 2026-12-01 for the earlier kb-based plan (dashboard kb CLI `kb index` / `kb search --json`): three scratch copies of judo-ng's tracked Markdown, A = docs only (4,630 files), B = A + all 6,322 JNG tickets fetched anonymously and written in this format (6,322 `ticket.md`, 1,031 `comments.md`, 3,612 `relations.md`; 23 tickets link an archived change; no attachments), C = B + generated `index.md` (later dropped from the format). 25 natural doc queries ("how does the yaml pipeline run the generators", "release process for modules", …); "keep" = share of A's top-5 files still in the top 10. Weighting simulated by re-sorting kb's top 60 with the factors applied. Kept as decision history; current search evidence lives in [`add-ticket-api` design A5 Evidence](../openspec/changes/archive/2026-12-23-add-ticket-api/design.md) (ticket-specific FTS5 index; kb engine comparison).

| Setting | Tickets in top 10 | Doc keep@10 | Closed ticket found by its title (top 10) |
|---|---|---|---|
| B, default search (agents lane quota on) | 1.44 | 0.90 | 30/30 |
| B, `doc_type: doc` (no quota), no weighting | 2.52 | 0.91 | 30/30 |
| B, `doc_type: doc`, first draft 0.2 / 0.5 / 0.8 | 1.08 | 0.95 | 22/30 |
| B, `doc_type: doc`, 0.5 / 0.7 / 0.9 | 1.40 | 0.95 | 29/30 |
| B, `doc_type: doc`, **0.6 / 0.8 / 1.0 (default)** | 1.72 | 0.94 | 30/30 |

- Crowding is moderate, not severe: tickets are 70% of the indexed files but average 1.4–2.5 of the top 10, and 90% of the docs that ranked top 5 without tickets stay in the top 10. The agents lane quota already shields default searches.
- Weighting inside `kb_search` would gain only a few points of doc recall, and harsh factors cost ticket findability; the gentle factors are the defaults in `search_weights`.
- Index cost: 65 s → 145 s full index, 86 MB → 116 MB database.
- The dropped `index.md` with key, type, title and status of every ticket was 628 KB.
- Limits: queries written by hand (not a gold set), comments only as returned by Jira search (first page), no attachments, `referenced_modules` empty.

### Tickets point to openspec changes
New tickets carry the problem; the openspec change carries the design. The ticket stays short and points to the change, so searches about how something works land on the change (proposal, design, specs) rather than on a ticket that repeats it.

- **Ticket body = problem only:** background, problem, acceptance criteria, evidence (inline excerpts, attachments). Analysis, design options and decisions go into the change's `proposal.md` / `design.md`, not into the ticket body or comments.
- **Link to the change:** a ticket worked through openspec gets a `link` event with `change: <name>` and `path: <repo-relative change dir>` (`tix link KEY --change <name>`, set by the skill's propose step). The change's `proposal.md` carries `ticket: KEY` back. One ticket may link several changes (one per module of a feature); a change belongs to one ticket. Change links are keyed by `path`, so per-module changes sharing a name stay distinct.
- **`relations.md` lists the changes:** frontmatter `changes: [<path>, …]` (filter field) and a `## Changes` table in the body with a Markdown link to each change's `<path>/proposal.md` (a kb graph edge). The change may live in the root repo or a submodule (`<module path>/openspec/changes/<name>/proposal.md`).
- **Archiving moves the link target:** `tix link KEY --change <name> --archived` writes `unlink` of the old path plus `link` of `openspec/changes/archive/<date>-<name>`, then regenerates `relations.md`; the archive step adds a one-line `resolution` note and closes the ticket (see the [local ticket cycle](local-ticket-cycle.md)). The full summary stays in the archived change. A recorded path that does not exist is a warning (e.g. uninitialised submodule).
- **Archived changes dangle in kb:** kb default `exclude` skips `openspec/changes/archive/**`, so `## Changes` links to archived changes resolve to no node. Weakens `0.6` rationale for closed tickets with archived changes. Repo may override `exclude`. Not changed.
- **Tickets without a change** (small fixes, closed tickets, ideas) keep their content in the ticket. The rule targets tickets that go through openspec.

### Comments
- **One `comments.md` per ticket folder**, present only when the ticket has at least one comment.
- **One heading per comment**, matching `### YYYY-MM-DD HH:MM · <author> · <id>` (UTC minute; author may contain `·`, id parsed after the last separator), with id `c-<digits>` (imported, `[1-9][0-9]{0,14}`) or `n-<6 Crockford base32>` (new). Comment blocks ordered by `(created, id)`, numeric-aware; one blank line between blocks.
- Optional theme line directly under the heading: `themes: decision, test`. Themes come from `config.yaml` `comment_themes:`; each `pattern` is `|`-separated literal phrases, not regex (≤ 200 chars, ≤ 32 phrases), matched case-insensitively as whole words after NFC + lowercase (e.g. `decision`, `test`, `resolution`, `evidence`, `question`, `pr`, `wontfix`); a producer may add themes on top (`tix note --theme`). No rule match → no theme line.
- **`themes:` value is free-form:** theme missing from `comment_themes` → warning, never error. Old comments stay valid when themes are removed or renamed. `tix note --theme X` with unconfigured `X` → `unknown-value`, nothing written (write-time rule only). Themes feed retrieval (`theme:<name>` tag hubs via `tags`).
- **Append-only, immutable:** comments are never edited; to correct one, append a new one. With a comparison base, changing or removing an existing comment is an error. That keeps every merge a union by id.
- Headings of level ≤ 3 inside a comment body are demoted to level 4; comment headings are recognised only outside fenced code blocks. An ATX heading ≤ 3 outside fences that fails the comment-heading pattern is an error.
- Comments with less than 100 characters of body text are merged by kb into the previous section (`MIN_CHUNK_CHARS`), together with their heading, so they stay searchable without a hit of their own. Accepted as is.

Example (`JNG-3459/comments.md`):

```markdown
---
schema: comments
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
- **Format core `checkTree`** checks a tree given a read adapter and a tracked-file list, returns `Diagnostic[]` without throwing. Synchronous. Adapter = `read`, `type`, optional `size`, `chunks`. Diagnostic = `{severity: error | warning, file, line?, eventId?, rule, message}`. Core publishes rule ids as `RULES` and `schemas/rules.json`. `tix validate` wraps it. The earlier separate generic dashboard frontmatter skill and the `.frontmatter.yaml` `checks:` block are dropped; those checks are format-core rules.
- **Templates in package:** guide ships as `templates/tickets-guide.md`, binding as `templates/frontmatter-binding.yaml`.
- **Reserved relation names:** every kind's frontmatter keys, kb default keys, `kb` (`reserved-relation`).
- **Repo-owned schemas:** `tickets/.schema/<kind>.json` for `guide`, `ticket`, `relations`, `comments`, `attachments`, `event`, `config`, `binding` — one current schema per kind, **no version**. The `tix-api` package ships initial schemas as `tix init` templates; after `init` the repo owns them (re-run never refreshes them) and may edit them. Each repo schema is checked against the bundled meta-schema (closed objects, scalar or array-of-scalar values, no remote `$ref`, no regex keywords, strict-ajv compilable) and compiled through the one path `compileRepoSchema`; core invariants are enforced in code whatever a repo schema says.
- **Binding is double:** `.frontmatter.yaml` binds `.md` globs, `*/events.jsonl` (per line) and `config.yaml` to one `.schema/<kind>.json` per rule; the file's `schema:` key must equal its kind's name (kind fixed by path). The `binding` schema is closed.

```yaml
# tickets/.frontmatter.yaml
root: tickets
closed: true                      # any .md not matched below is an error
rules:
  - { glob: "AGENTS.md",          schema: .schema/guide.json }
  - { glob: "*/ticket.md",        schema: .schema/ticket.json }
  - { glob: "*/relations.md",     schema: .schema/relations.json }
  - { glob: "*/comments.md",      schema: .schema/comments.json }
  - { glob: "*/attachments.md",   schema: .schema/attachments.json }
  - { glob: "*/events.jsonl",     schema: .schema/event.json }
  - { glob: "config.yaml",        schema: .schema/config.json }
```

- **No schema versioning and no `tix migrate`.** A breaking change or new key is a schema or `config.yaml` edit; `tix validate` lists every non-conforming file, and the producer rewrites them all through its single write path (`tix validate --fix`, `tix edit`, `tix move`, `tix unlink`). `events.jsonl` lines are never rewritten. Renames use `formerly: [old names]` on config entries and schema properties; a `formerly` name is never active again; retirement is `retired: true`; current files use active names only.
- **Closed event branches:** `event.json` uses `oneOf` keyed by `op`, each branch closed; event lines carry no version key and the event shape evolves additively only.
- Schemas are closed (`additionalProperties: false`); relation key names are checked in code (`^[a-z][a-z0-9_]*$`), not by schema regex.
- YAML pitfalls: dates unquoted `YYYY-MM-DD`; keys, tags and strings with special characters quoted; no `null` (empty value instead). Validator parses YAML 1.2.

### Validity rules
A conforming `tickets/` tree satisfies all of the following; `tix validate` checks them (full catalogue: [`add-ticket-common-format` spec, "Diagnostic rule catalogue"](../openspec/specs/ticket-common-format/spec.md)):
- frontmatter valid against the repo schema bound by `.frontmatter.yaml`, `schema:` agrees with the kind, keys in canonical order, kb-safe profile; core invariants enforced in code;
- every `events.jsonl` line parses, ends in `\n`, has a unique id per file, carries no version key; base event lines are byte-identical and in order; a new `move` starts from the folded status (with a comparison base); `move` events name configured states (no transition graph); `src` moves only in imported folders; a `create` without `src` starts at `workflow.initial` and is never `done`-category;
- derived values (`ticket.md` derived keys, facts/`Parent:` lines, `relations.md`, `comments.md` / `attachments.md` frontmatter) match their folder's fold; comments and attachments append-only; base folders never moved or deleted;
- comment and attachment ids unique per file; comment headings strict, comments in `(created, id)` order; no unfenced conflict markers;
- local target without folder → error without `url`, warning with `url`; external targets carry `https:` `url`; keys unique and matching folder; key pattern; https-only URLs and confined change paths;
- every linked change path exists (warning, not error: submodule may be uninitialized);
- people resolve through `config.yaml` `people:`/`bots:` (warning), values with `@` error; `referenced_modules` resolve through `modules:` (warning); comment `themes:` within `comment_themes` (warning);
- every `attachments/` row's `location` confined to `attachments/<id>-<sanitized name>` and tracked, file exists, `sha256`/`size` equal the LFS pointer's oid/size (smudged file hashed up to 64 MiB, above → "not verified" warning); no orphan attachment files; no overwritten base attachments;
- config edits history depends on (state category, prefix/local_prefixes, relation inverse, `workflow.initial` under imported folders) reported with a comparison base; retired/former names not used in current files;
- no symlinks under `tickets/`; frontmatter ≤ 64 KiB, event line ≤ 16 KiB, non-attachment file ≤ 8 MiB; `config.yaml` and `.frontmatter.yaml` ≤ 64 KiB; a full check of ~6,320 tickets stays ≤ 60 s on a CI runner.

### Determinism (clean diffs)
- No generation timestamps or tool versions anywhere.
- Stable ordering independent of `config.yaml` order: events by `(instant, id)` with `create` first; relation keys by `compareStrings`, values by `compareKeys`; comments and attachments by `(created, compareIds)`; other set-valued lists by `compareStrings`.
- UTC timestamps (date-only in frontmatter, full `YYYY-MM-DDTHH:MM:SSZ` in bodies/attachment cells; comment heading instant = minute with `:00`); display names only for people (never emails).
- Merge: `events.jsonl` uses git `merge=union`; `comments.md` conflict → producer unions blocks by id; derived files regenerated, never hand-merged.
- Derived rendering is fixed by the format core package version; a rendering change is applied by `regenerate` over every folder, never by a migration.

## Workflow data (default `config.yaml`)
Template workflow (GitHub statuses): `backlog`, `todo`, `in-progress`, `in-review`, `done`, `not-planned`, `duplicate`, in that order.

`workflow.initial: backlog`; `workflow.start: in-progress`; `workflow.ready: todo`. Optional `workflow.labels` maps states to display names (Backlog, Todo, In progress, In review, Done, Not planned, Duplicate).

**No transition graph:** `config.yaml` has no `transitions` / `retired_transitions`; any active state may move to any other. The old `blocked` and `cancelled` states are gone: blocking is the `blocks`/`is_blocked_by` relation (plus an optional `blocked` label), and closed means any `done`-category state (`done`, `not-planned`, `duplicate`). The template also defines `duplicates`/`is_duplicated_by`.

`status_category` mapping: `backlog`, `todo` → `todo`; `in-progress`, `in-review` → `in-progress`; `done`, `not-planned`, `duplicate` → `done`.

`stateRank(config, state)` gives state order (`done`-category states equal); a move to a lower rank is backward. Backward is not a validation error; `tix` warns (`move-backward`) and `tix claim` refuses it unless `--backward`. States, resolutions, types, priorities, relations and their `formerly`/`retired` flags are data in `config.yaml`; `tix` enforces them as write-time policy (see the [local ticket cycle](local-ticket-cycle.md#workflow-enforcement)).

## Attachments: Git LFS
**Files live in the ticket folder, tracked by Git LFS; clones and CI get pointer files only.** One backend for all file attachments, screen recordings included; any type. The LFS policy below is a **recommendation** of the format; the format enforces file naming, immutability and pointer agreement.

| Artifact | Handling |
|---|---|
| Local file (screenshot, recording, log, archive, model export, …) | Copied to `tickets/<KEY>/attachments/`, tracked by Git LFS; recorded as a relative `attachments/…` path |
| File already in the monorepo (`.model`, `.java`, `.yaml`, …) | `repo:<path>@<sha>` reference — the commit pins the exact version; no upload |
| Small text evidence (log excerpt, stack trace, snippet) | Inline in the `ticket.md` body as a fenced code block |
| Something already published (GitHub PR/issue, release asset) | External URL reference |

- **No attachment config:** `config.yaml` has no attachments key. `tix init` writes (merges) root `.gitattributes` lines `tickets/** text eol=lf`, `tickets/*/events.jsonl merge=union`, `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text`, plus root `.gitignore` entries for `.lock`, temp files and OS noise.
- **Path:** `tickets/<KEY>/attachments/<attachment id>-<sanitizeFileName(name)>`, e.g. `tickets/JNG-6440/attachments/58123-screenshot.png`. Attachment id `a-<6 Crockford base32>` for new files, the Jira attachment id for imported ones. Stable, readable, collision-free across branches.
- **Pointer files only by default:** `tix init` also writes a root `.lfsconfig` with `[lfs] fetchexclude = tickets/**`, so clone, checkout and CI never download attachment bytes. `tix fetch KEY <id>` pulls one file on demand.
- **LFS server:** plain Git LFS on any LFS server. Default: the git host's own LFS. Optional separate server: `tix init --lfs-url <url>` writes `url = <url>` into the same committed `.lfsconfig` `[lfs]` section, next to `fetchexclude = tickets/**`; git-lfs then sends every LFS object of the repo to that server (e.g. a self-hosted Gitea), while the git repo itself stays where it is. Without `--lfs-url`, `.lfsconfig` holds no `url`; an existing `url` is kept.
- **Files are immutable:** an existing path is never overwritten; every file has its `sha256`, size and MIME type recorded. The LFS pointer carries `oid sha256:<hex>` and `size`, so integrity comes for free: `tix validate` compares the row with the pointer without downloading; a smudged file is hashed up to a 64 MiB budget (above: "not verified" warning). With a comparison base, overwriting or removing a base attachment is an error. Attach and fetch commands: see the [local ticket cycle](local-ticket-cycle.md#attachments).
- `attachments.md` table: `id | file | location | size | type | sha256 | author | created`; `location` is `attachments/<id>-<sanitized name>`, `repo:<path>@<sha>` or an `http:`/`https:` URL. `created` is `YYYY-MM-DDTHH:MM:SSZ`; `|` in cells escaped `\|`. Frontmatter stays flat (`count`, `mimes`, `total_bytes`). A file under `attachments/` with no row is an error.
- Inline references in ticket or comment bodies are relative Markdown links `attachments/<id>-<name>` (same folder), not image embeds: a clone holds pointer files, so an embed would render broken locally. When the objects live on the git host, GitHub's web UI resolves the link for repo readers; with a separate LFS server the git host shows only the pointer, and `tix fetch` is the way to read the file.
- **Access:** attachments have the LFS server's access. By default that is the git host's, the same as the repo (the judo-ng root repo is private): read = repo read, write = repo push, no separate groups, service accounts or IAM. When `lfs.url` is set, the separate server's access applies; git-lfs authenticates through the normal git credential helper for that host (e.g. a personal access token), needed only for `tix attach` (push) and `tix fetch`. CI never needs it, because CI checks out pointers only.
- kb is unchanged: it indexes Markdown only; LFS files and pointers are not indexed.

### LFS policy
Recommendation for a consuming repo:
- LFS tracking pattern (`.gitattributes`) and `.lfsconfig` (`fetchexclude = tickets/**`, plus `url` for a separate LFS server) are committed by `tix init`.
- Files are immutable: never overwritten.
- **Every attachment is permanent.** LFS objects cannot practically be deleted from GitHub once pushed (removing the file from git does not free the object; deletion needs the repo deleted or GitHub support). On a separate LFS server deletion is the operator's choice, but the rule stays: treat every attachment as permanent. Content scan (secrets, personal data) happens **before** a file is staged or pushed.
- Quota and cost are owned by whoever runs the LFS server: the GitHub org admin by default (GitHub bills LFS storage and bandwidth per org plan), the separate server's operator otherwise. Volume: ~2.3 GB stored at import (1,223 files, max 73 MB; recordings 176 files / 1.86 GB) plus low growth (49 uploads in 2025, 10 in 2026); bandwidth only for on-demand `tix fetch` thanks to `fetchexclude`. GitHub's per-file limit is 2 GB (Free/Pro). The LFS server's quota/cost must be confirmed before the import.
- **Backup:** with a separate LFS server, that server holds the only copy of the attachment bytes (the git host has pointers only), so it needs its own backup.

## Open questions
1. ~~Key scheme for new tickets~~ — decided: keep `JNG-<number>` (`<PREFIX>-<number>`). The 90 submodule PR title checks, `feature/JNG-xxxx_*` branches, commit subjects and the `JNG-\d+` patterns in `judoctl` stay as they are. `tix new` allocates from max over tree, base ref and clone key reservations; a branch's unmerged ticket is renumbered on a collision before merge, and references change only by appended `unlink`/`link` events. Folders on the base branch never move. Random base32 keys rejected because every `\d+` pattern would have to change.
2. ~~Submodules~~ — decided: `tickets/` only in the root repo. Per-submodule tickets would hide behind uninitialized submodules, lag behind root develop until the pointer bump, give cross-module tickets no single home, need a global key lookup across ~100 repos and put private ticket text into public submodules. Each ticket lists the repos it touches in `referenced_modules` (see [Referenced modules](#referenced-modules)).
3. ~~Derived state in `ticket.md`~~ — decided: the fold of the events is written into the `ticket.md` frontmatter (and `relations.md`), so agents read ticket state through the frontmatter. The keys are required by the schema, so they are present from creation or import on (empty when unknown); producers only update their values (see [Files and frontmatter](#files-and-frontmatter)). `parent` is derived from `parent` links.
4. ~~kb crowding~~ — decided after measuring (see [Measurements](#measurements-kb-crowding)): `kb_search` stays unchanged. ~~Ticket search, filters and weighting go into the `ticket_search` submodule of a separate `ticket_handling` tool built on the kb library ([requirements](#ticket_handling-requirements) T1–T9).~~ **Superseded 2026-12-22:** the search moved into the ticket API as its own SQLite FTS5 index ([`add-ticket-api` A5](../openspec/changes/archive/2026-12-23-add-ticket-api/design.md)); `ticket_search`, `tix search` and the board are thin callers. See T1–T9. Background: 6,322 tickets (~11k indexed files) share the kb `doc` lane with ~4,600 indexed docs. New tickets stay small by pointing to their openspec change (see [Tickets point to openspec changes](#tickets-point-to-openspec-changes)).
5. ~~Where ticket common lives~~ — decided: in `pi-agent-dashboard`, as its own openspec change. ~~Schemas shipped with or next to the `tix` package, so the format, `tix validate` and `tix migrate` version together.~~ **Superseded:** format core + initial schema templates live in `packages/tix-api` (`@blackbelt-technology/tix-api`, root export), operations + search at `./api`, CLI in `packages/tix` (`@blackbelt-technology/tix`, exact same version). `tix init` copies the templates into `tickets/.schema/`; schemas are then repo-owned and unversioned; there is no `tix migrate` (schema changes are applied by rewriting files, see [Validation](#validation)). judo-ng consumes the published package and validates with `tix validate`.
6. ~~Backlog order~~ — decided: one static `rank` integer in `ticket.md`, seeded by the importer from the Jira board order and changed by `tix edit`. `tix next` orders by configured `priorities` (empty last), then `rank` (empty last), then key. ~~kb derives search weight from it and the state through configured rules~~ **superseded:** `search_weights` is a `config.yaml` rule list over folder state; `rank` stays available as a condition (see [Rank and search weighting](#rank-and-search-weighting)). Ties into [local ticket cycle](local-ticket-cycle.md#open-questions) open question 3.
7. ~~Attachment storage~~ — decided: Git LFS in the root repo, access = the LFS server's access (the git host's by default, a separate server's via `lfs.url`; see [Attachments](#attachments-git-lfs)); GCS bucket rejected in favour of Git LFS. LFS tracking itself is a recommendation of the format. Remaining check, not a design question: the LFS server's quota/cost covers ~2.3 GB plus growth.
8. ~~Schema versioning~~ — superseded 2026-12-17: no `@N` schema versions, no event version key, no `tix migrate`. Repo schemas are unversioned and repo-owned; renames/retirements are `formerly`/`retired: true` flags; event lines are never rewritten.
