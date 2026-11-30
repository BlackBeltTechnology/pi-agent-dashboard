## Why

pi reads provider-specific settings from a stored credential's `env` object in `~/.pi/agent/auth.json`.
Examples: the Vertex AI project, location and service-account file; the Bedrock profile and region; the Azure
resource and deployment map; the Cloudflare account and gateway IDs; Anthropic workload identity federation;
prompt-cache retention; HTTP proxies. The dashboard can neither show nor set any of them, so users hand-edit
`auth.json`. Three gaps make even that unsafe today, and a fourth makes a bad key fail late:

- **Saving a key in the UI deletes the hand-written `env`.** `PUT /api/provider-auth/api-key` writes
  `{ type: "api_key", key }`, and `writeCredential` replaces the whole entry
  (`packages/server/src/routes/provider-auth-routes.ts:299`,
  `packages/server/src/auth/provider-auth-storage.ts:306`).
- **A setup without a key cannot be saved.** The route answers 400 without `key` (`provider-auth-routes.ts:295`).
  Vertex with a service account, a Bedrock profile and the Bedrock credential chain have no key.
- **A setup without a key is shown as unconfigured.** The status builder counts a stored api-key credential only
  when it has `.key` (`provider-auth-storage.ts:490`), even though pi writes key-less entries itself.
- **A Vertex key Google refuses is saved silently.** Vertex AI refuses an API key not bound to a service account
  (401 "API keys are not supported by this API"); the user only finds out when a model turn fails (seen in
  `server.log` for `google-vertex`).

## What Changes

- **One settings pane**, used both when adding and when editing a provider, built only from shipped
  components inside the existing Add-provider dialog (`SelectField`, `TextField`, `TextAreaField`, `SettingsFacts`, `SettingsNotice`,
  `SettingsCopyButton`, `PathPickerDialog`): a "Sign in with" dropdown, then only what the chosen method needs. No variable
  names in the pane; a collapsed **Advanced** text area (`NAME=value` per line) covers any other variable.
- **The dashboard fills what it can find.** `GET /api/provider-auth/detect` reports what the host already has
  (gcloud login with project and account; AWS profiles with regions; AWS credentials in the environment or a
  role) and preselects that method. `GET /api/provider-auth/key-file` reads `project_id` and `client_email`
  from a service-account key, so the user picks a file and never types a project. Region is a dropdown that
  starts on `global`. A missing gcloud login shows the one command to run and a Check again action.
- **Vertex API keys are checked after save**, in the background, with one token-count request (no generation);
  the save never waits for it. A refused key stays saved, and the pane and row say why and what to do (bind the key to a service account, or use the Gemini
  key under Google (Gemini)).
- **Credential write accepts `env` as a patch.** `PUT /api/provider-auth/api-key` takes
  `{ provider, key?, env?: { set?, remove? } }`. Omitted `env` keeps the stored one (fixes the silent deletion).
  Unnamed variables are always kept, so two tabs editing different variables don't lose each other's work. `key`
  is optional; a key-less entry is stored without a `key` field, and `key: null` removes a stored key so a
  provider can move from an API key to a service account. Variable names are checked against the repo's
  existing case-insensitive reserved-name rule, with catalogued provider variables allowed. A patch that would
  break a `$NAME` key reference is refused.
- **Readiness comes from pi.** Every stored api-key credential is listed and removable, including pi's bare
  credential-chain entry and entries for providers outside the catalogue. The row says whether pi can use the
  setup, as the server's own pi runtime decides (`checkAuth` → the provider's `resolve`), and names the missing
  fields from the catalogue. Secret values, and values of variables the catalogue does not
  list, are never returned.
- **File picker.** `GET /api/browse` gains opt-in `files=1` and `hidden=1`. Remote listings never show the
  credential locations the shared forbidden-subjects list names (`.ssh`, `.pi`, `.aws`, ...), and confinement is
  unchanged. `PathPicker` gains a file mode (extension
  filter, verified file selection) and a Show hidden toggle, and so does the plugin primitive `ui:path-picker`.
- **Drift guard.** A test fails when pi-ai reads a provider variable the catalogue lacks, when the catalogue lists
  one pi dropped, when the catalogue's methods diverge from pi's login options, or when a secret-looking variable
  is not marked secret.
- **Out of scope.** Generating content to test a setup, running pi's interactive api-key logins in the
  dashboard, `env` on OAuth credentials, custom endpoints in `providers.json`, uploading a key file's contents.
- Mockup: mockups/2026-11-30-provider-env-config (in this change).

## Capabilities

### New Capabilities
- `provider-env-config`: the provider settings catalogue and its drift guard; the settings pane, host-filled
  values, the Vertex key check and Advanced variables; validation, masking, completeness and readiness of a
  credential's `env`.

### Modified Capabilities
- `provider-auth-server`: `PUT /api/provider-auth/api-key` accepts an optional `key` and an `env` patch; status
  lists every stored api-key credential, with masked `env`, pi readiness and missing fields; new
  `GET /api/provider-auth/detect` and `GET /api/provider-auth/key-file`; the save response carries the Vertex key
  check.
- `provider-auth-ui`: key entry (Add dialog and row Edit) includes the settings pane, host-filled values and
  Advanced variables.
- `filesystem-browser`: `GET /api/browse` gains opt-in file and hidden listings; `PathPicker` / `PathPickerDialog`
  gain a verified file mode and a Show hidden toggle.

## Impact

- `packages/shared/src/`: new `provider-env-catalog.ts`; `route-tiers.ts` (detect, key-file); `rest-api.ts` types; `dashboard-plugin/ui-primitives.ts`
  (`UiPathPickerDialogProps`).
- `packages/server/src/`: `routes/provider-auth-routes.ts`, `auth/provider-auth-storage.ts` (merge transform,
  status), new `auth/provider-host-detect.ts` (gcloud / AWS config reads) and the key-file reader, the Vertex key
  check (reusing the `provider-connection-test` no-redirect, non-blocking probe rules), `browse.ts`, `routes/file-routes.ts`; drift test under
  `__tests__/`.
- `packages/client/src/`: `components/settings/ProviderAuthSection.tsx`, `ProviderAddDialog.tsx`, a new
  `ProviderEnvFields.tsx`, `components/primitives/PathPicker.tsx`, `PathPickerDialog.tsx`,
  `lib/api/browse-api.ts`; i18n strings.
- No new dependency. `auth.json` keeps pi's format. It is pi's plaintext 0600 file, so `env` secrets get the same
  protection API keys already have.

## Discipline Skills

- `security-hardening`: secret values in API responses, reserved variable names, file names visible to remote
  browsers, host files read by detection and the key-file reader, the key sent to Google by the check.
- `observability-instrumentation`: the new detect / key-file endpoints and the outbound key check.
- `performance-optimization`: the status endpoint gains per-row pi readiness checks (bounded, cached).
- `doubt-driven-review`: the public `PUT` contract changes (key optional, `env` patch).
- `review-code`: before commit.
