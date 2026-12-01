## Why

pi lets every provider be customised in `~/.pi/agent/models.json` (endpoint `baseUrl`, request `headers`,
per-model `modelOverrides`, extra `models`), but the dashboard offers none of it, so users hand-edit the file.
The trigger: a Google Vertex AI API key cannot reach `gemini-4-hydrogen`. pi's key client sends no project or
location (`createClientWithApiKey`, pi-ai `dist/api/google-vertex.js:276`), Google routes the call to
`europe-west1`, which does not offer the model, and only a provider `baseUrl` fixes it. Today only API-key rows
can be edited at all (`ProviderAuthSection.tsx:1130`); subscription, account, environment and host-credential
rows have no way in. And the same service cannot be added twice (e.g. Vertex `global` next to the default).

## What Changes

- **Edit opens the provider dialog for every provider kind** (subscription, device-code, account, API key,
  environment variable, host credentials, Vertex / Azure / Bedrock fields, key command, custom endpoint, Radius).
  It replaces the inline row edit and reuses the shipped `PaneShell` navigation of the Add-provider dialog: one
  `sm` dialog, the title names the pane, the footer holds Back. The main pane shows what that kind shows today.
- **Vertex API key gains Project + Region**, like the key-file and gcloud methods. The dashboard turns them into
  the provider's `baseUrl` (`.../v1/projects/<p>/locations/<r>`), so the key client reaches the chosen region.
- **Advanced** (collapsed) on every provider holds three rows, each a pane in the same dialog:
  - **Endpoint**: URL and request headers (values may be `$ENV_VAR`).
  - **Models**: the provider's models; one model opens a pane for context window, max output, images,
    thinking (`modelOverrides`); **Add model** adds an id pi does not list yet (`models[]`).
  - **Edit as JSON**: the provider's whole `models.json` block, for every other field pi supports.
- **Add another <provider>** (key-only sign-in): a second entry for the same service under its own name, key,
  region or URL, listed as its own row and model prefix.
- **Server writes and reads `models.json` provider blocks.** New read/write routes for one provider's block
  (revision-guarded, checked by pi's own loader and its composer rules so pi never rejects or drops the block,
  locked, atomic, secrets masked at every depth).
- **The dashboard server applies the same blocks as pi sessions (hybrid).** Its own model calls (model proxy for
  flows/roles/plugins, `/api/models`) ignore `models.json` today. URL, headers, Bearer and key are handed to the
  server's pi runtime with `registerProvider`, so pi's code applies them on every path; model overrides, compat
  and added models are applied by the dashboard to its model list. `!command` values never run on the server.
  Explainer: `explain-server-parity.html`.
- **`providers.json` writes stop losing fields**: the whole-map `PUT` and `PATCH` keep `block`/`copyOf`, and the
  bridge re-registers an entry when its block, copy link or base changes.
- Mockup: mockups/2026-12-01-provider-endpoints (in this change)

## Non-goals

- No per-model health or "which model works where" UI: a failed request shows the provider's own message.
- No new sign-in methods (Google OAuth is `add-google-oauth-provider`).
- No change to how pi resolves keys or OAuth; no upstream pi patch.
- No per-project (`.pi/models.json`) overrides; global only.
- No copies of OAuth or multi-field sign-ins (Azure, Bedrock, Vertex key file / gcloud login).
- No editing of `models.json` blocks for providers without a row, and no rewriting of a `models.json` with
  comments (its panes are read-only, with the reason; a Vertex key can still be saved without region).
- No editing of Endpoint/Models for providers whose models an extension sets (e.g. Google OAuth): read-only.
- The server never runs `!command` values; the browser cannot introduce one.
- The image-generation backend (`nano-banana-pi-backend`, its own runtime with `modelsPath: null`) keeps pi
  defaults; it does not apply `models.json` blocks.
- `$NAME` values resolve in the server's environment for server calls and in each session's for sessions;
  they may differ.

## Capabilities

### New Capabilities
- `provider-overrides`: reading and writing one provider's `models.json` block (endpoint, headers, model
  overrides, added models, raw JSON) through the server, and the dialog panes that edit it.
- `provider-copies`: a second registration of a built-in provider under its own name, key and endpoint,
  inheriting the built-in's API type and models.

### Modified Capabilities
- `provider-auth-ui`: Edit is offered on every connected row and opens the provider dialog (replaces the
  inline API-key edit as the second key-entry place).
- `provider-env-config`: the Vertex API-key method gains Project + Region, persisted as the provider `baseUrl`.
- `custom-provider-model-registry`: the dashboard may write `models.json` (one provider block at a time); the
  server applies every documented provider/model field of a block, with or without `models[]`.
- `custom-provider-crud`: `PATCH /api/providers/:name` accepts copy fields (`copyOf` on create only, `headers`,
  `modelOverrides`, `models`) with id-collision and sentinel rules.
- `provider-add-flow`: "Add another <provider>" in the provider dialog is the only add path besides the
  page's Add provider control.
- `custom-provider-metadata-discovery`: built-ins keep bundled metadata except for the user's own
  `models.json` block; discovery skips copies and never writes `models.json`.
- `provider-connection-test`: Test moves from the removed inline row edit into the provider dialog and sends a
  custom endpoint's block headers.
- `provider-auth-bridge`: hot reload re-registers on block / copy / base changes; copies register from their
  base without discovery; copy rows in the catalogue payload.
- `provider-auth-server`: the provider-override write is a new `credentials_updated` trigger.

## Impact

- Client: `ProviderAuthSection.tsx`, `ProviderAddDialog.tsx` (pane navigation), `ProviderEnvFields.tsx`.
- Server: new provider-override routes and `GET /api/providers/:name`; `models.json` writer (lock + atomic
  rename); registry (`model-proxy/internal-registry.ts`, `registry-singleton.ts`, `shared/models-json-reader.ts`);
  `provider-routes.ts` (field-preserving PUT/PATCH, copies); `vertex-key-check.ts`.
- Extension: `provider-register.ts` reload snapshot, block application, copies.
- Files: `~/.pi/agent/models.json` becomes dashboard-written for built-in providers (first writer); copies and
  custom endpoints keep their settings in `providers.json`.
- Coordination: `add-google-oauth-provider` (active) touches `provider-register.ts` only; whichever lands
  second rebases. Its provider's models are set by the extension, so Endpoint/Models are read-only for it here.

## Discipline Skills

- `security-hardening`: writes secrets-bearing `headers` / keys and accepts raw JSON from the browser.
- `doubt-driven-review`: first dashboard writer of pi's `models.json`, a file pi and users also edit.
- `observability-instrumentation`: new read/write routes.
