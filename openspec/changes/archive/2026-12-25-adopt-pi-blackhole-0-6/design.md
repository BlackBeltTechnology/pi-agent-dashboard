## Context

See proposal.md - Why. Facts:
- Fork layout: upstream `src/<x>` → `src/blackhole/<x>`, `tests/<x>` →
  `src/blackhole/__tests__/<x>`, `index.ts` → `src/blackhole/index.ts`
  (`FORK.md` "Upstream").
- `__tests__/provenance.test.ts`:
  - `:22` hard-codes the header regex `v0\.5\.20`; 267 files carry that
    header.
  - `:94-101` hard-code `UPSTREAM_KEPT_TESTS` length 162 and ported ≥ 154.
- Upstream v0.5.20...v0.6.0 changes 64 files:
  - Under `src`, `tests` and `index.ts` (49 files):
    - 32 modified KEPT: 21 sources incl. `index.ts`, 11 tests/fixtures
    - 5 new sources, 7 new tests
    - `core/recall-scope.ts` and 2 tests removed
    - `om/inline-compaction.ts` (+125/−75) and its test, dropped in the fork
  - 15 docs, CHANGELOG and packaging files.
- Large upstream deltas in fork-restructured files:
  - `hooks/before-compact.ts` (+97/−26). The fork extracted
    `buildCompactionResult` (`:433-440`), which takes a caller-evaluated
    `ctx.isMemoryEnabled` and `input.config`, where upstream reads
    `omRuntime`.
  - `commands/vcc-recall.ts`. Upstream renames to `blackhole-recall` and
    passes `omRuntime`; the fork must keep `context recall`, because
    `bind.ts` requires the `context ` prefix.
  - `__tests__/blackhole-recall.test.ts`.
- `__tests__/recall-parity.contract.test.ts:36-68` queries `{query:"#3:text"}`
  in an uncompacted session. Under 0.6.0's live-context refusal that returns
  the teaching note.
- Upstream v0.6.0 `tools/recall.ts` schema has no `additionalProperties:
  false`. pi 1.11.0 `validateToolArguments` ignores unknown properties.
- pi 1.11.0 `SessionManager.buildSessionProjection()` exists (already used by
  `pi-vendor/prepare-compaction.ts`). The fork's model input, however, goes
  through the kernel chassis `context` consumer chain.
- Upstream `v0.6.1` (2026-12-21, GitHub only, not on npm) adds OM fixes #227
  and #228.
- Type-checking this package uses `node scripts/tsc7-context-manager.mjs`
  (code-quality-loop: TypeScript 7 through the repo wrapper).

## Goals / Non-Goals

**Goals**
- Parity with v0.6.0 for recall, observer and compaction details.
- Every fork modification preserved, with test evidence.

**Non-Goals**
- v0.6.1: not on npm, so the parity devDependency cannot track it. It is
  recorded in `FORK.md` as the next re-base.
- Re-adding dropped modules.
- Renaming or retiring `recall` (that belongs to
  `context-manager-plugin-cutover`).

## Decisions

### D1 (durable) — Re-base per file from upstream diffs; fork-modified files by hand

- **Context:** `git apply --3way` cannot merge across repositories: this
  repo lacks upstream's blobs, and every fork file differs from upstream by
  its header and `.js` imports.
- **Choice:**
  1. Add the new upstream sources first (forked header, `.js` imports), so
     patched importers compile.
  2. For each KEPT file *without* a recorded fork modification: normalize
     both upstream trees into fork style first (forked header, `.js`
     suffixes, then `biome format --write` with the repo config; 63 of 100
     forked files differ from raw upstream only by Biome formatting). Then
     `diff -u` normalized v0.5.20 against normalized v0.6.0 and apply with
     `patch`; a rejected hunk is merged by hand.
  3. Hand-merge every file listed in `FORK.md` "Modifications to kept files"
     plus the heavily divergent ones. At minimum: `hooks/before-compact.ts`,
     `commands/vcc-recall.ts`, `index.ts`, `core/unified-config.ts`,
     `om/consolidation.ts`, `om/ledger/progress.ts`,
     `om/ledger/projection.ts`, `__tests__/blackhole-recall.test.ts`,
     `__tests__/append-before-compact.test.ts`,
     `__tests__/vcc-recall-drilldown.test.ts`,
     `__tests__/fixtures/pi-extension-api.ts`.
  4. Keep the fork's caller-evaluated `isMemoryEnabled`/`config` seam, the
     `context recall` name, the `/context` text and the no-config-write rule.
  - Preservation is proven by the fork-only suites; the `FORK.md`
    "Modifications" section is updated for every new hand-merge.
- **Rejected:** a wholesale copy, which loses fork edits silently.

### D2 (durable) — Upstream-delta table, test-enforced

- `FORK.md` lists every upstream path changed between the previous and
  current tag (all 64, docs included) with disposition `adopted`,
  `adapted (<why>)` or `n/a (<reason>)`.
- `__tests__/upstream-delta.ts` holds the path list, and
  `provenance.test.ts` asserts each path has a row.

### D3 (durable) — Headers name the last-synced tag

All headers are re-stamped `v0.6.0`. Unchanged files are byte-identical at
both tags.

### D4 (durable) — Parity against the real upstream package, on compacted history

- The `pi-blackhole` devDependency moves to 0.6.0, installed for real.
- `recall-parity.contract.test.ts` is rewritten: it compacts `#3` away
  first and calls `refs: "#3:text"`, because live entries are refused by
  design.

### D5 — Live-context detection across the fork's chassis

- Upstream `context-window.ts` rebuilds the projection from pi and
  re-applies only upstream's retained-output replay. The fork's model input
  comes from the chassis consumer chain.
- With only the blackhole replay consumer registered (today), the two
  agree.
- A test pins that agreement. A future chassis consumer that drops messages
  must extend `context-window.ts`, and `FORK.md` records that coupling.

## Risks / Trade-offs

- [Models replaying old `mode`/`expand` calls get a plain search] → upstream
  parity by choice; the tool description lists the new parameters.
- [Revert to 0.5.20 after sessions ran on 0.6.0] →
  - 0.5.20 delivers the leading system entry, so it rejects every 0.6.0
    marker (`start !== next`) and **re-observes the whole observed
    history**: costly LLM calls and duplicate observations.
  - 0.5.20 cannot resolve `mN` aliases (12-hex only).
  - Accepted, (durable) one-way: documented in the Migration Plan and
    `docs/context-manager.md`.
- [Model-supplied regex is compiled in `core/search-entries.ts` `safeRegex`
  (`new RegExp(pattern,"i")`, unbounded) and run over session text] →
  `security-hardening`: measure a catastrophic pattern against a large
  session.
  - If it can stall the session thread, add a fork modification (pattern
    length cap and match-time budget), record it in `FORK.md`, exclude it
    from byte-parity (parity scenarios use literal queries), and file it
    upstream.
  - Otherwise record the finding as accepted.
  - Outcome: it stalls. `(a+)+$` against one line of 28 `a`s and a `!` takes 4 s and doubles with every
    character. The fork modification is `core/regex-budget.ts` (75 ms match budget through `node:vm`, 512-character
    cap); a term over either limit is searched as literal text and the output says so.
- [`recall-service.ts` runs a full-session projection and rerank per call] →
  `performance-optimization`: compare p95 on a large session fixture for the
  calls both versions share (query search, recent list, `#N` drill-down via
  query in 0.5.20 vs refs in 0.6.0).
  - Baseline on the 0.5.20 fork (3,000-message session, 50 calls per case, 3
    runs, `recall-latency.perf.budget.test.ts`; "ratio" = p95 divided by the p95 of
    one read + `JSON.parse` of the session file, 13–17 ms):

    | Case | p95 | ratio |
    |---|---:|---:|
    | query search | 49–54 ms | 2.9–3.6 |
    | recent list (no arguments) | 1.1–1.9 ms | 0.07–0.14 |
    | `#N:text` drill-down (`query`) | 0.84–0.87 ms | 0.05–0.06 |
  - After (0.6.0, `#N:text` via `refs`), both versions run alternately on the same busy host, median p95 of 3 runs:

    | Case | 0.5.20 | 0.6.0 | factor |
    |---|---:|---:|---:|
    | query search | 110 ms | 113 ms | 1.0 |
    | recent list | 2.2 ms | 4.4 ms | 2.0 |
    | drill-down | 2.2 ms | 5.1 ms | 2.3 |

    The drill-down exceeds 2x: explained and accepted. 0.6.0 adds a fixed 2–3 ms per call on 3,000
    entries (session projection for the live-context guard, alias map, index map); it does not scale with the
    result.
- [Boundary compaction uses provider usage when present (system prompt
  included), else the raw estimate, which now excludes system entries] →
  boundary gating changes only when no provider usage exists: it fires
  later by the system-prompt size. This is covered by the ADDED
  requirement's estimate clause and a boundary-compaction contract test.

## Migration Plan

Single PR, no data migration forward. Treat it as one-way. Rollback is
lossy and expensive (see Risks):
1. a full re-observation of every session observed under 0.6.0
2. `mN` aliases unresolvable

Both are stated in `docs/context-manager.md`.

## Seams under test

- Ported upstream suites under `src/blackhole/__tests__/` (`recall-*`,
  `vcc-recall-*`, `context-window`, `observer-system-entry-exclusion`,
  `append-before-compact`): catch upstream-behaviour regressions in the fork.
- Fork-only suites (`bind.test.ts`, `config-compat.test.ts`,
  `static-check.test.ts`, `recall-parity.contract.test.ts`,
  `upstream-compat.contract.test.ts`, `registration.contract.test.ts`,
  `headless-export.contract.test.ts`, `boundary-compaction.contract.test.ts`,
  `identity`, `extension-points`): catch loss of fork edits, interop drift and
  registration/collision behaviour.
- `provenance.test.ts` (header, counts, delta table) and the kept-LOC test:
  catch `FORK.md`/NOTICE drift.
- Recall latency measurement on a large session fixture: catches
  performance regressions from the per-call projection.
