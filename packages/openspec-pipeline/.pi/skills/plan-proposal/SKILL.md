---
name: plan-proposal
description: 'Base-branch planning orchestrator for an OpenSpec change: artifacts → doubt-driven-review → scenario-design → fold of automated scenarios into tasks.md, then STOPS at the isolation boundary (per the pipeline config). Main session only; never a subagent. Triggers: "plan this change", "draft the proposal and plan", "scaffold + review + fold", "prep a change for building".'
metadata:
  version: "2.0"
  scope: package
---

# plan-proposal

Orchestrates the **planning phase** of an OpenSpec change on the configured base
branch (`git.baseBranch`; the current branch when `isolation.mode` is
`in-place`). Composes existing skills — it does **not** reimplement them. Twin of
`ship-it`, which owns the implementation phase. The two split at the
**isolation boundary** (D5 of the pipeline design), which is also the
**interactive/headless line**. Every project setting comes from the resolved
pipeline config (step 0); nothing here is hard-wired to one repository.

```mermaid
flowchart LR
  subgraph Planning ["PLANNING — base branch, human present"]
    A["new/ff/continue"] --> B["doubt-review"]
    B --> C["scenario-design + category-fold + manifest"]
    C --> D["plan-proposal (this skill)"]
  end
  D -->|"boundary: commit, then the mode's next step (reported)"| E["ship-it"]
  subgraph Implementation ["IMPLEMENTATION — isolation per mode"]
    E
  end
```

`CLI` below is `node "<skill directory>/../../../dist/cli.js"` (the skill
directory is `<package>/.pi/skills/plan-proposal`; the path pins the installed
package version and works from any session). It is never run through a package
runner.

## Hard constraint — main session only (never a subagent)

`plan-proposal` MUST run in the main interactive session. It invokes
`doubt-driven-review` (which spawns a fresh-context reviewer, and a second
cross-model reviewer — automatically when a `@propose-review-N` role resolves or
`review.planModels[]` lists a model, offered interactively only when neither
does; nested subagent spawn is blocked) and `scenario-design` (whose
proposal/design-stage HARD gate calls `ask_user`). Both need a live main session.

**Guard:** if you detect you are running inside a subagent context (nested
reviewer spawn would be blocked), **STOP** and surface: *"plan-proposal must run
in the main session — doubt-review and the scenario-design gate cannot run
nested. Re-invoke from the main session on the base branch."* Do not degrade the
doubt-review to a self-questioning fallback.

## Questions without `ask_user` — chat fallback, then STOP

Every planning question in this skill (mockup adoption, the doubt-review
cross-model offer, the seams confirmation, a spec-gap answer, the in-place
continue prompt) goes through `ask_user`. When the `ask_user` tool is
**unavailable**, print the question in the chat — with its options and the
situation brief below — and **STOP** until the user replies. Never proceed on an
assumed or defaulted answer, never pick "the likely option". This applies to
mockup adoption and to every doubt-review decision alike.

## Preconditions

- On the base branch `git.baseBranch` from the resolved config (planning happens
  there and the isolation boundary is cut from the planning commit). In
  `in-place` mode the current branch is the base: record its name, do not switch.
- `openspec` CLI available; resolve the change name from `--change <name>`, the
  conversation, or `openspec list --json` (ask if ambiguous).
- Announce: *"Planning change: `<change>` (override with `/plan-proposal <other>`)."*

## Procedure

### 0. Resolve the pipeline config — first step, before anything else

Run `CLI config --json` as the very first command and use **only** that resolved
object for the base branch (`git.baseBranch`), the isolation mode
(`isolation.mode`, `isolation.worktreeDir`, `isolation.worktreePrefix`,
`git.branchTemplate`), the test levels (`tests.levels`), the review models
(`review.planModels`), the mockup settings (`mockups.*`), the documentation settings (`docs.*`) and the scan command
(`gates.specCollateral`). Never read `.pi/openspec-pipeline.json` directly — no
`cat`, no `jq`, no file read of it.

- **Exit 3** (no config file, or an invalid key) → STOP. Name the failing key, or
  — for a missing file — tell the user to run the `setup-openspec-pipeline`
  skill. Create no artifact.
- **Exit 0** → once, run `CLI trust --check`. A non-zero exit means the config's
  executable values are not trusted on this machine. No config-derived command
  runs before the check passes.
  - **Interactive** runs: on exit 4 run `CLI trust --request` (it asks the human
    to approve the exact commands being trusted) and continue only on exit 0.
    Any other exit code, or a killed / timed-out command → STOP and tell the user
    to run `CLI trust --grant` in a terminal (a human-only step), then re-invoke.
  - **Headless** runs never call `CLI trust --request`: STOP and tell the user to
    run `CLI trust --grant` in a terminal, then re-invoke.
- Every command taken from config runs as `CLI exec <configKey>` (for example
  `CLI exec gates.specCollateral --change <change>`); never paste a config string
  into a shell yourself.

Once the change name is known, `CLI config --json --change <change>` returns the
same object with `{change}` expanded; step 4 uses it for the boundary report.

### 1. Ensure planning artifacts exist

Bring the change to a drafted state using the existing generated skills — do not
hand-roll the directory:

- No change dir yet → `openspec-new-change` (or `-ff` for the fast path).
- Partial artifacts → `openspec-continue-change`.

State in the drafting request: **"plan-proposal is driving this change"**. The
project's `rules.tasks` rule (in its OpenSpec config, when it has one) sees it
and skips its "Run plan-proposal now?" confirm (no re-entry). `rules.proposal`
may still offer pending mockups while `proposal.md` is written — that is
expected; Step 1b only re-offers rows not declined.

Artifacts live at `<openspec.changesDir>/<change>/` (`openspec/changes/<change>/`
unless configured otherwise): `proposal.md`, `design.md` (when the change
warrants one), `specs/**/spec.md`, `tasks.md`.

**Cite code claims in `design.md`.** Instruct the author to cite the path (and
`:line` when the statement is line-specific) for every statement in `design.md`
about existing code behaviour — e.g. `packages/server/src/pi-core-checker.ts:42`.
Not gated: a citation makes a wrong-file or "does not exist" claim cheap to spot
before review.

### 1b. Adopt pending mockups (idempotent backstop)

**Runs only when `mockups.enabled` is true** in the resolved config. Otherwise
ask nothing, move nothing, run no mockup command, and leave this step out of the
report.

Backstop for direct entry, `-continue` on an existing proposal, re-runs, and
`SHIP_IT_BLOCKED` hand-backs. Runs after the artifacts exist, **before**
doubt-review, so reviewers and `scenario-design` see the mockup at its final path.

1. Collect every row of the mockup index (`mockups.indexFile`) whose Purpose cell
   ends with `Pending change: <intent>`, minus rows that also carry `See change:`
   (owned by a change — never offered), minus rows already declined in this
   session (including a decline in the `rules.proposal` multiselect during
   Step 1).
2. None left → ask nothing, change nothing, go to Step 2.
3. Otherwise ONE `ask_user` multiselect offering every remaining row (chat
   fallback + STOP when `ask_user` is unavailable); the user matches, you do not
   judge similarity. Unchosen rows count as declined.
   **Live-component mocks** (entry dir with `mock.tsx`) follow their
   `decision.json`: run `CLI exec mockups.cli -- adoptable` and offer its
   `options` in order with their labels (entry, intent, status) — accepted first
   `(accepted)`, open / malformed `(open)` — and never offer its `skipped`
   (rejected) entries; report them, and every `warnings` line (malformed decision
   files). With only rejected live mocks pending, ask nothing and move nothing.
4. Adopt each chosen entry with the mechanics of the `explore-mockup-adoption`
   requirement (canonical, same as `rules.proposal`): the File cell must resolve
   to an entry directly under the mockup root (else skip + report); `mkdir -p
   <changeDir>/mockups`; refuse if `<changeDir>/mockups/<entry>` already exists;
   `git mv` (tracked) / `mv` (untracked), never copy — a live mock dir moves as
   ONE unit via `CLI exec mockups.cli -- move <mockup root>/<entry> <changeDir>`,
   untracked `decision.json` included, and a source dir left behind is a failed
   move; only after a successful move — recompute outward relative links, remove
   the row, add `Mockup: <mockup root>/<entry> (in this change)` under What
   Changes in `proposal.md`. A failed move keeps its row.

An edited `proposal.md` is "modified in this session" → Step 2 reviews it.

### 1c. Frontend-impact gate (mockup start or question — never silent)

Runs after Step 1b and **before** doubt-review, on every change, whatever
`mockups.enabled` says (detection is always cheap; only the mockup action needs
`mockups.enabled`).

1. **Detect.** The change is *frontend-affecting* when ANY of these holds: the
   proposal's Impact / What Changes, `design.md`, `tasks.md` or a spec delta
   names client/UI code (a `client/` source dir, `*.tsx`/`*.css`, a UI plugin
   package, Tailwind/theme tokens), or a requirement/scenario describes
   something a user sees or clicks (a view, dialog, control, layout, shortcut,
   empty/error state). Judge from the artifacts, not from keywords alone; a
   server-only change that merely emits a new field is not frontend-affecting
   unless a UI consumes it in this change.
2. **Not frontend-affecting** → one-line note in the report ("Frontend impact:
   none"), go to Step 2.
3. **Frontend-affecting and the change already owns a mockup** (`<changeDir>/mockups/`
   exists, or `proposal.md` has a `Mockup:` line) → note it, go to Step 2.
4. **Frontend-affecting, no mockup** → ONE `ask_user` select (situation brief
   required; chat fallback + STOP when `ask_user` is unavailable):
   - **Start a mockup now** — load the project's mockup-loop skill (the
     project's own adapter when one is installed, else `frontend-mockup-loop`),
     produce the mock, adopt it into `<changeDir>/mockups/` with Step 1b's
     mechanics, and add the `Mockup: … (in this change)` line to `proposal.md`.
     Needs `mockups.enabled`; when it is false, offer only the other two options
     and say why.
   - **Mockup exists elsewhere** — the user names it; adopt via Step 1b's
     mechanics.
   - **Skip — no visual design needed** — record `Mockup: skipped — <reason>`
     under What Changes in `proposal.md` so reviewers see the decision.
   A decline is never inferred; an unanswered question blocks the step.
5. The mock (or the recorded skip) is part of ARTIFACT/CONTRACT for Step 2.

### 2. Doubt-review proposal.md + design.md (trigger: drafted or modified)

Whenever `proposal.md` or `design.md` is created or changed in this session,
invoke `doubt-driven-review` on the changed artifact:

- Pass **ARTIFACT + CONTRACT only** — never the CLAIM, never your reasoning.
  - ARTIFACT = the proposal/design prose (decompose if large per doubt-review).
  - CONTRACT = the requirements/constraints the artifact must satisfy (the specs
    deltas, the non-goals, the invariants it asserts).
- **Run the spec-collateral scan before each doubt-review cycle** (the artifact
  changes between cycles): `CLI exec gates.specCollateral --change <change>`.
  When `gates.specCollateral` is unset, skip the scan with a one-line note.
  Append its output to the CONTRACT under the heading **"Candidate conflicting
  requirements (advisory scan) — check each"**. The candidates are facts about
  the corpus, not the CLAIM. If the scan cannot run or exits non-zero, report
  the failure and proceed with the cycle without candidates — the scan never
  blocks planning.
- **Reviewer prompt hygiene** — the reviewer verifies claims against the
  repository, writes `unverified` for any claim it cannot check instead of
  asserting it, and reports every listed candidate the artifact contradicts.
  A contradicted candidate is resolved by a MODIFIED/REMOVED delta or an
  artifact correction; "unaffected" is reserved for a verified false positive.
- **Cross-model review** — pick the second reviewer in this order and never ask
  while one resolves: (1) a `@propose-review-N` role that probes clean → run it
  automatically; (2) else the literal `provider/model` entries of
  `review.planModels[]` → run them automatically; (3) else a single reviewer, and
  only then surface the interactive cross-model offer (chat fallback + STOP when
  `ask_user` is unavailable).
- **Reconcile every finding** against the artifact text using doubt-review's
  precedence (contract-misread → actionable → trade-off → noise). When a finding
  is valid + actionable, **PAUSE**: the artifact is corrected before proceeding.

Do not fold scenarios until the doubt cycle reaches a stop condition (trivial
findings, 3 cycles, or explicit "ship it").

### 3. scenario-design → category-routed fold into tasks.md (MANDATORY — never skip)

**`scenario-design` is a required step, not an option.** A change never reaches
the isolation boundary without a `test-plan.md` manifest and its automated rows
folded into `tasks.md`. Do **not** hand-author test tasks, infer scenarios from
the proposal, or skip straight to the commit — always drive the tasks from the
`scenario-design` output. Smoke-test-only `tasks.md` is a planning failure.

Run `scenario-design` for the change (proposal/design stage → HARD gate; it may
`ask_user` and STOP on a spec gap — that is expected, answer and continue). It
writes `<changeDir>/test-plan.md` — the **manifest**, carrying a
`level` + `disposition` (`automated` | `manual-only`) per scenario row. If
`test-plan.md` does not exist after this step, `scenario-design` did not run —
re-invoke it before folding.

**Seams under test (conditional, once per change).** When `design.md` has a
`## Seams under test` section, then after `scenario-design` returns and before
folding, ask ONE `ask_user` (this skill's own step — `scenario-design`'s gap gate
is not used: it collects spec gaps and has no seam concept) that presents the
listed seams for confirmation. Infer each row's seam from its observable (the
manifest has no seam column). List every `automated` row whose observable is
reachable through no listed seam — a module-internal function, say — in the same
question and ask: add a seam, or retarget the scenario. Such a row is not folded
until answered. This is one confirmation per change, never per test. Each folded
test task then names its seam in plain prose. Without a `## Seams under test`
section this sub-step does not run and planning proceeds as before.

Then **fold** each row into `tasks.md`:

- **`automated` rows** → one vanilla `- [ ]` task each, placed in the `## N.`
  group **owning the behaviour it verifies**: the group implementing the
  requirement/scenario the row cites, else the group implementing the confirmed
  seam its observable is reached through. Only a row that spans several groups
  goes in a final integration group; never create a trailing group of tests that
  belong to earlier groups. Route each to its level **from the resolved config,
  never from a fixed table**: read `tests.levels` and pick the entry whose
  `category` is the row's manifest category (`L1` unit, `L2` smoke, `L3` e2e,
  `electron`, `ci`; the aliases `unit` / `smoke` / `e2e` map to `L1` / `L2` /
  `L3`). The task names a file path matching that level's `glob`.

  **Remap rule.** When no configured level has the row's category, use the
  **nearest configured level** (the same category family first, then the
  closest lower test level) and state the remap in the task text — e.g.
  "remapped L3 → unit: no L3 level configured". Never invent a level, never name
  a path outside the chosen level's `glob`; when `tests.levels` is empty, STOP
  and ask for a configured level.

  Before tasking new infra, scan for an existing test of that type to extend.
  Each folded test task MUST carry:
  1. a **harness-exemplar pointer** — the nearest existing spec/test of that
     category: an existing file matching the level's `glob`, to copy harness glue
     from. Bare "author X" tasks are forbidden — `ship-it` resolves the exemplar
     path into the task context it hands `apply`. **When no file matches the
     level's glob, omit the exemplar: the task carries the scenario Triple only.**
  2. the scenario **Triple** (`input · trigger · observable`) as plain text.
  3. a manifest reference as ordinary prose — either `(test-plan #<id>)` or an
     inline `(test-plan: automated)` — so `ship-it`/`ship-change` can map it back.

- **`manual-only` rows** → a plain manual task tagged `(test-plan: manual-only)`;
  **no test is folded**. `ship-change` defers these post-merge (its manifest-aware
  defer rule).

**Post-fold re-scan (before Step 4):** folded tasks can introduce identifiers
the doubt cycles never saw, so run `CLI exec gates.specCollateral --change
<change>` once more after the fold (skipped with the same note when unset) and
report every candidate not seen in the doubt-review cycles. A real conflict among
them returns planning to Step 2; a contradicted candidate is resolved by a delta
or an artifact correction — "unaffected" only for a verified false positive.

**Fold-completeness gate (before Step 4):** every `automated` row in
`test-plan.md` MUST map to exactly one folded test task in `tasks.md`, and every
`manual-only` row MUST map to one tagged manual task. Verify the count matches
the manifest — if any scenario row has no corresponding task, the fold is
incomplete; finish it before committing. Do not proceed to the boundary with an
unfolded manifest.

**Documentation gate (before Step 4; only when `docs.enabled`):** when the change
adds or alters user-visible behaviour, `proposal.md` carries a `Docs: <path under
docs.path>` line (or `Docs: none - <reason>`) and `tasks.md` holds a task per listed
page updating it in this same change. Missing → add it before the boundary. With
`docs.enabled` false, ask nothing and skip.

**Project-rules gate (before Step 4):** when the project's OpenSpec config
`rules.proposal` / `rules.tasks` require specific tasks or proposal sections
(for example a documentation-update task), verify each is present in the
artifacts; a missing one is added (or its explicit "none — <reason>" recorded)
before the boundary. Rules are read from `openspec instructions`, never from a
hard-coded list here.

**Parser-safety (load-bearing):** `tasks.md` MUST stay vanilla checkbox format.
No custom token, no bracketed tag, no non-standard syntax on a task line — only
`- [ ] <text>` where the manifest reference is ordinary prose. `openspec list
--json` and the generated `apply` skill parse this file; a stray token could
break them. Verify `openspec list --json` reports the `totalTasks` the plain
checkboxes imply after folding. A plain `Blocked by:` line under a group heading
is not a task line: preserve it when present (permitted, not added by this skill).

### 4. Commit planning artifacts + stop at the isolation boundary

**Precondition:** `test-plan.md` exists and the fold-completeness gate passed.
Never commit without the manifest — a missing `test-plan.md` means Step 3 was
skipped; go back and run `scenario-design`.

Commit `proposal.md`, `design.md`, `specs/**`, `tasks.md`, and `test-plan.md` on
the base branch `git.baseBranch` (in `in-place` mode, the current branch) — plus
`dependencies.yaml` when the change has one (the isolated checkout and
`ship-it`'s dependency gate read it), plus the change's `mockups/**` whenever it
exists (adopted or written there directly), and, when mockups were adopted, the
adoption's root-side edits (the mockup index `mockups.indexFile` — for example
`mockups/AGENTS.md` — and the renamed-away sources), so the checkout `ship-it`
builds in carries the mockup.

#### 4.1. Push the planning commit (`worktree` and `branch` modes)

Skip in `in-place` mode (no squash merge). Otherwise the planning commit MUST be
on the remote before the isolation is cut. If it is only local, the change
branch's squash merge holds just the archived copy, records no deletion, and the
next pull brings the open `<openspec.changesDir>/<change>/` back.

```bash
git fetch -q -- <git.remote> <git.baseBranch>
# other unpushed commits that touch more than planning files (HEAD~1 skips this run's commit)
git log --oneline <git.baseRef>..HEAD~1 -- . ':(exclude)<openspec.changesDir>'
git push -- <git.remote> <git.baseBranch>
```

- The `git log` prints anything → the push would publish those commits too:
  `ask_user` (push all / stop) before pushing.
- Push rejected as non-fast-forward → `git merge --no-edit <git.baseRef>`, push
  again. Merge refused or conflicted → `git merge --abort` if one started, STOP.
- Any other rejection (protected branch, no access) → **STOP** and report that
  the planning commit must reach `<git.baseRef>` before `ship-it`.
  Never force-push.

**`plan-proposal` itself creates no worktree and no branch in any mode.** Then
**STOP at the isolation boundary** — the boundary is whatever `isolation.mode`
says, and the report names that mode's next step:

| `isolation.mode` | Boundary | Report as the next step (never run by this skill) |
|---|---|---|
| `worktree` | the point a worktree is spawned from the planning commit | the dashboard start-work action when a dashboard is reachable (`dashboard.url`), otherwise the plain `git worktree add` command for `isolation.worktreeDir` / `isolation.worktreePrefix` and the expanded `git.branchTemplate`, cut from `git.baseBranch`. Print it and state that plan-proposal **does not run it**; `ship-it` then runs inside that worktree. |
| `branch` | the point `ship-it` would create the change branch | run `ship-it` in **this checkout**; plan-proposal creates no branch and switches nothing. |
| `in-place` | a checkpoint on the current branch | the planning commit is on the current branch; `ask_user` whether to continue into `ship-it` as a **separate invocation**. Nothing further happens without an explicit yes (chat fallback + STOP when `ask_user` is unavailable). |

Report:

> *Planning complete for `<change>`. Artifacts committed to `<base branch>`
> (current branch in-place). Automated scenarios folded to tasks (manifest
> dispositions in `test-plan.md`). **Next:** `<the mode's next step from the
> table>`, then run `ship-it` to build + ship. If a design issue surfaces during
> build, `ship-it` writes `SHIP_IT_BLOCKED.md` and hands back here.*

## Situation brief for `ask_user`

Every `ask_user` call this skill makes MUST carry a self-contained situation
brief in its `message` — at least `interactive.minBriefChars` characters (240 by
default; shorter and the server generates a brief with the `@fast` model
instead). The answer may be given from the global question stack by someone who
has not seen this chat. State, in 2–4 lines:

1. **Task** — what change/step is in progress.
2. **Why asking** — what was found or blocked that needs a human.
3. **Per-option outcome** — what each option leads to (skip for free-text inputs).

A bare question ("Resume or hand back?") is never enough. The same brief goes
into the chat-fallback question when `ask_user` is unavailable. See change:
`add-pending-question-stack`.

## Guardrails

- **Config first** — step 0 (`config --json`, then `trust --check`) precedes every
  other command; settings come only from the resolved object, config commands run
  only as `exec <configKey>`.
- **Main session only** — refuse and surface if nested (see Hard constraint).
- **No `ask_user` → ask in chat and STOP** — never assume an answer.
- **Never create the isolation** — no worktree, no branch, in any mode; report the
  mode's next step.
- **Adopt pending mockups only via `ask_user`** (Step 1b, only when
  `mockups.enabled`) — never move a mockup unasked, never re-offer a row declined
  this session, never copy.
- **Frontend-affecting change → mockup start or `ask_user`** (Step 1c) — never
  proceed to doubt-review with a UI change that has neither a mockup nor a
  recorded skip.
- **Never pass the CLAIM to the reviewer**; ARTIFACT + CONTRACT only.
- **Never fold before reconciling** actionable doubt-review findings.
- **`tasks.md` stays vanilla** — the manifest (`test-plan.md`), not a task tag,
  is the automated-vs-manual source of truth.
- **`scenario-design` is mandatory** — no `test-plan.md`, no commit. Never
  hand-author test tasks or skip scenario design; the manifest is the sole
  source of the folded test tasks.
- **Fold every manifest row** — the boundary is blocked until every `automated`
  and `manual-only` row maps to a task.
- **Levels come from `tests.levels`** — remap stated in the task text; no
  exemplar means Triple only.
- **Never author test/app code here** — folding writes *tasks*; `ship-it` authors
  the tests. This skill plans; it does not implement.
- **Stop at the boundary** — do not continue into implementation.

## Composed skills

`openspec-new-change` / `-ff` / `-continue` · `doubt-driven-review` ·
`scenario-design` (+ its `test-plan.md` manifest) · `setup-openspec-pipeline`
(when the config is missing) · handoff to `ship-it`.
