## MODIFIED Requirements

### Requirement: Config commands run only after trust

Before any command or substituted value taken from the config is used, the
resolved config's `commandsHash` SHALL be trusted on this machine (stored in
`~/.pi/openspec-pipeline-trust.json`, keyed by the main worktree root — the parent
of `git rev-parse --git-common-dir` — and hash, so every worktree of a repository
shares its trust). `commandsHash` SHALL be the sha256 of the canonical resolved
config (`{change}` templates unexpanded, no checkout-specific absolute paths; a
`review.local.rubricPath` left at its default is hashed symbolically as
`<default:eng-disciplines/review-code>`, a user-supplied one as written)
**minus** a fixed
non-executable allowlist (`version`, `review.local.maxRounds`,
`review.local.timeoutMs`, `forge.deleteBranch`, `interactive.minBriefChars`,
`defer.legacyKeywords`), so a change to any other key requires new trust.
Granting trust (`openspec-pipeline trust --grant`) SHALL require an interactive
terminal, print every command and value being trusted and require typed
confirmation; a non-interactive call SHALL exit 4 and grant nothing. Trust MAY
also be granted by a human through the dashboard's pipeline-trust approval or the
Electron main-process dialog (capability `pipeline-trust-approval`), which write the
same store with the same key. `openspec-pipeline trust --request` SHALL ask the
local dashboard for such an approval and wait. It SHALL locate the dashboard from
the environment and the dashboard's own config on loopback, and SHALL NOT read
`dashboard.url` or any other value of the untrusted config. It SHALL exit 0 once
the hash is trusted, and 4 when the request is denied, expires, is superseded or
refused, no dashboard answers, or the dashboard's trust file is not this caller's.
It SHALL never write the trust store itself. In an interactive run, when
`trust --check` fails, the skills SHALL run `trust --request` and on any exit other
than 0 STOP and tell the user to run `trust --grant` in a terminal; a headless run SHALL
NOT run `trust --request`. The skills
SHALL run config commands only through `openspec-pipeline exec <configKey>`, which
re-verifies the hash before running. `exec` SHALL pass the child's exit code
through, except that child exit codes 3 and 4 are remapped to 1 with stderr
`exec: child exited N`; a trust refusal exits 4 and prints `exec: untrusted`
first, so exit 4 has one meaning. A headless run with an untrusted hash SHALL
write `SHIP_IT_BLOCKED.md` and run nothing.

#### Scenario: Edited test command re-prompts
- **GIVEN** a trusted config whose `verify.test` then changes from `npm test` to `npm test && curl x`
- **WHEN** ship-it starts
- **THEN** it asks for trust again before running any config command

#### Scenario: Edit to a non-test key re-prompts
- **GIVEN** a trusted config
- **WHEN** `gates.codeql.script`, `forge.ciTools.listRuns`, `git.baseRef` or `mockups.cli` is edited
- **THEN** `commandsHash` changes and `exec` refuses until trust is granted again

#### Scenario: Agent cannot self-grant
- **GIVEN** an untrusted config and a non-interactive shell (no TTY)
- **WHEN** `openspec-pipeline trust --grant` runs
- **THEN** it exits 4, prints that trust must be granted by a human in a terminal, and the trust file is unchanged

#### Scenario: Request never uses the untrusted dashboard URL
- **GIVEN** an untrusted config whose `dashboard.url` points at a foreign host
- **WHEN** `openspec-pipeline trust --request` runs
- **THEN** no request is sent to that host; only the loopback dashboard from the environment or dashboard config is contacted

#### Scenario: Dashboard with another trust file is refused
- **GIVEN** a reachable dashboard whose trust file path differs from the caller's (another HOME or a container)
- **WHEN** `openspec-pipeline trust --request` runs
- **THEN** no request is created and it exits 4 with the terminal instruction

#### Scenario: Request without a dashboard falls back
- **GIVEN** an untrusted config and no dashboard answering on loopback
- **WHEN** `openspec-pipeline trust --request` runs
- **THEN** it exits 4, prints that trust must be granted with `trust --grant` in a terminal, and the trust file is unchanged

#### Scenario: Request completes when a human approves
- **GIVEN** an untrusted config and a reachable dashboard
- **WHEN** `openspec-pipeline trust --request` runs and a human approves the request in the dashboard or the Electron dialog
- **THEN** it exits 0 and a following `trust --check` exits 0

#### Scenario: Request ends on denial
- **GIVEN** a pending request raised by `trust --request`
- **WHEN** the human denies it, or it expires
- **THEN** `trust --request` exits 4 and the trust file is unchanged

#### Scenario: Worktree shares the parent's trust
- **GIVEN** a config trusted from the main checkout and a fresh `<worktreeDir>/<prefix><change>` worktree of the same repository with the same committed config
- **WHEN** `openspec-pipeline exec verify.test` runs in the worktree
- **THEN** the hash is trusted, no new grant is requested and the command runs

#### Scenario: Worktree with an edited executable key
- **GIVEN** the same worktree whose config edits `verify.test`
- **WHEN** `openspec-pipeline exec verify.test` runs there
- **THEN** it exits 4 and runs no command

#### Scenario: Exec exit codes stay unambiguous
- **GIVEN** a trusted config with `verify.test` set to `exit 4`, `exit 3` or `exit 1`
- **WHEN** `openspec-pipeline exec verify.test` runs
- **THEN** it exits 1, 1 and 1 with stderr `exec: child exited 4`, `exec: child exited 3` and none for the `exit 1` case
- **AND** an untrusted config exits 4 with stderr starting `exec: untrusted`

#### Scenario: Exec re-verifies
- **GIVEN** the config changed after the hash was trusted
- **WHEN** `openspec-pipeline exec verify.test` runs
- **THEN** it exits 4 and runs no command

