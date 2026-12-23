# packages/tix-api/src/format/__tests__

Test names carry test-plan ids (`E12`, `X3`, `P4`). `*-git` files use real temporary repos.

| File | Purpose |
|------|---------|
| `attachments-git.test.ts` | Overwritten attachments vs base; real LFS clone (skips without `git-lfs`). See change: add-ticket-common-format. |
| `attachments.test.ts` | Rows, locations, pointer agreement, hash budget. See change: add-ticket-common-format. |
| `base-git.test.ts` | Landing on a base: stale moves, imports, immutability, union merges, config races. See change: add-ticket-common-format. |
| `base.test.ts` | Import shape without base; base read faults. See change: add-ticket-common-format. |
| `comment-themes-git.test.ts` | Theme removed from config → warning. See change: add-ticket-common-format. |
| `comment-themes.budget.test.ts` | Matcher linear time + window (nightly). See change: add-ticket-common-format. |
| `comment-themes.test.ts` | `matchThemes`, pattern bounds. See change: add-ticket-common-format. |
| `comments-git.test.ts` | Append-only comments vs base. See change: add-ticket-common-format. |
| `comments.test.ts` | Headings, order, fences, `demoteHeadings`. See change: add-ticket-common-format. |
| `conditions.test.ts` | `evaluateCondition`, `searchWeight`, condition shape. See change: add-ticket-common-format. |
| `config-git.test.ts` | Renames, retirements, config edits vs base. See change: add-ticket-common-format. |
| `config.test.ts` | `config.yaml` checks, names, people, modules. See change: add-ticket-common-format. |
| `derive-git.test.ts` | Uninitialised submodule; CRLF checkout. See change: add-ticket-common-format. |
| `derive.test.ts` | Golden bytes, agreement, determinism, unreadable input. See change: add-ticket-common-format. |
| `emitter.test.ts` | Canonical bytes, normalisation, idempotence. See change: add-ticket-common-format. |
| `events-git.test.ts` | `create` status, same-status moves, autocrlf. See change: add-ticket-common-format. |
| `events.test.ts` | Line parsing, event shape, fold. See change: add-ticket-common-format. |
| `hardening.test.ts` | Regressions of security review: crashes, hangs, symlinks, path escapes, fake pointers. See change: add-ticket-common-format. |
| `helpers.test.ts` | Pinned helper vectors, `stateRank`. See change: add-ticket-common-format. |
| `hostile-input.budget.test.ts` | 1 s per hostile file, 60 s per tree (nightly). See change: add-ticket-common-format. |
| `key-roles.test.ts` | `key_roles`, `key-role-*`. See change: add-ticket-common-format. |
| `package-manifest.test.ts` | `yaml` exact pin. See change: add-ticket-common-format. |
| `relations-git.test.ts` | Re-parent on two branches. See change: add-ticket-common-format. |
| `relations.test.ts` | Symmetry, targets, URLs, change paths. See change: add-ticket-common-format. |
| `schema-registry.test.ts` | Exports, repo schemas, meta-schema, binding, core keys. See change: add-ticket-common-format. |
| `schemas-frozen.test.ts` | Templates pass meta-schema and strict ajv; no regex. See change: add-ticket-common-format. |
| `schemas-tree.test.ts` | Standard validator accepts a valid tree. See change: add-ticket-common-format. |
| `schemas.test.ts` | Per-kind key sets and types. See change: add-ticket-common-format. |
| `templates-git.test.ts` | LFS attribute pattern. See change: add-ticket-common-format. |
| `templates-tree.test.ts` | Freshly initialised tree valid. See change: add-ticket-common-format. |
| `templates.test.ts` | Template config content. See change: add-ticket-common-format. |
| `tree-check-git.test.ts` | Stale move carries `eventId`. See change: add-ticket-common-format. |
| `tree-check-perf.budget.test.ts` | 6,320 tickets ≤ 60 s (nightly). See change: add-ticket-common-format. |
| `tree-check.test.ts` | Layout, keys, conflict markers, bounds, adapter faults, `RULES` = spec table. See change: add-ticket-common-format. |
| `yaml.test.ts` | kb-safe profile; three parsers agree. See change: add-ticket-common-format. |
