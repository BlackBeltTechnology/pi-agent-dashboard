## Why

Five media and tooling dependencies are a major behind. The bumps are small and
were tested in a spike, so they ship together. Users get faster image fitting,
speaker identification on Windows arm64 and on older systems, and smaller
installs.

There is no security pressure. The `zod` 3 advisory (GHSA-mrhx-c7xc-m3w5) that
came in through `jimp` 1 is fixed by the lockfile refresh in
`bump-runtime-security-advisories`: `jimp` 1.7.0 uses `zod` 4 (design, Context).

The original stub also listed `three` 0.160 → 0.188. The spike showed that this
bump changes how every deck looks, so it moves to its own change,
`upgrade-three` (owner decision 2026-12-27, design D1).

## What Changes

| Package | From | To | Used by |
|---|---|---|---|
| `jimp` | ^1.6.1 | ^2.4.0 | image-fit-extension, server |
| `sherpa-onnx-node` | ^1.13.6 | ^2.0.4 | video-transcription (optional) |
| `opentype.js` | ^1.3.4 | ^2.0.2 | deck3d |
| `amaro` | 1.2.1 (exact) | 2.0.1 (exact) | shared |
| `eslint-plugin-tailwindcss` | ^3.17.0 | removed | mockup-loop |

- **jimp 2** (owner decision 2026-12-27, design D8). The API we call is
  unchanged, and fitting a photo takes less than half the time. Jimp 2 halves the colour resolution
  of JPEGs below quality 90. We ask for full colour resolution (`4:4:4`), so
  coloured text in screenshots stays as sharp as today.
- **sherpa-onnx-node 2.** Same speaker API and same vectors, so stored
  voiceprints stay valid. It adds Windows arm64 and runs on older macOS and
  Linux versions than 1.13. The install hint in the error message moves to the
  new version.
- **Speaker model size.** Upstream replaced the model file on 2026-11-19 under
  the same name (one byte larger, with a pooling fix). The size constant moves
  to the new file. Cached models and stored voiceprints are kept
  (owner decision 2026-12-27, design D4).
- **opentype.js 2.** Version bump only. Glyph outlines and widths are identical.
- **amaro 2.** Version bump only. The package shrinks from 7.6 MB to 1.4 MB.
- **eslint-plugin-tailwindcss removed** instead of bumped to 4 (owner
  decision 2026-12-27, design D6). No code loads it: the L1 token lint is built in and
  only carried the plugin's name. Version 4 needs `eslint` as a peer, so npm
  users would get 50 MB of unused packages instead of 8 MB. `validate_mockup`
  now reports the L1 tool as `token-lint`.

Not in this change:

- `three` and `@types/three` stay at 0.160 (design D1). `upgrade-three` owns that
  upgrade.
- `jimp` 0.16 under `electron-icon-builder` belongs to `upgrade-electron-45`.
- Removing the loader tier that uses `amaro` (design D5).

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mockup-loop-design-systems`: the L1 token lint is built in, and
  `eslint-plugin-tailwindcss` is no longer a bundled dependency.

The other bumps change no requirement. `pi-image-fit`, `speaker-id-enrollment`,
`native-ts-loader` and the `deck3d-*` specs name no version that moves.

## Impact

- Manifests: `packages/{image-fit-extension,server,video-transcription,deck3d,shared,mockup-loop}/package.json`
  and `pnpm-lock.yaml`.
- Code:
  - `packages/image-fit-extension/src/resize.ts`
  - `packages/server/src/attachments/display-fit.ts`
  - `packages/video-transcription/src/{embedding,models}.ts`
  - `packages/mockup-loop/src/presets/registry.ts`
  - `scripts/verify-release-deps.mjs` (evidence text only)
- Skill docs: `packages/video-transcription/.pi/skills/speaker-id/{SKILL,BENCHMARK}.md`.
- Platforms: no Node or Electron floor moves. Native prebuilds exist for every
  platform we ship (design, Context).
- Data: no stored format changes.
- Rollback: each package can be undone alone by its file list (design, Migration
  Plan).
- Related: `bump-runtime-security-advisories` (blocker), and the changes listed
  in `dependencies.yaml`.
- Docs: none - no user-facing screen, setting or command changes; package
  READMEs and developer docs are updated in `tasks.md`.
- Mockup: skipped - version bumps with no intended visual change.

## Discipline Skills

- `security-hardening`: jimp decodes untrusted image attachments.
- `performance-optimization`: image fitting has a time budget and a byte budget.
- `review-code`: before each commit.
