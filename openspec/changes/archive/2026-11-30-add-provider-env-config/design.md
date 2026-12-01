# Design

## Context

See proposal.md (Why). The facts the approach rests on, each verified in the source:

- pi stores an api-key credential as `{ type: "api_key", key?, env? }`. `key` and `env` are both optional; every
  `env` value must be a string (`node_modules/@earendil-works/pi-coding-agent/dist/core/auth-storage.js:193-201`).
  Only `key` is resolved (`$NAME` / `${NAME}` / `!command`), against that credential's own `env`
  (`auth-storage.js:223-228`, `dist/core/resolve-config-value.js:100-128`).
- pi itself writes all three shapes. Its api-key logins return `{ key }`, `{ env }`, `{ key, env }` or a bare
  `{ type: "api_key" }`: Bedrock's "Existing AWS credential chain" stores no key and no env
  (`pi-ai/dist/providers/amazon-bedrock.js:51`).
- pi-ai providers ship an api-key **`login`** (interactive prompts) and a **`resolve`** check for `google-vertex`
  (API key / ADC / service account → project, location, key file), `amazon-bedrock` (bearer token / AWS profile /
  credential chain), `cloudflare-workers-ai` and `cloudflare-ai-gateway` (key + account / gateway ID) and
  `anthropic` (`pi-ai/dist/providers/{google-vertex,amazon-bedrock,cloudflare-auth,anthropic}.js`). `resolve`
  decides whether pi can use a stored credential: Vertex's checks that the key file exists and that project and
  location are set (`google-vertex.js:59-85`). The runtime's `checkAuth` runs `resolve` for a stored api-key
  credential (`pi-ai/dist/models.js` `checkProviderAuth`, `auth/resolve.js:14-37`).
- pi-ai reads provider variables along **three** paths, not one: `getProviderEnvValue("NAME", env)` literals
  (`api/*.js`, `utils/node-http-proxy.js`), the API-key map in `env-api-keys.js:78-118` (looked up through a
  variable), and the providers' `resolve` functions, which read `credential.env?.NAME` / `ctx.env(NAME)` directly
  (`providers/cloudflare-auth.js:1-30`).
- Vertex with an API key uses `createClientWithApiKey` and ignores project and location
  (`pi-ai/dist/api/google-vertex.js:39-43`). Vertex refuses an API key not bound to a service account (401
  "API keys are not supported by this API", seen in `server.log`); a bound key works with the key alone.
- A service-account key JSON carries `type`, `project_id`, `client_email`. gcloud keeps the ADC login and the
  active configuration (`core/account`, `core/project`) under `~/.config/gcloud/`. AWS profiles and regions live
  in `~/.aws/config`.
- `packages/server` must not import `@earendil-works/pi-ai` at runtime (`packages/server/src/auth/pi-oauth-types.ts:7`).
  It already reaches pi through the injected `ModelRuntime`: `provider-auth-registry.ts:113-129` maps
  `runtime.getProviders()` entries with `auth.oauth`, and `runtime-provider-catalogue.ts:86` calls `checkAuth`.
- Today's write replaces the whole entry inside `writeCredential`'s lock, which also refuses cross-type writes and
  un-backed-up corrupt bytes (`packages/server/src/auth/provider-auth-storage.ts:292-308`). The route answers 400
  without `key` (`provider-auth-routes.ts:295`) and calls `notifyBridges()` after a write (`:302`). Status counts a
  stored api-key credential only when it has `.key` (`provider-auth-storage.ts:490`); `_buildAuthStatus` is
  documented as pure, with no I/O (`:421-424`).
- `isReservedEnvName` (`packages/shared/src/vault-delivery.ts:79`) is the repo's case-insensitive reserved-name
  rule (exact names plus prefixes such as `LD_`, `DYLD_`, `NODE_`, `PI_`; proxy and CA variables included).
- `GET /api/browse` lists directories only and drops dot entries (`packages/server/src/browse.ts:93`).
  `PathPickerDialog` verifies the chosen path is a directory before `onSelect`
  (`packages/client/src/components/primitives/PathPickerDialog.tsx:21-31`), and the plugin contract promises a
  verified directory (`packages/shared/src/dashboard-plugin/ui-primitives.ts:410-414`).

## Goals / Non-Goals

**Goals:**
- The user chooses; the dashboard fills. Whatever the host already has (gcloud login, AWS profiles, the project in
  a key file) is found and preselected, so most setups need one choice and one click.
- Every variable pi reads for a provider can be set: catalogued ones through the pane, the rest under Advanced.
- The row says whether pi can use the stored setup, as pi's own runtime decides it.
- A Vertex key Google refuses is reported on save, not at the first failed model turn.
- A saved `env` survives every later UI save. Saves from two tabs that touch different variables do not lose
  either change.
- A secret value never leaves the server after it is written.

**Non-Goals:**
- Generating content to test a setup (the Vertex check counts tokens only; `provider-connection-test` unchanged).
- Running pi's interactive api-key logins in the dashboard (dropped after mock review: the pane plus host
  detection covers the same methods with fewer steps).
- Uploading a key file's contents. The file must already exist on the dashboard host.
- `env` on OAuth credentials, custom endpoints (`providers.json`), or pi's process environment.

## Decisions

### D1 — One pane, host-filled, one write path

```mermaid
flowchart LR
  D["GET detect<br/>(gcloud, AWS)"] --> P
  K["GET key-file<br/>(project, account)"] --> P
  P["Settings pane<br/>(Add + Edit)"] --> W
  A["Advanced<br/>NAME=value"] --> W
  W["PUT /api/provider-auth/api-key<br/>merge under writeCredential lock"] --> J[("auth.json")]
  W --> V["Vertex key check<br/>(countTokens)"]
  J --> C["server runtime checkAuth<br/>(pi resolve)"] --> S["status row: piReady + missing + warnings"]
```

- **Pane** (D2, D10): method dropdown, only the method's inputs, values from D6/D7, region dropdown.
- **Advanced**: one text area on every api-key Add pane and row Edit where pi passes `env`.

### D2 — Shared catalogue, guarded against drift

`packages/shared/src/provider-env-catalog.ts` holds plain data: per provider, sign-in methods (`id`, label key,
`key: "required" | "optional" | "none"`, `piLoginOption?` = the matching option id of pi's login select,
`envPassthrough: boolean` = whether pi applies the credential's `env` on this method, `check?: { kind:
"vertex-count-tokens"; model }`) and fields (`name`,
label key, `kind: "text" | "secret" | "file" | "select" | "flag"`, `required?`, `oneOfGroup?`, `options?` +
`default?` for `select`, `source?: "keyFile" | "adc" | "awsProfile"` for a value the pane fills instead of asking). An
all-or-nothing set (Anthropic federation) is a method whose fields are all `required`. Vertex has three methods,
mirroring pi's login: `api-key`, `adc` (project from the gcloud login + location), `service-account` (key file;
project from the key file; location). Location is a `select`, default `global`. Anthropic federation lists
`ANTHROPIC_WORKSPACE_ID` and `ANTHROPIC_SERVICE_ACCOUNT_ID` as optional fields (`api/anthropic-messages.js:379-390`).
`COMMON_ENV_FIELDS` = `PI_CACHE_RETENTION`, `HTTP_PROXY`, `HTTPS_PROXY`, `NO_PROXY`. The catalogue is UX metadata;
pi stays the judge of whether a setup works (D5).

The drift test lives in `packages/server/src/__tests__/` (the server already depends on pi-coding-agent; the
"never import pi-ai" rule is about runtime code, and this test only loads pi-ai). pi-ai's `exports` map is
import-only and does not export `env-api-keys.js` (`node_modules/@earendil-works/pi-ai/package.json`), so the test
does not use package specifiers: it finds the pi-ai directory by Node's lookup walk from pi-coding-agent's package
directory (the copy pi resolves; hoisted today), **reads `dist/**/*.js` as text** for item 1, and loads
`dist/providers/*.js` by file URL with dynamic `import()` for items 2–3. It checks:
1. **Names, by call site, not by every literal.** It collects the arguments of `getProviderEnvValue("…")`, the
   values of the `env-api-keys.js` map and its `*_ENV` exports, the arguments of `ctx.env("…")` /
   `env("…")` and `credential?.env?.NAME` reads in `providers/*.js`, and the protocol-derived proxy names (it
   asserts that `utils/node-http-proxy.js` still builds `<protocol>_proxy` and reads `no_proxy`). It fails on a
   collected name that is not catalogued or excluded (commented list: OAuth-only `PI_OAUTH_CALLBACK_HOST`,
   `KIMI_*`), and on a catalogued name that pi no longer has.
2. **Methods.** For each catalogued provider with a pi `login`, it runs `login` with a recording interaction and
   records the option ids of the first `select` prompt (or "single method" when the first prompt is not a
   select), then aborts. `piLoginOption`s must match, and every pi option must be mapped or excluded.
3. **Pass-through.** For each method it calls pi's `resolve` with a fake context whose `env()` returns nothing
   and whose `fileExists()` returns true (so no ambient AWS/GCP variable picks the branch), a credential shaped
   for that method, and a marker variable in `env`. It then checks whether the returned `env` carries the marker and
   compares the result with `envPassthrough`.
4. **Secrets.** Every field whose name has `KEY`, `SECRET`, `TOKEN` or `PASSWORD` as an underscore-separated
   word (`AWS_BEARER_TOKEN_BEDROCK` included), and every API-key variable, is `secret`; `file` fields are exempt
   and never `secret`.

### D3 — Write contract: `PUT /api/provider-auth/api-key { provider, key?, env? }`

`env` is a **patch**, `{ set?: Record<string, string>, remove?: string[] }`. Names in `set` are written, names in
`remove` are deleted, and every other stored name is kept. Two tabs that change different variables therefore
both persist (last writer wins only for the same name), and the client never resends a secret it was never given.

| Request | Result |
|---|---|
| `key: "<value>"` | key replaced; stored `env` kept |
| `key: null` | stored key removed; stored `env` kept (method switch to a key-less method); no stored entry and no `set` → `nothing_to_save` |
| `env` patch | applied; stored key kept; a new entry is written with no `key` field |
| neither, or an empty patch | 400 `provider_auth.nothing_to_save` — except an `env` object with nothing in it when NO entry is stored: writes a bare `{ type: "api_key" }` (Bedrock Host login; decided during ship-it) |
| `key: ""` | 400 `provider_auth.key_empty` |
| a name in both `set` and `remove` | 400 `provider_auth.env_patch_conflict` |

- *Rejected alternatives:* a whole-map replace with `null` meaning "keep" (loses other tabs' additions and needs
  a check-then-write race); an etag (heavier for the same benefit).
- The merge runs as a transform inside the **same** lock body as `writeCredential`. One helper keeps the
  corrupt-bytes refusal, quarantine and the cross-type refusal (still **409** `credential_type_conflict`) for both
  paths.
- `provider_auth.env_key_reference` (400) is raised under the lock when `remove` names `X` and the key the entry
  would hold after the request (new key, none after `key: null`, else stored) contains `$X` or `${X}`. `remove` of
  an unstored name is a no-op. Removing the last key and the last variable leaves a bare entry, the shape pi
  itself writes for Bedrock's credential chain; Remove deletes it. This is a conservative textual check: pi's value grammar
  (`resolve-config-value.js`, not exported) is not re-implemented, and a false refusal costs one extra edit.
- The response carries the provider's freshly built status row (D5), so the UI shows readiness without waiting
  for a bridge re-push. It never waits for the Vertex key check (D8).
- `notifyBridges()` runs after every successful write, `env`-only writes included.

### D4 — Validation (stateless, in the route; the client mirrors it)

- Name: `^[A-Za-z_][A-Za-z0-9_]*$`, not `__proto__` / `constructor` / `prototype`, else
  `provider_auth.env_name_invalid`. The patch is applied onto a null-prototype object.
- Value: a string (pi rejects the whole `auth.json` on any non-string `env` value,
  `auth-storage.js:193-201`), else `provider_auth.env_value_invalid`.
- Reserved names: the **set** from `isReservedEnvName` (`vault-delivery.ts:79`, case-insensitive) is reused, and
  refused with `provider_auth.env_name_reserved`. A name the catalogue lists for that provider, or a common
  variable, is allowed regardless (case-insensitive), because pi reads `PI_CACHE_RETENTION` and proxy names per
  provider. The name *pattern* intentionally differs from the vault's upper-case pattern, because pi reads
  lower-case proxy names. So `isDeliverableEnvName` is not reused.
- Limits: ≤ 64 names after the patch (`env_too_many`); name ≤ 128, value ≤ 8192 UTF-16 code units
  (`env_value_too_long`, `vars.name`).
- Required fields are enforced by the UI, not the API. The API accepts any shape pi accepts.

### D5 — Status and readiness

- **Stored:** any stored `type: "api_key"` credential, including a bare one. It is listed with `source: "stored"`
  and is removable. `maskedKey` appears only with a key. A stored api-key id with no catalogue row and no custom
  endpoint gets a row from a new "stored but unregistered" loop, mirroring the existing OAuth one
  (`provider-auth-storage.ts:457-464`). Custom endpoints stay with their own section. The modified "Credential
  status API" restricts stored evidence to `type: "api_key"`, so an OAuth credential still never configures an
  api-key twin.
- **`piReady`:** computed by the server's own pi runtime (`getRegistryRuntime()`, the source
  `runtime-provider-catalogue.ts:86` already uses) via `checkAuth(id)` for each stored api-key row, `id` mapped
  from the row's `-api` twin to the auth.json key with `resolveAuthJsonKey` (`provider-auth-storage.ts:594-601`).
  Each call has a 2 s timeout; calls run with a concurrency of 4; results are cached per auth.json mtime and
  cleared by every write. A throw or timeout → no `piReady`. It runs
  when the status is requested (cache miss) and after every write. This adds filesystem I/O to the status
  endpoint (pi's `fileExists`); `_buildAuthStatus` stays pure and receives `readiness` and `keyChecks` maps. It is **not** taken from the bridge catalogue, whose
  `configured` comes from the registry's existence-based `getProviderAuthStatus`
  (`model-runtime.js:448-456`, `provider-auth-bridge` "Provider catalogue payload shape") and would report any
  stored entry as ready. `_buildAuthStatus` stays pure: it receives a `readiness` map computed beforehand. A
  provider the server runtime does not know (an extension-registered one) has no `piReady`.
- `checkAuth` may consult the filesystem through pi's `resolve` (Vertex `fileExists`). Credential writes and
  status reads of a stored setup sit behind the `operate` tier (`route-tiers.ts:290,615`), so only an operator can
  steer that check. Accepted; see Risks.
- **`env` projection:** `{ name, value?, secret? }[]`. Values are masked for catalogue `secret` fields, unknown
  names, and URLs carrying userinfo. `file` values (paths) are shown.
- **`method`** and, only when `piReady` is false, **`missing`** explain the gap; `missing` is computed from
  stored `env` only, while pi also reads the server's environment, so it names fields only when pi says not
  ready. **`keyCheck`** comes from D8's in-memory map.
- The row shows a one-line warning **text** (`provider-env-not-ready`) when `piReady` is false or the key check
  failed. No pill: `provider-connection-test` forbids a health pill on credential rows
  (`openspec/specs/provider-connection-test/spec.md:189-192`), and this stays clear of it.

### D6 — Host detection: `GET /api/provider-auth/detect?provider=`

Server reads the host account it runs as; returns findings + `suggested` method. Never secrets.

| Provider | Reads | Returns |
|---|---|---|
| `google-vertex` | The ADC file **pi reads** (`providers/google-vertex.js:4,69`): process `GOOGLE_APPLICATION_CREDENTIALS`, else `~/.config/gcloud/application_default_credentials.json` (no `CLOUDSDK_CONFIG`: pi ignores it). Project: ADC `quota_project_id`, else the active gcloud configuration (`CLOUDSDK_ACTIVE_CONFIG_NAME`, else `~/.config/gcloud/active_config`, else `default`) `core/project`. Account: ADC `client_email` only (an `authorized_user` ADC file names none; `core/account` is the CLI login, possibly another identity, so it is not shown) | `adc?: { project?, account? }`; suggests `adc` when found, else key file |
| `amazon-bedrock` | `~/.aws/config` (`$AWS_CONFIG_FILE`): `[profile x]` → `x`, `[default]` → `default`, + `region`; `~/.aws/credentials` (`$AWS_SHARED_CREDENTIALS_FILE`) **section names only** (no region); presence of `AWS_ACCESS_KEY_ID`, `AWS_CONTAINER_CREDENTIALS_*`, `AWS_WEB_IDENTITY_TOKEN_FILE` | `profiles: { name, region? }[]`, `chain?: "environment" | "container role" | "web identity"`; suggests `profile` when any profile, else `chain` when present, else `bearer` (API key) |

- Files parsed with size caps (64 KiB); unreadable / malformed → not found. INI parsing is local, no new dependency.
- New module `packages/server/src/auth/provider-host-detect.ts`, pure parsers + one I/O wrapper; same guard
  and `operate` tier as the credential write (`route-tiers.ts`).
- Check again = the client re-calls the endpoint. No polling, no cache.
- A filled value (project) is not an input; the user overrides it by writing the variable under Advanced.
- Easiest-UI rules (picked in mock review): gcloud login without a project → one Project input; no AWS profiles →
  the AWS-profile method is hidden, never a dead end; nothing is ever preselected that cannot work on this host.

### D7 — Key-file inspection: `GET /api/provider-auth/key-file?path=`

- Real path (symlinks resolved) passes the browse confinement for the request (non-local → shared roots,
  forbidden subjects). Regular file, ≤ 64 KiB, JSON, `type: "service_account"`. Route-tier entry at the
  credential-write tier (`operate`), like `detect`.
- Returns `{ ok: true, project: project_id, account: client_email }`, else `{ ok: false, error }`
  (`key_file_not_found | key_file_too_large | key_file_not_service_account | key_file_outside_roots |
  key_file_unreadable` — directory, special file, `EACCES`).
- `private_key` and every other field never leave the server. The client writes `GOOGLE_CLOUD_PROJECT` from the
  answer in the same `env` patch as the path (D3), so pi gets both.

### D8 — Vertex key check after a save (background)

- Fact (verified 2026-11-30 with a bound and an invalid key): `POST https://aiplatform.googleapis.com/v1/publishers/google/models/<model>:countTokens?key=…`
  returns 200 for a service-account-bound key and 401 "API keys are not supported by this API" for an unbound
  one; a model the project cannot use answers 404 after the key was accepted. countTokens generates nothing.
- Follows the existing probe convention: the save response never waits on the probe
  (`openspec/specs/provider-connection-test/spec.md:153`). After a successful `PUT` storing a `google-vertex`
  key, the server sets `keyCheck: pending`, answers, then calls countTokens for the catalogue's
  `check.model` (10 s timeout, `redirect: "manual"`, key in the query only, never logged).
- Verdict: 401 / 403 / timeout / network error → `failed` (+ status, Google's message); anything else → `ok`.
- In-memory map keyed by provider + a write sequence number: a later save or a DELETE drops the entry; an older
  result never overwrites a newer one. Lost on restart (stated in the spec).
- The pane re-reads status every 1 s while `keyCheck` is pending (max 12 s). Still pending at 12 s → the dialog
  closes as saved; the row shows the result when it lands. No perf test (decided); the 2 s per-check timeout
  (D5) bounds the status call.
- Not a block: the key stays saved (network may be down; the user may fix IAM later).

### D9 — Browse: files and hidden entries, opt-in; file verification

- `GET /api/browse` gains `files=1` (files after directories, symlinks to files included via `stat`, `isFile:
  true`), `hidden=1`, and `ext=` (server-side extension filter applied before the 200-entry cap). `detect=1`
  probes directories only. Sorting and tiers apply per group, directories first.
- For a request that is not locally trusted **and** carrying `files=1` or `hidden=1`, no listing includes an entry
  whose realpath is or lies inside a location of the shared forbidden-subjects constant (resolved once per
  listing; the module canonicalises with `realpathSync`, `forbidden-subjects.ts:180-199`). Default listings are
  untouched, so existing callers see no change. `ext` is case-insensitive, leading dot optional, ignored without
  `files=1`; with `files=1` directories and files each get their own 200-entry cap. Constant:
  `packages/shared/src/forbidden-subjects.ts` (the one `path-anchor-grants` mandates for every
  consumer). No fourth list is created. Confinement of *which* roots can be browsed is unchanged, and file contents
  are never returned.
- `PathPicker` gains `mode: "file"` (single-select only), `accept?: string[]` (sent as `ext`, toggle on by
  default), a Show hidden toggle, and New folder (descends; confirming still needs a file). It opens at the
  directory of the field's value, else home.
- `PathPickerDialog` in file mode verifies the choice by listing the parent with `files=1` and commits the matched
  entry's path. `UiPathPickerDialogProps` gains `mode` / `accept`; its contract comment becomes "a verified
  directory, or in file mode a verified file".

### D10 — UI composition

Shipped components only, inside `ProviderAddDialog`'s `PaneShell` (Back, Add provider) and `AuthRow` Edit:
`SelectField` (method, region, profile), `TextField` (key file with Browse → `PathPickerDialog` file mode; API key),
key-file project/account in the field hint and its reason in the field error, `SettingsFacts` (gcloud login found),
`SettingsNotice` + `SettingsCopyButton` (login missing; key check failed), `<details>` + `TextAreaField` (Advanced).
No variable names in the pane; Add stays disabled until complete. Approved mock:
`mockups/2026-11-30-provider-env-config/`; rules: `mockups/ui-plan.md`.

## Risks / Trade-offs

- [`auth.json` is pi's plaintext file (mode 0600)] → `env` secrets get exactly the protection API keys already
  get. `credential-at-rest-encryption` does **not** cover `auth.json`. The UI hint for secret fields says pi
  stores them in `auth.json`, and env-var references remain available for the key.
- [An operator can probe file existence through pi's readiness check] → accepted. Credential writes are
  `operate`-tier, and the same operator can already set a proxy for all of a provider's traffic.
- [Per-provider proxy variables can route that provider's traffic anywhere] → accepted for the same reason. A URL
  carrying userinfo is masked.
- [Anthropic federation cannot coexist with a Claude subscription login: one storage key] → existing cross-type
  refusal (409); the form names the remove-first path. `env` on OAuth credentials stays a non-goal.
- [Key-file paths are shown to every client that can read status] → accepted. A path is configuration, not a
  secret, and the file's contents are never served.
- [Unknown variables are always masked] → accepted. Replace and Remove are available.
- [Reserved-name rule coupled to the vault's] → D4 reuses `isReservedEnvName` with a catalogue exception, not
  the vault's upper-case name pattern; an edit to `RESERVED_EXACT` / `RESERVED_PREFIXES` changes credential-env
  validation too. Intended: one reserved list.
- [`piReady` reflects the server host's environment] → sessions in docker or on remote bridges may differ;
  stated in the spec. Status gains bounded I/O (D5 timeout, concurrency, cache).
- [Detection reads host files and returns account emails, profile names and project IDs] → names only, never
  secrets or contents; `operate` tier, same as the credential write. The AWS credentials file contributes section
  names only.
- [Key-file inspection reads a user-named file] → browse confinement for remote requests, 64 KiB cap, only
  `project_id` / `client_email` returned.
- [The key check sends the key to Google] → it is Google's own key, sent to the fixed Google host only, no
  redirects; a failed check never blocks the save.
- [Audit (task 2.9): an invalid Vertex key answered with HTTP 400 `API_KEY_INVALID` (or a 3xx/5xx/429) counts as
  `ok`] → accepted as specified: only 401/403/timeout/network fail, so a transient or project-side answer never
  flags a good key. Follow-up candidate: fail on a 400 whose body reason is `API_KEY_*`.
- [Audit: readiness cache stamp taken after the auth.json read; concurrent cold status requests each probe; a timed-out
  probe's "unknown" stays cached until the next write] → accepted (bounded: 2 s, concurrency 4; any dashboard write
  invalidates). `checkAuth` never runs `!command` keys: pi's credential store returns command values unresolved.
- [Audit: a catalogued non-secret field holding a token in a URL query string would be shown] → accepted; no such field
  is catalogued (only userinfo URLs are masked).
- [The drift test executes pi's `login` and `resolve` with recording fakes] → it aborts at the first prompt and
  writes nothing. A pi refactor fails it loudly rather than letting it pass silently.

## Migration Plan

None. Stored entries are read as they are. An older client sending `{ provider, key }` gets today's behaviour
plus a kept `env`. Rollback: revert. Entries written key-less stay valid for pi.
