# Design

## Context

See proposal.md for motivation. Constraints that shape the approach:

- Records are immutable JSON shared through git. State changes are separate event files (`packages/sim-extension/src/core/store.ts`).
- Outcomes are derived in `deriveProblems` (`problems.ts`); the page never computes them.
- `packages/kb-plugin/src/server/stale-routes.ts` and `resolver-tracker.ts` already start and track a session from a plugin page: a synchronous reservation, matching through `pluginRef`, and a constant prompt sent once the session resolves.
- The spawn API has no enforced read-only mode (`PluginSpawnOptions.sandbox` is documented as not enforceable).

## Goals / Non-Goals

**Goals:** a page that states the next action; an answer the user can get on demand; no stored result without a user decision.

**Non-Goals:** a scheduler, a check runner inside the dashboard server, or a sandbox for check sessions.

## Decisions

### D1. "Don't share" is a new value of the existing review event (durable)

**Context.** The decision must travel with the records, and older installs will read them.
**Choice.** `{ type: "review", attempt, decision: "decline" }`. For each attempt the review event with the greatest id wins. An older reader rejects the unknown `decision`, counts the file as unreadable, and keeps the note withheld, which is the safe direction.
**Rejected.** A new event type: it is ignored more quietly by old readers, but splits one decision across two types. A machine-local flag: teammates would be asked again.
**Limit.** If a note is approved and later declined, an old reader sees only the approval and still delivers it. A checkout without the decline file does the same.
**Added after the review of 2026-12-26** (one same-model and one cross-model pass, before any event was written):
- A failed content screen wins over every review event, so `withheldKind` is `screen` even for a declined attempt.
- `decline` is refused when writing for an attempt that isn't web-derived. On read, review events affect web-derived attempts only, as before.
- `reviewed` means that the latest decision is an approval. A decline alone never counts as reviewed.
- Ids are clock-based, so a new review event gets an id greater than every known review of that attempt. Otherwise a pulled approval from a machine whose clock runs ahead would beat a later decline.
- A review with an unknown decision is counted as unreadable and also takes part in the order. After an approval it withholds the attempt.
- Accepted: the "unreadable" label of a decline in old versions, and the limit above.

### D2. The agent suggests; only the user writes a result (durable)

**Context.** Outcomes never come from the model. A check runs the predicted command in an ordinary session log, so the observer would otherwise turn it into a result by itself.
**Choice.** The agent's answer is a machine-local suggestion. Accepting it writes the ordinary `manual-outcome` or `revert` event. The observer skips check sessions, for both oracle runs and recurrence windows.
**Rejected.** Letting the check's own run count: simpler, but an ignored suggestion would still become the result. Parsing the session's last message: fragile.

### D3. A job file carries everything the session needs (durable)

**Context.** `sim` is inactive until a harness edit (`packages/sim-extension/src/extension.ts`), `sim view` flattens and shortens commands and omits the problem id (`core/delivery.ts`, `core/view.ts`), and its `record` action writes to the repository.
**Choice.** One directory per job, `<agent-dir>/sim/state/<project-key>/jobs/<job-id>/`, where every file has one writer and is written once:

| File | Writer | Content |
|---|---|---|
| `job.json` | server | kind, checkout, attempt, prediction, problem id, the note, the exact command, the last suggested reason |
| `claim.json` | extension | session id and process id |
| `ready.json` | extension | written after the tool is registered: active, or removed by a folder policy |
| `suggestion.json` | extension | verdict, reason, next step |
| `recorded.json` | extension | id of the attempt a retry recorded |
| `end.json` | server | the session's run is over, and why |
| `decision.json` | server | the user's side: answered, ignored or sharing withdrawn |

State is derived from which files exist, so the two processes can't overwrite each other, and the end of the run never blocks the user's decision.

The spawn passes only `extensionConfig: { sim: { job: <job-id> } }`. On session start the extension reads that variable, deletes it from its environment, and creates `claim.json` exclusively. A claim fails once `end.json` exists. The extension then registers `sim_job`, writes `ready.json`, and appends a `sim-job` entry with job id and kind to the session log. The tool is never registered at load, because naming a registered tool in `--tools` activates it.

After a reload the job is restored only when the claim holds the same session id and the same process id. A reload keeps the process. A resumed session, a fork or a nested `pi --continue` does not, so each becomes an ordinary session without the job.

- `read` returns the job and the bundled instructions for its kind, with the note marked as untrusted text.
- `suggest` (check only, once, refused after `end.json` or `decision.json` exists) takes `{ verdict: fixed | reduced | missed | inconclusive | outdated, reason, next? }`; `next` is accepted only with `missed`.
- The extension screens a suggestion before storing it. The server validates its shape and screens it again on every read.

In a retry session, the first `sim record` of project-scope files uses the job's problem id and writes `recorded.json`. Later records and global files keep today's behaviour. While a check's job is active, `sim` is not activated.
**Rejected.** Activating `sim` early: it exposes `record` and loses the exact command. Bundled skills: a repository skill of the same name could replace them. One shared job file: both processes would write it without a lock.

### D4. The session's limits, and what they don't cover

- Check: `scope.tools` is the allowlist `read, bash, grep, find, ls, sim_job`, plus `noMcp` and `noSkills`. A denylist can't cover tools from other extensions.
- Retry: normal tools, because it has to edit.
- `bash` stays in check sessions because the check is a command, and the spawn API has no enforceable sandbox. The page says "It was told not to change your files", never "it can't".
- A check session runs as the user, so its shell could forge `suggestion.json`. The effect is limited to a false suggestion, which the user still has to accept.
- The prompt is one constant sentence that says to call `sim_job`. No note text reaches the prompt, session name or argv.

### D5. The plugin becomes trusted

`spawnSession` and `sessionManager.isConnected` need manifest `priority <= 100` (`packages/server/src/spawn-process/plugin-spawn-worktree.ts:163`, `packages/server/src/server.ts:4696`). `packages/sim-plugin/package.json` has 110. Change it to 100, as for the KB, goal and automation plugins. Side effect: the sidebar tile may change position among tiles of equal priority.

### D6. Job life cycle

- **Lock:** a synchronous check-and-set on `<checkout>#<resolved problem id>`, computed from the attempt at check time, so a merge can't strand it. It is held until `end.json` exists. It doesn't expire: the page links the session, where the user can stop it.
- **Where it runs:** the directory the note was recorded from (`provenance.cwdRel`), if its real path is inside the checkout and has the same git toplevel. Otherwise the checkout root. The field comes from a shared file, so it is never trusted as is.
- **Start:** the server picks the spawn token and sends the prompt only after `ready.json` says the tool is active. If that takes more than 10 s after the session appears, or no session appears within 60 s, it writes `end.json` with the reason and stops the run with `shutdownSession` or `abortSpawnedRun`.
- **End:** `agent_settled` or session end writes `end.json`. A check without a suggestion, or a retry without `recorded.json`, is shown as stopped. For a retry the page adds that files may have changed and links the session.
- **User decisions:** a `manual-outcome`, `revert` or `decline` event for the target, or the ignore route, writes `decision.json` in the same request. That hides the suggestion. A running check is also shut down. A running retry keeps running and keeps the lock until it ends.
- **Never stale:** a suggestion older than such an event is not shown, so a failed write is harmless.
- **Server restart:** jobs without `end.json` stay locked for a 60 s reconnect period. Then one sweep ends every job whose session is not connected or not streaming, and stops runs that were never claimed. Later chat in an ended session changes nothing.
- Job directories are deleted after 90 days. Nothing else depends on them.

**Added after the review of 2026-12-26** (one same-model and one cross-model pass on the concrete interface, before it was built):
- **A reload looks like a session end** to the server, because the bridge unregisters on both. A session end therefore only starts a 15 s wait. The job ends if the session isn't connected and streaming afterwards.
- A retry that settled without a record can continue in the same process, for example after a question to the user. The job is ended and shown as stopped, but its first `sim record` still goes to the job's problem.
- A finished check is ordinary in the same process too: `sim_job` is refused and deactivated, and delivery works again.
- `end.json` is the arbiter: the first writer wins, and only the winner stops the run. Every wait checks it before it sends the prompt. A claim checks it again after claiming.
- If the prompt can't be sent, the job ends with a reason.
- A run stopped before its session appeared is ended through its spawn token, and shut down if it appears later.
- Jobs of all worktrees share one directory. The lock, the user's events and the page compare the job's checkout.
- If the attempt can't be read any more, the lock uses the problem id stored in the job.
- "Newer than the suggestion" doesn't compare clocks. The job stores the ids of the target's events at its start, and any other event hides its suggestion.
- The `sim-job` entry is written before `ready.json`, so no prompted check lacks its mark. On a reload an existing `ready.json` is kept and no second entry is written.
- `read` also returns the failed prediction and the last suggested reason. An invalid stored suggestion counts as none.
- After a restart the server rebuilds its session-to-job map from `claim.json`.
- Accepted: a second retry can start while a stopped one continues in its session; a session that reconnects later than 60 s after a restart is treated as ended; two dashboard servers that share one agent directory don't share the lock.

### D6a. How the observer recognises a check session

`extractSignals` sets `check: true` when the log contains a `sim-job` entry of kind `check`, forks included, since they copy the run. The flag lives as long as the session file. The signal cache version goes from 2 to 3 (`core/observe/cache.ts`), so the first run after the update reads every session file once, within the existing 15-minute requirement.

### D7. Origin and confirmation are bound to content

`createAttempt` and `linkDraft` store the SHA-256 of the attempt file's canonical JSON under `<agent-dir>/sim/state/<project-key>/local/<attempt-id>`. "Recorded here" means that the stored hash equals the current one. Details carry `contentHash`. Confirming sends the hash of the details that were on screen, never one taken from an error reply. On a mismatch the page loads and shows the new content and asks again. Notes saved before this change have no hash, so they ask.

### D8. Grouping is computed once, on the server

A pure function in `packages/sim-extension/src/core/` returns each problem's group and state, and the needs-you count. The list, the details and the sidebar tile all use it. `AttemptView` gains `withheldKind: screen | unreviewed | declined`; only `screen` redacts text. This replaces the text comparison in `sim-routes.ts:106`. Today's `latestOutcome` includes reverted attempts and isn't used for grouping.

### D9. Routes

| Route | Tier | Result |
|---|---|---|
| `POST /api/sim/agent?cwd` `{ kind: check \| fix, attempt, prediction, confirm?: <hash> }` | operate | 202 started; 409 already running (with the session id, or `starting`); 422 not allowed for this note; 428 needs confirmation, or the confirmed content is not the current one; 502 start failed |
| `POST /api/sim/agent/:job/ignore?cwd` | operate | 204 |

The list gains `group`, `state` and `needsYou`; details gain `recordedHere`, `contentHash` and `agent` per prediction. All are additive. The page polls while a job runs, as it does for the observer. `/api/sim/` is already on the MCP denylist.

### D10. Smaller choices

- Matching: both checks from this repository that contain `&&` must match when run verbatim. One has `$(wc -l < file)`, so redirections inside `$(…)` stay part of the command on both sides; only top-level ones are removed. Patterns containing `;`, `||`, `|` or `cd` as a separate command stay unmatched.
- Existing pending checks are re-evaluated by the next normal run; oracle results freeze only after 30 days (`core/observe/run.ts`).
- "Let an agent fix it" saves "didn't work" first, then starts the retry. If the start fails, the result stays saved and the button stays available.
- A fix that didn't work stays under "Needs you" until a retry is recorded or the user marks it as undone. Accepted: it is an open problem.
- Slug names are shown as sentences by the client only. The note form picks an existing problem from a list that sends its id, so a changed display name can't create a duplicate.
- The page opens on the current attempt (latest non-reverted), or on the latest one when all are undone.
- Merge moves to the overflow menu and says that it can't be undone.
- The unreadable-files warning stays under the page header.
- Differences from the mockup: agent checks only for command predictions, "Share with agents" stays available after "Don't share", and the confirmation also covers retries.

```mermaid
sequenceDiagram
  actor U as User
  participant P as SIM page
  participant S as Dashboard server
  participant A as Check session
  U->>P: Ask an agent to check
  P->>S: POST /api/sim/agent
  alt content not recorded here
    S-->>P: 428
    U->>P: Confirm the shown note
    P->>S: POST with the hash of the shown note
  end
  S->>S: write job.json
  S->>A: start session with job id
  A->>S: claim job
  A->>S: tool ready
  S->>A: constant prompt
  A->>A: sim_job read, run the check
  A->>S: sim_job suggest (suggestion.json)
  P->>U: suggested result and reason
  U->>P: Save, fix or ignore
  P->>S: event or ignore, decision stored
```

## Seams under test

- `deriveProblems`, `writeEvent` and the grouping function: catch wrong decisions, groups and counts; miss page wording.
- `classifyOracleRun` and `runObservation`: catch matching and the exclusion of check sessions; miss agent judgement.
- `sim_job` through the extension's fake `pi` host: catches a wrong target, a second claim and refused text; misses the real spawn.
- `/api/sim/*` routes with a fake `spawnSession`: catch refusals, confirmation, tiers and the job life cycle; miss the real trust gate.
- The route tier table: catches a missing `operate` entry.
- Plugin manifest test `(new)`: needed because a fake `spawnSession` hides the priority gate; catches an untrusted plugin.
- `SimPageView` props and the sidebar tile: catch states and actions; misses layout.
- Playwright `tests/e2e/sim-plugin.spec.ts`: catches overlap, persistence and the phone view; job directories are written by the test, no model runs.

## Review record

Three `doubt-driven-review` cycles ran on 2026-12-21, each with one same-model and one cross-model reviewer (`@propose-review-1`). All `blocker` and `major` findings were accepted and led to D2 to D9. Cycle 3 still found two blockers in the job life cycle (one end marker for two events, and confirmation with the wrong hash). They are fixed above. The job store was reviewed again on 2026-12-26 before it was built (see the end of D6). D1 was reviewed on the same day.

## Security pass on the agent start path (2026-12-26)

An independent audit found nine points. All were fixed with a test:
- Only the kind and value of a prediction reach the job, and a record's time must be a plain ISO time. Both were unscreened ways into the session.
- The record reader accepts regular files up to 256 KB. A symlink to a device in a repository could hang the server.
- The confirmation also shows the note's own problem text and the folder the agent starts in, and shows the whole command.
- Every job file is checked for its shape when it is read, and a broken one is skipped. A failure while ending a session never turns a stored answer into an error.
- Ending a job can't throw in a timer. If `end.json` can't be written, the run is still stopped and the failure is logged.
- A second confirmation belongs to the content that was loaded after the refusal, not to whatever is on screen at the click.
- The page gives the reason of a failed start as a code. The host's message goes to the log and to the user who clicked, because observers can read the page.
- `job.json` is cached, because the page polls.
- A command with invisible or reordering characters can't be started.

No finding: prompt, session name and argv; ids and `cwdRel`; the hash check against what the session receives; nested processes; the lock inside one server.

## Risks / Trade-offs

- [A note from a repository contains a harmful command or instructions] → approval rule, content screen, confirmation bound to the shown content, constant prompt, note marked as untrusted. A user can still confirm something harmful.
- [`bash` in a check session changes files] → tool allowlist, explicit instruction, truthful wording, link to the session.
- [The agent suggests a wrong result] → the reason is shown and nothing is saved without a click.
- [A passing command doesn't prove the problem is gone] → the instructions tell the agent to look at what happened since, and to say so when it can't tell.
- [Token cost] → one session per click, one per problem at a time.

## Migration Plan

- No data migration. New files are additive.
- Deploy: rebuild the client, restart the server, reload sessions so the extension has the new tool. With an older extension no job is claimed, so no prompt is sent and the page gives the reason.
- Rollback: reinstall the previous version. Existing `decline` events show up as unreadable files and those notes stay withheld, except the case in D1's limit. Job directories and origin hashes are ignored. An older observer rebuilds its cache once and counts check sessions as evidence.
