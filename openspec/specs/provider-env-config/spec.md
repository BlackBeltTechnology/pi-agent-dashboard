# provider-env-config Specification

## Purpose
Lets a user see and set, from Settings → Providers, the provider-specific variables pi reads from an api-key
credential's `env` object in `auth.json`, and shows whether pi can use the result, without hand-editing the file.

## Requirements

### Requirement: Provider settings catalogue
The system SHALL ship one catalogue of provider settings shared by server and client. For each catalogued provider it SHALL list sign-in methods. Each method SHALL state whether an API key is required, optional or not used, and SHALL list its fields. Each field SHALL carry the variable name, a label, a kind (`text`, `secret`, `file`, `select` or `flag`), whether it is required, an optional one-of group, for `select` its options and default, and optionally the source it is filled from (a service-account key file, the host's gcloud login, or an AWS profile).

#### Scenario: Vertex AI methods
- **WHEN** the catalogue is read for `google-vertex`
- **THEN** it SHALL offer the three methods pi's Vertex login offers: an API-key method listing no project or location field; a gcloud-login (Application Default Credentials) method requiring `GOOGLE_CLOUD_PROJECT`, filled from the host's gcloud login, and `GOOGLE_CLOUD_LOCATION`; and a key-file method requiring the `file` field `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_CLOUD_PROJECT` filled from that key file, and `GOOGLE_CLOUD_LOCATION`
- **AND** `GOOGLE_CLOUD_LOCATION` SHALL be a `select` field whose default is `global`

#### Scenario: All-or-nothing method
- **WHEN** the catalogue is read for `anthropic`
- **THEN** its workload-identity-federation method SHALL require `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID` and `ANTHROPIC_IDENTITY_TOKEN_FILE` together, and SHALL list `ANTHROPIC_WORKSPACE_ID` and `ANTHROPIC_SERVICE_ACCOUNT_ID` as optional fields

#### Scenario: One-of requirement
- **WHEN** the catalogue is read for `azure`
- **THEN** `AZURE_OPENAI_BASE_URL` and `AZURE_OPENAI_RESOURCE_NAME` SHALL share one one-of group, so either one satisfies the requirement

### Requirement: Extra variables only where pi applies them
The catalogue SHALL list `PI_CACHE_RETENTION`, `HTTP_PROXY`, `HTTPS_PROXY` and `NO_PROXY` as common variables. For each catalogued method it SHALL record whether pi passes the stored credential's `env` to requests for that method. Common variables and Advanced variables SHALL be offered only for methods where pi passes it, and for uncatalogued providers.

#### Scenario: Extra variables ignored with a Vertex API key
- **WHEN** the user edits a Google Vertex AI row on the API-key method
- **THEN** Advanced variables SHALL NOT be offered

#### Scenario: Common variables on an uncatalogued provider
- **WHEN** the settings editor opens for an api-key provider the catalogue does not list
- **THEN** it SHALL offer the common variables in Advanced variables

### Requirement: Catalogue matches the installed pi
An automated check SHALL compare the catalogue with the pi-ai copy that the installed pi-coding-agent uses. It SHALL cover every way pi-ai reads a provider variable: the provider-scoped lookup, the API-key variable map, the providers' own credential checks, and the proxy variables pi derives from a protocol name. It SHALL fail when pi reads a variable that is neither in the catalogue nor on a documented exclusion list, and when the catalogue lists a variable pi no longer reads. It SHALL also fail when a method's recorded `env` pass-through differs from what pi's credential check returns for that method, measured with an empty process environment and a credential shaped for that method, so the result does not depend on the machine running the check.

#### Scenario: pi adds a variable
- **WHEN** the installed pi-ai reads a provider variable that is neither in the catalogue nor on the exclusion list
- **THEN** the check SHALL fail and name the variable and the pi-ai file that reads it

#### Scenario: Pass-through changes
- **WHEN** pi's credential check for a catalogued method starts or stops returning the stored `env`
- **THEN** the check SHALL fail and name the provider and method

#### Scenario: pi drops a variable
- **WHEN** the catalogue lists a variable that the installed pi-ai no longer contains
- **THEN** the check SHALL fail and name the variable

### Requirement: Catalogue methods match pi's logins
For each catalogued provider whose pi-ai provider defines an api-key login, an automated check SHALL read the method options of that login. It SHALL fail when a catalogue method names a login option pi does not offer, and when pi offers an option the catalogue neither maps nor excludes.

#### Scenario: pi adds a login method
- **WHEN** pi's `amazon-bedrock` login offers an option the catalogue does not map or exclude
- **THEN** the check SHALL fail and name the provider and the option

### Requirement: Secret classification is checked
An automated check SHALL fail when a catalogued field whose variable name contains `KEY`, `SECRET`, `TOKEN` or `PASSWORD` as an underscore-separated word (for example `AWS_BEARER_TOKEN_BEDROCK`) is not of kind `secret`, or when a provider's API-key variable is not `secret`. `file` fields whose name contains such a word (for example `ANTHROPIC_IDENTITY_TOKEN_FILE`) are exempt. A field of kind `file` SHALL never be `secret`.

#### Scenario: Secret field mislabelled
- **WHEN** `AWS_SECRET_ACCESS_KEY` is catalogued with kind `text`
- **THEN** the check SHALL fail and name the field

### Requirement: Variable names are validated
The server SHALL refuse a credential write that sets a variable whose name does not match `^[A-Za-z_][A-Za-z0-9_]*$` or is `__proto__`, `constructor` or `prototype` (code `provider_auth.env_name_invalid`), or whose value is not a string (code `provider_auth.env_value_invalid`; pi rejects the whole `auth.json` otherwise). It SHALL also refuse a name that is reserved by the repository's shared reserved-name rule, the one used for vault env bindings, matched regardless of letter case (code `provider_auth.env_name_reserved`). A name the catalogue lists for that provider, or a common variable, SHALL be allowed even when the reserved rule matches it. A refusal SHALL answer 400 with `vars` naming the variable and SHALL write nothing.

#### Scenario: Reserved name refused in any case
- **WHEN** a client sets `node_options` for `google-vertex`
- **THEN** the server SHALL answer 400 with code `provider_auth.env_name_reserved` naming `node_options`
- **AND** `auth.json` SHALL be unchanged

#### Scenario: Non-string value refused
- **WHEN** a client sets `GOOGLE_CLOUD_LOCATION` to the number `1`
- **THEN** the server SHALL answer 400 with code `provider_auth.env_value_invalid`
- **AND** `auth.json` SHALL be unchanged

#### Scenario: Catalogued variable allowed despite the reserved rule
- **WHEN** a client sets `PI_CACHE_RETENTION` or `https_proxy` for `openai`
- **THEN** the write SHALL succeed

### Requirement: Variable count and size are limited
The server SHALL refuse a write that would leave more than 64 variables on one credential (code `provider_auth.env_too_many`), or that sets a name longer than 128 characters or a value longer than 8192 characters (code `provider_auth.env_value_too_long`, `vars` naming the variable). It SHALL write nothing.

#### Scenario: Too many variables
- **WHEN** a credential holds 64 variables and a client sets a 65th
- **THEN** the server SHALL answer 400 with code `provider_auth.env_too_many`

### Requirement: Secret values never leave the server
After a value is written, the server SHALL NOT include it in any response when the variable is a catalogue `secret` field, is not in the catalogue, or holds a URL with user information (`user:password@`). Such variables SHALL be reported by name with `secret: true`. The audit log SHALL record variable names only, never values.

#### Scenario: Secret masked in status
- **WHEN** `auth.json` holds `AWS_SECRET_ACCESS_KEY` for `amazon-bedrock` and a client reads the provider status
- **THEN** the row SHALL list `AWS_SECRET_ACCESS_KEY` with `secret: true` and no value

#### Scenario: Unknown variable masked
- **WHEN** `auth.json` holds `MY_TOKEN` for `openai`, a name the catalogue does not list
- **THEN** the row SHALL list `MY_TOKEN` with `secret: true` and no value

#### Scenario: Proxy credentials masked
- **WHEN** `auth.json` holds `HTTPS_PROXY: "http://ops:pw@proxy.internal:3128"` for `openai`
- **THEN** the row SHALL list `HTTPS_PROXY` with `secret: true` and no value

#### Scenario: Non-secret value shown
- **WHEN** `auth.json` holds `GOOGLE_CLOUD_LOCATION: "eu"` for `google-vertex`
- **THEN** the row SHALL list `GOOGLE_CLOUD_LOCATION` with value `eu`

### Requirement: Readiness is pi's verdict
For every stored api-key credential of a provider the server's pi runtime knows, the provider status SHALL report `piReady`: the result of that runtime's credential check for the provider, run when the status is requested and after every credential write. The dashboard SHALL NOT re-implement readiness rules. The check may consult the server's process environment and filesystem exactly as pi does (for Vertex, whether the key file exists); sessions running elsewhere may see a different environment. A row whose id is the `-api` twin of a provider SHALL be checked under the provider id pi knows. Each check SHALL be bounded by a timeout; a check that throws or times out, and a provider the server runtime does not know, SHALL carry no `piReady`. Results MAY be cached until the next credential write.

#### Scenario: Vertex setup pi cannot use
- **WHEN** `auth.json` holds `google-vertex` with `GOOGLE_CLOUD_PROJECT` and `GOOGLE_APPLICATION_CREDENTIALS`, and no location
- **THEN** the row SHALL report `piReady: false`

#### Scenario: Readiness fresh after a save
- **WHEN** a client saves the missing location for `google-vertex`
- **THEN** the save response SHALL carry the updated row with `piReady: true`

#### Scenario: Vertex setup pi can use
- **WHEN** project, location and an existing key file are stored for `google-vertex`
- **THEN** the row SHALL report `piReady: true`

### Requirement: Missing fields are explained
For a catalogued provider, the status SHALL report the detected sign-in method and, when `piReady` is false, the required variables of that method that are not set, with a one-of group counting as one requirement. Detection order: the key-required method when a key is stored; otherwise the first method whose required fields are all set; otherwise the method sharing the most names with the stored `env`; when no method shares a name, no method and no missing list are reported.

#### Scenario: Location missing
- **WHEN** `auth.json` holds `google-vertex` with `GOOGLE_CLOUD_PROJECT` and `GOOGLE_APPLICATION_CREDENTIALS`, no key, and pi reports it not ready
- **THEN** the row SHALL report the key-file method and `missing: ["GOOGLE_CLOUD_LOCATION"]`

### Requirement: Settings form
For an api-key provider in the catalogue, the Add-provider dialog and the Edit state of its row SHALL show one pane built from the dashboard's existing settings components: a "Sign in with" dropdown of the provider's methods, then only the inputs the chosen method needs. Variable names SHALL NOT appear in the pane; they appear only under Advanced. A field filled from a source (a key file, the gcloud login, an AWS profile) SHALL NOT be an input: the pane SHALL show the value read from the source instead. A `select` field SHALL be a dropdown preset to its default. A `file` field SHALL accept a typed path and offer Browse, which opens the path picker in file mode. The primary action SHALL stay disabled until every required value is present, so no request is sent for an incomplete setup. The form SHALL send only the variables that changed. Switching a stored provider from a key method to a key-less method SHALL also remove the stored key.

#### Scenario: Key-file setup
- **WHEN** the user adds Google Vertex AI, keeps the key-file method, selects `/run/secrets/vertex-sa.json` and confirms with the region left on `global`
- **THEN** the pane SHALL show the project and service account read from that file before the user confirms
- **AND** the UI SHALL send an `env` patch setting `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_CLOUD_PROJECT` (from the file) and `GOOGLE_CLOUD_LOCATION: "global"`, and no key
- **AND** the provider SHALL appear in the connected list

#### Scenario: Incomplete setup cannot be sent
- **WHEN** the key-file method is chosen and no readable key file is selected
- **THEN** the primary action SHALL be disabled and no request SHALL be sent

#### Scenario: Switch from API key to key file
- **WHEN** the user edits a Google Vertex AI row that holds a key, chooses the key-file method, selects a key file and saves
- **THEN** the request SHALL remove the stored key and set the key-file variables

#### Scenario: Untouched secret is not resent
- **WHEN** the user edits an Amazon Bedrock row with a stored `AWS_SECRET_ACCESS_KEY`, changes only the region and saves
- **THEN** the patch SHALL set only `AWS_REGION`

#### Scenario: Federation blocked by a subscription login
- **WHEN** `anthropic` holds an OAuth subscription credential and the user tries to save the federation method
- **THEN** the save SHALL be refused with the existing cross-type conflict and the pane SHALL say to remove the subscription login first

### Requirement: Values come from the host where possible
When the Add pane opens, it SHALL ask the server what the dashboard host already has for that provider and SHALL preselect the method the server suggests. For Google Vertex AI with a gcloud login on the host, the pane SHALL preselect the gcloud-login method and show that login's project, and its account when the login names one, with nothing to type. A filled value SHALL be overridable by writing the variable under Advanced. When the gcloud login names no project, the pane SHALL ask for it with a single Project input (the only case where a project is typed). When the chosen method needs a host login that does not exist, the pane SHALL show the command that creates it, a copy action, and a Check again action that repeats the detection. For Amazon Bedrock the Profile input SHALL be a dropdown of the profiles found on the host, each with its region, and the region SHALL be taken from the chosen profile. When the host has no AWS profiles, the AWS-profile method SHALL NOT be offered, and the pane SHALL preselect the host-credentials method when the host has credentials, else the API-key method. A method that cannot work on this host is never offered as the default.

#### Scenario: gcloud login found
- **WHEN** the host has a gcloud login for project `rackinspect-prod` and the user opens Add Google Vertex AI
- **THEN** the gcloud-login method SHALL be preselected, the pane SHALL show `rackinspect-prod`, and the primary action SHALL be enabled

#### Scenario: gcloud login missing
- **WHEN** the user chooses the gcloud-login method and the host has no gcloud login
- **THEN** the pane SHALL show `gcloud auth application-default login` with a copy action and Check again, and the primary action SHALL be disabled
- **AND** after the user runs the command and chooses Check again, the pane SHALL show the found login

#### Scenario: gcloud login without a project
- **WHEN** the host has a gcloud login that names no project
- **THEN** the pane SHALL show one Project input, the primary action SHALL be disabled until it is filled, and saving SHALL set `GOOGLE_CLOUD_PROJECT` to the typed value

#### Scenario: No AWS profiles on the host
- **WHEN** the host has no AWS profiles and no AWS credentials, and the user opens Add Amazon Bedrock
- **THEN** the method dropdown SHALL NOT list the AWS-profile method and the API-key method SHALL be preselected

#### Scenario: AWS profiles listed
- **WHEN** the host's AWS config defines profiles `rackinspect` (region `eu-central-1`) and `default`
- **THEN** the Profile dropdown SHALL list both with their regions, and saving `rackinspect` SHALL set `AWS_PROFILE: "rackinspect"` and `AWS_REGION: "eu-central-1"`

#### Scenario: Wrong file selected
- **WHEN** the user selects a file that is not a service-account key
- **THEN** the pane SHALL show the server's reason under the Key file input and the primary action SHALL stay disabled

### Requirement: Vertex API key is checked on save
When an API key is saved for Google Vertex AI, the server SHALL check it in the background with one request that generates no content (a token count against the global endpoint); the save response SHALL NOT wait for it. The row SHALL report the check as pending, passed or failed. The pane SHALL re-read the status for at most 12 seconds; when the check is still pending then, the dialog SHALL close as saved and the row SHALL show the result once it arrives. A key Google refuses SHALL still be saved, and the pane and the row SHALL show Google's reason together with what to do: a key not bound to a service account is refused by Vertex AI, and a Gemini API key belongs under the Google (Gemini) provider.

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

### Requirement: Advanced variables
On every method where pi passes the stored `env` (see "Extra variables only where pi applies them"), the Edit state and the Add pane SHALL offer a collapsed Advanced section holding one `NAME=value` per line, where any variable can be added, changed or removed. A stored secret SHALL appear as its name followed by a fixed mask marker; a line still carrying the marker SHALL keep the stored value, a changed value SHALL replace it, and deleting the line SHALL remove it.

#### Scenario: Stored secret is replaceable, not readable
- **WHEN** the user opens Advanced on a row holding `MY_TOKEN`
- **THEN** it SHALL show a `MY_TOKEN` line with a masked value, and saving without touching that line SHALL NOT send `MY_TOKEN`

### Requirement: Row summary
A stored api-key row SHALL show its detected method and its non-secret values (such as project, location and key file name). When `piReady` is false it SHALL show a one-line warning text naming the missing fields, or saying pi cannot use the setup when nothing is missing. When the key check failed it SHALL show a one-line warning text with the check's reason. These are text lines in the row, not pills: api-key rows still render no health pill (`provider-connection-test`). A row pi can use SHALL show no warning.

#### Scenario: Row pi cannot use
- **WHEN** a Google Vertex AI row reports `piReady: false` and `missing: ["GOOGLE_CLOUD_LOCATION"]`
- **THEN** the row SHALL show a warning that the location is missing

#### Scenario: Row pi can use
- **WHEN** a row reports `piReady: true`
- **THEN** the row SHALL show its summary and no warning
