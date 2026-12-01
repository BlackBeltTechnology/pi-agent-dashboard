## MODIFIED Requirements

### Requirement: Provider settings catalogue
The system SHALL ship one catalogue of provider settings shared by server and client. For each catalogued provider it SHALL list sign-in methods. Each method SHALL state whether an API key is required, optional or not used, and SHALL list its fields. Each field SHALL carry the variable name, a label, a kind (`text`, `secret`, `file`, `select` or `flag`), whether it is required, an optional one-of group, for `select` its options and default, and optionally the source it is filled from (a service-account key file, the host's gcloud login, or an AWS profile). A field MAY instead target the provider endpoint: such a field carries no variable name, is never written to the credential's `env`, and its value is turned into the provider `baseUrl` (see "Vertex API key reaches the chosen region").

#### Scenario: Vertex AI methods
- **WHEN** the catalogue is read for `google-vertex`
- **THEN** it SHALL offer the three methods pi's Vertex login offers: an API-key method listing an endpoint-targeting optional `Project` text field and `Region` select field (default `global`); a gcloud-login (Application Default Credentials) method requiring `GOOGLE_CLOUD_PROJECT`, filled from the host's gcloud login, and `GOOGLE_CLOUD_LOCATION`; and a key-file method requiring the `file` field `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_CLOUD_PROJECT` filled from that key file, and `GOOGLE_CLOUD_LOCATION`
- **AND** `GOOGLE_CLOUD_LOCATION` SHALL be a `select` field whose default is `global`

#### Scenario: All-or-nothing method
- **WHEN** the catalogue is read for `anthropic`
- **THEN** its workload-identity-federation method SHALL require `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID` and `ANTHROPIC_IDENTITY_TOKEN_FILE` together, and SHALL list `ANTHROPIC_WORKSPACE_ID` and `ANTHROPIC_SERVICE_ACCOUNT_ID` as optional fields

#### Scenario: One-of requirement
- **WHEN** the catalogue is read for `azure`
- **THEN** `AZURE_OPENAI_BASE_URL` and `AZURE_OPENAI_RESOURCE_NAME` SHALL share one one-of group, so either one satisfies the requirement

### Requirement: Catalogue methods match pi's logins
For each catalogued provider whose pi-ai provider defines an api-key login, an automated check SHALL read the method options of that login. It SHALL fail when a catalogue method names a login option pi does not offer, and when pi offers an option the catalogue neither maps nor excludes. Endpoint-targeting fields (fields with no variable name, such as Vertex `Project` and `Region`) SHALL be excluded from the check: they map to the provider `baseUrl`, not to a pi login option.

#### Scenario: pi adds a login method
- **WHEN** pi's `amazon-bedrock` login offers an option the catalogue does not map or exclude
- **THEN** the check SHALL fail and name the provider and the option

#### Scenario: Endpoint-targeting fields do not fail the check
- **WHEN** the Vertex API-key method lists `Project` and `Region` and pi's Vertex login offers no such option
- **THEN** the check SHALL pass

### Requirement: Vertex API key is checked on save
When an API key is saved for Google Vertex AI, the server SHALL check it in the background with one request that generates no content (a token count). The check SHALL run only when the effective provider `baseUrl` is empty or of Vertex form (`aiplatform.googleapis.com` or `<region>-aiplatform.googleapis.com`), posting under that `baseUrl` (the global endpoint when empty). For any other host the check state SHALL be `not_checked` and the key SHALL NOT be sent there. The save response SHALL NOT wait for the check. The row SHALL report the check as pending, passed, failed or not checked. The pane SHALL re-read the status for at most 12 seconds; when the check is still pending then, the dialog SHALL close as saved and the row SHALL show the result once it arrives. 401 and 403 answers, a 404 answer, a timeout and a network error SHALL count as failed; any other answer SHALL count as passed. A key Google refuses SHALL still be saved, and the pane and the row SHALL show Google's HTTP status and message verbatim; a 404 SHALL read "model or region not available" with Google's message; for the 401 "API keys are not supported by this API" answer they SHALL also say what to do: a key not bound to a service account is refused by Vertex AI, and a Gemini API key belongs under the Google (Gemini) provider.

#### Scenario: Key not bound to a service account
- **WHEN** the user saves a Vertex AI key and Google answers 401 "API keys are not supported by this API"
- **THEN** the save SHALL succeed and the row's check SHALL become failed with Google's message
- **AND** the pane SHALL say the key must be bound to a service account, or belongs under Google (Gemini) if it is a Gemini key

#### Scenario: Google slower than the pane waits
- **WHEN** the check is still pending 12 seconds after the save
- **THEN** the dialog SHALL close as saved, and the row SHALL show the warning once the check fails, or nothing once it passes

#### Scenario: Bound key accepted
- **WHEN** the user saves a Vertex AI key bound to a service account with `roles/aiplatform.user`
- **THEN** the check SHALL pass and the row SHALL show no warning

#### Scenario: Check follows the chosen region
- **WHEN** the user saves a key with Project `rackinspect-474512` and Region `europe-west4`
- **THEN** the check request SHALL go to the `europe-west4` endpoint of that project

#### Scenario: Model or region not available
- **WHEN** the check answers 404
- **THEN** the check SHALL be failed with "model or region not available" and Google's message verbatim

#### Scenario: Custom host is never sent the key
- **WHEN** the stored `baseUrl` is `https://llm-proxy.example/vertex/v1` and the user saves a key
- **THEN** no check request SHALL be sent and the check state SHALL be `not_checked`

#### Scenario: Any failure shown as Google reports it
- **WHEN** the check fails with HTTP 403 and a message
- **THEN** the pane and the row SHALL show `HTTP 403` and the message verbatim, with Copy details

## ADDED Requirements

### Requirement: Vertex API key reaches the chosen region
When a Google Vertex AI API key is saved with a non-empty Project, the dashboard SHALL write the provider `baseUrl`: `https://aiplatform.googleapis.com/v1/projects/<project>/locations/global` for Region `global`, and `https://<region>-aiplatform.googleapis.com/v1/projects/<project>/locations/<region>` for any other region. Region SHALL offer `global`, the region list pinned in `packages/shared/src/vertex-regions.ts` (with the Google source URL in the file), and **Other** (free text matching `^[a-z]+-[a-z]+[0-9]+$`); it SHALL NOT offer the `us` / `eu` multi-regions, and SHALL stay disabled while Project is empty. Project SHALL match `^[a-z][a-z0-9-]{4,28}[a-z0-9]$` (a Google Cloud project id); any other non-empty value SHALL show an inline error and disable Save, and no `baseUrl` SHALL be built from it. The target store SHALL be: built-in `google-vertex` → the provider-override write (`PUT /api/provider-overrides/google-vertex`); a Vertex copy → its `block.baseUrl` in one `PATCH /api/providers/:name`.

For the built-in provider the save order SHALL be: the `baseUrl` write first, then the credential write, so the key check runs against the new endpoint.
- A refused `baseUrl` write (for example `has_comments`) SHALL write nothing; the dialog SHALL show the reason and offer **Save key without region**.
- A refused credential write SHALL restore the previous `baseUrl` with a second override write using the new revision, and SHALL report the save as failed.
- When that restore also fails, the save SHALL report both failures and show the `baseUrl` now in effect with an **Open Endpoint** action.

#### Scenario: Global region
- **WHEN** the user saves a Vertex key with Project `rackinspect-474512` and Region `global`
- **THEN** `models.json` SHALL hold `providers.google-vertex.baseUrl` = `https://aiplatform.googleapis.com/v1/projects/rackinspect-474512/locations/global`

#### Scenario: Regional host
- **WHEN** the Region is `us-central1`
- **THEN** the `baseUrl` SHALL be `https://us-central1-aiplatform.googleapis.com/v1/projects/rackinspect-474512/locations/us-central1`

#### Scenario: Other region
- **WHEN** the user picks Other and types `me-central2`
- **THEN** the `baseUrl` SHALL use `me-central2`
- **AND** a value such as `us` or `Europe West` SHALL be refused by the pattern

#### Scenario: No multi-region
- **WHEN** the Region list opens for the API-key method
- **THEN** it SHALL NOT offer `us` or `eu`

#### Scenario: Region needs a project
- **WHEN** Project is empty
- **THEN** Region SHALL be disabled

#### Scenario: Invalid project id
- **WHEN** the user types `My Project`, `abc` (too short), `1project` or `project-` as Project
- **THEN** the pane SHALL show an inline error and Save SHALL be disabled
- **AND** `rackinspect-474512` SHALL be accepted

#### Scenario: Refused endpoint write writes nothing
- **WHEN** the `baseUrl` write is refused with `provider_overrides.has_comments`
- **THEN** neither the `baseUrl` nor the key SHALL be written
- **AND** the dialog SHALL show the reason and offer **Save key without region**

#### Scenario: Failed key write restores the endpoint
- **WHEN** the `baseUrl` write succeeds and the credential write is refused
- **THEN** the previous `baseUrl` SHALL be restored and the pane SHALL show the refusal

#### Scenario: Failed restore is surfaced
- **WHEN** the credential write is refused and the restore write also fails
- **THEN** the pane SHALL show both failures, the `baseUrl` now in effect, and **Open Endpoint**

#### Scenario: Copy region is one write
- **WHEN** the user sets Region `europe-west4` on the Vertex copy `google-vertex-eu` and saves
- **THEN** one `PATCH /api/providers/google-vertex-eu` SHALL write `block.baseUrl` and `models.json` SHALL be untouched

### Requirement: One owner for the Vertex endpoint
A stored `baseUrl` of either Vertex form SHALL be shown as Project and Region, and clearing Project SHALL remove it. Any other stored `baseUrl` SHALL leave Project and Region disabled with the note "Endpoint URL set under Advanced", and SHALL change only through Advanced → Endpoint. When the user switches the sign-in method away from API key, or removes the key, a `baseUrl` of either Vertex form SHALL be removed in the same save, because the key-file and gcloud methods also apply `model.baseUrl` and carry project and location themselves. When that removal is refused, the save SHALL be refused with "remove the endpoint by hand" and the reason.

#### Scenario: Round trip
- **WHEN** the dialog opens on a stored regional `baseUrl`
- **THEN** Project and Region SHALL show the project and region it names

#### Scenario: Custom URL wins
- **WHEN** the stored `baseUrl` is `https://llm-proxy.example/vertex/v1`
- **THEN** Project and Region SHALL be disabled, and saving a new key SHALL leave the `baseUrl` unchanged

#### Scenario: Method switch clears the regional URL
- **WHEN** the stored `baseUrl` is a Vertex regional URL and the user switches to the key-file method and saves
- **THEN** `providers.google-vertex.baseUrl` SHALL be removed

#### Scenario: Key removal clears the regional URL
- **WHEN** the stored `baseUrl` is a Vertex-form URL and the user removes the Vertex key
- **THEN** `providers.google-vertex.baseUrl` SHALL be removed in the same save

#### Scenario: Refused removal refuses the save
- **WHEN** the method switch needs the Vertex-form `baseUrl` removed and that write is refused
- **THEN** the save SHALL be refused with "remove the endpoint by hand" and the reason, and the credential SHALL be unchanged
