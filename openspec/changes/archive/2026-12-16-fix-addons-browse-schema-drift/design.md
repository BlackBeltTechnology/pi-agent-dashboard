# Design

## Context

Shipped state (see proposal.md - Why):
- Search input: `rounded-lg border-[var(--border-strong)] bg-[var(--bg-primary)]`, `sr-only` label (`packages/client/src/components/packages/PackageBrowser.tsx:262,270`).
- URL install: hand-styled toggle with `mdiLink` + form, input `bg-[var(--bg-primary)]` over kit `CONTROL` (`PackageBrowser.tsx:406-431`, `settings/kit/styles.ts:9-10`).
- Bulk install: `suggestedMissing` text + `rec-install-suggested` in the header, `rec-install-all-missing` only under Show all; Show all uses `--accent-text` (`RecommendedExtensions.tsx:242-251,266-290`).
- Kit `Advanced` takes `{ children, count, open, label }` and hard-codes `data-testid="settings-advanced"`; its toggle has no test id (`settings/kit/Advanced.tsx:8-24`).

## Decisions

- **Search input**: `border border-[var(--border-secondary)] bg-[var(--bg-tertiary)]` (ui-contract.md:223 `input` row). Keep `focus-ring` (ui-contract.md:239) and add `focus:border-[var(--accent-primary)]` from the accepted mock. Deliberate exceptions to the `input` row: keep `rounded-lg min-h-[40px] text-[14px]` (the primary search field of the surface, accepted at this size in the rework), and keep the `sr-only` label, because the search icon and the placeholder name the field.
- **Install menu (accepted variant 2B; 2A split button rejected)**: a `BTN` trigger "Install" + `mdiChevronDown` (`aria-haspopup="menu"`, `aria-expanded`). Panel = ui-contract.md:214 recipe verbatim: `min-w-[220px] max-w-[320px] overflow-y-auto rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)]`. Items: `role="menuitem"` `flex items-center gap-2 min-h-[36px] max-sm:min-h-[44px] px-3 text-sm text-[var(--text-primary)]`, count `ml-auto text-xs text-[var(--text-secondary)]`. "Install suggested" is the one emphasised item (`font-semibold` on `--accent-soft`). A disabled item is `aria-disabled` in `--text-secondary`, with a `text-xs` reason line referenced by `aria-describedby`. Esc or an outside press closes it (as in kit `OverflowMenu.tsx:23-24`).
- **i18n**: add `packages.installMenu` = "Install" and `packages.installSuggestedItem` = "Install suggested"; reuse `packages.installAllMissing` = "Install all missing"; add `packages.installQueuedReason` = "Already queued". Drop `packages.installSuggested` and `packages.suggestedMissing` (en/hu/zh-CN). `common.suggestedMissing` stays untouched.
- **Show all**: colours only, following the ui-contract.md:222 disclosure header: `text-[var(--text-primary)]`, chevron `text-[var(--text-secondary)]`. Size stays `text-[13px] font-semibold min-h-[36px]`. Keep `aria-expanded` and `rec-show-all`.
- **URL install**: render it as kit `Advanced` with `label` = "Install from a package name or git URL". Add an optional `toggleTestId` prop to `Advanced` so the toggle keeps `url-install-toggle`, and keep `url-install-form` on the form. The `mdiLink` icon goes away (kit look). The URL input drops its `bg-[var(--bg-primary)]` override and uses `CONTROL` as is.

## Risks / Trade-offs

- Both bulk choices sit behind a menu, so the common "suggested" case costs one extra click. Accepted in mock review.
- Accent focus border and focus ring together: the ring is the a11y indicator, the border is a state cue. Accepted in the mock.
