# UI plan: batch-google-product-changes

Surface: Settings → Google accounts → account card (`packages/google-plugin/src/client/AccountCard.tsx`), plugin `settings-section` (tab general, page `/settings/plugins/google`).

| Part | Tokens / recipe | States |
|---|---|---|
| Changed row marker | dot `bg-[var(--accent-solid)]` + badge "Changed" `border-[var(--accent)] text-[var(--accent-text)]` (text label, not colour only: WCAG 1.4.1) | unchanged · changed |
| Draft bar | `rounded-md border border-[var(--accent)] bg-[var(--bg-tertiary)]`; count `role="status"`; Discard = `btn`, Apply = `primaryBtn` (`ui.ts` recipes, `tap-target`) | hidden (no draft) · N changes · N changes + raise hint · working (buttons disabled) |
| Header summary | existing `text-[var(--text-secondary)]` subtitle + " · Changes not applied" | clean · draft |
| "Try again" (`scope_missing`) | existing `btn` | enabled · disabled while a draft exists |

No new tokens. Dark + light verified on the mock site. Mock: `2026-12-15-google-batch-apply/` (live components; Current = real `GoogleSettings`, Proposed = forks `proposed-settings.tsx` / `proposed-card.tsx`).
