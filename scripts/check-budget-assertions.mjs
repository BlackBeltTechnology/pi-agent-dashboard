#!/usr/bin/env node
/**
 * Budget assertion guard (blocking).
 *
 * A budget assertion is an assertion whose failure means "too slow" or "too
 * much memory": it bounds from above a value derived from a real-clock reading
 * (`performance.now()`, `Date.now()`, `new Date()` in arithmetic or through
 * `.getTime()`/`.valueOf()`, `process.hrtime()`, `process.uptime()`), a
 * process-memory reading (`process.memoryUsage()`, `getHeapStatistics()`,
 * `process.resourceUsage()`) or a named measurement helper (`rssBytes`,
 * `startLagMonitor`). Such a test fails with host load, so it must not run in
 * a blocking lane. Budget tests belong in `*.budget.test.*` files (their
 * structural rules are enforced by the blocking budget lane check, not here).
 *
 * This guard LISTS the budget assertions still sitting in blocking test files.
 * It is blocking: the no-flag mode runs in PR CI (`ci.yml`, step "Budget
 * assertion guard"), in ship-it step 4.4 and, through the whole-tree wrapper in
 * `scripts/__tests__/budget-assertions.test.mjs`, in `npm test`. No exemption
 * file exists: the tree holds 0 findings. `--warn` stays as a diagnostic
 * mode that cannot fail a job. See change: migrate-budget-assertions (D12).
 *
 * Modes and exit codes
 *   --warn   one `::warning file=<path>,line=<n>::budget assertion in a
 *            blocking lane: <form>` line per finding; with `GITHUB_STEP_SUMMARY`
 *            set, appends `### Budget assertions in blocking lanes: <count>`
 *            and a table. Exit 0 always; an internal error is printed as
 *            `::warning::budget guard error: <message>` and also exits 0.
 *   --list   every hit, allow-listed ones with the entry that applied, marked
 *            ones (`MARKED … -- budget-exempt: <reason>`). Exit 0.
 *   (none)   exit 1 on any finding or internal error; `::error file=,line=::`
 *            annotations, `::error::budget guard error: <message>` and the same
 *            summary table (the mode CI, ship-it and `npm test` run).
 *   --root <dir>   scan a fixture tree instead of the repo root. The liveness
 *                  allow-list holds repo-relative entries, so it applies only
 *                  to the repo root; a fixture tree starts with an empty list.
 *   <prefix>...    path prefixes narrowing the scan (e.g. `packages/server/`).
 * Scope: git-tracked `*.test.{ts,tsx,mts,mjs,js}` minus `tests/e2e/`, `qa/`,
 * `**\/fixtures/**` and `*.budget.test.*` (a non-git root is walked instead).
 *
 * Analysis (textual, per file; scope of a taint is the test case)
 *   1. Source readings (above), except a clock faked for the case: the case, a
 *      `beforeEach` of an enclosing `describe`, or a module-level `beforeEach`
 *      / top-level statement calls `vi.useFakeTimers()` (no argument = fakes
 *      `Date`, `performance`, `hrtime`), `vi.useFakeTimers({toFake:[…]})`
 *      naming the clock, or `vi.setSystemTime(` (`Date` only). Also read:
 *      `monitorEventLoopDelay` histograms (`h.max`, `h.mean`, `h.percentile(`)
 *      and the helper `withEventLoopLag(`.
 *   2. Taint to a fixed point. A taint has a class: instant (a bare clock
 *      reading), derived (arithmetic over a reading), duration (a duration
 *      reading, or a clock minus a non-constant) or memory. Identifiers
 *      assigned from a reading or a tainted identifier, collections receiving
 *      one through `.push(`/`.set(` (indexed receivers included), `for … of`
 *      bindings, and same-file functions whose own `return` holds one. An
 *      instant or derived non-duration value in an object-literal property
 *      does not taint the enclosing name (G1).
 *   3. Assertion statements read by parenthesis balance, across lines.
 *   4. Upper bounds only (`toBeLessThan[OrEqual]`, `toBeGreaterThan[OrEqual]`
 *      with the measurement as argument and a constant limit as the `expect`
 *      argument, `assert`/`.toBe(true)` over `<`/`<=`). Flagged when the
 *      measured side holds a reading and either side is derived. A comparison
 *      where neither side is derived is an ordering check and is left alone,
 *      as is `Math.abs(<instant> - <instant>)`.
 *   5. `LIVENESS_ALLOW` entries (key: file + case title + assertion line) drop
 *      one flagged statement each; an entry with an empty reason, no match or
 *      more than one match is itself a finding. An assertion under a
 *      `runIf`/`skipIf` on a `MEASUREMENT_GATES` variable is exempt (`--list`
 *      prints `EXEMPT … (gate KB_MEASURE)`).
 *   6. A `// budget-exempt: <reason>` line comment, trailing the flagged
 *      statement's first line or alone on the line above it, excuses that one
 *      statement when its measured side holds no duration or memory taint.
 *      An empty reason, a marker attached to nothing flagged (including an
 *      allow-listed statement) and a refused marker are findings, and an
 *      invalid marker excuses nothing. `--list` prints a valid one as `MARKED`.
 *
 * What the guard cannot detect (a hand pass covers these):
 *   - a measurement taken in another module (helper, fixture, setup file)
 *     unless it is on the named-helper list; a same-file function IS seen;
 *   - a measurement taken in a spawned child and returned as data;
 *   - a comparison done in a predicate, then asserted as a boolean
 *     (`expect(withinBudget(elapsed, n)).toBe(true)`);
 *   - scope errors of the indentation heuristic (unformatted file, a case
 *     body sharing an identifier name with an outer declaration, a top-level
 *     helper whose statements sit at the case's indent);
 *   - a time budget without a clock read (`Promise.race` against `setTimeout`,
 *     `withDeadline`, `AbortSignal.timeout`, poll ceilings, per-test timeouts
 *     used as a budget);
 *   - aliased or indirect readings (`performance.now.bind`, `globalThis["x"]`,
 *     `eval`, a reading inside a template string);
 *   - hand-thrown failures (`if (ms > X) throw …`), custom matchers, snapshot
 *     comparisons of timings, negated matchers (`.not.toBeLessThan`);
 *   - child-process memory or time read through `ps`, `/proc` or `time`
 *     without a listed helper;
 *   - a fake clock installed by a setup file, a `beforeAll`, or a project-level
 *     `fakeTimers.toFake` config; a fake inside a same-file helper function is
 *     read as a top-level statement (it exempts the whole file);
 *   - intent: whether an allow-listed deadline is really a liveness deadline
 *     (and whether its file is a real-process file, trade-off T-A12) is a
 *     review question;
 *   - tests outside vitest: Playwright (`tests/e2e/`), the pytest suites the
 *     `pytest-*.test.ts` wrappers run, `scripts/*.sh`.
 *
 * See change: migrate-budget-assertions (design D4, D5, D6).
 * See change: stabilize-blocking-test-lanes (design D4, D5).
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const REPO_ROOT = resolve(import.meta.dirname, "..");

/**
 * Liveness deadlines of real processes (A6): blocking by design, so they are
 * not findings. An entry is `{ file, caseTitle, assertion, reason }` and matches
 * a flagged statement when all three of these are equal:
 *   - `file`: the repo-relative path;
 *   - `caseTitle`: the innermost `it`/`test` title, raw source text with runs of
 *     whitespace collapsed and trimmed (`""` for a non-literal title or a
 *     statement outside any case);
 *   - `assertion`: the normalized first line of the statement (trim, drop a
 *     trailing `// …` comment, drop a trailing `;`).
 * An entry with an empty reason, no match or more than one match is itself a
 * finding. The guard checks only that; the reason's content is review's (O1,
 * O2a): it MUST name (1) the spawned process or binary, or its spawn site, and
 * (2) the process event, or the production / spec / case timeout, the bound is
 * built from, plus the slack it adds. The bound must stay below the outer
 * deadline or the alternative event it tells apart.
 */
export const LIVENESS_ALLOW = [
  {
    file: "packages/kb/src/__tests__/verdict.test.ts",
    caseTitle: "X8: an abort kills the scan child and yields an empty rename map",
    assertion: "expect(Date.now() - t0).toBeLessThan(RENAME_SCAN_TIMEOUT_MS)",
    reason:
      "spawned stub `git` node child (withGitStub in verdict.test.ts; production execFileAsync(\"git\", …, {timeout: RENAME_SCAN_TIMEOUT_MS = 2000, signal}) in verdict.ts): an abort must kill the scan. Timeout: the production scan timeout, 2000 ms; the bound IS that timeout. Slack: 0 (abort fires once the stub's pid file exists, at most 100 x 20 ms of polling). Tells apart that same 2 s production timeout: abort and timeout both end in GONE, so the bound alone shows the abort won; the stub's own 60 s setTimeout and the 15_000 case timeout are further out",
  },
  {
    file: "packages/kb/src/__tests__/verdict.test.ts",
    caseTitle: "X5: a scan exceeding RENAME_SCAN_TIMEOUT_MS degrades to GONE within the bound",
    assertion: "expect(elapsedMs).toBeLessThan(RENAME_SCAN_TIMEOUT_MS + 400)",
    reason:
      "spawned stub `git` node child (withGitStub in verdict.test.ts, setTimeout(() => {}, 60000)) killed by the production scan timeout (verdict.ts execFileAsync) -> GONE. Timeout: RENAME_SCAN_TIMEOUT_MS 2000. Slack: 400 ms (bound 2400). Tells apart the stub's own 60 s sleep and the 15_000 case timeout: verdict GONE is identical if the scan only ended at 14 s. Matched because withEventLoopLag() returns elapsedMs, a duration reading (helpers/event-loop-lag.ts)",
  },
  {
    file: "packages/server/src/__tests__/cli-stop-real.test.ts",
    caseTitle: "X6: stop of an owned server goes through /api/shutdown (intent shutdown), releases the lock and PID file",
    assertion: "expect(Date.now() - t0).toBeLessThan(150_000)",
    reason:
      "real dashboard wrapper (spawn(process.execPath, [WRAPPER, …]) in cli-stop-real.test.ts, stop via spawnSync with timeout 60_000): boot, stop command, full reap of the owned server. Bound equals the case's own 150_000 timeout (inner ceilings sum to 125 s: boot waitFor 60_000 + runStop 60_000 + unanswered-port waitFor 5_000, so 25 s slack). No outer deadline below the vitest case timeout: spawnSync blocks the event loop, so vitest cannot pre-empt the wall-clock check",
  },
  {
    file: "packages/server/src/__tests__/cli-foreground-real.test.ts",
    caseTitle: "X10: second foreground → already running + desktop-app mention, exit 1, identity files untouched",
    assertion: "expect(Date.now() - t0).toBeLessThan(10_000 + 20_000)",
    reason:
      "real foreground wrapper children (spawn at cli-foreground-real.test.ts owns the server; spawnSync(process.execPath, [WRAPPER, …]) runs the second one): the second foreground classifies the live owned server and exits. Bound = production 10 s classify budget plus 20 s stated boot slack. Tells apart the spawnSync timeout 60_000: status 1 and the output are identical whether the wrapper exits at 15 s or at 55 s",
  },
  {
    file: "packages/server/src/__tests__/shutdown-terminates-any-strategy.test.ts",
    caseTitle: "T4 — escalates to SIGKILL against a process that ignores SIGTERM",
    assertion: `expect(elapsed, "shutdown took longer than the ladder's own bound").toBeLessThan(8000)`,
    reason:
      "SIGTERM-ignoring node dummy (spawnSigtermIgnoringDummy in shutdown-terminates-any-strategy.test.ts): the shutdown escalation ladder reaches SIGKILL. Bound = production ladder 1.5 s grace + 2 s SIGTERM window = 3.5 s plus 4.5 s slack (8000, pinned generously in the case comment). Tells apart waitForDeath(pid, 12_000) inside the 30_000 case timeout: the process is dead whether the ladder takes 5 s or 11 s",
  },
  {
    file: "packages/server/src/rpc-keeper/__tests__/keeper.test.ts",
    caseTitle: "P1: rotation never stalls the RPC path — 200 writes land across ≥5 rotations, zero drops",
    assertion: "expect(maxLatencyMs).toBeLessThan(1050)",
    reason:
      "real keeper process (spawnKeeper in keeper.test.ts, mock-pi writer): the worst per-line write latency across ≥5 rotations stays inside the case's own per-line write budget, writeLineWithRpcBudget 350 ms × 3 attempts = 1050 ms (its retry loop gives up at 1050), slack 0. Tells apart the 30_000 case timeout and the 15_000 waitFor: every line still reaches pi (200 forwarded) whatever the latency",
  },
  {
    file: "packages/shared/src/__tests__/cwd-guard.test.ts",
    caseTitle: "X3: four 60 s git derivations are cut at the deadline, children die, slots free, later requests admit",
    assertion: "expect(elapsed).toBeLessThan(3400)",
    reason:
      "four real git shim children (makeGitShim `sleep 60` + useGitPath in cwd-guard.test.ts, spawned by production admitCwd) are cut at the deadline. Timeout: the case's own deadlineMs 3000. Slack: 400 ms (bound 3400; the lower bound >= 2800 is not a budget). Tells apart the shim's `sleep 60` end / probeTimeoutMs 120_000: outcome indeterminate for all five is identical at any later deadline",
  },
  {
    file: "packages/shared/src/__tests__/detached-spawn.test.ts",
    caseTitle: "respects a small windowMs and does not hang on live children",
    assertion: "expect(elapsed).toBeLessThan(500)",
    reason:
      "real node child (spawnDetached({cmd: process.execPath, args: [-e, setTimeout(…,5000)]}) in detached-spawn.test.ts): waitForNoCrash must return at its window, not at the child's exit. Timeout: windowMs 100. Slack: 400 ms (bound 500). Tells apart the child's own 5 s exit: gate.ok is true either way",
  },
  {
    file: "packages/shared/src/__tests__/platform-process-wsl-script.test.ts",
    caseTitle: "E24: SIGKILL after the SIGTERM wait",
    assertion: "expect(elapsed).toBeLessThanOrEqual(2500)",
    reason:
      "real sh leader that traps and ignores SIGTERM (spawnLeader in platform-process-wsl-script.test.ts, trap \"\" TERM): verifyAndKillWsl must escalate to SIGKILL. Timeout: timeoutMs 500. Slack: 2 s (bound 2500; the lower bound >= 500 is not a budget). Tells apart the 30_000 case timeout (packages/shared/vitest.config.ts): the leader loops forever, so outcome killed is identical at any escalation time before it",
  },
  {
    file: "packages/server/src/lib/__tests__/path-containment.test.ts",
    caseTitle: "X1: a probe timeout fails closed, never to a derived path",
    assertion: "expect(Date.now() - started).toBeLessThan(1_500)",
    reason:
      "shimmed git (makeGitShim(\"sleep 5\") on PATH via useGitPath) spawned by checkoutRootsAsync, killed at its own probe timeout (timeout: 200): the probe returns null (fails closed) at that timeout. Slack 1.3 s (bound 1_500). Tells apart the shim's own sleep-5 exit (5 s), which yields the same null, so the bound is the only discriminator",
  },
  {
    file: "packages/deck3d/src/parse/harvest/__tests__/x4-hang-timeout.test.ts",
    caseTitle: "times out promptly, names the slide and closes chromium",
    assertion: "expect(elapsedMs, `parse took ${elapsedMs} ms with a ${TIMEOUT_MS} ms harvest timeout`).toBeLessThan(20_000)",
    reason:
      "real `bin/deck3d parse` child plus chromium (spawn in x4-hang-timeout.test.ts via runHangingParse): the parse must exit by the injected harvest timeout hook. Timeout: DECK3D_HARVEST_TIMEOUT_MS=500 (TIMEOUT_MS). Slack: 19.5 s (bound 20_000: cold chromium launch + ~8 MB harness injection + tsx boot, about 3.5 s, per the case comment). Tells apart the 60 s production default DEFAULT_HARVEST_TIMEOUT_MS (harvest/index.ts; deck3d-mermaid-harvest spec): stderr says `timeout` either way, so only the bound tells",
  },
  {
    file: "packages/flows-plugin/src/bridge/__tests__/flow-tool-registry.test.ts",
    caseTitle: "E13: output over the cap is cut off and the child killed within 2 s",
    assertion: "expect(Date.now() - t0).toBeLessThan(2_500)",
    reason:
      "real `sh -c \"cat payload; sleep 30\"` child of createFlowTools().shell (default spawn in flow-tool-registry.test.ts): killed after crossing the 64 MiB output cap. Timeout: the 2 s kill window (flows-plugin spec). Slack: 500 ms (bound 2_500). Tells apart the child's own `sleep 30` end (30 s; case timeout 30_000): ok:false is identical once the sleep ends",
  },
  {
    file: "packages/flows-plugin/src/bridge/__tests__/flow-tool-registry.test.ts",
    caseTitle: "X1: timeout kills the child and its grandchild within 2 s",
    assertion: "expect(Date.now() - t0).toBeLessThan(2_500)",
    reason:
      "real `sh` child with a `sleep 30 &` grandchild (createFlowTools().shell in flow-tool-registry.test.ts): the timeoutMs kill must resolve. Timeout: the 500 ms timeoutMs option plus the 2 s kill window (flows-plugin spec) = 2_500. Slack: 0 (bound 2_500). Tells apart the vitest default testTimeout 5_000 ms (no per-case timeout; the bound stays below it) and the grandchild's own `sleep 30` end (30 s): ok:false is identical later",
  },
  {
    file: "packages/flows-plugin/src/bridge/__tests__/flow-tool-registry.test.ts",
    caseTitle: "X2: abort kills the child and its grandchild within 2 s",
    assertion: "expect(Date.now() - t0).toBeLessThan(2_000)",
    reason:
      "real `sh` child with a `sleep 30 &` grandchild (createFlowTools().shell in flow-tool-registry.test.ts): an abort must resolve. Timeout: the 2 s kill window (flows-plugin spec). Slack: 0 (bound 2_000). Tells apart the vitest default testTimeout 5_000 ms (no per-case timeout; the bound stays below it) and the grandchild's own `sleep 30` end (30 s): ok:false is identical later",
  },
  {
    file: "scripts/__tests__/harness-audit-armed.test.mjs",
    caseTitle: "unarmed survives empty polls; a create event arms; armed + empty poll exits within one interval",
    assertion: "expect(exitedAt - t0).toBeLessThan(2500)",
    reason:
      "`bash docker/harness-audit.sh` recorder (spawn(\"bash\", …) in harness-audit-armed.test.mjs): armed + empty poll must exit on the next poll. Timeout: one injected PI_HARNESS_AUDIT_POLL_SECS interval, 1 s (harness-audit.sh:67). Slack: 1.5 s (bound 2500). Tells apart the 4 s Promise.race (an exit at 3.9 s passes the race) and the injected 60 s max lifetime, so only the bound tells",
  },
  {
    file: "scripts/__tests__/harness-audit-armed.test.mjs",
    caseTitle: "never armed: exits at the maximum lifetime (±1 s)",
    assertion: "expect(exitedAt - t0).toBeLessThan(5600)",
    reason:
      "same `bash docker/harness-audit.sh` recorder (spawn(\"bash\", …) in harness-audit-armed.test.mjs): never armed, exits at its production maximum lifetime. Timeout: PI_HARNESS_AUDIT_MAX_SECS 4 injected (harness-audit.sh:68). Slack: 1.6 s (bound 5600: ±1 s whole-second `date +%s` skew plus one poll; the lower bound >= 2900 is not a budget). Tells apart the 8 s Promise.race and the 15_000 case timeout (an exit at 7.9 s passes the race), so only the bound tells",
  },
  {
    file: "scripts/__tests__/test-down-recorder.test.mjs",
    caseTitle: "a destroy line already present: recorder stopped promptly",
    assertion: "expect(r.ms).toBeLessThan(2000)",
    reason:
      "`bash docker/test-down.sh` (spawnSync(\"bash\", [TEST_DOWN]) in down(), test-down-recorder.test.mjs): with the destroy line already written it must return without waiting. Timeout: none of its own (the wait is skipped, 0 s). Slack: 2 s for process start-up (bound 2000). Tells apart the production 10 s destroy wait (test-down.sh:105) it must not enter; spawnSync has no timeout option and blocks, so the 30_000 case timeout cannot fire and the bound is the only check",
  },
  {
    file: "scripts/__tests__/test-down-recorder.test.mjs",
    caseTitle: "a late destroy line is waited for (not cut off by an early stop)",
    assertion: "expect(r.ms).toBeLessThan(4200)",
    reason:
      "same `bash docker/test-down.sh` spawnSync (test-down-recorder.test.mjs): a destroy line appearing at 2 s ends the wait on the line. Timeout: the destroy line's arrival at 2 s (appendLater(…, 2000)). Slack: 2.2 s (bound 4200; the lower bound >= 1900 is not a budget). Tells apart the injected PI_HARNESS_DESTROY_WAIT_SECS 5 s ceiling: ending at the ceiling instead of on the line would still pass status, so only the bound tells",
  },
  {
    file: "scripts/__tests__/test-down-recorder.test.mjs",
    caseTitle: "(P2) no destroy line ever: the wait is bounded at 10 s (+1 s)",
    assertion: "expect(r.ms).toBeLessThan(11500)",
    reason:
      "same `bash docker/test-down.sh` spawnSync (test-down-recorder.test.mjs): with no destroy line the wait ends at the production ceiling. Timeout: the production 10 s PI_HARNESS_DESTROY_WAIT_SECS default (test-down.sh:104-105; docker-test-harness spec). Slack: 1.5 s (bound 11500; the lower bound >= 9800 is not a budget). Tells apart the 20_000 case timeout: spawnSync has no timeout option, so a wait of 19 s still returns status 0 and only the bound tells",
  },
  {
    file: "scripts/__tests__/test-down-recorder.test.mjs",
    caseTitle: "${mode} recorder → one warning, marker still written, no wait, compose down runs, exit 0",
    assertion: "expect(r.ms).toBeLessThan(1500)",
    reason:
      "same `bash docker/test-down.sh` spawnSync (test-down-recorder.test.mjs): a dead/absent recorder must not enter the destroy wait (test-down.sh:43,70); one statement inside a `for` over two modes. Timeout: none of its own (the wait is skipped, 0 s). Slack: 1.5 s for process start-up (bound 1500). Tells apart the production 10 s destroy wait it must not enter: spawnSync has no timeout option, so a 10 s wait still returns status 0 and the 30_000 case timeout cannot fire; only the bound tells",
  },
  {
    file: "packages/agent-teams-plugin/src/server/__tests__/messaging.test.ts",
    caseTitle:
      "teammate inside `sleep 30`: the urgent message aborts the tool run, the member reads the mail within urgentSettleWaitMs + 2 s, the wake turn is not re-aborted, the task stays in_progress, no lead idle notice for the aborted settle",
    assertion: "expect(Date.now() - t0).toBeLessThan(2500 + 2000)",
    reason:
      "faux `pi --mode rpc` teammate process (spawn(\"pi\", …) in harness/faux-pi-rpc.ts, via startRealPiLink in messaging.test.ts): the urgent mail must reach the member's session. Timeout: production urgentSettleWaitMs default 2500 (configSchema.json, used in server/mail.ts). Slack: 2 s abort window (agent-teams-messaging spec), bound 2500 + 2000. Tells apart the 15_000 waitFor deadline of the same case: the mail arrival is identical up to that outer deadline, so the bound is the only discriminator",
  },
];

/**
 * Opt-in measurement gates (D8, O5): an assertion under a `runIf`/`skipIf` that
 * reads one of these environment variables in one of four exact forms is exempt
 * (a measurement run, not a blocking one). No other variable is a gate.
 * `DECK3D_GPU_MEASURE`: the deck3d build budget is a GPU-host bound the GPU-less
 * nightly runner cannot measure. See change: calibrate-nightly-budgets-to-runner.
 */
export const MEASUREMENT_GATES = ["KB_MEASURE", "DECK3D_GPU_MEASURE"];

/**
 * The gate (a name in `MEASUREMENT_GATES`) a `runIf` / `skipIf` call's condition
 * reads, or null. Only the four exact forms count, on `process.env.NAME` or
 * `process.env["NAME"]`, either quote style; `cond` is the ORIGINAL source text
 * (masked text blanks `"1"` and `["NAME"]`).
 */
function measurementGate(chain, cond) {
  const kind = /\.(runIf|skipIf)$/.exec(chain)?.[1];
  if (!kind) return null;
  const c = cond
    .replace(/process\s*\.\s*env\s*\[\s*(["'])([A-Za-z_]\w*)\1\s*\]/g, "process.env.$2")
    .replace(/\s+/g, "")
    .replace(/'1'/g, '"1"');
  for (const name of MEASUREMENT_GATES) {
    const v = `process.env.${name}`;
    const forms = kind === "runIf" ? [v, `${v}==="1"`] : [`!${v}`, `${v}!=="1"`];
    if (forms.includes(c)) return name;
  }
  return null;
}

/** A case title as the allow-list key sees it: runs of whitespace collapsed, trimmed. */
export function normalizeCaseTitle(title) {
  return String(title).replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Source readings (D4 a/b/c)
// ---------------------------------------------------------------------------

/**
 * Source readings. `clock` is the fake-timers key that fakes this reading
 * (null = never faked). `class` is `clock` or `memory` (D5). `duration: true`
 * marks a reading that is already an elapsed time, not an instant. `re` is
 * global and matches up to the reading's opening parenthesis (or the whole
 * reading for `noCall`); `refine` may veto a match or turn it into a duration.
 */
const READINGS = [
  {
    kind: "performance.now()",
    clock: "performance",
    class: "clock",
    re: /(?<![\w$])(?:(?:window|globalThis|self)\.)?performance\.now\s*\(/g,
  },
  {
    kind: "Date.now()",
    clock: "Date",
    class: "clock",
    re: /(?<![\w$])(?:(?:window|globalThis|self)\.)?Date\.now\s*\(/g,
  },
  {
    kind: "new Date()",
    clock: "Date",
    class: "clock",
    noCall: true,
    re: /new\s+Date\s*\(\s*\)(\s*\.\s*(?:getTime|valueOf)\s*\(\s*\))?/g,
    // a bare `new Date()` is a reading only inside arithmetic
    refine: (m, text) => {
      if (m[1]) return {};
      const before = /[-+*/]\s*$/.test(text.slice(0, m.index));
      const after = /^\s*(?:[-*/]|\+(?!\+))/.test(text.slice(m.index + m[0].length));
      return before || after ? {} : null;
    },
  },
  {
    kind: "process.hrtime()",
    clock: "hrtime",
    class: "clock",
    re: /(?<![\w$.])process\.hrtime(\.bigint)?\s*\(/g,
    // `process.hrtime()` / `.bigint()` are instants; `process.hrtime(<arg>)` is a duration
    refine: (m, text) => {
      if (m[1]) return {};
      const close = matchClose(text, m.index + m[0].length - 1);
      const args = close < 0 ? "" : text.slice(m.index + m[0].length, close);
      return args.trim() === "" ? {} : { duration: true };
    },
  },
  { kind: "process.uptime()", clock: null, class: "clock", duration: true, re: /(?<![\w$.])process\.uptime\s*\(/g },
  { kind: "process.memoryUsage()", clock: null, class: "memory", re: /(?<![\w$.])process\.memoryUsage(?:\.rss)?\s*\(/g },
  { kind: "getHeapStatistics()", clock: null, class: "memory", re: /(?<![\w$])(?:v8\.)?getHeapStatistics\s*\(/g },
  { kind: "process.resourceUsage()", clock: null, class: "memory", re: /(?<![\w$.])process\.resourceUsage\s*\(/g },
  { kind: "rssBytes()", clock: null, class: "memory", re: /(?<![\w$])(?<!function\s+)rssBytes\s*\(/g },
  {
    kind: "startLagMonitor()",
    clock: null,
    class: "clock",
    duration: true,
    re: /(?<![\w$])(?<!function\s+)startLagMonitor\s*\(/g,
  },
  {
    kind: "withEventLoopLag()",
    clock: null,
    class: "clock",
    duration: true,
    re: /(?<![\w$])(?<!function\s+)withEventLoopLag\s*\(/g,
  },
];

/** Cheap prefilter: a file without any of these tokens cannot hold a reading or a marker. */
const READING_PREFILTER =
  /performance|Date|hrtime|uptime|memoryUsage|getHeapStatistics|resourceUsage|rssBytes|startLagMonitor|monitorEventLoopDelay|withEventLoopLag|budget-exempt/;

const ALL_CLOCKS = ["Date", "performance", "hrtime"];

// ---------------------------------------------------------------------------
// Text utilities
// ---------------------------------------------------------------------------

/**
 * Blank comments, string/template contents and regex literals with spaces,
 * keeping every offset and newline, so structure scans are not fooled by
 * parentheses inside strings. The `[start, end)` range of every `//` line
 * comment is pushed to `lineComments` (the marker grammar of D6 reads them;
 * text inside a string, template or block comment is never recorded).
 */
function maskSource(src, lineComments = []) {
  const out = src.split("");
  const n = src.length;
  const blank = (a, b) => {
    for (let k = a; k < b; k++) if (out[k] !== "\n") out[k] = " ";
  };
  let lastSig = "";
  let i = 0;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      let j = src.indexOf("\n", i);
      if (j < 0) j = n;
      lineComments.push([i, j]);
      blank(i, j);
      i = j;
      continue;
    }
    if (c === "/" && d === "*") {
      let j = src.indexOf("*/", i + 2);
      j = j < 0 ? n : j + 2;
      blank(i, j);
      i = j;
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== "\n") {
        if (src[j] === "\\") j++;
        j++;
      }
      blank(i + 1, Math.min(j, n));
      i = j + 1;
      lastSig = c;
      continue;
    }
    if (c === "`") {
      let j = i + 1;
      let depth = 0;
      while (j < n) {
        const e = src[j];
        if (e === "\\") {
          j += 2;
          continue;
        }
        if (depth === 0 && e === "`") break;
        if (e === "$" && src[j + 1] === "{") {
          depth++;
          j += 2;
          continue;
        }
        if (depth > 0 && e === "{") depth++;
        else if (depth > 0 && e === "}") depth--;
        j++;
      }
      blank(i + 1, Math.min(j, n));
      i = j + 1;
      lastSig = "`";
      continue;
    }
    if (c === "/" && (lastSig === "" || "(,=:[!&|?{};".includes(lastSig))) {
      let j = i + 1;
      let inClass = false;
      let closed = false;
      while (j < n && src[j] !== "\n") {
        const e = src[j];
        if (e === "\\") {
          j += 2;
          continue;
        }
        if (e === "[") inClass = true;
        else if (e === "]") inClass = false;
        else if (e === "/" && !inClass) {
          closed = true;
          break;
        }
        j++;
      }
      if (closed) {
        blank(i + 1, j);
        i = j + 1;
        lastSig = ")";
        continue;
      }
    }
    if (!/\s/.test(c)) lastSig = c;
    i++;
  }
  return out.join("");
}

const OPENERS = "([{";
const CLOSERS = ")]}";

/** Index of the bracket closing the one at `open`, or -1. */
function matchClose(s, open) {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    const c = s[i];
    if (OPENERS.includes(c)) depth++;
    else if (CLOSERS.includes(c)) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Split `s` at top-level occurrences of the single char `sep`. */
function splitTop(s, sep = ",") {
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (OPENERS.includes(c)) depth++;
    else if (CLOSERS.includes(c)) depth--;
    else if (depth === 0 && c === sep) {
      parts.push(s.slice(from, i));
      from = i + 1;
    }
  }
  parts.push(s.slice(from));
  return parts;
}

function lineIndex(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  return starts;
}

function lineOfOffset(starts, offset) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** Normalize an assertion's first line for allow-list comparison (D5). */
export function normalizeAssertionLine(line) {
  let end = line.length;
  let quote = "";
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
    } else if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "/" && line[i + 1] === "/") {
      end = i;
      break;
    }
  }
  let s = line.slice(0, end).trim();
  if (s.endsWith(";")) s = s.slice(0, -1).trimEnd();
  return s;
}

// ---------------------------------------------------------------------------
// Structure: describe / it / hook calls
// ---------------------------------------------------------------------------

const CALL_RE =
  /(?<![\w$.])(describe|suite|it|test|beforeEach|beforeAll|afterEach|afterAll)((?:\.\w+)*)\s*\(/g;
const CURRIED = /\.(?:each|for|skipIf|runIf)\b/;

function findCalls(masked, orig) {
  const calls = [];
  for (const m of masked.matchAll(CALL_RE)) {
    const open = m.index + m[0].length - 1;
    let close = matchClose(masked, open);
    if (close < 0) continue;
    const firstClose = close; // the condition's close, before the curried branch moves `close`
    let titleOpen = open;
    if (CURRIED.test(m[2])) {
      let k = close + 1;
      while (k < masked.length && /\s/.test(masked[k])) k++;
      if (masked[k] === "(") {
        const c2 = matchClose(masked, k);
        if (c2 > 0) {
          titleOpen = k;
          close = c2;
        }
      }
    }
    const name = m[1];
    const kind =
      name === "describe" || name === "suite"
        ? "describe"
        : name === "it" || name === "test"
          ? "case"
          : name === "beforeEach"
            ? "beforeEach"
            : "hook";
    const t = /^\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/s.exec(orig.slice(titleOpen + 1, titleOpen + 400));
    const gate = kind === "hook" || kind === "beforeEach" ? null : measurementGate(m[2], orig.slice(open + 1, firstClose));
    calls.push({ kind, start: m.index, end: close + 1, title: t ? t[2] : "", gate });
  }
  return calls;
}

function innermost(calls, offset, filter = () => true) {
  let best = null;
  for (const c of calls) {
    if (c.start <= offset && offset < c.end && filter(c) && (!best || c.end - c.start < best.end - best.start)) {
      best = c;
    }
  }
  return best;
}

/** Every `vi.useFakeTimers` / `vi.setSystemTime` with the clocks it fakes and its scope range. */
function findFakes(masked, orig, calls) {
  const fakes = [];
  for (const m of masked.matchAll(/(?<![\w$.])vi\.(useFakeTimers|setSystemTime)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const close = matchClose(masked, open);
    const args = close < 0 ? "" : orig.slice(open + 1, close);
    let clocks;
    if (m[1] === "setSystemTime") clocks = new Set(["Date"]);
    else if (!/toFake/.test(args)) clocks = new Set(ALL_CLOCKS);
    else clocks = new Set([...args.matchAll(/["'](Date|performance|hrtime)["']/g)].map((x) => x[1]));
    if (clocks.size === 0) continue;
    const owner = innermost(calls, m.index);
    let range;
    if (!owner) range = [0, masked.length];
    else if (owner.kind === "case" || owner.kind === "describe") range = [owner.start, owner.end];
    else if (owner.kind === "beforeEach") {
      const d = innermost(calls, owner.start, (c) => c.kind === "describe" && c !== owner && c.start < owner.start);
      range = d ? [d.start, d.end] : [0, masked.length];
    } else continue; // beforeAll / afterEach / afterAll: not honoured (D4)
    fakes.push({ range, clocks, at: m.index, owner });
  }
  return fakes;
}

/** Offsets of every `vi.useRealTimers()` call, with the innermost call that holds it. */
function findReals(masked, calls) {
  return [...masked.matchAll(/(?<![\w$.])vi\.useRealTimers\s*\(/g)].map((m) => ({ at: m.index, owner: innermost(calls, m.index) }));
}

/**
 * Clocks faked at source offset `x` of case `kase` (state at the READING). Order-aware within the case body: a
 * fake installed IN the case counts only after its call, and a `vi.useRealTimers()` in the case body ends every
 * fake before it. A fake from a hook or describe is in force from the case's first line (a hook's own
 * `useRealTimers`, e.g. in `afterEach`, is not in the case body).
 */
function fakedAt(x, kase, fakes, reals) {
  const lastReal = kase ? Math.max(-1, ...reals.filter((r) => r.owner === kase && r.at < x).map((r) => r.at)) : -1;
  const faked = new Set();
  for (const f of fakes) {
    if (!(f.range[0] <= x && x < f.range[1])) continue;
    const pos = kase && f.owner === kase ? f.at : -1; // a fake from outside the case acts before its body
    if (pos > x || pos < lastReal) continue;
    for (const c of f.clocks) faked.add(c);
  }
  return faked;
}

// ---------------------------------------------------------------------------
// Statements (for taint): declarations, assignments, push/set, functions
// ---------------------------------------------------------------------------

const CONT_PREV = /[=,(+\-*/&|?:<>.[{!%^~]/;
const CONT_NEXT = /[.?:+\-*/&|,=<>%^]/;

function lastSigChar(s, i) {
  for (let k = i - 1; k >= 0; k--) if (!/\s/.test(s[k])) return s[k];
  return "";
}
function nextSigChar(s, i) {
  for (let k = i; k < s.length; k++) if (!/\s/.test(s[k])) return s[k];
  return "";
}

/** End offset of the expression starting at `from` (statement end, by balance). */
function exprEnd(s, from) {
  let d = 0;
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (OPENERS.includes(c)) d++;
    else if (CLOSERS.includes(c)) {
      if (d === 0) return i;
      d--;
    } else if (d === 0) {
      if (c === ";") return i;
      if (c === "\n") {
        const prev = lastSigChar(s, i);
        const next = nextSigChar(s, i + 1);
        const arrowOrOp = prev !== "" && CONT_PREV.test(prev);
        const contNext = next !== "" && CONT_NEXT.test(next);
        if (!arrowOrOp && !contNext) return i;
      }
    }
  }
  return s.length;
}

const IDENT_RE = /[A-Za-z_$][\w$]*/g;

function identsOf(text) {
  return [...text.matchAll(IDENT_RE)].map((m) => m[0]).filter((x) => !/^(?:const|let|var|as|of|in)$/.test(x));
}

/** The `{` opening a function body after its parameter list closed at `pc`, skipping a return-type annotation. */
function bodyBrace(masked, pc) {
  let i = pc + 1;
  let angle = 0;
  let annotated = false;
  for (; i < masked.length; i++) {
    const c = masked[i];
    if (/\s/.test(c)) continue;
    if (c === ":" && angle === 0 && !annotated) {
      annotated = true;
      continue;
    }
    if (!annotated) return c === "{" ? i : -1;
    if (c === "<") angle++;
    else if (c === ">" && masked[i - 1] !== "=") angle--;
    else if (c === "(" || c === "[") {
      const e = matchClose(masked, i);
      if (e < 0) return -1;
      i = e;
    } else if (c === "{") {
      const prev = lastSigChar(masked, i);
      if (angle === 0 && !":|&,<(".includes(prev)) return i;
      const e = matchClose(masked, i);
      if (e < 0) return -1;
      i = e;
    } else if (c === ";") return -1;
  }
  return -1;
}

/**
 * Every function body in the file: `function` declarations and expressions
 * (`start` = the keyword) and arrow functions (`arrowAt` = the `=>`). A body is
 * a block (`{…}`) or, for an expression-bodied arrow, the expression itself.
 */
function findFunctions(masked) {
  const fns = [];
  for (const m of masked.matchAll(/(?<![\w$.])function\b\s*\*?\s*([A-Za-z_$][\w$]*)?\s*(?:<[^>(]*>)?\s*\(/g)) {
    const pc = matchClose(masked, m.index + m[0].length - 1);
    if (pc < 0) continue;
    const brace = bodyBrace(masked, pc);
    if (brace < 0) continue;
    const bc = matchClose(masked, brace);
    if (bc < 0) continue;
    fns.push({ name: m[1] ?? null, start: m.index, arrowAt: -1, bodyStart: brace, bodyEnd: bc + 1, exprBody: false });
  }
  for (const m of masked.matchAll(/=>/g)) {
    let k = m.index + 2;
    while (k < masked.length && /\s/.test(masked[k])) k++;
    if (masked[k] === "{") {
      const bc = matchClose(masked, k);
      if (bc < 0) continue;
      fns.push({ name: null, start: -1, arrowAt: m.index, bodyStart: k, bodyEnd: bc + 1, exprBody: false });
    } else {
      fns.push({ name: null, start: -1, arrowAt: m.index, bodyStart: k, bodyEnd: exprEnd(masked, k), exprBody: true });
    }
  }
  return fns;
}

/** The function a declaration's right-hand side (starting at `from`) is, or null. */
function functionRhs(masked, from, fns) {
  let k = from;
  const skipWs = () => {
    while (k < masked.length && /\s/.test(masked[k])) k++;
  };
  skipWs();
  if (/^async\b/.test(masked.slice(k, k + 6))) {
    k += 5;
    skipWs();
  }
  if (/^function\b/.test(masked.slice(k, k + 9))) return fns.find((f) => f.start === k) ?? null;
  if (masked[k] === "(") {
    const pc = matchClose(masked, k);
    if (pc < 0) return null;
    k = pc + 1;
  } else {
    const id = /^[A-Za-z_$][\w$]*/.exec(masked.slice(k, k + 200));
    if (!id) return null;
    k += id[0].length;
  }
  skipWs();
  if (masked[k] === ":") {
    const arrow = masked.indexOf("=>", k);
    if (arrow < 0 || arrow - k > 200) return null;
    k = arrow;
  }
  return masked.startsWith("=>", k) ? (fns.find((f) => f.arrowAt === k) ?? null) : null;
}

function collectStatements(masked, starts, fns) {
  const stmts = [];
  const indentAt = (offset) => {
    const ls = starts[lineOfOffset(starts, offset) - 1];
    let k = ls;
    while (k < masked.length && (masked[k] === " " || masked[k] === "\t")) k++;
    return k - ls;
  };
  const declEquals = new Set();

  // Declarations: const|let|var <target> [: type] [= expr]
  for (const m of masked.matchAll(/(?<![\w$.])(?:const|let|var)\s+/g)) {
    let i = m.index + m[0].length;
    const targetStart = i;
    if (masked[i] === "{" || masked[i] === "[") {
      const c = matchClose(masked, i);
      if (c < 0) continue;
      i = c + 1;
    } else {
      const id = /^[A-Za-z_$][\w$]*/.exec(masked.slice(i, i + 200));
      if (!id) continue;
      i += id[0].length;
    }
    const targetText = masked.slice(targetStart, i);
    let eq = -1;
    let d = 0;
    let j = i;
    for (; j < masked.length; j++) {
      const c = masked[j];
      if (OPENERS.includes(c)) d++;
      else if (CLOSERS.includes(c)) {
        if (d === 0) break;
        d--;
      } else if (d === 0 && c === ";") break;
      else if (d === 0 && c === "\n") break;
      else if (d === 0 && c === "=" && masked[j + 1] !== ">" && masked[j + 1] !== "=" && !"<>!=".includes(masked[j - 1])) {
        eq = j;
        break;
      }
    }
    const indent = indentAt(m.index);
    if (eq < 0) {
      // `for (const x of <expr>)`: the bound names take the operand's taint (D5).
      const forOf = /^\s*of\b/.exec(masked.slice(i, j));
      if (forOf && /for\s*(?:await\s*)?\(\s*$/.test(masked.slice(Math.max(0, m.index - 40), m.index))) {
        stmts.push({
          names: identsOf(targetText),
          expr: masked.slice(i + forOf[0].length, j),
          start: m.index,
          indent,
          decl: true,
          kind: "decl",
        });
        continue;
      }
      // `let a, b;` — names only, so later assignments can resolve their scope.
      const tail = masked.slice(targetStart, j);
      stmts.push({ names: identsOf(tail), expr: "", start: m.index, indent, decl: true, kind: "decl" });
      continue;
    }
    declEquals.add(eq);
    // `const|let f = (…) => …` / `= function …`: taint comes from the returns (G2).
    const fnRec = functionRhs(masked, eq + 1, fns);
    if (fnRec) {
      stmts.push({ names: identsOf(targetText), expr: "", start: m.index, indent, decl: true, kind: "function", fn: fnRec });
      continue;
    }
    const end = exprEnd(masked, eq + 1);
    stmts.push({
      names: identsOf(targetText),
      expr: masked.slice(eq + 1, end),
      start: m.index,
      indent,
      decl: true,
      kind: "decl",
    });
  }

  // Plain assignments: x = e, x += e
  for (const m of masked.matchAll(/(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?:\*\*|\?\?|\|\||&&|[-+*/%])?=(?![=>])/g)) {
    const eq = m.index + m[0].length - 1;
    if (declEquals.has(eq)) continue;
    if (/^(?:if|while|for|return|const|let|var)$/.test(m[1])) continue;
    const end = exprEnd(masked, eq + 1);
    stmts.push({
      names: [m[1]],
      expr: masked.slice(eq + 1, end),
      start: m.index,
      indent: indentAt(m.index),
      decl: false,
      kind: "assign",
    });
  }

  // Collections: recv.push(args) / recv.set(args)
  for (const m of masked.matchAll(/([A-Za-z_$][\w$]*)((?:\s*(?:\.[\w$]+|\[[^\]]*\]))*)\s*\.(?:push|set)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    let close = matchClose(masked, open);
    if (close < 0) close = masked.length;
    // arguments are read up to three lines on
    let limit = open;
    for (let n = 0; n < 4; n++) {
      const nl = masked.indexOf("\n", limit + (n === 0 ? 0 : 1));
      if (nl < 0) {
        limit = masked.length;
        break;
      }
      limit = nl;
    }
    // the leading identifier, plus the last segment when it is a `.name` (never an indexed one)
    const last = /\.([\w$]+)\s*$/.exec(m[2]);
    stmts.push({
      names: [...new Set([m[1], ...(last ? [last[1]] : [])])],
      expr: masked.slice(open + 1, Math.min(close, limit)),
      start: m.index,
      indent: indentAt(m.index),
      decl: false,
      kind: "collection",
    });
  }

  // Same-file function declarations
  for (const f of fns) {
    if (!f.name || f.exprBody) continue;
    stmts.push({
      names: [f.name],
      expr: "",
      start: f.start,
      indent: indentAt(f.start),
      decl: true,
      kind: "function",
      fn: f,
    });
  }
  return stmts;
}

// ---------------------------------------------------------------------------
// Assertions
// ---------------------------------------------------------------------------

function parseAssertions(masked) {
  const out = [];
  for (const m of masked.matchAll(/(?<![\w$.])(expect(?:\.soft)?|assert(?:\.ok)?)\s*\(/g)) {
    const open = m.index + m[0].length - 1;
    const close = matchClose(masked, open);
    if (close < 0) continue;
    const isExpect = m[1].startsWith("expect");
    const a = { start: m.index, kind: isExpect ? "expect" : "assert", args: masked.slice(open + 1, close), calls: [], negated: false, end: close + 1 };
    if (isExpect) {
      let pos = close + 1;
      for (;;) {
        let p = pos;
        while (p < masked.length && /\s/.test(masked[p])) p++;
        if (masked[p] !== ".") break;
        p++;
        while (p < masked.length && /\s/.test(masked[p])) p++;
        const id = /^[A-Za-z_$][\w$]*/.exec(masked.slice(p, p + 80));
        if (!id) break;
        p += id[0].length;
        let q = p;
        while (q < masked.length && /\s/.test(masked[q])) q++;
        if (masked[q] === "(") {
          const c2 = matchClose(masked, q);
          if (c2 < 0) break;
          a.calls.push({ name: id[0], args: masked.slice(q + 1, c2) });
          pos = c2 + 1;
        } else {
          if (id[0] === "not") a.negated = !a.negated;
          pos = p;
        }
      }
      a.end = pos;
    }
    out.push(a);
  }
  return out;
}

/** `M < X` style comparisons inside a boolean expression → upper-bound candidates. */
function fromBoolean(expr, form) {
  let e = expr.trim();
  while (e.startsWith("(") && matchClose(e, 0) === e.length - 1) e = e.slice(1, -1).trim();
  // split on top-level && / ||
  const parts = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < e.length; i++) {
    const c = e[i];
    if (OPENERS.includes(c)) depth++;
    else if (CLOSERS.includes(c)) depth--;
    else if (depth === 0 && ((c === "&" && e[i + 1] === "&") || (c === "|" && e[i + 1] === "|"))) {
      parts.push(e.slice(from, i));
      from = i + 2;
      i++;
    }
  }
  parts.push(e.slice(from));
  const cands = [];
  for (const part of parts) {
    let d = 0;
    for (let i = 0; i < part.length; i++) {
      const c = part[i];
      if (OPENERS.includes(c)) d++;
      else if (CLOSERS.includes(c)) d--;
      else if (d === 0 && (c === "<" || c === ">")) {
        if (part[i + 1] === c || part[i - 1] === c || part[i - 1] === "=" || part[i - 1] === "-") continue;
        const orEq = part[i + 1] === "=";
        const lhs = part.slice(0, i);
        const rhs = part.slice(i + (orEq ? 2 : 1));
        cands.push(c === "<" ? { measured: lhs, bound: rhs, form } : { measured: rhs, bound: lhs, form });
        break;
      }
    }
  }
  return cands;
}

/** Upper-bound candidates of an assertion (D4 "bounds from above"), possibly none. */
function upperBounds(a, facts) {
  if (a.kind === "assert") return fromBoolean(splitTop(a.args)[0] ?? "", "assert");
  const m = a.calls[a.calls.length - 1];
  if (!m || a.negated) return [];
  const expArg = splitTop(a.args)[0] ?? "";
  const mArg = splitTop(m.args)[0] ?? "";
  switch (m.name) {
    case "toBeLessThan":
    case "toBeLessThanOrEqual":
      return [{ measured: expArg, bound: mArg, form: m.name }];
    case "toBeGreaterThan":
    case "toBeGreaterThanOrEqual":
      // G5: `expect(X).toBeGreaterThan(M)` reads X as the bound only when X is a constant limit
      return isConstLimit(expArg, facts) ? [{ measured: mArg, bound: expArg, form: m.name }] : [];
    case "toBe":
      return mArg.trim() === "true" ? fromBoolean(expArg, "toBe(true)") : [];
    case "toBeTruthy":
      return fromBoolean(expArg, "toBeTruthy");
    default:
      return [];
  }
}

// ---------------------------------------------------------------------------
// Per-file analysis
// ---------------------------------------------------------------------------

const TEST_FILE_RE = /\.test\.(?:ts|tsx|mts|mjs|js)$/;
const isBudgetFile = (path) => /\.budget\.test\.[^/]+$/.test(path);

// --- Taint model (D4 "Taint classes") ---------------------------------------
// A taint is `{ kinds, dur, mem, derived }`. `kinds` names the readings behind
// it. instant = kinds without `derived`; derived = arithmetic over a reading or
// a tainted name; `dur` / `mem` = holds a duration / memory reading (always
// derived). `clock − <non-constant>` is a duration; `clock ± constant` and
// `clock + <anything>` stay derived.

const NUM_TOKEN = /0[xX][0-9a-fA-F_]+n?|\d[\d_]*(?:\.[\d_]*)?(?:[eE][+-]?\d+)?n?|\.\d[\d_]*(?:[eE][+-]?\d+)?/g;

/** A numeric-literal expression: literals joined by `+ - * / %` and parentheses, optionally `as const`. */
function isNumericExpr(text) {
  const t = text.replace(/\s+as\s+const\s*$/, "").trim();
  if (t === "") return false;
  const rest = t.replace(NUM_TOKEN, "0");
  if (!/^[\s0+\-*/%()]*$/.test(rest) || !rest.includes("0")) return false;
  let depth = 0;
  for (const c of rest) {
    if (c === "(") depth++;
    else if (c === ")" && --depth < 0) return false;
  }
  return depth === 0;
}

/** Per-file facts the taint rules need: constants, value imports, histogram bindings. */
function fileFacts(masked) {
  const constNames = new Set();
  const importNames = new Set();
  const histNames = new Set();
  // A name bound by `const` to a numeric-literal expression, unless the file binds it again some other way.
  const rebound = new Set();
  for (const m of masked.matchAll(/(?<![\w$.])const\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+?)?=(?![=>])/g)) {
    const eq = m.index + m[0].length - 1;
    if (isNumericExpr(masked.slice(eq + 1, exprEnd(masked, eq + 1)))) constNames.add(m[1]);
    else rebound.add(m[1]);
  }
  for (const m of masked.matchAll(/(?<![\w$.])(?:let|var)\s+([A-Za-z_$][\w$]*)/g)) rebound.add(m[1]);
  for (const n of rebound) constNames.delete(n);
  for (const m of masked.matchAll(/(?<![\w$.])import\s+(?!type\b)([^;'"`]*?)\s+from\s*["'`]/g)) {
    const clause = m[1].trim();
    const def = /^([A-Za-z_$][\w$]*)\s*(?:,|$)/.exec(clause);
    if (def) importNames.add(def[1]);
    const named = /\{([^}]*)\}/.exec(clause);
    if (!named) continue;
    for (const part of named[1].split(",")) {
      const p = part.trim();
      if (p === "" || /^type\s/.test(p)) continue;
      const id = /\bas\s+([A-Za-z_$][\w$]*)$/.exec(p)?.[1] ?? /^[A-Za-z_$][\w$]*$/.exec(p)?.[0];
      if (id) importNames.add(id);
    }
  }
  for (const m of masked.matchAll(
    /(?<![\w$.])(?:const|let)\s+([A-Za-z_$][\w$]*)\s*(?::[^=;]+?)?=\s*(?:await\s+)?(?:[\w$]+\.)?monitorEventLoopDelay\s*\(/g,
  )) {
    histNames.add(m[1]);
  }
  const histRe =
    histNames.size === 0
      ? null
      : new RegExp(`(?<![\\w$.])(?:${[...histNames].join("|")})\\.(?:(?:max|mean)(?![\\w$])|percentile\\s*\\()`, "g");
  return { constNames, importNames, histRe };
}

/** A constant limit (G5): a numeric-literal expression, or a bare identifier bound by `const` to one or value-imported. */
function isConstLimit(text, facts) {
  const t = text.trim();
  if (isNumericExpr(t)) return true;
  return /^[A-Za-z_$][\w$]*$/.test(t) && (facts.constNames.has(t) || facts.importNames.has(t));
}

const isConstOperand = (text, facts) => isConstLimit(text.trim().replace(/^[+-]\s*/, ""), facts);

/** End of the member / index / call chain that continues the primary ending at `i`. */
function chainEnd(text, i) {
  for (;;) {
    let k = i;
    while (k < text.length && /\s/.test(text[k])) k++;
    if (text[k] === "?" && text[k + 1] === ".") k++;
    if (text[k] === "." && text[k + 1] !== ".") {
      k++;
      while (k < text.length && /\s/.test(text[k])) k++;
      const id = /^#?[A-Za-z_$][\w$]*/.exec(text.slice(k, k + 200));
      if (!id) return i;
      i = k + id[0].length;
      continue;
    }
    if (text[i] === "[" || text[i] === "(") {
      const c = matchClose(text, i);
      if (c < 0) return i;
      i = c + 1;
      continue;
    }
    if (text[i] === "!" && text[i + 1] !== "=") {
      i++; // TypeScript non-null assertion: `map.get(k)! - t0`
      continue;
    }
    return i;
  }
}

function matchOpen(s, close) {
  let depth = 0;
  for (let i = close; i >= 0; i--) {
    const c = s[i];
    if (CLOSERS.includes(c)) depth++;
    else if (OPENERS.includes(c)) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const ARITH = "+-*/%";

/** A binary arithmetic operator right after the primary ending at `end`: `{ op, next }`. */
function rightBinaryOp(text, end) {
  let k = end;
  while (k < text.length && /\s/.test(text[k])) k++;
  const c = text[k];
  if (!c || !ARITH.includes(c)) return null;
  let next = k + 1;
  if (c === "*" && text[next] === "*") next++;
  else if ((c === "+" || c === "-") && text[next] === c) return null; // `x++`
  if (text[next] === "=") return null; // compound assignment
  return { op: c, next };
}

/** A binary arithmetic operator right before the primary starting at `start`: `{ op, pos }` (pos = end of the left operand). */
function leftBinaryOp(text, start) {
  let k = start - 1;
  while (k >= 0 && /\s/.test(text[k])) k--;
  const c = text[k];
  if (!c || !ARITH.includes(c)) return null;
  if ((c === "+" || c === "-") && text[k - 1] === c) return null; // `x--`
  let p = k - 1;
  if (c === "*" && text[p] === "*") p--;
  while (p >= 0 && /\s/.test(text[p])) p--;
  if (p < 0 || !/[\w$)\]'"`]/.test(text[p])) return null; // unary
  if (/[\w$]/.test(text[p])) {
    const w = /[\w$]+$/.exec(text.slice(Math.max(0, p - 12), p + 1))?.[0] ?? "";
    if (/^(?:return|typeof|await|yield|case|void|delete|throw|in|of|else|do)$/.test(w)) return null;
  }
  return { op: c, pos: p + 1 };
}

/** The primary expression right after `from` (unary signs skipped). */
function rightPrimary(text, from) {
  let k = from;
  while (k < text.length && /[\s+\-!~]/.test(text[k])) k++;
  const aw = /^await\s+/.exec(text.slice(k, k + 8));
  if (aw) k += aw[0].length;
  const start = k;
  if (text[k] === "(") {
    const c = matchClose(text, k);
    k = c < 0 ? text.length : c + 1;
  } else {
    const num = /^(?:0[xX][\da-fA-F_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?)n?/.exec(text.slice(k, k + 60));
    const id = /^[A-Za-z_$][\w$]*/.exec(text.slice(k, k + 200));
    if (num) k += num[0].length;
    else if (id) k += id[0].length;
    else if (text[k] === '"' || text[k] === "'" || text[k] === "`") {
      const e = text.indexOf(text[k], k + 1);
      k = e < 0 ? text.length : e + 1;
    } else return "";
  }
  return text.slice(start, chainEnd(text, k));
}

/** The primary expression ending at `to`. */
function leftPrimary(text, to) {
  let k = to;
  while (k > 0 && /\s/.test(text[k - 1])) k--;
  const end = k;
  for (;;) {
    const c = text[k - 1];
    if (c === ")" || c === "]") {
      const o = matchOpen(text, k - 1);
      if (o < 0) break;
      k = o;
    } else if (c !== undefined && /[\w$]/.test(c)) {
      while (k > 0 && /[\w$]/.test(text[k - 1])) k--;
    } else if (c === ".") k--;
    else break;
  }
  return text.slice(k, end);
}

/** Every reading and tainted name in `text`, with the extent of the primary it starts. */
function scanAtoms(text, env) {
  const atoms = [];
  for (const r of env.readings) {
    for (const m of text.matchAll(r.re)) {
      const ref = r.refine ? r.refine(m, text) : {};
      if (!ref) continue;
      let end = m.index + m[0].length;
      if (!r.noCall) {
        const c = matchClose(text, end - 1);
        end = c < 0 ? text.length : c + 1;
      }
      atoms.push({
        start: m.index,
        end: chainEnd(text, end),
        kinds: [r.kind],
        dur: Boolean(r.duration || ref.duration),
        mem: r.class === "memory",
        derived: false,
      });
    }
  }
  if (env.facts.histRe) {
    for (const m of text.matchAll(env.facts.histRe)) {
      let end = m.index + m[0].length;
      if (m[0].endsWith("(")) {
        const c = matchClose(text, end - 1);
        end = c < 0 ? text.length : c + 1;
      }
      atoms.push({ start: m.index, end: chainEnd(text, end), kinds: ["monitorEventLoopDelay"], dur: true, mem: false, derived: false });
    }
  }
  if (env.tainted.size > 0 || env.fnDecls?.size > 0) {
    for (const m of text.matchAll(IDENT_RE)) {
      const decl = env.tainted.has(m[0]) ? null : env.fnDecls?.get(m[0]);
      const t = decl ? helperTaint(decl, env) : env.tainted.get(m[0]);
      if (!t || t.kinds.size === 0) continue;
      if (text[m.index - 1] === "." && text.slice(m.index - 3, m.index) !== "...") continue;
      atoms.push({ start: m.index, end: chainEnd(text, m.index + m[0].length), kinds: [...t.kinds], dur: t.dur, mem: t.mem, derived: t.derived });
    }
  }
  return atoms;
}

const emptyTaint = () => ({ kinds: new Set(), dur: false, mem: false, derived: false });

/** The taint of an expression text. */
function evalTaint(text, env) {
  const res = emptyTaint();
  for (const atom of scanAtoms(text, env)) {
    for (const k of atom.kinds) res.kinds.add(k);
    if (atom.mem) res.mem = true;
    if (atom.dur) res.dur = true;
    let derived = atom.derived || atom.mem || atom.dur;
    if (!atom.dur && !atom.mem) {
      const r = rightBinaryOp(text, atom.end);
      const l = leftBinaryOp(text, atom.start);
      if (r) {
        derived = true;
        if (r.op === "-" && !isConstOperand(rightPrimary(text, r.next), env.facts)) res.dur = true;
      }
      if (l) {
        derived = true;
        if (l.op === "-" && !isConstOperand(leftPrimary(text, l.pos), env.facts)) res.dur = true;
      }
    }
    if (derived) res.derived = true;
  }
  if (res.dur || res.mem) res.derived = true;
  return res;
}

/** `{` opens an object literal when the previous significant token cannot end an expression statement (D4 G1). */
function isLiteralStart(text, i) {
  let k = i - 1;
  while (k >= 0 && /\s/.test(text[k])) k--;
  if (k < 0) return true;
  if ("=(,[:?|&".includes(text[k])) return true;
  return /(?<![\w$.])return$/.test(text.slice(Math.max(0, k - 6), k + 1));
}

/**
 * G1 (O3b): inside an object literal, a property value whose taint is neither a
 * duration nor memory does not taint the enclosing name; it is blanked (keys
 * too), innermost literal first. Offsets are preserved.
 */
function blankLiteralProps(text, env) {
  if (!text.includes("{")) return text;
  let cur = text;
  const blank = (a, b) => {
    cur = cur.slice(0, a) + " ".repeat(b - a) + cur.slice(b);
  };
  const opens = [];
  for (let i = 0; i < cur.length; i++) if (cur[i] === "{" && isLiteralStart(cur, i)) opens.push(i);
  for (const open of opens.reverse()) {
    const close = matchClose(cur, open);
    if (close < 0) continue;
    const parts = [];
    let from = open + 1;
    let depth = 0;
    for (let i = open + 1; i <= close; i++) {
      const c = cur[i];
      if (i === close || (depth === 0 && c === ",")) {
        parts.push([from, i]);
        from = i + 1;
      } else if (OPENERS.includes(c)) depth++;
      else if (CLOSERS.includes(c)) depth--;
    }
    for (const [a, b] of parts) {
      const raw = cur.slice(a, b);
      if (raw.trim() === "") continue;
      const ps = a + (raw.length - raw.trimStart().length);
      const pe = b - (raw.length - raw.trimEnd().length);
      let vs = -1;
      let keyEnd = -1;
      if (cur.startsWith("...", ps)) vs = ps + 3;
      else {
        let d = 0;
        for (let i = ps; i < pe; i++) {
          const c = cur[i];
          if (OPENERS.includes(c)) d++;
          else if (CLOSERS.includes(c)) d--;
          else if (d === 0 && c === ":") {
            keyEnd = i;
            break;
          }
        }
        if (keyEnd >= 0) vs = keyEnd + 1;
        else if (/^[A-Za-z_$][\w$]*$/.test(cur.slice(ps, pe))) vs = ps; // shorthand `{ times }`
        else continue; // method, getter, …
      }
      const t = evalTaint(cur.slice(vs, pe), env);
      if (keyEnd >= 0 && cur[ps] !== "[") blank(ps, keyEnd);
      if (t.kinds.size > 0 && !t.dur && !t.mem) blank(vs, pe);
    }
  }
  return cur;
}

/** The taint a statement gives its names, or null. */
function stmtTaint(s, env, depth) {
  if (s.kind === "function") return functionTaint(s, env, depth);
  return s.expr ? evalTaint(blankLiteralProps(s.expr, env), env) : null;
}

/** Grow `env.tainted` from `scope` to a fixed point. */
function runFixedPoint(scope, env, depth = 0) {
  const { tainted } = env;
  for (let changed = true, guard = 0; changed && guard < 50; guard++) {
    changed = false;
    for (const s of scope) {
      if (s.kind === "function" && env.fnDecls) continue; // resolved at each use site (`scanAtoms`)
      if (env.stateAt) setState(env, env.stateAt(s.start));
      const t = stmtTaint(s, env, depth);
      if (!t || t.kinds.size === 0) continue;
      for (const name of s.names) {
        const cur = tainted.get(name) ?? emptyTaint();
        const before = `${cur.kinds.size}${cur.dur}${cur.mem}${cur.derived}`;
        for (const k of t.kinds) cur.kinds.add(k);
        cur.dur ||= t.dur;
        cur.mem ||= t.mem;
        cur.derived ||= t.derived;
        if (`${cur.kinds.size}${cur.dur}${cur.mem}${cur.derived}` !== before || !tainted.has(name)) {
          tainted.set(name, cur);
          changed = true;
        }
      }
    }
  }
}

/**
 * G2: a function (or block-bodied arrow) is tainted iff a `return` expression
 * at its own level holds a reading or a value tainted by a function-local fixed
 * point. The `return`s of nested function bodies are excluded; bare
 * `return;`, `throw` and `yield` taint nothing. An expression-bodied arrow's expression is its return.
 */
function functionTaint(s, env, depth) {
  const f = s.fn;
  const { masked, stmts, fns } = env.file;
  if (f.exprBody) return evalTaint(blankLiteralProps(masked.slice(f.bodyStart, f.bodyEnd), env), env);
  if (depth > 4) return null;
  // Inside a helper body, readings take the caller's state (`env.faked`) plus the helper's own transitions.
  const base = env.faked ?? null;
  const inlineAt = env.transitions && base ? (x) => applyInline(base, f, x, env.transitions) : null;
  const nested = fns.filter((g) => g !== f && g.bodyStart >= f.bodyStart && g.bodyEnd <= f.bodyEnd);
  const inNested = (pos) => nested.some((g) => pos >= g.bodyStart && pos < g.bodyEnd);
  // Nested bodies keep their statements (a callback may assign a local), but not their `return`s.
  const local = stmts.filter((t) => t.start >= f.bodyStart && t.start < f.bodyEnd);
  const lenv = { ...env, tainted: new Map([...env.tainted].map(([k, v]) => [k, { ...v, kinds: new Set(v.kinds) }])) };
  if (inlineAt) lenv.stateAt = inlineAt;
  runFixedPoint(local, lenv, depth + 1);
  const out = emptyTaint();
  const re = /(?<![\w$.])return\b/g;
  re.lastIndex = f.bodyStart;
  for (let m = re.exec(masked); m && m.index < f.bodyEnd; m = re.exec(masked)) {
    if (inNested(m.index)) continue;
    const from = m.index + m[0].length;
    const expr = masked.slice(from, Math.min(exprEnd(masked, from), f.bodyEnd));
    if (expr.trim() === "") continue;
    if (inlineAt) setState(lenv, inlineAt(m.index));
    const t = evalTaint(blankLiteralProps(expr, lenv), lenv);
    for (const k of t.kinds) out.kinds.add(k);
    out.dur ||= t.dur;
    out.mem ||= t.mem;
    out.derived ||= t.derived;
  }
  return out;
}

/** Set the faked-clock state of `env` and the readings it leaves live. */
function setState(env, faked) {
  env.faked = faked;
  env.readings = READINGS.filter((r) => r.clock === null || !faked.has(r.clock));
}

/** `base` (the caller's faked clocks) after helper `f`'s own `useFakeTimers`/`useRealTimers` calls before `x`. */
function applyInline(base, f, x, transitions) {
  const faked = new Set(base);
  for (const t of transitions) {
    if (t.helper !== f || t.at >= x) continue;
    if (t.real) faked.clear();
    else for (const c of t.clocks) faked.add(c);
  }
  return faked;
}

/** A same-file helper's taint at a use site: evaluated under the caller's state (`env.faked`). */
function helperTaint(s, env) {
  const depth = env.depth ?? 0;
  if (depth > 4) return null;
  const lenv = { ...env, depth: depth + 1 };
  if (s.fn.exprBody && env.faked) setState(lenv, env.faked);
  return functionTaint(s, lenv, depth + 1);
}

/** G4: `Math.abs(<x> - <y>)` where both operands hold only instants compares two instants. */
function isInstantAbs(measured, env) {
  const t = measured.trim();
  const m = /^Math\.abs\s*\(/.exec(t);
  if (!m) return false;
  const open = m[0].length - 1;
  if (matchClose(t, open) !== t.length - 1) return false;
  const parts = splitTop(t.slice(open + 1, -1), "-");
  if (parts.length !== 2) return false;
  return parts.every((p) => {
    const r = evalTaint(p, env);
    return r.kinds.size > 0 && !r.derived;
  });
}

/** Every `//` line comment matching the marker grammar (D6). */
function findMarkers(text, masked, lineComments, starts) {
  const markers = [];
  for (const [s, e] of lineComments) {
    const m = /^\/\/\s*budget-exempt:(.*)$/.exec(text.slice(s, e).replace(/\r$/, ""));
    if (!m) continue;
    const line = lineOfOffset(starts, s);
    markers.push({ line, trailing: /\S/.test(masked.slice(starts[line - 1], s)), reason: m[1].trim() });
  }
  return markers;
}

function detectHits(path, text) {
  const none = { hits: [], markers: [] };
  if (!READING_PREFILTER.test(text)) return none;
  const hasAssert = /\b(?:expect|assert)\b/.test(text);
  if (!hasAssert && !/budget-exempt/.test(text)) return none;
  const lineComments = [];
  const masked = maskSource(text, lineComments);
  const starts = lineIndex(text);
  const markers = findMarkers(text, masked, lineComments, starts);
  if (!hasAssert) return { hits: [], markers };
  const calls = findCalls(masked, text);
  const fns = findFunctions(masked);
  const stmts = collectStatements(masked, starts, fns);
  // Same-file helpers (`function h` / `const h = () =>`, block or expression body): their statements and timer
  // transitions belong to the helper and act only when it runs (`helperTaint`), never in the case's own pass.
  const helperFns = stmts.filter((t) => t.kind === "function").map((t) => t.fn);
  const helperOf = (at) => {
    let best = null;
    for (const f of helperFns) if (f.bodyStart <= at && at < f.bodyEnd && (!best || f.bodyEnd - f.bodyStart < best.bodyEnd - best.bodyStart)) best = f;
    return best;
  };
  const allFakes = findFakes(masked, text, calls).map((f) => ({ ...f, helper: helperOf(f.at) }));
  const allReals = findReals(masked, calls).map((r) => ({ ...r, helper: helperOf(r.at) }));
  // A transition inside a helper body acts only when the helper runs (`applyInline`), not at its text position.
  const fakes = allFakes.filter((f) => !f.helper);
  const reals = allReals.filter((r) => !r.helper);
  const transitions = [...allFakes, ...allReals.map((r) => ({ ...r, real: true }))]
    .filter((t) => t.helper)
    .sort((x, y) => x.at - y.at);
  const facts = fileFacts(masked);
  const file = { masked, stmts, fns };
  const hits = [];

  for (const a of parseAssertions(masked)) {
    const cands = upperBounds(a, facts);
    if (cands.length === 0) continue;

    const kase = innermost(calls, a.start, (c) => c.kind === "case");
    // Timer state is taken at each reading: a statement in the case body reads the clock as faked at its own
    // position. One outside it (helper, mock, outer declaration) runs whenever it is called, which no static
    // order tells, so its clock counts as faked when the case had that clock faked at any point before the
    // assertion (`useRealTimers` ignored).
    const inBody = (x) => kase !== null && kase.start <= x && x < kase.end;
    const everFaked = fakedAt(a.start, kase, fakes, []);
    const stateAt = (x) => (inBody(x) ? fakedAt(x, kase, fakes, reals) : everFaked);

    // statements in scope: the case up to the assertion + shallower declarations
    // and assignments to names declared there.
    const caseIndent = kase ? (() => {
      const ls = starts[lineOfOffset(starts, kase.start) - 1];
      let k = ls;
      while (k < masked.length && (masked[k] === " " || masked[k] === "\t")) k++;
      return k - ls;
    })() : Infinity;
    const inCase = (s) => (kase ? s.start >= kase.start && s.start < a.start : s.start < a.start);
    const outside = (s) => (kase ? s.start < kase.start || s.start >= kase.end : false);
    // a declaration shallower than (or level with) the case, in a block that encloses it
    const encloses = (s) => {
      const owner = innermost(calls, s.start);
      return !owner || (kase !== null && owner.kind === "describe" && owner.start <= kase.start && kase.end <= owner.end);
    };
    const isOuterDecl = (s) => s.decl && outside(s) && s.indent <= caseIndent && encloses(s);
    const outerDecl = new Set();
    for (const s of stmts) if (isOuterDecl(s)) for (const n of s.names) outerDecl.add(n);
    const scope = stmts.filter(
      // a helper's own declarations are helper-local (JS scoping); its assignments and collection writes stay:
      // they reach outer names as side effects
      (s) => !(s.decl && helperOf(s.start)) && (inCase(s) || isOuterDecl(s) || (outside(s) && !s.decl && outerDecl.has(s.names[0]))),
    );

    const fnDecls = new Map();
    for (const t of scope) if (t.kind === "function") for (const n of t.names) fnDecls.set(n, t);
    const env = { readings: [], faked: null, stateAt, transitions, fnDecls, tainted: new Map(), facts, file };
    setState(env, stateAt(a.start));
    runFixedPoint(scope, env);
    setState(env, stateAt(a.start)); // the assertion's own readings

    // One hit per statement (the first qualifying comparison names it), but a marker is refused when ANY
    // qualifying comparison of the statement holds a duration or memory reading (a compound `a && b`).
    let hit = null;
    for (const c of cands) {
      const tm = evalTaint(c.measured, env);
      if (tm.kinds.size === 0) continue;
      if (isInstantAbs(c.measured, env)) continue; // G4
      const tb = evalTaint(c.bound, env);
      if (!tm.derived && !tb.derived) continue; // G3: an ordering check, neither side derived
      if (hit) {
        hit.refuse ||= tm.dur || tm.mem;
        continue;
      }
      const lineNo = lineOfOffset(starts, a.start);
      const firstLine = text.split("\n", lineNo)[lineNo - 1] ?? "";
      const gated = calls.find((g) => g.gate && g.start <= a.start && a.start < g.end);
      hit = {
        line: lineNo,
        form: `${[...tm.kinds].join(" + ")} ${tb.kinds.size > 0 ? "relative " : ""}upper bound (${c.form})`,
        caseTitle: normalizeCaseTitle(kase?.title ?? ""),
        gate: gated?.gate ?? null,
        norm: normalizeAssertionLine(firstLine),
        refuse: tm.dur || tm.mem,
      };
    }
    if (hit) hits.push(hit);
  }
  return { hits, markers };
}

/**
 * Analyse one test file. Reads no file system: `path` is the repo-relative
 * path, `text` the file's content. Returns `{ findings, allowed, marked, exempt }`:
 * `findings` are budget assertions (kind "budget"), bad allow-list entries
 * (kind "allow-entry") and bad `// budget-exempt:` markers (kind "marker") for
 * this file; `allowed` are exempted assertions with the entry that exempted
 * them; `marked` are assertions excused by a valid marker; `exempt` are
 * assertions under a measurement gate (`MEASUREMENT_GATES`).
 */
export function analyzeBudgetAssertions(path, text, allow = LIVENESS_ALLOW) {
  const { hits, markers } = isBudgetFile(path) ? { hits: [], markers: [] } : detectHits(path, text);
  const findings = [];
  const allowed = [];
  const marked = [];
  const gatedHits = [];
  const exempt = new Set();
  for (const entry of allow.filter((e) => e.file === path)) {
    const matches = hits.filter((h) => h.norm === entry.assertion && h.caseTitle === entry.caseTitle);
    const label = `${path} · ${entry.caseTitle ?? ""} · ${entry.assertion}`;
    if (typeof entry.reason !== "string" || entry.reason.trim() === "") {
      findings.push({ kind: "allow-entry", file: path, line: matches[0]?.line ?? 1, form: `allow-list entry has an empty reason (${label})`, caseTitle: "", entry });
    } else if (matches.length === 0) {
      findings.push({ kind: "allow-entry", file: path, line: 1, form: `stale allow-list entry, no flagged assertion matches (${label})`, caseTitle: "", entry });
    } else if (matches.length > 1) {
      findings.push({ kind: "allow-entry", file: path, line: matches[0].line, form: `ambiguous allow-list entry, ${matches.length} flagged assertions match (${label})`, caseTitle: "", entry });
    } else {
      exempt.add(matches[0]);
      allowed.push({ kind: "budget", file: path, line: matches[0].line, form: matches[0].form, caseTitle: matches[0].caseTitle, entry });
    }
  }
  // A measurement gate exempts the rest (D8); an allow-listed statement is already taken.
  for (const h of hits) {
    if (h.gate && !exempt.has(h)) {
      exempt.add(h);
      gatedHits.push({ kind: "budget", file: path, line: h.line, form: h.form, caseTitle: h.caseTitle, gate: h.gate });
    }
  }
  // Markers apply after the allow-list (one exemption per statement, D6 "Order").
  const markFinding = (m, form) => findings.push({ kind: "marker", file: path, line: m.line, form, caseTitle: "" });
  const covered = new Set();
  for (const m of markers) {
    const target = hits.find((h) => !exempt.has(h) && h.line === (m.trailing ? m.line : m.line + 1));
    if (m.reason === "") markFinding(m, "budget-exempt marker has an empty reason");
    else if (!target) {
      markFinding(
        m,
        "budget-exempt marker attaches to no flagged assertion (a trailing marker shares the assertion's first line, a standalone one sits on the line above)",
      );
    } else if (target.refuse) {
      markFinding(m, "budget-exempt marker refused: the measured value holds a duration or memory reading, so the bound is a budget");
    } else if (covered.has(target)) markFinding(m, "budget-exempt marker attaches to an assertion another marker already covers");
    else {
      covered.add(target);
      marked.push({ kind: "budget", file: path, line: target.line, form: target.form, caseTitle: target.caseTitle, marker: { line: m.line, reason: m.reason } });
    }
  }
  for (const h of hits) {
    if (exempt.has(h) || covered.has(h)) continue;
    findings.push({ kind: "budget", file: path, line: h.line, form: h.form, caseTitle: h.caseTitle });
  }
  findings.sort((a, b) => a.line - b.line);
  allowed.sort((a, b) => a.line - b.line);
  marked.sort((a, b) => a.line - b.line);
  gatedHits.sort((a, b) => a.line - b.line);
  return { findings, allowed, marked, exempt: gatedHits };
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

const SKIP_DIRS = new Set(["node_modules", ".git", "dist", "build", "coverage", ".next", "out", ".worktrees"]);

function walk(root) {
  const files = [];
  const rec = (dir, rel) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) rec(join(dir, e.name), rel ? `${rel}/${e.name}` : e.name);
      } else if (e.isFile()) files.push(rel ? `${rel}/${e.name}` : e.name);
    }
  };
  rec(root, "");
  return files;
}

export function isScopedTestFile(rel) {
  return (
    TEST_FILE_RE.test(rel) &&
    !isBudgetFile(rel) &&
    !/(?:^|\/)tests\/e2e\//.test(rel) &&
    !/^qa\//.test(rel) &&
    !/(?:^|\/)fixtures\//.test(rel) &&
    !/(?:^|\/)node_modules\//.test(rel)
  );
}

/** Scoped test files under `root`: `git ls-files` at a repo root, else a directory walk. */
export function listScopedFiles(root) {
  let rel;
  try {
    const run = (args) =>
      execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    if (run(["rev-parse", "--show-prefix"]).trim() !== "") throw new Error("not a repo root");
    rel = run(["ls-files", "-z"]).split("\0").filter(Boolean);
  } catch {
    rel = walk(root);
  }
  return rel.filter(isScopedTestFile).filter((f) => existsSync(join(root, f))).sort();
}

const normPrefix = (p) => p.replace(/\\/g, "/").replace(/^\.\//, "");

/**
 * Run `analyze(path, text, allow)` over every scoped file. A file the analyzer
 * throws on (or that cannot be read) becomes an entry of `errors`; the other
 * files are still analysed. Allow-list entries whose file was not analysed
 * (missing, or not a scoped test file) are reported as stale.
 */
export function runBudgetGuard({ root = REPO_ROOT, prefixes = [], analyze = analyzeBudgetAssertions, allow } = {}) {
  const allowList = allow ?? (resolve(root) === REPO_ROOT ? LIVENESS_ALLOW : []);
  const wanted = prefixes.map(normPrefix);
  const inScope = (f) => wanted.length === 0 || wanted.some((p) => f === p || f.startsWith(p));
  const files = listScopedFiles(root).filter(inScope);
  const findings = [];
  const allowed = [];
  const marked = [];
  const exempt = [];
  const errors = [];
  for (const file of files) {
    try {
      const res = analyze(file, readFileSync(join(root, file), "utf8"), allowList);
      findings.push(...res.findings);
      allowed.push(...res.allowed);
      marked.push(...(res.marked ?? []));
      exempt.push(...(res.exempt ?? []));
    } catch (err) {
      errors.push({ file, message: err instanceof Error ? err.message : String(err) });
    }
  }
  const seen = new Set(files);
  for (const entry of allowList) {
    if (seen.has(entry.file) || !inScope(entry.file)) continue;
    findings.push({
      kind: "allow-entry",
      file: entry.file,
      line: 1,
      form: `stale allow-list entry, file not found among scanned test files (${entry.file} · ${entry.caseTitle ?? ""} · ${entry.assertion})`,
      caseTitle: "",
      entry,
    });
  }
  return { files: files.length, findings, allowed, marked, exempt, errors };
}

const cell = (s) => String(s).replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
const esc = (s) => String(s).replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");

/** Append the `--warn`/strict summary table to `file`; returns an error message or null. */
function appendSummary(file, findings) {
  try {
    const rows = findings.map((f) => `| ${cell(`${f.file}:${f.line}`)} | ${cell(f.form)} | ${cell(f.caseTitle)} |`);
    appendFileSync(
      file,
      `### Budget assertions in blocking lanes: ${findings.length}\n\n| Location | Form | Case |\n| --- | --- | --- |\n${rows.join("\n")}${rows.length ? "\n" : ""}`,
    );
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : String(err);
  }
}

/**
 * The CLI, with its streams injected. Returns the exit code.
 * `env` defaults to `process.env`; `out` receives one line per call; `allow`
 * overrides the allow-list (default: the repo list at the repo root, none for a
 * `--root` fixture tree).
 *
 * Strict (no flag) mode writes `::error` annotations and `::error::budget guard
 * error:` lines and fails on any finding or internal error; `--warn` writes the
 * same as `::warning` and always exits 0 (D8 "Strict output").
 */
export function runCli({ argv = [], env = process.env, out = (l) => console.log(l), analyze = analyzeBudgetAssertions, allow } = {}) {
  let mode = "strict";
  let root = REPO_ROOT;
  const prefixes = [];
  const unknown = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--warn") mode = mode === "list" ? mode : "warn";
    else if (a === "--list") mode = "list";
    else if (a === "--root") root = resolve(argv[++i] ?? ".");
    else if (a.startsWith("--root=")) root = resolve(a.slice(7));
    else if (a.startsWith("--")) unknown.push(a);
    else prefixes.push(a);
  }
  const level = mode === "strict" ? "error" : "warning";
  const guardError = (message) => `::${level}::budget guard error: ${esc(message)}`;
  for (const a of unknown) out(guardError(`unknown option ${a}`));
  if (unknown.length > 0 && mode === "strict") return 1; // a mistyped flag must not be a silent clean pass
  let res;
  try {
    res = runBudgetGuard({ root, prefixes, analyze, allow });
  } catch (err) {
    out(guardError(err instanceof Error ? err.message : String(err)));
    return mode === "strict" ? 1 : 0;
  }
  const { findings, allowed, marked, exempt = [], errors } = res;
  const errLines = errors.map((e) => guardError(`${e.file}: ${e.message}`));
  const annotation = (lvl, f) => `::${lvl} file=${esc(f.file)},line=${f.line}::budget assertion in a blocking lane: ${esc(f.form)}`;
  const caseOf = (f) => (f.caseTitle ? `  (case: ${f.caseTitle})` : "");

  if (mode === "list") {
    for (const f of findings) out(`FINDING  ${f.file}:${f.line}  ${f.form}${caseOf(f)}`);
    for (const a of allowed) {
      out(`ALLOWED  ${a.file}:${a.line}  ${a.form}${caseOf(a)}  -- allow-list entry \`${a.entry.file}\` · \`${a.entry.caseTitle ?? ""}\` · \`${a.entry.assertion}\`: ${a.entry.reason}`);
    }
    for (const e of exempt) out(`EXEMPT   ${e.file}:${e.line}  ${e.form}${caseOf(e)}  (gate ${e.gate})`);
    for (const k of marked) {
      out(`MARKED   ${k.file}:${k.line}  ${k.form}${caseOf(k)}  -- budget-exempt: ${k.marker.reason}`);
    }
    for (const l of errLines) out(l);
    out(`${res.files} test file(s) scanned · ${findings.length} finding(s) · ${allowed.length} allow-listed · ${errors.length} error(s)`);
    return 0;
  }

  let failed = findings.length > 0 || errors.length > 0;
  for (const f of findings) out(annotation(level, f));
  for (const l of errLines) out(l);
  const summary = env.GITHUB_STEP_SUMMARY;
  if (summary) {
    const err = appendSummary(summary, findings);
    if (err) {
      out(guardError(err));
      failed = true;
    }
  }
  if (mode === "warn") return 0;
  out(`${res.files} test file(s) scanned · ${findings.length} finding(s)`);
  return failed ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  // `process.exitCode`, not `process.exit()`: stdout is an async pipe on Linux, so exiting at once cut the `--list` output at the 64 KiB
  // pipe buffer and silently dropped the tail (the test that reads it then failed once the list grew past that size).
  process.exitCode = runCli({ argv: process.argv.slice(2) });
}
