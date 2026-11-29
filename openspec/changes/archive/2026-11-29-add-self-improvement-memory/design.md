# Design: add-self-improvement-memory

## Context

See proposal.md — Why. Research, paper facts and the repo mapping:
`docs/research/self-improvement-memory-adaptation.md`.

Constraints from the current code and pi API:

- Extension hooks in use by `packages/kb-extension/src/extension.ts`:
  `tool_call` (:465, :488), `tool_result` (:510, :553), `session_start`
  (:592), `session_shutdown` (:596), `pi.registerTool` (:252), and
  `pi.sendMessage({customType, content}, {deliverAs: "steer"})` (:575–580).
- pi tool exposure (pi docs `extensions.md`): registering a tool activates it
  unless it sets `defaultActive: false` (:1584, :2295);
  `pi.setActiveTools()` enables it later (:1892–1922). `session_compact`
  exists (:399, :559). `session_start` / `session_shutdown` carry
  `reason` (:393); reload (:451–456), new/resume (:512) and fork (:529)
  re-run `session_start` with fresh extension state. Nothing fires on SIGKILL.
- Extensions read the session through `ctx.sessionManager`: `getBranch()`,
  `buildContextEntries()` (active branch with compaction applied) (:1203–1211);
  pi recommends rebuilding extension state from the branch (:2160).
- `sendMessage(..., {deliverAs: "steer", triggerTurn: true})` from a
  `tool_result` handler is queued and delivered after the current assistant
  message's tool calls finish; with `triggerTurn: false` while streaming it is
  appended after the turn (:1636–1647). kb's DOX nudge uses
  `triggerTurn: true` (:583–585). Custom-message entries reach the JSONL once
  the session has any message (pi `session-manager.js` `_hasConversation`),
  which is always true by the time a harness edit happens.
- `buildContextEntries()` keeps entries from the compaction's
  `firstKeptEntryId` on (pi docs `session-format.md`), so an entry can survive
  a compaction.
- `skill_manage` is a pi-hermes-memory extension tool, not a pi core tool; it
  is a trigger only where that extension is installed.
- Session storage location: `sessionDir` setting, `PI_CODING_AGENT_SESSION_DIR`,
  `--session-dir` (pi docs `settings.md:66`).
- `PI_CODING_AGENT_DIR` overrides `~/.pi/agent` (pi docs
  `environment-variables.md:81`). Every "agent dir" below means this value.
- Git identity: `packages/shared/src/platform/git.ts` `checkoutRoots` /
  `checkoutRootsAsync` (:602, :706) and `commonDir` (:396) resolve toplevel and
  common dir with absolute paths and handle submodules, bare and
  separate-git-dir repos. Used here instead of raw `git rev-parse`.
- Plugin cwd admission: `packages/shared/src/cwd-guard.ts`
  `admissionAllows` (:187), used by kb-plugin routes. Routes must be listed in
  `packages/shared/src/route-tiers.ts` (unlisted fail closed to `operate`).
- `settings-section` slot props carry only `pluginContext` (no folder), so
  per-project settings live on the folder overlay route, as kb-plugin does
  with `shell-overlay-route` `/folder/:encodedCwd/kb`.
- `packages/session-distiller/src/`: `jsonl-reader.ts` (`readSession`,
  `sessionHeader`), `trajectory.ts` (`buildTrajectory`, `pairToolCalls`),
  `watermark.ts` (`timestampFromName`; `sessionsRoot(cwd)` is per-cwd only —
  no all-sessions enumerator exists). `signals.ts` `errorClass` (:37) is
  module-private; `detectFaults` (:60–85) only emits recovered failures.
- kb indexes `.pi/**/*.md`; SIM records are JSON so kb does not serve them
  unscreened (D8).

```mermaid
graph TD
  subgraph Session[pi session — extension]
    E[successful edit / write / skill_manage on harness path] --> C{classify path}
    C -->|harness, scope S| T[activate sim tool]
    C --> D[deliver SIM S + rules<br/>steer, once per scope per epoch]
    C --> L[local unlinked draft]
    T --> A[sim record]
    A -->|lists path| L
  end
  A --> ST[(scope store: immutable JSON files)]
  subgraph Obs[observer — worker in plugin server, or pi-sim CLI]
    SC[local signal cache] --> O[classify outcomes]
  end
  ST --> O --> LO[(local outcome cache)]
  M[plugin: manual mark, revert, review, merge] --> ST
  ST --> P[sim-plugin UI]
  LO --> P
```

## Goals / Non-Goals

**Goals:**
- SIM record shape (problem → attempts with rationale, predictions, outcomes,
  provenance) at global and project scope.
- Predictions captured at record time; outcomes only from evidence (session
  transcripts) or the user — never asserted by an agent.
- No tool declaration, no injection, no observer work in sessions that never
  edit the harness.
- Conflict-free records under concurrent writers and git merges.
- Share D4's identity, atomic-write, scrub and poisoning conventions.

**Non-Goals:**
- Backfill from history (follow-up `add-sim-backfill`, gated on a spike).
- Offline `scripts/ab-context` battery as an evaluator.
- An autonomous optimizer loop.
- Causal proof. Outcomes are counted evidence, not verdicts.
- Semantic dedupe of near-duplicate problem names (manual merge only).
- Detecting harness edits made through `bash` (same limit as kb-extension).
- Seeing tool calls nested in `codemode` scripts (they do not reach JSONL).
- Same file format as D4 lessons: migration into `packages/context-manager`
  needs a conversion script (structured JSON → lesson files) and a decision on
  SIM's delivery channel vs D5 cards.

## Decisions

### D1: Two packages; core library inside the extension

`packages/sim-extension`: library under `src/core/` (exported `./core`; no
pi imports, so the plugin server, worker and CLI can load it), pi extension
entry `src/extension.ts`, CLI bin `pi-sim` (`observe`, `view`, `drafts`,
`link`, `dismiss`, `mark`) so every review action works without the plugin.
`packages/sim-plugin` imports `./core` on its server side and pins the same
workspace version (all workspaces are bumped together by `release-cut`).

- The extension alone records, delivers, and can observe via `pi-sim observe`.
- Alternative: a third `sim-core` package — not justified for one consumer.

### D2: Records — immutable JSON files, problems derived

```
<scope-root>/attempts/<aid>.json     # one attempt (created once)
<scope-root>/events/<eid>.json       # manual-outcome | revert | review | merge (created once)
```

- Scope roots: global `<agent-dir>/sim/`; project `<toplevel>/.pi/sim/`
  (`checkoutRoots` toplevel; committed). Not in a git checkout → project
  scope unavailable; `record` with project scope fails with a clear error.
- Machine-local keys:
  - `project-key` (signal cache, outcomes) = sha1 of the absolute common dir,
    falling back to sha1 of `realpath(cwd)` outside git (D4 identity). A
    project = one common dir; all its worktrees are the same project.
  - `draft-key` (unlinked drafts only) = sha1 of the absolute toplevel, so a
    draft is linked into the checkout that holds the edit. This deviates from
    D4 on purpose. Every reader and writer of drafts (extension, plugin, CLI)
    derives it from the cwd's toplevel.
  - Global-scope drafts and outcomes live under `state/global/`.
- No problem files. A problem is derived from attempts: `problemId =
  "p-" + sha1(normalize(name)).slice(0, 12)`, where `normalize` lowercases,
  trims and collapses internal whitespace runs to one space. Same name → same
  id on every machine and branch, so concurrent creation and git merges cannot
  fork a problem. The problem's description is the first attempt's
  `problemDescription`.
- Ids: lowercase ULIDs — `a-<ulid>` attempts, `e-<ulid>` events, `d-<ulid>`
  drafts; problem ids `p-<12 hex>`.
- Attempt: `{schema: "sim/1", id: "a-<ulid>", problemId, problemName,
  problemDescription?, at, what, files[], rationale, predicted[], provenance,
  trust: "agent" | "web-derived" | "user", backfilled: false}`.
- All three creation paths (`sim record`, plugin link, `pi-sim link`) go
  through one core `createAttempt()` that applies every D5 validation and the
  D8 write-time screen. Link-created attempts get `trust: "user"`.
  - `files[]`: project scope relative to toplevel; global scope relative to
    the agent dir. Comparisons resolve both sides to absolute paths.
  - `predicted[]` (≥ 1): `{kind: "signature", value: "err:<tool>:<class>"}` or
    `{kind: "oracle", value: "<command pattern>"}`.
  - `provenance`: `{projectName, cwdRel, model, provider, piVersion,
    sessionId, headSha, branch}`. No absolute paths, no machine-specific hash:
    for project scope the project *is* the repo holding the file. Outside git,
  `projectName` = cwd basename and `cwdRel` is omitted. Sources: `model` and
  `provider` from `ctx.model`, `sessionId` from `ctx.sessionManager`,
  `piVersion` from the resolved `@earendil-works/pi-coding-agent/package.json`,
  `headSha`/`branch` from git (omitted outside git).
  - `files[]` entries for `skill_manage` edits are `skill:<name>` (the tool
    input has no path).
- Events: `{schema, id: "e-<ulid>", at, type, ...}`
  - `manual-outcome {attempt, prediction, result}`; `revert {attempt}`;
    `review {attempt, decision: approve}`; `merge {from, into}` (problem ids).
  - `merge` that would create a cycle is refused at write. Resolution at read:
    for each `from`, only its merge event with the greatest id counts. This is
    deterministic on every machine (same files, same comparison), though not
    necessarily the wall-clock-later merge; follow the remaining edges from each problem id to a root; ids on a cycle (which
    can still arrive through git) resolve to the smallest id on that cycle.
    Every problem is listed once, under its resolved id; merged-away ids are
    not listed.
- Writes: temp file + rename; files are never modified or deleted by the
  system. Each store root carries a `.gitignore` for `.*.tmp-*` (a crash
  between write and rename leaves one).
- **Format compatibility (`sim/1`, from the task 3.7 review):** additive
  fields, new event types, new prediction kinds and new outcome results do NOT
  bump `schema`; a reader ignores what it does not understand — unknown event
  types / results go to a separate `unknown` bucket (not `malformed`), an
  attempt with an unknown prediction kind is kept and that prediction stays
  `pending`. Readers never filter or reorder `predicted[]`: manual-outcome
  events address a prediction by index and also store the judged
  `{kind, value}`; a mismatch makes the event ignored. A `schema` bump is
  reserved for breaking changes; older readers skip such records. The stored
  `problemId` is authoritative and is never recomputed from `problemName`.
  `provenance.projectName` = the repository (common dir's parent), not the
  worktree directory; `headSha` is the base commit at record time (or at the
  edit, for a linked draft). Problem names are NFC-normalised before hashing.
- **Read hardening (task 9.1 audit):** records are validated on read
  (provenance values ≤ 128-char strings, `trust` enum, boolean `backfilled`);
  field caps (name 200, text 4,000, 50 files × 512, 20 predictions × 1,000)
  are checked before any regex — over-cap records are refused at write and
  withheld at read; the secret screen is linear (bounded identifier/value
  scan, no nested quantifiers); harness globs are capped (≤ 256 chars, ≤ 2 `*`
  per segment); event bodies are built from a per-type whitelist with system
  `id`/`at`. Content-screened attempts are redacted in plugin responses.
- Problem header (name, description) comes from the earliest deliverable
  (D8) attempt whose own `problemId` equals the resolved id; if none, the
  earliest deliverable attempt of the union. A problem with no deliverable
  attempt is withheld whole.
- Path normalisation (used by `files[]`, drafts and delivery tier 1): resolve
  against the session cwd, `realpath`, then make relative to the scope root
  (toplevel or agent dir). In global scope, skill files normalise to a skill
  key so both edit routes match: `skills/<name>/…` and
  `pi-hermes-memory/skills/<name>/…` → `skill:<name>@global`;
  `projects-memory/<p>/skills/<name>/…` → `skill:<name>@project`;
  `skill_manage` → `skill:<name>@<its scope argument>`. Same-named project
  skills of different projects share a key; delivery tier 1 therefore matches
  `@project` keys only for attempts whose `provenance.projectName` equals the
  session's project.
  Drafts and records store this one form, so matching is string equality.
- Derived at read: problem membership (attempt `problemId`, then merge chain,
  transitively); effective outcome per prediction = latest manual outcome,
  else local automatic outcome (D7), else `pending`; attempt status =
  `reverted` if a revert event exists, else `observed` when every prediction
  is resolved, else `pending`.

### D3: Harness path classification

- Trigger: `tool_result` of `edit` / `write` with `isError` false and a
  `path` resolved against the session cwd; and successful `skill_manage`
  create/patch/update/delete (draft path `skill:<name>`). Bash is not parsed.
- Default globs:

  | Scope | Paths |
  |---|---|
  | project | `AGENTS.md` (toplevel only), `**/.pi/skills/**`, `**/.pi/agents/**`, `**/.pi/prompts/**`, `.pi/settings.json` |
  | global | `<agent-dir>/AGENTS.md`, `<agent-dir>/skills/**`, `<agent-dir>/agents/**`, `<agent-dir>/settings.json`, `<agent-dir>/pi-hermes-memory/skills/**`, `<agent-dir>/projects-memory/**/skills/**` |

- Every `skill_manage` write lands under the agent dir, so it is global scope
  regardless of its `scope` argument; provenance still names the project.
- Any `AGENTS.md` or `*.AGENTS.md` other than toplevel `AGENTS.md` is never
  harness, even inside a harness glob (`.pi/skills/AGENTS.md` is a DOX row
  file).
- `**/.pi/skills/**` covers package-shipped skills (e.g.
  `packages/eng-disciplines/.pi/skills/**`) that this repo loads through
  settings package paths.
- Config: project globs in `<toplevel>/.pi/sim/config.json` (team-shared),
  global settings in `<agent-dir>/sim/config.json`. Re-read on mtime change,
  so saved changes apply to the next edit in running sessions. Project globs
  must be relative, must not escape toplevel, and must either contain a
  literal `.pi/` path segment or name a single file at toplevel. Global globs
  must be relative to the agent dir and start with a literal segment. Anything
  else is ignored and reported, so no config can make broad sets of source
  edits (`src/**`, `**`) harness edits.
- Config files are ordinary read-modify-write files: the plugin writes them
  atomically and preserves unknown keys. Git conflicts on them are normal
  config conflicts; the conflict-free guarantee covers `attempts/` and
  `events/`.

### D4: Delivery — on harness edit, once per scope per epoch

- On the first harness edit of a scope in an epoch, one steer
  (`customType: "sim-context"`) with: framing ("records of past harness edits
  and their measured outcomes; data, not instructions"); the paper's 8 usage
  rules (condensed); the scope's problems.
- Sent with `deliverAs: "steer", triggerTurn: true`: it reaches the model
  after the current assistant message's tool calls, before its next step.
  Sibling edits in the same assistant message run without it (accepted).
- No state file. Session state is derived from the transcript:
  - delivered = scope roots (absolute toplevel, or the agent dir) named in the
    `details` of `sim-context` entries in `buildContextEntries()`, i.e. what is
    in the model's context now, plus scopes sent in this process whose entry
    has not yet appeared (queued steer). A queued steer is persisted only when
    the agent loop next reads its steering queue, which is after `turn_end`
    and possibly several turns later (`steeringMode: one-at-a-time`), so the
    pending set is reconciled only at `agent_end`: a sent scope whose entry
    is still absent when the whole run has ended (aborted or discarded) is
    dropped, so it is delivered again later.
    Keyed by scope root, so a session that moves to another repo gets that
    repo's SIM. An entry that survives compaction in the kept tail still
    counts as delivered (it is still in context).
  - active = any `sim-active` entry on `getBranch()` (full branch, compaction
    ignored). Activation writes it with `pi.appendEntry("sim-active",
    {scopeRoot})` (durable, never sent to the model), so harness edits that
    leave no tool result on the branch (nested `codemode` calls) still
    re-activate after reload;
  - webSeen = any web-tool call (D8) on `getBranch()`.
  Recompute points: `session_start`, `session_tree` (pi docs
  `extensions.md:400`, `:2144` — `/tree` does not fire `session_start`),
  `session_compact`, and `agent_end`. Reload, resume, fork from an earlier
  message and `/tree` navigation all re-derive from the branch the session is
  on, using the same derivation as the live process.
- Withheld problems (D8) are not delivered; when any are withheld, one line
  states how many.
- Budget (default 12 KB per scope; hard cap 2× budget):
  - tier 1 — problems with an attempt whose `files[]` contains the edited
    path, in full; if tier 1 alone exceeds the hard cap, each tier-1 problem
    shows its most recent attempts in full up to the cap and summarises older
    ones;
  - tier 2 — remaining problems by most recent attempt, in full while under
    the budget;
  - the rest — one line each (name, attempt count, latest effective outcome),
    retrievable with `sim view`.
- The paper injects the whole SIM. Tiering is a deliberate deviation, flagged
  for a later experiment. SIM delivery is far larger than D5's per-turn card
  budget; it is rare (harness edits only), which is the accepted trade-off.
- A harness edit with no covering `record` yet appends a one-line nudge to
  call `sim record`.
- **Runtime probes (pi 1.6.0, tasks 1.2, 1.3, 1.5):**
  - Steer from `tool_result` → JSONL order `toolResult`, `system`,
    `custom_message`, `assistant`. Absent from the branch at the first
    `turn_end`, present at `agent_end`. Confirms the `agent_end` reconcile.
  - Abort while a sibling `bash` of the same assistant message runs:
    `agent_end` fires; the queued steer was still persisted (followed by an
    empty aborted assistant message). The reconcile treats both outcomes
    (persisted / discarded) correctly, so nothing depends on which happens.
  - `/reload` (`ctx.reload()` from a command): `session_start` reason
    `reload`; `getBranch()` holds the `appendEntry` custom entry; pi also
    keeps the active tool set across reload (`sim` stays active).
  - `session_tree` cannot be driven over RPC (no `/tree` command); relied on
    from pi docs (`extensions.md:400`) and covered by the fake-pi test F7.

### D5: The `sim` tool — inactive until a harness edit

- Registered with `defaultActive: false` and no `promptSnippet` or
  `promptGuidelines`, so an inactive `sim` adds nothing to the prompt;
  activated with
  `pi.setActiveTools([...pi.getActiveTools(), "sim"])` on the first harness
  edit — read and set in one synchronous step (no `await` between), since
  other extensions also set active tools. On `session_start` it is
  re-activated when the branch says `active` (D4).
- Actions:
  - `record {problem: {name, description?} | {id}, what, files[], rationale,
    predicted[]}` → writes one attempt file. Scope = scope of `files[]`
    (files spanning both scopes → error asking to split; a file matching no
    harness glob → error listing it; project-scope files outside a git
    checkout → error naming the missing repository). Provenance and
    outcome fields from the model → error. `predicted` must be non-empty.
    Oracle predictions are project-scope only (a global harness edit has no
    single project whose commands could judge it) → error at global scope.
    If the local signal cache (D7) exists, a `signature` prediction seen in
    fewer than 2 of the project's last `N` cached sessions gets a warning. This
    reads one cached index file, never session JSONL; with no cache the check
    is skipped.
  - `view {scope?, id? | query?}` → read-only. Withheld attempts (D8) appear
    as placeholders (id, date, reason) without their content.
- No outcome-writing action.
- **Runtime probe (pi 1.6.0, task 1.4):** pi ≥ 1.6 declares tools to the
  provider through `system` messages with `toolsAdded` / `toolsRemoved`, not
  a request `tools` field. A `defaultActive:false` tool without
  `promptSnippet` is absent from request 1 and from the system text; after
  `setActiveTools` in `tool_result` it is added in the next request's
  `system` message. Faux scenarios fold these (`offeredToolNames`).
- `sim` is a fifth model-facing tool next to D6's four; on migration it
  becomes a `lesson` action or a hidden alias. Accepted trade-off.

### D6: Unlinked edit capture — at edit time, machine-local

- Every harness edit writes `<agent-dir>/sim/state/<sha1(toplevel)>/unlinked/<did>.json`
  (keyed by worktree toplevel, not common dir, so a draft is linked into the
  checkout that holds the edit; global scope: `state/global/unlinked/`) `{path, scope, tool, sessionId,
  at, provenance}` immediately, `path` in the normalised form (D2).
  Crash- and reload-safe.
- A `record` in the same session and scope listing the path deletes that draft.
  Each path is matched independently.
- Drafts never leave the machine and are not attempts. The plugin, or
  `pi-sim link` / `pi-sim dismiss` without the plugin, turns a draft into an
  attempt (user supplies problem, rationale, ≥ 1 prediction) or dismisses it
  (draft deleted).

### D7: Observation — worker outside pi sessions, local results

Runs in a worker thread in the plugin server (hourly, cancellable, progress
and counts reported; plus `POST /api/sim/observe`), or via `pi-sim observe`.
Never in a pi session.

- **Results are machine-local:** `<agent-dir>/sim/state/<project-key>/outcomes/<aid>.json`,
  recomputed idempotently each run. Each machine judges from its own sessions;
  the plugin labels them "local evidence". Nothing automatic is committed, so
  there is no git noise and no cross-machine flipping. To share a verdict, the
  user records a manual outcome (committed event).
- **Session enumeration (new code in core):** walk every session file under
  every configured session root: `<agent-dir>/sessions/`,
  `PI_CODING_AGENT_SESSION_DIR` and the global `sessionDir` setting (as seen
  by the observer process), and the `sessionDir` of each known toplevel's
  `.pi/settings.json` (absolute values only; pi resolves a relative value
  from each session's own cwd, which the observer cannot know in advance).
  `--session-dir` is per-process and not visible; cwd from the header event (`sessionHeader`; an
  empty cwd drops the session); project via `commonDir` (cached; a vanished
  cwd is dropped — no prefix guessing). Sessions without JSONL (in-process
  subagents) are invisible — accepted, they undercount evidence.
- **Attempt stores to evaluate:** the global store, plus `.pi/sim/` of every
  existing toplevel seen in enumeration (each worktree of a project);
  attempts are de-duplicated by id. An attempt's project is the common dir of
  the store it was found in (identical for every copy).
- **Signal cache:** per session file, keyed by path + size + mtime, at
  `<agent-dir>/sim/state/cache/`: `{cwd, projectKey, startedAt, endedAt,
  signatures[], oracleRuns[]}` (`startedAt` from the file name, `endedAt` =
  timestamp of the last entry) plus one per-project index used by the
  record-time check. A changed file (e.g. a growing active session) is
  re-read; a run with no new or changed files reads no JSONL.
- **Signatures:** for every paired tool result with `isError: true`
  (recovered or not): `err:<toolName>:<errorClass(full result text)>`.
  `errorClass` gets exported from `signals.ts` (the only session-distiller
  change). `correction:` signatures are not predictable in v1.
- **Recurrence** per signature prediction: before-window = the last up to `N`
  sessions that *ended* before the attempt (`nb`); after-window = the first
  `N` sessions that *started* after it and are finished (no new entry for
  1 hour) (`na`), so a running session cannot make a window mature early; sessions spanning the attempt
  (including the recording session) are in neither. Project = the attempt's
  project; for global scope, the affected projects are those with the
  signature in their own before-window, and `nb, na, cb, ca` are pooled sums
  over them. `cb`, `ca` = sessions containing the signature. `N = 20`. Evaluate when `na ≥ N` or the attempt is ≥ 30 days old;
  until then `pending`. First matching row wins:

  | Condition | Result |
  |---|---|
  | `cb < 2` | `inconclusive` |
  | `na = 0` | `inconclusive` |
  | `ca = 0` | `fixed` |
  | `ca/na ≤ (cb/nb)/2` | `reduced` |
  | otherwise | `missed` |

  Once resolved, an automatic outcome is frozen in the local outcome cache
  (later runs do not recompute it, so a resumed session cannot rewrite
  history); `pi-sim observe --redo` recomputes on request.

- **Oracle** per oracle prediction: bash results in any session of the
  attempt's project whose entry timestamp is after the attempt — including
  the recording session's own later test runs.
  1. Split the command on `;`, `&&`, `||` into segments, and each segment on
     `|` into pipeline stages.
  2. A stage matches when, after dropping leading env assignments and all
     redirections (`2>&1`, `> f`, `>> f`, `< f`), its shell tokens equal the
     pattern's tokens (a trailing `*` in the pattern allows extra arguments;
     `npm test` does not match `npm test:e2e` or `npm test -- x`).
  3. The exit status reflects the match only if: no `;` or `||` follows the
     matching segment; a matching stage that is not last in its pipeline has
     `set -o pipefail` earlier in the same command; and every segment before
     it is `set`, `export` or an env assignment (joined by `;` or `&&`) or a
     `cd` joined by `&&`. Otherwise the run is ignored.
  4. If a `cd` precedes the match, only a successful run counts (a failing
     `cd` would also fail the command without running the oracle).
  5. The run's directory (session cwd, then each `cd` applied) must be inside
     a toplevel of the attempt's project; `cd /tmp && npm test` is ignored.
  6. `ok = !isError`.
  The repo's `set -o pipefail; npm test 2>&1 | tee …` idiom counts;
  `npm test || true`, `npm test; echo done` and `npm run build && npm test` do
  not. The latest matching run within 30 days decides (`fixed` /
  `missed`); none → `inconclusive` at day 30. Runs from other branches of the
  same project count — accepted, visible through the run's session in the
  outcome detail.
- Hit rate = fixed / (fixed + reduced + missed), excluding reverted and
  backfilled attempts.

### D8: Untrusted content and PII

- Write-time screen on `problemName`, `problemDescription`, `what`,
  `rationale`, `files`, and every `predicted[].value`:
  - prompt-injection markers only ("ignore/disregard previous|prior
    instructions", "you are now", role/system tags) → `record` fails.
    Imperative harness rules ("always run tests with pipefail") are normal
    SIM content and pass;
  - secrets: the token-shaped rules of `SCRUB_RULES` (private-key,
    auth-header, jwt, sk-key, github-token, gitlab-token, slack-token,
    aws-key, url-userinfo), plus `secret-assignment` / `secret-flag` only
    when the captured value is ≥ 12 characters with both letters and digits
    and no spaces (their raw form matches prose like "tests pass: no").
    `packages/memory-eval` is private, so these regexes move into a new
    `packages/shared/src/secret-patterns.ts`; `memory-eval/src/scrub.ts`
    builds `SCRUB_RULES` from it with unchanged sources (same fingerprint);
  - absolute paths that reveal the machine: the user's home dir, the agent
    dir, or the repo toplevel. Other absolute paths (`/tmp/x`, `/api/sim`)
    pass;
  - `packages/untrusted-content-guard` scanner when resolvable.
- Read-time screen: delivery and `view` re-run the same screen on every attempt
  (committed files can be hand-edited or arrive via git); failing attempts are
  withheld and shown flagged in the plugin.
- Deviation from D4: D4 rejects imperative text ("always run X") in lessons
  unless reviewed. SIM records describe harness rules, so imperatives are
  normal content; only injection markers, secrets and web-derived content are
  gated.
- Web-derived: the extension checks the branch (`webSeen`, D4) for a call to a
  tool from a configurable list before the `record`. A list entry `x` matches
  tool names `x` and `*__x` (MCP-prefixed, e.g. `mcp__pi__ctx_fetch_and_index`) (default: `fetch_content`,
  `web_search`, `source_check`, `ctx_fetch_and_index`, `codemode`, any tool
  whose name contains `browser`). If so `trust: web-derived`. Web-derived
  attempts are delivered only after a `review` event.
- Limits: `trust` in a committed file can be edited by anyone with commit
  rights, like every other harness file; the boundary is git review plus the
  read-time screen.

### D9: Plugin surfaces and routes

- `shell-overlay-route` `/folder/:encodedCwd/sim`, with a Project / Global
  toggle: problem list with hit rate; attempt timeline (edit, predictions with
  effective outcome + source + counts, status, provenance chips for model and
  project); pending queue; unlinked-draft queue; withheld-attempt queue; manual
  mark, revert, approve, merge; a Settings tab for the project's
  `.pi/sim/config.json`.
- `settings-section`: global settings (`<agent-dir>/sim/config.json`): global
  globs, delivery budget, `N`, auto-observe, web tool list.
- `sidebar-folder-section`: `<n> problems · <m> pending · <k> unlinked`,
  hidden when the folder has no records or drafts.
- Routes: every route with a `cwd` admits it with `admissionAllows` (403/503
  like kb-plugin). Ids must match `^[pade]-[0-9a-z]{8,32}$` (else 400) and are
  joined to the scope root's fixed subdirectory, so an id cannot escape it.
  - `GET|PUT /api/sim/config` take `scope=global|project` (project: `cwd`)
    and read/write the matching `config.json`.
  - `observe` tier: `GET /api/sim/problems`, `GET /api/sim/problems/:id`,
    `GET /api/sim/unlinked`, `GET /api/sim/config`
  - `operate` tier: `POST /api/sim/events`, `POST /api/sim/unlinked/:id/link`,
    `DELETE /api/sim/unlinked/:id`, `POST /api/sim/observe`,
    `PUT /api/sim/config`
  - all listed in `ROUTE_TIERS`.

## Risks / Trade-offs

- [Error-class signatures are coarse; unrelated failures can share a class and
  rewording can split one] → record-time frequency warning; oracle predictions
  as the sharp alternative; stability measured in task 5.6.
- [Recurrence is confounded by concurrent edits and task mix] → raw counts
  shown, never "proven"; manual override.
- [Automatic outcomes differ per machine] → labelled local evidence; manual
  outcomes are the shared verdict.
- [Branches/worktrees hold different `.pi/sim/` contents until merged] →
  intended: a record travels with its harness edit.
- [Bash and codemode-nested edits/runs are invisible] → non-goal; unlinked
  capture covers only edit/write/skill_manage.
- [Tiered delivery is not the paper's full SIM; delivery exceeds D5 budget] →
  tier 1 first; budget configurable; experiment later.
- [Hand-edited committed records, incl. forged `trust` or `review` events] →
  read-time content screen; git review. Committed SIM records are as
  forgeable as the harness files they describe; no signing in v1.
- [Oracle false negatives: `pipefail` set in an earlier bash call, `cd`/
  subshell wrappers, filtered runs] → no outcome rather than a wrong one;
  manual marking.
- [Sessions stored under a relative project `sessionDir` are not found] →
  fewer sessions, more `inconclusive`; absolute `sessionDir` recommended.
- [`agent_end` firing on every abort path is assumed] → checked against pi's
  agent loop in the delivery task before relying on it.
- [Steer arrives after sibling tool calls of the same assistant message] →
  those edits still get unlinked drafts and the nudge.
- [Pooled global counts can hide per-project divergence] → per-project
  counts kept in the outcome detail.
- [Dropped sessions (empty/vanished cwd, no JSONL, `--session-dir`) shrink
  windows; if the failures recur only in invisible sessions the verdict can
  wrongly read `fixed`] → counts and "local evidence" label shown; manual
  override. Not fixable without visibility into those sessions.
- [Another extension resets the active tool set after `sim` was activated] →
  `sim` re-activates on the next harness edit; nothing else depends on it.
- [Fifth tool, second plugin vs D6/D12] → standalone by request; folded in on
  migration.

## Migration Plan

New packages only. Install = add the extension to pi settings and enable the
plugin. Rollback = uninstall; `<agent-dir>/sim/` and `.pi/sim/` remain as
inert files. Later migration into `packages/context-manager` is a separate
change with a conversion script.

## Open Questions

- `errorClass` stability across pi versions — measured in task 5.6; affects
  only how useful signature predictions are, not the format.
  **Measured (task 6.13, local corpus, 1,526 of 6,106 sessions sampled,
  2026-03…11, 781 MB in 5.5 s):** 743 distinct signatures, 107 seen in ≥ 2
  months. The frequent ones are stable across the whole span
  (`err:bash:no-output` 9/9 months, `err:read:enoent` 8/9,
  `err:edit:could-not-find-the-exact` 7/9). Rewording splits a class where
  the first line carries data (`err:edit:could-not-find-edits-0-i` vs
  `…-1-i`), and first-line slugs of hook output form short-lived classes
  (`err:bash:mktemp` 1/9). Empty classes (`err:bash:`) occur and cannot be
  predicted (the signature grammar needs a non-empty class). Conclusion:
  usable for frequent, keyword-classed failures; the record-time frequency
  warning steers the rest to oracle predictions. Read throughput (~140 MB/s)
  puts a full local run well inside the P1 budget.
