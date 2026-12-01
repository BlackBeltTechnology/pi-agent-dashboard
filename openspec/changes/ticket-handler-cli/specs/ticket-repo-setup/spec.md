## ADDED Requirements

### Requirement: Scaffold tickets

`tix init --prefix <P> [--bucket <B>]` SHALL create `tickets/` in the repository root from the package templates: `config.yaml` (with `prefix` and attachment `bucket` set), `AGENTS.md` (from the guide template), `.frontmatter.yaml` (from the binding template), and `.schema/` holding byte-identical copies of the package's schemas. It SHALL refuse to run inside a submodule. It SHALL never overwrite an existing file under `tickets/` or the workflow file, and SHALL report every file it skipped.

#### Scenario: Fresh repository
- **WHEN** `tix init --prefix T --bucket acme-tickets` runs in a repository without `tickets/`
- **THEN** `tickets/config.yaml` SHALL carry `prefix: T` and bucket `acme-tickets`, `tickets/.schema/` SHALL equal the package `schemas/` byte for byte, and `tix validate` SHALL pass on the result

#### Scenario: Re-run keeps local edits
- **WHEN** `tix init` runs again after `config.yaml` was edited
- **THEN** `config.yaml` SHALL be unchanged and the result SHALL list it as skipped

#### Scenario: Inside a submodule
- **WHEN** `tix init` runs with the cwd inside a submodule
- **THEN** it SHALL fail with `usage` and create nothing

### Requirement: kb frontmatter configuration

On every run, `tix init` and `tix migrate` SHALL re-derive `frontmatter.searchableKeys` and `frontmatter.facetKeys` from the current `tickets/config.yaml` through `kbFrontmatterConfig(config, existing)` into `.pi/dashboard/knowledge_base.json`, preserving every other key and existing facet. `tix validate` SHALL warn when derived keys are missing.

#### Scenario: Relations added after init
- **WHEN** `tix init` ran with the template config, then `config.yaml` gained the relation pair `duplicates`/`is_duplicated_by`, and `tix init` runs again
- **THEN** `frontmatter.facetKeys` SHALL include `duplicates` and `is_duplicated_by`

#### Scenario: Existing kb config preserved
- **WHEN** `.pi/dashboard/knowledge_base.json` already holds a `sources` entry
- **THEN** after `tix init` the `sources` entry SHALL be unchanged and `frontmatter.facetKeys` SHALL include `rank` typed `number` and one key per relation direction in `config.yaml`

### Requirement: Tool files ignored

`tix init` SHALL ensure the repository root `.gitignore` contains the lines `tickets/.lock` and `tickets/**/.*.tix-tmp`, appending each only when absent.

#### Scenario: Idempotent ignore entries
- **WHEN** `tix init` runs twice
- **THEN** `.gitignore` SHALL contain each of the two lines exactly once

### Requirement: Generated CI workflow

Unless `--no-ci`, `tix init` SHALL write `.github/workflows/tickets.yml` when absent. Its pull-request job SHALL run on every PR without a path filter and run `tix validate --base` against the PR base, passed through `env`, with read-only permissions. Its push job SHALL run on the default branch (`--branch`, else `origin/HEAD`), run `tix index` and commit `chore(tickets): reindex` only when `index.md` changed. Both SHALL pin the `tix` version that ran `init`.

#### Scenario: Workflow pins the package version
- **WHEN** `tix init` from package version `1.4.0` writes the workflow
- **THEN** every `tix` invocation in it SHALL resolve to `@blackbelt-technology/pi-dashboard-ticket-cycle@1.4.0`

#### Scenario: Reindex commits only on change
- **WHEN** a squash merge to the default branch changes no ticket
- **THEN** the push job SHALL create no commit

#### Scenario: Least privilege
- **WHEN** the workflow file is read
- **THEN** the pull-request job SHALL declare `contents: read` and only the push job SHALL declare `contents: write`

#### Scenario: Base ref never interpolated into a script
- **WHEN** the workflow file is read
- **THEN** no `run:` step SHALL contain `${{ github.base_ref }}`; the value SHALL reach it only through an `env:` entry

#### Scenario: Required check never pending
- **WHEN** a PR changes no file under `tickets/`
- **THEN** the pull-request job SHALL still run and pass

#### Scenario: Existing workflow kept
- **WHEN** `.github/workflows/tickets.yml` already exists
- **THEN** `tix init` SHALL leave it unchanged and list it as skipped

### Requirement: Schema migration

`tix migrate [--to <N>]` SHALL migrate each frontmatter block, each `events.jsonl` line separately and `config.yaml` through the format core's `migrate(kind, value, from, to)`, re-derive, refresh `tickets/.schema/` and `.frontmatter.yaml`, and run `tix validate`. At the target version it SHALL change nothing. On failure it SHALL restore the tree.

#### Scenario: Already current
- **WHEN** `tix migrate` runs on a tree whose files all carry `@1` and the package's latest is `@1`
- **THEN** it SHALL succeed, report no change and leave every file byte-identical

#### Scenario: Mixed-version event lines
- **WHEN** a test-only `event@2` step exists and `events.jsonl` holds lines of both versions
- **THEN** `tix migrate --to 2` SHALL migrate only the `@1` lines and the tree SHALL validate

#### Scenario: Synthetic upgrade
- **WHEN** the package registers a test-only `@2` step for `ticket` and `tix migrate --to 2` runs
- **THEN** every `ticket.md` SHALL carry `schema: ticket/ticket@2`, `.schema/` SHALL contain `ticket@2.json`, and `tix validate` SHALL pass
