## Why

Git-native tickets (`tickets/` committed next to `openspec/`) need one data format that every producer writes and every reader trusts. Two producers exist or are planned: the one-time Jira import in judo-ng (`import-jira-tickets`, which converts ~6,320 JNG tickets) and the `tix` CLI of the local ticket cycle. A third reader, the `ticket_handling` agent tool (`add-ticket-handling-tool`), searches and filters the same files. Today the format exists only as a design note (judo-ng `docs/ticket-common.md`); nothing versions it, nothing validates it, and nothing publishes it. Imported tickets cannot be regenerated from Jira after cutover (JNG is frozen read-only), so a format mistake becomes permanent unless the format is closed, versioned and migratable from day one.

This change makes the format a published, versioned contract: the `ticket/<kind>@N` JSON Schemas, the per-repo templates, and a pure format core that parses, folds, derives and checks a `tickets/` tree. Producers (the importer, `tix`) and readers (`ticket_search`) build on it instead of re-implementing the rules.

## What Changes

- **New package `packages/ticket-cycle`** → `@blackbelt-technology/pi-dashboard-ticket-cycle` (public, no kb dependency, no pi extension). This change creates it with the format only: schemas, templates, the compiled format core (`dist/`) and a format skill section. The `tix` CLI is added by a later change into this package; the `ticket_handling` tool goes into a separate `pi-dashboard-ticket-cycle-extension` package (`add-ticket-handling-tool`), per the package naming convention.
- **Layout contract** for `tickets/`: root-repo only; one flat folder per key that never moves (closed tickets stay in place); `ticket.md` + `events.jsonl` always, `relations.md` / `comments.md` / `attachments.md` when they have content; `AGENTS.md`, `index.md`, `config.yaml`, `.frontmatter.yaml`, `.schema/` at the root.
- **Events are the source of truth** for dynamic state: one closed JSON object per `events.jsonl` line (`id` 6 Crockford base32 unique per file, `ts`, `actor`, `op` ∈ `create | move | assign | link | unlink | edit`, optional `src: jira | github`; link targets: relation, change + path, PR, commit). Current state = fold over events sorted by `(ts, id)`. The fold result is written into `ticket.md` frontmatter (`status`, `status_category`, `resolution`, `assignee`, `created`, `updated`, `resolved`) and into the whole of `relations.md`; a tree whose derived values disagree with its events is invalid. Derivation reads only the ticket's own folder and `config.yaml` (no neighbour summaries/status in `relations.md`); a relation between local tickets is a `link` event in both folders; a change link records its path (keyed by path, so per-module changes sharing a name stay distinct) and archiving is unlink + link of the archived path; `move` carries `from` and transitions are checked per event, so the union of two valid branches stays valid; `created` stays static and `create` is optional (imported tickets).
- **kb-safe frontmatter profile**: emitted bytes read identically by kb's subset parser and YAML 1.2 (no escaped/single quotes, no commas/`#` in inline list items, one line per key).
- **Flat frontmatter rules**: scalars and lists of scalars only; `schema` + `key` first; `title` not `summary`; date-only unquoted `YYYY-MM-DD`; empty never `null` (required keys written empty, lists `[]`, optional keys omitted); `tags` mirrors grouping keys with `component: | module: | label: | theme:` prefixes; relations both as facet keys and as `../<KEY>/ticket.md` body links.
- **Closed, versioned JSON Schemas** (2020-12, standard-validator compatible on the plain YAML 1.2 parse) `ticket/<kind>@N` for `guide`, `index`, `ticket`, `relations`, `comments`, `attachments`, the events line (`event`) and `config`, each with `additionalProperties: false`. Repo-configured values (states, relation directions, …) are checked against `config.yaml`, not enumerated in the schemas. A new key or breaking change means a new version plus a migration step; during a switch a binding rule lists both versions. The format core validates with `ajv` + `ajv-formats` against its bundled schemas only (a tampered `tickets/.schema/` copy is an error); runtime deps are `yaml`, `ajv`, `ajv-formats`. Event lines and `config.yaml` are version-bound like frontmatter.
- **Validity rules** (schema binding via `.frontmatter.yaml` globs + `schema:` key agreement, event parsing and transition rules, derived-value agreement, unique ids, local link targets exist, external targets carry `url`, linked changes resolve (warning), people and modules resolve (warning), `gs://` rows carry `sha256`, no conflict markers) exposed by the format core as diagnostics with `error | warning` severity.
- **Determinism**: no generation timestamps, stable orderings, UTC, display names only.
- **One condition evaluator** (`eq | in | gte | lte | exists`, case-insensitive strings) over folder state, shared by `search_weights` and the ticket filters of `tix list` / `ticket_search`.
- **Workflow data** (default `todo → in-progress → in-review → done`, `blocked`, `cancelled`, `status_category` map), **people map** (`config.yaml` `people:`), **external relation targets**, **`referenced_modules`**, **`rank`** (static integer, empty when unranked), **`search_weights`** default rules (consumed by `ticket_search`), **tickets point to openspec changes** (`changes` facet + `## Changes` table regenerated on archive), **comments** (one `###` heading per comment, append-only), **attachments** as references (GCS `gs://`, `repo:<path>@<sha>`, URL) with object naming and immutability; the bucket policy is recorded as a recommendation, not a requirement.
- **Key scheme (decided)**: `<PREFIX>-<number>` (judo-ng keeps `JNG-<number>`); random base32 keys are not used for ticket keys (comment `n-…` and attachment `a-…` ids stay base32). Folders on the base branch never move; unmerged tickets may be renumbered.
- **DOX interaction** documented: the guide warns that `dox lint --fix` must not run over `tickets/` (kb is out of scope; follow-up reported).
- **kb facet configuration**: the format defines the exact `frontmatter.searchableKeys` / `frontmatter.facetKeys` a ticket repo's `.pi/dashboard/knowledge_base.json` needs (kb defaults repeated, date/number keys typed, one facet per relation direction from `config.yaml`); the format core derives it from `config.yaml`.

## Capabilities

### New Capabilities

- `ticket-common-format`: the `tickets/` data format — layout, events and fold, derived state, flat frontmatter rules, closed versioned schemas, validity rules, determinism, workflow/people/modules/rank/search-weight configuration, change links, comments, attachments, kb facet configuration — plus the published package surface (schemas, templates, format core) that producers and readers build on.

### Modified Capabilities

None. kb, kb-extension and `kb_search` are unchanged.

## Discipline Skills

- `security-hardening` — the format core parses untrusted committed files (frontmatter, `events.jsonl`, comment bodies from a public Jira import); the parser must be total, bounded and never evaluate content.
- `doubt-driven-review` — the schemas are an irreversible public contract (tickets cannot be regenerated after cutover); the `@1` key sets are reviewed before they stand.

## Impact

- New package `packages/ticket-cycle/` (`package.json`, `schemas/`, `templates/`, `src/format/` → `dist/`, `.pi/skills/ticket-cycle/` format section, `AGENTS.md`, tests). Release wiring: `.github/workflows/publish.yml` `PACKAGES` (enforced by `publish-allowlist-complete.test.ts`), tarball hygiene (`files` with `!**/AGENTS.md`, `license`, README), npm trusted-publisher setup for the first publish. Not a root meta-package dependency.
- No change to `packages/kb`, `packages/kb-extension`, `packages/kb-plugin` or `kb_search`.
- Downstream: `add-ticket-handling-tool` (this repo) builds on the format core; judo-ng `import-jira-tickets` validates its output against the published schemas and format core; the later `tix` change wraps the format core in CLI commands (`tix validate`, `tix migrate`, `tix init` copying `schemas/` and `templates/`).
