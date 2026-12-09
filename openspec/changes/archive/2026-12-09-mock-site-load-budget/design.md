# Design

## Context

See proposal.md (Why). Code touched:

- `virtual:mock-site/mocks` statically imports every discovered mock
  (`packages/mockup-loop/src/mock-site/plugin.mjs:223-228`); `readDecisions(mocks)` reads every
  `decision.json` (`src/mock-site/decisions.mjs:38`).
- A `decision.json` change reaches the watcher and sends `mock:decisions`; a `mock.tsx`
  add/unlink invalidates the virtual module and sends `full-reload` (`plugin.mjs:236-247`).
- The watcher adds `mockupsDir`, all of `openspec/changes`, and each mock root (`plugin.mjs:233`).
- `optimizeDeps.entries` lists `main.tsx` and every mock (`plugin.mjs:191`).
- `Site.tsx`: `ALL` from the virtual module (`:19`), `selected = ALL.find(id === hid) ?? listed[0]`
  (`:662`), "No mocks yet" when `ALL.length === 0` (`:735`), `data-mk-panes` lists scripted panes
  only (`:55`, `:741`); `isolated()` = phone, fixtures or scripted (`:54`).
- `mock-check` (`src/mock-site/headless.mjs:216-250`) inspects a mock page and runs scripted panes;
  it imports no discovery and no options loader today.
- `mock-decide` dispatches in `run(argv, cwd)` (`src/mock-site/cli.mjs:55-83`).
- `options.mjs` rejects unknown keys (`src/mock-site/options.mjs:22`).
- Six client files import `{ Prism as SyntaxHighlighter } from "react-syntax-highlighter"`; three
  `DiffPanel*` tests `vi.mock` it with a named `Prism` (e.g. `DiffPanelTheme.test.tsx:19-23`);
  `dist/esm/prism.js` has a default export.

## Goals / Non-Goals

**Goals:** smallest change that removes the measured waste and gates heavy mocks.
**Non-Goals:** see proposal. Placement of mocks in proposal folders is the proposal workflow's job.

## Decisions

### D1 Filter decided mocks in the virtual module (durable)

`load()` imports only mocks whose `readDecisions` status is open and exports
`CLOSED = [{ id, status, by, note }]`. On any `decision.json` add/change/unlink the plugin
invalidates the virtual module and sends `full-reload`. `optimizeDeps.entries` stays as is (all
discovered mocks) so a reopen needs no re-optimization. `Site.tsx`: closed rows under
`Show accepted / rejected`; a hash naming a closed id renders its closed entry with the
`mock-decide reopen <id>` hint; "No mocks yet" only when `ALL` and `CLOSED` are both empty.
Rejected: per-document entry modules (more code). Trade-off: a pane document still imports every
OPEN mock, so its count includes the other open mocks (few, since decided ones drop out), and a
heavy open mock can make a light one fail; the hash does not cover other mocks, so `load.json` is a
snapshot of the site at check time. `optimizeDeps.entries` keeps decided mocks: a server-side scan
at start, never a browser load.

### D2 Prism from its single-file entry

`import SyntaxHighlighter from "react-syntax-highlighter/dist/esm/prism"`; test mocks become
`vi.mock("react-syntax-highlighter/dist/esm/prism", () => ({ default: … }))`.

### D3 Ignore the archive in the watcher

`server.watch.ignored: ["**/openspec/changes/archive", "**/openspec/changes/archive/**"]`. The
recursive `openspec/changes` watch stays, so new changes and adopted mocks keep reloading. `onFs`
also handles `unlinkDir`: a vanished directory that held a discovered mock invalidates the
virtual module and sends `full-reload` (a directory `mv` may report only the directory).

### D4 Load phase in `mock-check` (durable)

`Site.tsx` adds `data-mk-iso-panes` (every isolated pane spec: sides, steps, Locate) to the mock
section. `mock-check` resolves the mock dir via `discoverMocks` and the budget via the options
loader, loads each document (`#<id>` and each `?pane=<spec>`) once to warm the server, then in a fresh
browser context loads it again, counting the HTTP requests of that frame only (WebSocket and child
iframes excluded) until 1 s quiet, and elapsed ms; scripted panes at rest (no `mkLoops`). The load
phase runs for any open mock, after the existing inspection and independent of Locate or loop
results; a closed mock exits non-zero ("closed; reopen first") with nothing written. Thumbnails
still run when the existing checks pass, even if only the load budget failed (the load result
joins the exit code afterwards). `mock-thumbs` / `mock-video` refuse closed mocks. It
hashes every file in the mock dir except `decision.json` / `load.json` (paths relative to the mock
dir, SHA-256, first 16 hex) and writes `load.json` via `.load.json.tmp-<pid>` + rename (`lstat`
refuses a symlink; the temp name matches `moveMockDir`'s leftover cleanup). Exit non-zero when any document fails.

`budget` is validated in `options.mjs` (positive integers, named error). `load.json` is added to
`.gitignore` (`**/mockups/**/load.json`): machine-dependent and re-created by `mock-check`.

### D5 Accept gate

`accept`: `lstat` `load.json` (regular file), `pass: true`, recompute the hash from its file list
and the current `mock.tsx`; mismatch, missing file or `pass: false` → non-zero naming
`mock-check <id>`, nothing written. `reject` and `reopen` unchanged.

### D6 Skill guidance

One line in each mockup-loop skill, next to the existing `mock-check` step: "`mock-check` also
measures load; a mock over budget fails and cannot be accepted — slim it, then re-run."

## Seams under test

- `mockSite(options).load("\0virtual:mock-site/mocks")` and `config()` (existing) — open-only
  imports, `CLOSED`, watch ignore; misses the browser.
- `cli.mjs` `run(argv, cwd)` (existing) — accept gate and refusals; misses the site.
- `headless.mjs` `main("check", argv, cwd, deps)` (existing, injectable; deps gain `measure`) —
  budget comparison, `load.json` content and hash, exit code; misses real Vite numbers.
- `options.mjs` option validation (existing `defineMockSite` / options loading) — `budget` shape
  and defaults; misses use at check time.
- `DiffPanel` component render with a mocked `react-syntax-highlighter/dist/esm/prism` (existing
  `DiffPanel*` tests) — the import path and default export; misses real highlighting.
- Fixture-project mock site in a real browser (existing harness of
  `src/__tests__/mock-site-lifecycle-browser.test.ts`) — decided mock never requested, reload on
  decision, closed entry for references, archive move, real request counting.

## Risks / Trade-offs

- [700 may be below what an open mock needs after groups 1–2] → measure first (tasks group 4);
  if an open mock still exceeds it, stop and ask before landing the gate.
- [Full reload on a decision] → small cost; the decision changes what is imported.
- [Machine-dependent ms] → warm-up first; request count is the stable signal; budget configurable.
- [A hand-written `load.json`] → out of scope; the gate guards the agent loop, not an adversary.

## Migration Plan

Existing decided mocks become closed at once. Existing mocks need a `mock-check` before their next
accept. Rollback = revert.
