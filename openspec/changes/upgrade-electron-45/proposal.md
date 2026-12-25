## Why

`electron` is pinned to 44.9.0 (latest 45.8.2). The Electron package's icon tooling (`electron-icon-builder` → `svg2png` → `phantomjs-prebuilt` → `request`) and `appdmg` carry the build-only critical/high advisories left after `bump-runtime-security-advisories` (`form-data`, `extract-zip`, `follow-redirects`, `image-size`). `sharp` 0.33 → 0.35 and `png-to-ico` 2 → 3 sit in the same package.

This is a scoped stub from the 2026-12-24 dependency audit. Plan it with `plan-proposal` before implementation. The plan must read every listed package's major release notes, add spec deltas where a specified behaviour moves, and resolve the `Docs:` line.

## What Changes

- Bump `electron` to the latest 45.x. Audit removed/changed APIs, the bundled Node version (`BUNDLED_NODE_VERSION`, `_node-version.sh`) and the macOS floor (`macos-floor.mjs`) as `refresh-electron-bundled-components` did for 44.
- Replace `electron-icon-builder` with a maintained path (for example `sharp` + `png-to-ico`, already dependencies), removing the phantomjs/request tree, and replace or update `appdmg`.
- Bump `sharp` to 0.35 and `png-to-ico` to 3; update `allowBuilds` in `pnpm-workspace.yaml` for removed native packages.

## Capabilities

### New Capabilities

TBD during planning.

### Modified Capabilities

TBD during planning (likely none beyond version-specific requirements; set `skip_specs: true` if none).

## Impact

- Packages: `packages/electron`, root (`appdmg`), `.github/workflows/_electron-build.yml`, `pnpm-lock.yaml`.
- Related: `bump-runtime-security-advisories` (lockfile refresh, overrides).
- Docs: TBD during planning.
- Mockup: TBD during planning.

## Discipline Skills

- `security-hardening`: closes the remaining build-only critical advisories in the release pipeline.
- `doubt-driven-review`: Electron majors change the shipped runtime and update path.
- `review-code`: before commit.
