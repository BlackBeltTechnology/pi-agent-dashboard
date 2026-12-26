# Spec Delta

## MODIFIED Requirements

### Requirement: Values come from the host where possible
When the Add pane opens, it SHALL ask the server what the dashboard host already has for that provider and SHALL preselect the method the server suggests. For Google Vertex AI with a Google Cloud login on the host, the pane SHALL preselect the gcloud-login method, shown as "Google Cloud account". When Google Cloud accounts are signed in, it SHALL offer them by name and email with the default preselected, and SHALL fill the project from the chosen account; a saved setup SHALL keep using the chosen account when the default changes. An Application Default Credentials login SHALL stay selectable beside the accounts, and a stored setup that uses it SHALL keep it when edited. When only an Application Default Credentials login exists, it SHALL show that login's project, and its account when the login names one, with nothing to type. A filled value SHALL be overridable by writing the variable under Advanced. When the gcloud login names no project, the pane SHALL ask for it with a single Project input (the only case where a project is typed). When the chosen method needs a Google Cloud login that does not exist, the pane SHALL offer to sign in from the dashboard; only when the Google plugin is not available SHALL it show the command that creates the login, a copy action, and a Check again action that repeats the detection. For Amazon Bedrock the Profile input SHALL be a dropdown of the profiles found on the host, each with its region, and the region SHALL be taken from the chosen profile. When the host has no AWS profiles, the AWS-profile method SHALL NOT be offered, and the pane SHALL preselect the host-credentials method when the host has credentials, else the API-key method. A method that cannot work on this host is never offered as the default.

#### Scenario: gcloud login found
- **WHEN** the host has a gcloud login for project `rackinspect-prod` and the user opens Add Google Vertex AI
- **THEN** the gcloud-login method SHALL be preselected, the pane SHALL show `rackinspect-prod`, and the primary action SHALL be enabled

#### Scenario: gcloud login missing
- **WHEN** the user chooses the gcloud-login method, the host has no gcloud login and the Google plugin is not available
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

#### Scenario: Sign in from the Vertex pane
- **WHEN** no Google Cloud account is signed in, the Google plugin is available and the user signs in from the pane
- **THEN** the pane SHALL select the new account and its project, and the primary action SHALL be enabled without a terminal

#### Scenario: Account that is not the default
- **WHEN** `work` is the default and the user saves Vertex AI with the account `northwind`
- **THEN** Vertex AI requests SHALL use `northwind`, also after the default changes

#### Scenario: Stored default-credentials setup edited
- **WHEN** a stored Vertex setup uses the Application Default Credentials login, `work` is also signed in, and the user changes only the region
- **THEN** saving SHALL change only the region

#### Scenario: Chosen account signed out
- **WHEN** the account a saved Vertex setup uses is signed out
- **THEN** the provider row SHALL say that this account must be signed in again

### Requirement: Provider settings catalogue
The system SHALL ship one catalogue of provider settings shared by server and client. For each catalogued provider it SHALL list sign-in methods. Each method SHALL state whether an API key is required, optional or not used, and SHALL list its fields. Each field SHALL carry the variable name, a label, a kind (`text`, `secret`, `file`, `select` or `flag`), whether it is required, an optional one-of group, for `select` its options and default, and optionally the source it is filled from (a service-account key file, the host's gcloud login, a chosen Google Cloud account, or an AWS profile). A field MAY instead target the provider endpoint: such a field carries no variable name, is never written to the credential's `env`, and its value is turned into the provider `baseUrl` (see "Vertex API key reaches the chosen region").

#### Scenario: Vertex AI methods
- **WHEN** the catalogue is read for `google-vertex`
- **THEN** it SHALL offer the three methods pi's Vertex login offers: an API-key method listing an endpoint-targeting optional `Project` text field and `Region` select field (default `global`); a gcloud-login (Google Cloud account or Application Default Credentials) method requiring `GOOGLE_CLOUD_PROJECT`, filled from the host's gcloud login, and `GOOGLE_CLOUD_LOCATION`, and optionally carrying `GOOGLE_APPLICATION_CREDENTIALS` filled from the chosen Google Cloud account; and a key-file method requiring the `file` field `GOOGLE_APPLICATION_CREDENTIALS`, `GOOGLE_CLOUD_PROJECT` filled from that key file, and `GOOGLE_CLOUD_LOCATION`
- **AND** `GOOGLE_CLOUD_LOCATION` SHALL be a `select` field whose default is `global`

#### Scenario: All-or-nothing method
- **WHEN** the catalogue is read for `anthropic`
- **THEN** its workload-identity-federation method SHALL require `ANTHROPIC_FEDERATION_RULE_ID`, `ANTHROPIC_ORGANIZATION_ID` and `ANTHROPIC_IDENTITY_TOKEN_FILE` together, and SHALL list `ANTHROPIC_WORKSPACE_ID` and `ANTHROPIC_SERVICE_ACCOUNT_ID` as optional fields

#### Scenario: One-of requirement
- **WHEN** the catalogue is read for `azure`
- **THEN** `AZURE_OPENAI_BASE_URL` and `AZURE_OPENAI_RESOURCE_NAME` SHALL share one one-of group, so either one satisfies the requirement

### Requirement: Readiness is pi's verdict
For every stored api-key credential of a provider the server's pi runtime knows, the provider status SHALL report `piReady`: the result of that runtime's credential check for the provider, run when the status is requested and after every credential write. The dashboard SHALL NOT re-implement readiness rules. The check may consult the server's process environment and filesystem exactly as pi does (for Vertex, whether the key file exists); sessions running elsewhere may see a different environment. A row whose id is the `-api` twin of a provider SHALL be checked under the provider id pi knows. Each check SHALL be bounded by a timeout; a check that throws or times out, and a provider the server runtime does not know, SHALL carry no `piReady`. Results MAY be cached until the next credential write or until a credential file a stored setup points to appears, changes or disappears.

#### Scenario: Vertex setup pi cannot use
- **WHEN** `auth.json` holds `google-vertex` with `GOOGLE_CLOUD_PROJECT` and `GOOGLE_APPLICATION_CREDENTIALS`, and no location
- **THEN** the row SHALL report `piReady: false`

#### Scenario: Readiness fresh after a save
- **WHEN** a client saves the missing location for `google-vertex`
- **THEN** the save response SHALL carry the updated row with `piReady: true`

#### Scenario: Vertex setup pi can use
- **WHEN** project, location and an existing key file are stored for `google-vertex`
- **THEN** the row SHALL report `piReady: true`

#### Scenario: Credentials file removed
- **WHEN** a Google Vertex AI row is ready and the Google Cloud account it uses is signed out, in the dashboard or in a terminal
- **THEN** the next status SHALL report `piReady: false` for it without a credential write

### Requirement: Missing fields are explained
For a catalogued provider, the status SHALL report the detected sign-in method and, when `piReady` is false, the required variables of that method that are not set, with a one-of group counting as one requirement. Detection order: the key-required method when a key is stored; for `google-vertex`, the gcloud-login method when `GOOGLE_APPLICATION_CREDENTIALS` is the credentials file gcloud keeps for one signed-in account; otherwise the first method whose required fields are all set; otherwise the method sharing the most names with the stored `env`; when no method shares a name, no method and no missing list are reported.

#### Scenario: Location missing
- **WHEN** `auth.json` holds `google-vertex` with `GOOGLE_CLOUD_PROJECT` and `GOOGLE_APPLICATION_CREDENTIALS` pointing to a service-account key, no key, and pi reports it not ready
- **THEN** the row SHALL report the key-file method and `missing: ["GOOGLE_CLOUD_LOCATION"]`

#### Scenario: Google Cloud account stored
- **WHEN** `google-vertex` holds a project, a location and the credentials file gcloud keeps for `ben.miller@northwind-rail.com`
- **THEN** the row SHALL report the gcloud-login method, not the key-file method

### Requirement: Row summary
A stored api-key row SHALL show its detected method and its non-secret values (such as project, location and key file name). When `piReady` is false it SHALL show a one-line warning text, the first that applies: naming the missing fields; saying that the setup's Google Cloud account must be signed in again, when that account is signed out; saying pi cannot use the setup. When the key check failed it SHALL show a one-line warning text with the check's reason. These are text lines in the row, not pills: api-key rows still render no health pill (`provider-connection-test`). A row pi can use SHALL show no warning.

#### Scenario: Row pi cannot use
- **WHEN** a Google Vertex AI row reports `piReady: false` and `missing: ["GOOGLE_CLOUD_LOCATION"]`
- **THEN** the row SHALL show a warning that the location is missing

#### Scenario: Row pi can use
- **WHEN** a row reports `piReady: true`
- **THEN** the row SHALL show its summary and no warning

#### Scenario: Row with a Google Cloud account
- **WHEN** a Google Vertex AI row uses the account `ben.miller@northwind-rail.com`
- **THEN** its summary SHALL show the account's email and SHALL NOT show the credentials file's path
