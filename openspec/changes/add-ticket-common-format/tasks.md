## 1. Package scaffold

- [ ] 1.1 Create `packages/ticket-cycle/` — `package.json` (`@blackbelt-technology/pi-dashboard-ticket-cycle`, public, `type: module`, `license`, `files` incl. `schemas/`, `templates/`, `dist/`, `!**/AGENTS.md`, `!**/*.AGENTS.md`, `!dist/**/__tests__`; exports `.` → `dist/format/index.js` + types, `./schemas/*`, `./templates/*`; `build` (tsc via `tsconfig.build.json`, tests excluded) and `prepack` running it, as `packages/app-kit`; deps `yaml`, `ajv`, `ajv-formats`; no kb dependency), `tsconfig.json`, `tsconfig.build.json`, `vitest.config.ts` with `globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"]`, `AGENTS.md`, `README.md`.
- [ ] 1.2 Register the package in root `vitest.config.ts` `projects` and in `.github/workflows/publish.yml` `PACKAGES` (dependency order); note the npm trusted-publisher setup for the first publish in the README.
- [ ] 1.3 Add `.pi/skills/ticket-cycle/SKILL.md` with the format section only (layout, rules, schema ids, validity rules, DOX warning, bucket policy as recommendation) and list it under `pi.skills`.

## 2. Schemas and templates

- [ ] 2.1 Write `schemas/{guide,index,ticket,relations,comments,attachments}@1.json` per the spec's version-1 key sets (`$id` `urn:ticket-common:<kind>@1`, empty-able keys `anyOf [null, X]`, `relations@1` relation keys via `patternProperties`).
- [ ] 2.2 Write `schemas/event@1.json` (`oneOf` by `op`, `move.from/to`, link targets) and `schemas/config@1.json` (design D7: reserved relation names, `bots`, ordered `priorities`, `search_weights` with `{exists: …}`).
- [ ] 2.3 Write `templates/config.yaml` (template workflow + reopen, category map, resolutions, relation pairs incl. self-inverse `relates_to`, `search_weights` 0.6 / 0.8, empty `people`, `bots: [pi-agent]`, `modules`, `local_prefixes`, `attachments`), `templates/frontmatter-binding.yaml` (closed binding incl. `*/events.jsonl` and `config.yaml`), `templates/tickets-guide.md` (`schema: ticket/guide@1`; DOX warning; no `| File | Purpose |` table; bucket policy as recommendation).

## 3. Format core (`src/format/`)

- [ ] 3.1 YAML layer: YAML 1.2 core parse; token-level rules (literal null, aliases/anchors, nested maps, lists of objects, quoted dates); size limits; kb-safe profile check; emitter producing only the profile (`lineWidth: 0`, block lists when needed); total, never throws.
- [ ] 3.2 Bundled schema registry + ajv 2020-12 / ajv-formats (strict, `format` asserted); multi-version binding rules for frontmatter, event lines, config; `.schema/` drift check.
- [ ] 3.3 Events: line parse, ordering (`create` first, instant, id), fold (design D4), per-event transition check, at-most-one `create`.
- [ ] 3.4 Pinned helpers: `compareKeys`, `compareIds`, `compareStrings`, `slug`, `sanitizeFileName`.
- [ ] 3.5 Derivation from the folder alone: derived `ticket.md` keys, facts line, `Parent:` line, `relations.md` (all sections), `comments.md` / `attachments.md` frontmatter, `tags` mirror.
- [ ] 3.6 Folder-state reader and condition evaluator (design D7) + `searchWeight(state, rules)`; safe-pattern check and bounded matcher for `comment_themes`.
- [ ] 3.7 Tree check over a read adapter + tracked-file list: closed layout, binding + `schema:` agreement, key/folder, base-branch folder stability, config-defined values, ids, relation symmetry/targets/parent, change paths (warning), people/bots/modules, `gs://` sha256, comment heading parse + append-only vs base, conflict markers (fence-aware), `index.md` base comparison; returns diagnostics.
- [ ] 3.8 `kbFrontmatterConfig(config, existing?)` (design D8).
- [ ] 3.9 Migration seam `migrate(kind, value, from, to)` (empty for `@1`).

## 4. Docs

- [ ] 4.1 Fill `packages/ticket-cycle/AGENTS.md` rows; delegate any `docs/` prose (package list / architecture mention) to DocScribe.
