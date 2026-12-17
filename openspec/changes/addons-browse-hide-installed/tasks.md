# Tasks

## 1. Installed rows carry their package.json name

Blocked by: none

- [ ] 1.1 Add optional `packageName?: string` to `InstalledPackage` in `packages/shared/src/rest-api.ts` with a doc comment (package.json `name` of a local/git row; absent for `npm:` rows), and verify `npx tsc --noEmit -p packages/shared` passes
- [ ] 1.2 Extend `readPackageJsonMeta` to also return `name`, and in `enrichInstalledRow` (`packages/server/src/package/installed-package-enricher.ts`) set `packageName` from it for non-`npm:` rows only, omitting the key when undefined; verify the enricher unit tests pass
- [ ] 1.3 Test via seam `enrichInstalledRow` with a stubbed `readMeta`, extending `packages/server/src/__tests__/installed-package-enricher.test.ts` (exemplar: that file): input raw row `{source:"/abs/ext", installedPath:"/abs/ext"}` with `readMeta` returning `{name:"foo-ext"}` · trigger `enrichInstalledRow` · observable `packageName === "foo-ext"` (test-plan #E9)
- [ ] 1.4 Test via seam `enrichInstalledRow` with a stubbed `readMeta` in `packages/server/src/__tests__/installed-package-enricher.test.ts` (exemplar: that file): input an `npm:foo-ext` row with `readMeta` returning `{name:"foo-ext"}`, and a local row with `readMeta` returning `{}` · trigger `enrichInstalledRow` · observable `"packageName" in result` is false for both (test-plan #E10)
- [ ] 1.5 Test via seam `attachPublishedVariants` with an injected throwing `lookupNpm` in `packages/server/src/__tests__/installed-package-enricher.test.ts` (exemplar: that file): input an enriched local row whose package.json name is `foo-ext` · trigger `attachPublishedVariants` with `lookupNpm` rejecting · observable the row keeps `packageName:"foo-ext"` and has no `publishedVariantSource` (test-plan #X2)
- [ ] 1.6 Update the `installed-package-enricher.ts` row and sidecar (`packages/server/src/package/AGENTS.md`, `installed-package-enricher.ts.AGENTS.md`) with `packageName` and `See change: addons-browse-hide-installed`

## 2. Installed-on-surface predicate

Blocked by: 1

- [ ] 2.1 Add a pure helper in `packages/client/src/lib/package/` (for example `isInstalledOnSurface`) that decides whether a Browse entry is installed from `visibleInstalledRows` of the surface's visible scopes: npm entries by exact npm name (version suffix ignored) or `packageName`; non-npm entries by `computeDestIdentity`; recommended entries also when the server reports `installed.scope === "global"` (never on `"local"`); never via `sourcesMatch`. Verify its unit tests below pass
- [ ] 2.2 Test via seam the pure predicate helper in `packages/client/src/lib/__tests__/` (exemplar: `packages/client/src/lib/__tests__/installed-list-helpers.test.ts`): input rows `[{source:"npm:pi-web-access"}]` · trigger predicate for `pi-web-access` · observable installed=true (test-plan #E1)
- [ ] 2.3 Test via seam the pure predicate helper (exemplar: `packages/client/src/lib/__tests__/installed-list-helpers.test.ts`): input rows `[{source:"npm:pi-web-access@1.2.0"}]` · trigger predicate for `pi-web-access` · observable installed=true (test-plan #E2)
- [ ] 2.4 Test via seam the pure predicate helper (exemplar: `packages/client/src/lib/__tests__/installed-list-helpers.test.ts`): input row `{source:"/Users/me/repo/packages/kb-extension", packageName:"@blackbelt-technology/pi-dashboard-kb-extension"}` · trigger predicate for that npm name · observable installed=true (test-plan #E3)
- [ ] 2.5 Test via seam the pure predicate helper (exemplar: `packages/client/src/lib/__tests__/installed-list-helpers.test.ts`): input row `{source:"/x/foo-ext", packageName:"bar-ext"}` · trigger predicate for `foo-ext` · observable installed=false (test-plan #E4)
- [ ] 2.6 Test via seam the pure predicate helper (exemplar: `packages/client/src/lib/__tests__/installed-list-helpers.test.ts`): input row `{source:"git:github.com/a/utils"}` without `packageName` · trigger predicate for `@scope/utils` · observable installed=false (test-plan #E5)
- [ ] 2.7 Test via seam the pure predicate helper (exemplar: `packages/client/src/lib/__tests__/installed-list-helpers.test.ts`): input row `{source:"/x/foo-ext", packageName:"foo-ext", dashboardManaged:true}` passed through `visibleInstalledRows` · trigger predicate for `foo-ext` · observable installed=false (test-plan #E6)
- [ ] 2.8 Test via seam the pure predicate helper (exemplar: `packages/client/src/lib/__tests__/installed-list-helpers.test.ts`): input recommended entry `installed:{scope:"global"}` and no client row · trigger recommended predicate · observable hidden=true (test-plan #E7)
- [ ] 2.9 Test via seam the pure predicate helper (exemplar: `packages/client/src/lib/__tests__/installed-list-helpers.test.ts`): input recommended entry `installed:{scope:"local"}` and no client row · trigger recommended predicate · observable hidden=false (test-plan #E8)
- [ ] 2.10 Add the helper's row to `packages/client/src/lib/package/AGENTS.md` with `See change: addons-browse-hide-installed`

## 3. Browse hides installed npm packages

Blocked by: 2

- [ ] 3.1 In `PackageBrowser.tsx` compute visible installed rows per surface (global: own only, and stop fetching `installedOther` on the global surface; local with cwd: own + other) and filter `merged` before the results count, `RESULT_ROWS` slice and "No packages found" check, and `popular` before the `POPULAR_ROWS` slice; keep rows whose queue state is queued/running/success (not error), reading the live queue state outside memoized lists; verify the `PackageBrowser` component tests pass
- [ ] 3.2 Remove orphans: `installedInfo`, `lookupBySearchName`, `isInstalled`, `getInstalledScope`, `handleCheckUpdate`, `checkingUpdateFor`, `updatesAvailable` in `PackageBrowser.tsx`, and `installedScope` / `onCheckUpdate` / `checkingUpdate` / `updateAvailable` props plus scope label and "Update available" pill in `PackageCard.tsx` (npm card `installed` now from its success queue state); verify `npm run quality:changed` and the knip ratchet stay green
- [ ] 3.3 Test via seam `PackageBrowser` rendered with mocked fetches in `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx` (exemplar: that file): input global surface, installed `[npm:pi-web-access]`, npm search returns 7 packages including it · trigger render with empty query · observable `popular-section` lists 6 rows, none for `pi-web-access` (test-plan #E11)
- [ ] 3.4 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx`): input global, installed `[npm:pi-web-access]`, search returns only it · trigger type `pi-web-access` · observable header shows 0 results and "No packages found" renders (test-plan #E12)
- [ ] 3.5 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx`): input `scope="local" cwd="/repo"`, global installed `[npm:pi-web-access]`, folder `[]` · trigger search returning `pi-web-access` · observable no row for it (test-plan #E13)
- [ ] 3.6 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx`): input `scope="global"`, global installed `[]`, server-cwd local list contains `npm:pi-web-access` · trigger search returning it · observable row with Install renders and no `/api/packages/installed?scope=local` request is made (test-plan #E14)
- [ ] 3.7 Test via seam `PackageBrowser` rendered with mocked fetches and fake timers (exemplar: `packages/client/src/components/__tests__/PackageBrowser.banner.test.tsx`): input `pi-web-access` not installed and shown in search · trigger install → success, installed refetch includes it, then advance past `SUCCESS_AUTOCLEAR_MS` · observable row shows Installed during success, absent after clear (test-plan #F1)
- [ ] 3.8 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/PackageBrowser.banner.test.tsx`): input installed `[npm:pi-web-access]` with queue error state for `npm:pi-web-access` · trigger search for it · observable no row rendered (test-plan #F2)
- [ ] 3.9 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx`): input installed `[npm:pi-web-access]`, row hidden · trigger `pi-package-event` success then installed refetch returns `[]` · observable row with Install appears (test-plan #F4)
- [ ] 3.10 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx`): input first `/api/packages/installed` returns `{success:false}`, search returns `pi-web-access`, a recommended entry has `installed:{scope:"global"}` · trigger render · observable `pi-web-access` row shown and the recommended entry still hidden (test-plan #X1)
- [ ] 3.11 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx`): input first installed fetch `[npm:pi-web-access]`, refresh returns `{success:false}` · trigger success `pi-package-event` · observable `pi-web-access` stays hidden (test-plan #X3)
- [ ] 3.12 Update `PackageBrowser.tsx.AGENTS.md` and `PackageCard` rows in `packages/client/src/components/packages/AGENTS.md` with `See change: addons-browse-hide-installed`

## 4. Browse hides installed recommended packages on both surfaces

Blocked by: 2

- [ ] 4.1 In `RecommendedExtensions.tsx` replace `hideGlobalInstalled` / `hubOffSources` hiding with the predicate: filter rows internally from the full list so loading, error and `rec-all-installed` still render; compute "Install suggested / all missing" only over entries the predicate reports not installed; apply the same predicate to recommended rows in `PackageBrowser` search results; verify `RecommendedExtensions` and `PackageBrowser` tests pass
- [ ] 4.2 Remove `hideGlobalInstalledRecommended` / `hideGlobalInstalled` / `hubOffSources` props and their pass-through in `AddonsDiscoverTab.tsx`, `DirectorySettings/PackagesPage.tsx` and the `hubOffSources` memo in `UnifiedPackagesSection.tsx`; verify `FolderAddonsPage.test.tsx` and Add-ons tests pass and the knip ratchet stays green
- [ ] 4.3 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/RecommendedExtensions.test.tsx`): input `scope="local" cwd="/repo"`, folder installed `[npm:pi-flows]`, recommended `pi-flows` with `installed:{scope:null}` · trigger render · observable no `pi-flows` recommended row (test-plan #E15)
- [ ] 4.4 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/RecommendedExtensions.test.tsx`): input global, recommended `pi-flows` `installed:{scope:"global"}`, `activeInPi:false` · trigger render · observable no `pi-flows` row (test-plan #E16)
- [ ] 4.5 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/RecommendedExtensions.test.tsx`): input every recommended entry `installed:{scope:"global"}` · trigger render with empty query · observable `rec-all-installed` visible (test-plan #E17)
- [ ] 4.6 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/RecommendedExtensions.test.tsx`): input folder surface, a strongly-suggested entry installed in the folder (`activeInPi:false`) and one missing suggested entry · trigger "Install suggested" · observable exactly 1 install enqueued, for the missing entry (test-plan #E18)
- [ ] 4.7 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/RecommendedExtensions.test.tsx`): input a recommended entry in success queue state that is now in the installed list · trigger "Install all missing" · observable 0 jobs enqueued for that source (test-plan #F3)
- [ ] 4.8 Test via seam `PackageBrowser` rendered with mocked fetches (exemplar: `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx`): input global, recommended `pi-flows` `installed:{scope:"global"}` · trigger type `flows` · observable no `pi-flows` row in results (test-plan #E19)
- [ ] 4.9 Update `RecommendedExtensions.tsx.AGENTS.md`, `AddonsDiscoverTab.tsx` / `UnifiedPackagesSection.tsx` rows in `packages/client/src/components/packages/AGENTS.md` and the `PackagesPage.tsx` row in `packages/client/src/components/DirectorySettings/AGENTS.md` with `See change: addons-browse-hide-installed`

## 5. End-to-end Browse behaviour

Blocked by: 3, 4

- [ ] 5.1 Test via seam Playwright on the folder Add-ons page in `tests/e2e/folder-settings-addon-pages.spec.ts` (exemplar: that file): input docker harness folder `/repo` with `.pi/settings.json` `packages:["npm:pi-simplify"]` · trigger open folder Add-ons › Discover · observable no `pi-simplify` row in Recommended and it is listed in "What loads here" (test-plan #E20)
- [ ] 5.2 Test via seam Playwright on Settings › Add-ons in `tests/e2e/addons-hub.spec.ts` (exemplar: that file): input docker harness global Browse with a small not-installed npm package · trigger click Install and confirm · observable card shows Installed, then leaves Browse and appears on the Installed tab (test-plan #F5)

## 6. Architecture notes

Blocked by: 4

- [ ] 6.1 Delegate to DocScribe the promotion of the three `(durable)` decisions (visible installed rows per Browse surface; "installed" = visible installed row with exact match plus server global scope; match local checkouts by `packageName`, not `publishedVariantSource`) into `docs/architecture.md` (or the relevant `docs/<topic>.md`), and verify the doc section exists

## 7. User documentation

Blocked by: 4

- [ ] 7.1 Update `packages/docs-site/src/content/docs/openspec-packages/addons-discover.mdx` to say Browse lists only add-ons you have not installed (installed ones live on the Installed tab / "What loads here"), re-capture affected frames via `capture`, and verify `pnpm --filter ./packages/docs-site build`, `check-frames` and `check-inventory` pass
