## ADDED Requirements

### Requirement: Filtered type-checks fail closed

A type-check script that reports only the diagnostics of one package SHALL exit non-zero, and print the compiler's output, when the compiler could not be started, when it crashed or was killed (even after reporting diagnostics), when it ended with an error status without any located diagnostic, or when it reported a diagnostic without a file location. Diagnostics located in other packages SHALL NOT fail the script.

#### Scenario: Compiler is missing

- **WHEN** the context-manager type-check runs and the TypeScript 7 compiler is not installed
- **THEN** the script SHALL exit non-zero and SHALL NOT print its `ok` line

#### Scenario: Compiler crashes

- **WHEN** the compiler ends with an error status and prints no located diagnostic
- **THEN** the script SHALL exit non-zero and print the compiler's output

#### Scenario: Compiler crashes after reporting another package's error

- **WHEN** the compiler prints a diagnostic located outside `packages/context-manager/` and then panics or is killed
- **THEN** the script SHALL exit non-zero and SHALL NOT print its `ok` line

#### Scenario: Diagnostic without a file location

- **WHEN** the compiler reports a configuration error that names no source position
- **THEN** the script SHALL exit non-zero and print that diagnostic

#### Scenario: Only another package has errors

- **WHEN** every reported diagnostic is located outside `packages/context-manager/`
- **THEN** the script SHALL exit 0

### Requirement: Lint covers the team app

The root `lint` script SHALL also run the TypeScript 7 `--noEmit` type-check over `packages/team-app`, which the root program excludes. That type-check SHALL report no errors, so the same step in `quality:changed` lets the later steps run.

#### Scenario: Team app type error fails CI

- **WHEN** a change introduces a type error in `packages/team-app` and CI runs `lint`
- **THEN** `lint` SHALL exit non-zero

#### Scenario: Quality oracle gets past the team app

- **WHEN** `quality:changed` runs on a tree without type errors
- **THEN** its team-app step SHALL exit 0 and the following steps SHALL run
