# Tasks

## 1. Server: split at-once edits from consent

Seam: `ConnectService.changeProducts`. Harness exemplar: `packages/google-plugin/src/server/__tests__/consent.test.ts` (fake store / oauth / pending flows).

- [x] 1.1 Test the at-once classification table in `packages/google-plugin/src/server/__tests__/consent.test.ts`: grant ok vs `reauth_required` × {off, covered set, lowering without option, lowering + filters on uncovered, same-level filters off} · `changeProducts` per edit · `now` for off, covered+ok, lowering (both statuses), filters off on reauth; `Started` for covered+reauth and lowering+filters-on (test-plan #E4); verify it fails first
- [x] 1.2 Test that offs do not block the reply in `consent.test.ts`: Gmail+Drive account · `changeProducts({drive:null, calendar:{level:"read"}})`, flow completes with a grant lacking Drive's scope · `Started`, Drive off in the store before completion, afterwards Calendar stored, Drive off, no `scope_missing` (test-plan #E5); verify it fails first
- [x] 1.3 Test several products in one consent in `consent.test.ts`: Gmail-only account · `changeProducts({calendar:read, drive:files, docs:read})` · `oauth.startFlow` called once; requested scopes include calendar.readonly, drive.file, documents.readonly and the granted Gmail scopes (test-plan #E6); verify it passes or fails for the right reason
- [x] 1.4 Test that a cancelled consent keeps the at-once part in `consent.test.ts`: send account · `changeProducts({gmail:{level:"readonly"}, calendar:{level:"read"}})`, flow cancelled · Gmail stored `readonly`, Calendar absent (test-plan #E7); verify it fails first
- [x] 1.5 Test the mixed reply on the server in `consent.test.ts`: Gmail account, wish Calendar read + Drive files · flow completes with the Calendar scope only · Calendar stored, `missing` = `["drive"]`, Drive keeps its previous selection (test-plan #E8); verify it passes
- [x] 1.6 Test that a change refused before consent applies nothing in `consent.test.ts`: remote browser, built-in local account · `changeProducts({drive:null, calendar:read})` · `409 local_browser_required`, Drive still stored on, `startFlow` not called (test-plan #X1); verify it fails first
- [x] 1.7 Test the rollback in `consent.test.ts`: `oauth.startFlow` throws after the gates · `changeProducts({drive:null, calendar:read})` · refusal returned, Drive still stored on (test-plan #X2); verify it fails first
- [x] 1.8 Implement in `packages/google-plugin/src/server/connect.ts`: partition into `now` (offs; sets covered by a valid grant; non-raising sets = level not higher and no option turned on) and `consented`. With `consented` empty, apply `now`. Otherwise run the preflight (`consents.has`, `clientOf`, `gateClient`) and write `now` inside `start` right before `deps.oauth.startFlow` (rolled back if it throws). An option turned on needs coverage even with a lowered level. Verify 1.1-1.7 pass and `connect.test.ts`, `consent.test.ts`, `routes-connect.test.ts` stay green
- [x] 1.9 Run the `security-hardening` checklist on the consent-free classification (no edit may raise access without a covering, valid grant); verify by listing each consent-free branch and the scope it relies on in the PR description

## 2. Draft helper

Seam: `client/draft.ts` (new). Harness exemplar: `packages/google-plugin/src/client/__tests__/picker.test.ts` (pure-function vitest).

- [x] 2.1 Test revert-by-hand in `packages/google-plugin/src/client/__tests__/draft.test.ts`: stored `{gmail:{level:"send"}}`, draft `{calendar:{level:"read"}}` · `editDraft(acct, draft, "calendar", null)` · returns `{}` (test-plan #E1); verify it fails first
- [x] 2.2 Test options normalisation in `draft.test.ts`: stored gmail `{level:"send"}` without options, draft with `filters:true` · `editDraft(..., {level:"send", options:{filters:false}})` · returns `{}` (test-plan #E2); verify it fails first
- [x] 2.3 Test the `hasRaise` table in `draft.test.ts`: stored gmail readonly (filters on), drive files, calendar off · 6 drafts (calendar read / gmail send / gmail draft / drive null / gmail readonly+filters off / drive read) · true, true, true, false, false, true (test-plan #E3); verify it fails first
- [x] 2.4 Implement `packages/google-plugin/src/client/draft.ts` (`editDraft`, `effective`, `hasRaise`; shared `levelRank`); verify 2.1-2.3 pass with `npx vitest run packages/google-plugin/src/client/__tests__/draft.test.ts`

## 3. Accounts page: drafts, Apply bar, dialog

Seams: `GoogleSettings` page via `accounts-page.test.tsx`; `ConnectDialog` via `connect-dialog.test.tsx`. Harness exemplar: `packages/google-plugin/src/client/__tests__/accounts-page.test.tsx` + `harness.tsx` (`mockApi`, `state`, `acct`). Remapped L3 → L1 (jsdom): the e2e harness seeds no Google account.

- [x] 3.1 Migrate the existing immediate-POST tests to Apply: `accounts-page.test.tsx` lowering-Gmail and Gmail-off cases (~l.285-300); `connect-dialog.test.tsx` `#A107`-`#A110` and the narrower-reply case (~l.419-500); `#A110` now asserts that the draft is kept. Verify they fail against the current code
- [x] 3.2 Test one POST per Apply in `accounts-page.test.tsx`: account `a@x.com` Gmail only · set Calendar read, Drive files, Docs read, then Apply · 0 POSTs before Apply, exactly 1 `POST /api/plugins/google/accounts/sub-a/products` with all three (test-plan #F1)
- [x] 3.3 Test the labels and the count in `accounts-page.test.tsx`: same input · set three levels · the three rows contain "Changed", the bar reads "3 changes not applied" (test-plan #F2)
- [x] 3.4 Test Discard in `accounts-page.test.tsx`: drafts for Calendar + Drive · click Discard · stored values shown, no bar, 0 POSTs (test-plan #F3)
- [x] 3.5 Test that collapse drops the draft in `accounts-page.test.tsx`: Calendar draft · toggle `google-account-toggle` twice · Calendar select "off", no bar, 0 POSTs (test-plan #F4)
- [x] 3.6 Test the sign-in hint in `accounts-page.test.tsx`: drafts A Calendar read / B Gmail send→readonly only / C filters on · render · `google-draft-hint` shown for A and C, not for B (test-plan #F5)
- [x] 3.7 Test the accessible names in `accounts-page.test.tsx`: two accounts with drafts · query by role · Apply/Discard names contain each email and are unique (test-plan #F6)
- [x] 3.8 Test the primary button count in `accounts-page.test.tsx`: two accounts, no draft · render · exactly one `bg-[var(--accent-solid)]` button in the section (test-plan #F7)
- [x] 3.9 Test Try again while drafting in `accounts-page.test.tsx`: `missing:["drive"]` + Calendar draft · render · Drive "Try again" disabled, its `aria-describedby` resolves to visible text containing "Apply or discard" (test-plan #F8)
- [x] 3.10 Test the refresh on Started in `accounts-page.test.tsx`: POST answers `{flowId:"f1"}` · Apply · `GET /state` called after the POST, draft cleared (test-plan #F9)
- [x] 3.11 Test that disconnect drops the draft in `accounts-page.test.tsx`: draft on `a@x.com` · Disconnect → confirm (state refresh still lists it) · no bar for that account (test-plan #F10)
- [x] 3.12 Test that a refused Apply keeps the draft in `accounts-page.test.tsx`: POST → 409 `local_browser_required` · Apply · select still shows the drafted value, bar visible, `google-local-required` shown (test-plan #X3)
- [x] 3.13 Test that the dialog's POST clears the draft in `accounts-page.test.tsx`: POST → 409 `disclosure_required`, then `PUT /disclosure` ok, POST → `{applied:true}` · Apply, then Continue in the dialog · no bar, no "Changed" labels (test-plan #X4)
- [x] 3.14 Test that `consent_in_progress` keeps the draft in `accounts-page.test.tsx`: POST → 409 `consent_in_progress` · Apply · draft kept, `google-action-error` shown (test-plan #X5)
- [x] 3.15 Implement: `drafts: Record<sub, Wish>` in `GoogleSettings.tsx` (`onDraft`, clear on accepted POST / dialog `onAccepted(sub)` / disconnect, refresh on `flowId`); `AccountCard.tsx` renders `effective()`, "Changed" label in the first cell, action bar (`role="status"`, Discard `btn`, Apply `primaryBtn`, email-scoped `aria-label`s), header suffix, clear on `Disclosure.onToggle(false)`, Try-again reason; testids `google-draft-bar`, `google-draft-apply`, `google-draft-discard`, `google-draft-badge-<product>`. Verify 3.1-3.14 pass
- [x] 3.16 Test the dialog ticks and intro in `packages/google-plugin/src/client/__tests__/connect-dialog.test.tsx`: change intents `{slides:read, sheets:read}` and `{drive:null, slides:read}` on a Drive account · render · Slides+Sheets ticked; Drive not ticked; the intro has no "turning one off … table" text (test-plan #F11); verify it fails first
- [x] 3.17 Test mixed vs narrower reply in `connect-dialog.test.tsx`: (a) refreshed Calendar = wished and `missing:["drive"]`; (b) only an off applied · flow ends `scope_missing` · (a) `google-connect-missing` names Drive, no "Nothing was changed"; (b) "Nothing was changed" (test-plan #F12); verify it fails first
- [x] 3.18 Fix `ConnectDialog.tsx`: `picks` excludes `null`, intro text, mixed-reply branch in `finish` based on consented products only (`missing` intersected with them), `onAccepted(sub)` prop. Verify 3.16-3.17 pass
- [x] 3.19 Test i18n parity via the existing `packages/google-plugin/src/client/__tests__/client-entry.test.tsx`: new `t("draft…")` keys · parity scan · every key present in `catalog["zh-CN"]` and `catalog.hu` of `packages/google-plugin/src/i18n.ts` (test-plan #F13); add the entries and verify it passes

## 4. User documentation

- [x] 4.1 Update the prose of `packages/docs-site/src/content/docs/mobile-sharing-settings/google-connect-dialog.mdx`: access changes on an account card wait for Apply, several products need only one Google sign-in, offs and lowerings apply at once even if Google is cancelled. No new frame: the capture harness seeds no Google account and has no select step, and the existing `google-connect-dialog` frame is unchanged. Verify `pnpm --filter ./packages/docs-site build`, `check-frames` and `check-inventory` pass
- [x] 4.2 Delegate to DocScribe: ADD a Google accounts bullet to `docs/user-features.md` (connect several Google accounts, choose products per account, apply several changes with one sign-in) and map it in `packages/docs-site/src/user-features-map.json` to `google-connect-dialog`. Edit the `packages/google-plugin/src/client/AGENTS.md` rows (AccountCard, GoogleSettings, ConnectDialog, new `draft.ts`) and `src/server/AGENTS.md` (`connect.ts` split) directly. Verify the docs-site `check-inventory` passes

- [x] 4.3 Delegate to DocScribe: promote the durable "Server split" decision (at-once edits vs one consent; preflight before write; options always need coverage) into `docs/google-plugin.md` under "Consent (existing account)"; verify that section no longer says the reply/levels apply only as a whole and names the at-once rule

## 5. Integration

- [x] 5.1 Run `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` and `npm run quality:changed`; verify no failures
- [x] 5.2 Run `review-code` on the diff and fix findings
- [x] 5.3 Manual check against live Google, isolated instance on a non-8000 port, browser on the dashboard's own computer or an own-client account: Apply Calendar + Tasks + Docs with Drive off · untick Tasks on Google's page · one Google page lists all three, Drive off at once, the dialog names Tasks (test-plan: manual-only, #X6) (deferred: manual-only, post-merge verification)
- [x] 5.4 Visual check of the draft bar and the "Changed" label in Base dark, Base light, one non-base palette and at 375 px (test-plan: manual-only, #F14) (deferred: manual-only, post-merge verification)
