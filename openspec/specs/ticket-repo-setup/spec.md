# ticket-repo-setup Specification

## Purpose
Define how a repository is brought under tickets: the scaffolded `tickets/` tree with its initial schemas, the ignore entries, and the Git attributes and Git LFS settings that ticket files and attachments need.

## Requirements

### Requirement: Scaffold tickets

`tix init --prefix <P>` SHALL create `tickets/` in the repository root from the package templates: `config.yaml` (with `prefix` set, no attachment configuration), `AGENTS.md` (guide template), `.frontmatter.yaml` (binding template, one `.schema/<kind>.json` per rule) and `.schema/` with the package's initial unversioned `<kind>.json` per kind. It SHALL refuse to run inside a submodule, never overwrite an existing file under `tickets/`, and report every file it skipped.

#### Scenario: Fresh repository
- **WHEN** `tix init --prefix T` runs in a repository without `tickets/`
- **THEN** `tickets/config.yaml` SHALL carry `prefix: T`, no `tix` key, no `attachments` key and the package template workflow (`workflow.states` `backlog`, `todo`, `in-progress`, `in-review`, `done`, `not-planned`, `duplicate`; `initial: backlog`, `start: in-progress`, `ready: todo`; no `transitions`), `tickets/.schema/` SHALL hold exactly `guide.json`, `ticket.json`, `relations.json`, `comments.json`, `attachments.json`, `event.json`, `config.json` and `binding.json`, each equal to the package's `schemas/` file byte for byte, every `.frontmatter.yaml` rule SHALL name one `.schema/<kind>.json`, `result.created` SHALL list every file written, `result.skipped` SHALL be empty, and `tix validate` SHALL pass on the result

#### Scenario: Re-run keeps local edits
- **WHEN** `tix init` runs again after `config.yaml` was edited
- **THEN** `config.yaml` SHALL be unchanged, `result.skipped` SHALL list it and `result.created` SHALL not

#### Scenario: Inside a submodule
- **WHEN** `tix init` runs with the cwd inside a submodule
- **THEN** it SHALL fail with `usage` and create nothing

### Requirement: Repo-owned schemas and tool version

After `init` the repo schemas are the repo's own: a re-run SHALL never refresh them from a newer package. `tix` SHALL NOT record or require a version in the tree; the consuming repo chooses the version through npm, and the package README SHALL document both forms (devDependency with lockfile; `npx -y -p <pkg>@<version> tix`) and that a version needing a schema change is adopted together with the `tickets/.schema/` edit in one commit.

#### Scenario: Re-run keeps a changed repo schema
- **WHEN** a PR changed `tickets/.schema/ticket.json` and `tix init` from a newer package version runs
- **THEN** `ticket.json` SHALL be byte-identical and listed in `result.skipped`, and `config.yaml` SHALL be unchanged

#### Scenario: No version in the tree
- **WHEN** `tix init --prefix T` from package version `1.4.0` runs in a repository without `tickets/`, then `tix validate` from version `1.5.0` with the same schemas runs
- **THEN** no file under `tickets/` SHALL carry the package version, and `tix validate` SHALL exit 0

### Requirement: Tool files ignored

`tix init` SHALL ensure the repository root `.gitignore` contains the lines `tickets/.lock`, `tickets/**/.*.tix-tmp`, `tickets/**/.DS_Store` and `tickets/**/Thumbs.db`, appending each only when absent.

#### Scenario: Idempotent ignore entries
- **WHEN** `tix init` runs twice
- **THEN** `.gitignore` SHALL contain each of the four lines exactly once

### Requirement: Git LFS tracking for attachments

`tix init` SHALL ensure the repository root `.gitattributes` contains `tickets/** text eol=lf`, `tickets/*/events.jsonl merge=union` and, after them, `tickets/*/attachments/** filter=lfs diff=lfs merge=lfs -text` and the root `.lfsconfig` contains `[lfs] fetchexclude = tickets/**`, adding each only when absent and preserving existing content, so clone and checkout get attachment pointer files only. It SHALL NOT require `git-lfs` to be installed.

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
- **WHEN** `.lfsconfig` holds `url = https://lfs.example.com/r.git/info/lfs` and `fetchexclude = tickets/**`, and `tix init` runs without `--lfs-url`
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
- **WHEN** `tix init --lfs-url <url>` runs and `.lfsconfig` already holds `url = <url>` and `fetchexclude = tickets/**`
- **THEN** `.lfsconfig` SHALL be byte-identical afterwards
