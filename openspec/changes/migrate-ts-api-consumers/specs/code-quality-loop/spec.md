## ADDED Requirements

### Requirement: TypeScript 7 compiles and serves the compiler API

Every repository type-check (`lint`, `lint:e2e`, `quality:changed`, package `typecheck` scripts) and every `tsc`-based package build SHALL run TypeScript 7's compiler, invoked through one repository wrapper by explicit package path and never through `node_modules/.bin/tsc`. The workspace manifests SHALL declare one `typescript` version, a 7.x release. Codegen, tests and tooling SHALL use its published API entry points, and SHALL NOT load an older compiler API.

#### Scenario: Type-check runs on TypeScript 7

- **WHEN** `npm run lint` runs
- **THEN** the compiler that executes SHALL report version 7.x

#### Scenario: Compiler API users get the 7.x API

- **WHEN** a codegen script or test imports `typescript/sync` or `typescript/ast`
- **THEN** the import SHALL resolve to the declared 7.x release

#### Scenario: An older compiler API cannot return

- **WHEN** a workspace manifest declares another `typescript` range, or a source file imports the bare `typescript` package
- **THEN** a repository test SHALL fail

#### Scenario: Bin link order does not matter

- **WHEN** `node_modules/.bin/tsc` links to another TypeScript version, such as one nested below a dependency
- **THEN** every repository type-check and build script, the kb dev rebuild, and the reload/build shell scripts SHALL still execute TypeScript 7

## REMOVED Requirements

### Requirement: TypeScript 7 compiles, TypeScript 5.x serves the JS API

**Reason**: No repository code uses the 5.x API any more. "TypeScript 7 compiles and serves the compiler API" replaces it and keeps its type-check, wrapper and bin-link rules. The rule that the switch from 5.x to 7 keeps the emitted files was checked at that switch (#874) and cannot be repeated without a 5.x compiler.

**Migration**: Import `typescript/sync`, `typescript/ast` or `typescript/fs` instead of `typescript`.
