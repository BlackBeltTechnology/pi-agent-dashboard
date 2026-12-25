## Context

See proposal.md - Why. Facts, all under
`packages/pi-forms-bpmn/.pi/skills/bpmn-package-explorer/`:
- `scripts/vendor.mjs`:
  - `:35-50` `PINS`; `HASHES` follows.
  - `verify()` (`:80-95`) checks the two `HASHES.browser` files and the
    existence of `assets/lib/bpmn-pipeline.mjs` only.
  - `rebuild()` ends with `verify()` and fetches esbuild via
    `npx --yes esbuild@${PINS.esbuild}`.
  - The yaml entry (`:132-134`) exports `parse, parseDocument, Document`.
- `scripts/manifest.mjs:9,135` imports and calls `stringify` from
  `assets/lib/yaml.mjs`.
- `scripts/pipeline.mjs:19` keeps only `xml` from `toXML`.
- `scripts/fixtures.mjs` runs 24 fixtures (8 measured, 10 provisional,
  5 geometry, 1 nesting) plus an allow-list agreement check. It reports
  guard verdicts and does no XML comparison.
- `scripts/harness.mjs` `t()` never exits non-zero. Only
  `scripts/selftest.mjs` calls `report()` after importing the five other
  selftest files.
- `scripts/demo.mjs:76-88` emits a DMN with no `DMNDI`, so there is no DRD.
- Second consumer:
  `packages/eng-disciplines/.pi/skills/rebuild-package-diagrams/scripts/render.sh:93-95`
  inlines `assets/bpmn-js/*`.

## Goals / Non-Goals

**Goals**
- A reproducible, self-verifying vendoring tool.
- A closure consistent with declared ranges.
- An evidence-backed "no behaviour change".

**Non-Goals**
- New DMN features.
- `saxen` 12 (outside the closure).

## Decisions

### D1 (durable) — The vendoring tool proves every vendored byte

- `HASHES` covers every file under `assets/bpmn-js/`, `assets/dmn-js/` and
  `assets/lib/`.
- `nodeInputs` hold registry `dist.integrity` values. `--rebuild` compares
  them with the installed lockfile integrity and prints any mismatch.
- `verify()` checks every file hash plus `VENDORED.md` coverage of every pin
  and hash.
- `--rebuild` clears target dirs, rebuilds and prints hashes, and does
  **not** verify. The sequence is `--rebuild` → update `HASHES` and
  `VENDORED.md` → `verify`.
- **Why:** a partial copy, stale CSS or font, or a same-`index.js` patch bump
  (yaml) would otherwise pass.
- **Rejected:** checking `node_modules` input files offline (needs an
  install).

### D2 — Closure-driven pins

Pin exactly what `bpmn-moddle` 10.4.0's dependency ranges resolve to
(`moddle-xml` 13.0.0 → `saxen` ^11.2 → 11.2.0). esbuild is pinned at exact
0.28.2.

### D3 — No downgrade path for dmn-js

- dmn-js 17.x carries GHSA-827x-p4p3-vpw8 and has no backport.
- A render break is fixed in the viewer integration (`templates/viewer.js`),
  never by pinning back.

### D4 — Baseline diff decides `skip_specs`

- Before re-vendoring, save the generated XML of every fixture and of the
  demo package, plus BPMN and DMN (with DRD) render screenshots.
- After re-vendoring, diff them.
- Byte changes in XML (moddle-xml 12.3.2 export escaping, the 0.24 → 0.28
  esbuild jump) are listed and judged. Any change visible to a package
  consumer reopens the `skip_specs` decision.

### D5 — Export warnings: accepted loss on the layout path

`scripts/pipeline.mjs` `serialise()` (no callers today) prints returned
`warnings`. The live `toXML` call inside the vendored `bpmn-auto-layout`
(`assets/lib/bpmn-pipeline.mjs`) keeps `.xml` and drops them; restoring
that would mean patching a vendored bundle, so the loss is recorded in
`VENDORED.md`.

### D6 — Build with the repo's esbuild

`--rebuild` uses `node_modules/.bin/esbuild` (asserted equal to
`PINS.esbuild`). Replacing `npx --yes esbuild@…` removes the network fetch
and its install scripts.

## Risks / Trade-offs

- [Theme-token colour changes in bpmn-js 18.30+ and dmn-js 17.13+ shift
  render colours] → accepted as an upstream design change. The bpmn.io
  watermark must stay visible; the screenshot diff records the change.
- [saxen 11.2 adds `illegal value of xmlns:xml` errors, `illegal declaration
  of xmlns` warnings and a rewritten namespace save/restore] → the baseline
  diff covers namespace-heavy fixtures; any changed verdict or output is
  recorded.
- [Viewer bundle size grows] → `VENDORED.md` "Total payload" is updated
  with the `du -sh assets` value.

## Migration Plan

Single PR. Rollback = revert. Assets are self-contained.

## Seams under test

- `node scripts/vendor.mjs` (verify): catches drift between manifest, pins,
  browser and lib bundles. Misses runtime behaviour.
- `node scripts/selftest.mjs` (the aggregator that calls `report()`):
  catches generator, guard and manifest regressions through the rebuilt
  pipeline.
- `node scripts/fixtures.mjs` (all 24 fixtures plus the allow-list): catches
  guard-verdict flips.
- Baseline XML diff (D4, one-off, packages generated through
  `generate-cli.mjs`): catches serializer and parser output changes the
  guard ignores.
- Scripted Playwright viewer check (one-off, change dir): the only seam for
  the browser bundles (watermark, BPMN shapes, DMN table and DRD, no console
  errors).
