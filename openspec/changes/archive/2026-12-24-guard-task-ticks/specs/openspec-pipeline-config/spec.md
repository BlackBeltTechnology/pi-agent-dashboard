# Spec Delta

## MODIFIED Requirements

### Requirement: Pipeline settings live in one versioned project file

A project SHALL configure the pipeline in `.pi/openspec-pipeline.json` with
`"version": 1`, validated against the JSON Schema shipped in the package. The file
SHALL accept exactly these keys (the shipped JSON Schema and this list are kept
identical by a test):

- `version`;
- `git`: `remote`, `baseBranch`, `baseRef`, `branchTemplate`, `commitTemplate`, `integrate` (`merge|none`), `conflictRecipes[]`, `pushInPlace`;
- `isolation`: `mode` (`worktree|branch|in-place`), `worktreeDir`, `worktreePrefix`;
- `openspec`: `changesDir`, `archiveDir`, `specsDir`;
- `tests`: `framework`, `levels.<name>` with `glob`, `cmd`, `needsHarness`, `category`;
- `harness`: `enabled`, `up`, `down`, `stateFile`, `portKey`;
- `verify`: `test`, `build`, `failPattern`;
- `gates`: `enforcers[]`, `codeql` (`enabled`, `cmd`, `script`, `baselineFile`), `deps` (`enabled`), `specCollateral`, `staleChangeDirs`;
- `review`: `local` (`enabled`, `model`, `agent`, `rubricPath`, `timeoutMs`, `maxRounds`), `planModels[]`, `remote` (`engine` `coderabbit|none`, `enabled`, `botLogins[]`);
- `forge`: `kind` (`github|gitlab|none`), `cli`, `pr`, `mergeStrategy`, `deleteBranch`, `ciTools` (`listRuns`, `showFailedRun`);
- `mockups`: `enabled`, `indexFile`, `cli`;
- `docs`: `enabled`, `path`;
- `dashboard`: `url`; `interactive`: `minBriefChars`; `defer`: `legacyKeywords[]`; `postShip`: `faqMine` (`envFlag`);
- `tasks`: `tickGuard` (`block|warn|off`).

A `tests.levels.<name>.category` is one of `L1|L2|L3|electron|ci` and defaults to
the level name when that is one of those five, else `unit`→`L1`, `smoke`→`L2`,
`e2e`→`L3`; it is how a manifest `level` value maps to a configured level. A level
whose name is none of those eight and that sets no `category` is a config error
naming `tests.levels.<name>.category` and asking for an explicit category
(`L1|L2|L3|electron|ci`); the resolver never guesses one.

#### Scenario: Unnamed level needs an explicit category
- **GIVEN** a level named `integration` with no `category`
- **WHEN** `openspec-pipeline config --json` runs
- **THEN** it exits non-zero naming `tests.levels.integration.category` and listing `L1|L2|L3|electron|ci`

#### Scenario: Unknown key is an error
- **GIVEN** a config containing `"isolaton": {}`
- **WHEN** `openspec-pipeline config --json` runs
- **THEN** it exits non-zero naming `isolaton` as an unknown key

#### Scenario: Every key the pipeline consumes is accepted
- **GIVEN** a config setting `git.pushInPlace`, `review.remote.botLogins`, `gates.codeql.baselineFile`, `gates.deps.enabled`, `mockups.indexFile`, `harness.stateFile` and `forge.ciTools`
- **WHEN** `openspec-pipeline config --json` runs
- **THEN** it exits 0 and none of those keys is reported unknown

#### Scenario: Missing file
- **WHEN** the resolver runs in a project without `.pi/openspec-pipeline.json`
- **THEN** it exits with code 3 and a message naming the `setup-openspec-pipeline` skill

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
`defer.legacyKeywords`, `tasks.tickGuard`), so a change to any other key requires new trust.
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

#### Scenario: Tick guard mode does not affect trust
- **GIVEN** a trusted config
- **WHEN** `tasks.tickGuard` is added, changed or removed, or the package is updated to a version that knows the key
- **THEN** `commandsHash` is unchanged and the config stays trusted
