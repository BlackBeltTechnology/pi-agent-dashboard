## Why

The `bpmn-package-explorer` skill (`packages/pi-forms-bpmn`) vendors bpmn.io
viewers and a Node pipeline, pinned to exact versions in `assets/VENDORED.md`
and `scripts/vendor.mjs` `PINS`. All of them fell behind (checked 2026-12-24),
and the newer versions carry **security fixes for code that parses untrusted
BPMN/DMN**:

| vendored | pinned | target | notes |
|---|---|---|---|
| `bpmn-js` (browser viewer) | 18.24.0 | 18.33.1 | minor; 18.30 moves BPMN colours to theme tokens |
| `dmn-js` (browser viewer) | 17.10.1 | 18.2.0 | major; 18.0.2 fixes ReDoS GHSA-827x-p4p3-vpw8. Breaking changes (injector names, data-type names, `DataTypes#getAll`) are not used by `templates/viewer.js` |
| `bpmn-moddle` | 10.1.0 | 10.4.0 | requires `moddle-xml` ^13; no `engines` field anymore |
| `moddle-xml` | 12.1.0 | 13.0.0 | 12.2.0 GHSA-x3vc-q6mj-47vp, 12.3.2 GHSA-7f6h-27xg-f2fh (export escaping); 13.0.0 returns export `warnings` instead of `console.warn` |
| `saxen` | 11.1.1 | 11.2.0 | `moddle-xml` 13 takes ^11.2; sole remaining `engines >= 20.12` |
| `yaml` | 2.9.0 | 2.9.1 | patch |
| `esbuild` (bundle tool) | 0.24.0 | 0.28.2 | build tool only |

Reviewing the vendoring tool showed it cannot prove a re-vendor is correct:

- `--rebuild` regenerates a `yaml.mjs` without `stringify`, which
  `scripts/manifest.mjs` imports, so the committed bundle was never
  reproducible.
- `verify()` checks only the two browser bundles. It ignores
  `HASHES.nodeInputs`, both `assets/lib/*.mjs` outputs and `VENDORED.md`.
- `yaml` 2.9.0 and 2.9.1 have byte-identical `dist/index.js`, so input
  hashes alone cannot tell the versions apart.

## What Changes

- Harden `scripts/vendor.mjs`:
  - The `--rebuild` yaml entry exports `stringify`.
  - `npm install` runs with `--ignore-scripts`.
  - `--rebuild` prints the computed `nodeInputs` and output hashes.
  - `verify()` checks a hash for **every** file under `assets/bpmn-js/`,
    `assets/dmn-js/` and `assets/lib/` (bundles, CSS, fonts, licence), and
    that `VENDORED.md` lists every `PINS` version and every recorded hash.
  - `nodeInputs` record each package's registry `dist.integrity` (whole
    tarball). The `dist/index.js` hash is dropped: yaml 2.9.0 and 2.9.1
    share it.
  - `--rebuild` clears the target dirs before copying, so dropped upstream
    files go away. It writes artifacts and prints hashes; it does not
    verify, because `HASHES` and `VENDORED.md` are updated afterwards.
- Re-vendor to the target versions above, with `esbuild` pinned exactly at
  0.28.2. Update `PINS`, `HASHES` and `VENDORED.md`, including the
  node-floor attribution (saxen only), the yaml export list (with
  `stringify`) and the measured payload.
- Record a known loss: moddle-xml 12.x printed unknown-namespace export
  warnings with `console.warn`; 13.x returns them. `pipeline.mjs`
  `serialise()` prints them, but the live `toXML` call inside the vendored
  `bpmn-auto-layout` drops them. Surfacing them
  would need a patched vendored bundle, so `VENDORED.md` records the loss.
- Capture a baseline (generated XML for every fixture and the demo package,
  plus BPMN/DMN render screenshots) before the re-vendor, then diff after.
  The `skip_specs` claim rests on that diff.
- Re-verify the second consumer, `rebuild-package-diagrams`: every asset
  path its `render.sh` inlines must still exist.
- Build with the repo's esbuild binary instead of `npx --yes esbuild@…`.
- No silent downgrade: if dmn-js 18 breaks a render, fix the viewer
  integration. Falling back to 17.x would bring back the ReDoS.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None, provisionally (`skip_specs: true`). The generated package format and
the viewer API are expected unchanged; render colours follow upstream
theme tokens, which is visual, not a contract. If the baseline diff shows a
consumer-visible format change, the change adds a spec delta and drops
`skip_specs` before ship (task 4.2).

## Impact

- Files:
  - Under `packages/pi-forms-bpmn/.pi/skills/bpmn-package-explorer/`:
    - `assets/bpmn-js/**`, `assets/dmn-js/**`, `assets/lib/*.mjs`
    - `assets/VENDORED.md`
    - `scripts/vendor.mjs`, `scripts/pipeline.mjs`
    - `references/layout-envelope.md`
    - possibly a DMN-with-DRD fixture
  - `packages/pi-forms-bpmn/AGENTS.md`
- Second consumer: `packages/eng-disciplines/.pi/skills/rebuild-package-diagrams`
  (reads `assets/bpmn-js/*`).
- No workspace dependency change.
- Licence unchanged: bpmn.io License (watermark kept), MIT, ISC.
- Docs: none - same skill behaviour, vendored versions only.
- Mockup: skipped — the viewers are third-party bundles; nothing in the
  dashboard UI changes.

## Discipline Skills

- `security-hardening`: the bump closes advisories in parsers fed untrusted
  BPMN/DMN. The vendoring tool also stops running install scripts and gains
  integrity checks.
- `review-code`: before commit.
