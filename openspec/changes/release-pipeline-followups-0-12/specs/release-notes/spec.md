## ADDED Requirements

### Requirement: A published release can be re-announced on demand

The repository SHALL provide `.github/workflows/announce-release.yml`, triggered only by `workflow_dispatch` with a required `tag` input, that posts an already-published, non-prerelease GitHub Release to the `DISCORD_RELEASE_WEBHOOK` webhook through `scripts/discord-release-announce.mjs`, with the same message format and `allowed_mentions` as the `discord-announce` job.

#### Scenario: Release finished outside publish.yml is announced

- **WHEN** an operator dispatches the workflow with `tag` = `v0.12.0` and that release is published and not a prerelease
- **THEN** the release body SHALL be posted to Discord as the `discord-announce` job would post it
- **AND** every posted message SHALL carry `allowed_mentions: { "parse": [] }`

#### Scenario: Malformed tag input is rejected before use

- **WHEN** the `tag` input does not match `^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$`
- **THEN** the run SHALL fail without calling `gh` or Discord
- **AND** the input SHALL reach the shell only through an environment variable, never interpolated into the script text

#### Scenario: Draft or prerelease is refused

- **WHEN** the named release is a draft or a prerelease
- **THEN** the run SHALL exit non-zero with a message naming the reason and SHALL NOT contact Discord

#### Scenario: Secret unset skips cleanly

- **WHEN** the `DISCORD_RELEASE_WEBHOOK` secret is unset
- **THEN** the run SHALL log a skip message and exit 0 without contacting Discord

#### Scenario: Workflow holds no write permission

- **WHEN** the workflow-token-cache contract test parses `announce-release.yml`
- **THEN** its job SHALL have effective permissions of exactly `contents: read` and SHALL NOT restore a cache
