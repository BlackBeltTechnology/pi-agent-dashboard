# Tasks

## 1. Kit markers and entry shape

Blocked by: none

- [ ] 1.1 Add `data-field-row` to `kit/Row.tsx` (not `ItemRow`) and `data-block-title={label.trim()}` to the `<section>` in `kit/Advanced.tsx` (design D3); verify `npm test -- settings` stays green
- [ ] 1.2 Add `options?`, `altLabels?`, `block?` to `SearchEntry` in `search/settings-index-data.ts`; move the 11 `section: "Advanced"` entries to `block` with their real block title; make `fieldTargetOf` set `advanced = e.block !== undefined` (design D4); update `settings-search.test.ts` / `settings-search-rail.test.tsx` expectations that read `section: "Advanced"`; verify both stay green
- [ ] 1.3 Update the `Row.tsx` / `Advanced.tsx` rows in `packages/client/src/components/settings/kit/AGENTS.md` and the `settings-index-data.ts` / `settings-search.ts` rows in `search/AGENTS.md` (`See change: settings-search-coverage`)

## 2. Exact matching: camelCase key words, option labels, alt labels, block titles

Blocked by: 1

- [ ] 2.1 Write the failing ranking test first, through the `searchSettings()` seam, in `packages/client/src/components/settings/search/__tests__/settings-search.test.ts` (extend; exemplar: same file): real index · `searchSettings("events")` · "Events kept per session" ranks above every hit matching "events" only by a key segment (test-plan #E14)
- [ ] 2.2 Split key segments on lower→upper boundaries before lowercasing (design D5); verify 2.1 passes and "replay" scores `memoryLimits.replayWindowMode` by segment
- [ ] 2.3 Match `altLabels` like `label`, `block` like `section` plus the word "advanced" (design D4)
- [ ] 2.4 Add the option rule before the help-text rule, per word, and replace `why ??=` with the entry-level reason pick (option holding every word > option/keyword > fuzzy > help text) (design D5)
- [ ] 2.5 Update the `settings-search.ts` row in `search/AGENTS.md`

## 3. One-edit prefix typo tolerance with tiered ranking

Blocked by: 2

- [ ] 3.1 Write the failing edit-kind test first, through the `searchSettings()` seam, in `packages/client/src/components/settings/search/__tests__/settings-search.test.ts` (exemplar: same file): synthetic entry label "Gateway timeout" · queries "gatewway", "gatway", "gatexay", "gaetway", "gaetwya" · first four return the entry with reason "similar to “gateway”", two-edit "gaetwya" returns `[]` (test-plan #E9)
- [ ] 3.2 Write the failing prefix test, through the `searchSettings()` seam, in `settings-search.test.ts` (exemplar: same file): synthetic entry label "Sessions kept" · `searchSettings("sesison")` · entry returned via one swap from prefix "session" (test-plan #E10)
- [ ] 3.3 Write the failing ineligible-field test, through the `searchSettings()` seam, in `settings-search.test.ts` (exemplar: same file): real index, and a synthetic entry whose hint alone holds "watchdog" · `searchSettings("sever")`, `searchSettings("wacthdog")` · no field hit for "sever"; `[]` for "wacthdog" (test-plan #E11)
- [ ] 3.4 Write the failing tier test, through the `searchSettings()` seam, in `settings-search.test.ts` (exemplar: same file): synthetic A (hint "router mode") and B (label "Routre limits") · `searchSettings("router")` · A listed before B (test-plan #E12)
- [ ] 3.5 Write the failing cap-after-tier test, through the `searchSettings()` seam, in `settings-search.test.ts` (exemplar: same file): 13 synthetic exact matches + 1 fuzzy · `searchSettings(<word>)` · 12 hits, all exact tier, fuzzy entry absent (test-plan #E13)
- [ ] 3.6 Write the timed test, through the `searchSettings()` seam, in `packages/client/src/components/settings/search/__tests__/settings-search.budget.test.ts` (new; budget lane per `scripts/check-budget-assertions.mjs`; exemplar: `packages/client/src/lib/__tests__/extract-urls.budget.test.ts`): full index + 20 synthetic add-on pages with entries · 20 calls of `searchSettings("server port tunnel")` · median < 50 ms (test-plan #P1)
- [ ] 3.7 Add to `settings-search.budget.test.ts`, through the `searchSettings()` seam (exemplar: `extract-urls.budget.test.ts`): same workload · 20 calls of `searchSettings("sesison memmory limitz")` (fuzzy path) · median < 50 ms (test-plan #P2)
- [ ] 3.8 Add the memoised fuzzy word list per entry and the bounded Damerau one-edit prefix check for words of length ≥ 5, eligible fields only, label fuzz 4 / other fuzz 2, reason `similar to “<word>”`, tier sort before the cap (design D7); verify 3.1–3.7 pass and the existing `searchSettings("flows", …)` empty-result test stays green
- [ ] 3.9 Update the `settings-search.ts` row in `search/AGENTS.md` (fuzzy tier, length ≥ 5, eligible fields) and add the DOX record for `settings-search.budget.test.ts`

## 4. Index completeness and drift guard

Blocked by: 1, 2

- [ ] 4.1 Make every field row detectable and addressable (design D3): add `testId` to every `Row` field lacking one (e.g. `RemoteAccessPage.tsx:150-151`, `SecurityOverviewPage.tsx:194`, `PiRuntimeSection.tsx:262`); make `NumField` (`RetrySettingsSection.tsx:203`) pass `testId` to `Row` with the input id following `RowNumber`; make the retry `Field` (`RetrySettingsSection.tsx:240-251`) render through `Row` or carry `data-field-row` + `data-testid` + `aria-label`; audit `settings/**` for other non-`Row` field components and treat them the same; update tests reading changed input ids; verify the drift guard (4.6) reports no field row without a test id
- [ ] 4.2 Write the failing checker tests first, through the `checkIndexDrift()` seam, in `packages/client/src/components/settings/search/__tests__/index-drift-check.test.ts` (new; exemplar: `packages/client/src/components/settings/search/__tests__/settings-search.test.ts`): synthetic page rows with one `data-field-row` lacking an id, label "Wait up to" · `checkIndexDrift(...)` · offenders include `{page, label: "Wait up to", rule: "no-test-id"}` (test-plan #E16)
- [ ] 4.3 Add to `index-drift-check.test.ts`, through the `checkIndexDrift()` seam (exemplar: `settings-search.test.ts`), one case per rule: row `server-example` with no entry → offender names id and `server` (test-plan #E17); label "Replay window shape" vs entry "Replay mode" → offender names both, and with `altLabels: ["Replay window shape"]` → none (test-plan #E18); rendered option "Newest" missing from entry → offender names "Newest", and id on `DYNAMIC_OPTIONS` → none (test-plan #E19); row in block "Session memory limits", entry `block` undefined → offender names row and both titles (test-plan #E20); entry `ghost-row` with no element → offender, and on `NO_STATIC_ROW` / `setup-*` / `plugin-*` / `embedded-plugin-*` → none (test-plan #E21); id on `RENDERED_ONLY_WHEN` that is rendered → stale-exception offender (test-plan #E22); rail page `providers` with zero rows not on `PAGES_WITHOUT_FIELD_ROWS` → offender, listed → none (test-plan #E23); 3 violations on 2 pages → 3 offenders returned (test-plan #E24)
- [ ] 4.4 Implement `checkIndexDrift(pagesRows, entries, lists)` in a fixture module beside the drift test (design D1, seams); verify 4.2–4.3 pass
- [ ] 4.5 Build the drift-guard fixture (design D6): stub every endpoint the built-in pages fetch, config with gated rows on, and the bounded expand helper (two selectors, 50-click cap)
- [ ] 4.6 Write the rendered drift guard, through the rendered `SettingsPanel` DOM seam, in `packages/client/src/components/settings/search/__tests__/settings-index-drift.test.ts` (new; exemplar: `packages/client/src/components/settings/search/__tests__/field-jump.test.ts`; harness glue copied from `settings/__tests__/settings-page-composition.test.tsx`): `SettingsPanel` with the drift fixture, every rail page, blocks expanded · collect rows, run `checkIndexDrift` · returns `[]` and locale is `en` (test-plan #E25); run it and capture the full offender list
- [ ] 4.7 Add to `settings-index-drift.test.ts`, through the rendered `SettingsPanel` DOM seam (exemplar: `field-jump.test.ts`): a page whose toggle stays `aria-expanded="false"` after click · expand helper runs · stops after 50 clicks with a "did not converge" offender, test does not hang (test-plan #F3)
- [ ] 4.8 Add to `settings-index-drift.test.ts`, through the rendered `SettingsPanel` DOM seam and `checkIndexDrift()` (exemplar: `field-jump.test.ts`): fixture endpoint for one page returns 500 · drift guard over that page · offender "page renders no field row" names the page (test-plan #X1)
- [ ] 4.9 Write the real-index tests, through the `searchSettings()` seam, in `settings-search.test.ts` (exemplar: same file): `searchSettings("replay")` includes `server-replay-mode` and `server-max-replay` on `server` (test-plan #E1); `searchSettings("recent only")` includes `server-replay-mode` with `why === "matches “Recent only”"` (test-plan #E2); `searchSettings("session memory limits")` includes `server-max-cached` and `server-replay-mode` with section "Session memory limits" (test-plan #E3); `searchSettings("advanced replay")` includes `server-replay-mode` (test-plan #E4); each of the 8 Server block row labels returns its row on `server` with section "Session memory limits" (test-plan #E5); "hosts that skip sign-in" and "networks that may ask to join" both include `trusted-networks` (test-plan #E6); `searchSettings("sesison memory")` lists `server-max-cached` first in the fuzzy tier with `why === "similar to “sessions”"` (test-plan #E7); "tokne" includes `token-stats` via fuzzy while "prot" returns no fuzzy-only hit (test-plan #E8); `searchSettings("flows", pages)` stays `[]` on the enlarged index (test-plan #E15)
- [ ] 4.10 In one pass: rename stale entry ids to row test ids (design D2), add an entry for every unindexed field row (label, alt labels, help text reconciled with the page's help, key, keywords, options, block, section), and fill the exception lists with a reason per id; update hard-coded ids in `settings-search-rail.test.tsx`, `settings-search.test.ts`, `field-jump.test.ts`; verify 4.6–4.9 and all settings tests pass
- [ ] 4.11 Add the DOX records for `index-drift-check.test.ts`, `settings-index-drift.test.ts` and the fixture module (rows in `search/AGENTS.md` or sidecars, per the size rule) and update the `settings-index-data.ts` row (ids = test ids, coverage enforced by the drift guard)

## 5. User documentation

Blocked by: 2, 3

- [ ] 5.1 Update `packages/docs-site/src/content/docs/mobile-sharing-settings/settings-dashboard.mdx`: the search box finds a setting by name, help text, option value (for example "Recent only") and tolerates a one-letter typo in longer words; run `pnpm --filter ./packages/docs-site build`, `check-frames` and `check-inventory`

## 6. Promote durable decisions

Blocked by: 3, 4

- [ ] 6.1 Delegate to DocScribe: record design D1 (hand-maintained index + rendered drift guard, `data-field-row` / `data-block-title` markers, exception lists) and D7 (one-edit prefix fuzzy, length ≥ 5, eligible fields, exact tier first) in `docs/architecture.md` or the settings topic doc; verify the section exists and cites `settings-search-coverage`

## 7. Rail integration

Blocked by: 3, 4

- [ ] 7.1 Write the option-hit jump test, through the rail search box seam, in `packages/client/src/components/settings/__tests__/settings-search-rail.test.tsx` (extend; remapped: `.tsx` sibling of the L1 glob `*.test.ts`, vitest runs it; exemplar: same file): Settings open on Appearance, Server's "Session memory limits" block collapsed · type "recent only", Enter · route `/settings/server`, block expanded, `server-replay-mode` has `data-flash="true"`, query empty (test-plan #F1)
- [ ] 7.2 Add to `settings-search-rail.test.tsx`, through the rail search box seam (remapped as 7.1; exemplar: same file): Settings open · type "sesison memory", pick `server-max-cached` · `/settings/server` open and `server-max-cached` pulses (test-plan #F2)
