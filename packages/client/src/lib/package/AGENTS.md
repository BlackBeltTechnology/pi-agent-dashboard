# DOX — packages/client/src/lib/package

Files in this directory. One row per source file. See change: fold-oversized-agents-directories.

| File | Purpose |
|------|---------|
| `installed-list-helpers.ts` | Pure client helpers for installed-packages UI. Exports `computeDestIdentity(source)` — mirrors server… → see `installed-list-helpers.ts.AGENTS.md` |
| `package-classifier.ts` | Pure helpers for unified packages settings UI. Exports `SourceType` (`npm`\|`git`\|`local`\|`global`),… → see `package-classifier.ts.AGENTS.md` |
| `package-details.ts` | Pure view model of the package details form. Exports `buildPackageDetails(input, meta?)` (`DetailsInput` = recommended / npm / installed), `InstalledTarget`, `partTarget`, `repoHref(raw, dir?)` (one repo normalizer; `/tree/HEAD/<dir>` github.com only, bad segments ignored), internal `safeHttpUrl` (http/https, no credentials), `MetaState`. Absent facts stay absent; homepage dropped at repo segment boundary; version "x installed · y available" via `compareVersions`, else "· update available". See change: addons-package-details-dialog. |
| `package-health-api.ts` | Fetch wrappers `fetchPackageHealth()`, `applyPackageCleanup(drop)`; throw `PackageHealthApiError {status, body}`. See change: add-package-health-cleanup. `restorePluginBridges()`; `countHealthIssues` adds `missingBridges`. See change: warn-missing-plugin-bridges. |
| `browse-entries.ts` | Browse data: `mergeBrowse(query, recommended, npm)` (recommended first, deduped by source), `BROWSE_TYPES`, `fmtWeekly`, `npmNameOfSource`. See change: rework-addons-browse-tab. |
| `package-queue.ts` | Mirror of the SERVER package queue (no FIFO / dedupe / 409 retry). Exports `packageQueue`, `piCoreSource`, types. State from `package_queue_state` + progress + complete frames, pi-core POST response, `GET /api/packages/queue` on `pi-ws-open`. → see `package-queue.ts.AGENTS.md` |
| `packages-api.ts` | Fetch helpers for package endpoints not owned by `package-queue`. → see `packages-api.ts.AGENTS.md` |
| `plugins-api.ts` | Client-side fetch helpers: `listPlugins()` (`GET /api/plugins`), `togglePlugin(id, enabled)` (`POST… → see `plugins-api.ts.AGENTS.md` `PluginRow.searchEntries` optional. See change: settings-hotfix. |
| `run-view.ts` | Pure text + routing helpers for the add-ons run: `runningLine`, `failureText`, `resultText`/`resultVerb`, `tabForFailure`, `deriveRunBanner`. See change: addons-queue-strip-and-result-banners. |
| `tool-install-deeplink.ts` | Deep-link bus between `MissingToolInlineError` and `ToolsSection`. → see `tool-install-deeplink.ts.AGENTS.md` |
