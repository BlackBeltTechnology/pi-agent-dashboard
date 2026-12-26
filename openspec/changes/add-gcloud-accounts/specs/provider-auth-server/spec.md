# Spec Delta

## MODIFIED Requirements

### Requirement: Host detection for provider setup
The server SHALL expose `GET /api/provider-auth/detect?provider=<id>` behind the same network guard and route tier as the credential write. It SHALL report what the dashboard host already has for that provider and the method to preselect, read from the host account the server runs as and from the same locations pi checks: for `google-vertex`, whether the Application Default Credentials file pi reads exists (`GOOGLE_APPLICATION_CREDENTIALS` from the process environment, else `~/.config/gcloud/application_default_credentials.json`) and, when it does, its project (`quota_project_id`, else the active gcloud configuration's `core/project`) and its account when the file names one (`client_email`), plus the Google Cloud user accounts gcloud is signed in to on the host, each with its name, email, project and whether it is the default; for `amazon-bedrock`, the profile names in the AWS config file (`[profile <name>]` reported as `<name>`, `[default]` as `default`) with each profile's region, plus profile names found only in the credentials file (no region), and whether credentials are present in the process environment or a container/IRSA role. The response SHALL contain names, regions, project IDs and account emails only, never a key, token, secret or file contents. A provider with nothing to detect SHALL answer with no findings, not an error. Unreadable or malformed host files SHALL count as not found.

#### Scenario: gcloud login detected
- **WHEN** the host has an Application Default Credentials login whose project is `rackinspect-prod`
- **THEN** `GET /api/provider-auth/detect?provider=google-vertex` SHALL report that login with project `rackinspect-prod` and suggest the gcloud-login method

#### Scenario: AWS profiles detected
- **WHEN** the host's AWS config defines `[profile rackinspect]` with `region = eu-central-1` and `[default]`
- **THEN** the response for `amazon-bedrock` SHALL list both profiles with their regions
- **AND** it SHALL NOT contain any value from the AWS credentials file

#### Scenario: No AWS profiles
- **WHEN** the host has no AWS profiles and no AWS credentials
- **THEN** the response for `amazon-bedrock` SHALL list no profiles and suggest the API-key method

#### Scenario: Nothing on the host
- **WHEN** the host has no Application Default Credentials login and no signed-in Google Cloud account
- **THEN** the response for `google-vertex` SHALL report no login and suggest the key-file method

#### Scenario: Detection refused off-tier
- **WHEN** a client without the credential-write tier calls the detect endpoint
- **THEN** the server SHALL refuse it as it refuses the credential write

#### Scenario: Several Google Cloud accounts
- **WHEN** gcloud is signed in to `work` (default) and `northwind`, and there is no Application Default Credentials login
- **THEN** the response for `google-vertex` SHALL list both, mark `work` as the default and suggest the gcloud-login method
- **AND** it SHALL NOT contain any token or credential value
