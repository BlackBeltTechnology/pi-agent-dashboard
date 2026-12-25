## Why

`@fission-ai/openspec` is pinned at 1.14.3 (server, extension) while 2.4.2 is current. 1.14.3 pulls `cross-spawn` 7.0.6 (critical/high), which `bump-runtime-security-advisories` covers only through an override. The openspec version is a governed single-source pin (spec `openspec-cli-version-single-source`, `scripts/verify-release-deps.mjs`), and the generated `openspec-*` skills, the schema `pi-spec-driven` and the JSON output parsed by the server all depend on it.

This is a scoped stub from the 2026-12-24 dependency audit. Plan it with `plan-proposal` before implementation. The plan must read every listed package's major release notes, add spec deltas where a specified behaviour moves, and resolve the `Docs:` line.

## What Changes

- Read the 2.x changelog for CLI JSON-output, schema and generated-skill changes.
- Bump the pin per `openspec-cli-version-single-source`; update `verify-release-deps.mjs`, the qa openspec tests and the server JSON parsers.
- Regenerate the opsx skills and re-check `openspec/schemas/pi-spec-driven` compatibility.
- Drop the `cross-spawn` override if 2.x resolves a fixed version.

## Capabilities

### New Capabilities

TBD during planning.

### Modified Capabilities

TBD during planning (likely none beyond version-specific requirements; set `skip_specs: true` if none).

## Impact

- Packages: `packages/server`, `packages/extension`, `openspec/schemas/`, `.pi/skills/openspec-*`, `pnpm-lock.yaml`.
- Related: `bump-runtime-security-advisories` (lockfile refresh, overrides).
- Docs: TBD during planning.
- Mockup: TBD during planning.

## Discipline Skills

- `doubt-driven-review`: every OpenSpec workflow and the dashboard's OpenSpec cards depend on the CLI's output.
- `review-code`: before commit.
