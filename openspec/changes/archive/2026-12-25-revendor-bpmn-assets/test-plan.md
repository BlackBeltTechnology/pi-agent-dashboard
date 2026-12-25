# Test Plan — revendor-bpmn-assets

Stage: design   Generated: 2026-12-25

No spec deltas (`skip_specs: true`, provisional per design D4). Scenarios come
from design D1–D6 and the vendoring contract in `assets/VENDORED.md`. The
skill's checks are Node scripts under
`packages/pi-forms-bpmn/.pi/skills/bpmn-package-explorer/scripts/`, which no
configured test-level glob matches; rows are remapped to the nearest level
and the remap is stated in each folded task. No clarification gaps.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | D1 verify covers every vendored byte | EP (intact / one CSS byte flipped / one font removed / one `VENDORED.md` hash edited / a `PINS` version missing from `VENDORED.md`) | L1 (remapped: skill script) | automated | `assets/` and `VENDORED.md` in each variant | `node scripts/vendor.mjs` | intact → exit 0; every variant → exit 1 naming the file or the manifest entry |
| E2 | D4 baseline diff decides `skip_specs` | before/after comparison | L1 (remapped: skill script) | automated | the XML of every `.bpmn` fixture, the full `fixtures.mjs` output, and the demo package generated through `generate-cli.mjs`, all captured before the re-vendor | regenerate after the re-vendor and diff | every difference is listed with its cause in `references/layout-envelope.md`; no guard verdict flips without a recorded cause; a consumer-visible format change triggers a spec delta |
| E3 | rebuilt pipeline keeps the generator working | regression suite | L1 (remapped: skill script) | automated | rebuilt `assets/lib/*.mjs` | `node scripts/selftest.mjs` (aggregator with `report()`) | exit 0, zero failures |
| E4 | second consumer's inlined asset paths | path contract | L1 (remapped: skill script) | automated | the asset paths `rebuild-package-diagrams/scripts/render.sh:93-95` reads | existence check after the re-vendor | every referenced path resolves |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | viewers render after bpmn-js 18.33 / dmn-js 18 (D3); bpmn.io watermark visible | rendered-DOM invariants | L3 (remapped: one-off Playwright script in the change dir, not a `tests/e2e` spec) | automated | generated BPMN package and DMN-with-DRD package served by `scripts/serve.mjs` | load each viewer page in Chromium | watermark element present and visible; BPMN canvas has ≥ 1 shape; DMN decision table and DRD present; zero console errors |

---

## Coverage summary

- Requirements covered: D1, D3, D4, the selftests, the second consumer (5/5)
- Scenarios by class: edge 4 · perf 0 · frontend 1 · error 0
- Scenarios by level: L1 4 (remapped) · L3 1 (remapped)
- Scenarios by disposition: automated 5 · manual-only 0

## New infra needed

- none (one-off Playwright script uses the repo's pinned Playwright)
