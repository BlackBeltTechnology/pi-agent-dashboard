# Design

## Context

See proposal.md - Why. Current state:

- Search is a pure function over a static list. `scoreTerm` tries fixed rules per query word
  (`packages/client/src/components/settings/search/settings-search.ts:66-82`): label, key segment, exact keyword,
  help text (score 6, `why = hint`), section, page label/group (score 7 for every entry on the page), key
  substring, keyword substring. `scoreEntry` keeps the first word's reason (`why ??=`, `settings-search.ts:84-95`).
  `pageHits` matches page titles only, no fuzz (`settings-search.ts:86-98`).
- `keySegments` lowercases before splitting (`settings-search.ts:61`), so camelCase boundaries are lost.
- `SearchEntry` has `label`, `hint`, `section`, `key`, `kw` (`search/settings-index-data.ts:11-23`). 11 entries carry
  `section: "Advanced"` (`settings-index-data.ts:58,59,60,69,71,73,74,77,89,90,98`); `fieldTargetOf` derives
  `advanced` from that (`settings-search.ts:113`), but `jumpToField` opens any collapsed block anyway
  (`search/field-jump.ts:56-71`), so the flag is not load-bearing.
- Server › "Session memory limits" block: 8 rows (`pages/ServerPage.tsx:162-221`, passes `count={7}`); the index has
  one, id `replay` (`settings-index-data.ts:98`), whose row test id is `server-max-events` (`ServerPage.tsx:165`).
  The replay-mode help text itself contains "Recent only" (`ServerPage.tsx:209`).
- Kit: `Row` renders `role="group"` + `data-testid` + `aria-label` (`kit/Row.tsx:58-60`); `ItemRow` emits the same
  attributes for data-driven / link rows (`kit/ItemRow.tsx:24`, e.g. `provider-${id}` in `ProviderAuthSection.tsx:1222`,
  link row `server-remote` in `ServerPage.tsx:155`). `RowSelect` renders `<option>` (`pages/RowControls.tsx:55-67`);
  `Segmented` renders `role="radio"` buttons with the label as text (`kit/Segmented.tsx:10-22`); `OptionCard` is
  `role="radio"` with a title span and `aria-describedby` summary (`kit/OptionCard.tsx:23-35`).
- `Advanced` renders children only while open, and its toggle text is `{label}{count} settings`, with no attribute
  exposing the label (`kit/Advanced.tsx:17-38`).
- Config-dependent label: `trusted-networks` is "Hosts that skip sign-in" or "Networks that may ask to join"
  (`pages/WifiTrustRows.tsx:41`).
- About 13 config-backed `Row`s carry no `testId` (e.g. `pages/RemoteAccessPage.tsx:150-151`,
  `pages/SecurityOverviewPage.tsx:194`, `PiRuntimeSection.tsx:262`). `NumField` renders `<Row keyName>` without
  `testId` and puts the id on its inner `NumberInput` (`RetrySettingsSection.tsx:203-208`).
- Some field rows do not use kit `Row` at all: the retry section's local `Field` is a plain `<div>` + label + `NumberInput`
  (`RetrySettingsSection.tsx:240-251`, used at `:362,365,369`). Other such components: unverified.
- Entries with no static row: `anthropic-key`, `openai-key`, `add-provider` (`settings-index-data.ts:62-64`).
- `settings-page-composition.test.tsx` renders `SettingsPanel` but stubs only `/api/config`, `/api/health`,
  `/api/plugins`, `/api/pi-settings` (`__tests__/settings-page-composition.test.tsx:74-91`) and exports nothing.
- Existing tests hard-code ids that D2 renames (`__tests__/settings-search-rail.test.tsx:77,174` uses `session-heap`;
  `search/__tests__/settings-search.test.ts:40`).

## Goals / Non-Goals

**Goals:** close today's gaps, make future gaps a test failure, keep `searchSettings` a small pure function.

**Non-Goals:** translated-label search; a generated index; Folder settings scope (folder pages render under
`useFolderScope()` and are not rendered by the guard); add-on manifest entries; data-driven list rows; checking
help text (HelpTip content is not in the DOM).

## Decisions

### D1 Hand-maintained index + rendered drift guard (durable)

- **Context:** the index drifted because nothing ties it to the pages.
- **Choice:** keep `SEARCH_ENTRIES` hand-written and add `search/__tests__/settings-index-drift.test.ts`, which
  mounts `SettingsPanel` once with its own fixture (D6) and visits every rail page. Per page it:
  1. expands only `[data-testid="settings-advanced"] > button[aria-expanded="false"]` and
     `button[aria-expanded="false"][data-reveals]` (the two selectors `jumpToField` uses), re-querying after each
     click, capped at 50 clicks;
  2. collects field rows = elements with `data-field-row` (D3): test id, `aria-label`, option labels (`option` text;
     accessible name of each `role="radio"` inside the row), enclosing block title (`data-block-title` of the
     nearest `settings-advanced` section);
  3. asserts the rules of the spec requirement "Index coverage is enforced by a test" and reports all offenders.
  Exception lists live in the test: `RENDERED_ONLY_WHEN` (id → condition; asserted NOT rendered so it cannot rot),
  `NO_STATIC_ROW` (id → reason; e.g. provider key entries), `DYNAMIC_OPTIONS` (ids whose options come from data),
  `PAGES_WITHOUT_FIELD_ROWS`. The orphan check covers entries with `page !== "setup"` and ids not starting
  `plugin-` / `embedded-plugin-`; it matches any `[data-testid]` on the page, so an entry may point at an
  `ItemRow` or card.
- **Rejected:** generated index (user chose B); clicking every `aria-expanded=false` button (opens HelpTips,
  pickers, menus); selecting `[role="group"][data-testid]` (sweeps in `ItemRow` entity and link rows).

### D2 Entry ids equal row test ids

Rename stale ids to the row's test id (e.g. `replay` → `server-max-events`, `session-heap` →
`session-heap-max-old-space`) and update the tests that hard-code them.

### D3 Kit markers: `data-field-row` on `Row`, `data-block-title` on `Advanced`

`Row` adds `data-field-row` (only `Row`, not `ItemRow`); `Advanced` adds `data-block-title={label.trim()}` on its
`<section>`. Test-only reads; no visual change. Field rows not built on `Row` (the retry `Field`, and any others an
audit of `settings/**` finds) render through `Row` or carry `data-field-row` + `data-testid` + `aria-label` themselves.
Every field row gets a `testId` on the row element; `NumField` passes it to `Row` and its input follows `RowNumber`'s
convention (`pages/RowControls.tsx:33`), updating the tests that read the old input id. Completeness is checked by the
guard (any `data-field-row` without a test id fails), not by grep.

### D4 Entry shape: `options`, `altLabels`, `block`

- `options?: string[]` — option labels.
- `altLabels?: string[]` — other labels the row shows under other config; matched like `label`.
- `block?: string` — title of the collapsible block holding the row. Replaces `section === "Advanced"` as the
  advanced signal: `fieldTargetOf` sets `advanced = e.block !== undefined`. Rows in a block match `block` like
  `section` and also match the word "advanced". The result's secondary line shows `section` when the row has its
  own sub-heading, else `block`. The 11 existing `section: "Advanced"` entries move to `block` with their real
  block title.

### D5 Matching order and reasons

- `keySegments` splits on lower→upper boundaries **before** lowercasing; segment match keeps score 28. A ranking
  regression test pins "label matches first" for common words ("session", "max").
- Option rule runs before the help-text rule, scored like an exact keyword (25), per word.
- Reasons are chosen per entry, not per word: `scoreTerm` returns each word's reason with a kind; after all words
  match, `scoreEntry` picks (1) the first option label containing every query word, else (2) the best option /
  keyword reason, else (3) a fuzzy reason, else (4) a help-text reason. This replaces `why ??=`.

### D6 Drift-guard fixture

A fixture module beside the drift test stubs every endpoint the built-in pages fetch (copying the stubs of
`settings-page-composition.test.tsx` and adding the missing ones the pages request), with a config that turns on
the gated rows where cheap (remote access on, replay > 0). The "every rail page renders ≥ 1 field row" rule
catches a broken stub. Explicit vitest timeout (30 s) for lazy pages.

### D7 One-edit prefix fuzzy, tiered ranking (durable)

- **Context:** "sesison" must find "Sessions kept in memory" without flooding results.
- **Choice:** only for a query word of length ≥ 5 that no exact rule matched: compare it with each fuzzy-eligible
  entry word (label, alt labels, section, block, key words, keywords, options — not help text, not page
  label/group) and with that word's prefixes of length `len-1..len+1`, using a bounded Damerau one-edit check
  ("sesison" ~ "session", the prefix of "sessions"). Entry word lists are computed once per entry and memoised.
  A fuzzy word scores 4 against a label / alt-label word and 2 against any other eligible word, with reason
  `similar to “<entry word>”` naming the best-scoring word; a hit with any fuzzy word is tier 1. So "sesison memory"
  lists "Sessions kept in memory" (label fuzz) above the other "Session memory limits" rows (block fuzz). Sort: tier,
  then score, then index order; cap 12 after sorting. `pageHits` stays exact.
- **Rejected:** Levenshtein ≤ 2 (noisy); a fuzzy library (dependency for ~20 lines); fuzzy on help text or page
  titles ("sever" would list every Server field); words < 5 letters ("prot" ~ "port").

## Seams under test

- `searchSettings(query, pages, opts, entries)` (existing) — catches matching, tiering, reasons, cap, timing of a
  pure call; misses whether the index reflects the pages.
- `checkIndexDrift(pagesRows, entries, lists)` (new; pure function in the drift-test fixture module returning every
  offender) — lets each failure rule (missing id, label, option, block, orphan, rot, empty page) be tested with
  synthetic rows without breaking a real page; misses DOM collection.
- `SettingsPanel` rendered page DOM with `data-field-row` / `data-block-title` markers (existing seam, markers new:
  a stable test-only contract instead of DOM-shape guessing) — catches missing / mislabelled / option-incomplete /
  misplaced / orphan entries for the fixture config; misses Folder scope, add-on pages, help text.
- Rail search box in `SettingsPanel` (existing, `settings-search-rail.test.tsx`) — catches that a picked option or
  typo hit opens the page and pulses the row; misses ranking detail.

## Risks / Trade-offs

- [Fixture upkeep: a page adds an endpoint] → the "≥ 1 field row per page" rule fails loudly, naming the page.
- [Fuzzy noise] → length ≥ 5, one edit, no help text / page titles, tier below exact, cap 12.
- [Timing assertion in jsdom is flaky] → time the pure `searchSettings` call over the full index, budget 50 ms,
  median of several runs.
- [Labels via `t()` fallback] → unverified that every `t()` returns English in tests; the drift test asserts the
  locale is `en` before collecting.
- [`ServerPage` passes `count={7}` for 8 rows] → out of scope; noted for a follow-up.
