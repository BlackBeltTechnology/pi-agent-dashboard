---
name: ship-it
description: 'Implementation-phase orchestrator for an OpenSpec change: config-driven, isolated per isolation.mode (worktree, branch, in-place), idempotent. Runs the configured test gate, enforcers, CodeQL ratchet and isolated local review, then drives ship-change inline. Hand-back: SHIP_IT_BLOCKED.md. Headless-capable. Triggers: "ship it", "build and ship this change", "run ship-it", "land this change".'
---

# ship-it

Orchestrates the **implementation phase** of an OpenSpec change **inside the
isolation chosen by `isolation.mode`** (a git worktree, the change branch of the
current checkout, or the current branch in `in-place` mode). Twin of
`plan-proposal` (which runs the planning phase on the base branch). Composes
existing skills — `openspec-apply-change`, the configured test gate, and
`ship-change` — and adds the wiring they lack. Runnable **headless**.

```mermaid
flowchart LR
  P["plan-proposal (base branch)"] -->|"boundary: isolation"| S
  subgraph Isolation ["IMPLEMENTATION — isolation (this skill)"]
    S["ship-it"] --> A["apply"] --> M["integrate baseRef (2.5)"] --> T["test gate (3)"] --> E["enforcers (4.4)"] --> Q["CodeQL ratchet (4.4b)"] --> R["local review (4.5)"] --> C["ship-change"]
  end
  S -.->|"reverse: SHIP_IT_BLOCKED.md on design issue"| P
```

## The CLI and the config — read this first

Every script of this skill is one subcommand of the package CLI, run as a
subprocess from **this skill's directory**:

```sh
cli() { node "<skill directory>/../../../dist/cli.js" "$@"; }   # <skill directory> = the directory holding this SKILL.md
```

Below, `cli <sub> …` means exactly that call. The package is already installed
(it ships this skill); never fetch another copy. A fetched copy would be
unpinned, so a package runner is never used:

```example sh
# WRONG — an unpinned registry copy could run instead of the installed version:
npx openspec-pipeline deps-gate --change <change>
```

Rules that hold for the whole procedure:

- **Settings come only from the resolved config.** Step 1 runs `cli config --json`;
  use that object (`cfg.<key>` below). Never read `.pi/openspec-pipeline.json`
  yourself.
- **A command taken from the config is run only after step 1's
  `cli trust --check` passed, and only as `cli exec <configKey>`**
  (for example `cli exec tests.levels.<name>.cmd`, `cli exec harness.up`,
  `cli exec gates.enforcers.<i>`, `cli exec verify.build`). `exec` re-verifies the trust hash, expands
  `{change}` / `{baseRef}` and runs the command in the current directory. Never
  paste a config string into a shell yourself.
- `{baseRef}` = `cfg.git.baseRef`; in `in-place` mode it is the `startRef` recorded
  by `isolate enter` in the entry record. Change artifacts live in
  `<cfg.openspec.changesDir>/<change>/`, archives under `cfg.openspec.archiveDir`.
- Every `ask_user` question carries a situation brief (see the last section).
  A run is **interactive** exactly when the `ask_user` tool is available;
  otherwise it is headless.

Pure decision logic lives in the `@blackbelt-technology/pi-dashboard-openspec-pipeline`
package itself (compiled to `dist/`) and is unit-tested there:
`src/manifest.ts` (`parseManifest`, `deferDecision`, `filesystemRealityCheck`),
`src/no-weakening.ts` (`assertNoWeakening`),
`src/review-gate.ts` (`reviewRoundDecision`, `parseReviewReply`,
`classifyFindings`), `src/fix-ledger.ts` (`validateFixLedger`),
`src/review-state.ts` (`deriveReviewState`), `src/review-prompt.ts`
(`buildReviewPrompt` + the step-4.5 CLI), `src/review.ts` (the subprocess
reviewer) and `src/openspec-deps-gate.ts` (`runGate`, the step-1.5 dependency
gate).

## Preconditions

- Running **inside the change's isolation** per `cfg.isolation.mode`. The
  mode-specific steps (entering, integrating, finishing, what is refused) are in
  `references/worktree.md`, `references/branch.md` and `references/in-place.md`
  — read the one named by `cfg.isolation.mode` (plus `branch.md` when
  `--mode branch` narrows a `worktree` config).
- The `openspec` CLI is available. A configured harness (`cfg.harness.enabled`)
  needs whatever its `harness.up` command needs.
- Announce: *"Shipping change: `<change>` (`<mode>` implementation phase)."*

## Procedure

### 1. Orient — resolve the config first, enter the isolation, gate on filesystem reality (idempotent)

1. **Resolve the config — the first command of the run.**
   `cli config --json`. Exit 0 → keep the resolved object. **Exit 3 (no config
   file) → STOP**: tell the user to run `setup-openspec-pipeline`; no git, test
   or other command has run. Any other non-zero exit → show stderr (it names the
   offending key) and stop.
2. **Trust the executable keys.** `cli trust --check` (exit 0 = the config's
   `commandsHash` is trusted on this machine). **Exit 4 = untrusted**:
   - **Headless** → write `<cfg.openspec.changesDir>/<change>/SHIP_IT_BLOCKED.md`
     naming the untrusted `commandsHash` and that a human must run
     `trust --grant` in a terminal; **run nothing else**, exit non-zero. A
     headless run never calls `cli trust --request`.
   - **Interactive** → run `cli trust --request` (it asks the human to approve the
     exact commands being trusted) and continue only on exit 0. Any other exit
     code, or a killed / timed-out command → STOP and tell the human to run
     `trust --grant` in a terminal (the terminal grant stays the fallback).
3. **Enter the isolation.** `cli isolate enter [--change <change>] [--mode <mode>]`.
   The change name comes from the worktree directory name or `--change`
   (`worktree`), from `--change` or the current branch matched against
   `cfg.git.branchTemplate` (`branch`), and is required as `--change` in
   `in-place`. `--mode` is accepted only for the transition `worktree` → `branch`;
   every other differing value is refused. First entry in `branch` / `in-place`
   mode needs a clean tree; a detached HEAD is refused; the entry record (mode,
   branch, `planningRef`, `startRef`) is written once and a re-entry with a
   matching record is idempotent (a dirty tree from a previous hand-back is
   fine). A refusal changes nothing — show it and stop. Details per mode:
   `references/<mode>.md`.
4. **Entry gate — a previous hand-back.** If
   `<cfg.openspec.changesDir>/<change>/SHIP_IT_BLOCKED.md` already exists, a
   previous invocation handed the change to a human.
   - **Headless** → exit non-zero naming `SHIP_IT_BLOCKED.md`. No fix loop, no
     review round, no `ship-change` step.
   - **Interactive** → show its cause and `ask_user` **resume / abort**. On
     *abort*, stop without changes. On *resume*, create this invocation's run dir
     (step 4.5), copy `SHIP_IT_BLOCKED.md` into it (evidence kept), then remove
     the file from the change dir.

   Removing the file, or answering *resume*, is the human decision that starts a
   new review budget — re-invoking `ship-it` alone never does. A hand-back
   written by step 4.4b (new CodeQL alerts, a script error, a baseline-diff
   violation) lists the alerts and how to resolve them; *resume* re-runs 4.4 and
   4.4b, which then ask per alert.
5. **Orient.** Read `openspec status --change <change> --json` for orientation
   only. **Do not trust the `tasks.md` checkbox** as proof an automated scenario
   is done — a hand-checked or prior-partial `- [x]` can lie.

   Parse `test-plan.md` (`cli manifest parse <test-plan.md>`). For each
   `automated` row, resolve its folded test file and run `filesystemRealityCheck`:
   a scenario is satisfied only when its **test file exists AND passes in the
   test gate** (step 3 — the harness when `harness.enabled`, else the level
   commands). Any automated row whose test file is absent → NOT done → author it
   (step 2) regardless of the checkbox. This makes re-invocation genuinely
   idempotent: a fresh run and a re-run reach the same all-green end state.

### 1.5. Dependency gate — are this change's blockers shipped?

Runs on every invocation, **after** the `SHIP_IT_BLOCKED.md` entry gate and the
orientation above, and **before** any implementation step. When
`cfg.gates.deps.enabled` is false, skip it and record *"dependencies not
checked"* in the step report. Otherwise run it from the isolation root (the gate
defaults its working directory to the current one, so never from the skill
directory), with a **60 s overall timeout** on the tool call:

```sh
cli deps-gate --change <change>
```

The script owns all logic (dashboard query with a bounded retry, offline parser
fallback, base-ref archive lookup) and prints one JSON verdict
`{ status: ok|warn|blocked, mode: online|offline, blockers: [{ change, state:
open|satisfied|unknown, source }], issues: [{ code, severity, message }], notes }`.
Act on it — do not re-derive it:

- **Crash, timeout or unparseable output** → record *"dependencies not checked"*
  in the step report and **continue**; this gate never stops a run by failing.
- **`status: blocked`** (an `error` issue: `invalid-file`, `self-reference`, a
  declared `cycle`) → write `SHIP_IT_BLOCKED.md` naming the issue(s) and stop via
  the step-5 escape hatch. No fix loop, no review round.
- **Open blockers** (`state: open`) → a warning. **Interactive** → `ask_user`
  *continue / stop* (with the situation brief below, listing the open blockers);
  on *stop* write `SHIP_IT_BLOCKED.md` naming them and stop. **Headless** →
  **continue** and carry the open blockers into the final report.
- Warnings (including inferred-cycle warnings), `satisfied`, `unknown` names and
  the script's notes never interrupt; report them. A blocker the script counted
  as satisfied because it is archived on `{baseRef}` is a pending integration,
  not a blocker (step 2.5 brings it in).
- `mode: offline` checked this change's own `dependencies.yaml` only: say in the
  report that cycles and inferred edges were **not checked**.

### 2. Run apply if non-manual work remains — inject the exemplar

**Look it up before you grep.** You know which files the tasks name, so your
reflex is `grep`/`cat`/Read on them directly. If the project offers a
documentation or code-index lookup tool, use it first to learn a file's purpose
or a symbol's home, then edit; fall through to `grep` only when it finds nothing.

If non-`manual-only` tasks remain (real code + the test files the fold tasked),
run `openspec-apply-change` for the change. `apply` writes code and marks tasks.

**Tick as you go — one task per tick.** Mark each task `- [x]` immediately
after it is implemented and verified, as its own small edit, before starting
the next task. Never batch-tick a whole group at the end (`for t in 1.1 1.2 …`
loops, multi-id `perl -pi`/`sed -i`, bulk `s/- \[ \]/- [x]/`), and never
bundle the tick into a `git add`/`git commit` command — the checklist is the
user's live progress view.

`apply` has no "copy from exemplar" capability of its own. For each folded test
task, **resolve the harness-exemplar pointer** (the nearest existing spec of that
category named in the task) and inject its path into the task context you hand
`apply` — or author the spec yourself in the fix loop (step 4). Bare
"author X.spec.ts" with no exemplar is forbidden. With no exemplar the manifest
row carries its Triple only: author the test from that.

### 2.5. Integrate `{baseRef}` — integrate before the test gate (primary integration point)

The test gate (step 3) is the **strongest gate** on the ship-it path, so
integration must sit **upstream** of it: the gate must validate the integrated
tree `T1`, not the pre-integration tree `T0`. In `worktree` and `branch` mode:

```sh
cli isolate integrate --change <change>
```

It fetches `cfg.git.remote` / `cfg.git.baseBranch` and merges the **remote** ref
`{baseRef}` (`--no-edit`) — never the local base branch (checked out elsewhere →
branch-collision pitfall). Idempotent: up to date → no merge commit, safe to
always run. **Merge, not rebase** — the PR is squash-merged anyway, so a linear
history is moot while a force-push is a documented `ship-change` footgun. The
step applies `cfg.git.conflictRecipes` to trivial conflicts it recognises.

**Conflict → abort + STOP.** On an unresolved conflict the CLI aborts the merge
and lists the files: report, and do **not** enter the test gate — never run the
gate on a half-merged tree. A conflict you cannot resolve mechanically → escape
hatch (step 5).

In `in-place` mode integration is **skipped** (no remote, no PR): the step prints
that and the run goes straight on to step 3.

### 3. Test gate — commands from the config, delegate the port, always tear down

The test commands come **only** from `cfg.tests.levels.<name>.cmd`; this skill
contains no default runner. For each automated scenario pick its level by the
manifest row's category / glob against `cfg.tests.levels` (`category`, `glob`),
and remap an unknown level through the nearest configured one — never guess a
runner. Then:

1. If `cfg.verify.build` is set, run `cli exec verify.build` first so the
   artifact under test is current.
2. A level whose `needsHarness` is true runs **after `harness.up`** when
   `cfg.harness.enabled`; with `harness.enabled` false every level command runs
   **directly** and neither `harness.up` nor `harness.down` is run.
3. Obtain the harness and its port from the configured `harness.up` (it allocates
   on first run and reuses on re-up — add no port code). Read the derived port
   from the JSON file `cfg.harness.stateFile` under the key `cfg.harness.portKey`
   — **never hardcode a port**.

Wrap the whole run so teardown ALWAYS happens (red test, abort, or a partial
start):

```sh
cleanup() { cli exec harness.down || true; }
trap cleanup EXIT
cli exec harness.up                    # allocates + records harness.stateFile
# read the port from harness.stateFile (key harness.portKey), then per level:
cli exec tests.levels.<name>.cmd       # needsHarness levels; others run without the harness
```

`harness.down` must be safe against a partially-created harness. A refusal printed
by `harness.up` (resource limits, a peer harness running) is shown verbatim and
stops the step — free the peer with its own teardown rather than overriding it.
If `cfg.verify.test` is set, run `cli exec verify.test` once after every selected
level is green.

### 4. Red-test fix loop — OWNED by ship-it (apply cannot fix a checked task)

`apply` marks `- [ ]` → `- [x]` and never revisits a checked task, so re-invoking
`apply` on a red-but-checked test no-ops. **On a red test, `ship-it` drives the
fix itself** — edit the code or the test, re-run the test gate. Never re-invoke
`apply` on an already-checked task.

Bound the loop by **progress-making cycles**, not a fixed count:

- A cycle that changes the isolation's tree and moves the test-gate result counts.
- A cycle that produces **no change** to the tree → **STOP immediately** and
  escalate (step 5). Do not spin.
- This bound is independent of doubt-review's 3-cycle bound (different semantics).

**No-weakening guardrail (mechanical, enforced every cycle):** before accepting a
change to a test file, apply `assertNoWeakening` to its diff
(`git diff -- <test-file>`). If it reports `ok:false` (added `.only`/`skip`,
deleted assertion, or a strong→permissive matcher swap), **REJECT** the change —
you may not reach green by degrading the test. Fix the code instead.

### 4.4. Deterministic enforcers — cheap, offline, before any model call

Run the enforcers from the isolation root, in the configured order. Each is
already the sole owner of its rule; this step only *invokes* them. For `i` from 0
to `len(cfg.gates.enforcers) - 1`:

```sh
cli exec gates.enforcers.<i>           # {baseRef} is expanded by exec
```

An empty `gates.enforcers` list runs nothing. When `cfg.gates.codeql.enabled` is
true, step 4.4 also runs the **CodeQL baseline-diff check** (static — no analysis
and no CodeQL install needed):
`cli exec gates.codeql.script -- --check-baseline-diff <baseRef>` (`exec`
forwards what follows `--` to the script as extra arguments). It compares the
baseline file `cfg.gates.codeql.baselineFile` with `{baseRef}`'s — `untriaged`
never grows, growth needs a typed reason. A violation here is handled like one in
4.4b's closing check (below), never by the red-test fix loop. The analysis itself
is too slow for 4.4 and runs in step 4.4b.

They sit here, after the test gate and before the review, because they are
deterministic and near-instant: a mechanically-failing tree must never spend a
model call. A non-zero exit routes to the step-4 fix loop; **step 4.5 does not
run**. These do not move into the project's inner-loop quality script — the ship
gate is here.

### 4.4b. CodeQL ratchet — blocks NEW code-scanning alerts, still no model call

Runs between 4.4 and 4.5 **only when `cfg.gates.codeql.enabled` is true**; when it
is false the step does not run, a one-line note is recorded and step 4.5 follows
step 4.4. It analyses a content-addressed snapshot of the tree with the pinned
query packs and compares the results with the committed baseline
`cfg.gates.codeql.baselineFile`. **No model call** is made here.

```sh
cli exec gates.codeql.cmd              # analysis, JSON: exit 0 pass/skipped · 1 new alerts · 2 error
```

1. **Skip.** stderr `CODEQL SKIPPED: <cause>` (no `codeql`, packs neither cached
   nor downloadable) → record the skip in the step report, run the closing check
   (step 6 below; static only) and continue. A machine without CodeQL never blocks
   shipping — the PR's own code-scanning is the backstop.
2. **Prune first.** `staleEntries` in the JSON (fewer current results than
   recorded) → `cli exec gates.codeql.script -- --prune`, then `git add` the
   baseline file so the lowered baseline ships with the change. `--prune` exit 1
   only means new alerts remain — go on to step 3. Show any removed
   `github-dismissed` entry it prints when asking about its replacement.
3. **New alerts, headless.** Write `SHIP_IT_BLOCKED.md` listing each new alert
   (rule, file, line, message) and how to resolve it: resume `ship-it`
   interactively (the entry gate asks resume/abort, then 4.4b asks per alert), or
   re-run the analysis, fix or `--accept` by hand, and delete the report. Exit
   non-zero; no `ask_user`, no 4.5, no `ship-change`.
4. **New alerts, interactive.** `ask_user` per alert (more than 5 → one `batch`,
   one sub-question each): **fix**, **accept with a typed reason**
   (`accepted-risk: …`, `false-positive: …`), and — only for
   `js/path-injection`, `js/command-line-injection` and
   `js/shell-command-constructed-from-input` — the **`operator-authz`** preset, a
   template the answer fills in with the gate that bounds this sink:
   `operator-authz: gate: <symbol> <repo-path>:<line>; <basis>` (≤ 236 chars,
   gate first). A `control-tier: <basis>` variant is allowed only where the
   project's baseline-gate test lists the file as control-tier. No gate bounds
   the sink → it is a finding, not an `operator-authz` accept. The preset is
   never offered for any other rule (the argument does not hold for them).
   Accept with
   `cli exec gates.codeql.script -- --accept <ruleId> <file> <lineHash> --reason "<reason>"`
   then `git add` the baseline file.
   **Accepts before fixes** within one batch of answers: a fix changes the
   snapshot and makes later `--accept` refuse. Then route the fixes to the step-4
   fix loop and re-run 4.4 and 4.4b.
5. **Script error (exit 2).** Interactive: show the error, `ask_user`
   **retry / abort**. Headless: write `SHIP_IT_BLOCKED.md` with the error and stop.
   Never the red-test fix loop.
6. **Closing check — a gate.**
   `cli exec gates.codeql.script -- --check-baseline-diff <baseRef>` (add
   `--no-growth` when headless, so a headless run never grows the baseline).
   Exit 0 → continue to 4.5. Exit 1/2 → interactive: show the violation,
   `ask_user` **revert / abort**; headless: write `SHIP_IT_BLOCKED.md` naming the
   entry. A baseline-diff violation (here or in step 4.4) never enters the
   red-test fix loop.

**Baseline edits go only through `--prune` and `--accept`.** Never edit the
baseline file by hand in this step; seeding and triage are maintenance steps
outside 4.4b.

### 4.5. Local review checkpoint — the semantic half

Runs on **every** invocation, but only after step 4.4b passes, skips or is
disabled (`gates.codeql.enabled` false). There is no triviality escape: no
diff-size, path, or changed-file-count condition skips it. The **only** way to
skip it is `cfg.review.local.enabled: false`: then no reviewer is invoked, and
the step report and the run record (a line in `$RUN/review-skipped.txt`) state
*"local review disabled by config (review.local.enabled: false)"*.

`CLI` below is `cli review-prompt`. Records live in this invocation's run dir,
created once with `RUN=$(cli review-prompt --new-run --change <change>)` →
`$(git rev-parse --git-dir)/ship-it/<change>/<run-id>/` (per isolation, never
committed, `<run-id>` = invocation start timestamp):
`review-r<N>.md` (well-formed reply of round N), `review-r<N>.attempt-<k>.md`
(malformed attempt), `fix-ledger-r<N>.json` (answers `review-r<N>.md`),
`ledger-failures.log` (written by the CLI), `approvals.log` (one line per human
"one more round" answer — written only right after an `ask_user` answer).

1. **Resolve the reviewer.** `cfg.review.local.model` is REQUIRED — a role alias
   or a literal `provider/model`. Unset, or an alias that does not resolve →
   hard fail naming `review.local.model` and how to set it (when the dashboard
   roles tool is available, suggest seeding it from an existing review role).
   There is deliberately **no fallback to the session default model**: that model
   is the author, so falling back turns the gate into self-review.
2. **Derive state, then decide.** Run `CLI --state "$RUN"` → `round`,
   `approvedExtraRounds`, `malformedRetries`, `ledgerFailures`, `maxRounds`. Feed
   exactly those values (plus whether the run is interactive and the last round's
   blocking ids) to `reviewRoundDecision`. Never supply a counter from memory;
   never relabel a round as round 1 of a new budget.
3. **Commit the isolation before each round** (the squash-merge collapses these;
   in `in-place` mode they stay on the current branch), so every reviewed tree
   has a sha. Check `git status --short`, then stage the change's own paths
   explicitly and commit exactly that list with `git commit -- <paths>` (a bare
   `git commit` takes everything in the index), so files already staged before
   this step stay out; unrelated local edits (for example a local editor or
   settings file) stay unstaged and never enter the change. Record the commit as
   the round's sha.
4. **The reviewer is isolated — pick the path, never review inline.**
   - **Subagent path** — when the `Agent` tool exists AND the packaged
     `CodeReviewer` type resolves: generate the prompt (**never hand-write it**) —
     round 1 `CLI --change <change> --round 1`; round N ≥ 2 (a verification
     round) `CLI --change <change> --round N --prior "$RUN/review-r<N-1>.md" --ledger "$RUN/fix-ledger-r<N-1>.json" --since <round N-1 sha>`
     — and pass its stdout to an `Agent` call with `model` = `cfg.review.local.model`
     and `subagent_type: "CodeReviewer"` **verbatim**: no added framing, summary
     or claim about the fixes; keep its header line. The packaged definition
     disables context inheritance; no other agent type may be used here.
   - **Subprocess path** — when there is no subagent tool, OR the `CodeReviewer`
     type is unresolved (the `Agent` call rejects it as unknown): run
     `cli review --subprocess --change <change> --round <N> [--prior … --since … --ledger …] --run "$RUN"`.
     It generates the same prompt itself, resolves a role alias to a concrete
     model (an alias is never passed on), starts one `pi` process with no session
     context and a read-only tool allowlist in the isolation root, enforces
     `cfg.review.local.timeoutMs`, fails the round if the working tree or HEAD
     changed during the run, and records the reply itself. Exit codes: **0**
     well-formed `VERDICT: pass` · **1** well-formed `VERDICT: block` (reply on
     stdout, recorded as `review-r<N>.md`) · **2** usage / config / model error,
     nothing spawned (halt, naming `review.local.model`) · **3** timeout
     (checkpoint failure) · **4** reviewer fault (checkpoint failure) · **5**
     malformed (recorded as `.attempt-<k>.md`, see step 7). Only 0 is a pass.

   The review is **performed by a spawned subagent or subprocess**, never by
   this orchestrator in its own context, and never by the remote PR-gate
   service's CLI — that is `ship-change`'s later, different gate
   (`review.remote.engine`). The generated prompt carries the rubric from
   `review.local.rubricPath`, the diff range `git diff {baseRef}...HEAD`
   (three-dot, so the step-2.5 integration is not attributed to this change),
   every intent artifact present (`proposal.md`, `tasks.md`, `design.md`, delta
   specs, `test-plan.md`), and the defect-class sweep. Known limitation: a
   verification round carries each prior `B` finding up to its first *unindented*
   paragraph (indented continuations are kept) — the price of keeping the prior
   reply bounded; the prompt asks the reviewer to indent continuations.
5. **Bound the call** by `cfg.review.local.timeoutMs`. A timeout is neither a
   pass nor a blocking finding — it is a checkpoint failure.
6. **Parse the reply** (subagent path: with `parseReviewReply`; the subprocess
   CLI already did). Well-formed → save it as `$RUN/review-r<N>.md`. Malformed
   (empty, no or duplicate `BLOCKING_COUNT`/`VERDICT` line, or
   self-contradictory) → save it as `$RUN/review-r<N>.attempt-<k>.md`; it is
   never a pass and never a round. **Retry once**: re-invoke the same round; a
   second malformed reply halts like a timeout. A missing sweep table or a
   missing `## Spec conformance` block (`hasConformanceBlock` false) is noted in
   the round record and the step-4.5 report, not a failure; a block reading
   `none` is present, not a gap. This is a prose rule — no code path writes the
   gap.
7. **Route findings**: only `issue(blocking)` (`B<n>` ids) re-enters the fix
   loop. Everything else is reported and shipped.
8. **Fix protocol, per `B` id** (the `review-code` fix protocol): reproducing
   test first (or a ≥20-char reason no automated test can observe it) →
   smallest fix → sibling sweep of the same pattern across the change → re-read
   the fix hunk against the finding's defect class. After each review fix,
   **re-run the test gate (step 3) and the step-4.4 enforcers** before anything
   else; a failure re-enters the fix loop first.
9. **Write and validate the ledger** before a verification round:
    `$RUN/fix-ledger-r<N>.json`, one entry per `B` id — `{ id, test: {path} |
    {untestable}, siblings: {searched, sites}, fixedIn }`, no status field, no
    verdict language. Then
    `CLI --validate-ledger --prior "$RUN/review-r<N>.md" --ledger "$RUN/fix-ledger-r<N>.json"`.
    Non-zero → complete the listed entries (each failure is recorded; the third
    for a round routes as unsatisfiable). An entry the fix loop cannot complete
    → unsatisfiable. No verification round while validation fails.
10. **Bound the loop** with `reviewRoundDecision`. The base cap is
    `cfg.review.local.maxRounds` rounds (default two, never more than two) —
    review, fix, re-review. This is a hard numeric cap, NOT step 4's
    no-progress rule, because a reviewer can emit a fresh finding every round
    and each fix changes the tree, so a no-progress bound would never fire.
    - `review` → next round (step 3).
    - `proceed` → step 6.
    - `ask` (interactive, cap reached) → one `ask_user` select naming the
      remaining `B` ids: **one more verification round** / **hand back to
      planning**. *One more* → append one line to `$RUN/approvals.log` and record
      the answer in the round file, then run exactly one verification round.
      *Hand back* → escape hatch. If the `ask_user` call fails, treat the run as
      headless and take the escape hatch.
    - `escape` → the boundary-reverse (step-5) escape hatch.
11. `assertNoWeakening` still governs every test edit a review fix makes. A
    finding that can only be satisfied by weakening a test is **unsatisfiable** →
    escape hatch (step 5), naming both the finding and the guardrail. The
    guardrail is never relaxed to reach green.

Every `escape` decision carries a `reason`; write it into `SHIP_IT_BLOCKED.md`
together with the run dir path.

### 5. Boundary-reverse escape hatch

The isolation boundary is **not one-way**. Trigger the reverse path when ANY of:

- `apply` reports a design issue (NL prose — implementation reveals the design is
  wrong), OR
- the step-1.5 dependency gate reports `status: blocked`, OR
- the step-4 fix bound is exhausted (a no-progress cycle), OR
- the step-4.5 review checkpoint decides `escape` (including a human choosing
  *hand back* at the cap, an unresolvable reviewer model, a timeout or a second
  malformed reply), OR
- a **headless** step-4.4b stop (new CodeQL alerts, a script error, or a
  baseline-diff violation).

Then, **do NOT headlessly rewrite `proposal.md`/`design.md`**:

1. Leave the isolation intact (worktree, change branch or current-branch
   changes — no revert).
2. Write `<cfg.openspec.changesDir>/<change>/SHIP_IT_BLOCKED.md` naming the
   failing scenario / design gap and what was tried.
3. Exit non-zero.
4. Surface via the dashboard when it is reachable (otherwise the non-zero exit
   and the report file alone carry it) so a human re-enters `plan-proposal` /
   `doubt-driven-review` on the base branch.

### 6. Drive ship-change INLINE, with manifest-aware defer + teardown ordering

Once every automated scenario is green (test-gate-verified), ship. Execute
`ship-change`'s procedure **inline** (not as a black-box subagent) so you keep
step-level control for the teardown ordering below.

**Defer rule (`deferDecision`, manifest-aware):** decide and close the deferred
tasks with `cli manifest defer --write --tasks <tasks.md> --test-plan <test-plan.md>`
(exit 0 = all leftovers deferrable and now ticked, 1 = stop, 2 = error; on 1 and 2
nothing was written). Never tick them by hand.
- `test-plan.md` exists → a leftover `- [ ]` is deferrable only if it maps to a
  `manual-only` manifest row (inline `(test-plan: manual-only)` or a
  `(test-plan #<id>)` reference resolved against the manifest). Any other leftover
  = real work = **STOP** (return to step 2, or the escape hatch).
- `test-plan.md` absent (legacy change) → `ship-change`'s current keyword defer
  (`cfg.defer.legacyKeywords`) applies unchanged.

**Archive+sync gate before the destructive steps (load-bearing):** do **not** let
`ship-change` merge the PR, delete the branch, or remove the worktree while the
proposal is not archived and specs are not synced. `ship-change` step 8.5 is that
hard gate — driving `ship-change` inline, hold at step 8.5 until the change is
archived (source dir moved under `cfg.openspec.archiveDir`, move committed) and
specs synced. Failed/skipped archive → STOP (return to step 2 or the escape
hatch), never proceed to steps 9/10.

**Teardown-before-removal ordering (load-bearing):** when `harness.enabled`, the
harness MUST be torn down (`harness.down`, already wired via the step-3 trap and
repeated by `isolate finish`) **before** `ship-change` step 10 removes the
worktree. A leaked container makes the worktree "busy" and stalls removal. Run
the harness teardown, then let `ship-change` archive → commit → PR → CI → remote
review (per `review.remote.engine`) → (archive+sync gate) → merge → clean up the
isolation. In `in-place` mode `ship-change` skips integration, push, PR, CI and
remote review: it verifies, archives and makes one archive commit (see
`references/in-place.md`).

**CI watching is fail-fast** (`ship-change` step 6): never block on a CI
watch-mode command until every job ends. Poll in short bounded calls; the moment
any check reports `fail`, diagnose it while the remaining jobs keep running, and
batch the round's failures into one push.

## Situation brief for `ask_user`

Every `ask_user` call this skill makes MUST carry a self-contained situation
brief in its `message` — at least 240 characters (`interactive.minBriefChars`,
default 240; shorter and the dashboard server generates a brief with its fast
model instead). The answer may be given from the global question stack by
someone who has not seen this chat. State, in 2–4 lines:

1. **Task** — what change/step is in progress.
2. **Why asking** — what was found or blocked that needs a human.
3. **Per-option outcome** — what each option leads to (skip for free-text inputs).

A bare question ("Resume or hand back?") is never enough. See change:
`add-pending-question-stack`.

## Guardrails

- **Config first, through the resolver** — step 1 runs `config --json` before any
  other command; exit 3 stops naming `setup-openspec-pipeline`; an untrusted
  `commandsHash` runs nothing (headless: `SHIP_IT_BLOCKED.md`). Config commands
  run only as `exec <configKey>`; no command is read from the file by hand.
- **Idempotent on filesystem reality** — checkbox `- [x]` is never proof; the
  test file must exist and pass in the test gate.
- **ship-it owns the fix loop** — never re-invoke `apply` on a checked task.
- **Never weaken a test to reach green** — `assertNoWeakening` rejects it.
- **Enforcers (4.4) before the reviewer (4.5)** — never spend a model call on a
  mechanically-failing tree.
- **CodeQL (4.4b) gates 4.5 when enabled** — 4.5 runs only after 4.4b passes,
  skips or is disabled; 4.4b never makes a model call, never edits the baseline
  file except through `--prune` / `--accept`, never routes a baseline-diff
  violation or a script error to the red-test fix loop, and a headless run never
  grows the baseline (`--no-growth`).
- **The review is unconditional** — no triviality escape; only
  `review.local.enabled: false` skips it (named in the report and run record).
  `review.local.model` is required; never fall back to the session default model
  (that is self-review). It is never run inline and never via the remote
  PR-gate CLI.
- **Two review rounds, hard cap** — review, fix, re-review (`review.local.maxRounds`,
  never above two). Not a no-progress bound: a model always makes "progress".
  Only a human approval at the cap (interactive `ask_user`, recorded in
  `approvals.log`) adds a round — exactly **+1 round per human approval**. The
  orchestrator **never renews its own budget**: no self-reset, no "fresh
  two-round budget", no relabelled round. Headless runs and hand-backs take the
  boundary-reverse (step-5) escape hatch.
- **The reviewer prompt is generated** — `review-prompt` output, passed verbatim
  to the reviewer (`subagent_type: "CodeReviewer"` or the subprocess CLI); never
  hand-written, never carrying the author's conclusions.
- **A `SHIP_IT_BLOCKED.md` at entry stops the run** — headless exits non-zero;
  interactive asks resume/abort.
- **Integrate `{baseRef}` before the test gate (step 2.5)** — the strong gate
  validates the integrated tree `T1`; merge the remote ref, never rebase.
  Conflict → abort + STOP, never enter the gate on a half-merged tree.
  `in-place` mode skips integration.
- **Never merge / delete branch / remove worktree while the proposal is not archived and synced** — hold at `ship-change` step 8.5 (archive+sync gate) until it passes; failed archive → STOP.
- **Always tear the harness down** (trap/finally, when `harness.enabled`),
  **before** worktree removal.
- **Never hardcode a port** — read it from `harness.stateFile`.
- **Never headlessly rewrite planning artifacts** — use the escape hatch.
- **Never a package runner, never a shell-pasted config string** — the package
  CLI by path, config commands through `exec`.
- **Drive ship-change inline** — do not spawn it as a subagent (you need its step
  boundaries for teardown ordering).

## Composed skills

`openspec-apply-change` · `setup-openspec-pipeline` (when the config is missing) ·
the configured `harness.up` / `harness.down` ·
`review-code` (its rubric is what the step-4.5 reviewer applies) ·
`ship-change` (driven inline, manifest-aware defer). Handoff back to
`plan-proposal` via `SHIP_IT_BLOCKED.md`.
