## 1. Package scaffold

- [ ] 1.1 Create `packages/ticket-cycle-extension/` — `package.json` (`@blackbelt-technology/pi-dashboard-ticket-cycle-extension`, public, `license`, `files` with `!**/AGENTS.md`, `!**/*.AGENTS.md`; `pi.extensions: ["./src/index.ts"]`; deps `pi-dashboard-ticket-cycle`, `pi-dashboard-kb`, `pi-dashboard-kb-extension`; peer `@earendil-works/pi-coding-agent`, `typebox` as `kb-extension`), `vitest.config.ts` (`setup-home.ts` global setup; alias `pi-dashboard-ticket-cycle` → its `src`), `AGENTS.md`, `README.md`.
- [ ] 1.2 Register in root `vitest.config.ts` `projects` and `.github/workflows/publish.yml` `PACKAGES` (after `ticket-cycle`, `kb`, `kb-extension`).

## 2. Tool

- [ ] 2.1 `src/index.ts`: register `ticket_handling` (description with untrusted-data warning, `promptSnippet`, guideline, TypeBox `{submodule, args}`), submodule registry, unknown-submodule error.
- [ ] 2.2 `src/root.ts`: tickets-root resolution (superproject → toplevel → cwd, bounded `execFile`), kb source coverage → per-source prefix.
- [ ] 2.3 `src/ticket-search.ts`: args validation (fields, ops, limit clamp, query required), freshness via own `createReindexState` + `awaitFreshness`, folder-state cache, filter → key set, prefix push-down (≤ 400) or broad prefix + post-filter, query through `queryWorkerHost().run` with in-process fallback, collapse per ticket, `searchWeight`, sort, cut, `truncated` flag, condensed/json render.

## 3. ticket-cycle additions

- [ ] 3.1 `packages/ticket-cycle/src/init/kb-config.ts` `mergeKbFacetConfig(repoRoot)` (atomic, idempotent, keeps other keys).
- [ ] 3.2 Add the `ticket_handling` routing row to `packages/ticket-cycle/templates/tickets-guide.md`.

## 4. Fixtures and eval

- [ ] 4.1 `scripts/gen-fixtures.ts`: deterministic generator (seeded sample, sorted, reduced text) from a judo-ng imported tree or the anonymous Jira fetch; README section documenting the measurement procedure.
- [ ] 4.2 Generate and commit `fixtures/corpus/` (30 sampled closed tickets, ≥ 300 distractors, ~200 docs) plus `fixtures/title-queries.json`.
- [ ] 4.3 `eval/run-measurement.ts` (opt-in, `TICKET_EVAL_CORPUS`): reproduces the measurement table and the latency budget.

## 5. Docs

- [ ] 5.1 Fill `packages/ticket-cycle-extension/AGENTS.md` rows; delegate any `docs/` prose to DocScribe.
