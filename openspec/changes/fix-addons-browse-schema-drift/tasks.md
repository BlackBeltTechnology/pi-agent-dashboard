# Tasks

## 1. Install menu (RecommendedExtensions)

- [x] 1.1 Test in `packages/client/src/components/__tests__/RecommendedExtensions.test.tsx` (exemplar: same file): 5 strongly-suggested entries (3 inactive) + 10 inactive optional · open the Install menu · items "Install suggested" (3) and "Install all missing" (13) (test-plan #1)
- [x] 1.2 Test in `RecommendedExtensions.test.tsx` (exemplar: same file): same data + one `installed.scope: "global"` entry in a folder-scoped section · pick "Install suggested", then "Install all missing" · 3, then 13 installs queued in manifest order, the global entry with scope `global` (test-plan #2)
- [x] 1.3 Test in `RecommendedExtensions.test.tsx` (exemplar: same file): 39 entries, list collapsed · open the Install menu · "Install all missing" present without Show all (test-plan #3)
- [x] 1.4 Test in `RecommendedExtensions.test.tsx` (exemplar: same file): (a) every entry active, (b) suggested missing · render · (a) no menu button, (b) menu button and no "N suggested missing" text (test-plan #4)
- [x] 1.5 Test in `RecommendedExtensions.test.tsx` (exemplar: same file): every suggested entry queued or running · open the menu · "Install suggested" `aria-disabled` with a reason line via `aria-describedby` (test-plan #5)
- [x] 1.6 Test in `RecommendedExtensions.test.tsx` (exemplar: `packages/client/src/components/settings/kit/__tests__/kit.test.tsx` OverflowMenu cases): menu open · Esc, then outside click · closes both times, focus back on the trigger after Esc (test-plan #6)
- [x] 1.7 Test in `packages/client/src/lib/__tests__/package-queue.test.ts` (exemplar: same file): Install on A queued · "Install all missing" including A · A runs once (test-plan #7)
- [x] 1.8 Verify 1.1–1.7 fail, then implement in `RecommendedExtensions.tsx`: replace the header text + `rec-install-suggested` + `rec-install-all-missing` with the Install menu per design; Show all colours per design.
- [x] 1.9 i18n en/hu/zh-CN: add `packages.installMenu`, `packages.installSuggestedItem`, `packages.installQueuedReason`; drop `packages.installSuggested`, `packages.suggestedMissing`.

## 2. Search bar + URL install (PackageBrowser, kit Advanced)

- [x] 2.1 Test in `packages/client/src/components/__tests__/PackageBrowser.url-install.test.tsx` (exemplar: same file) + `FolderAddonsPage.test.tsx`: Browse rendered, `Advanced` with `toggleTestId="url-install-toggle"` · click the toggle, type `npm:@foo/bar`, Enter · toggle `aria-expanded=true`, `url-install-form` visible, confirm dialog opens (test-plan #8)
- [x] 2.2 Test in `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx` (exemplar: same file): Browse rendered · inspect `package-search-input` · has `border-[var(--border-secondary)]`, `bg-[var(--bg-tertiary)]`, `focus-ring`; no `--border-strong` / `--bg-primary` (test-plan #9)
- [x] 2.3 Verify 2.1–2.2 fail, then add an optional `toggleTestId` prop to `settings/kit/Advanced.tsx`, and in `PackageBrowser.tsx` apply the search input tokens, put URL install inside `Advanced`, and let the URL input use `CONTROL` without the `bg-primary` override.

## 3. E2E, docs, verify

- [x] 3.1 E2E in `tests/e2e/addons-hub.spec.ts` (exemplar: same file): harness with missing suggested entries · Settings > Add-ons > Browse, open the Install menu, pick "Install suggested" · suggested rows show Queued or Installing… (test-plan #10)
- [x] 3.2 Update `packages/docs-site/src/content/docs/openspec-packages/addons-discover.mdx` (Browse section: Install menu replaces the two bulk buttons).
- [ ] 3.3 Manual: built client, dark + light · open Browse · matches `mockups/2026-12-16-addons-search-outline` (test-plan: manual-only, #11)
- [x] 3.4 `npm test` green; build the client, restart; update the `packages/AGENTS.md`, `settings/kit/AGENTS.md` and `*.AGENTS.md` rows for the touched files.
