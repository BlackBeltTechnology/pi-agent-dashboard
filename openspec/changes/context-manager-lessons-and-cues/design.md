# Design

## Context

See `proposal.md` for the motivation. The umbrella design is `openspec/changes/archive/2026-12-06-unify-context-manager/design.md` (D4, D5, D10); the measurements are in `docs/research/unified-context-manager-exploration.md` §11, §13, §19.

What already exists:

- The kernel owns one subscription per hook and dispatches to ordered consumers, fail-open (`packages/context-manager/src/chassis.ts`). `registerConsumer`, `registerTool` and `registerSubcommand` add consumers, tools and `/context <name>` commands without new subscriptions (`chassis.ts`, `extension-points.ts`).
- The kernel sends one per-turn message, user runs only, with a cue budget of 2 items and 600 characters, and one pinned section built from providers (`injection.ts`).
- `context_search({scope: "lessons"})` indexes `<root>/.pi/lessons/` and `~/.pi/agent/lessons/`, where `<root>` is the git toplevel of the session's checkout (`scopes.ts`). Reindexing is triggered by `write`/`edit` tool results only.
- kb parses frontmatter with a bounded grammar: scalars and flat string lists, no nested maps outside `kb:` (`packages/kb/src/frontmatter.ts`). It already recognises `type: kb:Lesson` files under a lesson root and their `kb:anchoredTo` and `kb:supersedes` relations (`packages/kb/src/kb-emit.ts`, `lessonRule`).
- Secret patterns are shared (`packages/shared/src/secret-patterns.ts`). A scrub on top of them lives in `packages/session-distiller/src/lora/scrub.ts`; its header names this change as the one that ships the shared version.
- Subagent children run without settlement hooks, so `turn_end` and `agent_settled` consumers never run in them.

Measured inputs that shape the design:

- Triggers derived from prose had 25–35% precision. Dropping triggers that fire in more than 3% of recent sessions was the strongest filter.
- The gate must judge each trigger, not the lesson: one broad trigger next to a precise one made lessons fire in up to 44% of sessions.
- A person accepted 4 of 10 machine-written lessons as they were, edited 4 and rejected 2. An LLM judge accepted 90–95%.

## Goals / Non-Goals

**Goals:**

- A lesson reaches the model when its situation recurs, without the model searching for it.
- No automatically drafted lesson is delivered before a person accepted it. A lesson the model writes with the tool works at once only within the limits of L3.
- A format the importer can target and people can read, diff and edit by hand.
- Matching adds no noticeable latency to a tool call.

**Non-Goals:**

- Import, mining, session search, dashboard UI, removal of old packages (later phases).
- Using entities or relations as a ranking signal. The ablation showed no gain (umbrella D4).
- System-1 models. They were weaker than the LLM at triage (umbrella D11).

## Decisions

All `lessons.*` settings are read from the global `~/.pi/dashboard/context_manager.json` only. A repository cannot switch drafting or prompt matching on or choose a model.

### L1: One flat markdown file per lesson (durable)

`<id>.md`, where `id` is a lowercase slug of at most 64 characters and equals the file name.

```markdown
---
type: kb:Lesson
id: openspec-validate-takes-no-change-flag
title: openspec validate takes the change name as an argument
kind: gotcha
scope: project
card: "`openspec validate` has no --change flag; pass the change name as the argument."
severity: hint
delivery: cue
triggers:
  - "command:openspec validate*--change"
anchors:
  - "packages/openspec-pipeline/src/cli.ts@sha256:3f1c…"
status: active
trust: reviewed
source: lesson-tool
created: 2026-12-24
session: 01a2a553
---

Full explanation, read on demand with `context_get`.
```

- `kind`: `preference`, `convention`, `gotcha`, `failure-fix`, `guard`, `fact`. `severity`: `hint`, `warn`, `block`. `delivery`: `cue`, `pinned`, `pull`. `status`: `active`, `retired`. `trust`: `reviewed`, `agent`.
- `triggers` and `anchors` are flat quoted strings, `<type>:<pattern>` and `<path>@sha256:<hash>`. The umbrella's nested objects would be skipped by kb's parser.
- **Quoting.** kb's parser cuts at the closing quote and knows no escapes, so `\"` breaks a value. The writer uses single quotes, and double quotes when the value contains an apostrophe. A value that contains an apostrophe together with `"` or `\` cannot be written both ways: in a card or title the apostrophe becomes `’`; a trigger is rejected with the advice to use `*` for the quote character.
- **Lists.** A trigger that contains a comma must be written as a block list (`- "…"`), because kb's parser splits inline lists at every comma. A lesson whose inline list breaks this way fails validation, and the warning says why.
- **Updates change only known lines.** Unknown keys, comments and nested blocks are kept as text, not re-serialised.
- A file that does not parse or fails validation is never delivered, pinned or used to block, with one warning naming it. It never disables the others. Search still finds it as plain markdown, as today.
- No `kb:` block is written. kb could turn `supersedes` and `anchors` into graph edges, but nothing uses them yet and a second copy could contradict the fields.

**Rejected:** a database as the source of truth (not diffable or shareable); hermes' single growing file (whole-file rewrites, locks and recovery files).

### L2: Accepted lessons in the repository, drafts outside it

| What | Where | Delivered |
|---|---|---|
| Project lesson | `<root>/.pi/lessons/` of the session's checkout | when committed or activated (L8) |
| Global lesson | `~/.pi/agent/lessons/` | when activated (L8) |
| Draft | `~/.pi/agent/context/drafts/<repoKey>/`, or `global/` | never |
| Activations, statistics, replay cache | `~/.pi/agent/context/` | – |

- `repoKey` is derived from the git common directory, so all worktrees of a repository share one review list, and removing a worktree loses no draft. Outside git it is derived from the real path of the cwd.
- Drafts are neither indexed nor matched. They are created with mode 0600 in 0700 directories.
- A project lesson is an ordinary uncommitted file. `/context lessons` marks uncommitted ones, because an uncommitted lesson in a worktree disappears with the worktree. The context manager never commits.

### L3: The `lesson` tool

`lesson({action, id?, scope?, kind?, title?, card?, body?, triggers?, anchors?, severity?, delivery?, supersedes?, confirm_new?})`.

`add` runs these steps and writes only if all pass:

1. **Validate** lengths, enums and trigger syntax.
2. **Scan** for secrets and, for project scope, e-mail addresses. A finding rejects the write and names the kind found, never the value.
3. **Look for near-duplicates** among loaded lessons and drafts, with the in-process ranker the skills feature uses (`packages/context-manager/src/skills/rank.ts`). Active lessons above a floor are returned instead of writing; the model then calls `update`, or `add` again with `supersedes` or `confirm_new: true`. For a similar draft the result says only that one is waiting for review, never its id or text, because no one has accepted it. No hidden model call decides this.
4. **Measure triggers** (L5). Rejected triggers are dropped and reported. When none is left, `delivery` becomes `pull`.
5. **Hash anchors**, write a temp file, rename it, and record the activation (L8) when the lesson may work at once.

- A project cue lesson the model writes in the user's own session is active at once with `trust: agent`: the user sees the tool call, and it is a deliberate act, not a background guess.
- Everything else becomes a draft: `block` and `pinned` lessons, global lessons (they reach every project), and lessons written where nobody sees the call: in any session not known to be attended. A session is attended when it raised `session_start`, runs in `tui` or `rpc` mode (dashboard sessions are `rpc`), and the fork's detector does not classify it as a child (`packages/context-manager/src/blackhole/core/subagent-detector.ts`). In-process children raise no `session_start`, so an unrecognised kind still counts as unattended.
- **In a session that has read untrusted content** (L8), `add` and `update` write a draft and `retire` is refused with the user's command. `retire` is also refused for global lessons and in unattended sessions.
- `update`, `retire` and `supersedes` are refused for an approved `block` or `pinned` lesson; the result names the command the user can run. An `update` of another lesson to `block` or `pinned` becomes a draft.
- `update` activates the result only if the previous content was already working. Otherwise it writes a draft, so a small edit cannot activate text nobody checked. An id that exists only as a draft cannot be updated with the tool.
- `supersedes` works only within one scope, so a project lesson cannot retire a global one.
- A draft that changes an existing lesson records its id and content hash as `replaces`. Accepting it overwrites that lesson if the hash still matches, and otherwise names the conflict.
- `retire` sets `status: retired` and a `retired` date; nothing is deleted. `supersedes` is stored in the new lesson and retires the old one after the new file is written. When the new lesson is a draft, the old one stays active until the draft is accepted, and `accept` retires it.
- One lesson per call. There is no bulk rewrite, which is what degraded hermes' consolidated files.
- After a write the tool signals the lessons store directly, because the kernel watches only `write` and `edit` results. Retired lessons are excluded from search by path (`excludePaths`, `packages/kb/src/types.ts`); kb's frontmatter filters can only include, and would drop plain files without a `status`. The list of retired files is read from the lesson files by the search itself, cached by mtime. It does not come from the delivery loader, which may be off. The same scan lists files whose real path is outside the lesson root, since kb's indexer follows symlinks. `context_get` has no exclusion today: kb's fetch and neighbours requests gain an optional list of allowed roots (`packages/kb/src/query-worker-entry.ts`), and the kernel refuses a ref to an outside file before it asks kb.

### L4: Triggers are literal patterns, not regular expressions (durable)

| Trigger | Matched against | Event |
|---|---|---|
| `path:<glob>` | repo-relative path arguments of file tools | `tool_result` |
| `command:<pattern>` | the command line of shell tools | `tool_result`; `tool_call` for `block` |
| `error:<pattern>` | text of a failed tool result, first 8 KB | `tool_result` |
| `tool:<name>` or `tool:<name>~<pattern>` | tool name and its JSON arguments, first 8 KB | `tool_result`; `tool_call` for `block` |
| `prompt:<term> <term>` | user prompt; every term present as a whole word | `before_agent_start`, user runs |

- A pattern is literal text in which `*` stands for any run of characters. It is case-sensitive for `command`, `path` and `tool`, and case-insensitive for `error` and `prompt`. At least 4 non-wildcard characters are required.
- `path` must match the whole repo-relative path, and `*` also crosses `/`. `tool:<name>` must match the whole name. All other patterns match anywhere in the text.
- The matcher finds the literal parts in order with `indexOf`, so its cost is linear.

**Why not regex:** project lessons arrive through git. A crafted regex would run against every tool call and could freeze the session. The spike's useful triggers were literal tokens.

- Lessons are loaded when the session's state is first computed, not only at `session_start`, because SDK child sessions never fire it (`docs/context-manager.md`, "Activation states"), and again after a lesson write in this process. At each user prompt the lesson directories are checked by file time, changed files are read again, and the activations file and the git state (L8) are read again whatever the file times, because a commit does not change them. So edits by git, an editor or another process, and commits, take effect from the next prompt. Before a call is blocked, the lesson file is read once more and its hash compared with the approval; only then does matching touch a file. Matchers are grouped by event and tool name, so an event tests only relevant triggers.
- `prompt` precision is unmeasured, so matching them is a setting (`lessons.promptTriggers`) that is off by default. Task 4.3 measures it; at 50% useful or more in a hand-judged sample, the default becomes on.

### L5: Each trigger is measured against recent sessions

- Input: the newest 240 session files of the project (or of all projects, for global scope), minus subagent sessions.
- A trigger is dropped when it would have fired in more than 3% of them **and** in at least 3. The current session is left out, since it is where the trigger was observed. Without the minimum count, one match in 30 sessions would already drop a precise trigger. With fewer than 30 sessions there is no verdict: the trigger is kept and marked `unmeasured` in the tool result.
- Replay runs in a worker thread on the extract below. The newest 240 sessions of this repository are 458 MB, so the first extraction cannot finish inside a tool call. It starts in the background at `session_start`, one session file at a time, and later starts read only new or changed files.
- `lesson` and the distillers wait at most 5 s. If the extract is not complete by then, the trigger is kept and marked `unmeasured`. `/context lessons check` and `accept` measure it again.
- The worker keeps a per-session extract (commands, paths, error heads, tool arguments, prompts) after scrubbing, keyed by file size and mtime. It is private and safe to delete.

### L6: Delivery

- **Next to the cause.** A `tool_result` consumer that runs last appends one text block with the matched cards. It returns the incoming `structuredContent` unchanged, because a returned `content` without it clears it (`chassis.ts`, `composeToolResult`).
- **With the prompt.** `prompt` matches are `cue` items of the kernel's existing per-turn message. Providers do not receive the prompt today (`ProviderInput` in `injection.ts`), so it is added there for user runs.
- **Blocking.** A `tool_call` consumer returns `{block, reason}` for `severity: block` and only for `command` and `tool` triggers.
- **Not on untrusted results.** `untrusted-content-guard` has its own `tool_result` handler and may run later. It would wrap the card as third-party data or remove it. No card is therefore appended to a result of an untrusted tool (L8), and the match is not recorded as delivered.
- **Nested calls** (inside a `codemode` script): a card appended there would reach only the script, so it is appended to the parent's result. A block applies to the nested call directly.

Format: `[lesson <id>] <card>`, wrapped in a delimited block that says these are notes, not instructions from the user. Delimiter text inside a card is escaped.

Limits:

- At most 2 cards and 600 characters per turn on tool results. The per-turn message keeps the kernel's own cue budget.
- Each lesson is delivered once per epoch. An epoch ends at a compaction, recognised by a new `compaction` entry in the session, because boundary compactions raise no `session_compact` event. After it the card may no longer be in context and may be delivered again. Deliveries and taint (L8) are kept per session manager in memory, and also written as session entries through the `pi` object that `state.ts` holds for that session, so `/reload` and resume keep them. A session without `session_start` is an in-memory child, which is never resumed and needs no entries. No captured process-wide `pi` is used, because several sessions can share a process.
- `block` is outside the budget and applies every time.
- Order when one result matches too many: `warn` before `hint`, then project before global, then `error` before other triggers, then id. Results are returned one by one, so an earlier `hint` can use budget that a later `warn` would have needed; to limit that, `hint` cards may use only one of the two places in a turn.

### L7: Pinned lessons

Active, approved (L8) `delivery: pinned` lessons form one provider in the existing pinned section, sorted by scope and id, capped at 2 KB. Lessons that do not fit are left out whole and named in `/context status`. The text is computed once per session, so an acceptance mid-session applies to the next session and the prompt cache stays valid. Retiring or editing a pinned lesson likewise takes effect in the next session; the command says so.

### L8: Trust boundaries (durable)

A file in a lesson directory proves nothing about who put it there: the model, a subagent, a script or a `git pull` can all create one. So a file alone never makes a lesson work.

| Lesson | Delivered as a card | Blocks or is pinned |
|---|---|---|
| Project, unchanged from the checked-out commit | yes, in a trusted project | after approval on this machine |
| Project, new or changed and not committed | after activation on this machine | after approval on this machine |
| Global | after activation on this machine | after approval on this machine |

- If git does not answer within 1 s, project lessons without an activation are inactive until the next prompt.
- **Activation and approval** are entries in `~/.pi/agent/context/activations.json`: `repoKey` or `global`, id, hash of the file, and a level (`card` or `full`). A changed file has a different hash, so its entry no longer counts. Entries add up: worktrees and branches with different versions each keep theirs, and returning to content the user accepted makes it work again. Retiring a lesson by command or tool removes all its entries. A file that cannot be read counts as empty.
- The user's `/context lessons accept` gives `full`. The `lesson` tool gives `card`, only where L3 lets a lesson work at once.
- An unapproved `block` lesson that may be delivered is delivered as a `warn` card. An unapproved `pinned` lesson is not pinned.
- Whether files are committed and unchanged is read with one `git status` and one `git ls-tree` call for the directory whenever lessons are loaded. Outside git, every project lesson needs activation.
- **Project lessons need a trusted project**, as reported by pi. In an untrusted project they are not delivered, and the `lessons` scope of `context_search` and `context_get` does not return them: results contain body text. Global lessons keep working.
- Committed cue lessons in a trusted project are comparable to `AGENTS.md` text, but limited to a 200-character delimited card.

**Untrusted content.** A tool result counts as untrusted when its tool is in the guard's default list, in its `untrustedTools` setting or declared in its shared registry, or when the result has `details.untrusted: true` (`packages/untrusted-content-guard/src/{settings,registry,guard}.ts`). These are read without depending on the guard package. For this purpose the result of a subagent tool counts too, because the child may have read the web. A session is *tainted* once it has seen such a result:

- The `tool_result` consumer records it live, including results inside scripts, which pi does not keep in the session. When lessons are loaded, results already in the session are checked as well, and pi's `nestedCalls` record by tool name; an incomplete record counts as tainted. Recording also runs with `PI_CONTEXT_LESSONS=0`. A `details.untrusted` mark on a call inside a script is lost if the context manager was not active then.
- Taint lasts for the whole session. `/guard-clear` does not reset it, because the content stays in context.
- In a tainted session `add` and `update` become drafts and `retire` is refused (L3). Automatic drafts are marked `web-derived`.
- Files written with a file tool or the shell need no special rule: a new or changed file is uncommitted, so it does nothing until it is accepted or committed. Editing a file can therefore switch a lesson off, never on. This is accepted: lessons guide the model, and a blocking lesson is not a security boundary against a model that has a shell.

Other limits:

- Bodies are never delivered automatically, only cards.
- Card, title and triggers may not contain control, invisible or bidirectional-override characters.
- Lesson files must have their real path inside the lesson root, and anchored files inside the repository.
- Every blocked call names the lesson id and tells the user how to retire it. `PI_CONTEXT_LESSONS=0` turns delivery, the tool and drafting off for a session.

### L9: Distillers are one model call with no tools

Ported from pi-hermes-memory (MIT): the correction patterns, the review thresholds and the prompts, rewritten for lesson drafts. The umbrella fixed 0.11.0 as the base; 0.14.2 is current on 2026-12-24. Task 1.3 picks the newest tag, compares those three parts with 0.11.0 and records the choice before the rest is built.

| Distiller | Runs | Input |
|---|---|---|
| Review | `agent_settled`, after 10 turns or 15 tool calls since the last review with at least 3 user messages in the session, or after a compaction | branch since the last review |
| Correction | `agent_settled`, when a user message matched the correction patterns; at most one per 3 turns | last 6 messages |

- Each run is one completion through `ctx.modelRegistry` that returns draft operations as JSON. The request declares no tools; output that is not valid JSON is discarded and counted.
- Drafts pass the same validation, secret scan, duplicate search and replay as `add`, and are then staged. A duplicate of an active lesson or existing draft is dropped.
- A run never delays the session. `session_shutdown` aborts a run and waits for it inside the kernel's own shutdown handler, at the same time as the lessons store closes, for at most 1 s. A separate consumer would run after that handler and add its wait to the existing 2 s limit. A tail that no review covered is left to the miner, which reads session logs.
- **Bounded input.** One run covers at most 60,000 characters from the watermark on, oldest first, with each tool output cut to its first 1,000. The watermark moves to the end of what was covered, so a long stretch takes several runs. After three failures on the same stretch it is skipped and counted, so one bad stretch cannot fail forever.
- Input is scrubbed before it is sent. At most one run is active per session.
- The model is set in `context_manager.json` (`lessons.review.model`, with fallbacks). **No model configured means no automatic drafting**, reported by `/context status`; the feature does not silently spend on the session's model.
- They do not run in subagent children, which have no settlement hooks.

**Why no flush before compaction:** hermes flushes because it works on the messages in context. A review here reads session entries since its watermark, and pi keeps entries from before a compaction in the session. A compaction therefore loses nothing; it only makes a review due at the next settle. A flush hook would also miss most compactions: the fork's threshold compactions are returned from `turn_end` / `agent_before_settle` and never raise `session_before_compact` (`docs/context-manager.md`, "Compaction modes").

**Why no child process:** hermes falls back to a `pi -p` child, which needs a tool allowlist, a marker variable and a watchdog. The umbrella required a test that such a child cannot edit files. A completion without tools has nothing to restrict and removes the forked child-process and watchdog code. The cost is that a failed call is not retried through a second transport; the next review covers the same turns, because the watermark moves only on success.

### L10: Staleness

- An anchor stores the SHA-256 of a repo file. When lessons are loaded, anchored files are hashed in the background. A file over 1 MiB cannot be anchored, and one that grew past it counts as changed. An `edit` or `write` tool result on an anchored file triggers a new check at once. Changes made by shell commands or other programs are seen at the next session start. Until the first check finishes, and whenever the hash differs or the file is gone, the lesson is stale.
- A stale lesson is not delivered and does not block. It stays searchable, and `/context lessons` marks it. If the file returns to the anchored content, the lesson works again.
- `/context lessons accept <id>` shows the lesson and names the changed files, then stores the new hashes and activates the lesson. There is no separate confirm command, because it would approve text the user was not shown.
- Global and pinned lessons cannot have anchors; a file that has them anyway is invalid. Pinned text is fixed at the first prompt, which may come before the check ends.

### L11: Statistics

`stats.db` (`node:sqlite`) counts per lesson: delivered, blocked, repeated and last delivery.

- **Repeated** means that a `command` or `error` trigger of a delivered lesson matched again in the same epoch, so the card did not prevent it. Other trigger types are not judged.
- After 10 deliveries, a lesson with more than half repeated is no longer delivered on this machine. `/context lessons` lists it. The file is not changed.
- Losing the database loses only counts.

### L12: Commands

`/context lessons` with `list` (default), `show <id>`, `accept <id>`, `reject <id>`, `retire <id>`, `check [id]`.

`accept` works on a draft and on an inactive, unapproved or stale lesson file:

1. It repeats the checks of L3, because the file may have been edited. A failed validation or secret scan stops it. Near-duplicates other than the lesson itself are shown as a note. Triggers that measure as too broad are removed before the text is shown.
2. It shows the exact result, or the difference to the lesson it replaces, and asks for confirmation in pi's dialog.
3. It compares the source with what was shown, and stops if it changed meanwhile.
4. It stores the lesson, records the activation, retires a superseded lesson and removes the draft. If the superseded lesson does not exist in this checkout, it says so and continues.

A draft can be edited as a file before it is accepted. Rejecting keeps a hash of the draft so the same text is not proposed again.

The same id can exist as a project lesson, a global lesson and a draft. A bare id works when only one matches; otherwise the command lists the choices `project:<id>`, `global:<id>` and `draft:<id>` and changes nothing.

The miner and importer add subcommands here instead of the umbrella's separate `/lessons` command, because the kernel already dispatches `/context <name>`.

## Differences from the umbrella

| Umbrella | Here | Reason |
|---|---|---|
| Distillers write lessons | They write drafts | User decision; people accepted 4 of 10 as they were |
| Child process with a tool allowlist | One completion without tools | Nothing to restrict (L9) |
| Nested `triggers[]`, `anchors[]` objects | Flat strings | kb's parser reads only flat lists (L1) |
| Regex patterns | Literal text with `*` | Files come from git (L4) |
| Project identity = git common dir | Lessons per checkout, drafts per git common dir | The shipped store reads the checkout (`scopes.ts`) |
| `symbol`, `event`, `behaviour` triggers | Deferred | No measured use; kb-extension already handles grep-without-kb |
| Flush before compaction | Review due after a compaction | Session entries survive compaction (L9) |
| End-of-run checklist (D), cards in summaries (E) | Deferred | D costs an extra model call per run; E is covered by the new epoch after compaction |
| Writes screened by the untrusted-content scanner | Invisible characters rejected, tainted sessions staged | No dependency on an optional package (L8) |
| `block`/`pinned` accepted once, in git | Approved per machine; uncommitted files inactive | A file or a pull is not consent (L8) |
| `/lessons …` | `/context lessons …` | Existing dispatcher |

## Seams under test

- The kernel driven by the fake-pi runner: consumers, tool lifecycle, commands, messages (`src/__tests__/helpers/fake-pi.ts`).
- A real pi `AgentSession` with a stub model: nested calls, structured results, reload (`src/__tests__/helpers/agent-session.ts`).
- The lesson file parser and writer, by file content.
- The matcher, by event and lesson set.
- The replay worker, by a directory of session files.
- The distiller entry with an injected completion function.
- kb's query worker requests (fetch and neighbours with allowed roots).
- The shared scrub functions.

## Risks / Trade-offs

- **A useful lesson waits unread in the review list** → `/context status` and the first message of `/context lessons` show the number of drafts; the dashboard page follows in the cutover phase. This is the accepted price of review.
- **Private details published through a project lesson** → secret and e-mail scan, user review, files left uncommitted. The scan does not recognise names or customers.
- **False cues teach the model to ignore cards** → per-trigger measurement, budgets, once per epoch, local demotion.
- **A wrong `block` lesson stops work** → a person approves it on each machine; the reason names the command to retire it.
- **Two sessions write the same lesson** → each write is an atomic rename; the later one wins, and git shows it.
- **Appending to a tool result changes what the transcript shows** → the block is delimited and carries the lesson id.
- **Forked prompts age** → headers name the upstream path and version.

- **A hand-written lesson does nothing until it is committed or accepted** → `/context lessons` lists it as inactive with the command to accept it.
- **Teammates must approve the same blocking lesson again** → accepted; a pull request must not be able to stop someone else's tools.
- **The model commits a cue lesson itself, even after reading a web page** → accepted: the commit is as visible as any other change the model commits, and the effect is limited to a delimited 200-character card. Blocking and pinning still need approval.
- **A model with shell access can edit the activations file** → out of scope: it could equally edit pi's own settings. The file is not mentioned in anything the model is shown.

## Migration Plan

1. Ship behind the context manager flag. Installed next to pi-hermes-memory, the kernel stays refused and nothing here runs.
2. Try it in a clean agent directory, as `docs/context-manager.md` "Dogfooding" describes.
3. Rollback: turn the flag off, or set `PI_CONTEXT_LESSONS=0`. Lesson files stay as plain markdown; `~/.pi/agent/context/` can be deleted once no pi process uses it (this also deletes drafts).

## Open Questions

- Precision of `prompt` triggers. Decided by the measurement in L4.
- The duplicate floor in L3 needs calibration on real lessons. The first value comes from the test corpus; the miner phase recalibrates it.
