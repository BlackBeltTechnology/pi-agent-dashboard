## Why

Media and dev-tooling libraries are majors behind: `jimp` 1 → 2 (image-fit-extension, server), `sherpa-onnx-node` 1 → 2 (video-transcription), `opentype.js` 1 → 2 and `three` 0.160 → 0.188 with `@types/three` (deck3d), `amaro` 1 → 2 (shared), `eslint-plugin-tailwindcss` 3 → 4 (mockup-loop).

This is a scoped stub from the 2026-12-24 dependency audit. Plan it with `plan-proposal` before implementation. The plan must read every listed package's major release notes, add spec deltas where a specified behaviour moves, and resolve the `Docs:` line.

## What Changes

- Bump each package and adapt its call sites; `three` 0.160 → 0.188 spans many breaking 0.x releases (color management, renderer API).
- Re-verify image fitting, transcription (native addon prebuilds per platform), deck3d rendering and font handling.
- Split the change further during planning if one bump turns out large (three is the likely candidate).

## Capabilities

### New Capabilities

TBD during planning.

### Modified Capabilities

TBD during planning (likely none beyond version-specific requirements; set `skip_specs: true` if none).

## Impact

- Packages: `packages/{image-fit-extension,server,video-transcription,deck3d,shared,mockup-loop}`, `pnpm-lock.yaml`.
- Related: `bump-runtime-security-advisories` (lockfile refresh, overrides).
- Docs: TBD during planning.
- Mockup: TBD during planning.

## Discipline Skills

- `review-code`: before commit.
