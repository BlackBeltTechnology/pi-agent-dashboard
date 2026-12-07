# Proposal

## Why

Plugin code must reach the dashboard only through slots and primitives, and core must stay free of plugin-owned code. The existing gate (`scripts/check-plugin-boundary.mjs`) checks import edges, but CI never enforces it on a pull request: its real-tree test sits in `scripts/test-selection/slow-tier.json`, and the selector removes slow-tier files last. A core→plugin import therefore merges green and surfaces only in the nightly. The gate also cannot see the common leak: core naming a plugin directly. Examples on develop today: `/api/plugins/<id>` routes in `packages/shared/src/route-tiers.ts`, `grammar.*` keys in the core i18n dictionaries, `team.*` prompt policy in `packages/extension/src/command-handler.ts`, `"kb"` hardcodes in `SessionCard.tsx` and `git-api.ts`.

## What Changes

- **Plugin-literal check.** The gate SHALL flag literal text in non-test core sources (`packages/{client,server,extension,shared}/src`) that names a plugin: its manifest id (bare, even a common word such as `browser`, `google`, `roles`, `team`, `kb`), an id namespace (`<id>.`, `<id>:`, `<id>-`, `<id>_`, `plugin.<id>.`, `/api/plugins/<id>`), a plugin-declared `customType`, or the plugin's npm package name. All of these come from manifests and `package.json`, never hardcoded.
- **Unique plugin ids.** Two plugin packages that declare the same manifest id SHALL fail the gate.
- **Ratchet + strict mode.** Literal hits get a new `pluginLiteralRows` allowlist list (`file`, `literal`, `count`, `reason`, `disposition` `keep`|`fix`). The D8 flow `literalRows` stay unchanged. Every hit on today's tree is seeded as `fix` debt. Default mode fails on NEW or STALE rows. A new `--strict` mode also fails on every `fix` row that still matches. Edge-row dispositions are validated (`integration-keep` only for test/devDependency edges).
- **Debt only shrinks.** On pull requests, the gate compares the allowlist with the base branch per row and fails on any added `fix` row (literal or edge) or any increased `fix` count. A PR cannot allowlist its own leak as debt. Reasoned `keep` rows remain possible and are reviewed in the diff.
- **Run only on plugin-related changes.** The real-tree assertions and the new gate scenarios move out of the slow tier into fast wrappers. The affected-test selector picks them only when the diff touches `packages/**` or `scripts/**`. The flows and subagent wrappers leave the always-run layer too, so docs- or openspec-only diffs skip all boundary wrappers in CI. (The local `npm test` prefix is unchanged.)
- **Strict on develop + nightly.** On push to `develop` (when the wrapper is selected) and in the nightly, the wrapper runs `--strict`. **Expected: develop CI turns red after this lands**, until the seeded `fix` rows are paid down. The user owns that follow-up.

## Capabilities

### New Capabilities
- none

### Modified Capabilities
- `plugin-core-boundary`: adds the plugin-literal, unique-id, strict and debt-only-shrinks requirements. Modifies "Ratcheting allowlist" (validated edge dispositions) and "Gate runs in the standard test and ship paths" (plugin-change-triggered PR runs, strict develop/nightly runs).
- `affected-test-selection`: adds trigger-only tests (no always-run selection), modifies the always-run requirement and the audit requirement (new trigger-only deselection count).

## Non-goals

- Fixing the seeded `fix` rows (renaming colliding plugins, moving grammar/team/kb code into plugins, manifest-declared route tiers). The user handles these after this lands.
- A dedicated always-on `ci.yml` step. Rejected: the gate runs only when plugin-related code changes.
- Widening the literal scope beyond the four core runtime packages, or detecting identifiers (non-literal names).
- CODEOWNERS on the allowlist. Not chosen; debt-only-shrinks is the guard.

## Impact

- `scripts/check-plugin-boundary.mjs`, `scripts/plugin-boundary-allowlist.json`, `scripts/__tests__/check-plugin-boundary.test.mjs`, new fast wrappers under `scripts/__tests__/`.
- `scripts/test-selection/` (new `trigger-only.json`, `decide.mjs`), `scripts/select-affected-tests.mjs` (summary), `scripts/__tests__/test-selection-data.test.mjs`.
- `.github/workflows/ci.yml` (base fetch + base ref env on PRs, strict env on push), `.github/workflows/nightly-tests.yml` (strict env).
- In-flight changes that add plugins (`extract-git-as-plugin`, `extract-openspec-as-plugin`) make their ids (e.g. `git`, `openspec`) subject to the literal check. Under debt-only-shrinks they cannot seed new `fix` rows: they must remove the hits or justify `keep` rows.

## Discipline Skills

- `doubt-driven-review`: a cross-boundary CI gate that intentionally turns develop red; review it before it stands.
