## ADDED Requirements

### Requirement: A published release can be re-announced on demand

The repository SHALL provide `.github/workflows/announce-release.yml`, triggered only by `workflow_dispatch` with a required `tag` input, that posts an already-published, non-prerelease GitHub Release to the `DISCORD_RELEASE_WEBHOOK` webhook through `scripts/discord-release-announce.mjs`, with the same message format and `allowed_mentions` as the `discord-announce` job. It checks the tag, then the release, then the secret, in that order.

#### Scenario: Release finished outside publish.yml is announced

- **WHEN** an operator dispatches the workflow with the tag of a release that is published and not a prerelease
- **THEN** the release body SHALL be posted to Discord as the `discord-announce` job would post it
- **AND** every posted message SHALL carry `allowed_mentions: { "parse": [] }`

#### Scenario: Malformed tag input is rejected before use

- **WHEN** the `tag` input does not match `^v[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.-]+)?$`
- **THEN** the run SHALL fail without calling `gh` or Discord
- **AND** the input SHALL reach the shell only through an environment variable; no `run:` script SHALL contain `${{ inputs.`, `${{ github.event.inputs.` or `${{ secrets.`

#### Scenario: Draft, prerelease or missing release is refused

- **WHEN** the named release is a prerelease, is a draft, or cannot be read with the job's token (drafts are not visible to a read-only token)
- **THEN** the run SHALL exit non-zero with a message naming the reason ("prerelease", or "not found or still a draft") and SHALL NOT contact Discord
- **AND** this SHALL hold whether or not the webhook secret is set

#### Scenario: Secret unset skips cleanly

- **WHEN** the tag names a published, non-prerelease release and the `DISCORD_RELEASE_WEBHOOK` secret is unset
- **THEN** the run SHALL log a skip message and exit 0 without contacting Discord

#### Scenario: Discord failure turns the run red without leaking the webhook

- **WHEN** Discord returns a non-2xx, non-429 status
- **THEN** the run SHALL exit non-zero with Discord's status and response body
- **AND** the webhook URL SHALL NOT appear in the run log or on any command line; it reaches the script only through an environment variable

#### Scenario: Workflow holds no write permission

- **WHEN** the `announce-release` workflow contract test parses `announce-release.yml`
- **THEN** its job SHALL have effective permissions of exactly `contents: read`, SHALL NOT restore a cache and SHALL NOT be `continue-on-error`
