# Proposal

## Why

The live-component mock site is slow: on this repository one `?pane=` iframe document issues
~1,590 requests and a two-pane mock page 4,764 (index 43 s cold). The server is not the
bottleneck (median module answer ~5 ms); the browser loads far too many modules per document:

- `react-syntax-highlighter` imported from its barrel becomes 495 prebundled chunk requests per
  document. Measured with `react-syntax-highlighter/dist/esm/prism`: 1,098 per pane (−31%),
  3,288 per page, 37 chunk requests per pane.
- Every document imports every mock, including decided ones: 14 of the 16 live mocks are
  already accepted or rejected and still load in the shell and in every iframe.
- The site's file watcher watches all of `openspec/changes/`, including `archive/` (243 MB).
- Nothing stops a heavy mock from being accepted, so the site degrades again.

## What Changes

- Six client files import Prism from `react-syntax-highlighter/dist/esm/prism`.
- The mock site imports only open mocks. Decided (accepted or rejected) mocks are closed: never
  imported, listed by id, status and note only; a reference to one opens its closed entry;
  `mock-decide reopen` brings one back.
- The watcher ignores `openspec/changes/archive/**`.
- `mock-check <id>` measures the mock's page and every isolated pane document (requests and ms,
  warm) against a budget (default 700 requests / 3,000 ms, `budget` in the mock options) and
  writes `<mockDir>/load.json` with a hash over the files in the mock's directory.
- `mock-decide accept` refuses (non-zero, writes nothing) without a current passing `load.json`.
- The mockup-loop skills tell the agent to run `mock-check` before asking for a decision.

Ownership stays split: the mockup loop owns what a mock is (framework, site, load gate,
decisions). Placing mocks in a proposal's folder stays with the proposal workflow
(`rules.proposal` and plan-proposal Step 1b, through the `mockups.cli` contract), unchanged.
Archiving a proposal moves its folder, mocks included, under `openspec/changes/archive/`, where
the site never discovers or watches them.

## Non-goals

- Moving mocks from the mockup loop (`accept --change`): the proposal workflow owns placement.
- Lazy `import()`, summary cache, per-document entry modules, plugin-registry stubs, API guard,
  HAR rules, HTTP/2, static review mode, Vite warmup, inline panes, ship-change changes,
  deleting archived files.

## Capabilities

### New Capabilities
- `mockup-site-load-budget`: open-only imports, archive never watched, load budget, `load.json`.

### Modified Capabilities
- `mockup-live-component-site`: "Page-level accept and reject" (decided mocks closed, closed
  entry instead of the page overview, empty states), "Reference links and deep-link navigation"
  (a reference to a closed mock opens its closed entry), "Agent decision CLI" (accept gate).
- `mockup-site-environment`: "Mock options are not a build config" (adds `budget`), "Edited and
  added mocks reach the page" (closed mocks render only after reopen).

## Impact

- `packages/client/src/components/{preview/MarkdownContent,preview/FilePreviewOverlay,diff/DiffPanel,tool-renderers/ReadToolRenderer,tool-renderers/WriteToolRenderer,tool-renderers/CtxToolRenderer}.tsx` and the three `DiffPanel*` tests.
- `packages/mockup-loop/src/mock-site/{plugin.mjs,headless.mjs,cli.mjs,options.mjs,options.d.mts}`, `site/Site.tsx`, existing `accept` tests, `README.md`, `references/live-mock-site.md`.
- `packages/mockup-loop/.pi/skills/frontend-mockup-loop/SKILL.md`, `.pi/skills/frontend-mockup-loop-dashboard/SKILL.md`.

## Discipline Skills

- `performance-optimization` — measured load budget.
- `doubt-driven-review` — the accept gate changes a CLI contract.
