# Proposal

## Why

Settings search misses settings that are on screen. It reads a hand-maintained index
(`packages/client/src/components/settings/search/settings-index-data.ts`, 75 entries) that has
drifted from the real pages (about 118 row test ids). Typing "replay" does not find "Replay window
shape" or "Events sent when reopening": 7 of the 8 rows under Server › "Session memory limits" are
not indexed. Typing an option value such as "Recent only" finds nothing, because option labels are
never indexed. A typo such as "sesison" also returns nothing. Nothing tests that the index matches
the pages, so the gaps grow silently with every new row.

## What Changes

- Fill the index: every settings field row on a built-in Settings page gets a test id and an index
  entry whose `id` equals that test id and whose label (or an alternative label, for rows whose label
  depends on configuration) equals the row's English label. Stale entry ids are renamed to the row's
  test id.
- Index option labels: a select / segmented / radio row's option labels (for example "Keep start and
  recent", "Recent only") become searchable, and a hit on one explains itself as
  `matches “Recent only”`.
- Index the collapsed block title: a row inside an Advanced block carries the block's title (for
  example "Session memory limits") as its section, so both the title and the row are findable.
- Split camelCase config keys into words for matching: `memoryLimits.replayWindowMode` matches
  "replay", "window" and "mode".
- Typo tolerance: a query word of 5 or more letters also matches the start of a label, section,
  key, keyword or option word one edit away (insert, delete, substitute or swap two adjacent
  letters), shown as `similar to “sessions”`. Help text and page titles are not fuzzy-matched.
  Fuzzy hits rank below every exact hit.
- Drift guard: a unit test renders every built-in Settings page, expands its collapsed blocks, and fails
  when a field row has no test id or no matching index entry (label, block title, options), when an
  index entry points at nothing, or when a page renders no field rows. Small test-only markers on the
  settings kit (`data-field-row`, `data-block-title`) make rows detectable; named exception lists cover
  config-gated rows, entries with no static row and data-driven options.
- Mockup: skipped — no visual design needed. Results reuse the existing result-row layout; only new
  hits, the existing "matches “…”" reason line and a "similar to “…”" reason appear.

## Non-goals

- Searching translated labels in a non-English UI (zh, hu). The index stays English. Deferred by the
  user as a follow-up.
- Generating the index from rendered pages (option C). The user chose a hand-maintained index guarded
  by a test.
- Any change to the result-row layout, the rail, keyboard handling or the 12-result cap.
- Folder settings scope, add-on manifest entries and help-text accuracy are not checked by the drift guard.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `settings-search`: "What search finds" gains option labels, Advanced block titles, camelCase key
  words and one-edit typo tolerance, and a requirement that every rendered built-in settings row is
  indexed (enforced by a test). "Result rows explain the match" gains the option-label reason.

## Impact

- Code: `packages/client/src/components/settings/search/settings-index-data.ts` (entries; `options`,
  `altLabels`, `block` fields), `settings-search.ts` (option, camelCase and fuzzy scoring),
  `settings/kit/Row.tsx` and `kit/Advanced.tsx` (test markers), about 13 settings pages/sections
  (missing row `testId`s),
  `packages/client/src/components/settings/search/AGENTS.md` (rows).
- Tests: new drift-guard test under `packages/client/src/components/settings/search/__tests__/`;
  extended `settings-search.test.ts`.
- No server, protocol or plugin-manifest change. Add-on (plugin) search entries are unchanged and not
  covered by the drift guard.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/settings-dashboard.mdx

## Discipline Skills

- `doubt-driven-review` — the planning review of the index contract before it stands.
- `systematic-debugging` — if the drift guard surfaces rows that render only under specific config.
- `code-simplification` — the fuzzy matcher must stay small.
