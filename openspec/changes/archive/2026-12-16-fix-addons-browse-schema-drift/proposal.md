# Proposal

## Why

The Add-ons > Browse rework (`rework-addons-browse-tab`) shipped four parts that break the settings schema (`ui-contract.md`, settings kit). The search bar has a heavy `--border-strong` frame and a black fill. Bulk install is split over two buttons, and one of them is hidden until "Show all" is opened. "Show all" is an accent-blue link that no other settings page uses. The URL-install disclosure is hand-styled and sits flush against the "Extension files" disclosure.

## What Changes

- Search bar: use the contract `input` row tokens (`--border-secondary` + `--bg-tertiary`) and an accent border on focus. The size stays the same.
- Bulk install: one `[Install ▾]` menu with "Install suggested N" and "Install all missing N". It replaces the header "Install N suggested" button and the "Install all missing" button at the bottom of the list. The "N suggested missing" header text is removed, because the counts live in the menu.
- "Show all N": follow the contract disclosure recipe (neutral text, `--text-secondary` chevron), not an accent link.
- URL install: render it as the kit `Advanced` disclosure, so it gets the standard look and the standard gap above "Extension files".
- Accepted mock: `mockups/2026-12-16-addons-search-outline/` (variant 2B, the single picker).

## Capabilities

### New Capabilities

### Modified Capabilities
- `package-install`: the Recommended bulk-install action becomes one Install menu offering both "suggested" and "all missing", always reachable without expanding the list; the duplicate-enqueue scenario names the menu items.
- `package-browse`: the compact Recommended requirement names the Install menu instead of the "Install N suggested" button.

## Impact

- `packages/client/src/components/packages/PackageBrowser.tsx` (search input, URL install disclosure)
- `packages/client/src/components/packages/RecommendedExtensions.tsx` (Install menu, Show all)
- `packages/client/src/components/settings/kit/Advanced.tsx` (optional `toggleTestId` prop)
- i18n en/hu/zh-CN: add `packages.installMenu`, `packages.installSuggestedItem`, `packages.installQueuedReason`; drop `packages.installSuggested`, `packages.suggestedMissing`
- Docs: packages/docs-site/src/content/docs/openspec-packages/addons-discover.mdx (Browse: one Install menu replaces the two bulk buttons; no "N suggested missing" text). `openspec-packages/packages.mdx` needs no edit, because the URL-install label is unchanged.
- Tests: `RecommendedExtensions.test.tsx`, `PackageBrowser.url-install.test.tsx`, `FolderAddonsPage.test.tsx`, `tests/e2e/addons-hub.spec.ts`

## Discipline Skills

None apply: this is a client-only visual and interaction fix, with no auth, untrusted input, performance budget, new endpoint or irreversible step.
