# package-routes.ts — index

Extension/package management routes. Exports `registerPackageRoutes`. Endpoints: `GET /api/packages/search`, `GET /api/packages/readme`, `GET /api/packages/installed`, `POST /api/packages/{install,remove,update,move,check-updates}`. Uses `PackageManagerWrapper`; move returns phases based on `parseSourceKind`. `POST /api/packages/reset-to-npm {source,scope,cwd?}` resolves the published variant server-side (`resolvePublishedVariant`), validates the row is installed + resolvable, then invokes `wrapper.reset()`; 202 `{resetId,publishedSource,phases}`. `GET /installed` fills `publishedVariantSource/Version` via `attachPublishedVariants`. See change: reset-override-to-npm.

## addons-hub-declutter

`GET /api/packages/installed?scope=global` reads `listManagedBridges()` + `listManagedPackageOwnership()` (never throws; warns once on reader error or when registry non-empty and nothing matches) and passes `managedPaths` to the enricher. See change: addons-hub-declutter.

`routeAdmission` dep (default fail-closed). A supplied `cwd` (`installed`, `install`, `remove`, `update`, `move` fromCwd + toCwd, `reset-to-npm`, `check-updates`) is admitted via `admitOptionalCwd`; refusal 403 `{code:"cwd_unknown", error:"cwd not allowed", reason, hint}`, undecidable 503 + `Retry-After`; no cwd keeps the wrapper fallback. `move` / `reset-to-npm` answer `400 invalid_request` for a local scope without a string cwd before admission; move refusal beats 503. See change: core-file-cwd-admission.

`registerPackageRoutes` deps `repinEligibility?` + `localTrust?`: an accepted `POST /api/packages/update` from an `isLocallyTrusted` caller marks its `operationId` re-pin-eligible (remote → never marked; `packages.write` = road-classification gate before handler). See change: externalize-flows-and-subagents (6.5).

Queue (change: rework-addons-browse-tab): `install`/`remove`/`update` answer 202 `{operationId, position, deduped?}`; `move` adds `operationId`+`position` to `{moveId, phases}`; `reset-to-npm` to `{resetId, publishedSource, phases}`. `GET /api/packages/queue` → `{running, queued[]}`. `DELETE /api/packages/queue/:id` (id format-checked `JOB_ID_RE`, never a path): 200 / 409 `running`|`not_cancellable` / 404 `not_found` / 400 bad id. No busy 409 anywhere.
`POST /api/packages/queue/reload` `{endId,reload}`: bad `endId` (JOB_ID_RE) / non-boolean `reload` → 400; stale endId or reload on failure-only run → 409; else 200 via `answerReload`. See change: addons-queue-strip-and-result-banners.

- `GET /api/packages/meta?pkg=` — `pkg` checked against npm-name regex (≤ 214) → 400 before any fetch; `fetchPackageMetaResult` → 200 / 404 / 502 `ApiResponse`; every 502 logs `console.warn("[packages] npm metadata <name>: 502 <reason>")`, 404 silent. See change: addons-package-details-dialog.
