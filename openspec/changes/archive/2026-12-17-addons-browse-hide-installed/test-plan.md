# Test Plan — addons-browse-hide-installed

Stage: design   Generated: 2026-07-08

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | package-browse: Browse SHALL recognise local and git checkouts | decision-table | L1 | automated | visible rows `[{source:"npm:pi-web-access"}]` | predicate for npm name `pi-web-access` | returns installed=true |
| E2 | package-browse: Browse SHALL recognise local and git checkouts | decision-table | L1 | automated | visible rows `[{source:"npm:pi-web-access@1.2.0"}]` (version-pinned) | predicate for `pi-web-access` | installed=true (version suffix ignored) |
| E3 | package-browse: Browse SHALL recognise local and git checkouts | decision-table | L1 | automated | row `{source:"/Users/me/repo/packages/kb-extension", packageName:"@blackbelt-technology/pi-dashboard-kb-extension"}` | predicate for `@blackbelt-technology/pi-dashboard-kb-extension` | installed=true |
| E4 | package-browse: "Unrelated local package does not hide" | decision-table (basename collision) | L1 | automated | row `{source:"/x/foo-ext", packageName:"bar-ext"}` | predicate for `foo-ext` | installed=false |
| E5 | package-browse: Browse SHALL recognise local and git checkouts | decision-table (repo-name collision) | L1 | automated | row `{source:"git:github.com/a/utils"}` with no `packageName` | predicate for `@scope/utils` | installed=false |
| E6 | package-browse: "Dashboard-managed bridge does not hide a package" | decision-table | L1 | automated | row `{source:"/x/foo-ext", packageName:"foo-ext", dashboardManaged:true}` | predicate for `foo-ext` over `visibleInstalledRows(rows)` | installed=false |
| E7 | package-browse: Browse SHALL hide installed packages (recommended, server global) | decision-table | L1 | automated | recommended entry `installed:{scope:"global"}`, no client row | recommended predicate | hidden=true |
| E8 | package-browse: "Server's own project does not hide packages in other folders" | decision-table | L1 | automated | recommended entry `installed:{scope:"local"}`, no client row | recommended predicate | hidden=false |
| E9 | installed-package-row-enrichment: non-npm row carries its package.json name | EP | L1 | automated | raw row `{source:"/abs/ext", installedPath:"/abs/ext"}`, stub `readMeta` → `{name:"foo-ext"}` | `enrichInstalledRow` | result `packageName === "foo-ext"` |
| E10 | installed-package-row-enrichment: packageName absent when unknown | EP | L1 | automated | raw row `{source:"npm:foo-ext"}` with stub `readMeta` → `{name:"foo-ext"}`; and a raw local row with stub → `{}` | `enrichInstalledRow` | `"packageName" in result === false` in both cases |
| E11 | package-browse: "Installed npm package absent from Popular" | EP | L1 | automated | global surface; installed `[npm:pi-web-access]`; npm search returns 7 packages incl. `pi-web-access` | render `PackageBrowser scope="global"` with empty query | `popular-section` lists 6 rows (fills `POPULAR_ROWS`), none for `pi-web-access` |
| E12 | package-browse: "Installed package absent from search results" | BVA (0 results) | L1 | automated | global; installed `[npm:pi-web-access]`; npm search for `pi-web-access` returns only it | type `pi-web-access` | results header shows 0 results and "No packages found" renders |
| E13 | package-browse: "Global install hidden on a folder's Discover tab" | decision-table (surface × scope) | L1 | automated | `scope="local" cwd="/repo"`; global installed `[npm:pi-web-access]`, folder installed `[]` | search returns `pi-web-access` | no row for it |
| E14 | package-browse: "Folder-only install stays visible on the global page" | decision-table (surface × scope) | L1 | automated | `scope="global"`; global installed `[]`; server-cwd local list contains `npm:pi-web-access` | search returns `pi-web-access` | row with Install button rendered; no `/api/packages/installed?scope=local` request made |
| E15 | package-browse: "Installed recommended package absent from a folder's Recommended" | decision-table | L1 | automated | `scope="local" cwd="/repo"`; folder installed `[npm:pi-flows]`; recommended entry `pi-flows` with `installed:{scope:null}` | render Recommended | no `rec-…pi-flows` row |
| E16 | package-browse: "Turned-off feature stays hidden" | decision-table | L1 | automated | global; recommended `pi-flows` `installed:{scope:"global"}`, `activeInPi:false` (hub-off) | render Recommended | no `pi-flows` row |
| E17 | package-browse: Recommended section SHALL report when all entries are installed | BVA (all hidden) | L1 | automated | every recommended entry `installed:{scope:"global"}` | render Recommended, empty query | `rec-all-installed` line visible; section not null |
| E18 | package-browse: Recommended bulk install SHALL skip installed entries | decision-table | L1 | automated | folder surface; strongly-suggested entry installed in folder (client row), `activeInPi:false`; one other suggested entry missing | pick "Install suggested" | exactly 1 install enqueued (the missing one) |
| E19 | addons-hub: "Search still finds an installed recommended package" (reversed) | EP | L1 | automated | global; recommended `pi-flows` `installed:{scope:"global"}` | type `flows` | results contain no `pi-flows` row |
| E20 | package-browse: "Installed recommended package absent from a folder's Recommended" (end-to-end) | decision-table | L3 | automated | docker harness; folder `/repo` with `.pi/settings.json` `packages:["npm:pi-simplify"]` | open folder Add-ons › Discover | no `pi-simplify` row in Recommended; it is listed in "What loads here" |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | package-browse: A row with a queue state SHALL stay until the state clears | state-transition (running→success→idle) | L1 | automated | global; `pi-web-access` not installed; search shows it | install → queue emits success, installed list refreshes to include it, then success auto-clears (fake timers, `SUCCESS_AUTOCLEAR_MS`) | row shows Installed while success; after clear, row absent |
| F2 | package-browse: "Failed update does not pin an installed package" | state-transition (idle→error) | L1 | automated | installed `[npm:pi-web-access]`; queue `errorBySource` set for `npm:pi-web-access` | render search for `pi-web-access` | no row rendered |
| F3 | package-browse: Recommended bulk install SHALL skip installed entries ("Just-installed entry not re-queued") | state-transition | L1 | automated | recommended entry with success queue state, now in installed list | pick "Install all missing" | 0 jobs enqueued for that source |
| F4 | package-browse: "Uninstalled package reappears" | state-transition (installed→removed) | L1 | automated | installed `[npm:pi-web-access]`, row hidden | dispatch `pi-package-event` `package_operation_complete` success; installed refetch returns `[]` | row with Install button appears |
| F5 | package-install: "Install from browse updates card to installed state" | state-convergence | L3 | automated | docker harness, global Browse; a small not-installed npm package | click Install, confirm | card shows Installed, then disappears from Browse and appears on the Installed tab |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | package-browse: Browse SHALL hide installed packages (design: no load gate / fail behaviour) | fault-injection (abort) | L1 | automated | first `/api/packages/installed` responds `{success:false}` | render global Browse with search returning `pi-web-access`, recommended entry `installed:{scope:"global"}` | `pi-web-access` npm row shown; the globally-installed recommended entry still hidden |
| X2 | package-browse: Browse SHALL recognise local and git checkouts ("Name match offline") | fault-injection (abort network) | L1 | automated | npm registry lookup rejects (stub `lookupNpm` throws) | `/api/packages/installed` enrichment of a local row whose package.json name is `foo-ext` | row carries `packageName:"foo-ext"`, no `publishedVariantSource` |
| X3 | package-browse: Browse SHALL hide installed packages (design: failed refresh keeps last list) | fault-injection (abort on refresh) | L1 | automated | first installed fetch returns `[npm:pi-web-access]`; refresh returns `{success:false}` | dispatch success `pi-package-event` | `pi-web-access` stays hidden |

---

## Coverage summary

- Requirements covered: 9/9 delta requirements (package-browse ×6 incl. MODIFIED card-state, installed-package-row-enrichment ×1, addons-hub ×1, package-install ×1)
- Scenarios by class: edge 20 · perf 0 · frontend 5 · error 3
- Scenarios by level: L1 26 · L2 0 · L3 2
- Scenarios by disposition: automated 28 · manual-only 0

## New infra needed

- none
