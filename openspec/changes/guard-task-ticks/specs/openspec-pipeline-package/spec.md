# Spec Delta

## MODIFIED Requirements

### Requirement: The pipeline ships as one package

`@blackbelt-technology/pi-dashboard-openspec-pipeline` SHALL register the skills
`plan-proposal`, `ship-it`, `ship-change` and `setup-openspec-pipeline`, the agent
definition `CodeReviewer` (shipped in `agents/`, no `pi.agents` manifest key), one pi
extension (the task tick guard, shipped as source and loadable without the dashboard), and a
bin `openspec-pipeline` whose subcommands run the compiled scripts without `tsx` and
without importing any other workspace package at runtime. The skills SHALL invoke the
bin as `node "<skill directory>/../../../dist/cli.js"` and SHALL NOT use `npx`.
`packages/shared` SHALL NOT depend on this package; helpers copied from it SHALL be
generated and guarded by a drift test.

#### Scenario: Runs outside the monorepo
- **GIVEN** the packed tarball installed into an empty temp project
- **WHEN** `npx openspec-pipeline config --json` and `npx openspec-pipeline deps-gate --change x` run
- **THEN** both start without module-resolution errors

#### Scenario: One copy of each skill
- **WHEN** the repository is checked after migration
- **THEN** no `.pi/skills/{plan-proposal,ship-it,ship-change}` directory exists and the frontmatter `name` values of all `SKILL.md` files under `.pi/skills/` and the packages' skill directories contain each of `plan-proposal`, `ship-it`, `ship-change` exactly once, located in this package

#### Scenario: Skills find the installed bin
- **GIVEN** the package installed in a project with no `openspec-pipeline` on `PATH`
- **WHEN** a skill runs its config step
- **THEN** it executes `dist/cli.js` relative to its own directory and no network fetch occurs

#### Scenario: Vendored copy drift
- **WHEN** `packages/shared/src/openspec-dependencies.ts` changes without regenerating the package's copy
- **THEN** the drift test fails

#### Scenario: Extension ships in the tarball
- **GIVEN** the packed tarball installed into an empty temp project
- **WHEN** the file named in `pi.extensions` is loaded
- **THEN** it exists, loads without importing another workspace package, and registers its handlers
