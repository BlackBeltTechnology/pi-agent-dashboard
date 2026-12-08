## ADDED Requirements

### Requirement: Scaffold tickets

`tix init --prefix <P>` SHALL create `tickets/` in the repository root from the package templates: `config.yaml` (with `prefix` set and no attachment configuration), `AGENTS.md` (from the guide template), `.frontmatter.yaml` (from the binding template), and `.schema/` per the format's schema-copy rule. It SHALL refuse to run inside a submodule. It SHALL never overwrite an existing file under `tickets/` or the workflow file, and SHALL report every file it skipped.

#### Scenario: Fresh repository
- **WHEN** `tix init --prefix T` runs in a repository without `tickets/`
- **THEN** `tickets/config.yaml` SHALL carry `prefix: T` and no `attachments` key, `tickets/.schema/` SHALL hold exactly the files the binding lists plus `binding@1.json`, each equal to the package file byte for byte, `result.created` SHALL list every file written, `result.skipped` SHALL be empty, and `tix validate` SHALL pass on the result

#### Scenario: Re-run keeps local edits
- **WHEN** `tix init` runs again after `config.yaml` was edited
- **THEN** `config.yaml` SHALL be unchanged, `result.skipped` SHALL list it and `result.created` SHALL not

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

`tix init` SHALL ensure the repository root `.gitignore` contains the lines `tickets/.lock`, `tickets/**/.*.tix-tmp`, `tickets/**/.DS_Store` and `tickets/**/Thumbs.db`, appending each only when absent.

#### Scenario: Idempotent ignore entries
- **WHEN** `tix init` runs twice
- **THEN** `.gitignore` SHALL contain each of the four lines exactly once

### Requirement: Git LFS tracking for attachments

`tix init` SHALL ensure the repository root `.gitattributes` contains `tickets/** text eol=lf` followed by `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text` and the root `.lfsconfig` contains `[lfs] fetchexclude = tickets/**`, adding each only when absent and preserving existing content, so clone, checkout and CI get attachment pointer files only. It SHALL NOT require `git-lfs` to be installed.

#### Scenario: Idempotent LFS entries
- **WHEN** `tix init` runs twice in a repository whose `.gitattributes` already holds other lines
- **THEN** `.gitattributes` SHALL keep those lines and contain the tracking line exactly once, and `.lfsconfig` SHALL contain `fetchexclude = tickets/**` exactly once under `[lfs]`

#### Scenario: eol line placed before an existing LFS line
- **WHEN** `.gitattributes` already holds the attachment LFS line but no `tickets/** text eol=lf` line, and `tix init` runs
- **THEN** the eol line SHALL be inserted directly before the LFS line, and each SHALL appear exactly once

#### Scenario: Init without git-lfs
- **WHEN** `tix init --prefix T` runs on a machine without `git-lfs`
- **THEN** it SHALL succeed and write both LFS entries

#### Scenario: Clone gets pointers only
- **WHEN** a repository set up by `tix init` with a committed attachment is cloned with `git-lfs` installed
- **THEN** the attachment path SHALL hold an LFS pointer file, not the content, until `tix fetch` pulls it

### Requirement: Separate LFS server

`tix init --lfs-url <url>` SHALL additionally ensure the root `.lfsconfig` `[lfs]` section contains `url = <url>` next to `fetchexclude`, merging into an existing `.lfsconfig` without dropping its other content, so git-lfs sends every LFS object of the repository to that server while the git repository stays where it is. Without `--lfs-url`, `tix init` SHALL write no `url` key and SHALL leave an existing `url` untouched.

#### Scenario: Init with a separate LFS server
- **WHEN** `tix init --prefix T --lfs-url https://lfs.example.com/o/r.git/info/lfs` runs in a repository without `.lfsconfig`
- **THEN** the `[lfs]` section of `.lfsconfig` SHALL contain `fetchexclude = tickets/**` and `url = https://lfs.example.com/o/r.git/info/lfs`, each exactly once

#### Scenario: Init without --lfs-url
- **WHEN** `tix init --prefix T` runs in a repository without `.lfsconfig`
- **THEN** `.lfsconfig` SHALL hold only the `[lfs]` section with `fetchexclude = tickets/**` and no `url` key

#### Scenario: Existing .lfsconfig merged
- **WHEN** the root `.lfsconfig` already holds other keys and `tix init --lfs-url <url>` runs
- **THEN** those keys SHALL be kept unchanged and `[lfs]` SHALL gain `url = <url>` and `fetchexclude = tickets/**`, each exactly once

#### Scenario: Comment character in the URL
- **WHEN** `tix init --lfs-url 'https://lfs.example.com/x#frag'` runs
- **THEN** it SHALL fail with `usage` and leave `.lfsconfig` unchanged

### Requirement: Existing LFS configuration preserved

An existing `fetchexclude` whose comma list lacks the literal `tickets/**` SHALL be extended to `<old>,tickets/**`, never duplicated; an existing `fetchinclude` SHALL be left alone. When `.gitattributes` tracks LFS paths outside `tickets/`, `tix init --lfs-url` SHALL warn that they move to that server.

#### Scenario: Existing fetchexclude extended
- **WHEN** `.lfsconfig` holds `fetchexclude = big/**` and `tix init` runs
- **THEN** `[lfs]` SHALL hold exactly one `fetchexclude` key with the value `big/**,tickets/**`

#### Scenario: Re-run keeps the LFS server
- **WHEN** `.lfsconfig` holds `url = https://lfs.example.com/r.git/info/lfs` and `tix init` runs without `--lfs-url`
- **THEN** `.lfsconfig` SHALL be byte-identical afterwards

#### Scenario: Other LFS content warned about
- **WHEN** `.gitattributes` tracks `*.psd filter=lfs` and `tix init --lfs-url <url>` runs
- **THEN** it SHALL succeed and warn that already-pushed `*.psd` objects become unfetchable unless copied to `<url>`

### Requirement: LFS URL is checked before it is written

`tix init --lfs-url` SHALL accept only an absolute `https` URL, or `http` whose host is exactly `127.0.0.1`, `[::1]` or `localhost`, without whitespace, control characters or `#;"\`, so the value cannot alter the committed `.lfsconfig`, else fail with `usage`. When `.lfsconfig` already holds a different `url`, `tix init` SHALL fail with `conflict` naming both URLs and write nothing; the same `url` again SHALL be a no-op.

#### Scenario: Unsafe URL rejected
- **WHEN** `tix init --lfs-url $'https://lfs.example.com/x\n[core]'` runs
- **THEN** it SHALL fail with `usage` (exit 2), name the invalid value and leave `.lfsconfig` unchanged

#### Scenario: Plain http to a remote host
- **WHEN** `tix init --lfs-url http://lfs.example.com/r.git/info/lfs` runs
- **THEN** it SHALL fail with `usage` and leave `.lfsconfig` unchanged, while `http://127.0.0.1:8080/r.git/info/lfs` SHALL be accepted

#### Scenario: Loopback host names
- **WHEN** `tix init --lfs-url` runs with `http://localhost:8080/r.git/info/lfs`, `http://[::1]:8080/r.git/info/lfs` or `http://127.0.0.2:8080/r.git/info/lfs`
- **THEN** the first two SHALL be accepted and `127.0.0.2` SHALL fail with `usage`

#### Scenario: Conflicting existing URL
- **WHEN** `.lfsconfig` holds `url = https://a.example.com/r.git/info/lfs` and `tix init --lfs-url https://b.example.com/r.git/info/lfs` runs
- **THEN** it SHALL fail with `conflict` naming both URLs and leave every file unchanged

#### Scenario: Same URL again
- **WHEN** `tix init --lfs-url <url>` runs and `.lfsconfig` already holds `url = <url>`
- **THEN** `.lfsconfig` SHALL be byte-identical afterwards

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
- **THEN** `tix init` SHALL leave it unchanged and list it in `result.skipped`

### Requirement: Reindex push failure

The push job SHALL try the fetch, reset, `tix index`, commit and push sequence at most three times; after the third failed push it SHALL pass with a `::warning::` annotation naming the failed reindex push.

#### Scenario: Reindex push keeps failing
- **WHEN** every push attempt of the push job is rejected
- **THEN** the job SHALL exit 0 after the third attempt and print a `::warning::` line naming the failed reindex push

### Requirement: Schema migration

`tix migrate [--to <N>]` SHALL migrate each frontmatter block and `config.yaml` through the format core's `migrate(kind, value, from, to)`, SHALL never rewrite an `events.jsonl` line (the format keeps every `event@N` valid and up-converts on read), SHALL add the new `event@N` to the events rule, re-derive, refresh `tickets/.schema/` and `.frontmatter.yaml`, and run `tix validate`. At the target version it SHALL change nothing. On failure it SHALL restore the tree (see "Migration failure").

#### Scenario: Already current
- **WHEN** `tix migrate` runs on a tree whose files all carry `@1` and the package's latest is `@1`
- **THEN** it SHALL succeed with `result.changed: false` and leave every file byte-identical, while a run that migrates files SHALL return `result.changed: true`

#### Scenario: Event lines untouched
- **WHEN** a test-only `event@2` exists and `tix migrate --to 2` runs on a tree whose `events.jsonl` lines are all `@1`
- **THEN** every `events.jsonl` SHALL be byte-identical, the events rule SHALL list `event@1.json` and `event@2.json`, and the tree SHALL validate

#### Scenario: Synthetic upgrade
- **WHEN** the package registers a test-only `@2` step for `ticket` and `tix migrate --to 2` runs
- **THEN** every `ticket.md` SHALL carry `schema: ticket/ticket@2`, `.schema/` SHALL contain `ticket@2.json` and no longer `ticket@1.json`, and `tix validate` SHALL pass

### Requirement: Migration failure

A failed `tix migrate` SHALL leave every file byte-identical to before and fail with `validation-failed` when a migration step or the final validation failed, or `io` for a filesystem error.

#### Scenario: Failed migration is restored
- **WHEN** `tix migrate --to 2` runs and a test-only `@2` step throws for one ticket, or a write fails with a filesystem error
- **THEN** every file SHALL be byte-identical to before, and it SHALL fail with `validation-failed` naming the ticket, or `io` for the write failure
