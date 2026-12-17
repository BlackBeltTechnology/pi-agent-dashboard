# Proposal

## Why

The Browse surfaces (Settings › Add-ons › Browse and the folder Add-ons › Discover tab) are for finding packages you do not have yet. They still list installed packages: npm search and "Popular on npm" cards match an installed row only by the exact string `npm:<name>` (`packages/client/src/components/packages/PackageBrowser.tsx:144`). A package loaded from a local checkout is listed on the Installed tab, yet Browse offers it again with an Install button. Examples: `packages/kb-extension` (published as `@blackbelt-technology/pi-dashboard-kb-extension`) and `packages/extension` (published as `@blackbelt-technology/pi-dashboard-extension`). Browse should show only what is not installed.

## What Changes

- Browse leaves out every package that is already installed. This covers the Recommended section, the "Popular on npm" section and search results, on both surfaces that render `PackageBrowser`. One client-side rule applies to all three lists. The Recommended section stops relying on the server's `installed.scope` / `activeInPi` to decide which rows to list: those values are not folder-aware.
- "Installed" means the package has an installed row in a scope the surface can see. On Settings › Add-ons › Browse (global) those are the rows on its Installed tab (global). On a folder's Discover tab (local) they are that folder's rows plus the global rows. Dashboard-managed plugin bridges are not counted, because the Installed views do not list them. Recommended entries are also hidden when the server reports a global `packages` row for them: that answer is folder-independent and arrives with the list.
- An npm entry counts as installed when an installed row is the same npm package, or when a local-path or git row's `package.json` `name` equals the npm package name. A path basename or repository name alone does not count. The second check works offline and does not depend on the best-effort npm-registry lookup behind `publishedVariantSource`.
- The installed-packages endpoint returns a new optional `packageName` field (the `package.json` `name`) on non-npm rows, so the client can match local checkouts.
- Hiding is silent. An explicit search for an installed package shows no row for it, and shows "No packages found" when nothing else matches.
- A row whose job is queued, installing or just finished stays visible until that state clears, so an install still finishes visibly. A failed job does not keep an installed package listed.
- "Install suggested" / "Install all missing" skip installed entries (including rows kept for their queue state), and the "all recommended add-ons are installed" line still shows when every entry is hidden.
- Npm cards lose the cross-scope "Global / Local / Global + Local" badge, the "Update available" pill and the per-card check-for-update control. The Installed mark remains only while a just-finished install is still shown. The matching requirements are removed or reworded.
- Mockup: skipped — no visual design needed; existing rows are only filtered out, with no new layout or controls.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `package-browse`: Browse hides installed packages, recognises local/git checkouts by `package.json` name, keeps in-progress rows, and bulk install / "all installed" work on listed entries (new requirements). Card-state, cross-scope badge, per-card check-for-update and the stale "Installed filter pill" requirements are updated or removed to match.
- `addons-hub`: "A recommended extension SHALL appear once on the Add-ons page" hides any recommended entry with a global `packages` row (the "on disk, Activate" carve-out goes), and its "Search still finds an installed recommended package" scenario is reversed.
- `package-install`: "Package card reflects install state immediately": after a Browse install the card shows Installed only until the success state clears, then leaves Browse.
- `package-install`: "Recommended Extensions exposes Install-all-missing action": "missing" means not installed on the current surface instead of "not active in pi".
- `installed-package-row-enrichment`: the enriched row carries `packageName` read from `package.json` for non-npm rows.

## Non-goals

- No hint such as "N installed matches hidden" in search results. The user chose silent hiding.
- No change to the global Add-ons page rule that keeps a recommended entry installed only in some folder visible on Browse. The global page sees only global installs.
- `/api/packages/recommended` does not become folder-aware. Its `installed` / `activeInPi` still label a row's state (Install / Activate / folder state). Only its `installed.scope === "global"` also hides a row; its `"local"` value (the server's own project) is ignored.
- No change to the Installed tab, "What loads here", or the folder "Off here" (`DiscoverOffHere`) list.
- No fix for the server marking a local checkout of a recommended package `isRecommended: false` on `/api/packages/installed`. This is a known inconsistency, out of scope here.

## Discipline Skills

None apply. This is a client-side list filter plus one read-only field on an existing endpoint: no auth, untrusted input, latency budget, new endpoint, or irreversible step.

## Impact

- Client: `packages/client/src/components/packages/PackageBrowser.tsx` (installed lookup and filtering of npm cards and search results), `packages/client/src/components/packages/RecommendedExtensions.tsx` (predicate replaces `hideGlobalInstalled`; bulk-install counts), `packages/client/src/components/packages/PackageCard.tsx` (scope badge, update pill and check-update props removed), a new pure helper in `packages/client/src/lib/package/`, and callers `AddonsDiscoverTab.tsx`, `DirectorySettings/PackagesPage.tsx` and `UnifiedPackagesSection.tsx` (prop / `hubOffSources` removal).
- Server: `packages/server/src/package/installed-package-enricher.ts` (`readPackageJsonMeta` also returns `name`, and `enrichInstalledRow` sets `packageName` from it).
- Shared: `packages/shared/src/rest-api.ts` `InstalledPackage.packageName?: string` (additive, optional).
- Tests: client unit tests for `PackageBrowser` / `RecommendedExtensions`, server enricher tests.
- Docs: packages/docs-site/src/content/docs/openspec-packages/addons-discover.mdx
