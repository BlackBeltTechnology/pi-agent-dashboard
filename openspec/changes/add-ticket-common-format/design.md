## Context

Input: judo-ng `docs/ticket-common.md` (format design, open questions 1–6 decided), with `docs/local-ticket-cycle.md` (the `tix` lifecycle, owned separately) and `docs/jira-ticket-mirror.md` + `openspec/changes/import-jira-tickets/` (the one-time importer, the first producer) as context. Every decision there is settled except the GCS bucket policy ("proposed"). Where an earlier source section predates a decided open question, the decision wins. Deliberate deviations are listed in [Deviations from the source](#deviations-from-the-source) for write-back.

The format is shaped by how the dashboard kb indexes Markdown, because kb is how agents read tickets. Facts the format depends on (all in `packages/kb/src/`, unchanged by this change):

- The frontmatter parser is a bounded line-based YAML subset (`frontmatter.ts:1-10`). A nested map is skipped (`frontmatter.ts:108-110`); an empty value becomes `""` (`:111-112`); a bare `null` stays the string `"null"` (`:34-44`); quotes are stripped without escape handling (`:36-37`); only `true`/`false` and decimals are coerced (`:39-43`); inline lists are split on `,` without quote awareness (`:47-56`); ` #` starts a comment (`:23-30`); an indented continuation line is skipped (`:83`). So escaped quotes, single quotes, commas or `#` inside list items, and folded lines are read differently by kb than by a YAML parser.
- Facet rows are built only for whitelisted keys; values lowercased and trimmed (`frontmatter.ts:208`), `""` skipped (`:209`). Dates only for keys declared `type: "date"` with strict `YYYY-MM-DD` (`:172-182`, `:215`); numbers only for `type: "number"` (`:161-168`, `:214`).
- Defaults: searchable `title, description, aliases, keywords` (`frontmatter.ts:142`), facets `tags, status, author, category, date` (`:143-149`). A project `frontmatter` object is shallow-merged (`config.ts:228`, `:295-296`), so a project `facetKeys` REPLACES the defaults. Project file `.pi/dashboard/knowledge_base.json` (`config.ts:385-387`). The facet configuration is part of the index-options hash (`config.ts:232-240`, `:252-254`), so changing it forces a reindex.
- Only `tags` produce graph hub nodes; Markdown links produce `references` edges (`indexer.ts:292-301`).
- Indexed extensions default to `.md`, `.adoc`, `.asciidoc` (`config.ts:167`; the selectable set also has `.mdx`, `.markdown`, `indexer.ts:69`) — `events.jsonl` is never indexed. The default `exclude` contains `**/archive/**` (`config.ts:166`), so archived openspec changes are not indexed.
- `AGENTS.md` is `doc_type: agents` (`indexer.ts:159`). DOX lint reports every `.md` in an area owning an `AGENTS.md` without a row as `missing` and `--fix` appends rows (`dox.ts:661-689`, `:217-231`); its exclusion list is hard-coded (`dox.ts:32`).
- A section body shorter than `MIN_CHUNK_CHARS = 100` merges into the previous section (`chunker.ts:10`, `:137`).

Repo constraints for a new public package: tarball hygiene strips `**/AGENTS.md` (`packages/shared/src/__tests__/publish-tarball-hygiene.test.ts`); `publish.yml` `PACKAGES` must list it (`publish-allowlist-complete.test.ts`); the root `build` script does not build arbitrary packages (`package.json:69`) and `dist/` is gitignored, so a `dist/` package builds on `prepack` (as `packages/app-kit`); root `vitest.config.ts` `projects` must list it (`test-collection-completeness.test.ts`); suites use `setup-home.ts` global setup. Naming rule 2 (`openspec/specs/package-naming-convention/spec.md`) requires a runtime-loaded, tool-registering, dashboard-dependent package to be `…-extension`.

## Goals / Non-Goals

**Goals:**
- A closed, versioned, published contract for `tickets/` shared by the importer, `tix` and `ticket_search`.
- One format core: parsing, emission, event fold, derivation, conditions, validity rules.
- Deterministic derived output that depends only on a ticket's own folder and `config.yaml`, and stays valid when two valid branches are unioned by id.

**Non-Goals:**
- The `tix` CLI (commands, locking, `tix resolve`, `tix next`, GCS via `gcloud`), lifecycle skill, openspec skill wiring.
- The Jira importer (judo-ng); the `ticket_handling` tool (`add-ticket-handling-tool`).
- A generic frontmatter-validation skill; any kb / kb-extension / `kb_search` change; creating a GCS bucket.

## Decisions

### D1 — Home: `packages/ticket-cycle` without kb; the tool gets its own package
- `packages/ticket-cycle` → `@blackbelt-technology/pi-dashboard-ticket-cycle` (public): schemas, templates, format core, format skill section; later the `tix` bin. No kb dependency, no pi tool (so naming rule 2 does not apply), light global install.
- `ticket_handling` ships in `packages/ticket-cycle-extension` → `@blackbelt-technology/pi-dashboard-ticket-cycle-extension` (change 2), depending on this package and on kb.
- Schemas live with the code that enforces them so the format, `tix validate` and `tix migrate` version together (open question 5).

```
packages/ticket-cycle/
├── package.json     exports "." → dist/format/index.js (+types), "./schemas/*", "./templates/*"; prepack build; files incl. !**/AGENTS.md, !dist/**/__tests__
├── schemas/         event@1 guide@1 index@1 ticket@1 relations@1 comments@1 attachments@1 config@1 (.json)
├── templates/       config.yaml  frontmatter-binding.yaml  tickets-guide.md  (→ tickets/config.yaml, .frontmatter.yaml, AGENTS.md)
├── src/format/      TS → dist/ via tsconfig.build.json
└── .pi/skills/ticket-cycle/SKILL.md   format section only
```

A consuming repo carries a copy of all schemas under `tickets/.schema/`, byte-identical to the package version that wrote them, so CI can run a standard validator without the package. The format core itself validates only against its **bundled** schemas and reports a `.schema/` copy that differs from every bundled version as an error — a PR cannot loosen its own check, and no tree-supplied schema is ever compiled.

### D2 — Schemas: JSON Schema 2020-12, validated with ajv
- Frontmatter `schema: ticket/<kind>@<N>`; file `<kind>@<N>.json`; `$id` `urn:ticket-common:<kind>@<N>`.
- Frontmatter schemas: top-level object, values scalar or array of scalars. `event@1` uses `oneOf` keyed by `op`; `config@1` is nested. Validated with `ajv` + `ajv-formats` (strict, `format` asserted). Runtime deps: `yaml`, `ajv`, `ajv-formats`.
- Input is the plain YAML 1.2 core parse: empty-able keys are `anyOf: [{type: "null"}, X]`, empty lists `[]`. A standard validator over raw YAML accepts valid files.
- The per-kind key sets and order are normative in the spec ("Ticket file keys", "Other file keys"). Types: lists = `components`, `referenced_modules`, `labels`, `tags`, `fix_versions`, `aliases`, `children`, `changes`, `prs`, `commits`, relation directions, `authors`, `themes`, `mimes`; integers (non-negative, empty-able where unknown) = `rank`, `count`, `total_bytes`, `tickets`, `open`, `done`; dates = `created`, `updated`, `resolved`, `first`, `last`; URI = `imported_from`; everything else string.
- Repo-configured values are not enumerated. `relations@1` admits relation keys via `patternProperties: {"^[a-z][a-z0-9_]*$": …}`, so a standard validator alone does not catch a misspelt relation key; closedness of relation keys is enforced by the tree check against `config.yaml`.

### D3 — Parsing and kb-safe emission
- Parse with the `yaml` package (YAML 1.2 core). Token-level errors: literal `null`/`~`, anchors/aliases (never expanded), nested maps, lists of objects, quoted dates. Limits: frontmatter ≤ 64 KiB, event line ≤ 16 KiB, ticket file ≤ 8 MiB. Untrusted input: never evaluated, the API never throws.
- **kb-safe profile** (a validity rule, so it binds the Python importer too): one line per key; a string scalar is either plain or double-quoted with no `"` and no `\` inside; no single-quoted scalars; no ` #` inside a plain scalar; an inline list `[a, b]` only when no item contains `,`, `#`, `"` or `'`, otherwise a block list (`- item`); no folded or multi-line scalars. Under this profile kb's subset parser (`frontmatter.ts`) and YAML 1.2 read the same values. A title containing `"` is written plain when YAML allows, otherwise the `"` is replaced by `'` in the frontmatter value (the body `#` heading keeps the original). The format core's emitter produces only this profile (`lineWidth: 0`).
- String-typed keys must parse as strings: `title: 1234`, `labels: [True]` are errors; the emitter quotes them.

### D4 — Events: closed line schema, order-independent checks
| op | fields besides `id, ts, actor, op, src?` |
|---|---|
| `create` | `status` |
| `move` | `from`, `to`, optional `resolution` |
| `assign` | `assignee` (`""` = unassign) |
| `edit` | `fields` (static key names changed) |
| `link` / `unlink` | exactly one target: `rel` + `key` (+ `url` when external or unresolvable), `change` + `path`, `pr` (URL), `commit` (`<repo>@<sha>`) + `url` |

- `ts` = `YYYY-MM-DDTHH:MM:SS(.fff)?Z`; order = parsed instant, then `id` by code unit. `id` = 6 Crockford base32. `src` ∈ `jira | github`. `actor` = person display name, a configured bot name, or a session UUID.
- **At most one `create`**; when present it orders first (a same-instant event sorts after it regardless of id). Initial status = `create.status`, else `workflow.initial`. `created` stays a **static** field (as in the source); a `create`, when present, must carry the same date.
- Fold: `status` = last `move.to` (else initial); `status_category` from the config map; `resolution` = `resolution` of the latest move whose `to` is a `done`-category state, empty while not `done` (covers `done → cancelled`); `assignee` = last `assign`; `resolved` = date of the latest move from a non-`done` into a `done`-category state, empty while not `done`; `updated` = latest date among events, comment headings and attachment rows.
- **Transitions are checked per event**: a `move` without `src` is valid when `from → to` is a configured transition. Validity does not depend on neighbouring events, so the union of two valid branches stays valid (interleaved moves fold to the latest `to`). Producers write `from` = the state they observed.
- **Symmetric relations**: a relation between local tickets is a `link` event in each folder with its own direction (config pair `name`/`inverse`, self-inverse allowed for e.g. `relates_to`; built-in `parent`/`child`). `parent` is single-valued. Asymmetric pairs are errors.
- **Change links keyed by path**: a change relation is identified by `path` (repo-relative change dir), so per-module changes sharing one name stay distinct. Archiving = `unlink` of the old path + `link` of the archived path (`openspec/changes/archive/<date>-<name>`). A recorded path that does not exist is a warning. Derivation never reads the filesystem.
- **Unresolvable local targets**: a local-prefix target without a folder (e.g. Jira 404/403) is valid only when its `link` carries `url`; it is reported as a warning. Without `url` it is an error.

### D5 — Derivation depends on the folder only
From one folder's events, static fields, comment/attachment entries and `config.yaml`, the core renders: derived `ticket.md` keys, the facts line, the `Parent:` line, the whole `relations.md`, the `comments.md` / `attachments.md` frontmatter. No neighbour title or status is rendered (relation rows show the key linked to `../<KEY>/ticket.md` or the external URL); `index.md` (CI-only) still shows titles and status. Otherwise a status change in one ticket would invalidate every linking folder.

`relations.md`: frontmatter `schema`, `key`, `parent`, `children`, `changes` (paths), `prs`, `commits`, + one key per relation direction present; body `# Relations of <KEY>`, `## Parent`, `## Children`, `## Links` (`relation | key`), `## Changes` (`change | proposal`), `## Pull requests`, `## Commits`, empty sections omitted.

Pinned helpers (each with test vectors): `compareKeys` (prefix by code unit, then number numerically); `compareIds` (prefix, then digits numerically, else code unit — `c-99999 < c-100000`); `compareStrings` (code unit, never locale); `slug` (NFKD, drop combining marks, lowercase, runs outside `[a-z0-9]` → `-`, trim; empty slug dropped); `sanitizeFileName` (outside `[A-Za-z0-9._-]` → `_`, ≤ 100 chars, keep extension). Orders: events `(instant, id)` with `create` first; relation keys in config order, values `compareKeys`; comments/attachments `(created, compareIds)`; `tags` grouped component → module → label → theme, then `compareStrings`; other set-valued lists `compareStrings`. LF, trailing newline, no generation timestamp or tool version. All timestamps UTC (comment headings `YYYY-MM-DD HH:MM` UTC).

### D6 — Keys and renumbering
Key `^[A-Z][A-Z0-9]*-[0-9]+$`. Local = prefix is `config.yaml` `prefix` or in `local_prefixes`. Comment ids `c-<digits>` | `n-<6 base32>`; attachment ids `a-<6 base32>` | digits. Open question 1's renumbering applies only to tickets **not on the base branch**: the producer rewrites that unmerged folder and every reference to it on the branch (the history is not shared yet). A folder present on the base branch never moves; with a comparison base the check reports a moved or deleted base folder as an error.

### D7 — `config.yaml` and conditions
`config@1`: `schema`, `prefix`, `local_prefixes`, `workflow` (`states`, `initial`, `transitions`, `category` → `todo | in-progress | done`), `resolutions`, `types`, `priorities` (ordered highest first), `relations` (`{name, inverse}`; names must not be reserved keys of `ticket@1`/`relations@1`), `comment_themes` (`{theme, pattern}`), `modules`, `people` (`name → [aliases]`), `bots` (non-person author names), `search_weights`, `attachments` (`bucket`, `prefix`).

`comment_themes` patterns are untrusted and run over imported text: ≤ 200 chars, a portable subset (no backreferences, no lookaround, no nested quantifiers — checked statically), case-insensitive, applied to at most the first 64 KiB of a comment.

Template workflow: `todo → in-progress → in-review → done`, `in-review → in-progress`, every open state ↔ `blocked`, every open state → `cancelled`, `done → todo` (reopen); `cancelled` terminal.

**One condition evaluator** over folder state: state = `ticket.md` frontmatter plus the relation keys of `relations.md` (`children`, `changes`, `prs`, `commits`, relation directions; `ticket.md` wins on shared keys). Conditions: `{field: v}` eq, `{field: {in: [...]}}`, `{gte: v}`, `{lte: v}`, `{exists: true|false}` (non-empty value). On list fields eq/in match when any element matches. Values coerce by declared type (`rank`, `count` numeric; dates as `YYYY-MM-DD` strings; others strings, case-insensitive after trim). An empty value never matches eq/in/gte/lte. All conditions of a rule must hold. `search_weights`, `tix list` and `ticket_search` filters use this function.

### D8 — kb facet configuration is derived and merged
`kbFrontmatterConfig(config, existing?)` → `{searchableKeys, facetKeys}`: kb defaults, ticket keys (`created/updated/resolved/first/last` `date`; `count/rank/total_bytes` `number`), relation directions, `prs`, `commits`, unioned with an existing project list. Writing it is change 2 / `tix init`.

### D9 — Bucket policy stays a recommendation
Object naming `<prefix>/<KEY>/<attachment id>-<sanitizeFileName(name)>`, immutability and `sha256` on `gs://` rows are format rules; access policy is documented as a recommendation.

### D10 — Versioning, closed layout, body parsing
- `.frontmatter.yaml` binds `.md` globs **and** `*/events.jsonl` (per line) and `config.yaml`; a rule's `schema` is one path or a list (both versions during a switch). Events carry no version field; a line is valid when it validates against one listed `event@N`. `migrate(kind, value, from, to)` covers frontmatter, event lines and config.
- Closed layout over **tracked** files: a ticket folder holds only the five file names; the root only the layout entries. The core takes a read adapter and a tracked-file list (untracked `.DS_Store`/temp files are ignored).
- Comment headings are recognised only by the full-line pattern `^### (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) · (.+) · ([cn]-[0-9A-Z]+)$` (greedy author, so `·` in a name is safe); producers demote headings of level ≤ 3 inside comment bodies to level 4. `|` in attachment table cells is escaped `\|`. Conflict markers are checked in `events.jsonl`, frontmatter blocks and outside fenced code in bodies (pasted conflicts in a bug report stay legal inside a fence). Comments are append-only: with a comparison base, a changed or removed existing comment is an error.

### D11 — DOX interaction (documented, not fixed)
`tickets/AGENTS.md` (source requirement) makes DOX lint report every ticket file as a missing row, and `dox lint --fix` would append thousands of rows (`dox.ts:661-689`). kb is out of scope, so: the guide states that DOX must not run `--fix` over `tickets/`, the skill says the same, and a kb follow-up (add `tickets/` to the DOX exclusion) is reported back.

## Deviations from the source

1. `ticket_handling` ships in a separate `pi-dashboard-ticket-cycle-extension` package, not in `ticket-cycle` (naming rule 2, keeps `tix` free of kb).
2. Runtime deps `yaml`, `ajv`, `ajv-formats` (source: zero deps for `tix`).
3. `relations.md` renders no neighbour summary/status (source example has them); adds `prs`, `commits` keys and `## Pull requests`, `## Commits`.
4. Relations are two events (one per folder); `parent`/`child` built-in pair; parent single-valued.
5. Change links carry `path` and are keyed by it; archiving = unlink + link (source: "regenerates `relations.md`").
6. `move` carries `from`; transition checks are per event (merge-tolerant).
7. Unresolvable local targets allowed with `url` (warning).
8. `search_weights` condition `changes: exists` becomes `changes: {exists: true}`.
9. Key pattern `^[A-Z][A-Z0-9]*-[0-9]+$` (source `[A-Z][A-Z0-9]+-[0-9A-Z]+` predates open question 1).
10. kb-safe emission profile (title `"` replaced in frontmatter).
11. New config keys: `local_prefixes`, `resolutions`, `bots`; `priorities` ordered; workflow template adds reopen `done → todo` and `→ cancelled` from every open state.
12. Guide template file names in the package (`tickets-guide.md`, `frontmatter-binding.yaml`).
13. kb does not index `openspec/changes/archive/**` by default (`config.ts:166`), so `## Changes` links to archived changes dangle in kb — weakens the 0.6 rationale for closed tickets with archived changes; reported, not changed.
14. Importer expectations: emit `create` at Jira `created` when possible; write the two-sided relation events; `from` on moves; kb-safe emission.

## Risks / Trade-offs

- [`@1` key sets are permanent for imported data] → two review cycles; versioning tested with a synthetic `@2`.
- [No neighbour summaries in `relations.md`] → `index.md` and `kb_neighbors` reach the neighbour's title.
- [Archived changes not indexed by kb] → deviation 13; a repo can override `exclude`.
- [DOX noise in DOX-enabled repos] → D11, follow-up in kb.
- [kb lowercases facet values] → conditions are case-insensitive by definition.

## Migration Plan

New package, no existing data here. Consumers pin the version. A future `@2` ships `migrate` entries, wrapped by `tix migrate` later.

## Open Questions

None blocking. Bucket policy remains proposed (D9).
