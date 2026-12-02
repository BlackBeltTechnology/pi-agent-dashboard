# Design: migrate-budget-assertions

## Context

`stabilize-blocking-test-lanes` (archived `2026-11-23`) shipped the nightly budget lane, moved the eight budget cases seen failing in CI, and shipped the guard `scripts/check-budget-assertions.mjs` in warn-only mode. The guard header says so (`scripts/check-budget-assertions.mjs:2-18`). The `ci.yml` step runs it with `--warn` (`.github/workflows/ci.yml:140-146`). `--warn` always exits 0 (`scripts/check-budget-assertions.mjs:937-957`).

`inventory.md` in this change is the rebuilt record. It was built from `node scripts/check-budget-assertions.mjs --list` at `b23e74256` (387 findings, 4 allow-listed) plus 58 hand-pass rows, read by hand. It holds 449 rows over 262 test files: MOVE 155, MOVE+SPLIT 107, REWRITE 122, REWRITE+COPY 7, ALLOW-LIST 21, NOT-A-BUDGET 33, EXEMPT 4 (`inventory.md` "Summary", after doubt cycle 2), giving 164 budget files. The `--list` count was re-run during this planning pass and is unchanged (4033 files · 387 findings · 4 allow-listed).

Owner decisions O1–O8, O2a, O3a, O3b and planner defaults P1–P11 were taken in this planning pass. They are restated below where they apply. `inventory.md` applies them row by row.

**Owner decisions.**
- O1: no file check for allow-list admission, in the server or elsewhere. The reason names the spawned process or binary (or spawn site) and the timeout the bound is built from. The guard checks a non-empty reason and exactly one match (D7).
- O2: R1 is narrow. Only a liveness deadline of a real OS process that is the case's only own-vs-outer discriminator is ALLOW-LIST. Worker threads and in-process fakes do not count. A spawned-process performance measurement is MOVE. A deadline whose case already asserts a discriminating outcome is REWRITE (D1).
- O2a (doubt cycle 1): the bound is a production, spec or case timeout plus a slack the reason states, below the outer deadline it tells apart. Strict equality is not required. The entry count is derived: 21 (D1, D7).
- O3: guard false positives. (i) General fixes G1–G5 (D4). (ii) The per-occurrence marker `// budget-exempt: <reason>`, refused on a duration (any clock difference not shifted by a constant, and duration readings; cycle 3) or a memory reading (D6).
- O3a (doubt cycle 1): a comparison is an ordering check only when NEITHER side is derived. `expect(Date.now()).toBeLessThan(t0 + 1000)` stays flagged (D4 G3).
- O3b (doubt cycle 2, Q1 = A): G1 is narrowed. An object-literal property holding only an instant (or an instant ± a constant, e.g. `timestamp: Date.now()`) does not taint; a property holding a duration or memory taint still taints. One test edit (B-srv-95). The B and C variants (literal O3 (i) incl. returns; property-precise taint) are dropped (D4 G1, D6).
- O4: allow-list key = file + case title + normalized first line (D7).
- O5: `KB_MEASURE` is the only measurement gate. The `PI_BENCH` files drop their gate and move. `RUN_CI_SCENARIOS`, `CI_SCENARIOS` and `adopted` are not measurement gates (D8).
- O6: one ADDED requirement: a time or memory bound stated in a capability spec is verified by the nightly budget lane. MODIFIED deltas only where a spec names a suite, lane or gate that changes. The deck3d contradiction is follow-up F1 (D13).
- O7: electron gets a hand-listed root project `packages/electron/vitest.budget.config.ts`. The `tee.test.ts` P1 case moves to `tee.budget.test.ts` (D9).
- O8: the 4 seed `LIVENESS_ALLOW` entries stay, re-keyed under O4. 21 entries in total, a derived count (B-scripts-09 is MOVE+SPLIT under O2) (D1, D7).

## Goals / Non-Goals

**Goals**
- Every inventory row gets its disposition. No upper-bound wall-clock or process-memory assertion remains in a blocking lane, except the 21 allow-listed real-process liveness deadlines (21 ALLOW-LIST rows, 21 `LIVENESS_ALLOW` entries).
- The guard closes the false-positive shapes and the blind spots the hand pass found. It then exits 0 over the whole tree with no baseline file (A8).
- The guard is blocking in the `ci` job, in ship-it step 4.4, and in `npm test` through the `scripts` wrapper test (so also the release tag gate).

**Non-Goals**
- No change to the lane mechanism, the selector, the nightly rerun or CodeQL. The core owns them.
- No threshold re-tuning. No trend store. Blocking copies keep full scale (P3).
- No re-move of the cases the core already moved (the `*.budget.test.*` files at `b23e74256`).
- No cross-module dataflow in the guard.
- No fix of the deck3d spec-vs-test contradiction (F1, follow-up).

## Decisions

### D1. Disposition rule (first match wins)

Each row takes the first rule that matches, in this order. The inventory cites the rule per row.

| rule | test | disposition |
|---|---|---|
| R0 | The flagged statement is not a budget under core D4: byte size, count, lower bound, ordering check (including an overlap check asserted from start and end instants), a value not derived from a real reading (e.g. a model threshold), a clock faked in a way the guard missed, an injected clock. A poll ceiling that states no promise is not rowed (P6); a case under the declared gate is EXEMPT (D8). | NOT-A-BUDGET (guard-fixed, marker-excused, or edited). The guard is fixed (D4) or the occurrence carries a marker (D6). |
| R1 | Narrow liveness rule (O2). The bound is the liveness deadline of a real OS process: `child_process`, a real server binary or a real browser. Worker threads (P2) and in-process fakes do not count. The bound is a production, spec or case timeout plus a slack the reason states, and stays below the outer deadline it tells apart (O2a). AND the bound is the only thing in the case that tells its own deadline from an outer one. | ALLOW-LIST (D7). |
| R2 | The bound is on a memory amount. | MOVE |
| R3 | Relative bound: bounded by another measurement, times or plus something. | MOVE |
| R4 | The case or describe is named as performance: a P-id (`P1:`, `#P3`), or perf, bench, latency, throughput, overhead, p95, p99, percentile. "budget" counts only as a performance budget, with a time or memory unit or a perf context. A production-policy budget, such as the worktree "whole-batch admission budget", goes to R5 (P1). | MOVE, always with the D3 split (P1). A P-id deadline's functional outcome stays blocking. |
| R5 | A timeout, abort, kill or hang path whose outcome is asserted. The bound only proves "it did not hang". | REWRITE (D2) |
| R6 | Complexity or speed words: linear, quadratic, fast, slow, "ms per", or "within N ms" as the point of the case. | MOVE. A ReDoS or complexity-only case with no functional outcome moves whole, with no blocking copy (P7). |
| R7 | The bound is the only assertion of the case. | MOVE |
| R8 | Otherwise. | REWRITE when a fake clock or an overlap check (start and end events) can replace the bound. Otherwise MOVE. |

Under O2, two R1 neighbours do not admit:
- A performance measurement of a spawned process (P-id, ms per op, launch time subtracted) is not a liveness deadline, so R1 does not match; R3/R4 apply → MOVE.
- A real-process deadline in a case that already asserts an outcome telling its own timeout from an outer one: R1 does not match, because the bound is not the only discriminator; R5 applies, unless R2–R4 match first (a P-id or perf-named case goes to R4, MOVE with the D3 split, and its outcome stays blocking) → REWRITE (a)(b). The case stays blocking without the bound.

**Carried seeds (O8).** The four `LIVENESS_ALLOW` entries carried from `stabilize-blocking-test-lanes` (B-srv-12, B-srv-14, B-srv-133, B-srvd-28) stay ALLOW-LIST whatever R1–R8 give. This is the only exception to first-match.

Example: `mock-site-serve.test.ts:145` (B-mockup-05) was ALLOW-LIST in the slices. It is now MOVE+SPLIT, because the `http://localhost:${port}` text appears only when the start succeeds inside `READY_TIMEOUT_MS`.

Further rules:
- **P6 polls.** A poll helper with its own ms ceiling is a budget only when the case title or a comment states the time as a promise. Otherwise it is a D4 poll and gets no row (`inventory.md` F7).
- **P8 anti-vacuity partners.** The partners of a moved perf case move with it (display-fit-perf X1/E1/E2/X2).
- **P9.** Timing-sensitive overlap checks that stay blocking are accepted as they are (grep-routes #X1).
- **EXEMPT.** A case under the declared `KB_MEASURE` gate stays where it is (D8). Rows: M-kbp-01, M-kb-03, M-kbp-02, M-kbp-03.

### D2. REWRITE recipe

A REWRITE keeps the case blocking and keeps it failing on a hang. Every REWRITE row states which steps apply.
- (a) Delete the bound. Await the outcome, or `vi.waitFor` it, under the package `testTimeout`.
- (b) Assert the outcome that tells the case's own timeout from an outer one: an error code, a reason string, a kill signal, a state. Example: B-kb-13. The message `timed out after 200 ms` is built only by the code's own abort timer, so it tells the two apart.
- (c) Fake the clock when elapsed time is the behaviour.
- (d) Assert overlap with start and end events.
- (e) Never add a fixed sleep. Never shorten a per-test timeout.

**P3.** A functional case that needs a real time window may pass a LARGER production option in its blocking copy (`deadlineMs`, `challengeMs`, `staleMs`), so the outcome no longer races the host. A shorter timeout is never allowed, by (e). Blocking copies keep full scale.

**REWRITE+COPY.** A spec may state the bound (`inventory.md` "Spec-stated bounds"). Then the functional case is rewritten and stays blocking, and a timed copy with the unchanged bound goes to the budget file. Seven rows, for example M-srv-01 (`baseline-content-security-policy`) and B-ext-07 (`bridge-extension` :769-770).

### D3. Case-level split rule and shared helpers

The core rule (archived design D6, `openspec/changes/archive/2026-11-23-stabilize-blocking-test-lanes/design.md:191`) now applies to every MOVE:
- A moved case may have other assertions that check a functional outcome. If no remaining blocking case asserts that outcome, the case keeps a blocking copy without the bound (MOVE+SPLIT).
- When a blocking case already covers the outcome, the row names it and the case moves whole (MOVE).

**Budget file naming.** The budget file sits in the source file's directory.
- `x.test.ts` becomes `x.budget.test.ts`.
- `x.perf.test.ts` and `x.bench.test.ts` become `x.budget.test.ts`, by a whole-file `git mv` when every case moves.
- `packages/server/src/access/__tests__/ladder-perf.budget.test.ts` already exists. B-srvd-01/02/03 are appended to it (F6).

That gives 164 new budget files (`inventory.md` "Budget files per package").

**Shared helpers.** A split file and its budget sibling do not duplicate file-local helpers. This is the core rule at `…/2026-11-23-stabilize-blocking-test-lanes/design.md:193`. Each row's "helpers to extract" cell names what both files need, with path:line. Those helpers move to a sibling `helpers/` module, or to `test-support/` where the package already uses one.

Named targets include:
- `packages/extension/src/__tests__/helpers/credential-guard-harness.ts` (B-ext-04)
- `__tests__/helpers/project-trust-fixtures.ts`, `connection-fakes.ts` and `auto-start-deps.ts` in `packages/extension`
- `path-gate/__tests__/helpers/handler-harness.ts`
- `lib/__tests__/helpers/selection-dom.ts` and `lib/chat/__tests__/helpers/` in `packages/client`
- `helpers/status-all-fixture.ts` in `packages/server`
- `openspec/__tests__/helpers/lifecycle-harness.ts`
- `scripts/__tests__/helpers/spec-collateral-fixtures.mjs` and `build-test-index.mjs`

**No-duplicate check (scenario-design L-2).** A static test (`packages/shared/src/__tests__/budget-helper-extraction.test.ts`, L1, modelled on `test-collection-completeness.test.ts`) asserts the D3 named extraction targets above exist as sibling `helpers/` (or `test-support/`) modules and that no moved-from blocking file and its budget sibling both define the helper's exported function names locally. It covers the named targets only; there is no generic duplicate-helper lint and no carve-out marker. Other helpers named in a row's "helpers to extract" cell are checked at review.

The one allowed exception keeps the core precedent (`…/design.md:200`, `provisioning`). Mutable module state that the blocking file reassigns in a module-level `beforeEach` is copied into the budget file, not extracted. The row must say so.

**Client node list.** Client budget files stay in the `node` project: an environment change would time different setup work, a hidden re-tune. Every new client budget file whose source is in `NODE_ENV_TESTS` is ADDED to `packages/client/vitest.node-tests.ts`: `linkify-tool-output.budget.test.ts` replaces the renamed `linkify-tool-output.perf.test.ts` entry (`:96`, replaced, not dropped); the copies of `extract-urls` (`:81`), `sidebar-dnd` (`:126`) and `mermaid-repair` (`:141`) are added. Each client budget file inherits its source file's project. The node config's new `exclude` is in D9. E11 (`packages/client/src/__tests__/client-env-split.test.ts:41-50`) keeps passing: it pins `"...NODE_ENV_TESTS"` in the jsdom config and `"include: [...NODE_ENV_TESTS]"` in the node config, both unchanged, and the node list names existing files only (`inventory.md` "Vitest configs" notes).

### D4. Guard false-positive fixes (O3 i)

All changes are in `scripts/check-budget-assertions.mjs`. `:N` cites into it are HEAD of develop before this change. Each shape gets a fixture test in `scripts/__tests__/budget-assertions.test.mjs`, built from the cited row's real line, with one negative and one positive case. The positive case is the nearest budget the fix must still flag.

**Taint classes (used by G1, G3, D6).** Today a taint carries only reading kinds (`holdsKinds`, `:682-694`). Each reading and each taint now also has a class:
- **instant**: `performance.now()`, `Date.now()`, the `new Date()` forms, and `process.hrtime()`/`process.hrtime.bigint()` with no argument; also an identifier or member chain carrying only these.
- **derived**: built by a binary arithmetic operator (`- + * / %`) with a reading or tainted operand (O3a), or holding a derived identifier, or holding a duration or memory reading.
- **duration** (a subset of derived): holds a duration reading, or a duration identifier, or a `-` with a clock-tainted operand whose other operand is not a constant. Duration readings are `process.uptime()`, `process.hrtime(<arg>)`, `startLagMonitor()`, `withEventLoopLag(`, and histogram `.max`/`.mean`/`.percentile(`.
  - A `-` with a clock-tainted operand is a duration unless the other operand is a **constant** in G5's sense (numeric-literal expression, a bare identifier bound by `const` to one, or a bare value-import). `Date.now() - job.startedAt`, `Date.now() - ev.t`, `Date.now() - x` (any `let`, parameter, member chain or call) are durations even when the other operand holds no tracked reading.
  - A `+` of a non-duration clock value and an operand with no reading stays derived, not a duration (`Date.now() + 8500`, `t0 + timeoutMs` are deadline instants).
  - Rows still pass: `NOW - DAY` (`DAY` const literal, `headless-pid-registry-restored-identity.test.ts:35`), `S - 1000`, `S + 1000`, `Date.now() - 1_000`; the G1 rows (bare instants, `Date.now() + 8500/5500`); B-shared-17's edit (`ms - performance.timeOrigin`: no clock-tainted operand).
- **memory**: any memory-class reading or taint. It is always derived.
- Type algebra is not modelled. Instant − duration counts as a duration, which is conservative: it refuses a marker.
- A member chain (`a.b`, `a[k].c`) carries its root identifier's taint. An untainted root means no reading.
- Fixtures: (a) `expect(Date.now() - job.startedAt).toBeLessThan(5000) // budget-exempt: x` → marker refused, line reported; (b) `const ev = { t: Date.now() }; … expect(Date.now() - ev.t).toBeLessThan(100) // budget-exempt: x` → refused; (c) `samples.push({ ageMs: Date.now() - rec.createdAt }); expect(Math.max(...samples.map(s => s.ageMs))).toBeLessThan(100)` → reported (G1 keeps a duration property tainting).

| code | shape (today's code) | fix | example row |
|---|---|---|---|
| G1 | Declarations and assignments taint their name from the whole right-hand side (`:457-520`). So `{ timestamp: Date.now() }` taints the event literal and everything built from it. | O3b. A reading or tainted identifier in an object-literal property value does not taint the enclosing name when its taint is neither duration nor memory (taint classes above). A duration or memory value in a property value taints the name as today. The rule applies to: the right-hand side of a declaration or assignment; the arguments of a `push(`/`set(` call (`:522-546`); **every `return` expression under G2**, shorthand properties included (`{ times }` is `times: times`). An object literal is a `{` whose previous significant token (masked text) is `=`, `(`, `,`, `[`, `:`, `?` or `return`. `=> ({` is covered by `(`. `=> {` is a block body and never a literal. With nested literals, the innermost literal decides. Reading `o.t` later carries `o`'s taint (member-chain rule), which G1 left empty; no per-property state exists. `Date.now() - o.t` is still a duration (taint classes). Positive fixtures: E38 `return { times }` (`scripts/__tests__/budget-assertions.test.mjs:143-160`) and `return { p99Ms: h.percentile(99) / 1e6 }` stay reported. | B-srv-64 (`memory-event-store.test.ts:689`, byte size of a payload whose event literal holds `timestamp: Date.now()`), B-google-01/02 (`google-http.test.ts:199,230`, the reading sits in the `headers` property value) |
| G2 | A same-file function is tainted when its body holds a reading (`:548-567`). A `const f = (…) => …` arrow is tainted through its declaration. | A function or block-bodied arrow is tainted iff ANY `return` expression at the function's own level holds a reading or a value tainted by a function-local fixed point. That fixed point is the same assignment and collection rules run over the function body. Nested function bodies are excluded. A bare `return;` is ignored. `yield` and `throw` do not taint. An expression-bodied arrow's expression is its return. Fixture: a helper with a `Date.now()` deadline loop returning a byte count is not tainted. A `const\|let f = (…) => …` or `= function …` declaration is excluded from the generic declaration taint (`:458-505`) and routed to this return analysis. An expression body is its return. G1 runs inside each return expression before the 'holds a reading' test. | B-srvd-27 (`keeper.test.ts:966`: `waitForStableSize` reads `Date.now()` only for its own deadline loop and returns a byte count) |
| G3 | The ordering exemption covers only a bound side without arithmetic in a relative candidate (`:762`). | A candidate is an ordering check when NEITHER side is derived (O3a). Each side is one direct clock-reading call, one identifier or member chain with instant or no taint, or holds no reading, and has no arithmetic operator over a reading. This replaces the `:761-762` relative-only exemption with an unconditional ordering test; a candidate whose bound holds no reading also qualifies. `expect(elapsed).toBeLessThan(100)` and `expect(Date.now()).toBeLessThan(t0 + 1000)` stay flagged. Fixtures: the positive `expect(end).toBeLessThan(start + 50)` is reported; the negatives `expect(Date.now()).toBeLessThanOrEqual(record.expiresAt)` and a synthetic count `expect(w.probe.mock.calls.length).toBeLessThanOrEqual(2)` with `w` tainted only in-case by instants are not. | none at HEAD; fixture only (every former G3 row is a `toBeGreaterThanOrEqual` on a member chain, which G5 drops first). |
| G4 | `Math.abs(a - b)` is read as arithmetic on readings. | A measured side that is `Math.abs(<x> - <y>)`, where both `<x>` and `<y>` carry an instant-class taint (a bare instant reading, or a name holding only instants; scenario-design G-1), is not a budget. It compares two instants. An operand holding a duration, memory or derived taint (e.g. `d1 - d2` of two `performance.now() - t0` values) keeps the assertion reported. Fixtures: two `Date.now()` readings → not reported; `Math.abs(d1 - d2)` of two durations → reported. | none at HEAD; fixture only |
| G5 | `toBeGreaterThan[OrEqual]` always reads the matcher argument as the measured side and the `expect` argument as the bound (`:663-665`). | This holds only when the `expect` argument X is a constant limit. That means a numeric-literal expression, or a bare identifier bound in the file by `const` to one, or a bare identifier imported into the file. A numeric-literal expression is numeric literals (`_` separators, exponent, hex allowed) joined by `+ - * / %` and parentheses, optionally followed by `as const`. Imported means a named or default value-import binding of that single identifier, not `import type`, not a namespace member `ns.X`. A member access, a call, a `let` or a parameter is a possible clock value, so the candidate is dropped. Fixtures pin `const L = 10_000 + 20_000` (constant), `import type` (not constant) and `ns.LIMIT` (not constant). E45 (`scripts/__tests__/budget-assertions.test.mjs:347-367`) breaks under G5 (`limit` is a free identifier): its positive half declares `const limit = 1000`; a new negative keeps the free/`let limit` form unreported. | B-srv-06 (`auth.test.ts:40`, `expect(payload!.exp).toBeGreaterThan(Math.floor(Date.now() / 1000))`) |

The guard fixes, the 2 test edits and the 2 markers cover 32 of the 33 NOT-A-BUDGET rows:
- G1: B-srv-64/67/68/69/70/71/72, B-srvd-07/08, B-google-01/02 (B-srv-67/68/69 share `mkUpdate`, G1 + G2)
- G2: B-srvd-27, B-srv-67/68/69/70/71
- G3: none (fixture only)
- G5: B-srv-04/06/07/19/57/99/100/101/102/132, B-shared-15/23, B-client-08, B-kb-12, B-kbp-01, B-clientutils-01
- G4: none
- edited: B-shared-17 (compare with `performance.timeOrigin`, `platform-process.test.ts:290-292`), B-srv-95 (`measureMints`, `preview-pool-soak.test.ts:178-200`, logs its own p50/p95 and returns `{ attempts }`)
- marker (D6): B-srv-49/50

M-scripts-02 is guard-blind.

**Regression check.** After the D4 and D5 changes, `--list` over the tree at the guard-group commit is compared with the inventory. The join is on the O4 key (file + normalized case title + normalized first line), which survives line drift.
- EXPECTED = every `--list`-sourced row (B-*) whose disposition is not NOT-A-BUDGET or EXEMPT, plus the P5 rows (M-kbp-05, M-kbx-01, M-kbx-02, M-mcpc-01, M-automation-01, M-deck3d-01, M-mockup-01) and the D5 `withEventLoopLag` rows M-kb-07, M-kb-08, M-kb-09, M-kb-10, M-kb-11, M-kbx-03 (`verdict.test.ts:602,603,610`, `walk-yield.test.ts:38,49`, `query-worker-tools.test.ts:148`).
- ACTUAL = FINDING ∪ ALLOWED lines.
- ACTUAL must equal EXPECTED. EXEMPT (gate) lines must be a subset of the four EXEMPT rows; they may include `kb-plugin/src/server/__tests__/reindex-measure.test.ts:53,57` (M-kbp-02/03) once the D5 prefilter admits the file. MARKED lines must equal {B-srv-49, B-srv-50}. The two markers land in the guard group (first), in the same commit as the marker grammar, so the check holds there.
- EXPECTED keeps M-mcpc-01 and B-mcpc-01 (`admission-burst.test.ts:147,161`; the returned literal at `:119` holds the duration `healthMs` and `hist.percentile(99)`, so O3b keeps it tainted).
- An extra ACTUAL line on a row already dispositioned NOT-A-BUDGET or EXEMPT is a guard-fix or fixture gap, never a new row.
- A missing EXPECTED row is a fixture gap. An extra ACTUAL line (for example one G3 newly exposes) becomes a new inventory row with a D1 disposition before the guard group closes. Hand-pass M-rows other than those above are guard-blind by design and out of the check.
- The join is a throwaway script in the guard task. It is not shipped.

### D5. Guard blind-spot extensions (P5)

**Reading class.** Every `READINGS` entry (`:123-147`) gets a field `class: "clock" | "memory"`. Entries with a `clock` value, `process.uptime()` and `startLagMonitor()` are clock. `process.memoryUsage()`, `getHeapStatistics()`, `process.resourceUsage()` and `rssBytes()` are memory (the header calls them process-memory readings, `:9-10`). The entries `process.uptime()` and `startLagMonitor()`, and the new `withEventLoopLag(` entry, also get the field `duration: true`. `process.hrtime` is split (today one entry, `:139`): the no-argument and `.bigint()` forms are instant; `process.hrtime(<non-empty arg>)` is a duration (the regex captures the argument). Histogram members are durations. The D6 refusal and G1 read `duration`/`memory`, never the bare `derived` bit.

| extension | today | change | rows it exposes |
|---|---|---|---|
| `monitorEventLoopDelay` histograms | not a reading (`READINGS` `:123-147`) | `const h = monitorEventLoopDelay(` or `let h = monitorEventLoopDelay(` marks `h` as a histogram. `h.max`, `h.mean` and `h.percentile(` (dot form only) are duration readings. `h.min`, `h.reset()`, `h.enable()` and other members are not. Fixtures: `h.reset()` and `h.min` are not reported. | M-kbp-05, M-kbx-01, M-kbx-02, M-mcpc-01, M-automation-01 |
| `for (const … of <tainted>)` and destructured `.entries()` | a `const` with no `=` taints nothing (`:457-505`) | Every name bound by the `for (const … of X)` pattern takes X's taint. A call `.entries()`, `.values()` or `.keys()` on a tainted root carries the root's taint. `for await` is treated the same. Mechanics: a `const\|let\|var` declaration inside a `for (` header with `of` takes the `of` operand (to the header's closing `)`) as its expression. A `.entries()`/`.values()`/`.keys()` call holds its receiver root's taint (`holdsKinds` already skips the member name, `:682-694`). | M-deck3d-01 |
| indexed collections `times[k].push(` | the receiver regex allows only dotted names (`:522-546`) | Receiver regex `/([A-Za-z_$][\w$]*)((?:\s*(?:\.[\w$]+\|\[[^\]]*\]))*)\s*\.(?:push\|set)\s*\(/` (keeps today's `\s*\(`, `:523`). Tainted names: the leading identifier (capture 1) and, when the last segment is a `.name`, that name (today's `segs.at(-1)`, `:540`). Never a string containing `[`. | M-mockup-01 |
| `withEventLoopLag(` helper | not a reading | A listed helper reading, class clock, `duration: true` (`packages/kb/src/__tests__/helpers/event-loop-lag.ts:5`, returns `elapsedMs`/`maxDelayMs`), on the precedent of `startLagMonitor` (`:145`). | M-kb-07/08/09/10/11, M-kbx-03 (M-kb-09 → allow-list entry; the others are MOVE+SPLIT and leave their blocking files in the kb / kb-extension groups) |

**Prefilter.** `READING_PREFILTER` (`:148-150`, applied first in `detectHits`, `:697`) gains `monitorEventLoopDelay`, `withEventLoopLag` and `budget-exempt`, so a file that measures only through these helpers, or carries only a marker, is scanned (today `walk-yield.test.ts` and both `reindex-measure.test.ts` match it 0 times). Fixtures: a file whose only reading is `withEventLoopLag(` is reported; a file with only a stale `// budget-exempt: x` marker reports the marker.

These stay hand-pass items, with no guard change: `Promise.race` vs `setTimeout`, `withDeadline`, `AbortSignal.timeout`, poll ceilings, other helper-returned readings, spawned-child measurements. Each found row is rewritten or moved in this change. `process.cpuUsage()` stays a non-reading (core D4). The guard header's "cannot detect" list (`:54-79`) is updated to match.

### D6. Per-occurrence marker `// budget-exempt: <reason>` (O3 ii)

The marker is the escape for residue the general fixes cannot reach: counts or bytes over a tainted object, and injected clocks.

**Grammar.** A marker is a `//` line comment whose text matches `/^\/\/\s*budget-exempt:(.*)$/` (case-sensitive). The reason is the capture, trimmed.
- `maskSource` (`:163-252`) today blanks comments and strings alike and records nothing. This change extends it to also record line-comment `[start, end)` ranges. A marker counts only when its `//` starts at a recorded range.
- Text inside a string, template or block comment never counts.
- One marker per line.
- Fixture: the string `'x // budget-exempt: y'` inside `scripts/__tests__/budget-assertions.test.mjs` is not a marker. The guard scans that file, so without this rule A8 breaks.

**Placement.** One marker covers one statement; two flagged statements need two markers. Every `//` line comment matching the grammar is a marker, attached by one definition:
- a **trailing** marker (code precedes `//` on its line) attaches only to a flagged statement whose first line is that line;
- a **standalone** marker (only whitespace precedes `//`) attaches only to a flagged statement whose first line is the next line;
- anything else is unattached → finding (Findings bullet 2). A marker on a continuation line or two lines above is a finding, never inert. Fixture: a trailing marker on a non-flagged code line directly above a flagged statement is unattached, and the statement is reported.

**Findings (each one fails the blocking guard):**
- an empty reason;
- a marker whose attached statement (per Placement) is not flagged;
- a refused marker: the flagged candidate's measured side (after the G5 orientation) holds a duration or memory taint, direct or through taint (D4 taint classes). A clock value minus a constant, or plus an operand with no reading, is not a duration (D4 taint classes). The finding names the marker.

A refused marker exempts nothing. The flagged statement is also reported. The same holds for an empty-reason marker (scenario-design G-2): the empty-reason finding AND the statement under it are both reported, so an invalid marker never excuses anything. Fixture: `expect(x).toBeLessThan(…) // budget-exempt:` over a flagged statement reports the marker and the statement.

**Admitted today:** B-srv-49/50 (`headless-pid-registry-restored-identity.test.ts:647,649`, both FINDING at HEAD): one marker each, e.g. `// budget-exempt: probe-call count; w holds shifted instants leaked from restoredKeeper (:443-445), not a duration`. Admitted: the measured side holds derived, non-duration, non-memory taint (`S ∓ 1000`, `NOW`). G1 + G3 cannot clear them: `detectHits` counts as outer any declaration outside the case with `indent <= caseIndent` whose innermost enclosing call is none or an enclosing `describe` (`isOuterDecl`/`encloses` in `detectHits`, `scripts/check-budget-assertions.mjs:696-735`). The top-level `restoredKeeper` body (`:439-457`; `const w = world()` `:443`, `w.starts.set(K, S - 1000)` `:444`) sits at the P3 case's indent 2 (`:642-650`), so its statements enter the case scope and `w` carries the derived taint of `S - 1000`/`S + 1000`. No guard scope rule is added (Risks / Trade-offs). B-google-01/02 stay cleared by G1 (`google-http.test.ts:199,230`).

**Order.** `LIVENESS_ALLOW` and the D8 gate apply first, then markers. A marker on an allow-listed or gated statement flags nothing, which is a finding. This keeps one exemption per statement.

`--list` prints `MARKED  <file>:<line>  … -- budget-exempt: <reason>`. EXEMPT is reserved for the D8 gate.

### D7. Liveness allow-list: key, reason, entries (O4, O1, O8)

**Key (O4).** An entry is `{ file, caseTitle, assertion, reason }`. It matches a flagged statement when all three of these hold:
- `file` equals the statement's path;
- `caseTitle` equals the statement's normalized case title;
- `assertion` equals its normalized first line (`normalizeAssertionLine`, `:306-325`, unchanged).

**Case title.** The guard already records the raw title of the innermost `it`/`test` call (`findCalls` `:361`, `caseTitle` in each hit). For `.each`, `.for`, `.skipIf` and `.runIf` it takes the second call's first argument (`:332`, `:341-352`). The raw title is the source text between the quotes, with escapes and `${…}` kept verbatim. Normalized means: runs of whitespace collapsed to one space, then trimmed. A template literal counts as a string literal. Its raw text, `${…}` included, is the title (B-scripts-18). A title that is not a string literal, and a statement outside any case, normalize to `""`. An entry may carry `""` only for such a statement.

The one-match rule is kept. The key widens from (file, assertion) to (file, caseTitle, assertion). Today `:789-790` compares file and assertion only. An empty reason, no match or more than one match is a finding (`:789-806`). An entry whose file is in scope but was not scanned is a stale-entry finding; an entry outside the prefix scope is skipped (`:882-893`).

The key resolves the duplicate-line pair `flow-tool-registry.test.ts:206`/`:316` (B-flows-02 "E13: …", B-flows-03 "X1: …"). The two other pairs need no key any more:
- `mock-site-serve` `:145`/`:181` has no entry.
- `messaging` `:334` (B-teams-07) is deleted as a redundant re-read. `:321` (B-teams-06) stays an entry.

`--list` prints the full key for an ALLOWED line (today it prints `entry.assertion` only, `:930`).

**Reason (O1).** There is no file check, in the server or elsewhere. This resolves core trade-off T-A12. Each reason MUST name two things:
- the spawned process or binary, or its spawn site;
- the process event, or the production, spec or case timeout the bound is built from, plus the slack it adds. The bound stays below the outer deadline or alternative event it tells apart (O2a).

The guard checks only that the reason is non-empty and that there is exactly one match. Review owns intent. The header comment of `LIVENESS_ALLOW` (`:87-92`) states the rule.

**Entries (O8).** All 4 seeds stay and are re-keyed: B-srv-12, B-srv-14, B-srv-133, B-srvd-28 (`:93-114`). 17 new entries are added, 21 in total. Each inventory row carries its reason and key. M-kb-09 gets an entry (via the D5 `withEventLoopLag` helper). B-srvd-28's reason names the case's own per-line write budget (`keeper.test.ts:1143-1146`). The production `WRITE_RPC_ATTEMPT_TIMEOUT_MS` it once mirrored was removed (`packages/server/src/rpc-keeper/AGENTS.md:11`).

### D8. Opt-in measurement gate (O5)

**Declared list.** `export const MEASUREMENT_GATES = ["KB_MEASURE"]` in the guard. No other variable is a measurement gate.

**Recognition.** A call `describe|it|test` with `.runIf` or `.skipIf` whose condition argument, the first call's argument (`CURRIED`, `:332`), has one of these exact forms for `NAME` in the list:
- `runIf(process.env.NAME)`
- `runIf(process.env.NAME === "1")`
- `skipIf(!process.env.NAME)`
- `skipIf(process.env.NAME !== "1")`

The condition is read from the original source `orig.slice(open + 1, firstClose)`, where `firstClose = matchClose(masked, open)` is saved before the `CURRIED` branch reassigns `close` to the second call's close (`findCalls`, `:337-352`), because masked text blanks `"1"` and `["NAME"]`. Fixture: `describe.skipIf(!process.env.KB_MEASURE)("t", …)` is EXEMPT. `process.env["NAME"]` is the same as `process.env.NAME`. Quote style is irrelevant: `"1"` ≡ `'1'`, `["NAME"]` ≡ `['NAME']`. Template literals do not count. Any other condition is not a gate, so a reversed polarity (`skipIf(process.env.NAME)`, `runIf(!process.env.NAME)`) does not count (fixture). `KB_MEASURE_FILES` does not match: the comparison is on the exact name. A gate on a `describe` covers every nested `describe`/`it`/`test` inside it, at any depth. Every assertion inside a gated case or a gated describe is detected as usual and routed to an `exempt` bucket (like allow-listed hits), never to findings. `--list` prints it as `EXEMPT … (gate KB_MEASURE)`.

All four EXEMPT rows use `describe.skipIf(!process.env.KB_MEASURE)`:
- `packages/kb/src/__tests__/index-batch-budget.test.ts:161`
- `packages/kb/src/__tests__/reindex-measure.test.ts:8`
- `packages/kb-plugin/src/server/__tests__/kb-search-perf.test.ts:35`
- `packages/kb-plugin/src/server/__tests__/reindex-measure.test.ts:30`

`openspec/specs/kb-plugin-index-jobs/spec.md:198` stays true.

**`PI_BENCH`** is not a gate. `route-admission.bench.test.ts` (`:58`, `:143`, two gated describes) and `provider-auth-fallback.bench.test.ts` (`:18`) drop `describe.skipIf(process.env.PI_BENCH !== "1")` and become `route-admission.budget.test.ts` and `provider-auth-fallback.budget.test.ts`. `PI_BENCH_LIST_ALL` (`route-admission.bench.test.ts:26`) is a sizing variable and stays.

**Other gates.** `RUN_CI_SCENARIOS`/`CI_SCENARIOS` skip gates are dropped on a moved case. `adopted` (`scripts/__tests__/client-isolate-gate.test.mjs:24`, a config-state check, not an env gate) no longer skips: it selects which case registers, and every registered case executes (B-scripts-04). That satisfies O5's no-skip rule. Budget files carry no opt-in gate (core D3, `…/design.md:107`). The budget job's strict rule fails a skipped assertion (`scripts/test-selection/verify-executed.mjs:14-16`). `RUN_CONTENTION_SOAK` is not a gate either. B-srv-19 stays in its blocking file; G5 drops it (`let attempts`, `contention-performance.test.ts:148,165`).

**Strict output (D4–D8, guard group).** Today strict mode prints plain `file:line: form` lines, no `::error` and no step summary, and reports internal errors as `::warning::` (`:921`, `:925`, `:957-959`).
- In no-flag mode, `runCli` writes `::error file=<f>,line=<n>::budget assertion in a blocking lane: <form>` per finding, and an `::error` per refused, empty or unattached marker and per bad allow-list entry.
- It appends the same summary table as `--warn` when `GITHUB_STEP_SUMMARY` is set. It prints internal errors as `::error::budget guard error: …`. The exit code is unchanged.
- `--warn` keeps `::warning`.
- Scenario-design F answers: an unknown option in no-flag mode (`--wran`) is an internal error, `::error::budget guard error: unknown option --wran`, exit 1, no scan (F-1). A failed `GITHUB_STEP_SUMMARY` write on a clean tree is an internal error with the same prefix, exit 1; any internal error fails the job (F-2). A clean strict run with `GITHUB_STEP_SUMMARY` set appends the heading with count 0 through the same path as `--warn` (F-3).
- Fixture tests cover annotation, summary and error lines. CI uses only `--warn` until the flip, so landing this early is safe.

### D9. Lane plumbing

**Package configs.** `BUDGET_TEST_EXCLUDE` is `["**/*.budget.test.*"]` unless `RUN_BUDGET_TESTS === "1"` (`vitest.workers.ts:30`). Twenty-four package configs that will collect a new budget file do not spread it yet (`inventory.md` "Vitest configs"):
- `shared`, `extension`, `client`, `kb`, `kb-extension`, `agent-teams-plugin`
- `apple-tools`, `automation-plugin`, `blackhole-plugin`, `chat-gateway`, `craft-web-plugin`, `dashboard-plugin-runtime`
- `deck3d`, `gmail-plugin`, `google-plugin`, `mcp-client-plugin`, `mcp-server-plugin`, `memory-eval`
- `mockup-loop`, `path-containment-guard`, `roles-plugin`, `subagents-plugin`, `system-one`, `untrusted-content-guard`

Each adds `...BUDGET_TEST_EXCLUDE` to `test.exclude`, next to `...configDefaults.exclude`.
- Client: `packages/client/vitest.node.config.ts` (hand-listed `include: [...NODE_ENV_TESTS]`, no `exclude` today, `:17-30`) gains `exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE]`, so it collects the node-listed budget entries (D3) only under `RUN_BUDGET_TESTS=1`. The jsdom `vitest.config.ts` keeps excluding `NODE_ENV_TESTS` (`:8-11`) and spreads `BUDGET_TEST_EXCLUDE` as planned.
- Counts: 25 package configs edited (the 24 above + `packages/electron/vitest.config.ts`) + `packages/client/vitest.node.config.ts` + 1 new (`packages/electron/vitest.budget.config.ts`, imports `BUDGET_TEST_EXCLUDE` and `PARALLEL_MAX_WORKERS` from `vitest.workers.ts`).
- `BUDGET_TEST_EXCLUDE` moves to a new root module `vitest.budget-exclude.ts`, with the same expression as `vitest.workers.ts:30`. `vitest.workers.ts` re-exports it, so the eight existing spreading configs (blender, kb-plugin, server, server real-process, sim-extension, sim-plugin, skill-atlas-plugin, scripts) are unchanged. The guard group (first) creates both. A `docs/vitest.budget-exclude.ts.AGENTS.md` sidecar (like `docs/vitest.workers.ts.AGENTS.md`) is written via DocScribe.
- E17 (`scripts/__tests__/vitest-workers.test.mjs:80`) regex becomes `vitest\.(workers|budget-exclude)` for both the relative-specifier and the `package.json` checks, so the no-dependency-edge clause also covers the new module.
- Parallel configs import it from either module. The serial projects (`SERIAL_PROJECTS`, `scripts/__tests__/vitest-workers.test.mjs:22-31`: deck3d, electron, kb-extension and mockup-loop among those touched) import it only from `vitest.budget-exclude.ts`. Apply note: a serial config never names `vitest.workers`, even in a comment (E16 matches the whole config text). E16 (`:72-78`) and the base spec "A project that deliberately runs serially … SHALL NOT import the module" (`openspec/specs/parallel-test-execution/spec.md:12,38`) stay true. No spec delta. Lane semantics are unchanged.
- `unverified`: whether any root `vitest.*` file census besides `docs/ci.md:78` needs the new file listed. The guard task checks it.

The spread lands in the same commit as, or an earlier commit than, the package's first budget file. `scripts/check-budget-lane.mjs` part (1) fails when a blocking listing collects a budget file (`:129-143`). Part (2) fails when no root project would run it (`:154-159`).

**Electron (O7).**
- `packages/electron` as a whole is not a root project (`vitest.config.ts:180-184`). Only `packages/electron/vitest.build-contract.config.ts` is listed (`vitest.config.ts:191`).
- The P1 case (`tee.test.ts:65-81`, B-electron-01, p95 ≤ 50 ms, bound at `:79`) moves to a new `tee.budget.test.ts`. `tee.test.ts` keeps the four E54 cases (`:19-55`). The moved case's imports are pure: `createTee`, `FakeExtension` fixtures, a shared type (`tee.test.ts:6-9`).
- New file `packages/electron/vitest.budget.config.ts`:
  - `name: "electron-budget"`
  - `include: ["src/**/*.budget.test.ts"]` (O7, spec)
  - `exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE]`
  - `environment: "node"`, `pool: "forks"`
  - `maxWorkers: PARALLEL_MAX_WORKERS`. The root runner refuses to group projects that disagree on `maxWorkers` (`packages/electron/vitest.build-contract.config.ts:83-89`).
  - the same `globalSetup` as the build-contract project.
- The root `vitest.config.ts` lists it after the build-contract entry, with a comment.
- The electron task also updates the `EXCLUDED.electron` reason (`packages/shared/src/__tests__/test-collection-completeness.test.ts:27-28`) and the comment at `vitest.config.ts:180-191`, so both name the two hand-listed electron projects.
- `packages/electron/vitest.config.ts` (include `src/**/__tests__/**/*.test.ts`, `:5`) also spreads `BUDGET_TEST_EXCLUDE`, imported from `vitest.budget-exclude.ts`. Otherwise `cd packages/electron && npm test` would collect the budget file in a non-budget run.

**Behaviour.** With `RUN_BUDGET_TESTS` unset:
- The electron budget project collects nothing, so `npm test` never runs `tee.budget.test.ts`.
- Part (1) of the lane check lists the root config and the real-process config only (`check-budget-lane.mjs:130-132`). It sees no budget file.
- Part (2) finds `tee.budget.test.ts` in a root project whose resolved `exclude` holds `**/*.budget.test.*`, matched while ignoring that entry (`:154-159`). It passes.
- Part (3) compares the other test files only. The new project's include matches no non-budget file, so it adds no drift (`:160-166`).

With `RUN_BUDGET_TESTS=1`, `test:budget` (`package.json:76`) collects it.

`test:budget` already passes `--passWithNoTests` (`docs/ci.md:181`). Only the blocking-run half stays `unverified`: that a root project with zero collected files does not make `npm test` or `vitest list` exit non-zero. The electron task checks it with `node scripts/check-budget-lane.mjs` and `npm run test:parallel`.

### D10. Spawning server budget files (P4)

The real-process predicate covers server files only. It is a value-import of `spawn`, `spawnSync` or `fork` from `node:child_process`, a namespace alias calling one of them, or a `spawnKeeper(`/`bootRealServer(` call (`packages/shared/src/__tests__/real-process-project-guard.test.ts:50-63`; `:40-49` is the doc comment). `execFile`, `execFileSync` and `execSync` are outside it (`:45-49`). A server budget file that matches the predicate carries `// real-process-exempt: <reason>`. The marker already exists (`:62-63`).

**Predicate and marker fixes (scenario-design L-1).** Today's code is looser than this text: the spawn predicate accepts `import type { spawn }`, and `OPT_OUT_RE = /real-process-exempt:\s*\S/` (`:63`) accepts an empty reason (`\s` spans a newline) and a marker inside a string or block comment. This change fixes `packages/shared/src/__tests__/real-process-project-guard.test.ts`: the predicate counts a value import only (not `import type`, not an inline `type` specifier), and the marker must be a `//` line comment (`/^\s*\/\/\s*real-process-exempt:[ \t]*\S/m` shape, or trailing) with a non-blank reason on the same line. Fixtures cover `import type`, an empty reason, a reason on the next line, and the marker inside a string. The spec delta MODIFIES the requirement text to match.

As planned, no server budget file matches (`inventory.md` "Spawning budget files"). `pi-gateway-socket-transport.budget.test.ts` copies a case that spawns nothing. The `spawn` at `:445` belongs to a case that stays.

Apply-step guardrail: a budget copy written with a spawner import either drops the import or carries the marker. A budget copy that spawns a vitest / `npm test` child deletes `RUN_BUDGET_TESTS` from the child env (B-scripts-04: `runClient` env `{ ...process.env, CI: "", RUN_BUDGET_TESTS: undefined }` or a `delete`; today `scripts/__tests__/client-isolate-gate.test.mjs:31` passes `{ ...process.env, CI: "" }` and `test:budget` sets `RUN_BUDGET_TESTS=1`, `package.json:76`), so the child does not collect budget files and its wall time stays comparable to `ISOLATED_BASELINE_MS`. The spec delta MODIFIES "Real-process tests run in a dedicated low-concurrency phase" (`openspec/specs/parallel-test-execution/spec.md:173`) to allow this. Budget files that spawn outside the server need only the binaries the budget job installs: git, node, chromium, the blender runtime (`.github/workflows/nightly-tests.yml:213-234`).

### D11. Nightly budget job sizing

The `budget` job has `timeout-minutes: 10`, sized for the core's eight files (`.github/workflows/nightly-tests.yml:192-199`). This change adds 164 files. Some are slow by design: the `PI_BENCH` cases with 120–300 s timeouts, ~10 s `credential-key-deadline` cases, a 10 000-request flood (F5).

Procedure:
1. **Provisional raise.** The guard group (first) sets `timeout-minutes: 50`. That is the largest value that keeps today's deadline. D7 Timing uses D = C + select + longest = 180 + 15 + 50 = 245 = `DEFER_DEADLINE_UTC_MINUTE` (`scripts/test-selection/nightly-report.mjs:43`). The cron is `nightly-tests.yml:27`, `select` is 15 (`:38`) and `unit` is 50 (`:65`). The contract test enforces `D >= C + select + longest` and `W >= D + report + R + A + 120`, with A = select + longest + report (`packages/shared/src/__tests__/nightly-tests-workflow-contract.test.ts:72-78`). Both still hold at 50. The same step rewrites the `nightly-tests.yml:195-198` comment ("provisional, pending the D11 measurement"), `docs/ci.md:278` (`budget` 50) and the `docs/ci.md` "Nightly `budget` job" bullet (via DocScribe).
2. **Measure** (explicit flip-group task, before the flip commit), after every package group has landed on the change branch: `git push -u origin os/<change>` (no PR; merge-only, so `ship-change` step 5 later pushes the same branch with no force), `gh workflow run nightly-tests.yml --ref os/<change>` (`workflow_dispatch`, `:28`), `gh run watch <id>`, then record the `budget` job duration in `tasks.md`.
   - If the run is cancelled at the 50-minute cap, push a throwaway branch that raises only `timeout-minutes`, dispatch it, read the duration, and delete it (`git push origin --delete <branch>`). It is never merged. Its `unit` shard fails `nightly-tests-workflow-contract.test.ts` ("the checked-in files satisfy both inequalities") when the value exceeds 50 with D unchanged. Expected; only the `budget` job duration is read.
   - Also confirm that per-file `startTime`/`endTime` do not overlap (core D3).
   - If flip step 1 adds a MOVE or a budget file, re-dispatch before the flip commit.
3. **Set** `timeout-minutes` to about 2× the measured duration, rounded up to 5, and rewrite the same three texts as step 1 with the measured duration and run id. The final value, and any D/W move from step 4, land in the single flip commit (D12 steps 2–6).
4. **Above 50**, move D and the watchdog cron later together, so both inequalities hold with longest = the budget value. Core owner decision C2 moves D and W with no ceiling (`openspec/changes/archive/2026-11-23-stabilize-blocking-test-lanes/design.md:279`), and core T-A6 (`:381`) accepts the 04:13 `nightly.yml` overlap. Files to update:
   - the contract inequalities (`packages/shared/src/__tests__/nightly-tests-workflow-contract.test.ts:72-78`) and the watchdog cron pin `:354`;
   - `.github/workflows/nightly-tests-watchdog.yml:7-9,16`;
   - `scripts/test-selection/nightly-report.mjs:42-43`;
   - `scripts/__tests__/nightly-report.test.mjs:344-346, 439, 465-466, 472, 481, 500`;
   - `.github/workflows/AGENTS.md:21`;
   - docs `docs/ci.md:247,270,273,282,284` and `docs/ci.agent.md:28`, through DocScribe.

### D12. Task grouping and the blocking flip (P10)

This is one change. Tasks are grouped per package. The guard stays warn-only until the LAST group, so every intermediate commit is green: `--warn` exits 0 whatever it finds.

```mermaid
flowchart LR
  G1["G1 guard: D4–D8 + fixtures<br/>seeds re-keyed, budget timeout 50<br/>vitest.budget-exclude.ts + re-export, 2 markers"] --> P["package groups<br/>server/__tests__, server subdirs, shared,<br/>extension, client, kb, kb-extension, kb-plugin,<br/>agent-teams, scripts+.pi/skills,<br/>small packages incl. electron O7"]
  P --> M["measure nightly (D11)"]
  M --> F["LAST: flip to blocking"]
```

**Each package group:**
- applies its rows: MOVE, SPLIT, REWRITE, COPY, its allow-list entries and markers;
- extracts its helpers and adds its config spread;
- adds a nearest-directory `AGENTS.md` row for every new or renamed file.

It is done when all five of these pass:
- `node scripts/check-budget-assertions.mjs --list <package prefix>` shows 0 FINDING lines, pinned red-first by the `LANDED_PREFIXES` test below;
- `node scripts/check-budget-lane.mjs` exits 0;
- `RUN_BUDGET_TESTS=1 npx vitest run <its budget files>` is green;
- the package's blocking tests are green;
- `node_modules/.bin/vitest run --project scripts` is green (E16, census, lane, E58).

**Per-package exit check (scenario-design A-1, mechanism).** `scripts/__tests__/budget-assertions.test.mjs` gains a parameterized test over a shipped `LANDED_PREFIXES` array: for each prefix it runs `--list <prefix>` and expects 0 FINDING lines. Each package group's verify task appends its prefix (the test is red before the group's rows land, green after; an unlanded group is not listed, so later commits stay green). The flip group deletes the array and the test, because the whole-tree strict wrapper (step 6) covers every prefix.

**Threshold-unchanged check (scenario-design L-3).** "Threshold unchanged" on every MOVE is verified per group by a throwaway script, never shipped: it reads `git diff -M` for the group, joins the bound literals removed from blocking files (the assertion's constant limit) with those added in the matching `*.budget.test.*` sibling, and prints every pair that differs. The matching scenario rows are manual-only / ship-gate. Each group's verify task runs it and records "0 differing bounds".

**The last group (flip).** Steps 2–6 land in one commit; no partial flip.
1. Merge `origin/develop` (`git merge --no-edit origin/develop`; the repo is merge-only, `.pi/skills/ship-it/SKILL.md:136-141`). Run `--list` over the whole tree. Disposition every new finding added by other changes since `b23e74256` with D1. It must show 0 findings.
2. In `.github/workflows/ci.yml:140-146`, drop `--warn`, rename the step "Budget assertion guard", and rewrite its comment.
3. Add `node scripts/check-budget-assertions.mjs` to the 4.4 enforcer block of `.pi/skills/ship-it/SKILL.md` (`:203-214`) and to `SKILL.agent.md` (`:43-53`).
4. Invert the no-wiring contract E58: `.pi/skills/ship-it/SKILL.md` and `SKILL.agent.md` MUST contain the command. `package.json` and `vitest.config.ts` stay free of it. Today E58 asserts that `.pi/skills/ship-it/SKILL.md`, `package.json` and `vitest.config.ts` lack `check-budget-assertions` (`scripts/__tests__/budget-assertions.test.mjs:643-662`). `SKILL.agent.md` is added to its file list by this change.
5. Update E11. It asserts the step name "(warn-only)" and `--warn` (`packages/shared/src/__tests__/ci-affected-selection-contract.test.ts:134-142`).
6. **Wrapper (P10).** One already exists. `budget-assertions.test.mjs:720-725` runs the guard over the real tree with `--warn` and expects exit 0. It switches to the no-flag mode and expects exit 0 and "0 finding(s)". No new file. From then on, `npm test` (and so PR shards that select it and the tag gate) also fails on a guard finding. This is a third enforcement point, stated in the proposal and spec.
7. Update the guard header (`:2-18`, `:74-75`) and its sidecar `scripts/check-budget-assertions.mjs.AGENTS.md`. Also update:
   - `scripts/AGENTS.md:15`
   - `scripts/__tests__/budget-assertions.test.mjs.AGENTS.md:3`
   - `packages/shared/src/__tests__/ci-affected-selection-contract.test.ts.AGENTS.md:6`
   - the test header `scripts/__tests__/budget-assertions.test.mjs:5`
   - the X3 describe title (`:664`) → "fault injection (X3): `--warn` cannot fail a job"
   - `.github/workflows/AGENTS.md:15`, the "Budget assertion guard (warn-only)" text in the `ci.yml` row
   - `scripts/__tests__/AGENTS.md:10`, "Tests for the warn-only budget guard"
   - the E58 comment at `scripts/__tests__/budget-assertions.test.mjs:657`
   - the wrapper title at `:720`, "(--warn exits 0)" → "(strict mode exits 0)"
8. `docs/ci.md` and `docs/ci.agent.md` name the guard. Their prose goes through DocScribe. Also `docs/ci.md:179-180`: "vitest.workers.ts exports …" → name `vitest.budget-exclude.ts`, and "Six vitest configs spread it" → the final spreader count (today 8 config files spread it; add the edited ones; re-count at the flip).

Fault-injection tests X3 keep `--warn` (`budget-assertions.test.mjs:665-711`): the mode still exists.

### D13. Spec deltas (O6)

The spec author touches `parallel-test-execution` and `ship-it-orchestrator`. The `parallel-test-execution` delta holds exactly:
- **ADDED**
  - "The budget guard blocks PR CI and the ship gate"
  - "A budget-exempt marker excuses one non-budget occurrence" (D6)
  - "Every budget assertion has one disposition" (D1)
  - "A REWRITE keeps the case blocking without a duration bound" (D2, D3)
  - "A time or memory bound stated in a capability spec is verified by the nightly budget lane" (O6)
- **MODIFIED**
  - "Timeouts and async waits tolerate fork contention" (`spec.md:79`): a performance budget moves to the budget lane instead of scaling in place. This reverses `2026-09-12-contention-harden-real-process-tests`.
  - "Real-process tests run in a dedicated low-concurrency phase" (`spec.md:173`): P4.
  - "Budget test files run only in the nightly budget lane"
  - "A blocking lane check refuses a budget file outside the budget lane"
  - "A budget-assertion guard reports budget assertions in blocking lanes" (`spec.md:336`): G1–G5, the P5 extensions, the marker, the measurement gate.
  - "The guard's liveness allow-list …" (`spec.md:383`): the O4 key and the O1/O2a reason content.
- **REMOVED** "The budget guard runs warn-only in PR CI" (`spec.md:371`).

MODIFIED (capability `ship-it-orchestrator`): "Steps 4.4 and 4.5 sit between the harness gate and the inline ship-change drive" (`openspec/specs/ship-it-orchestrator/spec.md:162-168`). It adds `node scripts/check-budget-assertions.mjs` to the step-4.4 list, on the CodeQL precedent (O6: a spec names the gate that changes).

The first-match rule is in the spec because it carries A6/O2/O8. Its scenarios are classification rules verified by review (manual-only in `test-plan.md`).

No other capability gets a delta. Every other spec line the slices cited was re-read. None names a suite, lane or gate that this change moves (`inventory.md` "Spec-stated bounds": 0 deltas). `kb-plugin-index-jobs/spec.md:198` names `KB_MEASURE`, which stays (D8). The general requirement covers the rest, including `untrusted-content-guard` `:181` and `flows-plugin` `:470`. Those flows rows are ALLOW-LIST, so their spec stays enforced in a blocking lane.

**Follow-up F1 (out of scope).** `openspec/specs/deck3d-render/spec.md:164-172` states ≤ 20 s and ≤ 60 s. `packages/deck3d/src/render/__tests__/p1-build-budget.test.ts:32` asserts 4 500 ms per slide, which is 31.5 s and 180 s. The rows move with the existing values. A separate change fixes the spec.

## Interaction with other changes

- **`harden-agent-tool-guards`.** Proposal and P11 treat it as active. It is archived (`openspec/changes/archive/2026-11-22-harden-agent-tool-guards/`), and T.93–T.96 are done (`tasks.md:164-167`, all `[x]`). Their tests landed in blocking files and are inventory rows here:
  - T.93: B-ext-20, MOVE+SPLIT
  - T.95: B-ext-04, MOVE
  - T.96: B-srv-09, MOVE

  No test carries the id `T.94`. Its ladder-depth p95 is probably `ladder-perf` #P3 (B-srvd-01, MOVE+SPLIT). The server-subdirs group checks this. Nothing in that change is edited.
- **`add-skill-atlas-forest-aura`.** It is archived too (`openspec/changes/archive/2026-11-17-add-skill-atlas-forest-aura/`). The core already split `graph-layout.test.ts` into `graph-layout.budget.test.ts`. No action.
- **Changes still open** may add budget assertions while this change is applied. Before the flip, they show only as `--warn` annotations. The last group's whole-tree pass (D12) catches them.
- **`dependencies.yaml`** keeps `blocked_by: stabilize-blocking-test-lanes`. That change is archived, so the dependency is met.

## Risks / Trade-offs

- **[A REWRITE deletes an asserted duration]** → A latency regression in a liveness path is no longer caught in PR CI. It is caught only by a timed copy (REWRITE+COPY, when a spec states the bound) or not at all. Accepted under A1/A5. Recipe (b) keeps a hang failing in PR CI.
- **[G1 and G2 narrow the taint]** → An instant (or instant ± constant) stored in an object literal no longer taints it (O3b). A duration or memory property value still taints, so `const r = { ms: performance.now() - t0 }; expect(r.ms).toBeLessThan(50)` and `return { times }` stay flagged. B-srv-95 (`p95: lat[…]`, a duration) is resolved by a test edit, not a marker. The D4 regression check proves no inventory budget row is lost. Review covers new code.
- **[G4 drops absolute differences]** → G4 also drops `Math.abs(Date.now() - t0)` when `t0` holds an instant, an elapsed value written as an absolute difference. Accepted under O3 (i). Absolute differences of durations are still reported (instant-class operands only).
- **[G5 covers matchers only]** → A `>`/`>=` inside `expect(…).toBe(true)` (`fromBoolean` orientation) has no current occurrence. A false positive there is fixed in the guard when it appears.
- **[G5's "bare imported identifier" counts as a constant]** → An imported mutable value is read as a limit. Imports are bindings to module constants in practice. The fixture test pins the rule.
- **[The marker is an escape hatch]** → It is refused on durations and memory, must sit on the statement, and must carry a reason. It cannot hide a duration. Two occurrences at the flip (B-srv-49/50).
- **[A blocking guard rejects a legitimate PR]** → The author moves the case, rewrites it, adds an allow-list entry with a reason, or adds an admissible marker. Each is a one-line or one-file step. A guard false positive is fixed in the guard.
- **[Nightly runtime grows]** → D11 measures it and sizes the timeout. Above 50 minutes, D and W move later together (D11). The issue then opens later on a red night (core T-A16), and a later D delays the nightly issue on a red night (core T-A6 accepted).
- **[Large diff: 262 files, 164 new files]** → Per-package groups keep each commit revertable. Helpers are extracted, not copied, so blocking files and budget files do not drift.
- **[Blocking copies keep full scale (P3)]** → Some blocking runs stay slow, for example the 45k-row seed in `memory-eval` (F5). Accepted: re-scaling is re-tuning.
- **[Function-body scope leak stays a guard false-positive shape]** → B-srv-49/50 take markers (D6) instead of a guard scope rule excluding non-enclosing function bodies from case scope. That rule would also drop real taint from a sibling function assigning an outer `let` (`let x; function f(){ x = Date.now() - t0 }`), needs a new G-shape + fixtures, and changes ACTUAL beyond this row. A later guard change may close it.
- **[Duration rule covers `-` only]** → Making every instant ± x a duration would also make deadline instants (`Date.now() + timeoutMs`) durations and refuse markers on them. Instant + x is an instant unless x is itself an instant, which is not modelled (type algebra stays out; instant − duration = duration, cycle 2).
- **[Client budget files keep the `node` environment]** → Accepting a jsdom move would time different setup work under an unchanged threshold, a hidden re-tune (D3, D9).
- **[B-srv-98 stays REWRITE]** → The asserted outcome is released vs never released; which timeout released it is no longer asserted (accepted under A1/A5). Fallback if the stall premise is false at apply: MOVE+SPLIT (`inventory.md` B-srv-98).

**Residual risks (checked during implementation, not by more doubt cycles):**
- R1 — other NOT-A-BUDGET rows riding the function-body scope leak → checked by the D4 regression check at the guard-group commit; an extra line gets a D6 marker when admissible, else a test edit, never a new disposition.
- R2 — the D4 duration rule widens G1 taint (`{ x: Date.now() - <non-constant> }`) → checked by the D4 regression check (expected: no cleared row re-appears).
- R3 — exact `withEventLoopLag` / prefilter exposure set (incl. `kb-plugin/…/reindex-measure.test.ts:53,57` via `beforeAll`-assigned `measured`) → checked by a `--list` diff before and after the guard group.
- R4 — client node-project budget files → checked by E11 `allClientTests()`, the X7 DOM scan, a per-source re-check against `vitest.node-tests.ts`, and `check-budget-lane.mjs` parts (1)–(3) in the client group.
- R5 — B-srv-98 stall premise → checked when the server group rewrites B-srv-98 (`once("close")` must hang without the proxy timeout); else the MOVE+SPLIT fallback.
- R6 — electron empty root project (D9 `unverified`) → checked by the electron task: `node scripts/check-budget-lane.mjs` + `npm run test:parallel`.
- R7 — root `vitest.*` census besides `docs/ci.md:78` (D9 `unverified`) → checked by the guard task.
- R8 — budget job duration and D/W move → checked by the D11 measure task and `nightly-tests-workflow-contract.test.ts`.
- R9 — F4 fake-timer / spy rewrite assumptions (B-kbp-05, B-kbx-12, B-srv-84/107, B-mockup-01, B-srv-78/88, B-ext-20) → checked by each row's package-group task; each has a stated fallback.
- R10 — B-scripts-04 child env → checked by the scripts group: stripped `RUN_BUDGET_TESTS` keeps the child file set of the 48 400 ms baseline; every registered `adopted` case executes.
- R11 — D13 classification scenarios are `manual-only`, deferred post-merge → checked by scenario-design (plan-proposal Step 3): confirm intended or make cheap ones automated fixture rows.
- R12 — flip-time merge brings new budget assertions → checked by D12 flip step 1 (whole-tree `--list`, D1 disposition per finding).
- R13 — line drift from `4a7c38163` → checked as each group lands (O4 key join is drift-proof; prose cites re-cited).

## Migration / Rollback

- No runtime code changes. Only tests, `scripts/check-budget-assertions.mjs`, vitest configs, `ci.yml`, `nightly-tests.yml` (timeout, maybe D/W), ship-it skill text and docs change. No data migration. No compatibility impact on users. Developers keep `npm test`. `npm run test:budget` runs more files.
- **Rollback of the policy:** re-add `--warn` to the `ci.yml` step and remove the guard line from the two ship-it lists. Revert E58 and E11 with them. The moved tests stay where they are.
- **Rollback of one package group:** `git revert` that group's commit. Before the flip it is self-contained. After the flip, revert the flip with it, or the guard fails on the restored bounds.
- **Rollback of the nightly sizing:** restore the previous `timeout-minutes`, and D/W if they moved, in one commit. The contract test checks the set.

## Open questions

- None.
