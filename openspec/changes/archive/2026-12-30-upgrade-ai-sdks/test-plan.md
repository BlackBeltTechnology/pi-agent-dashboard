# Test Plan — upgrade-ai-sdks

Stage: design   Generated: 2026-12-27

No spec deltas (`skip_specs: true`), so scenarios come from design D1-D3 and
its risks. No clarification gaps.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | design D2: no vulnerable copy returns once the override is gone | BVA on the fixed versions | L1 | automated | committed `pnpm-lock.yaml`; inline lockfile fixtures with `@modelcontextprotocol/sdk` 1.30.0 / 1.32.0, `body-parser` 2.3.0 / 2.4.0, `proxy-addr` 2.0.7 / 2.0.8 | `lockfile-advisory-floors.test.ts` checks every resolved copy against the floors | committed lockfile and 1.32.0, 2.4.0, 2.0.8 pass; 1.30.0, 2.3.0, 2.0.7 each fail naming package and version |

---

## Covered by existing checks (no new row)

- ACP handshake, v1 and v2 turns, hostile agent output (D1):
  `packages/server/src/acp-bridge/__tests__/` (`acp-connection`,
  `session-state`, `server-requests`, `host-parity`, `lifecycle-failures`) and
  `packages/shared/src/acp/__tests__/`. Run in task 1.3.
- A type import of the removed ACP SDK: `node scripts/tsc7.mjs --noEmit`, also
  in task 1.3.
- The shape of the overrides that stay: the blocker's own test-plan #E1.

## Not covered on purpose

- `pi-veo render` against a real or fake Google API: this change does not touch
  `@google/genai` (D3). `migrate-pi-veo-model` owns that test.
- The two ACP wire-format bugs in design.md "Findings outside this change".
  `fix-acp-config-option-id` owns the v1 bug.

## Coverage summary

- Requirements covered: D2 by a new test, D1 by existing suites, D3 changes nothing
- Scenarios by class: edge 1 · perf 0 · frontend 0 · error 0
- Scenarios by level: L1 1 · L2 0 · L3 0
- Scenarios by disposition: automated 1 · manual-only 0

## New infra needed

- none
