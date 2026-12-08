# DOX — packages/untrusted-content-guard/src/__tests__

L1 vitest suites. See change: add-untrusted-content-guard.

| File | Purpose |
|------|---------|
| `extension.test.ts` | Fake-`pi` wiring: run-scope input reset, #E31 session scope + `/guard-clear`, real `tool_result` rewrite, untrusted-project settings ignored. Temp `PI_CODING_AGENT_DIR`. |
| `guard.test.ts` | test-plan #E16 (block), #E22–#E30, #E32–#E34, #X1 against `UntrustedContentGuard`; + delimited block notice, cross-block delimiter forgery at every split position, per-result size budget, split-payload across blocks. |
| `settings.test.ts` | T.51–T.59: tighten-only project layer (no-op/invalid silent, log count, taintScope, 25-cell mode lattice, unions, allowHosts, strict preset, layer availability). See change: harden-agent-tool-guards. |
| `scan-perf.budget.test.ts` | Budget lane (`RUN_BUDGET_TESTS=1`, no env gate of its own). #P1: median of 9 interleaved samples ≤ 25 ms/100 KB at 500 KB + 1 MB HTML; t(1 MB)/t(500 KB) ≤ 2.5. Renamed from `scan-perf.test.ts`. See change: migrate-budget-assertions. |
| `scanner-parse-failure.test.ts` | #X3: `vi.mock("htmlparser2")` throws → `html_parse_failed` + plain-text fallback, result still spotlighted. |
| `scanner.test.ts` | #E1–#E21, #X2 exact-equality layer tests (preservation, byte identity, detection rule, size cap) + review regressions: comment-only hidden element, cascade order, `DATA:` case, script-boundary joiner, HTML-anchor confusable, `!important`/CSS-comment cascade, real-`<style>`-only discovery, adversarial latency (rule×element cascade, unclosed `<style`, brace-free CSS) held to 25 ms/100 KB; decoded-HTML URL checks (entity-encoded `data:` attribute value-only rewrite, single count, text-node `data:`, nested/encoded anchor confusables, decoded `<img>` tracking, quote-aware attribute rewrite, tab-in-scheme, text-less hidden markup, CSS escapes). |
| `scanner.budget.test.ts` | Budget lane (`RUN_BUDGET_TESTS=1`, no env gate of its own). ≤ 25 ms/100 KB on the rule-count × element-count cascade and on unclosed `<style` / brace-free CSS. Moved from `scanner.test.ts`. See change: migrate-budget-assertions. |
| `test-support/scan-timing.ts` | `median`, `timeScan`, `msPer100KB`: timing helpers for both budget files. See change: migrate-budget-assertions. |
