# skap-skill Specification

## Purpose
The `skap` pi skill builds code-first game assets with the skap CLI. This capability covers the command wrapper that agents use to run skap and read a single machine-readable result.

## Requirements

### Requirement: One machine-readable result line
The skill SHALL provide a wrapper that runs any skap subcommand and prints one line starting with `SKAP_RESULT ` followed by a JSON object with `ok`, `status`, `cmd`, `paths`, `tris`, `lines` and `error`. It SHALL exit 0 when `ok` is true and 1 otherwise. `lines` SHALL hold at most the last 12 output lines, without three.js warnings.

#### Scenario: Successful check
- **WHEN** `check chair.asset.js` runs and skap exits 0 reporting `status: ok` and `1,234 tris`
- **THEN** the result has `ok` true, `status` `ok` and `tris` 1234, and the wrapper exits 0

#### Scenario: skap fails
- **WHEN** skap exits non-zero
- **THEN** `ok` is false, `error` holds the end of skap's output, and the wrapper exits 1

#### Scenario: skap does not finish
- **WHEN** skap exceeds the configured time limit or cannot be started
- **THEN** the wrapper still prints its result line, with `ok` false and a non-empty `error`, and exits 1

### Requirement: Quality gates
The wrapper SHALL report failure even when skap exits 0 if the asset status is `broken`, if an export is reported as not watertight or as having open edges, or if the triangle count exceeds `--max-tris`. `--max-tris` SHALL NOT be passed on to skap.

#### Scenario: Triangle budget exceeded
- **WHEN** `check` runs with `--max-tris 10` on an asset with 1234 triangles
- **THEN** `ok` is false, `error` names both numbers, and the wrapper exits 1

#### Scenario: Export not watertight
- **WHEN** an `export` succeeds but its output contains `not watertight`
- **THEN** `ok` is false and `error` is `export not watertight`

#### Scenario: Budget without a number
- **WHEN** `--max-tris` is given without a number
- **THEN** `ok` is false, `error` names `--max-tris`, and skap is not run

### Requirement: CLI lookup and working directory
The wrapper SHALL locate skap through `SKAP_BIN`, then `skap` on `PATH`, then the skill's default install location. When an `.asset.js` file is given, skap SHALL run in that file's folder, so that renders and exports land beside the asset. Paths SHALL be passed as literal arguments, never through a shell.

#### Scenario: skap not installed
- **WHEN** no skap CLI is found
- **THEN** `ok` is false and `error` tells the user to run the setup script

#### Scenario: Asset in another folder
- **WHEN** the asset is given as a relative path into another folder whose name contains a space
- **THEN** skap runs in that folder and receives the asset's absolute path

### Requirement: No Python for the wrapper
The wrapper SHALL run on a host without Python, including when the skill is installed as an npm package. Python MAY be used only by the optional hand-off script that native Blender executes.

#### Scenario: Host without Python
- **WHEN** the wrapper runs from an installed package with no `python3` on `PATH`
- **THEN** it completes and prints its result line
