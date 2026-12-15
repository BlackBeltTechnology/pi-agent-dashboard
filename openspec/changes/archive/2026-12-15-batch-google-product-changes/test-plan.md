# Test Plan — batch-google-product-changes

Stage: design   Generated: 2026-12-15

Levels: L1 = vitest under `packages/google-plugin/src/**/__tests__/`. Rendered-UI rows are remapped L3 → L1: the existing jsdom harness (`client/__tests__/harness.tsx`, real host `ui:dialog`) already covers this surface, and the e2e docker harness seeds no Google account.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Account access edits are applied together (revert by hand) | EP | L1 | automated | stored `{gmail:{level:"send"}}`, draft `{calendar:{level:"read"}}` | `editDraft(acct, draft, "calendar", null)` | returns `{}` |
| E2 | Account access edits are applied together (revert by hand) | BVA (options absent vs false) | L1 | automated | stored gmail `{level:"send"}` (no options), draft gmail `{level:"send", options:{filters:true}}` | `editDraft(..., {level:"send", options:{filters:false}})` | returns `{}` |
| E3 | Pending access edits are visible… (sign-in hint) | decision table | L1 | automated | stored gmail `readonly` (filters on), drive `files`, calendar off | `hasRaise` over 6 drafts: calendar read / gmail send / gmail draft / drive null / gmail readonly+filters off / drive read | true, true, true (rank up), false, false, true |
| E4 | Incremental consent (at-once classification) | decision table | L1 | automated | grant ok vs `reauth_required`; edits: off; covered set; lowering w/o option; lowering + filters on (uncovered); same-level filters off | `changeProducts` per edit | `now` for: off, covered+ok, lowering (both statuses), filters off (reauth); `consented` (Started) for: covered+reauth, lowering+filters-on |
| E5 | Incremental consent (offs do not block the reply) | state-transition | L1 | automated | Gmail+Drive account | `changeProducts({drive:null, calendar:{level:"read"}})`, then the flow completes with grant lacking Drive's scope | response `Started`; store has Drive off before completion; after: Calendar stored, Drive off, no `scope_missing` thrown |
| E6 | Incremental consent (several products, one consent) | EP | L1 | automated | Gmail-only account, grant = gmail scopes | `changeProducts({calendar:read, drive:files, docs:read})` | `oauth.startFlow` called exactly once; requested scopes ⊇ calendar.readonly + drive.file + documents.readonly + granted gmail scopes |
| E7 | Incremental consent (cancelled consent keeps at-once part) | state-transition | L1 | automated | send account | `changeProducts({gmail:{level:"readonly"}, calendar:{level:"read"}})`, flow cancelled | Gmail stored `readonly`, Calendar absent |
| E8 | Mixed consent reply is reported per product (server) | EP | L1 | automated | Gmail account, wish calendar read + drive files | flow completes with calendar scope only | Calendar stored; `missing` = `["drive"]`; Drive keeps previous selection |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Account access edits are applied together | state-convergence | L1 | automated | one account `a@x.com`, Gmail only | set Calendar read, Drive files, Docs read; click Apply | 0 POSTs before Apply; exactly 1 `POST …/accounts/sub-a/products` with `{calendar, drive, docs}` |
| F2 | Pending access edits are visible… | state-transition | L1 | automated | same | set three levels | rows `google-product-row-{calendar,drive,docs}` contain "Changed"; bar text "3 changes not applied" |
| F3 | Account access edits are applied together (Discard) | state-transition | L1 | automated | drafts for Calendar + Drive | click Discard | selects show stored values; bar absent; 0 POSTs |
| F4 | Pending access edits end with the change or the card (collapse) | state-transition | L1 | automated | draft Calendar read | click `google-account-toggle` twice | after reopen Calendar select = "off", no bar, 0 POSTs |
| F5 | Pending access edits are visible… (hint) | decision table | L1 | automated | draft A: Calendar read; draft B: Gmail send→readonly only; draft C: filters on | render each | `google-draft-hint` present for A and C, absent for B |
| F6 | Pending access edits are visible… (accessible names) | EP | L1 | automated | two accounts, both with drafts | query buttons by role | Apply/Discard names contain each email; all names unique (`#B101`) |
| F7 | Google accounts page (primary buttons) | EP | L1 | automated | two accounts, no draft | render | exactly 1 element with `bg-[var(--accent-solid)]` in the section |
| F8 | Pending access edits are visible… (Try again) | state-transition | L1 | automated | account with `missing:["drive"]` and a Calendar draft | render | Drive "Try again" disabled; its `aria-describedby` resolves to visible text containing "Apply or discard" |
| F9 | Pending access edits end with the change or the card (refresh on Started) | state-convergence | L1 | automated | POST answers `{flowId:"f1",…}` | click Apply | `GET /state` called after the POST; draft cleared |
| F10 | Pending access edits end with the change or the card (disconnect) | state-transition | L1 | automated | draft on `a@x.com` | Disconnect → confirm | `drafts` has no entry for its sub (re-rendered card shows no bar) |
| F11 | Product changes reuse the connect dialog | EP | L1 | automated | change intents: `{slides:read, sheets:read}`; `{drive:null, slides:read}` on a Drive account | render dialog | checks for Slides+Sheets ticked; Drive not ticked in the second; intro has no "turning one off … table" text |
| F12 | Mixed consent reply is reported per product (dialog) | decision table | L1 | automated | (a) after flow: refreshed Calendar = wished, `missing:["drive"]`; (b) refreshed: only an off applied, no raised product stored | flow ends `scope_missing` | (a) `google-connect-missing` names Drive, no "Nothing was changed"; (b) "Nothing was changed" |
| F13 | Pending access edits are visible… (i18n) | static scan | L1 | automated | new `t("draft…")` keys in AccountCard/GoogleSettings/ConnectDialog | `client-entry.test.tsx` parity scan | every key present in `catalog["zh-CN"]` and `catalog.hu` |
| F14 | (manual) Pending access edits are visible… | visual/subjective | — | manual-only | draft bar + "Changed" label, Base dark, Base light, one non-base palette, 375 px | human looks | [judgment: label readable, bar not mistaken for an error, buttons reachable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Incremental consent (refused before consent applies nothing) | fault-injection (abort) | L1 | automated | remote browser, built-in local account | `changeProducts({drive:null, calendar:read})` | `409 local_browser_required`; Drive still stored on; `startFlow` not called |
| X2 | Incremental consent (rollback) | fault-injection (abort) | L1 | automated | `oauth.startFlow` throws after gates | `changeProducts({drive:null, calendar:read})` | refusal returned; Drive still stored on |
| X3 | Pending access edits end with the change or the card (refused keeps) | fault-injection (abort) | L1 | automated | POST → 409 `local_browser_required` | click Apply | select still shows drafted value; bar visible; `google-local-required` shown |
| X4 | Pending access edits end with the change or the card (dialog sends) | state-transition | L1 | automated | POST → 409 `disclosure_required`, then `PUT /disclosure` ok, POST → `{applied:true}` | Apply, then Continue in the dialog | bar absent; no "Changed" labels |
| X5 | Pending access edits end with the change or the card (in progress) | fault-injection (abort) | L1 | automated | POST → 409 `consent_in_progress` | click Apply | draft kept; `google-action-error` shown |
| X6 | Incremental consent (live Google) | real dependency | — | manual-only | real Google consent page | Apply Calendar+Tasks+Docs with Drive off; untick Tasks | one Google page lists all three; Drive off at once; dialog names Tasks |

---

## Coverage summary

- Requirements covered: 7/7 delta requirements (3 ADDED access-edit + Mixed reply + 3 MODIFIED).
- Scenarios by class: edge 8 · perf 0 · frontend 14 · error 6
- Scenarios by level: L1 26 · L2 0 · L3 0 (remapped to L1) · — 2
- Scenarios by disposition: automated 26 · manual-only 2

## New infra needed

- none (server tests use the existing fake store / oauth of `consent.test.ts`; client tests use `harness.tsx`)
