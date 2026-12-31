# project-init-skill Specification

## Purpose
TBD - created by archiving change project-init-skill-and-profiles. Update Purpose after archive.

## Requirements

### Requirement: Project-init skill is interactive and profile-driven

The pi-dashboard SHALL deliver a `project-init` skill that scaffolds an unconfigured directory into a configured pi project. The skill SHALL run as a first-class, interactive dashboard session (visible transcript, abortable) — NOT a detached process. It SHALL enumerate resolved profiles, ask the user to select one, preview the planned writes, and proceed only on confirmation.

#### Scenario: Skill lists profiles and asks for a choice

- **WHEN** the project-init skill runs in a directory
- **THEN** it SHALL present the resolved profiles (shipped ∪ user)
- **AND** SHALL ask the user which profile to use

#### Scenario: Skill confirms before writing

- **WHEN** a profile is selected
- **THEN** the skill SHALL preview the files it will write
- **AND** SHALL write them only after the user confirms

### Requirement: Project-init performs a full scaffold

On confirmation, the skill SHALL write, from the chosen profile: `<dir>/AGENTS.md`, `<dir>/.pi/settings.json` (including a valid `worktreeInit` hook and the profile's toolset toggles), and the profile's prompt files. After writing, the directory SHALL report `hasHook: true` to the worktree-init-status endpoint, so a subsequent Initialize click runs the written hook. The DOX step SHALL append to `AGENTS.md` only a marker + pointer block (doctrine is injected by the kb extension; tuned via `.pi/dashboard/knowledge_base.json`), not the doctrine text. After scaffolding the directory `AGENTS.md` tree, the skill SHALL offer to run `dox-describe` to fill the empty Purpose cells.

The scaffold SHALL additionally support a GAP-FILL mode, used by unattended
seeding, in which only absent artifacts are written, an existing target is
recorded as skipped instead of raising a conflict error, and the DOX doctrine
block is appended only to an `AGENTS.md` the call created. The interactive
skill's all-or-nothing behaviour (preview conflicts, then overwrite on explicit
confirmation) SHALL be unchanged.

#### Scenario: Scaffold writes AGENTS.md, settings, and prompts

- **WHEN** the user confirms profile `coding`
- **THEN** the skill SHALL write `AGENTS.md`, `.pi/settings.json` (with a `worktreeInit` hook + toolset), and the profile's prompt files

#### Scenario: Scaffold flips the directory to configured

- **WHEN** the scaffold completes
- **THEN** the directory's `worktreeInit` hook SHALL be present
- **AND** worktree-init-status SHALL report `hasHook: true`

#### Scenario: Existing files are not clobbered silently

- **WHEN** the target directory already contains `AGENTS.md` or `.pi/settings.json`
- **THEN** the skill SHALL ask before overwriting

#### Scenario: DOX step seeds a pointer, not the doctrine

- **WHEN** the DOX step runs
- **THEN** `AGENTS.md` gains the `<!-- dox-doctrine -->` marker and a pointer block
- **AND** it does not gain the doctrine section text

#### Scenario: Describe offered after tree scaffold

- **WHEN** the directory `AGENTS.md` tree has been scaffolded
- **THEN** the skill asks whether to run `dox-describe` now

#### Scenario: Gap-fill mode writes only what is missing

- **GIVEN** a target directory where `AGENTS.md` already exists
- **WHEN** the scaffold runs in gap-fill mode
- **THEN** it SHALL NOT throw
- **AND** `AGENTS.md` SHALL appear in the result's `skipped` list
- **AND** the remaining profile artifacts SHALL be written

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

### Requirement: Project-init MAY offer access provisioning after the scaffold

After the scaffold is written, the skill SHALL offer, as a separate opt-in question, to set up the project's folder access. When `.pi/access.json` exists its lines SHALL be offered; otherwise the user MAY list folders. On acceptance the skill SHALL submit them as a provisioning request through the `project-access` skill's `provision` mode and report each line's outcome. Declining, a refused request or an unanswered request SHALL NOT fail the init.

#### Scenario: Declining skips provisioning

- **WHEN** the user declines the access question
- **THEN** no provisioning request SHALL be submitted and the init SHALL complete

#### Scenario: A profile's lines are offered

- **GIVEN** the target contains `.pi/access.json` listing two folders
- **WHEN** the user accepts the access question
- **THEN** the skill SHALL submit a provisioning request with those two folders and report each outcome

#### Scenario: No operator browser does not fail the init

- **WHEN** the provisioning request is refused with `no-operator`
- **THEN** the skill SHALL tell the user to retry with the `project-access` skill later and SHALL finish the init

### Requirement: Server seeds project defaults unattended

The dashboard server SHALL seed the shipped `coding` profile's artifacts into
every directory it learns about, without user interaction, when
`DashboardConfig.autoSeedProjects` is `true` (the default). Seeding SHALL be
triggered when a directory is pinned into the sidebar, when a session registers
a cwd, and once at boot for the pinned directories and workspace folders already
in preferences. Seeding SHALL be keyed by the resolved CONFIG ROOT, so every
worktree of one repository seeds that repository once.

#### Scenario: A bare pinned directory gains every artifact

- **GIVEN** a directory with no `AGENTS.md` and no `.pi/`
- **WHEN** the directory is pinned
- **THEN** `AGENTS.md`, `.pi/settings.json`, `.pi/prompts/*.md` and
  `.pi/dashboard/knowledge_base.json` SHALL be written
- **AND** the init-status checklist SHALL no longer report `settings` absent

#### Scenario: Seeding is idempotent

- **GIVEN** a directory already seeded in this process
- **WHEN** seeding is triggered again for it or for one of its worktrees
- **THEN** no file SHALL be written
- **AND** no git probe SHALL be spawned for it a second time

#### Scenario: Seeding is disabled by configuration

- **GIVEN** `autoSeedProjects` is `false`
- **WHEN** any trigger point fires
- **THEN** no file SHALL be written and the outcome SHALL report `disabled`

#### Scenario: Refused targets

- **WHEN** the resolved root is `$HOME`, a filesystem root, a path that does not
  exist, or a file
- **THEN** nothing SHALL be written
- **AND** the outcome SHALL carry the refusal reason

#### Scenario: A seeding failure never fails its trigger

- **WHEN** seeding throws for any reason
- **THEN** the error SHALL be swallowed into the returned outcome
- **AND** the pin / session registration that triggered it SHALL complete
  normally

### Requirement: Unattended seeding never modifies an existing file

Unattended seeding SHALL write only the artifacts that are ABSENT. Every file
already on disk SHALL remain byte-identical — including `AGENTS.md`, which SHALL
NOT receive the append-only DOX doctrine block unless the seeding run created
that file itself.

#### Scenario: Half-configured project is gap-filled

- **GIVEN** a directory with a user-authored `AGENTS.md` and `.pi/settings.json`
- **WHEN** seeding runs
- **THEN** both files SHALL be byte-identical afterwards
- **AND** `.pi/dashboard/knowledge_base.json` SHALL be written

### Requirement: Seeded worktreeInit hook is valid or inert

The seeded `.pi/settings.json` SHALL carry a structurally valid `worktreeInit`
hook. When `detect-stack` identifies the project's stack, the hook SHALL carry
that stack's gate and install command. When no stack is detected, the hook
SHALL be rendered INERT — a gate that never exits 0 — rather than persisting an
unresolved template placeholder. The rendered `settings.json` SHALL contain no
`{{KEY}}` placeholder.

#### Scenario: Detected stack fills the hook

- **GIVEN** a directory containing `pnpm-lock.yaml`
- **WHEN** seeding runs
- **THEN** the hook's gate SHALL be `test ! -d node_modules`
- **AND** its command SHALL be `pnpm install --frozen-lockfile`

#### Scenario: Unknown stack yields an inert hook

- **GIVEN** a directory with no recognized stack marker
- **WHEN** seeding runs
- **THEN** the hook's gate SHALL be `false`
- **AND** the init-status probe SHALL report `needsInit: false` for it

### Requirement: Project-init offers the pipeline setup for coding profiles

After the OpenSpec step, when the selected profile is `coding`, `openspec/` exists and `.pi/openspec-pipeline.json` is absent, the skill SHALL offer the `setup-openspec-pipeline` skill through one opt-in `ask_user` confirm. Declining or skipping the offer SHALL change nothing. The skill SHALL NOT write the pipeline config itself, SHALL NOT offer in gap-fill (unattended) mode or for non-coding profiles, and SHALL report a missing pipeline package as a note without failing the scaffold.

#### Scenario: Offer after OpenSpec step
- **GIVEN** profile `coding`, `openspec/` present and no `.pi/openspec-pipeline.json`
- **WHEN** the OpenSpec step has finished
- **THEN** the skill asks once whether to run `setup-openspec-pipeline`

#### Scenario: Declined offer changes nothing
- **WHEN** the user declines the offer
- **THEN** no file under `.pi/` gains a pipeline file and the scaffold result is unchanged

#### Scenario: Config already present
- **GIVEN** `.pi/openspec-pipeline.json` exists
- **WHEN** the skill runs
- **THEN** no pipeline offer is made

#### Scenario: Non-coding profile
- **WHEN** the selected profile is not `coding`
- **THEN** no pipeline offer is made

### Requirement: Project-init provisions CodeGraph for coding profiles
When the selected profile is `coding`, the skill SHALL, after the scaffold, write `codegraph.json` from the preset the driver resolves (`PUT /api/codegraph/config?cwd=<encoded>` without `overwrite`) and then start the folder's existing `init` job through the dashboard's codegraph routes (`POST /api/codegraph/init?cwd=<encoded>`). The step SHALL be listed in the Step 3c preview and SHALL NOT add a separate question. It SHALL apply the same placement checks as the OpenSpec step: it runs when the target is a repository root or a directory outside any git repository, and is skipped in a subdirectory or a linked worktree. It SHALL NOT run in gap-fill (unattended) mode or for non-coding profiles, and SHALL NOT overwrite an existing `codegraph.json`.

#### Scenario: Coding project gets a configured graph
- **GIVEN** profile `coding` in a repository root
- **WHEN** the scaffold completes
- **THEN** `codegraph.json` holds the resolved preset and an index job has been started

#### Scenario: Listed in the preview
- **WHEN** the Step 3c preview is shown for profile `coding`
- **THEN** it includes the CodeGraph config and index step

#### Scenario: Docs profile
- **WHEN** the profile is not `coding`
- **THEN** no `codegraph.json` is written and no index job is started

#### Scenario: Gap-fill mode
- **WHEN** the scaffold runs in unattended gap-fill mode
- **THEN** the CodeGraph step is skipped

#### Scenario: Existing config kept
- **GIVEN** `codegraph.json` exists
- **THEN** the file is unchanged and the index job uses it

#### Scenario: Subdirectory or linked worktree
- **GIVEN** the directory is a repository subdirectory or a linked worktree
- **THEN** the step is skipped with a note

#### Scenario: Existing config still starts the index
- **GIVEN** `codegraph.json` exists so PUT answers 409
- **THEN** the file is kept and the `init` job is still started

### Requirement: The CodeGraph step never fails the scaffold
A missing `codegraph` binary, an unreachable dashboard (using the same port and unreachable-dashboard fallback as the OpenSpec step), a disabled codegraph plugin, a rejected folder admission or an index failure SHALL each be reported as a note and SHALL NOT fail the scaffold. When the binary is missing, the Code graph panel keeps its install blocker and the retry becomes available after installation.

#### Scenario: Binary missing
- **GIVEN** `codegraph` does not resolve
- **THEN** the scaffold succeeds with a note

#### Scenario: Dashboard unreachable
- **GIVEN** the dashboard server is not reachable
- **THEN** the step is skipped with a note that the Code graph panel can configure it later

#### Scenario: Folder not admitted
- **GIVEN** the codegraph routes answer 403 for the folder
- **THEN** the scaffold succeeds with a note

### Requirement: Seeded Go gate reflects the module cache

The `worktreeInit` gate seeded for a Go module SHALL report init as needed if and only if `go mod download` cannot complete offline. It SHALL NOT infer the state from the presence of `go.sum`, and it SHALL NOT create or change any project file.

#### Scenario: Module without dependencies
- **GIVEN** a Go module with no dependencies and no `go.sum`
- **WHEN** the gate runs
- **THEN** it SHALL report that no init is needed

#### Scenario: Committed go.sum with an empty module cache
- **GIVEN** a Go module with dependencies, a committed `go.sum`, and none of its modules downloaded
- **WHEN** the gate runs
- **THEN** it SHALL report that init is needed
