# dead-code-detection Delta Specification

## MODIFIED Requirements

### Requirement: Per-class baseline ratchet

The Knip pass SHALL compare findings against a committed baseline recorded
**per finding class**, not as a single total, so a reduction in one class cannot
mask a regression in another. Exceeding any class's baseline SHALL fail. Once
legacy debt is retired, the committed baseline SHALL hold zero for every gated
class (`files`, `exports`, `types`, `duplicates`, `enumMembers`), so `npm run
knip:ratchet` (enforced at `ship-it` and reported in nightly detection per
`ci-cd-pipeline`) fails on any new dead code.

#### Scenario: Regression in one class fails

- **WHEN** the `exports` count exceeds its recorded baseline
- **THEN** the pass fails
- **AND** the output names the class, the baseline, and the new count

#### Scenario: Offsetting changes do not mask a regression

- **WHEN** the `files` count falls by one and the `exports` count rises by two
- **THEN** the pass fails on the `exports` class
- **AND** the reduction in `files` does not offset it

#### Scenario: Counts at baseline pass

- **WHEN** every class is at or below its recorded baseline
- **THEN** the pass succeeds

#### Scenario: Baseline increase is rejected

- **WHEN** a change raises any recorded baseline number
- **THEN** the enforcer fails
- **AND** the failure states that dead code must be removed rather than the
  baseline raised

#### Scenario: Missing baseline fails loudly

- **WHEN** the pass runs with no committed baseline file
- **THEN** it fails with a named error
- **AND** it does not silently adopt the current counts as the baseline

#### Scenario: Zero-debt baseline fails ratchet on any new dead code

- **WHEN** `knip-baseline.json` records `0` for `files`, `exports`, `types`,
  `duplicates`, and `enumMembers`
- **THEN** `npm run knip:ratchet` passes only when Knip reports zero findings
  in every gated class
- **AND** introducing a single unused file, export, type, duplicate export, or
  enum member causes `npm run knip:ratchet` to fail (blocking `ship-it` and
  flagging in the nightly detection run)

### Requirement: Entry points are derived from project manifests

`knip.json` SHALL declare each workspace's entry points from the project's own
manifest conventions, because Knip cannot infer them and an unrooted graph
reports reachable files as dead. Measured: rooting the graph moved the baseline
from 723 findings to 437 and the unused-file class from 90 to 10. Non-runtime skill asset files shipped under `**/.pi/skills/**/assets/**` SHALL
be excluded from dead-file detection.

#### Scenario: Dashboard plugin entries are rooted

- **WHEN** a package declares `pi-dashboard-plugin` with `client`, `server`, or
  `bridge` paths
- **THEN** each declared path is an entry point in `knip.json`
- **AND** no file reachable from it is reported unused

#### Scenario: Pi extension entries are rooted

- **WHEN** a package declares `pi.extensions`
- **THEN** each listed path is an entry point in `knip.json`

#### Scenario: Application entries are rooted

- **WHEN** resolving the workspace
- **THEN** `packages/client/src/main.tsx`, `packages/electron/src/main.ts`,
  `packages/electron/src/preload.ts`, and `packages/server/src/cli.ts` are entry points
- **AND** none of them is reported as an unused file

#### Scenario: A new plugin manifest entry is picked up

- **WHEN** a package adds a `pi-dashboard-plugin.bridge` path not present in `knip.json`
- **THEN** the configuration check fails
- **AND** the failure names the package and the missing entry

#### Scenario: Shell-invoked scripts are entry points

- **WHEN** resolving the workspace
- **THEN** `scripts/**` is treated as entry, because scripts are invoked by shell
  and CI rather than imported
- **AND** the limitation that a dead script cannot be detected is documented

#### Scenario: Skill asset files are not reported as dead files

- **WHEN** the repo or a package contains fixture or template assets under
  `**/.pi/skills/**/assets/**`
- **THEN** Knip does not report them in the `files` class

## ADDED Requirements

### Requirement: Single-export plugin server entries

Dashboard plugin server entry modules (`src/server/index.ts`) loaded by
`loadServerEntries` SHALL expose their registration function via a single
default export and SHALL NOT emit a duplicate named export for the same
function.

#### Scenario: Plugin server entry uses default export only

- **WHEN** Knip scans all workspace plugin server entry modules
- **THEN** zero `duplicates` findings are reported for `registerPlugin | default`
- **AND** `loadServerEntries` continues to load every enabled plugin via `mod.default(ctx)`
