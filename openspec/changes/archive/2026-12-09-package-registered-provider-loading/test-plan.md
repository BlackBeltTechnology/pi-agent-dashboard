# Test Plan — package-registered-provider-loading

Stage: design   Generated: 2026-12-09

No clarifications needed: every Triple fills from the specs and design.md (per-group budget 20 s, idle check 30 s,
neutral dir `~/.pi/dashboard/package-providers/`).

Fixtures used below: package P-acme registers `acme-llm` (3 models, key `$ACME_API_KEY`); package P-two also registers
`acme-llm`; an injected pi module stands in for `discoverAndLoadExtensions` / `DefaultPackageManager` / `SettingsManager`
(L1). L3 rows stub `GET /api/package-providers`, `/api/provider-auth/status`, `/api/providers` with `page.route` and
push `package_providers_changed` with `page.routeWebSocket`, as `tests/e2e/redesign-providers-list.spec.ts` and
`tests/e2e/access-provisioning.spec.ts` do.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | package-provider-loading: Global package providers load without a session | EP (nominal) | L1 | automated | P-acme global, `ACME_API_KEY=k`, no bridge connected | load run finishes | `GET /api/models` lists exactly the 3 `acme-llm/*` ids |
| E2 | …: Project-scope package is not loaded | EP (invalid partition) | L1 | automated | package only in `<folder>/.pi/settings.json` registering `local-llm` | load run | no `local-llm/*` in `/api/models`; `SettingsManager.create` called with `{ projectTrusted: false }` and cwd = neutral dir; no read of `<folder>/.pi/settings.json` (fs spy) |
| E3 | …: package listed in both scopes loads as global | decision table | L1 | automated | P-acme in user and project settings | load run | P-acme's factory called once; `acme-llm` origin `package` |
| E4 | Dashboard-owned extensions are not loaded | decision table | L1 | automated | resolved entries: bridge (`packageRoot` name `@blackbelt-technology/pi-dashboard-extension`), a managed plugin bridge, P-acme | load run | `discoverAndLoadExtensions` called only with P-acme's entries (call-arg spy) |
| E5 | The global load never installs | EP (invalid) | L1 | automated | settings list `npm:@x/missing` (not installed) and `npm:@x/old` (installed at another version) | load run | both in `skipped`; install spy called 0 times; `settings.json` bytes identical before/after |
| E6 | design D2 grouping | EP | L1 | automated | two `auto` extensions in `<agentDir>/extensions` | load run | 2 `discoverAndLoadExtensions` calls, each with one entry; two distinct provenance labels |
| E7 | A package cannot take over a name the dashboard owns | decision table | L1 | automated | registrations `anthropic` (built-in), `corp-llm` (models.json), `local-vllm` (providers.json), `acme-llm` (free) | load run | only `acme-llm` applied; the other three `name_taken` with owner kinds built-in / models.json / providers.json; `anthropic` registered config base URL unchanged |
| E8 | …: Package adds models to a built-in provider | decision table | L1 | automated | `registerProvider("google", { models: [m1] })` | load run | google's model ids unchanged; registration `name_taken` owner built-in |
| E9 | A name stays with the package that holds it | state-transition | L1 | automated | run 1 order P-acme, P-two; run 2 settings reordered P-two, P-acme | run 1, run 2, then remove P-two | after run 2 `acme-llm` still P-acme's (source); P-two `name_taken` naming P-acme; after removing P-two `acme-llm` still listed |
| E10 | Providers that would run a command are not registered | decision table | L1 | automated | 4 registrations: key `!k`, provider header `!h`, model header `!m`, and a `refreshModels` returning a model header `!r` | load run, then refresh | none applied; each `command_value`; command-exec spy called 0 times |
| E11 | model-proxy-credential-routing: resolved registered key | EP+BVA | L1 | automated | key `$ACME_API_KEY` set / `${ACME_API_KEY}` set / `$ACME_API_KEY` unset / literal `sk-x` / unset var + stored key in auth store | `GET /v1/models` (annotated) | listed / listed / excluded `no-credential` / listed / listed |
| E12 | The name rule holds when the owner appears later | state-transition | L1 | automated | `acme-llm` applied from P-acme with header `X-Pkg: 1` | save endpoint `acme-llm` in providers.json, then remove it | after save: registered config has the endpoint base URL and no `X-Pkg`; package entry `name_taken`; after remove: P-acme's config applied again in the same reconcile and its 3 models listed |
| E13 | design D4.1 order | state-transition | L1 | automated | registry not yet built at startup | first load run, second load run | registry constructed before first apply; `builtinIds` lacks `acme-llm` after both runs; no `name_taken` against built-in |
| E14 | A failing package keeps its last good providers: rejected registration | state-transition | L1 | automated | run 1 applied `acme-llm`; run 2 config makes `runtime.getError()` contain `Provider "acme-llm":` | run 2 apply | run-1 config in effect; failure reported for P-acme |
| E15 | Later runs reload only provider packages and changed packages | state-transition | L1 | automated | P-plain (no providers), P-acme; then P-acme updated to a version adding model 4 | run 1, a trigger, an update trigger | P-plain factory call count 1 throughout; P-acme re-run each time; after the update 4 `acme-llm/*` models |
| E16 | A provider is removed only when its package stops registering it | state-transition | L1 | automated | P-acme registers `acme-llm` + `acme-fast` | (a) loads OK registering only `acme-llm`; (b) throws; (c) uninstalled | (a) `acme-fast/*` gone; (b) both kept, failure reported; (c) both gone |
| E17 | Registrations made after loading are applied | state-transition | L1 | automated | factory registers `late-llm` in a `setTimeout` after returning; then P reloaded | timer fires; old runtime's `registerProvider` called after reload | `late-llm` applied with origin `package`; the old-runtime call neither throws nor changes the provider set |
| E18 | …: native providers and virtual models skipped | EP | L1 | automated | `registerNativeProvider(p)` and `registerVirtualModel(v)` | load run | neither registered on the runtime; both in the load state's skipped list |
| E19 | Global load re-runs: triggers coalesce | state-transition | L1 | automated | run in progress (factory blocked on a deferred) | 2 triggers, then release | exactly 2 runs total |
| E20 | Startup is not blocked: per-package budget | BVA | L1 | automated | P1 factory never resolves, P2 = P-acme; fake timers | advance 20 000 ms | P1 in `timedOut`; `acme-llm` applied; state `ready` |
| E21 | Package providers are reported with provenance: masking | EP | L1 | automated | registration with literal key `sk-secret-123` and header `X-Token: tok-456` | `GET /api/package-providers` | entry keySource `set by the package`; body contains neither `sk-secret-123` nor `tok-456` |
| E22 | …: key source variants | EP | L1 | automated | key `$ACME_API_KEY`; no key + stored credential; no key, no credential | `GET /api/package-providers` | keySource `ACME_API_KEY` / `stored credential` / `none` |
| E23 | provider-auth-server: per-process catalogue | state-transition | L1 | automated | process A pushes `a-llm`, B pushes `b-llm` | A disconnects; A reconnects and sends state sync; then B disconnects too | after A's disconnect only `b-llm`; after reconnect both; `catalogue-ready` false only after both disconnected |
| E24 | …: same id from two processes | decision table | L1 | automated | A pushes `zai` with `envVar: "A"`, then B pushes `zai` with `envVar: "B"` | `GET /api/provider-auth/status` | `zai` row once with `envVar: "B"` |
| E25 | Folder providers + API-key row exclusion | decision table | L1 | automated | catalogue ids `zai` (built-in), `corp-llm` (models.json), `local-vllm` (custom), `acme-llm` (loaded), `a-llm` (unknown) from a session in `/w/a` | status + package provider list | status rows only for `zai` and `corp-llm`; package list: `acme-llm` once origin `package`, `a-llm` origin `session` cwd `/w/a` |
| E26 | Stored OAuth credentials: package provider exception | EP | L1 | automated | auth store `acme-llm: { type: "oauth" }`, `acme-llm` loaded | `GET /api/provider-auth/status`, `GET /api/package-providers` | no `acme-llm` status row; package entry `storedCredential: true` |
| E27 | Package-loaded providers stay out of the sign-in registry | state-transition | L1 | automated | OAuth registry built; load then registers `acme-llm` with an `oauth` handler | read the OAuth provider list | `acme-llm` absent |
| E28 | provider-overrides: package providers read-only | decision table | L1 | automated | `acme-llm` (loaded), `a-llm` (session, `modelsSetByExtension: true`), `nope` (unknown) | `GET` and `PUT /api/provider-overrides/:id` | acme/a: GET 200 `writable:false` `set_by_extension`, PUT 409 and models.json bytes identical; nope: 404 |
| E29 | package-management: operations reload providers without delaying completion | state-transition | L1 | automated | no session; P-acme install; another package's factory takes 10 s (deferred) | install completes | `package_operation_complete` emitted before the run ends; then `package_providers_changed` with `acme-llm` added, 3 models, the install's `operationId` |
| E30 | …: move partial success and activation toggle trigger a run | decision table | L1 | automated | (a) move reporting partial success; (b) `resource-activation` disable of P-acme's extension | operation / toggle completes | a load run requested in both; after (b) no `acme-llm/*` in `/api/models` |
| E31 | Global package rows refresh: refresh route | state-transition | L1 | automated | P-acme with `refreshModels` returning 5 models; a second fixture whose `refreshModels` throws | `POST /api/package-providers/refresh` | 202 before the run starts; run ends with `refresh({ allowNetwork: true })`; event shows 5 models; throwing fixture keeps previous models with `refreshError` |
| E32 | pi-runtime-selection: selected install everywhere | decision table | L1 | automated | `pi-coding-agent` registry override → fixture install with `VERSION` 9.9.9 | create runtime; validate a models.json block; read health version, skew version, sign-in registry version fallback | runtime VERSION 9.9.9; validator module path under the override dir; all three version reads 9.9.9 |
| E33 | model-refresh: change-detection push | state-transition | L1 | automated | live session bridge after `session_start`; fake timers | (a) extension registers `acme-llm` from a command, then 30 000 ms idle; (b) nothing changes, `agent_end` | (a) exactly one `providers_list` + one `models_list` sent; (b) zero sent |
| E34 | design D8 route tiers | EP | L1 | automated | route-tier table + MCP denylist | run the manifest-completeness test | both `/api/package-providers` routes `operate` tier and denylisted; test passes |

### Performance

None: the spec states no latency or throughput threshold. "Startup is not blocked" is covered as convergence (X3).

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | provider-auth-ui: Package providers have their own section; Connected excludes them | decision table | L3 | automated | stubbed status with `anthropic-api`; package list `acme-llm` (package) + `a-llm` (session, `~/Projects/acme`) | open Settings > Providers | Connected shows only Anthropic; From packages shows `acme-llm` (pill `12 models`, meta naming the package and `ACME_API_KEY`) and `a-llm` (meta naming the folder) |
| F2 | The From packages section shows the load state | state-transition | L3 | automated | package list state `loading`, then `ready` with `failures: [npm:@other/pi-provider]` and one `timedOut` | open page; WS pushes `package_providers_changed` | loading text shown, then rows plus each failed/timed-out package with its reason |
| F3 | Package rows open read-only Details; Add key | decision table | L3 | automated | entries: env-keyed; `storedCredential` OAuth; no usable key; OAuth-capable without credential | open Details on each | all models listed, no Save, no literal key; Sign out offered for stored; Add key sends `PUT /api/provider-auth/api-key` with provider `acme-llm`; OAuth-capable shows `/login acme-llm` hint and no sign-in button |
| F4 | Global package rows refresh their models | state-transition | L3 | automated | `acme-llm` 12 models; refresh POST stubbed 202 | click Refresh models; WS pushes event with 14 models; second case pushes `refreshError` | Refreshing pill + disabled button, then pill `14 models` with no added text; error case: failed pill, inline error, count stays 12 |
| F5 | Package row warnings | decision table | L3 | automated | entries with `name_taken` (owner saved endpoint) and `command_value` | open page | each row shows its warning text naming the owner / the command rule; neither offers Refresh models |
| F6 | Package operation result names the providers it changed | state-transition | L3 | automated | install started from Add-ons; WS pushes `package_operation_complete`, then `package_providers_changed` with that `operationId` (or with no changes) | install completes | result says the package added `acme-llm` with 12 models and offers Open Providers; no-change case mentions no provider |
| F7 | Section updates on broadcast | state-transition (convergence) | L3 | automated | page open with `acme-llm` listed | WS pushes `package_providers_changed` removing `acme-llm` | row disappears without a reload or a new GET being required |
| F8 | landing-page-onboarding: Providers-ready detection counts package providers | decision table | L3 | automated | stubbed `/api/providers` empty, status `[]`, package list `acme-llm` with `storedCredential: true` | load the landing page | onboarding treats providers as ready (no connect-a-provider prompt); with `storedCredential: false` it prompts |
| M1 | Details dialog and From packages section match the mock | visual | — | manual-only | Settings > Providers, light and dark themes | a human compares with mock `2026-12-09-extension-providers` frames 1, 2, 7 | [judgment: spacing, hierarchy, pill and table styling look right — no automatable observable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | A failing package keeps its last good providers: native-module mismatch | fault-injection (abort) | L1 | automated | P-bad's load throws `NODE_MODULE_VERSION` error; P-acme fine | load run | `acme-llm` applied; `failures` names P-bad's source and error; one log line names P-bad |
| X2 | Startup is not blocked: missing pi export | fault-injection (abort) | L1 | automated | selected pi module lacks `discoverAndLoadExtensions` | load run | state `failed` with a reason naming the export; no throw; `/api/health` 200 |
| X3 | Startup is not blocked: slow factory | fault-injection (delay) | L1 | automated | P-acme factory awaits a deferred (10 s) | server start; `GET /api/health`, `GET /api/package-providers` before release | health 200 and state `loading` before release; `ready` after |

### Integration

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| I1 | Global load end to end | state-transition | L3 | automated | harness dashboard, no session, fixture global package `tests/e2e/fixtures/pi-provider-fixture` (env key `FIXTURE_LLM_KEY` set in harness) | install via `/api/packages`, open Providers, remove it | `/api/models` lists `fixture-llm/*`; From packages shows the row; after removal both gone |

---

## Coverage summary

- Requirements covered: all ADDED/MODIFIED requirements in the 10 deltas (each cited above at least once)
- Scenarios by class: edge 34 · perf 0 · frontend 9 · error 3 · integration 1
- Scenarios by level: L1 37 · L2 0 · L3 9
- Scenarios by disposition: automated 46 · manual-only 1

## New infra needed

- A fixture pi package for I1 at `tests/e2e/fixtures/pi-provider-fixture` (registers `fixture-llm` with key `$FIXTURE_LLM_KEY`) and that variable in the docker test harness env.
