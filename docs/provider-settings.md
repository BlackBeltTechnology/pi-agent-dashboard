# Provider settings (Settings → Providers)

Sign-in pane for API-key providers. Stores pi's `env` next to the key. Host detection fills values.
See change: add-provider-env-config, merge-provider-env-into-advanced.

## Pane

- Add (`ProviderAddDialog`) + row Edit (`AuthRow`) share one pane.
- Dropdown `Sign in with` picks method. Pane shows only that method's inputs.
- No variable names outside Advanced.
- Add dialog → inline collapsed Advanced (`<details data-testid="env-advanced">`).
- Edit dialog → Advanced → Variables pane (row `open-variables`, pane `pane-variables`, title `<provider> - Variables`, Back → main).
- Edit dialog has exactly one Advanced.
- Row order: Endpoint, Models, Variables, Edit as JSON, Add another `<provider>`.
- Package provider Edit: Variables, View as JSON.
- Session-reported (generic) package: Advanced holds Variables only.
- Row meta: `none` / `<N> set` / `check`. `check` = error tone via `PaneLink` `metaTone: "error"` on parse error or variable refusal.
- One `NAME=value` per line. Every api-key Add/Edit where pi passes `env`.
- See change: merge-provider-env-into-advanced.
- Add stays disabled until required inputs complete.
- Secret hint: pi stores value in `auth.json`.
- Region = select. Vertex default `global`.
- Catalogue: `packages/shared/src/provider-env-catalog.ts`. Plain data: methods, fields, `key: required|optional|none`, `envPassthrough`, `check`.
- Catalogue = UX metadata. pi judges whether setup works.

```mermaid
flowchart LR
  D["GET detect"] --> P
  K["GET key-file"] --> P
  P["Settings pane"] --> W
  A["Advanced"] --> W
  W["PUT api-key (patch, lock)"] --> J[("auth.json")]
  W --> V["Vertex key check"]
  J --> C["checkAuth"] --> S["status row"]
```

### Portal-hosted variables editor (merge-provider-env-into-advanced D1)

- `ProviderEnvFields` prop `variablesHost?: { target: HTMLElement | null; onMeta(m: VariablesMeta) }`.
- `VariablesMeta = { active, count, invalid, refused }`.
- With host: no inline `<details>`.
- With host: same `TextAreaField` (`env-advanced-input` / `env-advanced-error`) via `createPortal` into `target`.
- `ProviderEditDialog` keeps `<div data-testid="pane-variables">` always mounted. Hidden unless pane = variables.
- Element reaches state via callback ref (`useState` setter). Plain `useRef` never re-renders → `target` stays null.
- `onMeta` edge-triggered. Last meta kept in ref. New host object per render → no re-report.
- Unmount → reports `{ active:false, count:0, invalid:false, refused:false }`.
- `count` = parsed `set` entries + kept masked lines.
- Blank package lines skipped (not counted). Blank built-in `NAME=` counts.
- Refusal (D3): save response with env refusal naming a variable (`provider_auth.env_*` + `vars.name`) while editor active → dialog switches to Variables pane. Every time. Event-driven, not meta edge.
- Read-only block (D4): Variables stay editable, written via `PUT /api/provider-auth/api-key`. Endpoint / Models / JSON read-only.
- Rejected: lifting state into dialog (duplicates `parseAdvanced` / `storedSecrets` / package pre-listing).
- Rejected: second `ProviderEnvFields` mount (diverging state, two drafts).
- Package Edit note: `providerEnv.package.savedTogetherAdvanced`.
- See change: merge-provider-env-into-advanced (D1, D3, D4).

## Host detection — `GET /api/provider-auth/detect?provider=`

- Module `packages/server/src/auth/provider-host-detect.ts`. Reads host account server runs as.
- Returns names only. Never secrets. Files capped 64 KiB. Unreadable/malformed → not found.
- Tier `operate`. Client re-calls for "check again". No cache, no poll.
- Returns `suggested` method.

| Provider | Reads | Returns |
|---|---|---|
| `google-vertex` | ADC file pi reads: `GOOGLE_APPLICATION_CREDENTIALS`, else `~/.config/gcloud/application_default_credentials.json`. No `CLOUDSDK_CONFIG` (pi ignores). | `adc?: {project?, account?}`. Project = `quota_project_id`, else active gcloud config `core/project`. Account = ADC `client_email` only. Suggests `adc`, else key file. |
| `amazon-bedrock` | `~/.aws/config` (`AWS_CONFIG_FILE`) profiles + `region`; `~/.aws/credentials` (`AWS_SHARED_CREDENTIALS_FILE`) section names only; env `AWS_ACCESS_KEY_ID`, `AWS_CONTAINER_CREDENTIALS_*`, `AWS_WEB_IDENTITY_TOKEN_FILE` | `profiles: {name, region?}[]`, `chain?: environment\|container role\|web identity`. Suggests `profile`, else `chain`, else `bearer`. |

Pane rules:
- gcloud login without project → one Project input.
- No AWS profiles → profile method hidden. No dead end.
- Nothing preselected that cannot work on host.
- Filled project not an input. Override via Advanced.

## Key file — `GET /api/provider-auth/key-file?path=`

- Tier `operate`. Realpath (symlinks resolved) passes browse confinement for non-local requests (shared roots + forbidden subjects).
- Regular file, ≤ 64 KiB, JSON, `type: "service_account"`.
- 200 `{ok:true, project: project_id, account: client_email}`.
- Else `{ok:false, error}`: `key_file_not_found`, `key_file_too_large`, `key_file_not_service_account`, `key_file_outside_roots`, `key_file_unreadable`.
- `private_key` + other fields never leave server.
- Client writes `GOOGLE_CLOUD_PROJECT` in same patch as path.

## Write — `PUT /api/provider-auth/api-key`

Body `{ provider, key?: string|null, env?: { set?: Record<string,string>, remove?: string[] } }`.
`env` = patch. `set` writes. `remove` deletes. Other stored names kept. Merge runs inside `writeCredential` lock.

| Request | Result |
|---|---|
| `key: "v"` | key replaced. `env` kept. |
| `key: null` | key removed. `env` kept. Method switch to key-less method. No entry + no `set` → `nothing_to_save`. |
| `env` patch | applied. key kept. New entry has no `key`. |
| neither / empty patch | 400 `nothing_to_save` |
| `env: {}` and nothing stored | writes bare `{type:"api_key"}`. Bedrock Host login (D3 exception). |
| `key: ""` | 400 `key_empty` |
| name in `set` + `remove` | 400 `env_patch_conflict` |

Key-less methods: `key: "none"` in catalogue (Bedrock Host login, Vertex `adc`/`service-account`). Entry holds `env` only.

Error codes (all `provider_auth.*`, body `{error, code, vars?}`):

| Code | Status | Cause |
|---|---|---|
| `provider_required` | 400 | missing `provider` |
| `nothing_to_save` | 400 | no key, no env change |
| `key_empty` | 400 | `""` or non-string key |
| `env_patch_conflict` | 400 | name in set + remove; `vars.name` |
| `env_name_invalid` | 400 | not `^[A-Za-z_][A-Za-z0-9_]*$`, or `__proto__`/`constructor`/`prototype` |
| `env_name_reserved` | 400 | in `isReservedEnvName` (vault list) unless catalogued/common for provider |
| `env_value_invalid` | 400 | non-string value, malformed `env`/`set` |
| `env_value_too_long` | 400 | name > 128 or value > 8192 UTF-16 units |
| `env_too_many` | 400 | > 64 names after patch |
| `env_key_reference` | 400 | `remove` of `X` while resulting key holds `$X`/`${X}` |
| `credential_type_conflict` | 409 | other credential type stored under same key |

- Required fields enforced by UI, not API. API accepts any shape pi accepts.
- Response carries fresh status row. Never waits for Vertex check.
- Every write calls `notifyBridges()` (`credentials_updated`).
- Name pattern allows lower-case (pi reads lower-case proxy names).

## Status row

- Any stored `type:"api_key"` entry listed, `source:"stored"`, removable. Bare entry included.
- `maskedKey` only with a key. OAuth credential never configures api-key twin.
- Stored id with no catalogue row + no custom endpoint → "stored but unregistered" row.
- `env` projection `{name, value?, secret?}[]`.

Masking:
- catalogue `secret` field → masked.
- uncatalogued name → masked.
- URL with userinfo → masked.
- `file` field (path) → shown.

Readiness `piReady`:
- Source = pi's own verdict. Server runtime `checkAuth(id)` (`getRegistryRuntime()`). Not bridge catalogue.
- Module `packages/server/src/auth/provider-readiness.ts`. 2 s timeout per call. Concurrency 4.
- Cached per `auth.json` stamp. Cleared on every write. Throw/timeout → no `piReady`.
- Reflects server host environment. Docker / remote bridge sessions may differ.
- Provider unknown to server runtime (extension-registered) → no `piReady`.
- `missing` only when `piReady` false. Computed from stored `env` only. Names fields only when pi says not ready.
- `method` explains setup. `keyCheck` from in-memory map.
- Not ready or key check failed → one-line warning text `provider-env-not-ready`. No health pill.

## Vertex key check

- Module `packages/server/src/auth/vertex-key-check.ts`.
- After PUT storing `google-vertex` key: `keyCheck: pending`, respond, then call
  `POST https://aiplatform.googleapis.com/v1/publishers/google/models/<model>:countTokens?key=…`.
- 10 s timeout. `redirect: "manual"`. Key in query only. Never logged. countTokens generates nothing.
- 401/403/timeout/network error → `failed` (+ status, Google message). Else `ok`.
- In-memory map keyed provider + write seq. Later save/DELETE drops entry. Old result never overwrites new. Lost on restart.
- Pane polls status 1 s while pending, max 12 s. Then dialog closes as saved.
- Not a block. Key stays saved.
- Bound-key requirement: unbound key → 401 "API keys are not supported by this API". Needs service-account-bound key.
- Gemini keys belong under Google (Gemini), not Vertex.
- Vertex EU residency needs key file or gcloud login. API key ignores project/location.
- Methods: `api-key`, `adc` (project from gcloud login + location), `service-account` (key file, project from key file, location).

## Storage + conflicts

- `auth.json` = pi's plaintext file, mode 0600. `env` secrets get same protection as keys.
- `credential-at-rest-encryption` does NOT cover `auth.json`.
- Anthropic federation (`ANTHROPIC_WORKSPACE_ID`, `ANTHROPIC_SERVICE_ACCOUNT_ID`, all-required set) vs Claude subscription: one storage key → 409 `credential_type_conflict`. Remove first. `env` on OAuth credentials = non-goal.
- Key-file paths visible to any client reading status. Contents never served.

## Browse additions — `GET /api/browse`

- `files=1`: files after dirs (symlinks to files via `stat`, `isFile:true`).
- `hidden=1`: dot entries.
- `ext=`: server-side extension filter before 200-entry cap. Case-insensitive, leading dot optional. Ignored without `files=1`. Dirs and files cap separately.
- `detect=1` probes directories only.
- Non-local request + `files=1` or `hidden=1`: drop any entry whose realpath is/inside a forbidden subject (`packages/shared/src/forbidden-subjects.ts`). Default listings unchanged.
- File contents never returned.
- `PathPicker` `mode:"file"`, `accept?: string[]` → `ext`, Show hidden, New folder. `PathPickerDialog` verifies file by listing parent.

## Drift test

- `packages/server/src/__tests__/provider-env-catalog.drift.test.ts`.
- Finds pi-ai dir by Node lookup from pi-coding-agent. Reads `dist/**/*.js` as text. Loads `dist/providers/*.js` by file URL.
- Checks: env names by call site vs catalogue; `piLoginOption` vs pi login select ids; `envPassthrough` vs pi `resolve`; secret flags (`KEY`/`SECRET`/`TOKEN`/`PASSWORD` words; `file` fields never secret).
- Fails on pi bump when catalogue stale. Fix catalogue, not test.

## Package sign-in — `POST /api/package-providers/:id/sign-in {method}`

- Source: `package-providers-routes.ts`. `method ∈ {"oauth","api_key"}`.
- Gate: `id ∈ getAppliedPackageProviderIds()`. Excludes built-in, `name_taken`, `command_value`, session ids.
- Gate: `resolveAuthJsonKey(id) === id`. `<oauthId>-api` cannot touch built-in key.
- Gate: `runtime.getProvider(id).auth.oauth|apiKey` has `login` function. Else 400.
- `auth.json` holds other credential type → 409. No cross-type replace.
- Entry carries `storedCredentialType`. UI disables conflicting button, picks Sign out vs Remove key.
- Runs `beginFlow({ provider, loginFlow, packageFlow: { owner, startTimeout: "soft" } })`. Same lifecycle as built-in flows.
- Start answers at first step or after 15 s with flow running. No 504.
- Cancel aborts, finishes record at once (`error: "Cancelled"`), discards later result. Package code keeps its callback port / poll until it settles.
- `authUrl` / `links` must be `http(s)`. Client renders via `classifyUrl` / `SafeLink`.
- Success: cancel check → id still applied by `owner` → non-empty key for `api_key` → locked `writeCredential` (merges stored `env`) → `notifyBridges` + loader refresh.
- Status / input / cancel stay on `/api/provider-auth/flow/*`. Package providers stay out of OAuth registry.
- Audit: `auditLine("provider-auth", "package_signin_start" | "package_signin_write", …)`. Never answers.
- Prompt values (`text`, `secret`, `manual_code`) replaced with `•••` in flow display text. `secret` also scrubbed from URLs.
- See change: settings-fixes-r2 (D14).

## Native providers

- `pi.registerProvider(provider: Provider)` applied. Loader keeps `natives: Map<id, Provider>`. Native wins over config for same id in a group.
- `DesiredPackage.kind: "config" | "native"`. Cross-group first-holder rule (`name_taken`) unchanged.
- Applied via `runtime.registerNativeProvider`, removed via `unregisterProvider`.
- Shape gate: missing `auth`, `getModels` or `streamSimple` → skipped `native_invalid`.
- Native key source: "stored credential" | "resolved by the package" (`runtime.hasConfiguredAuth(id)`) | "none".
- Virtual models stay skipped.
- See change: settings-fixes-r2 (D15).

## Package author guide

Dashboard sign-in buttons per `pi.registerProvider` form:

| Form | Button |
|---|---|
| Config provider with `oauth` | Sign in with <name> |
| Config provider with configured `apiKey` | API key method |
| Native `Provider` with `auth.oauth` | OAuth method |
| Native `Provider` with `auth.apiKey` | API-key method |

- Only methods with a `login` get a button.
- API-key method needs a `login`. No login → no button.
- Prefer native auth for secret fields.
- Form A `onPrompt({ type: "secret" })` works only through pi's untyped spread. Unofficial.
- Localhost-callback logins cannot complete from remote browser.
- Package console output outside secret-scrubbing guarantee.
- Bundled copy of pi AI library unsupported for native providers. `Provider` carries no version, dashboard cannot detect.
- `!command` keys never applied. No sign-in, even with `oauth`.
