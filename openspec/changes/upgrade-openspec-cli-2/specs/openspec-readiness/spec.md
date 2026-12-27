## ADDED Requirements

### Requirement: Init SHALL keep generated skills in the project

`POST /api/openspec/init` SHALL pass `--scope project`, so the generated skills land in the project and never in the user's home. There are two exceptions. When the resolved CLI's `init` help does not register `--scope`, the flag SHALL be omitted. When the project's OpenSpec config sets `skillsScope: global`, both `--scope` and `--force` SHALL be omitted, so the team's choice stands and edited global skills are not discarded.

#### Scenario: New project gets project skills

- **WHEN** init runs for a directory with no `openspec/` and the CLI registers `--scope`
- **THEN** the argv SHALL be `init <cwd> --tools pi --force --scope project`
- **AND** `~/.agents/skills/` SHALL NOT be created or changed

#### Scenario: Older CLI without the scope flag

- **WHEN** the resolved CLI is an override whose `init` help registers `--tools` but not `--scope`
- **THEN** the argv SHALL be `init <cwd> --tools pi --force`
- **AND** the init SHALL succeed

#### Scenario: Unreadable project config does not break init

- **WHEN** init runs with confirmation and `openspec/config.yaml` is not valid YAML
- **THEN** the project SHALL be treated as having no `skillsScope`
- **AND** the CLI SHALL be spawned with `--scope project`

#### Scenario: A project that chose global skills keeps that choice

- **WHEN** init runs with confirmation for a project whose `openspec/config.yaml` sets `skillsScope: global`
- **THEN** the argv SHALL be `init <cwd> --tools pi`
- **AND** `skillsScope` SHALL still be `global` afterwards

#### Scenario: Edited global skills are not discarded

- **WHEN** that project's global skills carry user edits and the CLI refuses to replace them
- **THEN** the edited files SHALL be unchanged
- **AND** the response SHALL report failure and include the CLI's message

### Requirement: Update failures SHALL carry the CLI's message

When `openspec update` exits non-zero for a cwd, that cwd's entry in the `POST /api/openspec/update` results SHALL include the CLI's error output, so the user learns what to do. The Settings OpenSpec section SHALL show each failed cwd with its message until the next update run.

#### Scenario: Update refused because of edited global skills

- **WHEN** an update is requested for a global-scope project and the CLI refuses because a global skill was edited
- **THEN** that cwd's result SHALL be `success: false` with an `error` that contains the CLI's message
- **AND** no update signature SHALL be recorded for that cwd

#### Scenario: Update all reports the failed project

- **WHEN** the user clicks **Update all projects** in Settings and one of two projects fails
- **THEN** the section SHALL show the failed project's path and the CLI's message
- **AND** the message SHALL be gone after a later run in which every project succeeds

## MODIFIED Requirements

### Requirement: Server SHALL report OpenSpec skill presence per cwd

`OpenSpecData` SHALL carry an optional `hasOpenSpecSkills?: boolean`, computed in the same stat
pass that computes `hasOpenspecDir`, as the existence of
`<configRoot>/.pi/skills/openspec-explore/` (OpenSpec 1.x layout) **or**
`<configRoot>/.agents/skills/openspec-explore/` (shared layout, OpenSpec 2.x) **or**
`~/.agents/skills/openspec-explore/` (OpenSpec 2.x global scope),
where `configRoot` is the cwd's resolved config
root (for a git worktree, its main checkout; otherwise the cwd itself).

Resolving at the config root is required because generated skills may be gitignored
and so never check out into a worktree; statting at the worktree cwd would report every
worktree as lacking skills even when its main checkout is healthy. A committed `.agents/skills/`
is resolved at the config root too, so one fleet-wide answer applies with no per-layout
worktree exemption.

When the config root cannot be resolved (`null`), the probe SHALL be refused and
`hasOpenSpecSkills` SHALL be `false`; it SHALL NOT be coerced to the cwd, and no layout
SHALL be probed.

`hasOpenSpecSkills` SHALL be recomputed on every poll tick, including a tick whose `openspec/`
change gate reuses a previous build: skill presence SHALL NOT be served from a cached payload, so a
skills directory created or removed out-of-band is reflected on the next poll without a server
restart.

The field is additive and optional: a client receiving `undefined` SHALL fall back to existing
behaviour and SHALL NOT infer absence.

#### Scenario: Project initialized with pi tooling

- **WHEN** a cwd contains `<cwd>/.pi/skills/openspec-explore/`
- **THEN** its broadcast `OpenSpecData` SHALL carry `hasOpenSpecSkills: true`

#### Scenario: Project initialized without pi tooling

- **WHEN** a cwd contains a valid `<cwd>/openspec/` with `changes/` and the OpenSpec status call (`openspec status --all`, or `openspec list` on the fallback path)
  succeeds, but none of `<cwd>/.pi/skills/openspec-explore/`, `<cwd>/.agents/skills/openspec-explore/` and `~/.agents/skills/openspec-explore/` exists
- **THEN** its broadcast `OpenSpecData` SHALL carry `initialized: true` **AND**
  `hasOpenSpecSkills: false`

#### Scenario: Shared-layout project is not missing skills

- **WHEN** a cwd contains `<cwd>/.agents/skills/openspec-explore/` and no `<cwd>/.pi/skills/`
- **THEN** its broadcast `OpenSpecData` SHALL carry `hasOpenSpecSkills: true`
- **AND** the emitted readiness SHALL NOT be `STALE` with reason `missing-skills`

#### Scenario: Skills relocation is reflected on the next poll

- **WHEN** `<cwd>/.agents/skills/openspec-explore/` is created after a poll reported `hasOpenSpecSkills: false` and `<cwd>/openspec/` is unchanged
- **THEN** the next poll's `OpenSpecData` SHALL carry `hasOpenSpecSkills: true`
- **AND** removing both layouts afterwards SHALL make the following poll report `false` again

#### Scenario: Globally installed skills count as present

- **WHEN** a cwd has a valid `<cwd>/openspec/` and no skills of its own, and `~/.agents/skills/openspec-explore/` exists
- **THEN** its broadcast `OpenSpecData` SHALL carry `hasOpenSpecSkills: true`
- **AND** the emitted readiness SHALL NOT be `STALE` with reason `missing-skills`

### Requirement: Worktree skill presence SHALL resolve to the config root

A git worktree SHALL take its `hasOpenSpecSkills` answer from its main checkout, per the config-
root resolution above, accepting any skill layout. No separate worktree exemption rule SHALL exist.

This is a deliberate trade-off: pi resolves `/skill:` from the session cwd, so a worktree whose
own skills (`.pi/skills/` or `.agents/skills/`) are empty can still fail to expand
`openspec-explore` while readiness reports `READY`. For the committed shared layout the skew can
also run the other way: a worktree on a branch that carries `.agents/skills/` inherits `false`
from a main checkout that lacks it. It is accepted because the worktree bootstrap flow is responsible for initializing
OpenSpec inside the worktree, and the alternative — every worktree permanently `STALE` — is
both worse and far more common.

#### Scenario: Worktree inherits its main checkout's skills answer

- **WHEN** a git worktree cwd has no `.pi/skills/openspec-explore/` of its own but its main
  checkout does
- **THEN** `hasOpenSpecSkills` SHALL be `true`
- **AND** the emitted state SHALL NOT be `STALE` with reason `missing-skills`

#### Scenario: Worktree inherits a shared-layout answer from its main checkout

- **WHEN** a git worktree cwd has no skills of its own but its main checkout has
  `.agents/skills/openspec-explore/` and no `.pi/skills/openspec-explore/`
- **THEN** `hasOpenSpecSkills` SHALL be `true`
- **AND** the emitted state SHALL NOT be `STALE` with reason `missing-skills`

#### Scenario: Non-worktree without skills is stale

- **WHEN** a non-worktree cwd reports `initialized: true` and has neither
  `.pi/skills/openspec-explore/` nor `.agents/skills/openspec-explore/`, and the user has no global
  `~/.agents/skills/openspec-explore/`
- **THEN** the emitted state SHALL be `STALE` with reason `missing-skills`

#### Scenario: Null config root refuses both layouts

- **WHEN** the cwd's config root resolves to `null` and `<cwd>/.agents/skills/openspec-explore/` exists
- **THEN** `hasOpenSpecSkills` SHALL be `false`

### Requirement: REST endpoint initializes OpenSpec in a directory

The server SHALL expose `POST /api/openspec/init` accepting a target `cwd`.

**Argv.** It SHALL spawn the OpenSpec CLI resolved through the tool-registry resolver with
exactly:

```
init <cwd> --tools pi --force --scope project
```

The two exceptions are in "Init SHALL keep generated skills in the project". `--tools`
alone already suppresses interactive prompting; `--force` authorizes legacy-artifact cleanup.

- The binary SHALL be resolved via the tool-registry resolver and SHALL NOT be invoked as a
  bare `openspec` command, which may resolve to an unrelated package that initializes nothing.
- `--tools pi` SHALL always be passed; it is what writes the `openspec-*` skills.
- `--profile` SHALL NOT be passed. The CLI accepts only `core` or `custom`, while the
  dashboard's profile may be an alias it rejects. Instead the handler SHALL first heal the
  global profile config the same way the update route does, and let the CLI read it.
- Flags not registered by the supported CLI version SHALL NOT be passed; the CLI's option
  parsing is strict and an unknown option fails the invocation.
- The argv SHALL be passed as an array; the command SHALL NOT be assembled as a shell string.

**Validation.** The `cwd` SHALL be validated against the union of active session cwds and
pinned directories, **without** filtering to directories that already contain `openspec/`. The
existing known-cwd helper used by the update-status route filters to initialized projects and
SHALL NOT be reused here, because it excludes exactly the directories this endpoint targets.

**Overwrite confirmation.** When the target directory already contains an `openspec/`
directory, the endpoint SHALL refuse the request unless the caller supplies an explicit
confirmation flag. The condition is the presence of `<cwd>/openspec/` alone — deliberately
coarse, requiring no inspection of the CLI's internal legacy-artifact definition, which is not
reachable through the package's public exports and would be version-fragile.

This guard cannot be delegated to the CLI: by the time the CLI runs, cleanup is already
authorized by the argv.

**Concurrency.** Invocations SHALL be serialized per cwd. While an invocation is in flight for
a cwd, a second request for that same cwd SHALL be rejected immediately with `409 Conflict` and
SHALL NOT spawn a second process.

**Timeout.** A spawn SHALL be bounded at **60 seconds**. On expiry the process SHALL be killed,
the per-cwd lock released, and the request SHALL fail with the partial stderr. An unbounded
spawn would hold the lock indefinitely and, given the `409` rule above, would lock the
directory out of initialization until the server restarts.

**CLI support probe.** Before the first spawn the server SHALL probe the resolved CLI's `init`
help output to confirm it registers the `--tools` option, and SHALL cache the result for the
process lifetime. When the probe shows an unsupported CLI, the endpoint SHALL refuse with a
diagnostic naming the resolved binary rather than spawning a command whose options it does not
accept.

**Post-conditions.** On success the server SHALL record the cwd's current update signature and
force an OpenSpec poll refresh so the new readiness is broadcast without waiting for the poll
interval. The response SHALL include the CLI's stdout and stderr.

#### Scenario: Successful initialization

- **WHEN** `POST /api/openspec/init` is called for a known directory with no `openspec/`
- **THEN** the CLI SHALL be invoked with `--tools pi --force --scope project` and no `--profile`
- **AND** on success `<cwd>/openspec/changes/` and `<cwd>/.agents/skills/openspec-explore/` SHALL
  exist
- **AND** the cwd's update signature SHALL be recorded
- **AND** a payload for that cwd SHALL be broadcast without waiting for the next poll tick
- **AND** the resulting state SHALL be `READY`

#### Scenario: Expanded profile does not fail the invocation

- **WHEN** the dashboard's global profile is the expanded alias and init is requested
- **THEN** the global profile config SHALL be healed before the spawn
- **AND** no `--profile` flag SHALL be passed
- **AND** the invocation SHALL succeed

#### Scenario: Uninitialized directory is a valid target

- **WHEN** init is requested for a pinned directory that contains no `openspec/`
- **THEN** the request SHALL be accepted

#### Scenario: Unknown directory is refused

- **WHEN** init names a directory that is neither an active session cwd nor a pinned directory
- **THEN** the request SHALL be rejected and no process SHALL be spawned

#### Scenario: Concurrent invocations are rejected, not queued

- **WHEN** an init request for a cwd is in flight and a second request for the same cwd arrives
- **THEN** the second request SHALL receive `409 Conflict`
- **AND** no second process SHALL be spawned

#### Scenario: Overwrite requires confirmation

- **WHEN** init is requested for a directory that already contains `openspec/` without a
  confirmation flag
- **THEN** the request SHALL be refused and no process SHALL be spawned
- **AND WHEN** the same request carries the confirmation flag
- **THEN** the spawn SHALL proceed

#### Scenario: Hung spawn is bounded and releases the lock

- **WHEN** a spawned CLI has not exited after 60 seconds
- **THEN** the process SHALL be killed and the request SHALL fail
- **AND** a subsequent request for that cwd SHALL be accepted rather than receiving `409`

#### Scenario: Unsupported CLI is refused before spawning

- **WHEN** the resolved CLI's `init` help output does not register `--tools`
- **THEN** the endpoint SHALL refuse with a diagnostic naming the resolved binary
- **AND** no init process SHALL be spawned

#### Scenario: CLI failure is reported, not swallowed

- **WHEN** the spawned CLI exits non-zero
- **THEN** the response SHALL report failure and SHALL include the CLI's stderr
- **AND** no update signature SHALL be recorded
