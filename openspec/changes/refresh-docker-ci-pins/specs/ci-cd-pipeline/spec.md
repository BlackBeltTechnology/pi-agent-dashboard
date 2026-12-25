## ADDED Requirements

### Requirement: Third-party action and base-image updates are proposed automatically

`.github/dependabot.yml` SHALL declare a `github-actions` entry and a `docker` entry covering every Dockerfile directory. Each entry SHALL run weekly, group its updates and wait a cooldown of at least 7 days. Majors the repo pins on purpose SHALL be ignored (see scenarios). npm SHALL NOT be configured: its resolutions are governed pins.

#### Scenario: Missing ecosystem fails repo-lint

- **WHEN** `.github/dependabot.yml` is absent, or lacks a `github-actions` or a `docker` entry, or an entry has no `weekly` schedule or no cooldown
- **THEN** the Dependabot contract test SHALL fail, naming the missing ecosystem or setting

#### Scenario: npm entry is rejected

- **WHEN** `.github/dependabot.yml` declares an `npm` ecosystem entry
- **THEN** the Dependabot contract test SHALL fail, citing the governed-pin rule

#### Scenario: Every Dockerfile directory is covered

- **WHEN** a tracked file named `Dockerfile` or `Dockerfile.<suffix>` (not `.md`) exists in a directory
- **THEN** the `docker` entry's directories SHALL include that directory, or the Dependabot contract test SHALL fail naming it

#### Scenario: Node major stays on the supported line

- **WHEN** the `docker` entry has no `ignore` rule for `node` with `version-update:semver-major`, or the `github-actions` entry has none for `softprops/action-gh-release`
- **THEN** the Dependabot contract test SHALL fail, citing the Node 26 line or the release-asset dedupe
