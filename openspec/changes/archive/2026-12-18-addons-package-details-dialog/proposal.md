# Proposal

## Why

GitHub #1360: on Settings › Add-ons › Browse, clicking a package row does nothing useful. A Recommended row has no click target at all (`packages/client/src/components/packages/RecommendedExtensions.tsx`, `RecommendedRow`). An npm row opens only from its name (`PackageCard.tsx`), and it opens `PackageReadmeDialog`, which renders the npm README inside the dashboard. That README is unreliable by design. Most READMEs link images and docs with relative paths (`assets/logo.png`), which resolve against the dashboard origin and 404. The published tarball often leaves those assets out, so even the npm CDNs return 404 for them. The user rejected fixing the README rendering ("the readme this way will be always broken"). They asked instead for a canonical details form with a link to the repository, npm, or the path the package is installed from.

## What Changes

- A click anywhere on the line of a Browse package row opens one **package details form** in a dialog: Recommended rows, "Popular on npm" rows and search results, on both surfaces that render `PackageBrowser` (Settings › Add-ons › Browse and a folder's Discover tab). The row's Install / Cancel / help / ⋮ controls keep their own action. The keyboard target is the row title, a real button.
- The form shows, leaving out any field with no value: name and full package name; marks (Required / Suggested / Recommended, Global / Local, type, Git / Local folder); the full description; version, plus the installed version when an update is available; license, weekly downloads, publish date and publisher; what the package provides (parts, tools, named skills, companion dashboard plugin), what it unlocks, and its requirements, each shown as satisfied or missing; the source and, when installed, the install path, each with a copy button; and links out to npm, the repository (the package's own directory for monorepo packages), the homepage when it is not just the repository README, and issues. Opened from Browse, the footer holds the row's own install control (Install / Activate / Queued with Cancel / Installing… / Installed / Failed with Retry), plus Remove while the row offers it. Opened from an installed view (the Add-ons Installed tab), the form is read-only: an Installed mark, no install control, no Remove. Update, Uninstall (with its confirmation) and Move stay on the row.
- **The README is no longer rendered in the dashboard.** The npm and Repository links open the package's real page, where the README renders correctly. `PackageReadmeDialog` is removed. Every caller (Browse, the folder Discover tab, the Installed tab's per-package "View README" items) opens the details form instead. The installed-package menu item becomes "Package details", distinct from the feature row's existing "Details" (expand) item. The fake package the Installed tab passes today (`{ name } as NpmPackageResult`), which shows "vundefined", goes away with it.
- The server adds `GET /api/packages/meta?pkg=<name>`. It serves the license, repository (URL + directory), homepage, issues URL and parts (`pi` manifest plus dashboard UI for `pi-dashboard-plugin` packages) from npm's `/<name>/latest`. It shares one 5-minute cache, which also holds failures, with the existing `fetchPackageMeta` callers (`packages/server/src/package/npm-search-proxy.ts:185`), whose behaviour does not change. When npm cannot be reached, the form still opens and shows what the dashboard already knows, with a notice.
- Links open in a new tab with `rel="noopener noreferrer"`, and only `http:` / `https:` URLs are rendered as links. Local-folder install paths are copy-only.
- Mockup: mockups/2026-12-18-addons-package-details (in this change)

## Capabilities

### New Capabilities

- `package-details`: the canonical package details form. Its content by source kind (recommended, npm search result, installed npm / git / local-folder package), link derivation and link safety, the metadata-unavailable fallback, and the surfaces that open it.

### Modified Capabilities

- `package-browse`: "README preview for packages" is removed. A new requirement says a Browse row (anywhere outside its controls, or its title button) opens the package details form.
- `pi-resources-view`: "Installed tab renders unified package list": the rich package row's `View README` action becomes `Package details`, which opens the package details form.
- `markdown-preview-view`: "On-disk markdown surfaces that carry cwd+path supply the image base" stops listing the removed `PackageReadmeDialog` among the out-of-scope surfaces (wording only).
- `chat-asset-resolver`: "SessionAssetsContext provides asset registry to MarkdownContent": its no-provider scenario stops naming the removed `PackageReadmeDialog` as the example (wording only).
- `package-search`: a new requirement adds `GET /api/packages/meta` (cached npm `/latest` metadata). `GET /api/packages/readme` stays unchanged and loses its client caller.

## Non-goals

- Fixing in-app README rendering (relative image / link rewriting against GitHub raw or a CDN). The user rejected it as always unreliable.
- Deleting `GET /api/packages/readme` or `fetchReadme`. The endpoint stays, unused by the client, for now.
- Update, Enable / Disable, Move, Uninstall or Reset-to-published inside the form when it is opened from an installed view. These stay on the Installed tab row (decided during planning: the row's per-source queue state and its own uninstall confirmation do not carry over to a dialog).
- Opening a local install folder in the dashboard file browser. The path is copy-only.
- Repository link derivation for non-GitHub hosts beyond the URL npm reports (no GitLab / Bitbucket special-casing).

## Impact

- Client: `packages/client/src/components/settings/kit/ItemRow.tsx` (optional `onOpen`: title rendered as a button stretched over the row), `PackageCard.tsx`, `RecommendedExtensions.tsx` (`RecommendedRow`), `PackageBrowser.tsx` (`onViewReadme` → `onOpenDetails`), `AddonsDiscoverTab.tsx`, `DirectorySettings/PackagesPage.tsx`, `UnifiedPackagesSection.tsx`, `AddonFeatureRow.tsx` / `InstalledPackagesList.tsx` / `PackageRow.tsx` ("View README" → "Package details"), new `PackageDetailsDialog.tsx`, removed `PackageReadmeDialog.tsx`, i18n keys.
- Server: `packages/server/src/package/npm-search-proxy.ts` (`PackageMeta` widens with optional fields; `fetchPackageMeta` keeps its `meta | null` contract), `packages/server/src/routes/package-routes.ts` (new route), `packages/shared/src/route-tiers.ts` (`observe` tier).
- Shared: `packages/shared/src/rest-api.ts` (meta response type).
- Ordering: builds on `addons-browse-hide-installed` (already shipped, #1354). `add-claude-marketplace-plugins` also edits `PackageBrowser.tsx` and `package-browse`; no order, whichever lands second rebases.
- Dead code noticed, not removed: `InstalledPackagesList.tsx` has no production importer; it only gets the mechanical README-to-details rename.
- Docs: packages/docs-site/src/content/docs/openspec-packages/addons-discover.mdx
- Docs: screens

## Discipline Skills

- `security-hardening`: external URLs from npm metadata are rendered as links (scheme allow-list, `noopener noreferrer`), and `pkg` is untrusted input to a new endpoint.
- `observability-instrumentation`: a new endpoint makes an external npm call. Its failures must be visible in the server log and to the client.
- `doubt-driven-review`: the public REST surface grows, and a client component used by four surfaces is removed.
