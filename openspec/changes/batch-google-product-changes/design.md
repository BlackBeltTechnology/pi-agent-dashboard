# Design

## Context

- The card sends one product per change: `AccountCard.choose` / `toggleOption` → `onChange(acct, { [product]: wish })` (`packages/google-plugin/src/client/AccountCard.tsx:89-98`) → `GoogleSettings.changeProducts` POSTs at once (`GoogleSettings.tsx:59-69`).
- Server: `changeProducts` → `parseWish` → `mergeWish` → either `consent(acct, merged)` or a direct `setProduct` loop (`packages/google-plugin/src/server/connect.ts:209-225`). `mergeWish` deletes offs from `merged` and flags consent only for non-lowering, non-covered products (`connect.ts:110-124`).
- Defect 1: on the consent path, `persist` → `applyGranted(granted, wanted, existing.products)` starts from the stored products, so an off is lost (`connect.ts:127-138, 390`).
- Defect 2: `!lowering &&` skips the coverage check, so lowering a level while turning `filters` on stores the option without `gmail.settings.basic` (`connect.ts:121`, option scope `shared/products.ts:76`).
- `persist` writes and then throws `scope_missing` when a consented product is missing (`connect.ts:406`). The dialog renders every existing-account `scope_missing` as "Nothing was changed" (`ConnectDialog.tsx:536`).
- Dialog ticks `account.products[p] || intent.wish[p]` (`ConnectDialog.tsx:141`), so an off (`null`) is still ticked through the stored product.
- `disclosure_required` / `local_browser_required` refusals open the dialog (`GoogleSettings.tsx:50-57`). The dialog then re-POSTs `intent.wish` itself (`ConnectDialog.tsx:149-150, 202-203`), bypassing the card.
- Cards are keyed by `sub` (`GoogleSettings.tsx:128`). `Disclosure` unmounts its body when collapsed (`Disclosure.tsx` header comment). `SettingsTable` rows take only `{key, cells, testId}` (`packages/dashboard-plugin-runtime/src/settings-fields.tsx` `SettingsTableRow`).
- i18n parity: `client-entry.test.tsx` fails when a literal `t("key")` in the client lacks zh-CN / hu entries in `src/i18n.ts`.

## Goals / Non-Goals

**Goals:** one request and at most one consent per Apply; at-once edits never depend on Google's reply; no stale draft; no silent loss.

**Non-Goals:** predicting consent exactly on the client (`AccountSummary` has no scopes); new API fields.

## Decisions

- **Server split (durable).** *Context:* a batch mixes edits that need no permission (off, plain lowering, covered) with edits that do. *Choice:* `changeProducts` partitions `parsed` into `now` and `consented`. `now` = offs, plus sets where `grant.status === "ok" && coversProduct(grant.scopes, p, sel)`, plus non-raising sets (level not higher AND no option turned on: lowerings and same-level option turn-offs; any grant status, matching gmail-plugin "Lowering a re-auth-needed account"). `consented` = the rest. With `consented` empty, apply `now` and return `Applied`. Otherwise, **preflight first**: `consents.has`, `clientOf`, `gateClient` and `start` run on `wanted = {...stored minus offs, ...now, ...consented}`. `now` is written inside `start` after every gate and immediately before `deps.oauth.startFlow`, so `persist` can never run before it. A refusal at any earlier step writes nothing. If `startFlow` itself throws, `now` is rolled back to the pre-call products. `persist` runs later and reads the post-`now` products, so `relied` / `applyGranted` never see the offs; an off product unticked on Google's page is not a narrower reply. Granted scopes are not trimmed: the consent still requests the union, Drive's old scope included. The response stays `Started` / `Applied`. *Rejected:* (B) all-or-nothing through consent: cancelling Google would drop offs and lowerings (user chose A). Client-side split into two requests breaks "one request" and races `consent_in_progress`.
- **Option coverage rule.** A set that turns an option on (off → on) is consent-free only if the grant covers that option's scope, whatever the level does. Options already on and kept do not need fresh coverage for a lowering.
- **Drafts live in `GoogleSettings`** as `Record<sub, Wish>` and are passed to each card with `onDraft(sub, next)`. Cleared when (a) a POST for that `sub` is accepted, from the card or from the dialog (`ConnectDialog` gets `onAccepted(sub)`), (b) Discard, (c) collapse (`Disclosure.onToggle(false)`), (d) unmount, (e) disconnect of that account. A refused POST keeps the draft. *Rejected:* draft in card state, which cannot see the dialog's re-POST.
- **Pure helpers `client/draft.ts` (new):** `editDraft` (drops an entry equal to stored; normalises `options: {filters:false}` ≡ absent), `effective`, `hasRaise` (turn-on, higher rank, or an option going off→on).
- **Row label inside the first cell** (dot + "Changed" text, `data-pending` on the cell span). The `SettingsTable` API stays as is.
- **Apply = `primaryBtn`**, Discard = `btn`. The spec allows Apply as the only other primary button. Both get `aria-label` with the email (`#B101` uniqueness).
- **Try again while drafting:** disabled; `aria-describedby` → the bar's `role="status"` text plus "Apply or discard your changes first".
- **Refresh on `Started`.** `GoogleSettings.changeProducts` refreshes state when the POST returns a `flowId`, so the card shows the post-`now` levels while the dialog waits.
- **Dialog:** ticks drop `wish[p] === null`. The intro text no longer claims that offs happen in the table. On `scope_missing` for a change intent, refresh and decide from the CONSENTED products only: if at least one raised/turned-on product in `intent.wish` now equals its wished selection AND `next.missing` intersected with the consented products is non-empty → `done` stage with the `missing` notice (mixed reply); otherwise "Nothing was changed" (narrower reply). A product diff against the pre-POST account is NOT used, because `now` edits would make it misfire.

## Risks / Trade-offs

- [The at-once part applies even though the user then cancels Google] → intended (user decision A). The dialog's done/error text names what changed, through the refreshed account summary.
- [An edit the client calls "no raise" still needs consent (stale grant)] → the hint is advisory and the server decides. The dialog opens either way.
- [Header suffix "Changes not applied" is visible only while expanded, because collapse drops the draft] → accepted. The bar inside the open card is the main cue.

## Migration Plan

No data migration; the API shape is unchanged. Deploy: server restart + client build (`implement` skill matrix). Rollback: revert the plugin files.

## Seams under test

- `ConnectService.changeProducts` (existing; server `connect` tests with fake store/oauth): catches the split, the off survives a raise, the cancelled consent keeps `now`, the filters coverage rule. Misses UI.
- `client/draft.ts` pure functions (new: diff and raise rules testable without React): catches normalisation and `hasRaise`. Misses rendering.
- `GoogleSettings` page via `accounts-page.test.tsx` (existing harness, scripted `fetch`): catches one POST per Apply, labels, Discard, collapse, refused-keeps, dialog-accepted-clears, Try-again reason, accessible names. Misses the real Google page.
- `ConnectDialog` via `connect-dialog.test.tsx` (existing): catches ticks without offs, mixed-reply result. Misses the server union.
