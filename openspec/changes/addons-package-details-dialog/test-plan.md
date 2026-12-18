# Test Plan — addons-package-details-dialog

Stage: design   Generated: 2026-12-18

Level note: L1 client component and hook tests live beside the existing ones as `*.test.tsx` under `packages/client/src/**/__tests__/` (`kit.test.tsx`, `AddonFeatureRow.test.tsx`, `PackageBrowser.*.test.tsx`). The configured L1 glob lists `*.test.ts`; these rows keep the repo's `.tsx` convention in the same directories.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | package-details: links derived (pinned npm) | EP | L1 | automated | installed source `npm:pi-web-access@0.49.0` | `buildPackageDetails({kind:"installed"})` | npm link `https://www.npmjs.com/package/pi-web-access`; metadata name `pi-web-access` |
| E2 | package-details: links derived (git forms) | EP (one per form) | L1 | automated | sources `git:github.com/o/pi-tools@v1`, `git:github.com/o/r#main`, `https://github.com/o/my.repo.git`, `git@github.com:o/my.repo.git`, `ssh://git@github.com/o/r.git` | `repoHref` / builder | each yields exactly `https://github.com/o/<repo>` (`pi-tools`, `r`, `my.repo`, `my.repo`, `r`), no npm link |
| E3 | package-details: links derived (metadata repository) | EP | L1 | automated | `repository` = `"github:o/r"`, `"o/r"`, `"gitlab:o/r"`, `{url:"git+https://github.com/o/r.git",directory:"packages/x y"}` | builder with meta | `https://github.com/o/r`, `https://github.com/o/r`, `https://gitlab.com/o/r`, `https://github.com/o/r/tree/HEAD/packages/x%20y` |
| E4 | package-details: directory escaping | BVA (segment) | L1 | automated | `{url:"https://github.com/o/r", directory}` for `"../../x"`, `"a/./b"`, `"a//b"`, `"packages/ok"` | builder | first three → `https://github.com/o/r`; last → `…/tree/HEAD/packages/ok` |
| E5 | package-details: non-GitHub directory | EP | L1 | automated | `{url:"https://gitlab.com/o/r.git", directory:"pkg"}` | builder | Repository `https://gitlab.com/o/r` (no `/tree/HEAD/`) |
| E6 | package-details: homepage boundary | BVA | L1 | automated | repo `https://github.com/o/r`; homepages `https://github.com/o/r`, `…/o/r#readme`, `…/o/r/tree/x`, `…/o/r?x=1`, `https://github.com/o/r-docs`, `https://o.dev` | builder | first four dropped; `r-docs` and `o.dev` kept as Homepage |
| E7 | package-details: web URLs only | EP (scheme / credentials) | L1 | automated | homepage / bugs values `javascript:alert(1)`, `data:text/html,x`, `//evil.example`, `not a url`, `https://github.com@evil.example/x`, `https://u:p@h.example`, `http://ok.example` | `safeHttpUrl` via builder | only `http://ok.example` produces a link |
| E8 | package-details: version rule | decision table | L1 | automated | (installed, meta.version, updateAvailable) = (0.14.0, 0.15.0, any), (0.16.0, 0.15.0, false), (0.15.0-rc.1, 0.15.0, true), (0.14.0, none, true), (0.14.0, none, false), git source (0.3.0, —, true) | builder | "0.14.0 installed · 0.15.0 available"; "0.16.0"; "0.15.0-rc.1 · update available"; "0.14.0 · update available"; "0.14.0"; "0.3.0 · update available" |
| E9 | package-details: marks | decision table | L1 | automated | recommended (status optional, activeInPi false, scope null); recommended (activeInPi true, scope global); installed part scope `user` sourceKind `local`; installed `project` sourceKind `git`; npm result types `[extension, skill]` | builder | marks: [Recommended]; [Global]; [Global, Local folder, Installed]; [Local, Git, Installed]; [skill] |
| E10 | package-details: facts omitted | EP | L1 | automated | recommended entry with no `weekly`, no license; npm result with downloads 84200, date 2026-12-12, publisher `x`, license MIT | builder | recommended: no Package field; npm: "MIT · 84.2k/wk · 2026-12-12 · by x" |
| E11 | package-details: provides | decision table | L1 | automated | (a) rec with `skillsRegistered` 4 + meta.parts `[skills]`; (b) npm with meta.skills `[a]` + parts `[extension, skills]`; (c) installed contents `{extensions:1, skills:0}`; (d) rec with `requirements` incl. `paths:[{name:"~/x",satisfied:false}]` and companion plugin installed | builder | (a) 4 skill chips, no generic skills; (b) extension part + skill `a`; (c) extension part only; (d) Requires shows `~/x` missing and `+plugin` installed |
| E12 | package-search: name validation | EP + BVA | L1 | automated | `pkg` = missing, `""`, `../../etc`, `.foo`, `_foo`, `a b`, 215-char name, 214-char name, `@scope/name`, `Legacy-Name`, `it's(ok)*`, `pi-flows` | `GET /api/packages/meta` via Fastify inject with stubbed `fetch` | first seven → 400, `fetch` not called; last five → fetch called once each |
| E13 | package-search: response shapes | EP | L1 | automated | npm `/latest` with `repository:"github:o/r"`, `bugs:{url:"https://github.com/o/r/issues"}`, `keywords:["pi-dashboard-plugin"]`, `pi:{skills:[".pi/skills/obs-studio"]}` | GET meta | `{success:true,data:{repository:{url:"github:o/r"},bugs:"https://github.com/o/r/issues",parts:["skills","dashboard-ui"] (any order),skills:["obs-studio"]}}` |
| E14 | package-search: cache bounded | BVA | L1 | automated | 600 distinct valid names, stubbed 200 | sequential `fetchPackageMetaResult` | cache size 500; the 1st name is evicted (a repeat call fetches again); the 600th is cached (no fetch) |
| E15 | package-search: TTL boundary | BVA | L1 | automated | one name, fake timers | call at t=0, t=4m59s, t=5m01s | fetch count 1, 1, 2 |
| E16 | package-browse: row line opens; controls do not | decision table | L1 | automated | `ItemRow` with `onOpen`, `help`, `action` button, `menu` | click title, description, status pill, action, help, menu trigger, menu item | `onOpen` called for the first three only |
| E17 | package-browse: keyboard | state | L1 | automated | `ItemRow` with `onOpen` | Tab to title, press Enter; then Space | `onOpen` called twice; title is a `button`; only one added tab stop |
| E18 | ItemRow without onOpen unchanged | EP | L1 | automated | `ItemRow` props without `onOpen` | render | same DOM as today (snapshot of the existing kit case) |
| E19 | Installed views: Package details per part | decision table | L1 | automated | feature with parts `npm:`, `git:`, local path; single-part feature | open overflow menu | each part has a "Package details" item; single-part menu shows "Details" and "Package details" as two items |
| E20 | Installed views: target mapping | EP | L1 | automated | `AddonPackagePart` `{source:"npm:@blackbelt-technology/pi-flows",scope:"user",version:"0.14.0",installedPath:"/h/.pi/agent/npm/node_modules/@blackbelt-technology/pi-flows",contents:{extensions:1,skills:1}}`, `updatesAvailable` has source | choose Package details | dialog shows display name from `partDisplayName`, Global + Installed marks, Installed at path, "0.14.0" with update info, no footer |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | package-search: in-flight sharing | concurrency | L1 | automated | 20 concurrent `fetchPackageMetaResult("pi-flows")` with a 200 ms stubbed fetch | npm fetch count = 1; all 20 resolve to the same result | single burst |
| P2 | package-search: offline does not hammer npm | soak (short) | L1 | automated | stubbed fetch rejects (network); recommended enrichment for 40 entries then 40 meta calls | npm fetch count = 40 total (one per name), not 80 | 1 minute fake time |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | package-details: follows the row (Browse) | state-transition | L1 | automated | `AddonsDiscoverTab` with mocked fetch; Recommended row not installed | open form, click Install, advance queue queued → running → success → cleared | form control shows Queued → Installing… → Installed, same as the row at each step; Remove appears while the row offers it; form stays open |
| F2 | package-details: npm install closes to confirm | state-transition | L1 | automated | npm search result row | open form, click Install | form unmounted; `PackageInstallConfirmDialog` shows name, source, scope |
| F3 | package-details: Cancel from the form | state-transition | L1 | automated | Recommended row, a second job running so this one is Queued | open form, click Cancel | `cancel(source)` called once; form and row both show Install |
| F4 | package-details: read-only from installed views | EP | L1 | automated | Installed tab feature row and `buildPartRowProps` row | choose Package details | dialog has an Installed mark, no `install-action`, no Remove button |
| F5 | package-details: metadata states | state | L1 | automated | `usePackageMeta` with fetch 200 / 404 / 400 / 502 / network error / non-npm key | render dialog | ready → no notice; 404 and 400 → "npm does not list this package"; 502 and network → "npm could not be reached"; non-npm → no notice and no fetch |
| F6 | package-details: copy result | fault-injection | L1 | automated | `copyText` resolves true; resolves false | click copy next to Installed at | button accessible name says copied; says copy failed (never "copied") |
| F7 | package-details: focus return | state-transition | L1 | automated | (a) Browse row title focused; (b) Installed-tab menu item; (c) opener row removed while open | open form, press Escape | focus on (a) row title, (b) row's menu button, (c) Browse search input |
| F8 | package-details: no README | invariant | L1 | automated | each host (Browse, folder Discover, Installed tab) with fetch spy | open the form | zero requests to `/api/packages/readme`; no markdown body rendered |
| F9 | package-browse: popovers above rows | layout invariant | L1 | automated | two `ItemRow`s with `onOpen` and `menu` | open the first row's menu | slot elements carry `relative` and no `z-*` class; menu element is `z-40` and is not inside an element with a z-index |
| F10 | package-browse: whole flow in the browser | state-transition | L3 | automated | docker harness, Settings › Add-ons › Browse, recommended `pi-dashboard-openspec-pipeline` not installed | click the row description; then press Escape | `package-details-dialog` visible with title, Provides skill chips, Links npm/Repository/Issues with `target=_blank` and `rel` containing `noopener`; Escape closes and focus is on the row title |
| F11 | package-details: phone layout | layout | L3 | automated | harness, viewport 375×760, a form taller than the screen | open a Recommended row's form, scroll the dialog to the bottom and back | footer `install-action` stays within the viewport at both scroll positions; each link and copy button box ≥ 44×44 px |
| F12 | package-browse: hover / focus ring look | visual | — | manual-only | Browse rows in base dark, base light, one other palette | hover a row; Tab to a title | [judgment: hover background and focus ring are visible and on-theme] |
| F13 | package-details: form reads well | visual | — | manual-only | the nine still states in the accepted mock vs the shipped dialog | compare | [judgment: field order, spacing and link pills match the accepted mock] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | package-search: unknown package | fault-injection (404) | L1 | automated | stubbed npm 404 | GET meta `pi-nope` | 404 `{success:false,error}`; no `console.warn` |
| X2 | package-search: registry down | fault-injection (abort) | L1 | automated | stubbed fetch rejects `ECONNREFUSED` | GET meta `pi-flows` twice | both 502 with error; `console.warn` called twice with `[packages] npm metadata pi-flows: 502` (cached answer logs too); fetch called once |
| X3 | package-search: registry stalls | fault-injection (delay) | L1 | automated | stubbed fetch never resolves, fake timers | GET meta, advance 10 s | 502 with a timeout reason |
| X4 | existing callers unchanged | regression | L1 | automated | stubbed 404 then 200 for `fetchPackageMeta` | call `fetchPackageMeta` | returns `null` then (after TTL) a meta with `skills`; no `console.warn`; `clearCaches()` empties `npmMetaCache` |
| X5 | package-details: metadata unavailable keeps form usable | fault-injection | L1 | automated | meta fetch 502; Recommended row not installed | open form, click Install | notice shown; description and Provides shown; Links = npm only; install closure called |
| X6 | route tier + MCP binding | completeness | L1 | automated | `route-tiers.ts`, `tools.manifest.ts` | run the existing route-tier completeness and manifest-invariants tests | both pass with `/api/packages/meta` tier `observe` and tool `getpackages_meta` bound |
| X7 | client-sinks gate | static check | ci | automated | new dialog source | `node scripts/check-client-sinks.mjs` | exit 0 (links via `SafeLink`, no raw `<a href={expr}>`) |

---

## Coverage summary

- Requirements covered: 23/23 (package-details 15, package-browse 2 added + 1 removed via F8, package-search 3, pi-resources-view 1 via E19/F4, chat-asset-resolver / markdown-preview-view wording-only: no scenario)
- Scenarios by class: edge 20 · perf 2 · frontend 13 · error 7
- Scenarios by level: L1 37 · L3 2 · ci 1 · — 2
- Scenarios by disposition: automated 40 · manual-only 2

## New infra needed

- none
