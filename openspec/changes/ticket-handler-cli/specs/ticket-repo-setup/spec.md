## ADDED Requirements

### Requirement: Scaffold tickets

`tix init --prefix <P>` SHALL create `tickets/` in the repository root from the package templates: `config.yaml` (with `prefix` set, no attachment configuration), `AGENTS.md` (guide template), `.frontmatter.yaml` (binding template, one `.schema/<kind>.json` per rule) and `.schema/` with the package's initial unversioned `<kind>.json` per kind. It SHALL refuse to run inside a submodule, never overwrite an existing file under `tickets/` or the workflow file, and report every file it skipped.

#### Scenario: Fresh repository
- **WHEN** `tix init --prefix T` runs in a repository without `tickets/`
- **THEN** `tickets/config.yaml` SHALL carry `prefix: T`, no `attachments` key and the package template workflow (`workflow.states` `backlog`, `todo`, `in-progress`, `in-review`, `done`, `not-planned`, `duplicate`; `initial: backlog`, `start: in-progress`, `ready: todo`; no `transitions`), `tickets/.schema/` SHALL hold exactly `guide.json`, `index.json`, `ticket.json`, `relations.json`, `comments.json`, `attachments.json`, `event.json`, `config.json` and `binding.json`, each equal to the package's `schemas/` file byte for byte, every `.frontmatter.yaml` rule SHALL name one `.schema/<kind>.json`, `result.created` SHALL list every file written, `result.skipped` SHALL be empty, and `tix validate` SHALL pass on the result

#### Scenario: Re-run keeps local edits
- **WHEN** `tix init` runs again after `config.yaml` was edited
- **THEN** `config.yaml` SHALL be unchanged, `result.skipped` SHALL list it and `result.created` SHALL not

#### Scenario: Inside a submodule
- **WHEN** `tix init` runs with the cwd inside a submodule
- **THEN** it SHALL fail with `usage` and create nothing

### Requirement: Repo-owned schemas and tool version

After `init` the repo schemas are the repo's own: a re-run SHALL never refresh them from a newer package. `init` SHALL write no tool-version marker into the tree; the generated CI workflow's version pin decides which `tix` checks it.

#### Scenario: Re-run keeps a changed repo schema
- **WHEN** an authorised PR changed `tickets/.schema/ticket.json` and `tix init` from a newer package version runs
- **THEN** `ticket.json` SHALL be byte-identical and listed in `result.skipped`, and no file under `tickets/` SHALL hold the package version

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

#### Scenario: Import label enables allowImport
- **WHEN** a pull request carries the label `tix-import`
- **THEN** the pull-request job SHALL run `tix validate --base` with `--allow-import`, taking the label through `env`, and without the label SHALL omit the flag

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

### Requirement: Required code-owner gating

`tix init` SHALL state, as a required setup step, that only authorised people change `tickets/config.yaml`, `tickets/.schema/`, `tickets/.frontmatter.yaml`, `CODEOWNERS` and the ticket CI workflow, enforced by the git host: `CODEOWNERS` covering those paths plus branch protection "Require review from Code Owners" on the default branch. It SHALL never write `CODEOWNERS`. `people` in `config.yaml` SHALL stay separate from `CODEOWNERS`.

#### Scenario: Gating missing on a fresh repository
- **WHEN** `tix init --prefix T --json` runs in a repository without `CODEOWNERS`
- **THEN** it SHALL succeed, `result.gating.missing` SHALL list `tickets/config.yaml`, `tickets/.schema/`, `tickets/.frontmatter.yaml`, `CODEOWNERS` and `.github/workflows/tickets.yml`, stderr SHALL warn naming "Require review from Code Owners", and no `CODEOWNERS` file SHALL be created

### Requirement: Gating check

`tix init` SHALL check the first `CODEOWNERS` found in the order the git host uses (`.github/CODEOWNERS`, then root `CODEOWNERS`, then `docs/CODEOWNERS`), and only that file: each gated path whose last matching pattern names no owner SHALL be listed in `result.gating.missing` with a warning, never a failure. Branch protection, outside the repository, SHALL be reported as `result.gating.branchProtection: "unchecked"`.

#### Scenario: Gating covered
- **WHEN** `.github/CODEOWNERS` assigns `@org/ticket-admins` to `/tickets/config.yaml`, `/tickets/.schema/`, `/tickets/.frontmatter.yaml`, `/.github/CODEOWNERS` and `/.github/workflows/tickets.yml`, and `tix init --prefix T --json` runs
- **THEN** `result.gating.missing` SHALL be empty, `result.gating.branchProtection` SHALL be `unchecked`, and `.github/CODEOWNERS` SHALL be byte-identical

#### Scenario: Owner removed by a later pattern
- **WHEN** `CODEOWNERS` assigns `/tickets/ @org/ticket-admins` and a later line `/tickets/.schema/` names no owner
- **THEN** `result.gating.missing` SHALL list `tickets/.schema/`
