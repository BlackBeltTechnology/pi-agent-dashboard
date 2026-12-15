# Proposal

## Why

On Settings → Google accounts, every access dropdown on an account card is sent as soon as it changes. When the change needs new Google permissions, a Google sign-in starts for that product alone, so turning on Calendar, Drive and Docs takes three sign-ins. The server already accepts a multi-product map on `POST /accounts/:sub/products` and asks Google for the union of scopes. Two things stand in the way of one sign-in: the card sends one product at a time, and the server mishandles a mixed batch (doubt review, verified). An "off" that travels with a raise is dropped, and lowering Gmail while turning filters on skips consent.

## What Changes

- The account card keeps a **pending draft** of access edits (level dropdowns, the Gmail-filters checkbox) instead of sending each change at once. **All** edits wait for Apply (user decision).
- Changed rows carry a "Changed" label. An action bar shows "N changes not applied", **Discard** and **Apply** (accessible names include the email). When a pending edit turns something on, raises a level or turns an option on, the bar adds the hint that Google may ask for one sign-in.
- Apply sends the whole draft as **one** `POST /accounts/:sub/products`.
- **Server split (user decision, option A):** `ConnectService.changeProducts` applies the edits that need no new permission at once (offs, lowerings that turn no option on, selections the grant covers). It then starts **at most one** consent, for the rest only. The consent preflight (client, disclosure, in-progress) runs before anything is written, so a refused Apply changes nothing. A cancelled consent keeps the at-once part. Covered raises skip consent only while the grant is valid. Turning an option on always needs coverage, even with a lowered level, which closes the filters bypass. The API shape and stored data are unchanged.
- The connect dialog for a change ticks current and raised products, not products turned off. Its intro no longer says that turning off happens in the table. A mixed reply (some products granted) reports the products Google did not allow instead of "Nothing was changed".
- The draft lives in `GoogleSettings`, keyed by account. It is cleared when a change for that account is accepted, including one sent by the dialog after `disclosure_required`, and on collapse or unmount. A refused Apply keeps it.
- The page refreshes when Apply starts a sign-in, so the card shows the at-once part while the dialog waits.
- "Try again" on a `scope_missing` row is disabled while a draft exists, with a visible reason.
- Mockup: mockups/2026-12-15-google-batch-apply (in this change)

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `google-connect`: ADDED "Account access edits are applied together", "Pending access edits are visible and never applied silently", "Pending access edits end with the change or the card", "Mixed consent reply is reported per product". MODIFIED "Incremental consent" (at-once part + one consent for the rest; options always need coverage), "Product changes reuse the connect dialog" (offs not ticked), "Google accounts page" (Apply is the only other primary button).

## Non-goals

- Applying lowerings or offs as soon as the dropdown changes. Everything waits for Apply.
- Batching across several accounts. Google grants are per account.
- Changing the new-account connect dialog. It already asks for every ticked product in one sign-in.
- Changing the REST API shape or the stored account format.

## Discipline Skills

- `review-code`: non-trivial client + server change, run before commit.
- `security-hardening`: the server split decides which edits skip consent (an authorization boundary on OAuth scopes). Run its checklist on `changeProducts` / `mergeWish`.
- No `performance-optimization` / `observability-instrumentation`: no latency budget and no new endpoint. The existing `[google] products applied` log line covers the at-once part.

## Impact

- Server: `packages/google-plugin/src/server/connect.ts` (`changeProducts` split, `mergeWish` option-coverage rule) and its tests in `packages/google-plugin/src/server/__tests__/`.
- Client: `packages/google-plugin/src/client/AccountCard.tsx` (draft rendering, row label, action bar, Try-again reason), `GoogleSettings.tsx` (drafts keyed by `sub`, clear on accepted change), `ConnectDialog.tsx` (ticks, intro, mixed-reply result), new `client/draft.ts` (pure helpers), `packages/google-plugin/src/i18n.ts` (zh-CN + hu for every new `t()` key). Tests: new `draft.test.ts`; existing `accounts-page.test.tsx` and `connect-dialog.test.tsx` migrated to Apply.
- API: unchanged (`POST /accounts/:sub/products` request and response shapes).
- Compatibility / rollback: no data migration. Rolling back = reverting the plugin files; the stored account format is unchanged both ways.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/google-connect-dialog.mdx
- Docs: catalog
