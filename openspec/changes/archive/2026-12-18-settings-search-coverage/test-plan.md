# Test Plan — settings-search-coverage

Stage: design   Generated: 2026-12-18

Seams (confirmed): S1 `searchSettings()` · S2 `checkIndexDrift()` (new) · S3 rendered `SettingsPanel` DOM with
`data-field-row` / `data-block-title` · S4 rail search box in `SettingsPanel`.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | What search finds — camelCase key words | EP | L1 | automated | real index + Settings pages (S1) | `searchSettings("replay")` | hits include ids `server-replay-mode` (key `memoryLimits.replayWindowMode`) and `server-max-replay`, both pageKey `server` |
| E2 | What search finds / Result rows explain — option label + reason precedence | decision-table (option vs help text both match) | L1 | automated | real index; replay-mode hint also contains "Recent only" (S1) | `searchSettings("recent only")` | hit `server-replay-mode` present; `why === "matches “Recent only”"` (not the help text) |
| E3 | What search finds — block title | EP | L1 | automated | real index (S1) | `searchSettings("session memory limits")` | hits include `server-max-cached` and `server-replay-mode`, each `section === "Session memory limits"` |
| E4 | What search finds — rows in a block match "advanced" | EP | L1 | automated | real index (S1) | `searchSettings("advanced replay")` | hits include `server-replay-mode` |
| E5 | Every field row indexed — 8 Session memory limits rows | EP (each member) | L1 | automated | real index (S1) | `searchSettings(<label>)` for each of the 8 row labels on Server's block | each returns its row id under pageKey `server` with section "Session memory limits" |
| E6 | Every field row indexed — alt labels | decision-table (label A / label B) | L1 | automated | real index (S1) | `searchSettings("hosts that skip sign-in")` and `searchSettings("networks that may ask to join")` | both include id `trusted-networks` |
| E7 | What search finds — typo, label fuzz ranks above block fuzz | BVA (1 edit, swap) | L1 | automated | real index (S1) | `searchSettings("sesison memory")` | first fuzzy-tier hit is `server-max-cached` ("Sessions kept in memory") with `why === "similar to “sessions”"`; other "Session memory limits" rows follow it |
| E8 | What search finds — 5-letter floor | BVA (length 5 vs 4) | L1 | automated | real index (S1) | `searchSettings("tokne")` vs `searchSettings("prot")` | "tokne" includes `token-stats` via fuzzy; "prot" returns no hit whose only match is fuzzy (every hit matches "prot" exactly as a substring) |
| E9 | What search finds — edit kinds | EP (insert / delete / substitute / swap / two edits) | L1 | automated | synthetic entries, label "Gateway timeout" (S1) | query words "gatewway", "gatway", "gatexay", "gaetway", "gaetwya" | first four return the entry with `why` "similar to “gateway”"; two-edit "gaetwya" returns `[]` |
| E10 | What search finds — prefix rule | BVA (query vs longer word) | L1 | automated | synthetic entry label "Sessions kept" (S1) | `searchSettings("sesison")` | entry returned (one swap from prefix "session" of "sessions") |
| E11 | What search finds — help text and page titles not fuzzy | EP (ineligible fields) | L1 | automated | real index; synthetic entry whose hint alone holds "watchdog" (S1) | `searchSettings("sever")`; `searchSettings("wacthdog")` on synthetic list | "sever": no field hit; "wacthdog": `[]` |
| E12 | What search finds — exact tier before fuzzy tier | decision-table (exact help-text hit vs fuzzy label hit) | L1 | automated | synthetic entries A (hint "router mode") and B (label "Routre limits") (S1) | `searchSettings("router")` | A listed before B although B's fuzzy score is against a label |
| E13 | What search finds — cap after tier sort | BVA (12 exact + fuzzy) | L1 | automated | 13 synthetic exact matches + 1 fuzzy (S1) | `searchSettings(<word>)` | 12 hits, all exact tier; fuzzy entry absent |
| E14 | What search finds — label matches first after camelCase split | EP | L1 | automated | real index (S1) | `searchSettings("events")` | "Events kept per session" (label starts with "Events") ranks above every hit matching "events" only by a key segment |
| E15 | What search finds — no new false positives | regression | L1 | automated | enlarged real index (S1) | `searchSettings("flows", pages)` | `[]` |
| E16 | Index coverage test — field row without test id | decision-table (rule) | L1 | automated | synthetic page rows incl. one `data-field-row` with no id, label "Wait up to" (S2) | `checkIndexDrift(...)` | offenders include `{page, label: "Wait up to", rule: "no-test-id"}` |
| E17 | Index coverage test — unindexed row | decision-table | L1 | automated | synthetic row `server-example` on `server`, no entry (S2) | `checkIndexDrift(...)` | offender names `server-example` and `server` |
| E18 | Index coverage test — label mismatch / alt label ok | decision-table | L1 | automated | row label "Replay window shape"; entry label "Replay mode", then entry with `altLabels: ["Replay window shape"]` (S2) | `checkIndexDrift(...)` | first: offender names both labels; second: no offender |
| E19 | Index coverage test — missing option / dynamic options exempt | decision-table | L1 | automated | row options ["Keep start and recent","Recent only","Newest"]; entry options lacks "Newest"; then id on `DYNAMIC_OPTIONS` (S2) | `checkIndexDrift(...)` | first: offender names "Newest"; second: none |
| E20 | Index coverage test — block mismatch | decision-table | L1 | automated | row in block "Session memory limits"; entry `block` undefined (S2) | `checkIndexDrift(...)` | offender names row and both block titles |
| E21 | Index coverage test — orphan / exceptions | decision-table | L1 | automated | entry id `ghost-row` on `server`, no element; then on `NO_STATIC_ROW`; entries `setup-*`, `plugin-*`, `embedded-plugin-*` with no element (S2) | `checkIndexDrift(...)` | first: offender `ghost-row`; listed/setup/plugin ids: none |
| E22 | Index coverage test — exception list rot | state (listed → rendered) | L1 | automated | id on `RENDERED_ONLY_WHEN` that is rendered (S2) | `checkIndexDrift(...)` | offender names the id as stale exception |
| E23 | Index coverage test — page with no field rows | decision-table | L1 | automated | rail page `providers` with zero rows, not on `PAGES_WITHOUT_FIELD_ROWS` (S2) | `checkIndexDrift(...)` | offender names `providers`; listed page: none |
| E24 | Index coverage test — reports every offender | EP (multiple) | L1 | automated | 3 synthetic violations on 2 pages (S2) | `checkIndexDrift(...)` | returns 3 offenders (not first-only) |
| E25 | Every field row indexed + coverage test — real pages | integration | L1 | automated | `SettingsPanel` with drift fixture, every rail page, blocks expanded (S3) | run drift guard | `checkIndexDrift` over collected rows returns `[]`; locale is `en` |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | What search finds — results keep up | micro perf, timed | L1 | automated | full index + 20 synthetic add-on pages with entries (S1) | median of 20 `searchSettings` calls for "server port tunnel" < 50 ms | 20 runs |
| P2 | What search finds — typo query keeps up | micro perf, timed | L1 | automated | same workload; query "sesison memmory limitz" (all fuzzy-path words) (S1) | median of 20 calls < 50 ms | 20 runs |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Picking a result opens the page and pulses the field — option hit inside a collapsed block | state-transition (collapsed → expanded) | L1 | automated | Settings open on Appearance; Server's "Session memory limits" block collapsed (S4) | type "recent only", Enter | route `/settings/server`; block expanded; `server-replay-mode` has `data-flash="true"`; query empty |
| F2 | Picking a result — typo hit | state-transition | L1 | automated | Settings open (S4) | type "sesison memory", pick `server-max-cached` | `/settings/server` open; `server-max-cached` pulses |
| F3 | Index coverage test — expand loop terminates | invariant (bounded loop) | L1 | automated | page whose toggle stays `aria-expanded="false"` after click (S3 fixture helper) | expand helper runs | stops after 50 clicks; returns a "did not converge" offender for the page; test does not hang |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Index coverage test — broken page fixture | fault-injection (abort) | L1 | automated | fixture endpoint for one page returns 500 (S3 + S2) | drift guard over that page | offender "page renders no field row" names the page (not a silent pass) |

---

## Coverage summary

- Requirements covered: 4/4 (What search finds; Result rows explain the match; Every rendered built-in settings field row is indexed; Index coverage is enforced by a test)
- Scenarios by class: edge 25 · perf 2 · frontend 3 · error 1
- Scenarios by level: L1 31 · L2 0 · L3 0
- Scenarios by disposition: automated 31 · manual-only 0

## New infra needed

- Drift-guard fixture module (stubs every endpoint the built-in pages fetch) + `checkIndexDrift` — task 4.2/4.3.
- F1/F2 live in `settings-search-rail.test.tsx`, a `.tsx` vitest file: the configured L1 glob is `packages/*/**/__tests__/*.test.ts`; vitest runs `.tsx` too.
