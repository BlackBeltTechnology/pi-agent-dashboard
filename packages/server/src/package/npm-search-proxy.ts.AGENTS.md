# npm-search-proxy.ts — index

Cached proxy for npm registry search (`keywords:pi-package`) + README/meta fetch. Exports `searchPackages`, `fetchReadme`, `fetchPackageMeta`, `fetchGithubPackageJson`, `deriveSkillIds`, `PackageNotFoundError`, `NpmSearchResult`, `PackageMeta`, `clearCaches`. 5min TTL caches; type extraction via keyword match; GitHub fetch via `raw.githubusercontent.com/HEAD`.


## reset-override-to-npm

`fetchPackageMeta(name)` reused as the npm-name lookup for published-variant resolution (`/api/packages/installed` + `/reset-to-npm`). See change: reset-override-to-npm.

## dashboard-plugin type

`searchPackages({type:"dashboard-plugin"})` searches `keywords:pi-dashboard-plugin` (other types keep `keywords:pi-package`); `TYPE_KEYWORDS["dashboard-plugin"] = ["pi-dashboard-plugin"]`; cache key stays type+query, 5 min TTL. Client `PackageBrowser` type pill `dashboard-plugin`. See change: decouple-plugins-from-core (5.12).

- `fetchPackageMetaResult(name)` → `{ok:true, meta} | {ok:false, status: 404|502, reason}`; own `npmMetaCache` (successes + failures for 5-min TTL, ≤ `NPM_META_CACHE_MAX` 500 oldest-first eviction, in-flight shared per name, 10 s timeout); internal `parsePackageMeta` reads license / repository (string|object) / homepage / bugs (string|`.url`) / `pi.*` parts + `dashboard-ui` for keyword `pi-dashboard-plugin`. `fetchPackageMeta` = non-logging `meta | null` wrapper over it; `metaCache` keeps `gh:` keys only; `clearCaches()` clears both; `npmMetaCacheSize()` for tests. `PackageMeta` = shared `PackageMetaResponse`. See change: addons-package-details-dialog.
