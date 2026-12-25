# Test Plan — adopt-pi-blackhole-0-6

Stage: design   Generated: 2026-12-25

Sources: the MODIFIED `observational-memory` requirements (provenance, config
and state compatibility, recall), the ADDED "observer ignores pi's
system-prompt entries", the MODIFIED `boundary-compaction` requirement, and
design D1–D5 plus the security and performance risks. No clarification gaps:
thresholds are concrete (95% port, 100 ms stall, 2x latency).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | provenance: header on every file, ≥ 95% port, shed LOC current | BVA on the port floor (158 / 159 / 167 of 167) | L1 | automated | `src/blackhole/**` after re-base; `UPSTREAM_KEPT_TESTS` = 167 | `provenance.test.ts` + kept-LOC test | every `.ts` starts with the `v0.6.0` forked, pi-vendored or new-file header; ported ≥ 159 passes, 158 fails; kept LOC equals `FORK.md` `Kept total`; none of the dropped paths exists |
| E2 | provenance: upstream delta is accounted for | EP (path with row / without / non-source with `n/a`) | L1 | automated | `__tests__/upstream-delta.ts` (64 paths) and the `FORK.md` delta table | provenance test delta assertion | every path has exactly one row with a valid disposition; removing one row fails naming the path |
| E3 | config and state stay compatible with v0.6.0 (both directions, custom-message anchor, subagent default, project override) | state-transition (write with one, read with the other) | L1 | automated | sessions written by the fork and by `pi-blackhole@0.6.0` | `upstream-compat.contract.test.ts`, `config-compat.test.ts` against 0.6.0 | each side continues from the other's coverage; `/context memory` shows upstream observations; defaults `subagentMemory: "off"`, `sessionFallback: false`; no config file written |
| E4 | recall: drill-down parity | equivalence vs reference implementation | L1 | automated | session where `#3` was compacted away | `recall` `refs: "#3:text"` on the fork and on `pi-blackhole@0.6.0` | byte-identical outputs containing `#3`'s body |
| E5 | recall: scoped search | EP (hit in scope / no hit in scope) | L1 | automated | session with "timeout" inside `#195` and elsewhere | `recall` `query: "#195 timeout"` | hits limited to `#195`; with no hit in `#195`, results fall back to the active lineage |
| E6 | recall: live context is refused | decision table (all live / mixed / none live / projection unavailable) | L1 | automated | refs whose entries are in or out of the current window | `recall` with refs | all live → teaching note; mixed → older entries + omitted count; none live → bodies; projection throws → unchanged output (fail-open) |
| E7 | recall: former parameter ignored like upstream | equivalence through real argument validation | L1 | automated | `{query: "foo", mode: "touched"}` | pi `validateToolArguments` + execute on the fork and on 0.6.0 | outputs equal; no validation error |
| E8 | observer ignores system-prompt entries (3 scenarios) | BVA (system prompt 18k vs threshold) + state-transition (mid-session patch) | L1 | automated | session with 18k-token system prompt + one small exchange; coverage marker starting at the leading system entry; a later `role:"system"` sections patch | observer trigger evaluation and delivery | observer does not run; marker accepted without re-observation; patch absent from observer input and threshold count |
| E9 | boundary-compaction: details stay compatible with v0.6.0 | equivalence vs reference validator | L1 | automated | fork-written boundary compaction entry with `mN` aliases in the summary | upstream 0.6.0 details validator, `context` replay and `recall` | accepted; replay and recall run without error; with no provider usage, the boundary gate's estimate excludes `role:"system"` entries |
| E10 | `/context recall` shares the budget | BVA (output just above `recallResponseMaxChars`) | L1 | automated | session whose recall output exceeds the cap | `/context recall` | output truncated at the cap with a continuation marker; removing the runtime argument makes the test fail |
| E11 | D5 live-context detection vs the fork's chassis | invariant | L1 | automated | session with the blackhole replay consumer active | compare `context-window.ts` live set with the chassis model input | identical entry sets; malformed projection → fail-open |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | recall per-call projection + rerank (design Risks) | tail latency, before/after | L1 (timed) | automated | large session fixture; query search, recent list, `#N:text` drill-down (query in 0.5.20, refs in 0.6.0) | p95 after ≤ 2 × p95 before, or the regression is explained | 50 calls per case |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | model-supplied regex in `core/search-entries.ts` `safeRegex` | fault injection (catastrophic pattern) | L1 (timed) | automated | query `(a+)+$` against a large session | `recall` search | session-thread stall < 100 ms, or the fork modification (length cap + match budget) bounds it < 100 ms and is recorded in `FORK.md` |

---

## Coverage summary

- Requirements covered: 4/4 MODIFIED + ADDED requirements, all 13 spec scenarios, D5, the security and performance risks
- Scenarios by class: edge 11 · perf 1 · frontend 0 · error 1
- Scenarios by level: L1 13
- Scenarios by disposition: automated 13 · manual-only 0

## New infra needed

- none (large session fixture built in-test)
