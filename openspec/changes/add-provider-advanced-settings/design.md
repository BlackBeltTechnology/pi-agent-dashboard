# Design

## Context

See proposal.md - Why. Current state the approach depends on:

- **Editing is inline and API-key only.** `AuthRow` renders Edit only for `kind === "api-key"`
  (`packages/client/src/components/settings/ProviderAuthSection.tsx:1130`) and edits in the row with
  `ProviderEnvFields` (`ProviderAuthSection.tsx:1164`). Subscription rows get Sign out only
  (`ProviderAuthSection.tsx:1115`).
- **Dialog navigation already exists.** The Add-provider dialog swaps panes inside one `sm` `Dialog` via the
  file-private `PaneShell` (title + footer Back) (`packages/client/src/components/settings/ProviderAddDialog.tsx:232`).
- **pi reads provider customisation from `<agentDir>/models.json`** (pi docs `models-configuration.md:16-24`;
  `agentDir` honours `PI_CODING_AGENT_DIR`, as the server already resolves in
  `packages/server/src/auth/provider-auth-registry.ts:71`). pi accepts `//` comments, trailing commas and a BOM
  (`pi-coding-agent/dist/core/model-config.js:139`) and **drops every provider** when the file fails its schema
  (`model-config.js:144-149`).
- **pi has two rejection layers.** The schema check (`model-config.js:143-149`), then the composer, which throws
  per provider for schema-valid blocks: a block with none of `baseUrl`/`headers`/`compat`/`modelOverrides`/`models`
  (`provider-composer.js:158-165`, e.g. `{ api }`, `{ models: [] }`, `{ modelOverrides: {} }`) and an added model
  with no `baseUrl` anywhere (`provider-composer.js:88-90, 139-141`). pi then falls back to the bare built-in and
  the whole customisation is silently lost (`model-runtime.js:166-173`).
- **pi applies a block in two places.** `baseUrl`, `compat`, `modelOverrides` and `models[]` go onto model objects
  (`provider-composer.js:167-185, 356-369`); `headers`, `authHeader` and `apiKey` are applied while resolving auth
  (`composeApiKeyAuth` / `composeOAuthAuth`, `provider-composer.js:244-327`). A stored credential beats a
  configured `apiKey` (`:286-299`). A provider `baseUrl` replaces a built-in model's except for Radius; a `models[]`
  definition's own `baseUrl` wins.
- **Extension providers** (`pi.registerProvider`) accept `baseUrl`, `headers`, `authHeader`, `apiKey`, `api`,
  `models`, `oauth` but **no `compat` and no `modelOverrides`** (`provider-composer.d.ts:50-63`); `models` replaces
  the list (`provider-composer.js:194`); a model definition's `baseUrl` wins over the config's (`:139`).
- **The server's model stack** (`packages/server/src/model-proxy/`): one pi `ModelRuntime` built with
  `modelsPath: null`, no network (`server-model-runtime.ts:98-116`). `InternalRegistry.getAllModels()` copies
  built-in models, outer-joins discovered and native `models.json` entries for custom providers, dedups
  built-in-first, and projects non-built-in providers into the runtime with `registerProvider`
  (`internal-registry.ts:244-424`). `/api/models` and the proxy answer from it; the HTTP call is
  `runtime.streamSimple` with the dashboard's model object. The registry reads `models.json` with bare
  `JSON.parse` from a hard-coded `homedir()` path (`registry-singleton.ts:30,49`) and skips blocks without
  `models[]` (`packages/shared/src/models-json-reader.ts:81-82`).
- **Bridge reload compares only `baseUrl`/`apiKey`/`api`** (`packages/extension/src/provider-register.ts:467-473`;
  snapshot `:893-897`), so other entry changes do not re-register.
- **`PUT /api/providers` rebuilds every entry as `{baseUrl, apiKey, api}`** (`provider-routes.ts:373-379`);
  `PATCH /api/providers/:name` builds the entry from scratch too (`provider-routes.ts:470-475`). Both are
  `operate` tier (`packages/shared/src/route-tiers.ts:349,619`); `GET /api/providers` is `observe` (`:294`).
- **pi's Vertex key client sends no project/location** (pi-ai `dist/api/google-vertex.js:276`) but honours
  `model.baseUrl` (`google-vertex.js:288-292`). A user-reported call with the same key to
  `.../v1/projects/<p>/locations/global/publishers/google/models/gemini-4-hydrogen` returned 200 (re-verified in
  task 0.1).
- **The shipped Vertex key check** posts `countTokens` to the project-less host and treats everything except
  401/403/timeout/network as ok (`packages/server/src/auth/vertex-key-check.ts:74, 97-103`), so the original 404
  passes it.
- **Task 0.1 re-verification: skipped.** No Vertex API key is available to the implementation run; the user
  report above (global form 200, project-less route 404 from `europe-west1`) stays the premise. The live check is
  the manual row M01 (task 0.2).

## Goals / Non-Goals

**Goals:** one dialog edits every provider kind; every pi provider field is reachable (common ones as fields,
the rest as JSON); pi sessions and the server's model calls apply the same block; no dashboard write can make pi
reject or silently drop a block.

**Non-Goals:** rewriting a `models.json` that contains comments; per-project overrides; copies of OAuth or
multi-field sign-ins; server-side execution of `!command`; editing Endpoint/Models of providers whose models are
set by an extension (e.g. Google OAuth's `modifyModels`); `$NAME` resolving identically on server and sessions
(server env vs session env, see D4).

## Decisions

### D1. Panes inside the existing provider dialog
Edit opens `ProviderAddDialog` in an edit mode. `PaneShell` is extracted to its own module and reused. Main pane =
today's per-kind content (sign-in facts with Sign in again through the section-owned flow / `ProviderEnvFields` /
custom-endpoint fields with Test). **Advanced** (collapsed) = three rows: Endpoint, Models (→ one model), Edit as
JSON; plus **Add another \<name\>** when D7 offers it. Titles `<provider> - <pane>`, Back one level. Pane edits
accumulate in one draft of the whole block; Save writes once and is disabled until the draft or a main-pane field
changed. *Alternative:* a settings sub-route page; rejected in mock review.

### D2. Stores, by owner
| Provider | Block lives in | Routes |
|---|---|---|
| pi built-in, or defined only in `models.json` | `models.json` `providers.<id>` | `GET`/`PUT /api/provider-overrides/:provider` |
| custom endpoint, copy | `providers.json#providers.<id>.block` | `GET`/`PATCH /api/providers/:name` |
`PUT /api/provider-overrides/:provider` refuses an id that is a `providers.json` entry (409
`owned_by_providers_json`) and an id that is neither a known runtime provider nor an existing `models.json` block
(404). Providers whose models an extension sets get Endpoint/Models/JSON read-only. Detection: the bridge knows which
providers another extension registered with `models`/`modifyModels` and reports `modelsSetByExtension: true` on that
provider's `providers_list` catalogue entry; the server reads the flag from the catalogue cache. GET answers
`writable:false, reason:"provider_overrides.set_by_extension"`; PUT answers 409 `provider_overrides.set_by_extension`.
Every `reason` is a `provider_overrides.<code>` string, like the siblings.

### D3. The `models.json` writer
`PUT /api/provider-overrides/:provider` on `<agentDir>/models.json`: lock, read, replace one key under
`providers`, write a tmp file next to the realpath, validate, rename (symlink and mode kept, new file `0600`), the
pattern of `writeCredential` (`packages/server/src/auth/provider-auth-storage.ts:300`).
- **Normalise.** Empty `headers`, `modelOverrides`, `models`, `compat` objects/arrays and empty per-model override
  objects are removed; a block left with no fields is deleted (key removed) rather than written empty.
- **Validate = pi's two layers.** (1) pi's own `ModelConfig.load(<tmp path>)` imported from the installed package
  by resolved file path (`<pi>/dist/core/model-config.js`; the `exports` map exposes only `.`), so the message is
  pi's. (2) The composer rules from Context, checked by a small dashboard function with a parity test that runs
  pi's composer on the same fixtures. Import failure → fail closed (`validator_missing`); a test pins the path.
- **Refusals before writing:** `unreadable` (pi can't parse, incl. `/* */` comments, which pi does not accept);
  `has_comments` (a `//` comment token outside strings, found by a JSON-aware scanner; rewriting would drop it);
  `legacy_shape` (no `providers` object); `invalid_before` (the file already fails pi's check). Trailing commas and
  a BOM are not comments: the rewrite drops them; values are preserved, formatting is not (documented).
- **Revision.** GET returns a hash of the stored block; PUT re-checks it under the lock before the rename.
  Residual window: an unlocked hand edit between check and rename is lost; documented.
- **Value classes** follow pi's resolver (`resolve-config-value.js:19-70`): a value starting with `!` is a command;
  a value containing an unescaped `$NAME` or `${NAME}` is a reference (`$$`, `$!` are escapes); anything else is a
  literal. Literal `apiKey` and header values at any depth, `baseUrl` userinfo and `baseUrl` query-parameter values
  are masked with `ENV_MASK_MARKER` (`ProviderEnvFields.tsx:33`). Restore keys: provider header by
  case-insensitive name; model header by (model id, name); `modelOverrides` header by (model id, name); userinfo
  and query values by (path, part/param). An orphan marker is refused. References and commands are shown as text
  (they name a source, not a secret). A new or changed command from the browser is refused (`command_refused`); an
  unchanged one is kept. Userinfo is refused only when new or changed.
- **Loop guard.** The custom-provider self-pointing check runs on every `baseUrl` in the block; refusal reuses
  400 `RECURSIVE_PROXY` (`provider-routes.ts`).
- **Pre-pi refusals** (each writes nothing): raw request body > 256 KiB (262144 bytes, counted before parsing) →
  413 `too_large`; 400 `prototype_key`, `duplicate_model_id`, `orphan_mask`, `userinfo_refused`; validator import
  failure → 503 `validator_missing`. All under `provider_overrides.`; the `PATCH /api/providers/:name` block path
  uses the same codes under `providers.`.
- **Lock and failed writes.** Lock = `packages/server/src/auth/locked-json-file.ts` (`LOCK_OPTIONS`, `ELOCKED`-only
  2 s retry). `ModelConfig.load` is async and `withLockedJsonFile`'s `fn` is sync-only, so the writer holds the lock
  via the exported `acquireLock(path, 2000, …)` and releases it in `finally`. Lock still held after 2 s → 503
  `provider_overrides.locked`. tmp write/rename I/O error → 500 `provider_overrides.write_failed`, tmp file
  deleted, `models.json` byte-identical.
- **After write.** `refreshModelRegistry()` (which now re-reads blocks, D4) and `credentials_updated` without
  `refreshProviders`; sessions run `ModelRegistry.refresh()`, which reloads `models.json`
  (`pi-coding-agent/dist/core/model-registry.js:11`).

### D4. Server applies blocks the hybrid way (option C)
The runtime stays `modelsPath: null` (letting pi read the file was rejected: boot-order-dependent, an invalid file
silently drops every provider, `!command` would run in the server, refresh does not re-read the file). Instead the
shared reader parses as pi does (BOM, comments, trailing commas; path from `agentDir`) and returns every provider
block. On every registry refresh:
1. **Auth-side fields → pi.** For each built-in with a block, `runtime.registerProvider(id, { baseUrl, headers,
   authHeader, apiKey })` (values through `literalConfigValue`, `internal-registry.ts:86-89`; `$NAME` from server
   env); pi's own composer applies them in `getAuth` on the proxy and plugin paths, OAuth preserved. A provider
   whose block was removed is unregistered back to the bare built-in. Built-in projections are tracked apart from
   custom ones (`internal-registry.ts:402` skips built-ins today).
2. **Model-side fields → dashboard.** `getAllModels()` step 1 applies the block's `baseUrl`, `compat`,
   `modelOverrides` and `models[]` to the built-in model copies in pi's order (a block's `models[]` entry replaces
   the same id; overrides last). This feeds `/api/models` and the object passed to `streamSimple`.
3. **Commands.** A block with a `!command` value is applied without that value; the affected credential falls back
   to the stored one; models needing it are excluded from server calls with reason `command_value`.
4. **Errors.** A block failing D3's two checks is skipped (bare built-in) with a registry error, as pi does.
`GET /api/models` keeps excluding credentials and also excludes `headers`. The Radius override
(`packages/server/src/auth/radius-override.ts:86-96`) keeps precedence. Parity test: for fixture files, the
server's effective model + resolved auth headers equal pi's `ModelConfig` + composer output.
*Alternative B* (dashboard re-applies all fields): `authHeader` misses the plugin path (`server.ts:4897`) and
`apiKey` never applies (`registry-singleton.ts:157`); rejected.

### D5. Vertex key → `baseUrl`
The catalogue's API-key method gains endpoint-targeting `Project`/`Region` fields (no variable name, never in
`env`; excluded from the pi-login drift check). Region = `global` + the region list pinned in
`packages/shared/src/vertex-regions.ts` (source: Google's Vertex generative-AI locations page, URL in the file)
+ **Other** (text, `^[a-z]+-[a-z]+[0-9]+$`); disabled until Project is set; no `us`/`eu` multi-regions. Project must
match `^[a-z][a-z0-9-]{4,28}[a-z0-9]$` (Google project-id rule); otherwise inline error, Save disabled, no URL built. Forms:
`global` → `https://aiplatform.googleapis.com/v1/projects/<p>/locations/global`, else
`https://<r>-aiplatform.googleapis.com/v1/projects/<p>/locations/<r>`; either parses back; any other `baseUrl`
disables the fields ("Endpoint URL set under Advanced").
- **Target store.** Built-in Vertex → provider-override write; a Vertex copy → its `block.baseUrl` through
  `PATCH /api/providers/:name` (one write, no ordering problem).
- **Built-in save order.** `baseUrl` write first, then the credential. Refused `baseUrl` write (e.g.
  `has_comments`) → nothing written; the dialog shows pi's/our reason and offers **Save key without region**.
  Refused credential → restore the previous `baseUrl` (second PUT with the new revision). If the restore fails,
  the save reports both failures and shows the URL now in effect with an **Open Endpoint** action; sibling
  sessions may briefly see the region without the new key (accepted).
- **Method switch / key removal.** Switching away from API key, or removing the key, removes a Vertex-form
  `baseUrl` in the same save (key-file/ADC also apply `model.baseUrl`, `google-vertex.js:289-295`). If that removal
  is refused, the save is refused with "remove the endpoint by hand" and the reason.
- **Key check.** Runs only when the effective `baseUrl` is empty or Vertex-form (`aiplatform.googleapis.com` /
  `<r>-aiplatform.googleapis.com`), posting `countTokens` under that `baseUrl`; any other host → state
  `not_checked` (the key is never sent to a custom host). 401/403 → failed; 404 → failed ("model or region not
  available", Google's message verbatim); timeout/network → failed; else ok.

### D6. Bridge registration of `providers.json` entries
- **Snapshot.** `lastRegistered` and `entriesEqual` compare `baseUrl`, `apiKey`, `api`, a hash of `block`,
  `copyOf`, and for copies a fingerprint of the base (resolved key hash + base block hash + base model ids). Every
  copy is re-registered on `credentials_updated` and `ModelRegistry.refresh()`.
- **Custom endpoint.** Entry `baseUrl`/`apiKey`/`api` stay the main-pane fields; `block` may not hold those three
  (`block_field_owned_by_entry`). `block.headers`/`authHeader` go into `registerProvider`; `block.compat` and
  `block.modelOverrides` are merged into each discovered model definition by the bridge; `block.models[]` entries
  are added/replace by id.
- **Copy.** Skips discovery. Models = the base's effective models from the session `ModelRegistry`, each with
  `baseUrl` and `headers` stripped, so the copy's config applies. Config = the base's `models.json` block provider
  fields (`baseUrl`, `headers`, `authHeader`) overlaid by the copy's `block`; `compat`/`modelOverrides` merged into
  each model as above. Key: the copy's own `apiKey`, else `ModelRegistry.getApiKeyForProvider(base)`
  (`pi-coding-agent/dist/core/model-registry.js:105`; pi resolves `$NAME`/commands there — re-checked in task 3.2).
  `name` is set at registration so `getProviderDisplayName` shows it.

### D7. Copies
Offered as **Add another \<name\>** for built-ins whose sign-in is an API key and nothing else (incl. a key
command). Id `<base>-<slug(name)>` (empty slug refused); on create only, collision with any registry id refused;
`copyOf` immutable. Server: registered like a custom provider (non-built-in projection) with the base's effective
models (D4) stripped of `baseUrl`/`headers`, the base block's auth fields overlaid by the copy's `block`; key from
the copy, else `auth.json[base]` + server env. A shared key that is a command → excluded on the server with
reason `command_value`; the row warning reads "Server can't use \<base\>'s key command" (sessions still work).
Discovery, catalogue cache and `provider-probe` skip `copyOf` entries; `POST /api/providers/:name/refresh` on a copy
→ 400 `copy_has_no_discovery`. Row: `<base> · <name>`, `custom: true`, source = the `providers.json` entry.

### D8. `providers.json` safety
- `PUT /api/providers` (whole map) carries every stored entry field it does not set (`block`, `copyOf`, unknown
  keys) through unchanged.
- `PATCH /api/providers/:name` preserves stored `block` and `copyOf` when omitted; accepts `revision` (hash of the
  stored entry) and refuses a stale one (409 `stale_revision`); missing `revision` keeps today's last-write-wins
  for existing callers.
- `GET /api/providers/:name` (new, `operate`) returns the entry with `block` masked per D3, plus `revision`. The
  legacy `***` sentinel stays on `GET /api/providers` / `apiKey`; `ENV_MASK_MARKER` is accepted only inside
  `block` and the provider-override routes.
- `POST /api/providers/test` probes with the entry's `baseUrl`/`apiKey` plus `block.headers`/`authHeader`; a
  changed header value with a masked key follows the existing "re-enter the key" rule.

### D9. Routes and observability
New routes: `GET`/`PUT /api/provider-overrides/:provider`, `GET /api/providers/:name` — all `operate` tier, bound in
the MCP manifest like `PATCH /api/providers/:name`. Logs: provider, outcome, error code; never values.

## Risks / Trade-offs

- [pi moves `model-config.js` or composer rules change] → validator fails closed; pinned-path and composer parity
  tests fail on the upgrade PR.
- [Sessions on a newer pi than the server] → validation uses the server's pi; rare.
- [`models.json` with `//` comments] → Advanced and Vertex region read-only with the reason; **Save key without
  region** keeps the key usable.
- [Raw JSON from the browser] → prototype keys, 256 KiB cap, duplicate model ids, new commands and new userinfo
  refused, then both pi layers.
- [Shared-key copy resolves a key into bridge memory] → same exposure as today's `registerProvider` apiKey.
- [Server env differs from a session's] → `$NAME` may resolve differently; non-goal, the row warning reflects the
  server.
- [Vertex two-write save] → partial state possible when the restore fails; surfaced, not hidden (D5).
- [`add-google-oauth-provider`] → it edits `provider-register.ts` only (its proposal: no modified capabilities);
  this change edits the same file's reload snapshot. Second to land rebases; its extension-set models make
  Endpoint/Models read-only here (D2).

## Migration Plan

No data migration: absent blocks mean "pi default"; existing entries without `block`/`copyOf` behave as today.
Rollback = revert; files written by this change stay valid pi input (a rolled-back bridge ignores `block`/`copyOf`
and copies stop registering).
