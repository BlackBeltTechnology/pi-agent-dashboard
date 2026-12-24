# Design

## Context

- `packages/openspec-pipeline` ships skills, an agent and a CLI. It has no extension today, and `packages/openspec-pipeline/src/__tests__/package-wiring.test.ts:19` pins its manifest.
- pi `tool_call` handlers can reject a call with `{ block: true, reason }`. A handler that throws also blocks. `tool_result` handlers can add to the result.
- Sibling calls in one assistant message are preflighted one after another and then run concurrently.
- The config resolver rejects unknown keys (`packages/openspec-pipeline/src/config.ts:146`). `commandsHash` covers every resolved key except `COMMANDS_HASH_ALLOWLIST` (`config.ts:36`, `config.ts:476`), so a new key with a default would invalidate all existing trust unless it is on that list.
- `ship-change` step 1d (`packages/openspec-pipeline/.pi/skills/ship-change/SKILL.md:85`) flips all deferrable leftovers to `- [x]`, which is a legitimate bulk tick.
- `docs/research/openspec-apply-checkbox-granularity.md` already ranked an extension guard as the strongest lever.

## Goals / Non-Goals

**Goals:**
- At most one task goes from open to done per agent tool call, however long the session is.
- A tick and a commit are separate calls.
- No false rejection of planning edits, git operations or `ship-change`.

**Non-Goals:**
- A security boundary. An agent that hides a bulk tick in a script gets a notice, not a rejection.
- Verifying that ticked work is done, or nudging an agent that forgets to tick.

## Decisions

- **D1 Home:** the extension lives in `openspec-pipeline`, next to the rule it enforces. Each task list is governed by the config of the checkout that holds it (D3).
- **D2 What counts as a tick:** a task that was open before and is done after. Tasks are first matched by their text without the id, so renumbering and reordering are not ticks. Per text, ticks = the smaller of "fewer open than before" and "more done than before", never below zero, so repeated texts and deletions are not ticks either. Tasks left over are then matched by id when the old text is the start of the new one, so a tick with an added note still counts. A tick with a full rewrite is not counted; that is accepted. Checkbox lines follow `leftoverTasks` (`packages/openspec-pipeline/src/manifest.ts:200`): indented ones count, `[x]` and `[X]` both mean done, fenced code blocks are ignored. Guard and `defer --write` share this parser.
- **D3 Which files:** a path that resolves to `<root>/<openspec.changesDir>/<change>/tasks.md`, where `<root>` itself holds a valid `.pi/openspec-pipeline.json` whose `tasks.tickGuard` is not `off`; never one under `openspec.archiveDir`. This covers worktrees and leaves out fixtures and other projects. A leading `@` is stripped as pi does. Relative paths in a shell command resolve against the directory in effect at that point: the session directory until a literal `cd`, then its target. `git -C` affects only that git command. After a `cd` that cannot be read, relative paths are unresolved and nothing is rejected.
- **D4 `edit` and `write` before running:** apply the input to the current file in memory, all edits against the original text, and count ticks. pi's `edit` also falls back to fuzzy matching; that is not copied. If the exact text is not found the guard stays silent and D6 checks the result.
- **D5 Shell calls before running:** a small tokenizer separates commands and drops comments, heredoc bodies and quoted text that is not an argument of the command being read. Only in-place `sed` or `perl` commands whose target resolves to a file of D3 count (a variable assigned a literal earlier in the command is resolved). Reject when
  - they tick two or more **distinct** literal task ids, across commands, expressions and literal `for` lists;
  - one substitution turns every open box into a done one, has no line address, and the file has two or more open tasks;
  - any of them ticks and the same call runs a `git` command whose subcommand is `commit`, including `git -C dir commit` and `git -c k=v commit`.

  Everything else, such as ranges, patterns or unresolved variables, goes to D6. Covered inputs are `bash`, `ctx_execute` with language `shell`, `bash` or `sh`, and `ctx_batch`, whose `commands` are judged together because they are one call.
- **D6 After running:** the guard watches only `edit`, `write`, `bash`, `ctx_execute` (any language, including its `file` field) and `ctx_batch`. Reading tools and `Agent` calls are ignored: a subagent's ticks belong to its own calls. A watched call that names a file of D3 is compared before and after. More than one tick, or a tick in a call that also runs `git commit`, adds a notice. The handler returns the original `content` plus the notice and passes `structuredContent` through, since pi drops it otherwise.
- **D7 No notice for:** calls that run a git subcommand which brings in content (`merge`, `pull`, `rebase`, `checkout`, `switch`, `restore`, `stash`, `cherry-pick`, `revert`, `reset`, `am`, `apply`), recognised like `commit` above; calls that run `manifest defer` with `--write` in any flag order, unless they also run `git commit`; and calls that overlapped another watched call on the same file, because ticks cannot be attributed. A watched call is opened in `tool_call` and closed in `tool_execution_end`, which pi also fires for blocked and aborted calls (`tool_result` is skipped for those, pi `docs/extensions.md:369`).
- **D8 No automatic revert:** the guard never writes `tasks.md`, since the user or another session may be editing it.
- **D9 Fail open:** any internal error, unreadable file or invalid config lets the call through. The handler catches everything, because a throw would block.
- **D10 Setting:** `tasks.tickGuard` = `block | warn | off`, default `block`, on `COMMANDS_HASH_ALLOWLIST`. It cannot change what the pipeline executes. `deleteKey` (`config.ts:468` ff.) removes only the leaf, so an empty `tasks: {}` would stay in the hashed object and change every existing hash; `commandsHashInput` therefore also drops `tasks` when it is empty.
- **D11 `ship-change`:** `manifest defer --write` runs the existing deferral decision (`deferDecision`, `packages/openspec-pipeline/src/manifest.ts:136`) and ticks the leftovers only when that decision is "defer". Otherwise it writes nothing and keeps today's exit code. Today the CLI uses a fixed keyword pattern (`manifest.ts:97`) while the skill applies `defer.legacyKeywords` by hand, so `manifest defer` first learns to read that setting; without a config file it keeps the built-in list. The config is looked up from the directory of `--tasks`, not from the working directory, and an invalid config exits 2, since 1 means "real work remains". `ship-it` names the same command for its inline path and changes with it.
- **D12 No pi dependency:** the extension uses small structural types, so the package still runs without pi or the dashboard. Like every `pi.extensions` entry it falls under the `jiti-cjs-transpile-safety` gate, which finds it by itself.

```mermaid
flowchart TD
    A[Tool call] --> B{Pipeline project and guard on?}
    B -- no --> R[Run]
    B -- yes --> C{edit or write on a watched file?}
    C -- yes --> D[Count ticks in memory]
    C -- no --> E{Visible bulk tick, or tick plus commit?}
    D --> F{More than one?}
    F -- yes --> X[Reject and name the tasks]
    F -- no --> H
    E -- yes --> X
    E -- no --> G{Names a watched file?}
    G -- no --> R
    G -- yes --> H[Run, then compare files]
    H --> I{Bulk tick, or tick plus commit?}
    I -- yes --> N[Add notice]
    I -- no --> O[Unchanged result]
```

In `warn` mode, "Reject" becomes "Run and add notice".

## Seams under test

- `tick-guard.ts` pure functions (new; the logic needs no pi): catches wrong tick counts and wrong shell reading; misses event wiring.
- `extension.ts` default export with a fake `pi` (new; the only place events are wired): catches missing handlers, wrong modes and handlers that throw; misses real pi dispatch. The fake must fire `tool_execution_end` for blocked and aborted calls like pi does.
- `resolveConfig` / `commandsHashOf` (existing): catches trust being invalidated; misses other package versions.
- `manifest defer` CLI (existing): catches wrong tasks being closed; misses the skill's prose.
- Skill texts of `ship-change` and `ship-it` (existing): catches prose that still tells the agent to flip boxes; misses whether the agent follows it.
- Packed tarball (existing): catches an extension that is missing or does not load once published; misses behaviour inside a real session.

## Risks / Trade-offs

- **False rejection stops an agent** → only clear patterns are rejected, the reason says what to do, and `warn` or `off` is one setting away.
- **Bulk ticks in scripts still happen** → they are reported, so the agent and later log reviews see them.
- **A user ticks in the dashboard while a watched call runs** → the notice may count that tick. It says tasks changed "during this call" and blocks nothing.
- **More tool calls** → in the A/B test, following the rule took 17 to 19 turns instead of 4 to 5 for 12 tasks. This is the cost of a live task list.
- **Several single-tick calls in one message** pass, since each is its own call. The guard limits what one call does, not how calls are grouped.
- **A git operation in the same command hides a bulk tick from the notice** → accepted; the notice is a reminder, not a boundary.
- **Subagents** may be started without this extension → manual scenario M1 checks it and records the outcome.
