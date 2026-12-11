# Proposal

## Why

`mock-check` currently writes a gitignored `load.json` inside each mock directory (`openspec/changes/<change>/mockups/<id>/load.json`). When a change with an accepted mockup is archived in a worktree and merged into the base branch, `git pull` deletes every tracked file under `openspec/changes/<change>/` (including `.openspec.yaml`) but leaves the gitignored `load.json` and its parent directories behind. Both `npx openspec list` and the dashboard's `computeSchemaStatus` treat that leftover ghost directory as an active unpinned change, causing **`Workflow schema: 1 change not pinned`** (and a bogus `0/0` active change) to reappear after every merged change that has a mockup.

## What Changes

- Move the mock-site load-budget record out of `<mockDir>/load.json` into the project root's existing per-root mock-site cache at `<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/<id>.json` (`path.join(cacheDirOf(root), "load", `${id}.json`)`, where `rootId = rootIdOf(root)`).
- Update `writeLoadRecord` and `loadRecordProblem` in `packages/mockup-loop/src/mock-site/load-record.mjs` (and its `.d.mts` + callers `headless.mjs` and `cli.mjs`) to key records by `(root, id)` while hashing `mock.dir`. Remove `load.json` from `hashMockDir`'s `skip` list since load records are no longer written inside mock directories.
- Enforce `MOCK_ID_RE` validation on `<id>`, symmetric symlink refusal on `.vite-mock-site`, `<rootId>`, `load`, and `<id>.json` in both `writeLoadRecord` and `loadRecordProblem` (while allowing `<root>/node_modules` itself to be a symlink, as in test fixtures), and atomic temp-file + rename writes.
- Remove the `**/mockups/**/load.json` rule from `.gitignore` (cache files live inside `node_modules/`, already ignored) and update `packages/mockup-loop` docs and tests.

## Capabilities

### New Capabilities

### Modified Capabilities
- `mockup-site-load-budget`: Move the `Load record` file location from `<mockDir>/load.json` to `<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/<id>.json`; scope `Moved mock keeps its record` explicitly to moves between mock roots within the same project checkout; remove `load.json` from the hash exclusion list.
- `mockup-live-component-site`: Update `Agent decision CLI` (`accept` gate) to require the mock's cached load record at `<projectRoot>/node_modules/.vite-mock-site/<rootId>/load/<id>.json` (with no symlinks at `.vite-mock-site` or below) rather than `<mockDir>/load.json`.

## Discipline Skills

- `review-code` — run before committing the implementation.
- No other checkpoint triggers apply (no auth/secrets/PII/network input, no latency budget change, no schema/DB migration, no new endpoint).

## Impact

- `packages/mockup-loop/src/mock-site/load-record.mjs`, `load-record.d.mts`, `headless.mjs`, `cli.mjs`, `AGENTS.md`
- `packages/mockup-loop/README.md`, `packages/mockup-loop/references/live-mock-site.md`
- `packages/mockup-loop/src/__tests__/mock-site-load-budget.test.ts`, `mock-site-load-budget-browser.test.ts`, `mock-site-core.test.ts`, `mock-site-server.test.ts`, `AGENTS.md`
- `.gitignore`
- Local repo cleanup during apply: remove the ghost `openspec/changes/add-provider-completion-test/` directory and all leftover `**/mockups/**/load.json` files in this checkout (`add-bag-mode-plugin`, `dashboard-grant-pipeline-trust`, `add-context-manager-skill-search`, `package-registered-provider-loading`).
- Docs: none - internal mock-site build cache path change; no user-visible dashboard UI, settings, shortcuts, tools, or CLI flags change.
