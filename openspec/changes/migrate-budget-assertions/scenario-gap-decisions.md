# Scenario-design gaps: decisions (migrate-budget-assertions)

scenario-design (stage design, HARD gate) found 9 Triple slots it could not fill from the artifacts. Each gap has its
candidates and the recommended answer. Owner answer: see the bottom line.

| Gap | Question | Candidates | Recommended |
|---|---|---|---|
| GAP-A-1 | Per-package exit check ("`--list <prefix>` has 0 FINDING"): where does the red-first test live without turning later groups' commits red? | A shipped parameterized test over a `LANDED_PREFIXES` array in `budget-assertions.test.mjs`; each group appends its prefix; the flip deletes it (the whole-tree strict wrapper covers it) · B never shipped: a throwaway check in each group's Verify task · C one whole-tree test only at the flip | **A** |
| GAP-F-1 | Strict mode with an unknown option (`--wran`) | A `::error::budget guard error: unknown option …`, exit 1 · B warning, run anyway | **A** |
| GAP-F-2 | Strict mode, clean tree, unwritable `GITHUB_STEP_SUMMARY` | A exit 1 with `::error::budget guard error:` (any internal error fails) · B exit 0, annotation only | **A** |
| GAP-F-3 | Strict mode, clean tree, `GITHUB_STEP_SUMMARY` set | A append the heading with count 0 (same path as `--warn`) · B write nothing | **A** |
| GAP-G-1 | G4 `Math.abs(a - b)`: does it apply to two durations too? | A instant-class operands only; durations are still reported · B any clock-tainted operands | **A** |
| GAP-G-2 | Marker with an empty reason: is the statement under it still reported? | A marker finding only; statement excused · B marker finding AND statement reported (an invalid marker exempts nothing) | **B** |
| GAP-L-1 | Real-process spawn predicate accepts `import type { spawn }`; the `real-process-exempt:` regex accepts an empty reason | A fix both in `real-process-project-guard.test.ts` (value import only; marker anchored to a line comment with non-blank reason), add fixtures · B narrow the spec to today's code · C fix only the empty reason | **A** |
| GAP-L-2 | "No duplicated helpers" (D3): automated check? | A static test over the D3 named extraction targets only · B generic lint with a carve-out marker · C review only (manual-only) | **A** |
| GAP-L-3 | "Threshold unchanged" on every MOVE: what is the signal? | A throwaway per-group script joining removed bound literals (blocking) with added ones (budget) via `git diff -M`; rows are manual-only / ship-gate · B shipped test against `inventory.md` · C reviewer sampling | **A** |

Owner answer (2026-11-24): accept all recommendations — A-1 A, F-1 A, F-2 A, F-3 A, G-1 A, G-2 B, L-1 A, L-2 A, L-3 A.
