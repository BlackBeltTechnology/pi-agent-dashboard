## MODIFIED Requirements

### Requirement: Workflow schema is generated from the package base, stamped and validated

The server SHALL generate the schema in a fresh scratch directory, never inside the repository. Every CLI call of generation (`--version`, `schema which`, `schema fork`, `schema validate`) SHALL run with the scratch root as cwd and `XDG_DATA_HOME` set to an empty scratch directory, so no project or user schema can shadow the package base:

1. Run `openspec schema which spec-driven --json`. Abort unless it reports `source: "package"` and an empty `shadows` list.
2. Run `openspec schema fork spec-driven pi-spec-driven --force` there.
3. Apply the current patch set to the scratch `schema.yaml` with a comment-preserving YAML edit, and write the template files the patch set adds into the scratch `templates/`. If a patch's anchor text is not found, generation SHALL abort (a stamp never claims a patch that was not applied).
4. Write the stamp `x-pi-dashboard: { derivedFrom: "spec-driven@<version>", patch: <CURRENT_PATCH>, previousDefault: <name> }`:
   - `<version>` is the `openspec --version` of the CLI that ran;
   - `<name>` is the value supplied by the calling action (see "Schema names are validated before use"): enable passes the default it recorded; Update passes the request's `previousDefault` when given, else the existing stamp's; Adopt and an Update without a stamp (`generated: none`) require the request's `previousDefault` (the UI preselects `spec-driven`).
5. Run `openspec schema validate pi-spec-driven` there.

Only after validation SHALL the result be copied to the sibling `<root>/openspec/schemas/.fork-staging-<rand>/` (a failed copy removes the staging directory and aborts) and swapped in:

1. If `pi-spec-driven/` exists, re-check that its whole-directory fingerprint (every file's relative path and content hash, as OpenSpec's own fork does) is unchanged since its status was read; otherwise abort.
2. If it exists, rename it to `pi-spec-driven.fork-backup-<pid>-<ts>`.
3. Rename the staging directory to `pi-spec-driven/`.
4. Delete the backup, if one was made.

On Windows, every rename (including a restore) failing with `EPERM` / `EBUSY` / `EACCES` SHALL be retried up to 5 times within 2 s. A failure in step 1 or 2 SHALL remove the staging directory and leave the previous schema untouched. A failure in step 3 SHALL rename the backup back (when one exists) and remove the staging directory, leaving the previous schema byte-identical; if that restore itself fails after retries, the backup directory SHALL be left in place (OpenSpec discovery ignores it) and named in the error. A failure in step 4 SHALL NOT roll back: the backup is left and a warning returned. The scratch directory SHALL be removed in every case.

Patch v1 SHALL replace, in the `design` artifact instruction, the line `When to include design.md (create only if any apply):` with `When a full design.md is warranted (otherwise still create design.md containing one line "Not needed: <reason>"):`. This is author guidance only; the CLI only checks that the file exists.

Patch v2 SHALL, after v1:
- insert an artifact `{ id: dependencies, generates: dependencies.yaml, template: dependencies.yaml, requires: [proposal, specs] }` before `tasks`, with an instruction to inspect the other active changes and declare `blocked_by` / `not_blocked_by` / `related` (format per `openspec-change-dependencies`), writing empty lists when there are none;
- write `templates/dependencies.yaml` containing the three keys with empty lists and one explaining comment per key;
- set `tasks.requires` to `[specs, design, dependencies]`.

Its anchors are the `tasks` artifact entry and its `requires` with the exact value `[specs, design]`; a missing anchor or any other value aborts generation, so a changed base is never silently overwritten. `openspec schema validate` checks that every `template` file exists, so step 5 covers the template.

CURRENT_PATCH SHALL be 3. Patch v3 SHALL, after v2, append to the `instruction` of each of the `proposal`, `design` and `tasks` artifacts exactly one block that starts with the marker line `<!-- pi-spec-driven:v3 -->` followed by `Project conventions (pi-spec-driven):` and a bullet list. The block text SHALL be harness-neutral: it SHALL NOT name dashboard skills, tools or repository paths. Content per artifact:
- `proposal`: record decisions already made (conversation, exploration notes, the repository) and state nothing the user did not decide; resolve an open question that would change scope or approach with the user before writing; non-goals name the concrete things the user refused or deferred.
- `design`: a `## Seams under test` section listing each public interface the change's tests exercise, one line each on what it catches and what it misses, marking a new seam `(new)` with the reason (guidance, not asserted: prefer existing seams and few seams); and the decision gate sentence "A decision gets full treatment only when it is hard to reverse, surprising without context, and the result of a real trade-off; mark it `(durable)`. Every other decision gets at most one line." followed by "This replaces the 'alternatives for each decision' guidance above." (full treatment = context, choice, rejected alternatives).
- `tasks`: each `## N.` group delivers one verifiable behaviour end-to-end including its own tests; directly under each group heading one plain line without a checkbox, `Blocked by: none` or `Blocked by: <group numbers>`; when preparatory refactoring exists it is group 1; a mechanical refactor whose callers cannot all be migrated in one verifiable group is split into expand, migrate batches and contract; test tasks name their seam from `design.md` when it exists.

Each block SHALL contain these literal tokens (asserted case-sensitively): `proposal` → `non-goals`; `design` → `## Seams under test`, `(new)`, `(durable)`; `tasks` → `Blocked by: none`, `Blocked by: <group numbers>`, `expand`, `migrate`, `contract`.

The appended block, starting with the marker line, SHALL be the last content of the instruction. Its anchors are: each of the three artifacts exists exactly once, its `instruction` is a string scalar, and it does not already contain the marker line. Any missing anchor aborts generation. Each appended block SHALL be at most 16 lines, counting newline-separated lines including the marker line.

#### Scenario: Fresh generation

- **GIVEN** a project without `openspec/schemas/pi-spec-driven/`
- **WHEN** generation runs
- **THEN** the directory SHALL contain `schema.yaml` (with the `x-pi-dashboard` stamp) and the forked templates
- **AND** `openspec schema validate pi-spec-driven` SHALL report valid in that project

#### Scenario: User-level shadow is ignored

- **GIVEN** a user-level schema named `spec-driven` exists in the real `XDG_DATA_HOME`
- **WHEN** generation runs
- **THEN** the package `spec-driven` SHALL be forked, because the scratch `XDG_DATA_HOME` is empty

#### Scenario: Non-package base aborts

- **WHEN** `schema which spec-driven --json` in the scratch root reports a `source` other than `package`, or non-empty `shadows`
- **THEN** generation SHALL abort and the repository SHALL be untouched

#### Scenario: Validation or swap failure keeps the previous schema

- **GIVEN** an existing generated schema
- **WHEN** validation fails, or the final rename fails after retries and the restore succeeds
- **THEN** `openspec/schemas/pi-spec-driven/` SHALL be byte-identical to before
- **AND** no `.fork-staging-*` or `*.fork-backup-*` directory SHALL remain

#### Scenario: Update preserves the previous default

- **GIVEN** a stamp with `previousDefault: team-flow` and `config.yaml` naming `pi-spec-driven`
- **WHEN** the schema is regenerated by Update
- **THEN** the new stamp SHALL keep `previousDefault: team-flow`

#### Scenario: Design skip declaration counts as done

- **GIVEN** a change on `pi-spec-driven` whose `design.md` contains only `Not needed: single-file fix`
- **WHEN** `openspec status --all` runs
- **THEN** the `design` artifact SHALL be `done` from the CLI verdict alone

#### Scenario: Patch v2 adds the dependencies artifact

- **WHEN** generation runs
- **THEN** `schema.yaml` SHALL list `dependencies` before `tasks`, `tasks.requires` SHALL be `[specs, design, dependencies]`, and `templates/dependencies.yaml` SHALL exist (the stamp's `patch` value is asserted by "Patch v3 appends the planning conventions")

#### Scenario: New change requires the declaration

- **GIVEN** a project on `pi-spec-driven` patch 2 or later
- **WHEN** a new change has proposal, specs and design but no `dependencies.yaml`
- **THEN** `openspec status` SHALL report `dependencies: ready` and `tasks: blocked`

#### Scenario: Patch 1 schema is outdated, not auto-upgraded

- **GIVEN** a generated schema stamped with patch 1
- **WHEN** a dashboard whose CURRENT_PATCH is 2 polls, or the user runs Enable
- **THEN** the status SHALL be `outdated` and the schema SHALL be unchanged

#### Scenario: Patch v3 appends the planning conventions

- **WHEN** generation runs
- **THEN** the `instruction` of `proposal`, `design` and `tasks` SHALL each contain the marker line `<!-- pi-spec-driven:v3 -->` exactly once, and the appended block starting with that line SHALL be the last content of the instruction
- **AND** the stamp SHALL carry `patch: 3`
- **AND** `openspec schema validate pi-spec-driven` SHALL report valid

#### Scenario: Patch v3 blocks carry the convention tokens

- **WHEN** the three appended blocks are read
- **THEN** `proposal` SHALL contain `non-goals`; `design` SHALL contain `## Seams under test`, `(new)` and `(durable)`; `tasks` SHALL contain `Blocked by: none`, `Blocked by: <group numbers>`, `expand`, `migrate` and `contract`

#### Scenario: Patch v3 block is harness-neutral

- **WHEN** the three appended blocks are read
- **THEN** none SHALL contain `plan-proposal`, `ship-it`, `DocScribe`, `ask_user`, `packages/` or `.pi/`
- **AND** each SHALL be at most 16 lines

#### Scenario: Missing v3 anchor aborts generation

- **GIVEN** a forked base in which any one of `proposal`, `design` or `tasks` has a defect: the artifact is absent, the artifact appears twice, its `instruction` is not a string scalar, or its instruction already contains the marker line
- **WHEN** generation runs (once per artifact × defect)
- **THEN** generation SHALL abort with an error naming the artifact and the failed anchor
- **AND** the repository SHALL be untouched

#### Scenario: Design block overrides the upstream alternatives guidance

- **WHEN** the appended `design` block is read
- **THEN** it SHALL contain the decision-gate sentence and the sentence `This replaces the 'alternatives for each decision' guidance above.`

#### Scenario: Blocked-by line is not tracked

- **GIVEN** a change on `pi-spec-driven` patch 3 whose `tasks.md` has `Blocked by: 1` under `## 2.` and two checkbox tasks in total
- **WHEN** `openspec list --json` and `openspec instructions apply --change <c> --json` run
- **THEN** they SHALL report two tasks (`totalTasks` 2; `progress.total` 2)

#### Scenario: Patch 2 schema is outdated, not auto-upgraded

- **GIVEN** a generated schema stamped with patch 2 on the same base
- **WHEN** a dashboard whose CURRENT_PATCH is 3 polls, or the user runs Enable
- **THEN** the status SHALL be `outdated` and the schema SHALL be unchanged until the user runs Update (`schema.yaml` byte-identical, no `.fork-staging-*` or `*.fork-backup-*` directory)

#### Scenario: Patch 3 schema is current

- **GIVEN** a freshly generated schema stamped with patch 3 on the same base
- **WHEN** a dashboard whose CURRENT_PATCH is 3 polls
- **THEN** the status SHALL be `current`

#### Scenario: Newer-patch schema is never rewritten

- **GIVEN** a generated schema stamped with a patch greater than CURRENT_PATCH (e.g. 4 while CURRENT_PATCH is 3)
- **WHEN** the dashboard polls, or the user runs Update or Enable
- **THEN** the status SHALL be `newer` and `schema.yaml` SHALL be byte-identical afterwards
