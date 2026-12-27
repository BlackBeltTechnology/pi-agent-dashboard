# Test Plan — upgrade-typescript-7

Stage: design   Generated: 2026-12-27

Sources: the two ADDED `code-quality-loop` requirements (7 scenarios), design
D3 and D4, and the 7.0.2 → 7.1.2 differences in design "What changes". No
clarification gaps.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | code-quality-loop "Filtered type-checks fail closed" (Only another package has errors); 7.1 exits 2 on errors | decision table (exit status × diagnostic location) | L1 | automated | stand-in compiler: (a) exit 0, no output; (b) exit 2, one `packages/kb-extension/` diagnostic; (c) exit 2, one `packages/kb-extension/` and one `packages/context-manager/` diagnostic | run a copy of `tsc7-context-manager.mjs` next to the stand-in | (a), (b) exit 0 and print `ok`; (c) exits non-zero and prints the `packages/context-manager/` line |
| E2 | code-quality-loop "Lint covers the team app" (Quality oracle gets past the team app) | EP (leg present / absent) | L1 | automated | root `package.json` scripts `lint` and `quality:changed` | split on `&&`, run the leg that names `packages/team-app` | exactly one such leg in each script; it exits 0 and prints no `error TS` |
| E3 | D1, build output does not change with the compiler | EP over built packages that E8 does not cover | L1 | automated | `openspec-pipeline` build config | emit with 5.9 and with the wrapper into temp directories | same file list and same bytes, no exceptions |
| E4 | code-quality-loop "Lint covers the team app" (Team app type error fails CI) | EP (clean / failing) | L1 | automated | temp tree with the real wrapper scripts, linked `node_modules` and one-file projects; a type error only in `packages/team-app` | run the root `lint` command string there | non-zero exit, output contains `packages/team-app/` and `TS2322`; exit 0 once the error is removed |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | D4, notice shows project names | state-transition (allowed → not allowed) | L1 | automated | projects `billing` (`billing-api`) and `crm` (`crm-web`); skill `review` allowed only in `billing`, ticked | tick `crm` in the persona editor | the `[role="status"]` notice contains `review` and `crm-web` |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | "Filtered type-checks fail closed" (Compiler is missing) | fault injection (abort) | L1 | automated | `typescript-7` not installed; real `tsc7.mjs` copied to a temp directory | run the copied `tsc7-context-manager.mjs` | non-zero exit, no `ok`, output names `typescript-7` and `pnpm install` |
| X2 | same (Compiler crashes; Compiler crashes after reporting another package's error) | fault injection (abort) | L1 | automated | stand-in compiler behind the real `tsc7.mjs`: (a) `panic: boom` on stderr, exit 2; (b) a located `packages/kb-extension/` diagnostic, then (a); (c) that diagnostic, then SIGKILL (not on Windows) | run the copied script | all exit non-zero, no `ok`; (a), (b) print `panic: boom`, (c) prints `SIGKILL` |
| X3 | same (Diagnostic without a file location) | fault injection (bad config) | L1 | automated | stand-in compiler exits 2 and prints `error TS5058: ...`, (a) alone, (b) with a located `packages/kb-extension/` diagnostic | run the copied script | both exit non-zero, print the TS5058 line, no `ok` |

---

## Already covered, no new row

- The wrapper forwards a non-zero exit code and runs a 7.x compiler:
  `tsc7-wrapper.test.mjs` E1-E3 (tests for non-zero, so exit 2 is fine).
- `typescript` stays on 5.x: `tsc7-wrapper.test.mjs` E6.
- Emit of `app-kit`, `bus-client`, `context-budget` and `kb`: E8. `tix` and
  `tix-api` have no row: they were never built with 5.9, so 5.9 is no baseline
  for them. Task 3.2 compares all 7 packages before and after the bump.
- `erasableSyntaxOnly` still reports TS1294: `loader-neutral-source.test.mjs` E10.
- Wrong `send` calls are still rejected: `send-types.test.ts`.
- The skill form after narrowing: `skills-panel.test.tsx` (new, edit, read-only).

## Coverage summary

- Requirements covered: 2/2, D1, D3, D4
- Scenarios by class: edge 4 · perf 0 · frontend 1 · error 3
- Scenarios by level: L1 8
- Scenarios by disposition: automated 8 · manual-only 0

## New infra needed

- none
