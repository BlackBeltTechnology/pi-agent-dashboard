## MODIFIED Requirements

### Requirement: Project-init MAY initialize OpenSpec for coding profiles

When the selected profile is `coding` (an OpenSpec-enabled profile), the skill SHALL determine the target's OpenSpec state and act per this table:

| Condition (first match wins) | Mode | Action |
|---|---|---|
| Dashboard config exists but cannot be read or parsed, or a present OpenSpec setting has the wrong type | `skip` | No prompt, no command; warn that OpenSpec state could not be determined. |
| OpenSpec disabled in the dashboard config, or the target listed in its OpenSpec opt-out directories | `skip` | No prompt, no command; note that OpenSpec is disabled/opted out for this directory. |
| Target is inside a git repository AND (git placement cannot be determined, OR it is a linked worktree — its canonical git dir differs from its canonical git common dir — OR it is not the checkout's top-level directory) | `skip` | No prompt, no command; note why (inherited from main checkout / not the checkout root / git placement undetermined). |
| `openspec/` absent, and the dashboard config sets OpenSpec's fleet-level initialization offer to off | `skip` | No prompt, no command. |
| `openspec/` absent | `offer` | Opt-in `ask_user` (confirm). On confirmation run the init. |
| `openspec/` present, OpenSpec skills absent | `repair` | No question. Disclose the repair in the pre-write preview, then run the init after the user confirms the preview. |
| both present | `skip` | No prompt, no command. |

An ABSENT dashboard config, or an absent OpenSpec setting within it, SHALL take the dashboard default (enabled, no opt-outs, offer on). Opt-out matching SHALL use the same path normalization the dashboard uses for opt-out directories (normalized separators and trailing separators, case-insensitive except on Linux), applied to the target's absolute path. A target that is not inside a git repository SHALL NOT be skipped by the git-placement row.

The pre-write preview's confirmation SHALL serve as the explicit confirmation for the `repair` mode's overwrite: the repair SHALL NOT run unless the user confirmed the preview that disclosed it.

In `repair` the user already chose OpenSpec, so the skill SHALL complete the wiring rather than ask again.

For both modes, the pre-write preview SHALL disclose the command's side effects: generated `openspec-*` skills are written to the command's skill folder (replacing old ones, also in `.pi/skills/`), and — when legacy OpenSpec wiring is detected using the same legacy-artifact rules as the dashboard's OpenSpec initialization endpoint (root agent-config files containing both OpenSpec marker comments; the legacy OpenSpec command directories; `openspec-`/`opsx-` prefixed files in the legacy command-file directories) — that those marker blocks may be removed and those legacy commands may be deleted, naming each detected path; that the CLI may remove other legacy OpenSpec files; and that it may migrate OpenSpec's global configuration.

Skills are present when `openspec-explore/` is in `.agents/skills/`, `.pi/skills/` or `~/.agents/skills/`. Both modes SHALL run `openspec init --tools pi --force --scope project` (folder `.agents/skills/`); without `--scope project` when `init` help lacks it (`.pi/skills/`); `openspec init --tools pi` when the config sets `skillsScope: global` (`~/.agents/skills/`). OpenSpec commands SHALL run non-interactively. After the command the skill SHALL verify exit 0 AND the skills in that folder. A non-zero exit, a missing `openspec` binary, or still-missing skills SHALL warn the user — listing what that folder contains — without failing the scaffold. Non-coding / OpenSpec-off profiles SHALL NOT offer, repair, or run any OpenSpec step.

#### Scenario: Coding profile offers OpenSpec init

- **GIVEN** the user selected the `coding` profile and no `openspec/` directory exists
- **WHEN** the skill runs
- **THEN** it SHALL ask whether to initialize OpenSpec
- **AND** on confirmation SHALL run it non-interactively and verify success

#### Scenario: OpenSpec present but not wired into pi is repaired without a prompt

- **GIVEN** the user selected the `coding` profile
- **AND** `openspec/` exists but the OpenSpec skills are absent
- **AND** the directory is not opted out and OpenSpec is enabled
- **WHEN** the skill runs
- **THEN** it SHALL NOT ask whether to initialize OpenSpec
- **AND** the pre-write preview SHALL list the OpenSpec repair and its side effects
- **AND** after the preview is confirmed it SHALL run that command non-interactively
- **AND** it SHALL verify `openspec-explore/` exists afterwards in the skill folder the preview named

#### Scenario: Opted-out directory is never repaired

- **GIVEN** `openspec/` exists, the OpenSpec skills are absent, and the directory is listed in the dashboard's OpenSpec opt-out directories
- **WHEN** the skill runs
- **THEN** it SHALL NOT prompt for or run any OpenSpec command

#### Scenario: Unreadable dashboard config fails closed

- **GIVEN** `openspec/` exists, the OpenSpec skills are absent, and the dashboard config file exists but is not valid JSON
- **WHEN** the skill runs
- **THEN** it SHALL NOT run any OpenSpec command
- **AND** it SHALL warn that OpenSpec state could not be determined

#### Scenario: Fleet offer switch suppresses the offer but not the repair

- **GIVEN** the dashboard config sets OpenSpec's initialization offer to off
- **WHEN** the skill runs in a directory with no `openspec/`
- **THEN** it SHALL NOT ask to initialize OpenSpec
- **AND WHEN** it runs in a directory with `openspec/` but without the OpenSpec skills
- **THEN** the repair SHALL still be disclosed and run

#### Scenario: Git placement gates the OpenSpec step

- **WHEN** the target is a linked git worktree, or a subdirectory of a checkout, or inside a repository whose git placement cannot be determined
- **THEN** the skill SHALL NOT run any OpenSpec command
- **AND WHEN** the target is a checkout's top-level directory or a non-git directory
- **THEN** git placement SHALL NOT cause a skip

#### Scenario: Legacy wiring cleanup is disclosed

- **GIVEN** the `offer` or `repair` mode applies
- **AND** the root `AGENTS.md` contains both `<!-- OPENSPEC:START -->` and `<!-- OPENSPEC:END -->` markers
- **WHEN** the pre-write preview is shown
- **THEN** it SHALL name `AGENTS.md` and state that the marker block may be removed by the OpenSpec command

#### Scenario: OpenSpec init skipped when already initialized

- **WHEN** `openspec/` exists in the target and the OpenSpec skills are present in any of the three locations
- **THEN** the skill SHALL NOT prompt for or run any OpenSpec command

#### Scenario: Repair failure does not fail the scaffold

- **GIVEN** the repair path was taken
- **WHEN** the OpenSpec command exits non-zero, or the OpenSpec skills are still absent afterwards
- **THEN** the skill SHALL warn the user, listing the actual contents of the skill folder the preview named
- **AND** the rest of the scaffold SHALL remain written

#### Scenario: Non-coding profile never offers OpenSpec init

- **WHEN** a `docs` (or any OpenSpec-off) profile is selected
- **THEN** the skill SHALL NOT offer, repair, or run `openspec init`

#### Scenario: Init flags follow the dashboard endpoint's exceptions

- **WHEN** the resolved CLI's `init` help does not register `--scope`
- **THEN** the skill SHALL run `openspec init --tools pi --force`, and the preview SHALL name `.pi/skills/`
- **AND WHEN** the target's OpenSpec config sets `skillsScope: global`
- **THEN** the skill SHALL run `openspec init --tools pi`, and the preview SHALL name `~/.agents/skills/` in the user's home

#### Scenario: Skills written by OpenSpec 2.x are not repaired again

- **GIVEN** `openspec/` and `.agents/skills/openspec-explore/` exist and `.pi/skills/openspec-explore/` does not
- **WHEN** the skill runs
- **THEN** it SHALL NOT prompt for or run any OpenSpec command

### Requirement: Project-init applies the workflow schema only to new OpenSpec projects

After project-init successfully runs `openspec init` in mode `offer` (the target had no `openspec/` before), the skill SHALL request `POST /api/openspec/workflow-schema { cwd, action: "enable" }`, but only when the dashboard config sets `openspec.workflowSchema.defaultForNewProjects` to `true`. The step SHALL be listed in the pre-write preview (paths `openspec/schemas/pi-spec-driven/` and `openspec/config.yaml`) before the user confirms, and the skill SHALL NOT request it when the user declines. It SHALL report the written paths in its summary.

In mode `repair` (an existing `openspec/`) the skill SHALL NOT request the enable flow. When the dashboard is unreachable, the call fails, or the flag is absent or false, the skill SHALL skip this step, complete the init, and say how to enable the schema later from Settings → OpenSpec.

#### Scenario: Default on, new project

- **GIVEN** `defaultForNewProjects` is `true`, the dashboard is reachable, and `/repo/new` has no `openspec/`
- **WHEN** project-init initializes OpenSpec in `/repo/new`
- **THEN** the skill SHALL call the enable flow for `/repo/new`
- **AND** its summary SHALL list `openspec/schemas/pi-spec-driven/` and `openspec/config.yaml`

#### Scenario: Repair mode never enables

- **GIVEN** `defaultForNewProjects` is `true` and `/repo/old/openspec/` exists without pi skills
- **WHEN** project-init repairs it
- **THEN** the skill SHALL NOT call the enable flow

#### Scenario: Dashboard unreachable

- **GIVEN** `defaultForNewProjects` is `true` but the dashboard API cannot be reached
- **WHEN** OpenSpec init succeeds in mode `offer`
- **THEN** the skill SHALL skip the enable step, complete the init, and tell the user to enable it from Settings → OpenSpec
