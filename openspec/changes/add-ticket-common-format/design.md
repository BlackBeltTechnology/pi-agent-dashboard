## Context

Input: [`docs/ticket-common.md`](../../../docs/ticket-common.md) (format design, open questions 1–6 decided), with [`docs/local-ticket-cycle.md`](../../../docs/local-ticket-cycle.md) (the `tix` lifecycle, owned separately) and judo-ng `docs/jira-ticket-mirror.md` + `openspec/changes/import-jira-tickets/` (the one-time importer, the first producer) as context. Every decision there is settled except the attachment LFS policy ("proposed"). Where an earlier source section predates a decided open question, the decision wins. Deliberate deviations are listed in [Deviations from the source](#deviations-from-the-source) for write-back.

The format is shaped by how the dashboard kb indexes Markdown, because kb is how agents read tickets. Facts the format depends on (all in `packages/kb/src/`, unchanged by this change):

- The frontmatter parser is a bounded line-based YAML subset (`frontmatter.ts:1-10`). A nested map is skipped (`frontmatter.ts:108-110`); an empty value becomes `""` (`:111-112`); a bare `null` stays the string `"null"` (`:34-44`); quotes are stripped without escape handling (`:36-37`); only `true`/`false` and decimals are coerced (`:39-43`); inline lists are split on `,` without quote awareness (`:47-56`); ` #` starts a comment (`:23-30`); an indented continuation line is skipped (`:83`). So escaped quotes, single quotes, commas or `#` inside list items, and folded lines are read differently by kb than by a YAML parser.
- Facet rows are built only for whitelisted keys; values lowercased and trimmed (`frontmatter.ts:208`), `""` skipped (`:209`). Dates only for keys declared `type: "date"` with strict `YYYY-MM-DD` (`:172-182`, `:215`); numbers only for `type: "number"` (`:161-168`, `:214`).
- Defaults: searchable `title, description, aliases, keywords` (`frontmatter.ts:142`), facets `tags, status, author, category, date` (`:143-149`). A project `frontmatter` object is shallow-merged (`config.ts:228`, `:295-296`), so a project `facetKeys` REPLACES the defaults. Project file `.pi/dashboard/knowledge_base.json` (`config.ts:385-387`). The facet configuration is part of the index-options hash (`config.ts:232-240`, `:252-254`), so changing it forces a reindex.
- Only `tags` produce graph hub nodes; Markdown links produce `references` edges (`indexer.ts:292-301`).
- Indexed extensions default to `.md`, `.adoc`, `.asciidoc` (`config.ts:167`; the selectable set also has `.mdx`, `.markdown`, `indexer.ts:69`) — `events.jsonl` is never indexed. The default `exclude` contains `**/archive/**` (`config.ts:166`), so archived openspec changes are not indexed.
- `AGENTS.md` is `doc_type: agents` (`indexer.ts:159`). DOX lint reports every `.md` in an area owning an `AGENTS.md` without a row as `missing` and `--fix` appends rows (`dox.ts:661-689`, `:217-231`); its exclusion list is hard-coded (`dox.ts:32`).
- A section body shorter than `MIN_CHUNK_CHARS = 100` merges into the previous section (`chunker.ts:10`, `:137`).

Repo constraints for a new public package: tarball hygiene strips `**/AGENTS.md` (`packages/shared/src/__tests__/publish-tarball-hygiene.test.ts`); `publish.yml` `PACKAGES` must list it (`publish-allowlist-complete.test.ts`); the root `build` script does not build arbitrary packages (`package.json:69`) and `dist/` is gitignored, so a `dist/` package builds on `prepack` (as `packages/app-kit`, which has only `build`/`prepack`) and must be added to the root `build` to exist in dev, CI and the Electron bundle; vitest projects never run per-package scripts and pnpm skips `pre*` scripts, but pnpm runs a workspace package's `prepare` on install (precedent `packages/client/package.json:27`) (D1); root `vitest.config.ts` `projects` must list it (`test-collection-completeness.test.ts`); suites use `setup-home.ts` global setup. Naming rule 2 (`openspec/specs/package-naming-convention/spec.md`) requires a runtime-loaded, tool-registering, dashboard-dependent package to be `…-extension`.

## Goals / Non-Goals

**Goals:**
- A closed, versioned, published contract for `tickets/` shared by the importer, `tix` and `ticket_search`.
- One format core: parsing, emission, event fold, derivation, conditions, validity rules.
- Deterministic derived output that depends only on a ticket's own folder and `config.yaml`, and stays valid when two valid branches are unioned by id (scope and exceptions in D4).

**Non-Goals:**
- The `tix` CLI (commands, locking, `tix resolve`, `tix next`, `tix attach` / `tix fetch` via `git-lfs`), lifecycle skill, openspec skill wiring.
- The Jira importer (judo-ng); the `ticket_handling` tool (`add-ticket-handling-tool`).
- A generic frontmatter-validation skill; any kb / kb-extension / `kb_search` change; choosing, setting up or sizing the LFS server for the judo-ng import (owned by `import-jira-tickets`).

## Decisions

### D1 — Home: `packages/ticket-cycle` without kb; the tool gets its own package
- `packages/ticket-cycle` → `@blackbelt-technology/pi-dashboard-ticket-cycle` (public): schemas, templates, format core, format skill section; later the `tix` bin. No kb dependency, light global install.
- Naming: the package registers no tools or hooks and has no `pi-coding-agent` peerDep, so it is not an extension and naming rules 2/3 do not apply; it is a library + skill like `pi-dashboard-eng-disciplines`. Version = the current lockstep version (`scripts/sync-versions.js`). Trusted publishing needs one published version, so the first `npm publish` is manual (`docs/faq.agent.md`).
- Build wiring: `packages/ticket-cycle` is added to the root `build` script and gets a `prepare` build (run by pnpm on install; plus `prepack`) — not `pretest`, which neither vitest projects nor pnpm run. This removes the need for a manual build in dev, CI and the Electron bundle and addresses the open item in `openspec/changes/add-ticket-handling-tool/design.md:94`: no `development` conditional export is used, though that change may keep its vitest `src` alias.
- Format core API (normative in the spec, "Format core API" / "Tree check API"): `parseFrontmatter`, `emitFrontmatter`, `parseEvents`, `fold`, `derive`/`regenerate`, `readFolderState`, `evaluateCondition`, `searchWeight(state, rules)`, `checkTree(adapter, trackedFiles, options)` → `Diagnostic[]`, `ReadAdapter`, `kbFrontmatterConfig(config, existing?)`, `migrate(kind, value, from, to)`, the pinned helpers and `getSchema(kind, version)`. Names follow the downstream changes where they already name something (`searchWeight`, `kbFrontmatterConfig`, `migrate`, `regenerate`).
- Runtime deps `yaml` (pinned to an exact version, because derived-file agreement depends on its emitter), `ajv`, `ajv-formats`.
- `ticket_handling` ships in `packages/ticket-cycle-extension` → `@blackbelt-technology/pi-dashboard-ticket-cycle-extension` (change 2), depending on this package and on kb.
- Schemas live with the code that enforces them so the format, `tix validate` and `tix migrate` version together (open question 5).

```
packages/ticket-cycle/
├── package.json     exports "." → dist/format/index.js (+types), "./schemas/*", "./templates/*"; prepack + prepare build; files incl. .pi/skills/, !**/AGENTS.md, !dist/**/__tests__
├── schemas/         event@1 guide@1 index@1 ticket@1 relations@1 comments@1 attachments@1 config@1 binding@1 (.json)
├── templates/       config.yaml  frontmatter-binding.yaml  tickets-guide.md  (→ tickets/config.yaml, .frontmatter.yaml, AGENTS.md)
│                    gitattributes (LFS line + union merge for events.jsonl, comments.md)  lfsconfig  (→ lines merged into the root .gitattributes, .lfsconfig)
├── src/format/      TS → dist/ via tsconfig.build.json
└── .pi/skills/ticket-cycle/SKILL.md   format section only
```

A published `@N` schema file is frozen byte-for-byte (a hash test holds each). A consuming repo carries under `tickets/.schema/` a copy of every version its binding lists, so CI can run a standard validator without the package. The format core validates only against its **bundled** schemas; each `.schema/` copy is compared only with the bundled file of the same name, and an unknown, extra or differing copy is an error — a PR cannot loosen its own check, and no tree-supplied schema is ever compiled. "Extra" = a file whose name no binding rule lists (`binding@1.json` itself is always required); `tix migrate` removes stale copies after a switch (downstream).

### D2 — Schemas: JSON Schema 2020-12, validated with ajv
- Frontmatter `schema: ticket/<kind>@<N>`; file `<kind>@<N>.json`; `$id` `urn:ticket-common:<kind>@<N>`.
- Frontmatter schemas: top-level object, values scalar or array of scalars. `event@1` uses `oneOf` keyed by `op`, every branch a closed object listing the common fields (`id`, `ts`, `actor`, `op`, `src`) plus its own (`additionalProperties: false` per branch — a top-level one does not see `oneOf` branch properties; no `unevaluatedProperties`, for validator interop); `config@1` is nested; `binding@1` validates `.frontmatter.yaml` itself (`root`, `closed`, `rules: [{glob, schema}]`, closed — the source's `checks:` block is dropped, those checks are format-core rules). Validated with `ajv` + `ajv-formats` (strict, `format` asserted); every bundled schema must compile under strict ajv. Runtime deps: `yaml` (exact pin), `ajv`, `ajv-formats`.
- `.frontmatter.yaml` is untrusted: the core fixes each file's **kind by path** (`AGENTS.md` guide, `index.md` index, `*/ticket.md` ticket, `*/relations.md` relations, `*/comments.md` comments, `*/attachments.md` attachments, `*/events.jsonl` event per line, `config.yaml` config); the binding only selects which versions of that kind are accepted.
- Input is the plain YAML 1.2 core parse: empty-able keys are `anyOf: [{type: "null"}, X]`, empty lists `[]`. A standard validator over raw YAML accepts valid files.
- The per-kind key sets, order and key types are normative in the spec ("Ticket file keys", "Other file keys").
- Repo-configured values are not enumerated. `relations@1` lists reserved keys under `properties`, admits relation keys via `additionalProperties: <array subschema>` and constrains names by `propertyNames: {pattern: "^[a-z][a-z0-9_]*$"}` — no negative lookahead (outside JSON Schema's interoperable regex subset; RE2 validators reject it), and `schema`/`parent` never meet the array subschema. A standard validator alone does not catch a misspelt relation key; closedness of relation keys is enforced by the tree check against `config.yaml`.

### D3 — Parsing and kb-safe emission
- Parse with the `yaml` package (YAML 1.2 core). Standard validation needs a YAML 1.2 parser: PyYAML is YAML 1.1, so the Python importer uses a 1.2 parser (e.g. ruamel.yaml). Token-level errors: literal `null`/`~`, anchors/aliases (never expanded), nested maps, lists of objects, quoted dates. Limits: frontmatter ≤ 64 KiB, event line ≤ 16 KiB, every non-attachment tree file ≤ 8 MiB. Untrusted input: never evaluated, the API never throws. Strings are NFC-normalised before any comparison.
- **kb-safe profile** (a validity rule, so it binds the Python importer too): one line per key; a string scalar is either plain or double-quoted with no `"` and no `\` inside; no single-quoted scalars; no ` #` inside a plain scalar; an inline list `[a, b]` only when no item **value** contains `,`, `#`, `"` or `'` (double-quoted items like `"component:esm"` are fine, the quotes delimit), otherwise a block list (`- item`); no folded or multi-line scalars. A plain scalar must resolve to the same value under kb (`frontmatter.ts:33-44`) and YAML 1.2 core: only `true`, `false`, `-?\d+`, `-?\d+\.\d+` may be non-strings; any other plain scalar YAML 1.2 core resolves to null/bool/int/float (`Null`, `NULL`, `True`, `+5`, `0x1f`, `0o17`, `1e3`, `.inf`, `.nan`) is an error and the emitter double-quotes it; the emitter also double-quotes YAML 1.1 boolean words (`yes|no|on|off|y|n`, any case) used as strings. Item and indicator rules (kb strips edge quotes of block items `frontmatter.ts:102`, trims inline items `:53`, drops empty items `:56`/`:104`, treats ` #`/leading `#` as a comment `:28`): a list item value is non-empty and does not begin or end with whitespace, `"` or `'`; a plain scalar does not begin with `#` or a YAML indicator (`-?:,[]{}&*!|>'"%@` + backtick) — such strings are double-quoted (still no `"`/`\`); an empty value only for an empty-able key. Under this profile kb's subset parser and YAML 1.2 read the same values. A title containing `"` is written plain when YAML allows, otherwise the `"` is replaced by `'` in the frontmatter value (the body `#` heading keeps the original).
- **Canonical emitter** (normative in the spec): `key: value`, inline list `[a, b]` without inner padding, block list only when the profile needs it, every `tags` item double-quoted (as the source example), other values double-quoted only when needed, LF, trailing newline (`lineWidth: 0`).
- **Derived-file agreement is semantic**: frontmatter compared as parsed values; derived body parts (facts line, `Parent:` line, `relations.md` body, comments/attachments derived frontmatter) compared against the grammar defined in the spec after normalising LF + trailing newline only. The core emits canonical bytes. Derived rendering is tied to the file's `@N`: a rendering change is a new version plus a migration.
- String-typed keys must parse as strings: `title: 1234`, `labels: [True]` are errors; the emitter quotes them.

### D4 — Events: closed line schema, order-independent checks
The op field table, `ts`/`id`/`src`/`actor` formats and the fold rules are normative in the spec ("Event lines", "State is the fold of events"); the design notes the reasoning.

- `actor` = person display name, a configured bot name, or a session id (lowercase UUID) — the source said "pi session id or `$USER`"; `$USER` logins resolve through `people` aliases instead.
- **At most one `create`**, carrying only `status`; it orders first (a same-instant event sorts after it regardless of id). A `create` into a `done`-category state is an error. The initial assignee is an `assign` at the creation instant. `created` stays a **static** field (as in the source); a `create`, when present, must carry the same date.
- `resolved` is defined on the **folded** previous status (a move into `done` while the folded status was not `done`), so `done → cancelled` keeps the date and reopen clears it.
- **Event versions are disjoint**: `event@1` forbids a `v` key (already via `additionalProperties: false`); every later `event@N` requires `v: N` (const), so `migrate` selects lines by `v`. `@1` line bytes are unchanged.
- **Transitions are checked per event**: a `move` without `src` is valid when `from → to` is a configured transition. Producers write `from` = the state they observed. Terminality (`cancelled` terminal) is a per-event transition property only.
- **Imported history is written once**: a `src` move is exempt from the transition check only in an **imported folder** (no `create`, or a `create` that carries `src`); in any other folder a `src` move is an error, base or not. With a comparison base, a new `move` carrying `src` in a folder that exists on the base is an error (the one-time import PR adds new folders, so it passes), and so is a new `create` in a base folder (closes the two-creates union hole). Otherwise `src` would be an escape hatch from the transition check.
- **Id collisions**: the same `id` with different content in one file (e.g. after a union merge) is an error; the producer re-ids its own event.
- **Merge mechanics**: git merges text, not events by id. The `gitattributes` template sets `tickets/*/events.jsonl merge=union` and `tickets/*/comments.md merge=union` (git's built-in union driver). The union of two valid branches' **events** (by id) folds to a valid state; the merged tree is valid after re-derivation (`regenerate`), which the merging producer runs; conflicts in derived files are resolved by regeneration, never by hand. Regeneration re-sorts comment blocks into canonical order (block bytes preserved).
- **Union invariant — real scope**: the events of two valid branches unioned by `id` fold to a valid state because (a) transitions are per event and interleaved moves fold to the latest `to`; (b) links fold as a **set** keyed by `(direction, target)` (changes by `path`, PRs by `pr`, commits by `commit`), the last `link`/`unlink` in fold order wins, so duplicate link events from two branches are harmless; (c) `parent` is single-valued, a newer `parent` link replaces the previous one. **Not covered**: concurrent edits of static `ticket.md` fields (a text conflict, resolved by hand), two branches re-parenting the same ticket (the old parent's `child` link becomes asymmetric → error, resolved by an `unlink`), and id collisions (above).
- **Untrusted URLs/paths**: `pr`, `url`, `imported_from` are `https:` URLs only; a change `path` matches `^(?:[a-z0-9._-]+/)*openspec/changes/(?:archive/[0-9]{4}-[0-9]{2}-[0-9]{2}-)?[a-z0-9][a-z0-9-]*$` with no `..` segment, no leading `/`, no backslash.
- **Symmetric relations**: a relation between local tickets is a `link` event in each folder with its own direction (config pair `name`/`inverse`, self-inverse allowed for e.g. `relates_to`; built-in `parent`/`child`, `child` mapping to the `children` key). Asymmetric pairs are errors.
- **Change links keyed by path**: a change relation is identified by `path` (repo-relative change dir), so per-module changes sharing one name stay distinct. Archiving = `unlink` of the old path + `link` of the archived path (`openspec/changes/archive/<date>-<name>`). A recorded path that does not exist is a warning. Derivation never reads the filesystem.
- **Unresolvable local targets**: a local-prefix target without a folder (e.g. Jira 404/403) is valid only when its `link` carries `url`; it is reported as a warning. Without `url` it is an error. Trade-off kept: a dangling target with `url` stays a warning, not an error.

### D5 — Derivation depends on the folder only
From one folder's events, static fields, comment/attachment entries and `config.yaml`, the core renders: derived `ticket.md` keys (`status`, `status_category`, `resolution`, `assignee`, `parent` — folded from links —, `updated`, `resolved`; `created` is static), the facts line, the `Parent:` line, the whole `relations.md`, the `comments.md` / `attachments.md` frontmatter. No neighbour title or status is rendered (relation rows show the key linked to `../<KEY>/ticket.md` or the external URL); `index.md` (CI-only) still shows titles and status. Otherwise a status change in one ticket would invalidate every linking folder.

`relations.md` exists iff at least one relation/change/PR/commit link is active after the fold. Rendering never depends on `config.yaml` order: relation keys in `relations.md` frontmatter and `## Links` rows are ordered by `compareStrings` of the direction, then `compareKeys` of the target. A PR that changes `config.yaml` regenerates every affected folder; the tree check reports any mismatch. Instants: a comment heading counts as its minute with `:00` seconds (UTC); attachment `created` cells are `YYYY-MM-DDTHH:MM:SSZ`; facts-line `Updated` renders at that precision. The derived body grammar (facts line incl. the date-only `created` fallback when there is no `create`, `Parent:` line, `relations.md` sections, comments/attachments derived frontmatter), the pinned helpers `compareKeys`, `compareIds`, `compareStrings`, `slug`, `sanitizeFileName` (with test vectors) and all orders are normative in the spec ("Derived files agree with their folder", "Determinism"). Helpers operate on NFC-normalised strings. LF, trailing newline, no generation timestamp or tool version. All timestamps UTC.

`themes:` lines inside `comments.md` comment headers are static data written at append time; only the `comments.md` frontmatter `themes` is derived.

### D6 — Keys and renumbering
Key `^[A-Z][A-Z0-9]*-[0-9]+$`. Local = prefix is `config.yaml` `prefix` or in `local_prefixes`. Comment ids `c-<digits>` | `n-<6 base32>`; attachment ids `a-<6 base32>` | digits. Open question 1's renumbering applies only to tickets **not on the base branch**: the producer rewrites that unmerged folder and every reference to it on the branch (the history is not shared yet). A folder present on the base branch never moves; with a comparison base the check reports a moved or deleted base folder as an error.

### D7 — `config.yaml` and conditions
`config@1`: `schema`, `prefix`, `local_prefixes`, `workflow` (`states`, `initial`, `transitions`, `category` → `todo | in-progress | done`, optional `labels` map state → display string, keys must be configured states, values kb-safe strings — used by `add-ticket-boardui` D5; the template omits it), `resolutions`, `types`, `priorities` (ordered highest first), `relations` (`{name, inverse}`; names must not be a key of any kind's schema — `ticket@1`, `relations@1`, `comments@1`, `attachments@1`, `index@1`, `guide@1` — a kb default searchable/facet key `title, description, aliases, keywords, tags, status, author, category, date`, or `kb`), `comment_themes` (`{theme, pattern}`), `modules`, `people` (`name → [aliases]`), `bots` (non-person author names), `search_weights`. No attachment config: attachments live in Git LFS at a fixed path (D9).

`comment_themes` patterns are untrusted and run over imported text, so they are **literal phrases, not regex**: `|`-separated, ≤ 200 chars, ≤ 32 phrases, case-insensitive whole-word match after NFC + lowercase (word boundary = start/end of text or a char outside `[\p{L}\p{N}_]`), applied to at most the first 64 KiB of a comment by a linear-time matcher. No regex engine runs on config input, so no static safety check is needed.

Template workflow: `todo → in-progress → in-review → done`, `in-review → in-progress`, every open state ↔ `blocked`, every open state → `cancelled`, `done → todo` (reopen); `cancelled` terminal.

**One condition evaluator** over folder state: state = `ticket.md` frontmatter plus the relation keys of `relations.md` (`children`, `changes`, `prs`, `commits`, relation directions; `ticket.md` wins on shared keys). Conditions (grammar exact, normative in the spec): `{<field>: v}` eq, `{<field>: {in: [...]}}`, `{<field>: {gte: v}}`, `{<field>: {lte: v}}`, `{<field>: {exists: true|false}}` (non-empty value). On list fields eq/in match when any element matches. Values coerce by declared type (`rank`, `count` numeric; dates as `YYYY-MM-DD` strings; others strings, case-insensitive after trim). An empty value never matches eq/in/gte/lte. All conditions of a rule must hold. `search_weights`, `tix list` and `ticket_search` filters use this function.

### D8 — kb facet configuration is derived and merged
`kbFrontmatterConfig(config, existing?)` → `{searchableKeys, facetKeys}`: kb defaults, ticket keys (`created/updated/resolved/first/last` `date`; `count/rank/total_bytes` `number`), relation directions, `prs`, `commits`, unioned with an existing project list. The exact `facetKeys` list (based on the source's kb config example plus the typed keys) and the non-facet keys are normative in the spec; `searchableKeys` = kb defaults ∪ `title`, `key`, `aliases`. On a key clash with a different `type`, the ticket-declared type wins (a wrong type would silently drop date/number facet rows). Writing it is change 2 / `tix init`.

### D9 — Attachments in Git LFS; LFS policy stays a recommendation
File path `tickets/<KEY>/attachments/<attachment id>-<sanitizeFileName(name)>`, immutability (never overwritten) and the pointer rule are format rules; LFS tracking itself is not (a recommendation, below). A row `location` must match `^attachments/<id>-<sanitizeFileName(name)>$` and be in the tracked-file list, so a row can never point outside its folder. When the file is an LFS pointer, the row's `sha256` and `size` equal the pointer's `oid sha256:<hex>` and `size`; the file exists at the row's path as pointer or content. The check reads the pointer without downloading; a smudged file is hashed streaming up to a byte budget (default 64 MiB, an option), above it a warning "not verified". `repo:<path>@<sha>` and URL rows are unchanged. The format is plain Git LFS on any LFS server: the git host's own LFS by default, or a separate LFS server (e.g. a self-hosted Gitea) named by an optional `url` in the `[lfs]` section of the root `.lfsconfig`; git-lfs then sends every LFS object of the repo there while the git repo stays where it is. The LFS policy is documented as a recommendation: tracking line `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text` in the root `.gitattributes` and `[lfs] fetchexclude = tickets/**` in the root `.lfsconfig` (both shipped as templates, committed by `tix init`, so clones and CI get pointer files only; the `lfsconfig` template carries no `url` — only `tix init --lfs-url <url>` adds it); content scan (secrets, personal data) before a file is staged and files never overwritten, because pushed LFS objects cannot practically be deleted from the git host's LFS and on a separate server deletion is the operator's choice — attachments are treated as permanent either way; quota/cost owned by whoever runs the LFS server (the git host's plan by default, the separate server's operator otherwise); a separate LFS server holds the only copy of the attachment bytes (the git host has pointers only), so it needs its own backup. Attachments have the LFS server's access: the git host's (same as the repo: read = repo read, write = repo push) by default, the separate server's when `lfs.url` is set. On a separate server the git host's web UI shows only the pointer; `tix fetch` reads the file.

### D10 — Versioning, closed layout, body parsing
- `.frontmatter.yaml` (validated by `binding@1`) binds `.md` globs **and** `*/events.jsonl` (per line) and `config.yaml`; a rule's `schema` is one path or a list (both versions during a switch), restricted to versions of the kind fixed by the path (D2). `event@1` lines carry no version field; later versions carry `v` (D4); a line is valid when it validates against exactly one listed `event@N`. `migrate(kind, value, from, to)` covers frontmatter, event lines and config.
- Closed layout over **tracked** files: a ticket folder holds only the five file names plus `attachments/`; the root only the layout entries. The core takes a read adapter and a tracked-file list (untracked `.DS_Store`/temp files are ignored). Every read goes through the adapter (the core opens no paths itself); the adapter reports entry types, symlinks are never followed and a symlink under `tickets/` is an error.
- `index.md` (CI-generated): with a comparison base a changed (added, modified or deleted) `index.md` is an error unless the caller passes `allowIndexChange` (only the CI reindex job does); adding it together with the initial `tickets/` tree (base has no `tickets/`) needs no `allowIndexChange`; its content is checked by schema only.
- Performance budget: a full check of the judo-ng tree (~6,320 tickets, LFS pointers only, no smudged hashing) ≤ 60 s on a CI runner.
- Comment headings are recognised only by the full-line pattern `^### (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) · (.+) · ([cn]-[0-9A-Z]+)$` (greedy author, so `·` in a name is safe); producers demote headings of level ≤ 3 inside comment bodies to level 4; both recognition and demotion apply only outside fenced code blocks. `|` in attachment table cells is escaped `\|`. Conflict markers are checked in `events.jsonl`, frontmatter blocks and outside fenced code in bodies (pasted conflicts in a bug report stay legal inside a fence). Comments are append-only: with a comparison base, a changed or removed existing comment is an error.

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
14. Importer expectations: emit `create` (status only) at Jira `created` when possible, plus an `assign` at the creation instant for the initial assignee; synthesize history so the fold matches the Jira end state; write the two-sided relation events; `from` on moves; kb-safe emission.
15. The generic frontmatter-validation skill and the `.frontmatter.yaml` `checks:` block (source ~L252-272) are dropped; those checks are format-core rules and `binding@1` is closed.
16. `actor` = person display name | configured bot name | lowercase-UUID session id (source: "pi session id or `$USER`").
17. `create` orders first among same-instant events; carries only `status`, never a `done`-category one.
18. `event`, `config` and `binding` schemas added to `.schema/` (source lists 6 kinds); `.schema/` carries every version the binding lists.
19. `comment_themes.pattern` = `|`-separated literal phrases, whole-word, case-insensitive (source: regex rules).
20. `workflow.labels` (optional state → display string) added to `config@1`.
21. Facts line falls back to the date-only `created` when there is no `create` event (source shows full timestamps only).
22. `searchableKeys` adds `key`; `facetKeys` adds `total_bytes`, `prs`, `commits`.
23. A smudged attachment above the 64 MiB hash budget gets a "not verified" warning (source: always hashed).
24. Validity rules beyond the source: size limits, symlinks, attachment `location` confinement, `allowIndexChange`, base-folder stability, the new-`src`-move and new-`create` base rules, `src` exemption only in imported folders, event id collisions, append-only comments vs base, https-only URLs, change path pattern, `.schema/` extra-copy rule.
25. Merge: `events.jsonl` and `comments.md` use git's `merge=union`; derived files are regenerated, never hand-merged.
26. Rendering does not depend on `config.yaml` order (relation keys/rows by `compareStrings`); reserved relation names extended to every kind's keys, kb default keys and `kb`.
27. The guide template carries the T7 routing row (source ~L186 "`tickets/AGENTS.md` says the same"): find a ticket or ask about ticket state → `ticket_handling` (`ticket_search`); owned here per `add-ticket-handling-tool` Deviation 5.

## Risks / Trade-offs

- [`@1` key sets are permanent for imported data] → doubt-reviewed during planning; published `@N` files frozen by hash tests; versioning tested with a synthetic `@2` (events with `v: 2`).
- [No redaction] → comments are append-only and attachments permanent, so redacting a leaked secret or personal data needs a history rewrite (and server-side deletion of the LFS object). Accepted because ticket repos are private; the guide recommends a content scan before staging.
- [Title `"` → `'` replacement] → degrades kb title search for those titles (the body `#` heading keeps the original and stays searchable).
- [Derived agreement depends on the emitter] → semantic comparison + spec-defined grammar; `yaml` pinned to an exact version; rendering bound to `@N`.
- [Full-tree check time on ~6,320 tickets] → budget ≤ 60 s on a CI runner (pointers only), held by a scenario.
- [No neighbour summaries in `relations.md`] → `index.md` and `kb_neighbors` reach the neighbour's title.
- [Archived changes not indexed by kb] → deviation 13; a repo can override `exclude`.
- [DOX noise in DOX-enabled repos] → D11, follow-up in kb.
- [kb lowercases facet values] → conditions are case-insensitive by definition.

## Migration Plan

New package, no existing data here. Consumers pin the version. A future `@2` ships `migrate` entries, wrapped by `tix migrate` later.

## Open Questions

Planning is paused here. Doubt-review cycle 3 (the last of three) found the questions below, which need a decision before the `@1` key sets stand. Scenario-design and the test-task fold have not run yet.

**Blocking: need a decision**

1. **Config changes vs append-only events.** Every move without `src` is checked against the current `config.yaml`. Renaming or removing a state, transition or relation type therefore makes old events invalid forever, and regeneration cannot fix it because the fold still produces the old state name. Options:
   - (a) Check transitions only for events that are new compared with the base. The folded values must still be configured, so a rename means adding the new state and moving tickets to it (recommended).
   - (b) A rename is a versioned `migrate` step that rewrites event history.
   - (c) Config may only grow: states, transitions and relations are never removed or renamed.
2. **`move.from` vs the folded status.** A move's `from` is never compared with the status the fold has reached, so workflow rules and the template's "`cancelled` is terminal" are not enforced across events. With a comparison base, should a new move whose `from` differs from the folded status be an error (recommended) or a warning?
3. **Link/unlink race across folders after a union.** Branch A links two tickets and branch B unlinks them. Each folder breaks same-instant ties by its own random `id`, and the paired events may carry different `ts`. After the union one folder can end linked and the other unlinked, which is an asymmetry error. Options:
   - require paired events to share `ts` and settle ties by something both folders see the same way;
   - list this case under "Not covered" in "Union of valid branches" (recommended).
4. **Downstream `ticket-handler-cli` assumes different rules.** Its design (`design.md` ~L16, ~L150, ~L244; tasks 4.1) assumes:
   - a `.schema/` copy is valid when it equals any bundled version;
   - `.frontmatter.yaml` must equal a bundled binding template;
   - a newer schema version produces a warning;
   - `comment_themes` has "unsafe patterns".
   It also treats `parent` as static. Should it be aligned with this change now (recommended), or in that change's own planning?

**Actionable cycle-3 findings: not yet applied**

- `config@1` `relations[].name`/`inverse` gets the pattern `^[a-z][a-z0-9_]*$`, and `parent` and `child` become reserved relation names.
- `parent` is derived only:
  - it is forbidden in `edit.fields`;
  - the "Ticket file keys" order moves it out of the static block;
  - Deviations gets a new entry, because the source lists `parent` as a static field.
- The emitter fallback covers every string, not just titles. A string that cannot be plain and contains `"` or `\` gets `"` → `'` and `\` → `/`, and a raw value of this kind fails validation. `people` aliases match after the same normalisation.
- `regenerate`, `derive`, `readFolderState` and `parseEvents` get signatures and inputs:
  - derived keys are ignored;
  - comment blocks are recovered by the heading grammar;
  - a conflict in a static field is reported as a diagnostic.
- A conflict marker is only the full `<<<<<<< ` … `=======` … `>>>>>>> ` sequence at line start. Add scenarios for a setext heading and for a quoted email reply.
- A Python producer needs a YAML 1.2 core loader without a timestamp resolver, so dates stay strings. The ruamel.yaml behaviour behind this is unverified.
- Duplicate lines: an identical duplicate (same `id`, same content) is dropped at parse and by `regenerate`; the same `id` with different content is an error.
- Key number `(0|[1-9][0-9]*)` (no leading zeros). Ids are uppercase Crockford `[0-9A-HJKMNP-TV-Z]{6}`, and the comment heading regex follows them.
- No tab before `#` and no tabs in scalars. Integer keys get `maximum: 9007199254740991`.
- A folder without a `create` event must carry `imported_from`. A file under `attachments/` that no row references is an error.
- New task: record the kb DOX-exclusion follow-up promised in D11.

**Not blocking**

The LFS policy remains proposed (D9); the LFS server for the judo-ng import and its quota are settled in `import-jira-tickets` (a check, not a format question).

GCS bucket rejected in favour of Git LFS: one backend with the LFS server's access (the repo's access by default; no Google group, service account or IAM), integrity from the pointer oid, and clones get pointer files only.
