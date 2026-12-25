# Test Plan — bump-runtime-security-advisories

Stage: design   Generated: 2026-12-25

No spec deltas (`skip_specs: true`); scenarios come from design D1–D8, the
proposal's runtime advisories and the tasks' verification claims. No
clarification gaps: every threshold is concrete (fixed versions, 500 ms parse
budget).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | D2 selector-bounded overrides | EP + BVA on selector ranges | L1 | automated | `pnpm-workspace.yaml` `overrides` with the security entries | unit test parses each security override key | every key has a lower and upper bound inside one major (`>=N … <N.x.y`), and each entry has a GHSA comment line; a fixture key `proxy-addr@<2.0.8` (unbounded low) fails |
| E2 | D8 Playwright follows root pin | decision table (override equal / differs / missing) | L1 | automated | root `@playwright/test` exact pin + `playwright`/`playwright-core` overrides | unit test compares them | equal → pass; override `1.62.1` vs root `1.66.1` → fail naming both; missing override → fail |
| E3 | mockup-loop vite peer excludes GHSA-p4f5-76q4-ffq7 | BVA on version boundaries | L1 | automated | `packages/mockup-loop/package.json` `peerDependencies.vite` | `semver.satisfies` over boundary versions | 5.4.21, 6.4.5, 7.3.7 rejected; 6.4.6, 7.3.8 accepted |
| E4 | electron exact pin moves to 44.9.1 | BVA (just-below fix) | L1 | automated | `packages/electron/package.json` `devDependencies.electron` | `electron-version-pin.test.ts` | pin is the literal `44.9.1`; `44.9.0` fails the test |
| E5 | D5 dedicated-deny inventory vs playwright-core 1.66.1 | EP (classified / unclassified command) | L1 | automated | installed `playwright-core@1.66.1` `types/protocol.d.ts` | `dedicated-deny.test.ts` enumerates protocol commands | every command of the classified domains is in exactly one class; a command added only to 1.66.1 and missing from the inventory fails naming it |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | `.eml` preview on the mailparser 3.15.9 / nodemailer 11 path (addressparser DoS fix) | fault injection (hostile input) | L1 | automated | `.eml` with a 64 KB `To:` header of nested quoted groups and unbalanced `<` | `toParseResult(loadParsedEml(file))` from `packages/server/src/lib/eml.ts` | parse resolves within 500 ms with a result object (or a typed error); process does not hang |
| X2 | `.eml` preview baseline behaviour unchanged | EP (valid multipart message) | L1 | automated | a valid multipart `.eml` (text + html + attachment) | `loadParsedEml` + `toParseResult` | subject, from, to, text body, sanitized html and one attachment entry match the fixture's expected values |
| X3 | refresh does not break the running system | smoke (process) | L3 | automated | docker harness rebuilt from the change's code | `docker/test-up.sh` then the harness smoke | harness reports ready; smoke exits 0 |
| X4 | npm channel after release (D7) | audit of the published artifact | — | manual-only | published `runtime-lock.json` of the next release | `npm audit --package-lock-only` | [judgment: new critical/high hits are triaged into the next refresh change — needs a published release] |

---

## Coverage summary

- Requirements covered: D2, D5, D7, D8, mockup peer, electron pin, mailparser path, harness smoke (8/8 behaviour-bearing items)
- Scenarios by class: edge 5 · perf 0 · frontend 0 · error 4
- Scenarios by level: L1 7 · L2 0 · L3 1
- Scenarios by disposition: automated 8 · manual-only 1

## New infra needed

- none (the `.eml` tests are new files beside `packages/server/src/lib/eml.ts`, in the existing `packages/server/src/lib/__tests__/` dir)
