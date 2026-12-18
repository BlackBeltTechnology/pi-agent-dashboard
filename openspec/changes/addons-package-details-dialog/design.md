# Design

## Context

See proposal.md (Why). Current state the design builds on:

- Browse rows are settings-kit `ItemRow`s (`packages/client/src/components/settings/kit/ItemRow.tsx:11`). The title renders as plain text (`ItemRow.tsx:28`), the row is `role="group"` (`ItemRow.tsx:24`), and the `help` HelpTip sits next to the title (`ItemRow.tsx:29`). 21 client files use `ItemRow`. The pinned Browse search bar is `sticky top-0 z-10` (`PackageBrowser.tsx`).
- `RecommendedRow` passes a plain string title (`RecommendedExtensions.tsx:91`) and installs straight through `ops.install`. In the default Browse view it is rendered by `RecommendedExtensions`, which today takes no callback (`PackageBrowser.tsx`). `PackageCard` renders a title `<button>` that calls `onClick` → `onViewReadme` (`PackageCard.tsx:61`); its `InstallAction` also gets `onManage={onClick}`.
- README callers: `AddonsDiscoverTab.tsx` (Browse, global); `DirectorySettings/PackagesPage.tsx:212` (folder Discover); `UnifiedPackagesSection.tsx` in two places, `AddonFeatureRow`'s per-package "View README" (`AddonFeatureRow.tsx:215`) and `buildPartRowProps` for `PackageRow` part rows (`UnifiedPackagesSection.tsx:375`); `InstalledPackagesList.tsx:218` → `PackageRow` (`PackageRow.tsx:432`). `InstalledPackagesList` has no production importer (only its own test). The Installed-tab paths pass `{ name } as NpmPackageResult`, so the dialog prints `v{undefined}`. Today every host's install / remove callback closes the README dialog first (`AddonsDiscoverTab.tsx:56`, `PackagesPage.tsx:234`, `UnifiedPackagesSection.tsx:668`).
- `UnifiedPackagesSection` does not hold `InstalledPackage` rows. It holds catalog `AddonPackagePart`s (`packages/shared/src/rest-api.ts:1876`: `source`, `sourceKind`, `packageName`, `version`, `description`, `installedPath`, no update state) plus an `updatesAvailable` set (`UnifiedPackagesSection.tsx:191`). Its part rows set `canUninstall: false` (`UnifiedPackagesSection.tsx:373`).
- `AddonFeatureRow`'s menu already has a "Details" item that expands the row (`AddonFeatureRow.tsx:209`, key `addons.menu.details`).
- `fetchPackageMeta` (`packages/server/src/package/npm-search-proxy.ts:185`) reads npm `/<name>/latest` and caches `null` for every failure for the 5-minute TTL (`npm-search-proxy.ts:7`). `recommended-routes.ts:212` calls it once per recommended entry, and `pi-core-checker.ts:113`, `package-routes.ts:41` and `server.ts:4134` also call it.
- The server runs Fastify with `logger: false` (`server.ts:2209`). Server logging goes through `console.*` into `server.log`.
- `parseSourceKey` (`packages/shared/src/source-matching.ts:40`) already parses `npm:name@ver`, `git@host:o/r`, `https://host/o/r(.git)(#ref)` and `git:host/o/r`. `copyText` (`packages/dashboard-plugin-runtime/src/secure-context.ts:20`) writes to the clipboard with a non-secure-origin fallback and reports success.
- The shared `Dialog` (`packages/client-utils/src/Dialog.tsx`) traps focus, closes on Escape / backdrop / ✕, and restores focus to the opener (`useFocusTrap.ts:10`).
- `addons-browse-hide-installed` has shipped (commit `68fa8584d`, archived `2026-12-17-addons-browse-hide-installed`). Its requirements are in `openspec/specs/package-browse/spec.md`, and this change builds on that state.
- Visual reference: the accepted live mock `mockups/2026-12-18-addons-package-details/` in this change (its `PackageDetails.tsx`).

## Goals / Non-Goals

**Goals:** one pure view-model builder for every source shape; one dialog for every host; an additive `ItemRow` API; existing `fetchPackageMeta` callers keep their result type and their offline behaviour.

**Non-Goals:** a generic "clickable row" for other `ItemRow` users (only Browse rows opt in); reworking the Installed tab's expander; removing the unreachable `InstalledPackagesList` (only a mechanical rename touches it).

## Decisions

### D1 No in-app README; link out instead (durable)
The form never renders README markdown. During exploration, the relative asset `assets/logo.png` of a real README returned 200 from `raw.githubusercontent.com/<o>/<r>/HEAD/` and 404 from the jsdelivr and unpkg npm CDNs. Rewriting would therefore need per-host rules (GitLab, Bitbucket, monorepo directories), and it would still show the default branch rather than the installed version. The user rejected it as always unreliable. Rejected: GitHub-raw rewriting; a collapsed README under the form. Hard to reverse once `PackageReadmeDialog` and its strings are deleted.

### D2 `ItemRow` gets optional `onOpen`; the title becomes a stretched button (durable)
With `onOpen`, `ItemRow` renders the title as `<button type="button" onClick={onOpen}>` with `focus-ring` and an `after:absolute after:inset-0` overlay. The row root becomes `relative` with a pointer cursor and `hover:bg-[var(--bg-hover)]`. Every interactive slot (`help`, `action`, `toggle`, `menu`) gets `relative` and no z-index. These slots all follow the title in DOM order (`ItemRow.tsx:28-40`), so as positioned `z-auto` boxes they paint above the title's overlay. They create no stacking context, so an open `OverflowMenu` / `HelpTip` popover (`absolute z-40`) still paints above later rows. The sticky search bar (`z-10`) stays above closed row controls; an open popover paints above it, as it does today. The row stays `role="group"`. Result: one extra tab stop with a real accessible name, no nested interactive elements, and any click on the row line lands on the button. A link inside `status` / `meta` would be covered, and none exists in the Browse rows. `RecommendedRow`'s skill / requirement chips render below `ItemRow`, outside the overlay, and do not open the form (spec: "the line of a row"). Rejected: `role="button"` + `tabIndex` on the row div (buttons nested inside a button, invalid ARIA); a row `onClick` with `stopPropagation` in each child (breaks when a control is added). Users without `onOpen` render byte-identical.

### D3 One pure builder, `buildPackageDetails` (new `packages/client/src/lib/package/package-details.ts`)
Input is one of:

- `{ kind: "recommended", entry: EnrichedRecommendedExtension, weekly? }` (`weekly` from the merged browse entry, `browse-entries.ts:79`)
- `{ kind: "npm", pkg: NpmPackageResult }`
- `{ kind: "installed", target: InstalledTarget }`

`InstalledTarget = { source, sourceKind, displayName?, packageName?, version?, description?, installedPath?, updateAvailable?, scope?, contents? }` is a minimal shape that both `InstalledPackage` and `AddonPackagePart` map into: `displayName` via `partDisplayName`, `contents` → parts, and update state from the `updatesAvailable` set. The builder also takes optional `PackageMetaResponse` and the meta state. Output is the `PackageDetails` view model. Absent facts stay absent, and the dialog renders no placeholders. Rules:

- Marks:
  - recommendation status only for a recommended entry that is not `activeInPi`;
  - Global / Local from recommended `installed.scope` (`"global" | "local"`) or installed `scope` (`"user"` → Global, `"project"` → Local; `rest-api.ts:1131,1874`);
  - non-extension type from `NpmPackageResult.types`;
  - Git / Local folder from the source kind;
  - Installed for the installed kind.
- Provides: tools (`toolsRegistered`), named skills (`skillsRegistered`, else `meta.skills`), parts (`meta.parts`, else installed `contents`), the companion plugin with `dashboardPluginInstalled` (recommended only), `unlocks`, and requirements from `piExtensions` + `binaries` + `services` + `paths` with their satisfied flag.
- Source parsing: `parseSourceKey` for `npm:` sources (version stripped → npm link + metadata name). Every other non-local source goes through one repository normalizer. It handles:
  - `git:host/o/r[.git][@ref|#ref]`, with the pi `@ref` and `#ref` stripped;
  - `https://`, `ssh://git@`, `git+ssh://`, `git+`, `git://` and scp `git@host:` forms, with dots allowed in repository names;
  - shorthands `owner/repo` and `github:` / `gitlab:` / `bitbucket:`.
  It yields `https://<host>/<owner>/<repo>`. A local path yields no link.
- Repository from metadata goes through the same normalizer. `/tree/HEAD/<dir>` is appended only for `github.com`, each segment `encodeURIComponent`-ed; a directory with an empty, `.` or `..` segment is ignored.
- Homepage is dropped when it equals the repository root or continues it with `/`, `#` or `?` (segment boundary).
- Issues come from `bugs`.
- `safeHttpUrl()` filters every candidate: `new URL()` must parse, protocol `http:` / `https:`, empty `username` / `password`. Rendering goes through `SafeLink` (`packages/client/src/lib/nav/safe-navigation`), which the `check-client-sinks` CI gate requires for a non-literal `<a href>` (`scripts/check-client-sinks.mjs:169`).
- Version: "x available" when the source is npm and `compareVersions(meta.version, installed) > 0` (`packages/shared/src/pi-installs/versions.ts:37`). Otherwise, if `updateAvailable` is set, "update available" next to the installed version; this also covers prereleases, which `compareVersions` does not rank. git and local sources show one version.
- Weekly downloads from `NpmPackageResult` or the recommended input's `weekly`; date and publisher only from `NpmPackageResult`.
- Named skills suppress the generic `skills` part.

Mirrors the mock's `fromRecommended` / `fromNpm` / `repoHref`, with these fixes. Two divergences from the accepted mock:
- npm rows get Remove in the post-install window (D4);
- installed views are read-only (D6); the mock's installed still frames are updated to match.

### D4 `PackageDetailsDialog` replaces `PackageReadmeDialog`; the row's own actions travel with the open request
A Browse row opens the form with `onOpenDetails({ target, actions })`. `actions = { install, cancel, remove? }` are the row's own closures: `RecommendedRow` keeps its `targetScope` logic (`RecommendedExtensions.tsx:56`), and `PackageCard` keeps `handleInstall` → confirm and `onUninstall`. Hosts therefore rebuild no install logic.

The host stores only the clicked **source**. On each render it re-resolves the live target and actions from its current lists (recommended, search results), falling back to the last snapshot if the row has left the list. The form thus follows the row through queue / install / success, and Remove appears exactly while the row offers it (Recommended `activeInPi && done`, npm card `success`).

`PackageDetailsDialog` props: `target`, `actions?`, `scope` / `cwd`, `onClose`. Mounted only while open, it:
- calls `usePackageMeta` for npm keys only, returning `idle` (no notice) for others;
- reads the source's queue state via `usePackageOperations(scope, cwd)`;
- builds the view model.

It renders the shared `Dialog` (`size="lg"`):
- marks, description and a `dl` of fields;
- copy buttons via `copyText`, which announce "copied" or "copy failed";
- `SafeLink`s with `target="_blank"` and sr-only "(opens in a new tab)";
- a warning-tone `SettingsNotice` with distinct "npm could not be reached" / "npm does not list this package" texts;
- a sticky footer (`sticky -bottom-5 -mx-5 -mb-5 px-5 py-3 bg-[var(--bg-secondary)]`), rendered only when `actions` is given. It holds `InstallAction` (`onInstall={actions.install}`, `onCancel={actions.cancel}`, no `onManage`) and Remove when `actions.remove` is present.

When `actions.install` opens a confirmation (npm rows), the host closes the form first, as today. On a phone, `InstallAction` hides its progress line (`InstallAction.tsx:70`). Focus: `useFocusTrap` restores focus to the opener. If the opener is gone (a menu item, or an installed row hidden from Browse), the host focuses the row's menu button or the Browse search input.

### D5 `GET /api/packages/meta`; one bounded npm cache shared with `fetchPackageMeta`
`fetchPackageMetaResult(name)` returns `{ ok: true, meta } | { ok: false, status: 404 | 502, reason }`. It owns a new `npmMetaCache: Map<string, CacheEntry<MetaResult>>`:
- holds successes and failures for the TTL;
- holds at most 500 entries, inserting at the end and evicting the oldest;
- shares in-flight requests through a `Map<string, Promise>`;
- is cleared by `clearCaches()` (`npm-search-proxy.ts:244`).

The existing `metaCache` keeps only `fetchGithubPackageJson`'s `gh:` keys (`npm-search-proxy.ts:178,219`). `fetchReadme` keeps its own `readmeCache`.

The server's `PackageMeta` type becomes the shared `PackageMetaResponse` (one wire type, no drift); it keeps `skills` (`deriveSkillIds`, read by `recommended-routes.ts:221`). `fetchPackageMetaResult` parses:
- `license`;
- `repository` (string → `{ url }`, object → `{ url, directory? }`);
- `homepage`;
- `bugs` (string, or object `.url` → string);
- `parts`: `pi.extensions` / `pi.skills` / `pi.prompts` / `pi.themes`, plus `dashboard-ui` for keyword `pi-dashboard-plugin`.

`fetchPackageMeta` becomes a non-logging wrapper returning `meta | null`. Its four callers keep their type, offline behaviour and log volume.

The route:
- validates `pkg` with `^(?:@[A-Za-z0-9-~!'()*][A-Za-z0-9-._~!'()*]*\/)?[A-Za-z0-9-~!'()*][A-Za-z0-9-._~!'()*]*$` (≤ 214) → 400 before any fetch;
- answers in the `ApiResponse` envelope with 200 / 404 / 502;
- writes `console.warn("[packages] npm metadata <name>: 502 <reason>")` for every 502 it returns, cached or not (404s are not logged; the server has no Fastify logger, `server.ts:2209`);
- is registered `observe` in `packages/shared/src/route-tiers.ts`;
- is bound as MCP tool `getpackages_meta` in `packages/mcp-server-plugin/src/server/tools.manifest.ts`, next to `getpackages_readme` (manifest/denylist completeness test).

Client hook `usePackageMeta(name | null)` → `{ meta, state: "idle" | "loading" | "ready" | "not-found" | "failed" }`, with 400 and 404 → `not-found`.

### D6 Installed views open the form read-only
- `AddonFeatureRow`'s `onViewReadme(npmName: string)` (`AddonFeatureRow.tsx:43`) becomes `onOpenDetails(part: AddonPackagePart)`. It is offered for every package part, so the `npm &&` gate (`AddonFeatureRow.tsx:215`) goes. `buildPartRowProps` drops its `changelogPkg` gate (`UnifiedPackagesSection.tsx:375`), and `InstalledPackagesList` drops its `npm:`-only gate (`InstalledPackagesList.tsx:218`).
- Hosts map the part / row to an `InstalledTarget` and open the form **without `actions`**. The result is read-only: an Installed mark, no footer, and Update / Uninstall (with `AddonFeatureRow`'s own confirm) / Move left on the row.
- The menu label becomes "Package details" (new key, plus hu / zh-CN entries), distinct from the feature row's expand item "Details" (`addons.menu.details`, `AddonFeatureRow.tsx:209`). `common.viewReadme` and its legacy alias (`lib/i18n/i18n-legacy-aliases.ts:687`) are removed. The `{ name } as NpmPackageResult` casts go away.

## Seams under test

- `buildPackageDetails` / `safeHttpUrl` / `repoHref` (new pure module; the only place field omission and link derivation are decided). Catches wrong or missing fields per kind, source parsing, repository normalization, homepage boundary, unsafe schemes and the available-version rule. Misses rendering.
- `PackageDetailsDialog` with React Testing Library (new component). Catches field rendering, omitted fields, copy success / failure, the two notices, footer states, Remove presence, Escape and focus return. Misses real npm data.
- `ItemRow` with `onOpen` (existing kit component, new prop). Catches title button, row-line click, that help / action / menu clicks do not open, and z-order classes. Misses actual paint.
- `PackageBrowser` / `AddonsDiscoverTab` with mocked fetch (existing). Catches Browse row → dialog wiring, the confirm handoff, and that no `/api/packages/readme` request is made. Misses the real server.
- `UnifiedPackagesSection` / `AddonFeatureRow` with mocked catalog (existing). Catches "Package details" vs "Details", `InstalledTarget` mapping and no Remove on part rows. Misses the real catalog.
- `GET /api/packages/meta` via Fastify `inject` with a stubbed `fetch` (existing `package-routes.test.ts` / `npm-search-proxy.test.ts`). Catches 400 / 404 / 502, field shapes, failure caching shared with `fetchPackageMeta`, and one log line per uncached failure. Misses the live registry.
- Playwright `tests/e2e/addons-hub.spec.ts` against the docker harness (existing). Catches Browse click → dialog → links / Install end to end. Misses phone layout.

## Risks / Trade-offs

- [A future `ItemRow` user with `onOpen` puts a link in `status` / `meta`, and the overlay covers it] → D2 documents it. Only Browse rows opt in today.
- [npm `latest` may be newer than the installed version, while license / links describe the latest] → the version field shows both versions. License and links are treated as package-level facts.
- [A cached registry failure keeps the notice up to 5 minutes after npm recovers] → accepted. It matches today's offline behaviour for recommended enrichment.
- [Removing `PackageReadmeDialog` and `common.viewReadme` leaves comments and aliases that the gates flag] → tasks clean `FilePreviewContext.tsx:23`, `SessionAssetsContext.tsx:7` and the alias, then run `i18n-parity` and the knip ratchet.
- [`add-claude-marketplace-plugins` also edits `PackageBrowser` and `package-browse`] → declared `related`. Whichever lands second rebases.

## Migration Plan

No data migration. `GET /api/packages/readme` stays (non-goal), so an older client keeps working against a newer server. Rollback = revert the change.
